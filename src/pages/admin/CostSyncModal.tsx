import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Upload,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Calculator,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import { db, doc, writeBatch, Timestamp } from '../../firebase';
import type { Product } from '../../types';
import { useSettings } from '../../context/SettingsContext';
import {
  computeWholesaleFromCost,
  isWinterSeason,
  type MarkupConfig,
} from '../../lib/pricing';
import {
  parseRashodWorkbook,
  normalizeModelKey,
  type RashodEntry,
} from '../../lib/rashodParser';

interface CostSyncModalProps {
  products: Product[];
  onClose: () => void;
}

interface MatchedItem {
  product: Product;
  entry: RashodEntry;
  oldCost: number;
  newCost: number;
  oldPrice: number;
  newPrice: number;
  reasonLabel: string;
  seasonWillBeSet: boolean;
  isChanged: boolean;
  hasZeroLeatherWarning: boolean;
  isManualOverride: boolean;
}

export const CostSyncModal: React.FC<CostSyncModalProps> = ({ products, onClose }) => {
  const { settings } = useSettings();
  const [fileName, setFileName] = useState('');
  const [entries, setEntries] = useState<RashodEntry[]>([]);
  const [sheetsParsed, setSheetsParsed] = useState<string[]>([]);
  const [rateUsd, setRateUsd] = useState<number | undefined>();
  const [markupRegular, setMarkupRegular] = useState<number>(settings.markupRegular ?? 9);
  const [markupWinter, setMarkupWinter] = useState<number>(settings.markupWinter ?? 11);
  const [roundHalf, setRoundHalf] = useState<boolean>(settings.roundMarkupPrice ?? true);
  const [overwriteManual, setOverwriteManual] = useState(false);
  const [showUnchanged, setShowUnchanged] = useState(false);
  const [showUnmatched, setShowUnmatched] = useState(false);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !applying) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applying, onClose]);

  const markupConfig: MarkupConfig = useMemo(
    () => ({
      markupRegular: Number(markupRegular) || 0,
      markupWinter: Number(markupWinter) || 0,
      roundMarkupPrice: roundHalf,
    }),
    [markupRegular, markupWinter, roundHalf]
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buf = await file.arrayBuffer();
      const parsed = parseRashodWorkbook(buf);
      if (parsed.entries.length === 0) {
        toast.error(
          'Не знайдено моделей на аркушах «Лето», «Осень Весна» або «Зима». Перевірте файл.'
        );
        return;
      }
      setFileName(file.name);
      setEntries(parsed.entries);
      setSheetsParsed(parsed.sheetsParsed);
      setRateUsd(parsed.rateUsd);

      // By default, exclude models where leather price in Excel is 0 (likely missing formula data)
      const autoExclude = new Set<string>();
      const entriesByKey = new Map<string, RashodEntry[]>();
      for (const en of parsed.entries) {
        const list = entriesByKey.get(en.key) || [];
        list.push(en);
        entriesByKey.set(en.key, list);
      }
      for (const p of products) {
        const candidates = entriesByKey.get(normalizeModelKey(p.name));
        if (!candidates?.length) continue;
        const chosen = pickBestEntryForProduct(p, candidates);
        if (chosen.zeroLeatherWarning) autoExclude.add(p.id);
      }
      setExcludedIds(autoExclude);

      toast.success(
        `Прочитано ${parsed.entries.length} моделей з аркушів: ${parsed.sheetsParsed.join(', ')}`
      );
    } catch (err) {
      console.error('Rashod parse error:', err);
      toast.error('Помилка читання Excel-файлу');
    }
  };

  function pickBestEntryForProduct(product: Product, candidates: RashodEntry[]): RashodEntry {
    if (candidates.length === 1) return candidates[0];
    // Prefer matching season sheet if product already has a season
    if (product.season) {
      const prodWinter = isWinterSeason(product.season);
      const prodSummer = product.season.toLowerCase().includes('літ');
      const exactSeason = candidates.filter((c) => {
        if (prodWinter) return c.season === 'Зима';
        if (prodSummer) return c.season === 'Літо';
        return c.season === 'Весна-Осінь';
      });
      if (exactSeason.length > 0) {
        // Among same-sheet duplicates, take the highest cost to avoid underpricing
        return exactSeason.reduce((a, b) => (b.costPrice > a.costPrice ? b : a));
      }
    }
    return candidates.reduce((a, b) => (b.costPrice > a.costPrice ? b : a));
  }

  const { matched, unmatchedExcelCount, unmatchedExcelNames } = useMemo(() => {
    if (entries.length === 0) {
      return {
        matched: [] as MatchedItem[],
        unmatchedExcelCount: 0,
        unmatchedExcelNames: [] as string[],
      };
    }

    const entriesByKey = new Map<string, RashodEntry[]>();
    for (const en of entries) {
      const list = entriesByKey.get(en.key) || [];
      list.push(en);
      entriesByKey.set(en.key, list);
    }

    const matchedKeys = new Set<string>();
    const list: MatchedItem[] = [];

    for (const p of products) {
      const key = normalizeModelKey(p.name);
      const candidates = entriesByKey.get(key);
      if (!candidates || candidates.length === 0) continue;

      matchedKeys.add(key);
      const entry = pickBestEntryForProduct(p, candidates);
      const effectiveSeason = entry.season;
      const calc = computeWholesaleFromCost(entry.costPrice, effectiveSeason, markupConfig);

      const oldCost = p.costPrice ?? 0;
      const oldPrice = p.price ?? 0;
      const isManualOverride = Boolean(p.manualPrice);
      const targetPrice = isManualOverride && !overwriteManual ? oldPrice : calc.price;
      const seasonWillBeSet = !p.season || p.season !== entry.season;
      const isChanged =
        Math.abs(oldCost - entry.costPrice) > 0.005 ||
        Math.abs(oldPrice - targetPrice) > 0.005 ||
        seasonWillBeSet;

      list.push({
        product: p,
        entry,
        oldCost,
        newCost: entry.costPrice,
        oldPrice,
        newPrice: targetPrice,
        reasonLabel:
          isManualOverride && !overwriteManual ? 'Ручна ціна (не чіпаємо)' : calc.reasonLabel,
        seasonWillBeSet,
        isChanged,
        hasZeroLeatherWarning: entry.zeroLeatherWarning,
        isManualOverride,
      });
    }

    // Sort: changed & clean first, then warnings, then unchanged
    list.sort((a, b) => {
      if (a.isChanged !== b.isChanged) return a.isChanged ? -1 : 1;
      if (a.hasZeroLeatherWarning !== b.hasZeroLeatherWarning)
        return a.hasZeroLeatherWarning ? 1 : -1;
      return a.product.name.localeCompare(b.product.name, undefined, { numeric: true });
    });

    const unmatchedExcelNames: string[] = [];
    for (const [key, list] of entriesByKey.entries()) {
      if (!matchedKeys.has(key) && list[0]) {
        unmatchedExcelNames.push(list[0].model);
      }
    }
    unmatchedExcelNames.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const unmatchedExcelCount = unmatchedExcelNames.length;
    return { matched: list, unmatchedExcelCount, unmatchedExcelNames };
  }, [entries, products, markupConfig, overwriteManual]);

  const changedItems = useMemo(() => matched.filter((m) => m.isChanged), [matched]);
  const selectedToApply = useMemo(
    () => changedItems.filter((m) => !excludedIds.has(m.product.id)),
    [changedItems, excludedIds]
  );
  const allChangedSelected =
    changedItems.length > 0 && selectedToApply.length === changedItems.length;
  const toggleAllChanged = () => {
    if (allChangedSelected) {
      setExcludedIds(new Set(changedItems.map((m) => m.product.id)));
    } else {
      setExcludedIds(new Set());
    }
  };
  const warningCount = useMemo(
    () => changedItems.filter((m) => m.hasZeroLeatherWarning).length,
    [changedItems]
  );

  const visibleItems = showUnchanged ? matched : changedItems;

  const toggleItem = (id: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleApply = async () => {
    if (selectedToApply.length === 0) {
      toast.info('Немає вибраних змін для застосування');
      return;
    }

    setApplying(true);
    try {
      let batch = writeBatch(db);
      let ops = 0;
      const now = Timestamp.now();

      for (const item of selectedToApply) {
        batch.set(
          doc(db, 'product_costs', item.product.id),
          {
            costPrice: item.newCost,
            manualPrice: item.isManualOverride && !overwriteManual,
            updatedAt: now,
          },
          { merge: true }
        );
        ops += 1;

        if (Math.abs(item.oldPrice - item.newPrice) > 0.005) {
          batch.set(
            doc(db, 'product_prices', item.product.id),
            { price: item.newPrice, updatedAt: now },
            { merge: true }
          );
          ops += 1;
        }

        if (item.seasonWillBeSet) {
          batch.update(doc(db, 'products', item.product.id), {
            season: item.entry.season,
          });
          ops += 1;
        }

        if (ops >= 380) {
          await batch.commit();
          batch = writeBatch(db);
          ops = 0;
        }
      }

      if (ops > 0) await batch.commit();

      toast.success(`Оновлено ціни та собівартість для ${selectedToApply.length} моделей!`);
      onClose();
    } catch (err) {
      console.error('Cost sync apply error:', err);
      toast.error('Помилка збереження цін. Перевірте права доступу.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={() => !applying && onClose()}
    >
      <div
        className="bg-white rounded-3xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 bg-gray-50/70 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-gray-900 flex items-center gap-2">
              <RefreshCw className="w-5 h-5 text-emerald-600" />
              Оновити ціни з файлу «Расход»
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Читає аркуші <strong>Лето</strong>, <strong>Осень Весна</strong> та{' '}
              <strong>Зима</strong>. Фото, категорії, колодки та розміри не змінюються.
            </p>
          </div>
          <button
            type="button"
            disabled={applying}
            onClick={onClose}
            className="p-2 rounded-full hover:bg-gray-200 text-gray-500 hover:text-black disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* File Upload + Markup Controls */}
          <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold cursor-pointer transition-colors">
                <Upload className="w-4 h-4" />
                <span>{fileName ? 'Вибрати інший файл «Расход»' : 'Завантажити файл «Расход.xlsx»'}</span>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  disabled={applying}
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              {fileName && (
                <div className="text-xs text-gray-600 flex flex-wrap items-center gap-2">
                  <span className="font-bold text-gray-900">{fileName}</span>
                  <span>• Аркуші: {sheetsParsed.join(', ')}</span>
                  {rateUsd && <span>• Курс в Excel: {rateUsd} ₴</span>}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-gray-200/80 text-xs">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-gray-700">
                <Calculator className="w-3.5 h-3.5 text-emerald-600" />
                Націнки:
              </span>
              <label className="inline-flex items-center gap-1 bg-white border border-gray-300 rounded-lg px-2 py-1 font-semibold text-gray-700">
                <span>Літо / Весна-Осінь: +$</span>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  value={markupRegular}
                  onChange={(e) => setMarkupRegular(Math.max(0, Number(e.target.value) || 0))}
                  className="w-12 text-right font-extrabold text-gray-900 outline-none tabular-nums"
                />
              </label>
              <label className="inline-flex items-center gap-1 bg-white border border-gray-300 rounded-lg px-2 py-1 font-semibold text-gray-700">
                <span>Зима: +$</span>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  value={markupWinter}
                  onChange={(e) => setMarkupWinter(Math.max(0, Number(e.target.value) || 0))}
                  className="w-12 text-right font-extrabold text-gray-900 outline-none tabular-nums"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={roundHalf}
                  onChange={(e) => setRoundHalf(e.target.checked)}
                  className="w-3.5 h-3.5 accent-black"
                />
                Округляти вгору до $0.50
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-gray-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overwriteManual}
                  onChange={(e) => setOverwriteManual(e.target.checked)}
                  className="w-3.5 h-3.5 accent-black"
                />
                Перерахувати й ручні ціни
              </label>
            </div>
          </div>

          {/* Summary Badges */}
          {entries.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-3 py-1 rounded-full bg-gray-100 text-gray-800 font-bold tabular-nums">
                  Збіглося з сайтом: {matched.length}
                </span>
                <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold tabular-nums">
                  Змін: {changedItems.length} (вибрано: {selectedToApply.length})
                </span>
                {warningCount > 0 && (
                  <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-900 font-bold tabular-nums inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Шкіра = 0 в Excel: {warningCount} (зняті автоматично)
                  </span>
                )}
                {unmatchedExcelCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowUnmatched((v) => !v)}
                    className="px-3 py-1 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold tabular-nums transition-colors"
                    title="Натисніть, щоб переглянути моделі з Excel, яких немає на сайті"
                  >
                    Немає на сайті: {unmatchedExcelCount} {showUnmatched ? '▲' : '▼'}
                  </button>
                )}
              </div>

              <label className="inline-flex items-center gap-1.5 text-gray-600 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={showUnchanged}
                  onChange={(e) => setShowUnchanged(e.target.checked)}
                  className="w-3.5 h-3.5 accent-black"
                />
                Показати без змін ({matched.length - changedItems.length})
              </label>
            </div>
          )}

          {showUnmatched && unmatchedExcelNames.length > 0 && (
            <div className="bg-gray-50 border border-gray-200 rounded-2xl p-3 text-xs space-y-1.5">
              <div className="font-bold text-gray-700">
                Моделі з Excel, які не знайдено на сайті ({unmatchedExcelNames.length}):
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {unmatchedExcelNames.map((name) => (
                  <span
                    key={name}
                    className="px-2 py-0.5 rounded-md bg-white border border-gray-200 text-gray-700 font-mono text-[11px]"
                  >
                    {name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Diff Table */}
          {entries.length > 0 && (
            <div className="border border-gray-200 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto max-h-[45vh] overflow-y-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-gray-100 text-gray-600 font-bold sticky top-0 z-10">
                    <tr>
                      <th className="py-2 px-3 w-9 text-center">
                        <input
                          type="checkbox"
                          checked={allChangedSelected}
                          onChange={toggleAllChanged}
                          disabled={changedItems.length === 0}
                          className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer"
                          title={allChangedSelected ? 'Зняти всі' : 'Вибрати всі змінені'}
                        />
                      </th>
                      <th className="py-2 px-3 text-left">Модель</th>
                      <th className="py-2 px-3 text-left">Аркуш / Сезон</th>
                      <th className="py-2 px-3 text-right">Собівартість ($)</th>
                      <th className="py-2 px-3 text-right">Опт ($)</th>
                      <th className="py-2 px-3 text-left">Підстава</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {visibleItems.map((item) => {
                      const checked = item.isChanged && !excludedIds.has(item.product.id);
                      const priceUp = item.newPrice > item.oldPrice;
                      const priceDown = item.newPrice < item.oldPrice;
                      return (
                        <tr
                          key={item.product.id}
                          className={cn(
                            'hover:bg-gray-50/80',
                            item.hasZeroLeatherWarning && 'bg-amber-50/50',
                            !item.isChanged && 'opacity-50'
                          )}
                        >
                          <td className="py-2 px-3 text-center">
                            {item.isChanged ? (
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleItem(item.product.id)}
                                className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer"
                              />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-gray-300 mx-auto" />
                            )}
                          </td>
                          <td className="py-2 px-3 font-bold text-gray-900">
                            {item.product.name}
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={cn(
                                'px-2 py-0.5 rounded-full text-[10px] font-bold',
                                item.entry.season === 'Зима'
                                  ? 'bg-sky-100 text-sky-800'
                                  : item.entry.season === 'Літо'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-100 text-emerald-800'
                              )}
                            >
                              {item.entry.season}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                            {item.oldCost > 0 ? (
                              <span className="text-gray-400">${item.oldCost}</span>
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                            <ArrowRight className="w-3 h-3 inline mx-1 text-gray-400" />
                            <span className="font-bold text-gray-800">${item.newCost}</span>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                            <span className="text-gray-400">${item.oldPrice}</span>
                            <ArrowRight className="w-3 h-3 inline mx-1 text-gray-400" />
                            <span
                              className={cn(
                                'font-black',
                                priceUp
                                  ? 'text-emerald-700'
                                  : priceDown
                                    ? 'text-rose-600'
                                    : 'text-gray-900'
                              )}
                            >
                              ${item.newPrice}
                            </span>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-gray-600">
                                {item.reasonLabel}
                              </span>
                              {item.hasZeroLeatherWarning && (
                                <span
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold"
                                  title="У файлі «Расход» в рядку «Кожа 1» ціна дорівнює 0 — перевірте, чи не занижена собівартість"
                                >
                                  <AlertTriangle className="w-3 h-3" />
                                  Шкіра = 0
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}

                    {visibleItems.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-gray-400 font-medium">
                          Усі ціни вже актуальні!
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 bg-gray-50/70 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={applying}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 text-xs font-bold"
          >
            Закрити
          </button>

          <button
            type="button"
            disabled={applying || selectedToApply.length === 0}
            onClick={handleApply}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors disabled:opacity-40 inline-flex items-center gap-2 tabular-nums"
          >
            <RefreshCw className={cn('w-3.5 h-3.5', applying && 'animate-spin')} />
            {applying
              ? 'Оновлюємо ціни...'
              : `Оновити ${selectedToApply.length} моделей`}
          </button>
        </div>
      </div>
    </div>
  );
};
