import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  X,
  FolderOpen,
  FileSpreadsheet,
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Image as ImageIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import {
  db,
  storage,
  collection,
  doc,
  setDoc,
  ref,
  uploadBytes,
  getDownloadURL,
  Timestamp,
} from '../../firebase';
import { AVAILABLE_SIZES, type Product, type ProductBadge } from '../../types';
import { useSettings } from '../../context/SettingsContext';
import { compressImageToWebp } from '../../lib/imageUtils';
import { roundUpToHalfDollar } from '../../lib/pricing';

interface ParsedRow {
  rowNum: number;
  name: string;
  category: string;
  baseCost: number;
  price: number;
  sizes: string[];
  sizeChart: Record<string, string>;
  season: string;
  material: string;
  sole: string;
  color: string;
  lining: string;
  description: string;
  inStock: boolean;
  badge: ProductBadge;
  existingProduct?: Product;
  matchedFiles: File[];
}

function normalizeSeason(raw: string): string {
  const v = normalizeKey(raw);
  if (!v) return '';
  if (v.includes('лето') || v.includes('літо')) return 'Літо';
  if ((v.includes('осень') || v.includes('осінь') || v.includes('весна')) && v.includes('зима'))
    return 'Демісезон';
  if (v.includes('осень') || v.includes('осінь') || v.includes('весна')) return 'Весна-Осінь';
  if (v.includes('зима')) return 'Зима';
  if (v.includes('демі') || v.includes('деми')) return 'Демісезон';
  return raw.trim();
}

function normalizeMaterial(raw: string): string {
  const v = normalizeKey(raw);
  if (!v) return '';
  const hasLeather = v.includes('шкір') || v.includes('кож');
  const hasSuede = v.includes('замш');
  const hasNubuck = v.includes('нубук');
  const hasMesh = v.includes('сітк') || v.includes('сетк') || v.includes('текстил');
  if (hasMesh && (hasLeather || hasSuede || hasNubuck)) return 'Комбінований';
  if (hasNubuck && (hasLeather || hasSuede)) return 'Комбінований';
  if (hasLeather && hasSuede) return 'Шкіра + замша';
  if (hasNubuck) return 'Нубук';
  if (hasSuede) return 'Натуральна замша';
  if (hasLeather) return 'Натуральна шкіра';
  if (hasMesh) return 'Текстиль';
  return raw.trim();
}

function normalizeColor(raw: string): string {
  const v = normalizeKey(raw);
  if (!v) return '';
  if (v.includes('+')) return 'Комбінований';
  if (v.includes('чорн') || v.includes('черн')) return 'Чорний';
  if (v.includes('біл') || v.includes('бел')) return 'Білий';
  if (v.includes('лат') || v.includes('пісоч') || v.includes('песоч') || v.includes('беж'))
    return 'Бежевий';
  if (v.includes('коричн')) return 'Коричневий';
  if (v.includes('сір') || v.includes('сер') || v.includes('cір')) return 'Сірий';
  if (v.includes('син')) return 'Синій';
  if (v.includes('олив')) return 'Олива';
  if (v.includes('хак') || v.includes('зелен')) return 'Хакі';
  if (v.includes('борд')) return 'Бордовий';
  return raw.trim();
}

function parsePriceValue(raw: string): number {
  const text = String(raw || '').trim();
  if (!text) return 0;
  // Handle dual prices like "29.38 / 30.86" -> take the first valid number
  const firstPart = text.split('/')[0].trim();
  const m = firstPart.replace(',', '.').match(/\d+(?:\.\d+)?/);
  if (!m) return 0;
  const num = Number(m[0]);
  return isNaN(num) || num < 0 ? 0 : Number(num.toFixed(2));
}

function normalizeKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function parseBadge(raw: string): ProductBadge {
  const v = normalizeKey(raw);
  if (v === 'new' || v.includes('новин')) return 'new';
  if (v === 'hit' || v.includes('хіт') || v.includes('хит')) return 'hit';
  if (v === 'sale' || v.includes('акц')) return 'sale';
  if (v === 'low' || v.includes('закінч') || v.includes('заканч')) return 'low';
  return 'none';
}

function parseInStock(raw: unknown): boolean {
  if (raw === undefined || raw === null || String(raw).trim() === '') return true;
  const v = normalizeKey(String(raw));
  if (['0', 'ні', 'нет', 'no', 'false', '-', 'немає'].includes(v)) return false;
  return true;
}

function formatCmValue(rawCm: string): string {
  const cleaned = rawCm.trim().replace(/\./g, ',').replace(/\s*(см|cm)$/i, '').trim();
  return cleaned ? `${cleaned} см` : '';
}

/**
 * Parses strings like:
 * - "40 (26,5 см), 41 (27 см), 42 (28 см)"
 * - "40 - 26,5 см\n41 - 27 см"
 * - "40, 41, 42, 43, 44, 45"
 * - "40-45"
 */
function parseSizesAndChart(
  rawText: string,
  rowObj: Record<string, unknown>
): { sizes: string[]; sizeChart: Record<string, string> } {
  const sizesSet = new Set<string>();
  const sizeChart: Record<string, string> = {};

  const text = String(rawText || '').trim();
  if (text) {
    // 1) Match explicit "40 (26,5 см)" or "40(26.5)" or "40 - 26,5 см" or "40: 26,5"
    const pairRegex =
      /\b(3[5-9]|4[0-8])\s*(?:\(\s*([0-9]{2}(?:[.,][0-9]{1,2})?)\s*(?:см|cm)?\s*\)|[-–—:=]\s*([0-9]{2}(?:[.,][0-9]{1,2})?)\s*(?:см|cm)?)/gi;
    let match: RegExpExecArray | null;
    let foundPairs = false;
    while ((match = pairRegex.exec(text)) !== null) {
      const sz = match[1];
      const cmRaw = match[2] || match[3] || '';
      const cmNum = Number(cmRaw.replace(',', '.'));
      // If it's a size range like "40-45" (second number 36..48, no "см")
      if (!match[2] && cmNum >= 36 && cmNum <= 48 && cmNum > Number(sz) && !/см|cm/i.test(match[0])) {
        for (let s = Number(sz); s <= cmNum; s++) {
          sizesSet.add(String(s));
        }
        foundPairs = true;
        continue;
      }
      sizesSet.add(sz);
      if (cmRaw) {
        sizeChart[sz] = formatCmValue(cmRaw);
      }
      foundPairs = true;
    }

    // 2) Also pick up standalone size numbers (35..48) if not already matched as cm
    if (!foundPairs) {
      const tokens = text.split(/[,;\n/|]+/);
      for (const tok of tokens) {
        const rangeM = tok.trim().match(/^(3[5-9]|4[0-8])\s*[-–—]\s*(3[5-9]|4[0-8])$/);
        if (rangeM) {
          const from = Number(rangeM[1]);
          const to = Number(rangeM[2]);
          for (let s = Math.min(from, to); s <= Math.max(from, to); s++) {
            sizesSet.add(String(s));
          }
          continue;
        }
        const singleM = tok.trim().match(/^(3[5-9]|4[0-8])$/);
        if (singleM) {
          sizesSet.add(singleM[1]);
        }
      }
    }
  }

  // 3) Check separate size columns (e.g. columns named "39", "40", ..., "46")
  for (const [colKey, val] of Object.entries(rowObj)) {
    const cleanCol = colKey.trim();
    if (!/^(3[5-9]|4[0-8])$/.test(cleanCol)) continue;
    const strVal = String(val ?? '').trim();
    if (!strVal || strVal === '0' || strVal === '-') continue;
    sizesSet.add(cleanCol);
    const cmMatch = strVal.match(/([0-9]{2}(?:[.,][0-9]{1,2})?)/);
    if (cmMatch) {
      sizeChart[cleanCol] = formatCmValue(cmMatch[1]);
    }
  }

  const sizes = Array.from(sizesSet).sort((a, b) => Number(a) - Number(b));
  return { sizes, sizeChart };
}

/**
 * Extracts model folder name from webkitRelativePath.
 * Supports:
 * - "All models/310fb/photos/310fb (1).jpg" -> "310fb"
 * - "All models/310fb/1.jpg" -> "310fb"
 * - "310fb/photos/1.jpg" -> "310fb"
 */
function extractModelFolderName(relativePath: string): string | null {
  const parts = relativePath.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  // Drop filename
  const dirs = parts.slice(0, -1);
  // Drop trailing "photos" / "photo" / "images" folder if present
  let idx = dirs.length - 1;
  if (idx >= 1 && /^(photos?|images?|img|фото)$/i.test(dirs[idx].trim())) {
    idx -= 1;
  }
  return dirs[idx]?.trim() || null;
}

function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name);
}

function getColumnValue(row: Record<string, unknown>, aliases: string[]): string {
  for (const [k, v] of Object.entries(row)) {
    const nk = normalizeKey(k);
    if (aliases.some((a) => nk === a || nk.startsWith(`${a} `) || nk.startsWith(`${a}(`))) {
      return String(v ?? '').trim();
    }
  }
  return '';
}

interface ExcelBulkImportModalProps {
  existingProducts: Product[];
  onClose: () => void;
}

interface FolderEntry {
  folderName: string;
  files: File[];
}

export const ExcelBulkImportModal: React.FC<ExcelBulkImportModalProps> = ({
  existingProducts,
  onClose,
}) => {
  const { categories, settings } = useSettings();
  // Map of lowercase model folder name -> { displayName, files }
  const [folderMap, setFolderMap] = useState<Record<string, FolderEntry>>({});
  const [excelFileName, setExcelFileName] = useState<string>('');
  const [rawExcelRows, setRawExcelRows] = useState<Record<string, unknown>[]>([]);
  const [defaultCategory, setDefaultCategory] = useState<string>(categories[1] || categories[0]);
  const [applyMarkup, setApplyMarkup] = useState(true);
  const [regularMarkup, setRegularMarkup] = useState(settings.markupRegular ?? 9);
  const [winterMarkup, setWinterMarkup] = useState(settings.markupWinter ?? 11);
  const [roundPrice, setRoundPrice] = useState(settings.roundMarkupPrice ?? true);
  const [onlyWithPrice, setOnlyWithPrice] = useState(false);
  const [updateExistingPhotos, setUpdateExistingPhotos] = useState(false);
  const [skipWithoutPhotos, setSkipWithoutPhotos] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
    currentModel: string;
    created: number;
    updated: number;
    errors: number;
  } | null>(null);
  const cancelRef = useRef(false);

  const folderCount = Object.keys(folderMap).length;
  const totalPhotosSelected = useMemo(
    () => (Object.values(folderMap) as FolderEntry[]).reduce((sum, entry) => sum + entry.files.length, 0),
    [folderMap]
  );

  const existingByName = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of existingProducts) {
      map.set(normalizeKey(p.name), p);
    }
    return map;
  }, [existingProducts]);

  const parsedRows = useMemo<ParsedRow[]>(() => {
    return rawExcelRows
      .map((row, idx): ParsedRow | null => {
        const name = getColumnValue(row, [
          'модель',
          'назва',
          'название',
          'артикул',
          'name',
          'model',
          'sku',
        ]);
        if (!name) return null;

        const categoryRaw = getColumnValue(row, ['категорія', 'категория', 'category']);
        const existingProduct = existingByName.get(normalizeKey(name));
        const matchedCat =
          categories.find((c) => normalizeKey(c) === normalizeKey(categoryRaw)) ||
          categoryRaw ||
          existingProduct?.category ||
          defaultCategory;

        const priceRaw = getColumnValue(row, ['ціна', 'цена', 'price', 'price_usd', 'опт']);
        const baseCost = parsePriceValue(priceRaw);

        const sizeChartRaw = getColumnValue(row, [
          'сетка',
          'сітка',
          'розмірна сітка',
          'размерная сетка',
          'sizechart',
        ]);
        const sizesRaw = getColumnValue(row, ['розміри', 'размеры', 'sizes']);
        const fromChart = parseSizesAndChart(sizeChartRaw, row);
        const fromSizes = parseSizesAndChart(sizesRaw, {});
        const mergedSizes = Array.from(new Set([...fromChart.sizes, ...fromSizes.sizes])).sort(
          (a, b) => Number(a) - Number(b)
        );
        const sizeChart = { ...fromSizes.sizeChart, ...fromChart.sizeChart };

        const season = normalizeSeason(getColumnValue(row, ['сезон', 'season']));
        let finalPrice = baseCost;
        if (applyMarkup && baseCost > 0) {
          const isWinter = season === 'Зима';
          const added = baseCost + (isWinter ? winterMarkup : regularMarkup);
          finalPrice = roundPrice ? roundUpToHalfDollar(added) : Number(added.toFixed(2));
        }

        const material = normalizeMaterial(
          getColumnValue(row, ['матеріал', 'материал', 'верх', 'material'])
        );
        const sole = getColumnValue(row, ['підошва', 'подошва', 'sole']);
        const color = normalizeColor(getColumnValue(row, ['колір', 'цвет', 'color']));
        const lining = getColumnValue(row, [
          'підкладка',
          'подкладка',
          'утеплювач',
          'утеплитель',
          'lining',
        ]);
        const description = getColumnValue(row, ['опис', 'описание', 'description']);
        const inStockRaw = getColumnValue(row, ['наявність', 'наличие', 'instock', 'статус']);
        const badgeRaw = getColumnValue(row, ['бейдж', 'badge']);

        const folderEntry = folderMap[normalizeKey(name)];

        return {
          rowNum: idx + 2,
          name,
          category: matchedCat,
          baseCost,
          price: finalPrice,
          sizes:
            mergedSizes.length > 0 ? mergedSizes : existingProduct?.sizes || [...AVAILABLE_SIZES],
          sizeChart,
          season,
          material,
          sole,
          color,
          lining,
          description,
          inStock: parseInStock(inStockRaw),
          badge: badgeRaw ? parseBadge(badgeRaw) : existingProduct?.badge || 'none',
          existingProduct,
          matchedFiles: folderEntry?.files || [],
        };
      })
      .filter((r): r is ParsedRow => r !== null);
  }, [
    rawExcelRows,
    existingByName,
    folderMap,
    defaultCategory,
    applyMarkup,
    regularMarkup,
    winterMarkup,
    roundPrice,
  ]);

  const handleFolderSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const map: Record<string, { folderName: string; files: File[] }> = {};
    for (const file of Array.from(fileList) as File[]) {
      if (!isImageFile(file)) continue;
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      const modelFolder = extractModelFolderName(rel);
      if (!modelFolder) continue;
      const key = normalizeKey(modelFolder);
      if (!map[key]) {
        map[key] = { folderName: modelFolder, files: [] };
      }
      map[key].files.push(file);
    }

    // Natural sort files inside each model folder: "310fb (1).jpg", "310fb (2).jpg", ..., "310fb (10).jpg"
    for (const entry of Object.values(map)) {
      entry.files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    }

    setFolderMap(map);
    const modelsFound = Object.keys(map).length;
    const totalImgs = Object.values(map).reduce((s, v) => s + v.files.length, 0);
    toast.success(`Знайдено ${modelsFound} папок моделей (${totalImgs} фото)`);
  };

  const handleExcelSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buf = await file.arrayBuffer();
      const workbook = XLSX.read(buf, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      setRawExcelRows(rows);
      setExcelFileName(file.name);
      toast.success(`Завантажено таблицю: ${rows.length} рядків`);
    } catch (err) {
      console.error('Excel read error:', err);
      toast.error('Не вдалося прочитати Excel файл. Перевірте формат (.xlsx / .xls / .csv)');
    }
  };

  const downloadTemplateExcel = (fromFolder: boolean) => {
    const headers = [
      'Модель',
      'Категорія',
      'Ціна ($)',
      'Розміри',
      'Сезон',
      'Матеріал',
      'Колір',
      'Підкладка',
      'Опис',
      'Наявність',
      'Бейдж',
    ];

    let dataRows: (string | number)[][];
    if (fromFolder && folderCount > 0) {
      const sortedFolders = (Object.values(folderMap) as FolderEntry[]).sort((a, b) =>
        a.folderName.localeCompare(b.folderName, undefined, { numeric: true })
      );
      dataRows = sortedFolders.map((entry) => {
        const ex = existingByName.get(normalizeKey(entry.folderName));
        const sizesStr = ex?.sizes?.length
          ? ex.sizes
              .map((s) => (ex.sizeChart?.[s] ? `${s} (${ex.sizeChart[s]})` : s))
              .join(', ')
          : '40 (26,5 см), 41 (27 см), 42 (28 см), 43 (28,5 см), 44 (29 см), 45 (30 см)';
        return [
          entry.folderName,
          ex?.category || 'Кеди',
          ex?.costPrice ?? '',
          sizesStr,
          ex?.season || '',
          ex?.material || '',
          ex?.color || '',
          ex?.lining || '',
          ex?.description || '',
          ex ? (ex.inStock ? 1 : 0) : 1,
          ex?.badge || 'none',
        ];
      });
    } else {
      dataRows = [
        [
          '310fb',
          'Кеди',
          28,
          '40 (26,5 см), 41 (27 см), 42 (28 см), 43 (28,5 см), 44 (29 см), 45 (30 см)',
          'Весна-Осінь',
          'Натуральна шкіра',
          'Чорний',
          'Натуральна шкіра',
          '',
          1,
          'hit',
        ],
        [
          '311z',
          'Кеди',
          27,
          '40 (26,5 см), 41 (27 см), 42 (28 см), 43 (28,5 см), 44 (29 см), 45 (30 см)',
          'Весна-Осінь',
          'Натуральна замша',
          'Чорний',
          'Натуральна шкіра',
          '',
          1,
          'new',
        ],
      ];
    }

    const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    ws['!cols'] = [
      { wch: 16 },
      { wch: 18 },
      { wch: 10 },
      { wch: 56 },
      { wch: 14 },
      { wch: 20 },
      { wch: 14 },
      { wch: 18 },
      { wch: 28 },
      { wch: 10 },
      { wch: 10 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Товари');
    XLSX.writeFile(
      wb,
      fromFolder
        ? `BRAXTON_OPT_${dataRows.length}_models.xlsx`
        : 'BRAXTON_OPT_template.xlsx'
    );
    toast.success(
      fromFolder
        ? `Згенеровано Excel на ${dataRows.length} моделей із папки!`
        : 'Шаблон Excel завантажено'
    );
  };

  const uploadPhotosForModel = async (modelName: string, files: File[]): Promise<string[]> => {
    const safeFolder = modelName.trim().replace(/[^a-z0-9_-]/gi, '_').toLowerCase() || 'model';
    const urls: string[] = [];
    // Upload in small parallel chunks of 4 to keep speed high without overloading memory
    const concurrency = 4;
    for (let i = 0; i < files.length; i += concurrency) {
      const batch = files.slice(i, i + concurrency);
      const batchUrls = await Promise.all(
        batch.map(async (rawFile, offset) => {
          const compressed = await compressImageToWebp(rawFile);
          const safeName = `${Date.now()}_${i + offset}_${compressed.name.replace(/[^a-z0-9._-]/gi, '_')}`;
          const fileRef = ref(storage, `products/${safeFolder}/${safeName}`);
          const snap = await uploadBytes(fileRef, compressed);
          return getDownloadURL(snap.ref);
        })
      );
      urls.push(...batchUrls);
    }
    return urls;
  };

  const rowsToProcess = useMemo(() => {
    return parsedRows.filter((r) => {
      if (onlyWithPrice && r.price <= 0) return false;
      if (skipWithoutPhotos) {
        const hasPhotos =
          r.matchedFiles.length > 0 || (r.existingProduct?.images?.length || 0) > 0;
        if (!hasPhotos) return false;
      }
      return true;
    });
  }, [parsedRows, skipWithoutPhotos, onlyWithPrice]);

  const handleStartImport = async () => {
    if (rowsToProcess.length === 0) {
      toast.error('Немає моделей для імпорту');
      return;
    }

    cancelRef.current = false;
    setImporting(true);
    let created = 0;
    let updated = 0;
    let errors = 0;

    setProgress({
      current: 0,
      total: rowsToProcess.length,
      currentModel: rowsToProcess[0].name,
      created: 0,
      updated: 0,
      errors: 0,
    });

    for (let i = 0; i < rowsToProcess.length; i++) {
      if (cancelRef.current) break;
      const row = rowsToProcess[i];
      setProgress({
        current: i + 1,
        total: rowsToProcess.length,
        currentModel: row.name,
        created,
        updated,
        errors,
      });

      try {
        const existing = row.existingProduct;
        let images: string[] = existing?.images || [];

        const shouldUploadPhotos =
          row.matchedFiles.length > 0 &&
          (!existing || images.length === 0 || updateExistingPhotos);

        if (shouldUploadPhotos) {
          images = await uploadPhotosForModel(row.name, row.matchedFiles);
        }

        const docRef = existing
          ? doc(db, 'products', existing.id)
          : doc(collection(db, 'products'));

        const mergedSizeChart =
          Object.keys(row.sizeChart).length > 0
            ? row.sizeChart
            : existing?.sizeChart || {};

        const productPayload: Record<string, unknown> = {
          id: docRef.id,
          name: row.name,
          category: row.category,
          sizes: row.sizes,
          images,
          inStock: row.inStock,
          description: row.description || existing?.description || '',
          badge: row.badge,
          season: row.season || existing?.season || '',
          material: row.material || existing?.material || '',
          sole: row.sole || existing?.sole || '',
          color: row.color || existing?.color || '',
          lining: row.lining || existing?.lining || '',
        };
        if (Object.keys(mergedSizeChart).length > 0) {
          productPayload.sizeChart = mergedSizeChart;
        }

        await setDoc(docRef, productPayload, { merge: true });
        if (!existing || row.price > 0) {
          await setDoc(
            doc(db, 'product_prices', docRef.id),
            { price: row.price, updatedAt: Timestamp.now() },
            { merge: true }
          );
        }
        if (row.baseCost > 0) {
          await setDoc(
            doc(db, 'product_costs', docRef.id),
            {
              costPrice: row.baseCost,
              manualPrice: !applyMarkup,
              updatedAt: Timestamp.now(),
            },
            { merge: true }
          );
        }

        if (existing) updated += 1;
        else created += 1;
      } catch (err) {
        console.error(`Import error for ${row.name}:`, err);
        errors += 1;
      }

      setProgress({
        current: i + 1,
        total: rowsToProcess.length,
        currentModel: row.name,
        created,
        updated,
        errors,
      });
    }

    setImporting(false);
    if (cancelRef.current) {
      toast.info(`Імпорт зупинено. Створено: ${created}, оновлено: ${updated}`);
    } else if (errors === 0) {
      toast.success(`Готово! Створено: ${created}, оновлено: ${updated}`);
    } else {
      toast.warning(`Завершено: створено ${created}, оновлено ${updated}, помилок ${errors}`);
    }
  };

  const matchedPhotoRowsCount = parsedRows.filter((r) => r.matchedFiles.length > 0).length;

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={() => !importing && onClose()}
    >
      <div
        className="bg-white rounded-3xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-3 bg-gray-50/70">
          <div>
            <h2 className="text-lg font-black text-gray-900">
              Масовий залив моделей (Excel + папка з фото)
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Виберіть папку з підпапками моделей (напр. <code>D:\All models</code>) та Excel-таблицю з цінами, розмірами та сантиметрами
            </p>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            className="p-2 rounded-full hover:bg-gray-200 text-gray-500 hover:text-black disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* Step 1: Select Folder & Excel */}
          <div className="grid md:grid-cols-2 gap-4">
            {/* Folder Picker */}
            <div className="border border-gray-200 rounded-2xl p-4 space-y-3 bg-gray-50/50">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-zinc-900 text-white flex items-center justify-center">
                    <FolderOpen className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-sm text-gray-900">1. Папка з фото моделей</div>
                    <div className="text-[11px] text-gray-500">
                      Формат: <code>Модель/photos/*.jpg</code> або <code>Модель/*.jpg</code>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold cursor-pointer transition-colors">
                  <FolderOpen className="w-4 h-4" />
                  <span>{folderCount > 0 ? 'Змінити папку' : 'Вибрати папку з фото'}</span>
                  <input
                    type="file"
                    multiple
                    disabled={importing}
                    onChange={handleFolderSelect}
                    className="hidden"
                    {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                  />
                </label>

                {folderCount > 0 && (
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => downloadTemplateExcel(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                    title="Створити Excel файл, де вже вписані всі знайдені моделі з цієї папки"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Згенерувати Excel ({folderCount} мод.)
                  </button>
                )}
              </div>

              {folderCount > 0 && (
                <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 font-semibold flex items-center gap-2 tabular-nums">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  Знайдено {folderCount} папок моделей ({totalPhotosSelected} фото)
                </div>
              )}
            </div>

            {/* Excel Picker */}
            <div className="border border-gray-200 rounded-2xl p-4 space-y-3 bg-gray-50/50">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-bold text-sm text-gray-900">2. Excel таблиця з даними</div>
                  <div className="text-[11px] text-gray-500">
                    Підтримує <code>.xlsx</code>, <code>.xls</code>, <code>.csv</code> та розміри <code>40 (26,5 см)</code>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition-colors">
                  <Upload className="w-4 h-4" />
                  <span>{excelFileName ? 'Інший Excel файл' : 'Завантажити Excel'}</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    disabled={importing}
                    onChange={handleExcelSelect}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  disabled={importing}
                  onClick={() => downloadTemplateExcel(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-gray-200 hover:border-black text-gray-700 text-xs font-bold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Шаблон Excel
                </button>
              </div>

              {excelFileName && (
                <div className="text-xs text-zinc-800 bg-white border border-gray-200 rounded-xl px-3 py-2 font-semibold flex items-center justify-between gap-2 tabular-nums">
                  <span className="truncate">{excelFileName}</span>
                  <span className="text-emerald-700 shrink-0">{parsedRows.length} моделей</span>
                </div>
              )}
            </div>
          </div>

          {/* Options & Summary */}
          {parsedRows.length > 0 && (
            <div className="bg-gray-50 border border-gray-200 rounded-2xl px-4 py-3 text-xs space-y-2.5">
              {/* Auto-markup row */}
              <div className="flex flex-wrap items-center gap-3 pb-2.5 border-b border-gray-200/80">
                <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-gray-900">
                  <input
                    type="checkbox"
                    checked={applyMarkup}
                    onChange={(e) => setApplyMarkup(e.target.checked)}
                    disabled={importing}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Націнка до собівартості:
                </label>

                {applyMarkup && (
                  <>
                    <label className="inline-flex items-center gap-1.5 font-semibold text-gray-700">
                      <span>Весна/Осінь/Літо +$</span>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        value={regularMarkup}
                        onChange={(e) => setRegularMarkup(Math.max(0, Number(e.target.value) || 0))}
                        disabled={importing}
                        className="w-14 px-2 py-1 rounded-lg border border-gray-300 bg-white font-bold text-center tabular-nums outline-none focus:border-black"
                      />
                    </label>

                    <label className="inline-flex items-center gap-1.5 font-semibold text-gray-700">
                      <span>Зима +$</span>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        value={winterMarkup}
                        onChange={(e) => setWinterMarkup(Math.max(0, Number(e.target.value) || 0))}
                        disabled={importing}
                        className="w-14 px-2 py-1 rounded-lg border border-gray-300 bg-white font-bold text-center tabular-nums outline-none focus:border-black"
                      />
                    </label>

                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-gray-600">
                      <input
                        type="checkbox"
                        checked={roundPrice}
                        onChange={(e) => setRoundPrice(e.target.checked)}
                        disabled={importing}
                        className="w-3.5 h-3.5 accent-black"
                      />
                      Округлити вгору до $0.50
                    </label>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-gray-700">
                  <input
                    type="checkbox"
                    checked={onlyWithPrice}
                    onChange={(e) => setOnlyWithPrice(e.target.checked)}
                    disabled={importing}
                    className="w-4 h-4 accent-black"
                  />
                  Тільки з ціною &gt; $0
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-gray-700">
                  <input
                    type="checkbox"
                    checked={updateExistingPhotos}
                    onChange={(e) => setUpdateExistingPhotos(e.target.checked)}
                    disabled={importing}
                    className="w-4 h-4 accent-black"
                  />
                  Перезаписувати фото в існуючих
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-gray-700">
                  <input
                    type="checkbox"
                    checked={skipWithoutPhotos}
                    onChange={(e) => setSkipWithoutPhotos(e.target.checked)}
                    disabled={importing}
                    className="w-4 h-4 accent-black"
                  />
                  Пропускати без фото
                </label>

                <label className="inline-flex items-center gap-1.5 font-semibold text-gray-700">
                  <span>Категорія за замовч.:</span>
                  <select
                    value={defaultCategory}
                    onChange={(e) => setDefaultCategory(e.target.value)}
                    disabled={importing}
                    className="px-2 py-1 rounded-lg border border-gray-300 bg-white text-xs font-bold outline-none"
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="font-bold text-gray-700 tabular-nums">
                Збіг по фото: <span className="text-emerald-700">{matchedPhotoRowsCount}</span> /{' '}
                {parsedRows.length}
              </div>
              </div>
            </div>
          )}

          {/* Progress Bar */}
          {progress && (
            <div className="bg-zinc-950 text-white rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                <span>
                  {importing
                    ? `Завантаження: ${progress.currentModel} (${progress.current} / ${progress.total})`
                    : `Завершено: ${progress.current} / ${progress.total}`}
                </span>
                <span>
                  Нових: {progress.created} • Оновлено: {progress.updated}
                  {progress.errors > 0 ? ` • Помилок: ${progress.errors}` : ''}
                </span>
              </div>
              <div className="w-full h-2.5 bg-white/15 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-all duration-200"
                  style={{
                    width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Preview Table */}
          {parsedRows.length > 0 && (
            <div className="border border-gray-200 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto max-h-[38vh] overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 bg-gray-100 text-gray-600 uppercase text-[10px] font-bold">
                    <tr>
                      <th className="px-3 py-2.5">Статус</th>
                      <th className="px-3 py-2.5">Модель</th>
                      <th className="px-3 py-2.5">Фото</th>
                      <th className="px-3 py-2.5">Категорія</th>
                      <th className="px-3 py-2.5 text-right">Ціна ($)</th>
                      <th className="px-3 py-2.5">Розміри та см</th>
                      <th className="px-3 py-2.5">Характеристики</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {parsedRows.map((r) => {
                      const hasPhotos =
                        r.matchedFiles.length > 0 || (r.existingProduct?.images?.length || 0) > 0;
                      const sizePreview = r.sizes
                        .map((s) => (r.sizeChart[s] ? `${s} (${r.sizeChart[s]})` : s))
                        .join(', ');
                      const specs = [r.season, r.material, r.sole, r.color, r.lining]
                        .filter(Boolean)
                        .join(' • ');
                      const skipped =
                        (onlyWithPrice && r.price <= 0) || (skipWithoutPhotos && !hasPhotos);

                      return (
                        <tr
                          key={`${r.rowNum}-${r.name}`}
                          className={cn(
                            'hover:bg-gray-50',
                            skipped && 'opacity-40 line-through'
                          )}
                        >
                          <td className="px-3 py-2 whitespace-nowrap">
                            {r.existingProduct ? (
                              <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
                                Оновити
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                Новий
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-bold text-gray-900 whitespace-nowrap">
                            {r.name}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                            {r.matchedFiles.length > 0 ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                                <ImageIcon className="w-3.5 h-3.5" />
                                {r.matchedFiles.length}
                              </span>
                            ) : r.existingProduct?.images?.length ? (
                              <span className="text-gray-500 font-medium">
                                є ({r.existingProduct.images.length})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-amber-600 font-bold">
                                <AlertTriangle className="w-3.5 h-3.5" />0
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-gray-700 whitespace-nowrap">
                            {r.category}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-gray-900 tabular-nums whitespace-nowrap">
                            <div>${r.price}</div>
                            {applyMarkup && r.baseCost > 0 && r.price !== r.baseCost && (
                              <div className="text-[10px] font-medium text-gray-400">
                                собів. ${r.baseCost}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-gray-600 max-w-[260px] truncate" title={sizePreview}>
                            {sizePreview}
                          </td>
                          <td className="px-3 py-2 text-gray-500 max-w-[200px] truncate" title={specs}>
                            {specs || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 bg-gray-50/70 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-gray-500">
            Усі фото автоматично стискаються у WebP перед завантаженням.
          </p>
          <div className="flex items-center gap-2">
            {importing ? (
              <button
                type="button"
                onClick={() => {
                  cancelRef.current = true;
                }}
                className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
              >
                Зупинити
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl bg-white border border-gray-200 hover:border-black text-gray-700 text-xs font-bold"
                >
                  Закрити
                </button>
                <button
                  type="button"
                  disabled={rowsToProcess.length === 0}
                  onClick={handleStartImport}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold disabled:opacity-40 tabular-nums"
                >
                  <Upload className="w-4 h-4" />
                  Залити на сайт ({rowsToProcess.length} мод.)
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
