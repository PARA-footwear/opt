import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Save, X, CheckSquare, Square, RotateCcw, Trash2, Calculator, ChevronLeft, ChevronRight, ArrowUp, ArrowDown, ArrowUpDown, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import { db, doc, setDoc, deleteField } from '../../firebase';
import {
  AVAILABLE_SIZES,
  type Product,
  type ProductBadge,
} from '../../types';
import { lastPresetToSizeChart } from '../../lib/lastPresets';
import { computeWholesaleFromCost, type MarkupConfig } from '../../lib/pricing';
import { useSettings } from '../../context/SettingsContext';
import { getEditableSizes, sortSizes } from '../../lib/sizes';
import { CustomSizeAdder } from '../../components/CustomSizeAdder';

export interface BulkDraft {
  name: string;
  price: number;
  costPrice: number;
  manualPrice: boolean;
  category: string;
  inStock: boolean;
  badge: ProductBadge;
  sizes: string[];
  sizeChart: Record<string, string>;
  lastName: string;
  season: string;
  material: string;
  color: string;
  lining: string;
}

const SIZE_PRESETS: Record<string, string[]> = {
  '40-45': ['40', '41', '42', '43', '44', '45'],
  '40-46': ['40', '41', '42', '43', '44', '45', '46'],
  '39-46': [...AVAILABLE_SIZES],
};

function sameSizes(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

function formatSizesCompact(sizes: string[]): string {
  if (!sizes.length) return '—';
  const sorted = [...sizes].sort((a, b) => Number(a) - Number(b));
  return sorted.length > 1
    ? `${sorted[0]}–${sorted[sorted.length - 1]} (${sorted.length})`
    : sorted[0];
}

interface BulkProductSheetProps {
  products: Product[];
  filteredProducts: Product[];
  drafts: Record<string, BulkDraft>;
  setDrafts: React.Dispatch<React.SetStateAction<Record<string, BulkDraft>>>;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
  onBulkDelete: (ids: string[]) => Promise<void>;
}

export const BulkProductSheet: React.FC<BulkProductSheetProps> = ({
  products,
  filteredProducts,
  drafts,
  setDrafts,
  saving,
  onSave,
  onCancel,
  onBulkDelete,
}) => {
  const { settings, categories, seasons, materials, colors, linings, shoeLasts } = useSettings();
  const findLast = (idOrName: string) =>
    shoeLasts.find((l) => l.id === idOrName || l.name === idOrName);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastClickedIdx, setLastClickedIdx] = useState<number | null>(null);
  const [isDragSelecting, setIsDragSelecting] = useState(false);
  const [confirmDeleteSelected, setConfirmDeleteSelected] = useState(false);
  const [deletingSelected, setDeletingSelected] = useState(false);
  const [showBulkTools, setShowBulkTools] = useState(false);
  const [showMarkupBar, setShowMarkupBar] = useState(false);
  const [quickFilter, setQuickFilter] = useState<'all' | 'missing_any' | 'missing_price'>('all');
  const [sortBy, setSortBy] = useState<{
    field:
      | 'name'
      | 'category'
      | 'costPrice'
      | 'price'
      | 'inStock'
      | 'lastName'
      | 'sizes'
      | 'season'
      | 'material'
      | 'color'
      | 'lining'
      | 'badge';
    dir: 'asc' | 'desc';
  } | null>(null);
  const [sizeEditorProduct, setSizeEditorProduct] = useState<Product | null>(null);
  const [hoverPreview, setHoverPreview] = useState<{
    src: string;
    name: string;
    subtitle: string;
    photoCount: number;
    x: number;
    y: number;
  } | null>(null);
  const [lightbox, setLightbox] = useState<{
    images: string[];
    name: string;
    index: number;
  } | null>(null);
  const dragModeRef = useRef<'select' | 'deselect'>('select');
  const dragStartYRef = useRef<number>(0);
  const priceInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
      else if (e.key === 'ArrowRight' && lightbox.images.length > 1) {
        setLightbox((prev) =>
          prev ? { ...prev, index: (prev.index + 1) % prev.images.length } : null
        );
      } else if (e.key === 'ArrowLeft' && lightbox.images.length > 1) {
        setLightbox((prev) =>
          prev
            ? { ...prev, index: (prev.index - 1 + prev.images.length) % prev.images.length }
            : null
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox]);

  // Base markup rules (persisted in settings/store)
  const [markupRegular, setMarkupRegular] = useState<number>(settings.markupRegular ?? 9);
  const [markupWinter, setMarkupWinter] = useState<number>(settings.markupWinter ?? 11);
  const [roundMarkupPrice, setRoundMarkupPrice] = useState<boolean>(
    settings.roundMarkupPrice ?? true
  );
  const [savingMarkup, setSavingMarkup] = useState(false);

  useEffect(() => {
    setMarkupRegular(settings.markupRegular ?? 9);
    setMarkupWinter(settings.markupWinter ?? 11);
    setRoundMarkupPrice(settings.roundMarkupPrice ?? true);
  }, [settings.markupRegular, settings.markupWinter, settings.roundMarkupPrice]);

  const markupConfig: MarkupConfig = useMemo(
    () => ({
      markupRegular: Number(markupRegular) || 0,
      markupWinter: Number(markupWinter) || 0,
      roundMarkupPrice,
    }),
    [markupRegular, markupWinter, roundMarkupPrice]
  );

  const handleSaveAndRecalcMarkup = async () => {
    setSavingMarkup(true);
    try {
      await Promise.all([
        setDoc(
          doc(db, 'settings', 'admin'),
          {
            markupRegular: markupConfig.markupRegular,
            markupWinter: markupConfig.markupWinter,
            roundMarkupPrice: markupConfig.roundMarkupPrice,
          },
          { merge: true }
        ),
        setDoc(
          doc(db, 'settings', 'store'),
          {
            markupRegular: deleteField(),
            markupWinter: deleteField(),
            roundMarkupPrice: deleteField(),
          },
          { merge: true }
        ),
      ]);

      let recalculated = 0;
      setDrafts((prev) => {
        const next = { ...prev };
        for (const p of products) {
          const current = next[p.id] || getDraft(p);
          if (current.costPrice > 0 && !current.manualPrice) {
            const calc = computeWholesaleFromCost(
              current.costPrice,
              current.season,
              markupConfig
            );
            if (current.price !== calc.price) {
              next[p.id] = { ...current, price: calc.price };
              recalculated += 1;
            }
          }
        }
        return next;
      });

      toast.success(
        recalculated > 0
          ? `Націнки збережено! Перераховано ${recalculated} моделей — натисніть «Зберегти зміни»`
          : 'Базові націнки збережено!'
      );
    } catch (err) {
      console.error('Save markup settings error:', err);
      toast.error('Помилка збереження націнок');
    } finally {
      setSavingMarkup(false);
    }
  };

  // Bulk toolbar inputs
  const [bulkPrice, setBulkPrice] = useState('');
  const [bulkDelta, setBulkDelta] = useState('');

  useEffect(() => {
    const stopDrag = () => setIsDragSelecting(false);
    window.addEventListener('mouseup', stopDrag);
    return () => window.removeEventListener('mouseup', stopDrag);
  }, []);

  useEffect(() => {
    if (selectedIds.size === 0) setConfirmDeleteSelected(false);
  }, [selectedIds.size]);

  const getDraft = (p: Product): BulkDraft =>
    drafts[p.id] || {
      name: p.name,
      price: p.price ?? 0,
      costPrice: p.costPrice ?? 0,
      manualPrice: Boolean(p.manualPrice),
      category: p.category,
      inStock: p.inStock,
      badge: p.badge || 'none',
      sizes: p.sizes || [],
      sizeChart: p.sizeChart ? { ...p.sizeChart } : {},
      lastName: p.lastName || '',
      season: p.season || '',
      material: p.material || '',
      color: p.color || '',
      lining: p.lining || '',
    };

  const hasMissingPrice = (p: Product) => {
    const d = getDraft(p);
    return !d.price || Number(d.price) <= 0;
  };

  const hasMissingAny = (p: Product) => {
    const d = getDraft(p);
    return (
      !d.price ||
      Number(d.price) <= 0 ||
      !d.season ||
      !d.material ||
      !d.color ||
      !d.lining ||
      !d.sizes.length ||
      p.images.length === 0
    );
  };

  // Filter rows by saved product data so rows never vanish mid-typing
  const hasSavedMissingPrice = (p: Product) => !p.price || Number(p.price) <= 0;

  const hasSavedMissingAny = (p: Product) =>
    !p.price ||
    Number(p.price) <= 0 ||
    !p.season ||
    !p.material ||
    !p.color ||
    !p.lining ||
    !p.sizes?.length ||
    p.images.length === 0;

  const missingPriceCount = useMemo(
    () => filteredProducts.filter((p) => hasMissingPrice(p)).length,
    [filteredProducts, drafts]
  );

  const missingAnyCount = useMemo(
    () => filteredProducts.filter((p) => hasMissingAny(p)).length,
    [filteredProducts, drafts]
  );

  const toggleSort = (
    field:
      | 'name'
      | 'category'
      | 'costPrice'
      | 'price'
      | 'inStock'
      | 'lastName'
      | 'sizes'
      | 'season'
      | 'material'
      | 'color'
      | 'lining'
      | 'badge'
  ) => {
    setSortBy((prev) => {
      if (!prev || prev.field !== field) return { field, dir: 'asc' };
      if (prev.dir === 'asc') return { field, dir: 'desc' };
      return null;
    });
  };

  const renderSortIcon = (field: string) => {
    if (!sortBy || sortBy.field !== field) {
      return <ArrowUpDown className="w-3 h-3 text-gray-400 opacity-60 shrink-0" />;
    }
    return sortBy.dir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-black shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-black shrink-0" />
    );
  };

  const visibleProducts = useMemo(() => {
    let list = filteredProducts;
    if (quickFilter === 'missing_price') {
      list = filteredProducts.filter((p) => hasSavedMissingPrice(p));
    } else if (quickFilter === 'missing_any') {
      list = filteredProducts.filter((p) => hasSavedMissingAny(p));
    }
    if (!sortBy) return list;

    const { field, dir } = sortBy;
    const mul = dir === 'asc' ? 1 : -1;
    // Sort by saved product fields so rows never jump mid-typing
    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (field) {
        case 'costPrice':
          cmp = (a.costPrice ?? 0) - (b.costPrice ?? 0);
          break;
        case 'price':
          cmp = (a.price ?? 0) - (b.price ?? 0);
          break;
        case 'inStock':
          cmp = (a.inStock ? 1 : 0) - (b.inStock ? 1 : 0);
          break;
        case 'sizes':
          cmp = (a.sizes?.length ?? 0) - (b.sizes?.length ?? 0);
          break;
        case 'name':
        case 'category':
        case 'lastName':
        case 'season':
        case 'material':
        case 'color':
        case 'lining':
        case 'badge':
          cmp = (a[field] || '').localeCompare(b[field] || '', 'uk', { numeric: true });
          break;
      }
      if (cmp !== 0) return cmp * mul;
      return a.name.localeCompare(b.name, 'uk', { numeric: true });
    });
  }, [filteredProducts, quickFilter, sortBy]);

  const updateRow = (id: string, p: Product, patch: Partial<BulkDraft>) => {
    const applyToMultiple =
      selectedIds.size > 1 && selectedIds.has(id) && !('name' in patch);

    if (!applyToMultiple) {
      setDrafts((prev) => ({
        ...prev,
        [id]: { ...(prev[id] || getDraft(p)), ...patch },
      }));
      return;
    }

    setDrafts((prev) => {
      const next = { ...prev };
      for (const item of products) {
        if (!selectedIds.has(item.id)) continue;
        const cur = next[item.id] || getDraft(item);

        if ('season' in patch && patch.season !== undefined) {
          const nextSeason = patch.season;
          if (cur.costPrice > 0 && !cur.manualPrice) {
            const calc = computeWholesaleFromCost(cur.costPrice, nextSeason, markupConfig);
            next[item.id] = { ...cur, season: nextSeason, price: calc.price };
          } else {
            next[item.id] = { ...cur, season: nextSeason };
          }
        } else if ('costPrice' in patch && patch.costPrice !== undefined) {
          const nextCost = patch.costPrice;
          if (nextCost > 0) {
            const calc = computeWholesaleFromCost(nextCost, cur.season, markupConfig);
            next[item.id] = { ...cur, costPrice: nextCost, price: calc.price, manualPrice: false };
          } else {
            next[item.id] = { ...cur, costPrice: 0, manualPrice: false };
          }
        } else if (patch.manualPrice === false && 'price' in patch) {
          if (cur.costPrice > 0) {
            const calc = computeWholesaleFromCost(cur.costPrice, cur.season, markupConfig);
            next[item.id] = { ...cur, price: calc.price, manualPrice: false };
          } else {
            next[item.id] = { ...cur, manualPrice: false };
          }
        } else {
          next[item.id] = { ...cur, ...patch };
        }
      }
      return next;
    });
  };

  const changedCount = useMemo(() => {
    let count = 0;
    for (const p of products) {
      const d = drafts[p.id];
      if (!d) continue;
      if (
        p.name !== d.name.trim() ||
        (p.price ?? 0) !== Number(d.price) ||
        (p.costPrice ?? 0) !== Number(d.costPrice || 0) ||
        Boolean(p.manualPrice) !== Boolean(d.manualPrice) ||
        p.category !== d.category ||
        p.inStock !== d.inStock ||
        (p.badge || 'none') !== d.badge ||
        !sameSizes(p.sizes || [], d.sizes || []) ||
        JSON.stringify(p.sizeChart || {}) !== JSON.stringify(d.sizeChart || {}) ||
        (p.lastName || '') !== (d.lastName || '') ||
        (p.season || '') !== (d.season || '') ||
        (p.material || '') !== (d.material || '') ||
        (p.color || '') !== (d.color || '') ||
        (p.lining || '') !== (d.lining || '')
      ) {
        count += 1;
      }
    }
    return count;
  }, [products, drafts]);

  const allFilteredSelected =
    visibleProducts.length > 0 && visibleProducts.every((p) => selectedIds.has(p.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        visibleProducts.forEach((p) => next.delete(p.id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        visibleProducts.forEach((p) => next.add(p.id));
        return next;
      });
    }
  };

  const handleRowSelectClick = (idx: number, id: string, shiftKey: boolean) => {
    if (shiftKey && lastClickedIdx !== null) {
      const start = Math.min(lastClickedIdx, idx);
      const end = Math.max(lastClickedIdx, idx);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (let i = start; i <= end; i++) {
          if (visibleProducts[i]) next.add(visibleProducts[i].id);
        }
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      setLastClickedIdx(idx);
    }
  };

  const handleRowMouseDown = (idx: number, id: string, e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (e.shiftKey) {
      e.preventDefault();
      handleRowSelectClick(idx, id, true);
      return;
    }
    e.preventDefault();
    const willSelect = !selectedIds.has(id);
    dragModeRef.current = willSelect ? 'select' : 'deselect';
    dragStartYRef.current = e.clientY;
    setIsDragSelecting(true);
    setLastClickedIdx(idx);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (willSelect) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const handleRowMouseEnter = (id: string, e: React.MouseEvent) => {
    if (!isDragSelecting || e.buttons !== 1) return;
    // Ignore spurious mouseenter caused by toolbar/layout shift while cursor hasn't moved
    if (Math.abs(e.clientY - dragStartYRef.current) < 8) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (dragModeRef.current === 'select') next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const applyToSelected = (updater: (d: BulkDraft) => Partial<BulkDraft>, label: string) => {
    if (selectedIds.size === 0) {
      toast.error('Спочатку виділіть рядки (клік, Shift+клік або потягніть мишкою)');
      return;
    }
    setDrafts((prev) => {
      const next = { ...prev };
      for (const p of products) {
        if (!selectedIds.has(p.id)) continue;
        const current = next[p.id] || getDraft(p);
        next[p.id] = { ...current, ...updater(current) };
      }
      return next;
    });
    toast.success(`${label} (${selectedIds.size} шт.)`);
  };

  const handleApplyExactPrice = () => {
    const val = Number(bulkPrice.replace(',', '.'));
    if (bulkPrice.trim() === '' || isNaN(val) || val < 0) {
      toast.error('Введіть коректну ціну');
      return;
    }
    applyToSelected(
      (d) => ({ price: val, manualPrice: d.costPrice > 0 }),
      `Ціну $${val} встановлено`
    );
    setBulkPrice('');
  };

  const handleApplyDeltaPrice = (mode: 'usd' | 'pct') => {
    const raw = Number(bulkDelta.replace(',', '.'));
    if (bulkDelta.trim() === '' || isNaN(raw) || raw === 0) {
      toast.error('Введіть число, напр. 2 або -1');
      return;
    }
    applyToSelected(
      (d) => {
        const nextPrice =
          mode === 'usd'
            ? Math.max(0, Number((d.price + raw).toFixed(2)))
            : Math.max(0, Number((d.price * (1 + raw / 100)).toFixed(2)));
        return { price: nextPrice, manualPrice: d.costPrice > 0 };
      },
      mode === 'usd'
        ? `Ціну змінено на ${raw > 0 ? `+${raw}` : raw}$`
        : `Ціну змінено на ${raw > 0 ? `+${raw}` : raw}%`
    );
    setBulkDelta('');
  };

  const handlePricePaste = (startIdx: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length <= 1) return;

    e.preventDefault();
    let filled = 0;
    setDrafts((prev) => {
      const next = { ...prev };
      for (let i = 0; i < lines.length; i++) {
        const target = visibleProducts[startIdx + i];
        if (!target) break;
        const val = Number(lines[i].replace(',', '.').replace(/[^\d.-]/g, ''));
        if (isNaN(val) || val < 0) continue;
        const current = next[target.id] || getDraft(target);
        next[target.id] = {
          ...current,
          price: val,
          manualPrice: current.costPrice > 0,
        };
        filled += 1;
      }
      return next;
    });
    if (filled > 0) {
      toast.success(`Вставлено ціни для ${filled} рядків з буфера`);
    }
  };

  const handlePriceKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextProd = visibleProducts[idx + 1];
      if (nextProd) {
        const el = priceInputRefs.current[nextProd.id];
        el?.focus();
        el?.select();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevProd = visibleProducts[idx - 1];
      if (prevProd) {
        const el = priceInputRefs.current[prevProd.id];
        el?.focus();
        el?.select();
      }
    }
  };

  const handleResetChanges = () => {
    if (changedCount > 0 && !window.confirm(`Скинути всі незбережені зміни (${changedCount} шт.)?`)) {
      return;
    }
    const fresh: Record<string, BulkDraft> = {};
    products.forEach((p) => {
      fresh[p.id] = {
        name: p.name,
        price: p.price ?? 0,
        costPrice: p.costPrice ?? 0,
        manualPrice: Boolean(p.manualPrice),
        category: p.category,
        inStock: p.inStock,
        badge: p.badge || 'none',
        sizes: p.sizes || [],
        sizeChart: p.sizeChart ? { ...p.sizeChart } : {},
        lastName: p.lastName || '',
        season: p.season || '',
        material: p.material || '',
        color: p.color || '',
        lining: p.lining || '',
      };
    });
    setDrafts(fresh);
    toast.info('Зміни скинуто');
  };

  const handleConfirmDeleteSelected = async () => {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    setDeletingSelected(true);
    try {
      await onBulkDelete(ids);
      setSelectedIds(new Set());
      setConfirmDeleteSelected(false);
    } finally {
      setDeletingSelected(false);
    }
  };

  return (
    <div className="bg-white border border-gray-300 rounded-2xl overflow-hidden shadow-sm select-none">
      {/* Excel Top Formula / Action Bar */}
      <div className="bg-[#f3f4f6] border-b border-gray-300 px-3 py-2 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg bg-zinc-900 text-white text-xs font-bold tabular-nums overflow-hidden">
              <span className="px-2.5 py-1">
                Виділено: {selectedIds.size} / {visibleProducts.length}
              </span>
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="inline-flex items-center gap-0.5 px-2 py-1 bg-zinc-700 hover:bg-zinc-600 text-white transition-colors border-l border-zinc-600"
                  title="Зняти виділення з усіх вибраних рядків"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Зняти</span>
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-gray-300 hover:border-black text-xs font-bold text-gray-800"
            >
              {allFilteredSelected ? (
                <>
                  <Square className="w-3.5 h-3.5" /> Зняти всі
                </>
              ) : (
                <>
                  <CheckSquare className="w-3.5 h-3.5" /> Всі ({visibleProducts.length})
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                setQuickFilter((f) => (f === 'missing_price' ? 'all' : 'missing_price'))
              }
              className={cn(
                'px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums transition-colors',
                quickFilter === 'missing_price'
                  ? 'bg-red-600 border-red-600 text-white'
                  : 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'
              )}
            >
              Без ціни ({missingPriceCount})
            </button>

            <button
              type="button"
              onClick={() =>
                setQuickFilter((f) => (f === 'missing_any' ? 'all' : 'missing_any'))
              }
              className={cn(
                'px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums transition-colors',
                quickFilter === 'missing_any'
                  ? 'bg-red-600 border-red-600 text-white'
                  : 'bg-white border-red-200 text-red-700 hover:bg-red-50'
              )}
            >
              З пропусками ({missingAnyCount})
            </button>

            {selectedIds.size > 0 &&
              (confirmDeleteSelected ? (
                <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-300 px-2.5 py-1 rounded-lg">
                  <span className="text-[11px] font-bold text-red-800">
                    Видалити {selectedIds.size} шт.?
                  </span>
                  <button
                    type="button"
                    disabled={deletingSelected}
                    onClick={handleConfirmDeleteSelected}
                    className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold disabled:opacity-50"
                  >
                    {deletingSelected ? '...' : 'Так'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSelected(false)}
                    className="px-2 py-0.5 rounded bg-white border border-gray-200 text-gray-600 text-[11px] font-bold"
                  >
                    Ні
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteSelected(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-red-200 hover:bg-red-50 text-red-600 text-xs font-bold"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Видалити ({selectedIds.size})
                </button>
              ))}

            <button
              type="button"
              onClick={() => setShowBulkTools((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors',
                showBulkTools
                  ? 'bg-zinc-900 border-zinc-900 text-white'
                  : 'bg-white border-gray-300 text-gray-700 hover:border-black'
              )}
              title="Показати/сховати панель масових дій"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Панель дій
            </button>

            <button
              type="button"
              onClick={() => setShowMarkupBar((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums transition-colors',
                showMarkupBar
                  ? 'bg-emerald-700 border-emerald-700 text-white'
                  : 'bg-white border-gray-300 text-gray-700 hover:border-black'
              )}
              title="Налаштування базових націнок до собівартості"
            >
              <Calculator className="w-3.5 h-3.5 text-emerald-600" />
              Націнки (+${markupRegular}/+${markupWinter})
            </button>
          </div>

          <div className="flex items-center gap-2">
            {changedCount > 0 && (
              <button
                type="button"
                onClick={handleResetChanges}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 hover:border-black text-xs font-bold text-gray-700"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Скинути
              </button>
            )}
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors disabled:opacity-50 tabular-nums"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Зберігаємо...' : `Зберегти зміни (${changedCount})`}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-gray-300 hover:bg-gray-100 text-gray-700 text-xs font-bold"
            >
              <X className="w-3.5 h-3.5" />
              Закрити
            </button>
          </div>
        </div>

        {/* Bulk Controls Row (collapsible to save vertical space) */}
        {showBulkTools && (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-200/80 text-xs">
          {/* Set exact price */}
          <div className="flex items-center gap-1 bg-white border border-gray-300 rounded-lg p-1">
            <span className="pl-1.5 text-[11px] font-bold text-gray-500">Ціна $:</span>
            <input
              type="number"
              step="0.5"
              min={0}
              value={bulkPrice}
              onChange={(e) => setBulkPrice(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleApplyExactPrice()}
              placeholder="25"
              className="w-14 px-1.5 py-0.5 text-xs font-bold outline-none tabular-nums"
            />
            <button
              type="button"
              onClick={handleApplyExactPrice}
              className="px-2 py-1 rounded bg-zinc-900 hover:bg-black text-white text-[11px] font-bold"
            >
              Ок
            </button>
          </div>

          {/* Adjust +/- $ or % */}
          <div className="flex items-center gap-1 bg-white border border-gray-300 rounded-lg p-1">
            <input
              type="number"
              step="0.5"
              value={bulkDelta}
              onChange={(e) => setBulkDelta(e.target.value)}
              placeholder="+2 / -1"
              className="w-14 px-1.5 py-0.5 text-xs font-bold outline-none tabular-nums"
            />
            <button
              type="button"
              onClick={() => handleApplyDeltaPrice('usd')}
              className="px-2 py-1 rounded bg-gray-100 hover:bg-zinc-900 hover:text-white text-gray-800 text-[11px] font-bold transition-colors"
            >
              ±$
            </button>
            <button
              type="button"
              onClick={() => handleApplyDeltaPrice('pct')}
              className="px-2 py-1 rounded bg-gray-100 hover:bg-zinc-900 hover:text-white text-gray-800 text-[11px] font-bold transition-colors"
            >
              ±%
            </button>
          </div>

          {/* Stock */}
          <div className="flex items-center gap-1 bg-white border border-gray-300 rounded-lg p-1">
            <button
              type="button"
              onClick={() => applyToSelected(() => ({ inStock: true }), 'Позначено «В наявності»')}
              className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-800 text-[11px] font-bold transition-colors"
            >
              Є
            </button>
            <button
              type="button"
              onClick={() => applyToSelected(() => ({ inStock: false }), 'Позначено «Немає»')}
              className="px-2 py-1 rounded bg-red-50 hover:bg-red-600 hover:text-white text-red-700 text-[11px] font-bold transition-colors"
            >
              Немає
            </button>
          </div>

          {/* Shoe Last Presets (sets sizes + cm chart in 1 click) */}
          <select
            value=""
            onChange={(e) => {
              const preset = findLast(e.target.value);
              if (preset) {
                applyToSelected(
                  () => ({
                    lastName: preset.name,
                    sizes: [...preset.sizes],
                    sizeChart: lastPresetToSizeChart(preset),
                  }),
                  `Колодка ${preset.name} (${preset.sizes[0]}–${preset.sizes[preset.sizes.length - 1]})`
                );
              }
            }}
            className="h-8 px-2 bg-zinc-900 text-white border border-zinc-900 rounded-lg text-[11px] font-bold outline-none"
          >
            <option value="">Колодка →</option>
            {shoeLasts.map((preset) => (
              <option key={preset.id} value={preset.id} className="bg-white text-black">
                {preset.name} ({preset.sizes[0]}–{preset.sizes[preset.sizes.length - 1]})
                {preset.modelsHint ? ` • ${preset.modelsHint}` : ''}
              </option>
            ))}
          </select>

          {/* Size Presets */}
          <select
            value=""
            onChange={(e) => {
              const preset = SIZE_PRESETS[e.target.value];
              if (preset) applyToSelected(() => ({ sizes: [...preset] }), `Розміри → ${e.target.value}`);
            }}
            className="h-8 px-2 bg-white border border-gray-300 rounded-lg text-[11px] font-bold text-gray-700 outline-none"
          >
            <option value="">Розміри →</option>
            <option value="40-45">40–45</option>
            <option value="40-46">40–46</option>
            <option value="39-46">39–46 (всі)</option>
          </select>

          {/* Category */}
          <select
            value=""
            onChange={(e) => {
              if (e.target.value)
                applyToSelected(() => ({ category: e.target.value }), `Категорія → ${e.target.value}`);
            }}
            className="h-8 px-2 bg-white border border-gray-300 rounded-lg text-[11px] font-bold text-gray-700 outline-none"
          >
            <option value="">Категорія →</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {/* Season */}
          <select
            value=""
            onChange={(e) => {
              const val = e.target.value === '__clear__' ? '' : e.target.value;
              if (e.target.value)
                applyToSelected(
                  (d) => {
                    if (d.costPrice > 0 && !d.manualPrice) {
                      const calc = computeWholesaleFromCost(d.costPrice, val, markupConfig);
                      return { season: val, price: calc.price };
                    }
                    return { season: val };
                  },
                  val ? `Сезон → ${val}` : 'Сезон очищено'
                );
            }}
            className="h-8 px-2 bg-white border border-gray-300 rounded-lg text-[11px] font-bold text-gray-700 outline-none"
          >
            <option value="">Сезон →</option>
            {seasons.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
            <option value="__clear__">— Очистити</option>
          </select>

          {/* Material */}
          <select
            value=""
            onChange={(e) => {
              const val = e.target.value === '__clear__' ? '' : e.target.value;
              if (e.target.value)
                applyToSelected(
                  () => ({ material: val }),
                  val ? `Матеріал → ${val}` : 'Матеріал очищено'
                );
            }}
            className="h-8 px-2 bg-white border border-gray-300 rounded-lg text-[11px] font-bold text-gray-700 outline-none"
          >
            <option value="">Матеріал →</option>
            {materials.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
            <option value="__clear__">— Очистити</option>
          </select>

          {/* Color */}
          <select
            value=""
            onChange={(e) => {
              const val = e.target.value === '__clear__' ? '' : e.target.value;
              if (e.target.value)
                applyToSelected(() => ({ color: val }), val ? `Колір → ${val}` : 'Колір очищено');
            }}
            className="h-8 px-2 bg-white border border-gray-300 rounded-lg text-[11px] font-bold text-gray-700 outline-none"
          >
            <option value="">Колір →</option>
            {colors.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
            <option value="__clear__">— Очистити</option>
          </select>

          {/* Lining */}
          <select
            value=""
            onChange={(e) => {
              const val = e.target.value === '__clear__' ? '' : e.target.value;
              if (e.target.value)
                applyToSelected(
                  () => ({ lining: val }),
                  val ? `Підкладка → ${val}` : 'Підкладку очищено'
                );
            }}
            className="h-8 px-2 bg-white border border-gray-300 rounded-lg text-[11px] font-bold text-gray-700 outline-none"
          >
            <option value="">Підкладка →</option>
            {linings.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
            <option value="__clear__">— Очистити</option>
          </select>

          {/* Badge */}
          <select
            value=""
            onChange={(e) => {
              if (e.target.value)
                applyToSelected(
                  () => ({ badge: e.target.value as ProductBadge }),
                  'Бейдж оновлено'
                );
            }}
            className="h-8 px-2 bg-white border border-gray-300 rounded-lg text-[11px] font-bold text-gray-700 outline-none"
          >
            <option value="">Бейдж →</option>
            <option value="none">Без бейджа</option>
            <option value="new">Новинка</option>
            <option value="hit">Хіт</option>
            <option value="sale">Акція</option>
            <option value="low">Закінчується</option>
          </select>
        </div>
        )}

        {/* Base Auto-Markup Rules Bar (collapsible) */}
        {showMarkupBar && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-200/80 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-gray-700">
              <Calculator className="w-3.5 h-3.5 text-emerald-600" />
              Базові націнки до собівартості:
            </span>
            <label className="inline-flex items-center gap-1 bg-white border border-gray-300 rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-700">
              <span>Весна/Літо/Осінь: +$</span>
              <input
                type="number"
                step="0.5"
                min={0}
                value={markupRegular}
                onChange={(e) => setMarkupRegular(Math.max(0, Number(e.target.value) || 0))}
                className="w-12 text-right font-extrabold text-gray-900 outline-none tabular-nums"
              />
            </label>
            <label className="inline-flex items-center gap-1 bg-white border border-gray-300 rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-700">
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
            <label className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold text-gray-600 cursor-pointer">
              <input
                type="checkbox"
                checked={roundMarkupPrice}
                onChange={(e) => setRoundMarkupPrice(e.target.checked)}
                className="w-3.5 h-3.5 accent-black"
              />
              Округляти вгору до $0.50
            </label>
          </div>
          <button
            type="button"
            disabled={savingMarkup}
            onClick={handleSaveAndRecalcMarkup}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-black text-white text-[11px] font-bold transition-colors disabled:opacity-50"
          >
            <Calculator className="w-3.5 h-3.5" />
            {savingMarkup ? 'Перераховуємо...' : 'Застосувати і перерахувати опт'}
          </button>
        </div>
        )}

        {selectedIds.size > 1 && (
          <div className="mt-2 px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
            <span>
              Виділено <strong className="tabular-nums">{selectedIds.size}</strong> рядків — редагування комірки в одному з них автоматично застосується до всіх виділених.
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-2 py-0.5 rounded-lg bg-white border border-blue-200 hover:border-blue-400 text-[11px] font-bold text-blue-800"
            >
              Зняти виділення
            </button>
          </div>
        )}
      </div>

      {/* Excel-Style Spreadsheet Grid */}
      <div
        className="overflow-x-auto max-h-[calc(100vh-235px)] min-h-[360px] overflow-y-auto"
        onScroll={() => {
          if (hoverPreview) setHoverPreview(null);
        }}
      >
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-20 bg-[#e5e7eb] text-gray-700 font-bold text-[11px] whitespace-nowrap">
            <tr>
              <th className="border border-gray-300 w-9 min-w-[36px] py-2 text-center sticky left-0 z-30 bg-[#e5e7eb]">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAllFiltered}
                  className="w-3.5 h-3.5 accent-black cursor-pointer"
                  title="Виділити всі"
                />
              </th>
              <th className="border border-gray-300 w-9 min-w-[36px] py-2 text-center text-gray-500 sticky left-[36px] z-30 bg-[#e5e7eb]">#</th>
              <th
                onClick={() => toggleSort('name')}
                className="border border-gray-300 px-2 py-2 text-left min-w-[165px] cursor-pointer select-none hover:bg-gray-300/70 transition-colors sticky left-[72px] z-30 bg-[#e5e7eb] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.12)]"
                title="Сортувати за назвою"
              >
                <span className="inline-flex items-center gap-1">
                  A • Модель {renderSortIcon('name')}
                </span>
              </th>
              <th
                onClick={() => toggleSort('category')}
                className="border border-gray-300 px-2 py-2 text-left min-w-[100px] cursor-pointer select-none hover:bg-gray-300/70 transition-colors"
                title="Сортувати за категорією"
              >
                <span className="inline-flex items-center gap-1">
                  B • Категорія {renderSortIcon('category')}
                </span>
              </th>
              <th
                onClick={() => toggleSort('costPrice')}
                className="border border-gray-300 px-2 py-2 text-right w-20 cursor-pointer select-none hover:bg-gray-300/70 transition-colors"
                title="Сортувати за собівартістю"
              >
                <span className="inline-flex items-center justify-end gap-1 w-full">
                  C • Собів. ($) {renderSortIcon('costPrice')}
                </span>
              </th>
              <th
                onClick={() => toggleSort('price')}
                className="border border-gray-300 px-2 py-2 text-right w-20 cursor-pointer select-none hover:bg-gray-300/70 transition-colors"
                title="Сортувати за оптовою ціною"
              >
                <span className="inline-flex items-center justify-end gap-1 w-full">
                  D • Опт ($) {renderSortIcon('price')}
                </span>
              </th>
              <th className="border border-gray-300 px-2 py-2 text-left min-w-[125px]">E • Розрахунок</th>
              <th
                onClick={() => toggleSort('inStock')}
                className="border border-gray-300 px-1.5 py-2 text-center w-16 cursor-pointer select-none hover:bg-gray-300/70 transition-colors"
                title="Сортувати за наявністю"
              >
                <span className="inline-flex items-center justify-center gap-1 w-full">
                  F • Є/Ні {renderSortIcon('inStock')}
                </span>
              </th>
              <th
                onClick={() => toggleSort('lastName')}
                className="border border-gray-300 px-2 py-2 text-left min-w-[95px] cursor-pointer select-none hover:bg-gray-300/70 transition-colors"
                title="Сортувати за колодкою"
              >
                <span className="inline-flex items-center gap-1">
                  G • Колодка {renderSortIcon('lastName')}
                </span>
              </th>
              <th
                onClick={() => toggleSort('sizes')}
                className="border border-gray-300 px-2 py-2 text-center w-24 cursor-pointer select-none hover:bg-gray-300/70 transition-colors"
                title="Сортувати за кількістю розмірів"
              >
                <span className="inline-flex items-center justify-center gap-1 w-full">
                  H • Розміри {renderSortIcon('sizes')}
                </span>
              </th>
              <th
                onClick={() => toggleSort('season')}
                className="border border-gray-300 px-2 py-2 text-left min-w-[100px] cursor-pointer select-none hover:bg-gray-300/70 transition-colors"
                title="Сортувати за сезоном"
              >
                <span className="inline-flex items-center gap-1">
                  I • Сезон {renderSortIcon('season')}
                </span>
              </th>
              <th
                onClick={() => toggleSort('material')}
                className="border border-gray-300 px-2 py-2 text-left min-w-[115px] cursor-pointer select-none hover:bg-gray-300/70 transition-colors"
                title="Сортувати за матеріалом"
              >
                <span className="inline-flex items-center gap-1">
                  J • Матеріал {renderSortIcon('material')}
                </span>
              </th>
              <th
                onClick={() => toggleSort('color')}
                className="border border-gray-300 px-2 py-2 text-left min-w-[92px] cursor-pointer select-none hover:bg-gray-300/70 transition-colors"
                title="Сортувати за кольором"
              >
                <span className="inline-flex items-center gap-1">
                  K • Колір {renderSortIcon('color')}
                </span>
              </th>
              <th
                onClick={() => toggleSort('lining')}
                className="border border-gray-300 px-2 py-2 text-left min-w-[100px] cursor-pointer select-none hover:bg-gray-300/70 transition-colors"
                title="Сортувати за підкладкою"
              >
                <span className="inline-flex items-center gap-1">
                  L • Підкладка {renderSortIcon('lining')}
                </span>
              </th>
              <th
                onClick={() => toggleSort('badge')}
                className="border border-gray-300 px-2 py-2 text-left min-w-[100px] cursor-pointer select-none hover:bg-gray-300/70 transition-colors"
                title="Сортувати за бейджем"
              >
                <span className="inline-flex items-center gap-1">
                  M • Бейдж {renderSortIcon('badge')}
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleProducts.map((p, idx) => {
              const d = getDraft(p);
              const isSelected = selectedIds.has(p.id);
              const nameDirty = p.name !== d.name;
              const priceDirty = (p.price ?? 0) !== Number(d.price);
              const costDirty = (p.costPrice ?? 0) !== Number(d.costPrice || 0);
              const catDirty = p.category !== d.category;
              const stockDirty = p.inStock !== d.inStock;
              const sizesDirty = !sameSizes(p.sizes || [], d.sizes || []);
              const chartDirty =
                JSON.stringify(p.sizeChart || {}) !== JSON.stringify(d.sizeChart || {});
              const lastDirty = (p.lastName || '') !== (d.lastName || '');
              const seasonDirty = (p.season || '') !== (d.season || '');
              const materialDirty = (p.material || '') !== (d.material || '');
              const colorDirty = (p.color || '') !== (d.color || '');
              const liningDirty = (p.lining || '') !== (d.lining || '');
              const badgeDirty = (p.badge || 'none') !== d.badge;

              const priceMissing = !d.price || Number(d.price) <= 0;
              const photoMissing = p.images.length === 0;
              const sizesMissing = !d.sizes || d.sizes.length === 0;
              const seasonMissing = !d.season;
              const materialMissing = !d.material;
              const colorMissing = !d.color;
              const liningMissing = !d.lining;

              return (
                <tr
                  key={p.id}
                  onMouseEnter={(e) => handleRowMouseEnter(p.id, e)}
                  className={cn(
                    'transition-colors',
                    isSelected ? 'bg-blue-50/90' : idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/40'
                  )}
                >
                  <td
                    onMouseDown={(e) => handleRowMouseDown(idx, p.id, e)}
                    className={cn(
                      'border border-gray-300 text-center cursor-pointer sticky left-0 z-10',
                      isSelected ? 'bg-blue-100' : 'bg-[#f8f9fa]'
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => {}}
                      className="w-3.5 h-3.5 accent-black pointer-events-none"
                    />
                  </td>

                  <td
                    onMouseDown={(e) => handleRowMouseDown(idx, p.id, e)}
                    className={cn(
                      'border border-gray-300 text-center text-[11px] font-semibold tabular-nums cursor-pointer sticky left-[36px] z-10',
                      isSelected ? 'bg-blue-200 text-blue-950' : 'bg-[#f3f4f6] text-gray-500'
                    )}
                  >
                    {idx + 1}
                  </td>

                  {/* Photo + Editable Model Name */}
                  <td
                    className={cn(
                      'border border-gray-300 p-0 sticky left-[72px] z-10 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]',
                      nameDirty
                        ? 'bg-amber-50'
                        : isSelected
                          ? 'bg-blue-50'
                          : idx % 2 === 0
                            ? 'bg-white'
                            : 'bg-[#f9fafb]'
                    )}
                  >
                    <div className="flex items-center gap-2 pl-1.5 pr-1">
                      <div
                        className={cn(
                          'w-14 h-14 my-1 rounded-lg overflow-hidden shrink-0 border transition-transform',
                          photoMissing
                            ? 'bg-red-100 border-red-400'
                            : 'bg-white border-gray-200 cursor-zoom-in hover:border-black hover:scale-105'
                        )}
                        title={photoMissing ? 'Немає фото!' : 'Наведіть для збільшення або натисніть'}
                        onMouseEnter={(e) => {
                          if (!p.images[0]) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const previewW = 280;
                          const previewH = 320;
                          const gap = 12;
                          let x = rect.right + gap;
                          if (x + previewW > window.innerWidth - 12) {
                            x = Math.max(12, rect.left - previewW - gap);
                          }
                          let y = rect.top + rect.height / 2 - previewH / 2;
                          y = Math.max(12, Math.min(window.innerHeight - previewH - 12, y));
                          setHoverPreview({
                            src: p.images[0],
                            name: d.name || p.name,
                            subtitle: [d.category, d.color, d.season].filter(Boolean).join(' • '),
                            photoCount: p.images.length,
                            x,
                            y,
                          });
                        }}
                        onMouseLeave={() => setHoverPreview(null)}
                        onClick={() => {
                          if (!p.images.length) return;
                          setHoverPreview(null);
                          setLightbox({
                            images: p.images,
                            name: d.name || p.name,
                            index: 0,
                          });
                        }}
                      >
                        {p.images[0] && (
                          <img
                            src={p.images[0]}
                            alt={p.name}
                            loading="lazy"
                            className="block w-full h-full object-contain object-center"
                            referrerPolicy="no-referrer"
                          />
                        )}
                      </div>
                      <input
                        type="text"
                        value={d.name}
                        onChange={(e) => updateRow(p.id, p, { name: e.target.value })}
                        className="w-full h-9 px-1.5 bg-transparent outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-black font-bold text-gray-900"
                      />
                    </div>
                  </td>

                  {/* Category */}
                  <td className={cn('border border-gray-300 p-0', catDirty && 'bg-amber-50')}>
                    <select
                      value={d.category}
                      onChange={(e) => updateRow(p.id, p, { category: e.target.value })}
                      className="w-full h-8 px-2 bg-transparent outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-black font-medium text-gray-800"
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </td>

                  {/* Cost Price (Admin-only) */}
                  <td
                    className={cn(
                      'border border-gray-300 p-0',
                      costDirty ? 'bg-amber-50' : d.costPrice <= 0 && 'bg-gray-50/70'
                    )}
                  >
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={d.costPrice || ''}
                      placeholder="—"
                      onChange={(e) => {
                        const raw = e.target.value;
                        const nextCost = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
                        if (nextCost > 0) {
                          const calc = computeWholesaleFromCost(nextCost, d.season, markupConfig);
                          updateRow(p.id, p, {
                            costPrice: nextCost,
                            price: calc.price,
                            manualPrice: false,
                          });
                        } else {
                          updateRow(p.id, p, { costPrice: 0, manualPrice: false });
                        }
                      }}
                      className="w-full h-8 px-2 text-right bg-transparent outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-black font-semibold text-gray-600 tabular-nums"
                      title="Собівартість ($) — при зміні оптова ціна перерахується автоматично"
                    />
                  </td>

                  {/* Wholesale Price */}
                  <td
                    className={cn(
                      'border border-gray-300 p-0',
                      priceDirty ? 'bg-amber-50' : priceMissing && 'bg-red-100/80'
                    )}
                  >
                    <input
                      ref={(el) => {
                        priceInputRefs.current[p.id] = el;
                      }}
                      type="number"
                      step="0.5"
                      min={0}
                      value={d.price}
                      onChange={(e) => {
                        const nextPrice = Math.max(0, Number(e.target.value) || 0);
                        const isManual =
                          d.costPrice > 0 &&
                          nextPrice !==
                            computeWholesaleFromCost(d.costPrice, d.season, markupConfig).price;
                        updateRow(p.id, p, { price: nextPrice, manualPrice: isManual });
                      }}
                      onPaste={(e) => handlePricePaste(idx, e)}
                      onKeyDown={(e) => handlePriceKeyDown(idx, e)}
                      className={cn(
                        'w-full h-8 px-2 text-right bg-transparent outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-black font-bold tabular-nums',
                        priceMissing ? 'text-red-700' : 'text-gray-900'
                      )}
                    />
                  </td>

                  {/* Calculation Explanation */}
                  <td className="border border-gray-300 px-2 py-0 whitespace-nowrap">
                    {d.costPrice > 0 ? (() => {
                      const calc = computeWholesaleFromCost(d.costPrice, d.season, markupConfig);
                      const matchesAuto = !d.manualPrice && Number(d.price) === calc.price;
                      if (matchesAuto) {
                        return (
                          <span
                            className={cn(
                              'inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums',
                              calc.isWinter
                                ? 'bg-sky-100 text-sky-800'
                                : 'bg-emerald-100 text-emerald-800'
                            )}
                            title={`$${d.costPrice} + $${calc.added} = $${calc.price}`}
                          >
                            {calc.reasonLabel}
                          </span>
                        );
                      }
                      const diff = Number((Number(d.price) - d.costPrice).toFixed(2));
                      return (
                        <div className="inline-flex items-center gap-1">
                          <span
                            className={cn(
                              'inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums',
                              diff < 0
                                ? 'bg-red-100 text-red-700'
                                : 'bg-amber-100 text-amber-900'
                            )}
                            title={`Вручну: $${d.price} (собівартість $${d.costPrice}, різниця ${diff >= 0 ? `+$${diff}` : `-$${Math.abs(diff)}`})`}
                          >
                            Вручну ({diff >= 0 ? `+$${diff}` : `-$${Math.abs(diff)}`})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(p.id, p, { price: calc.price, manualPrice: false })
                            }
                            className="p-0.5 rounded hover:bg-gray-200 text-gray-500 hover:text-black"
                            title={`Повернути за формулою: $${calc.price} (${calc.reasonLabel})`}
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })() : (
                      <span className="text-[10px] text-gray-400">Без собівартості</span>
                    )}
                  </td>

                  {/* Stock */}
                  <td
                    className={cn(
                      'border border-gray-300 p-0 text-center',
                      stockDirty && 'bg-amber-50'
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => updateRow(p.id, p, { inStock: !d.inStock })}
                      className={cn(
                        'w-full h-8 font-bold text-[11px] transition-colors',
                        d.inStock
                          ? 'text-emerald-700 hover:bg-emerald-50'
                          : 'text-red-600 hover:bg-red-50'
                      )}
                    >
                      {d.inStock ? '1 • Є' : '0 • Ні'}
                    </button>
                  </td>

                  {/* Shoe Last selector cell */}
                  <td className={cn('border border-gray-300 p-0', lastDirty && 'bg-amber-50')}>
                    <select
                      value={d.lastName}
                      onChange={(e) => {
                        const preset = findLast(e.target.value);
                        if (preset) {
                          updateRow(p.id, p, {
                            lastName: preset.name,
                            sizes: [...preset.sizes],
                            sizeChart: lastPresetToSizeChart(preset),
                          });
                        } else {
                          updateRow(p.id, p, { lastName: '' });
                        }
                      }}
                      className="w-full h-8 px-2 bg-transparent outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-black font-semibold text-gray-800"
                    >
                      <option value="">Вручну</option>
                      {d.lastName && !shoeLasts.some((l) => l.name === d.lastName) && (
                        <option value={d.lastName}>{d.lastName}</option>
                      )}
                      {shoeLasts.map((preset) => (
                        <option key={preset.id} value={preset.name}>
                          {preset.name}
                        </option>
                      ))}
                    </select>
                  </td>

                  {/* Sizes (click to edit sizes & cm manually) */}
                  <td
                    className={cn(
                      'border border-gray-300 p-0 text-center text-[11px] font-semibold tabular-nums whitespace-nowrap',
                      sizesDirty || chartDirty
                        ? 'bg-amber-50 text-gray-700'
                        : sizesMissing
                          ? 'bg-red-100/80 text-red-700'
                          : 'text-gray-700'
                    )}
                    title="Натисніть, щоб змінити розміри та сантиметри вручну"
                  >
                    <button
                      type="button"
                      onClick={() => setSizeEditorProduct(p)}
                      className="w-full h-8 px-2 hover:bg-black/5 transition-colors underline decoration-dotted underline-offset-2"
                    >
                      {formatSizesCompact(d.sizes)}
                    </button>
                  </td>

                  {/* Season */}
                  <td
                    className={cn(
                      'border border-gray-300 p-0',
                      seasonDirty ? 'bg-amber-50' : seasonMissing && 'bg-red-50'
                    )}
                  >
                    <select
                      value={d.season}
                      onChange={(e) => {
                        const nextSeason = e.target.value;
                        if (d.costPrice > 0 && !d.manualPrice) {
                          const calc = computeWholesaleFromCost(
                            d.costPrice,
                            nextSeason,
                            markupConfig
                          );
                          updateRow(p.id, p, { season: nextSeason, price: calc.price });
                        } else {
                          updateRow(p.id, p, { season: nextSeason });
                        }
                      }}
                      className={cn(
                        'w-full h-8 px-2 bg-transparent outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-black',
                        seasonMissing ? 'text-red-500 font-semibold' : 'text-gray-700'
                      )}
                    >
                      <option value="">—</option>
                      {seasons.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>

                  {/* Material */}
                  <td
                    className={cn(
                      'border border-gray-300 p-0',
                      materialDirty ? 'bg-amber-50' : materialMissing && 'bg-red-50'
                    )}
                  >
                    <select
                      value={d.material}
                      onChange={(e) => updateRow(p.id, p, { material: e.target.value })}
                      className={cn(
                        'w-full h-8 px-2 bg-transparent outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-black',
                        materialMissing ? 'text-red-500 font-semibold' : 'text-gray-700'
                      )}
                    >
                      <option value="">—</option>
                      {materials.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </td>

                  {/* Color */}
                  <td
                    className={cn(
                      'border border-gray-300 p-0',
                      colorDirty ? 'bg-amber-50' : colorMissing && 'bg-red-50'
                    )}
                  >
                    <select
                      value={d.color}
                      onChange={(e) => updateRow(p.id, p, { color: e.target.value })}
                      className={cn(
                        'w-full h-8 px-2 bg-transparent outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-black',
                        colorMissing ? 'text-red-500 font-semibold' : 'text-gray-700'
                      )}
                    >
                      <option value="">—</option>
                      {colors.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </td>

                  {/* Lining */}
                  <td
                    className={cn(
                      'border border-gray-300 p-0',
                      liningDirty ? 'bg-amber-50' : liningMissing && 'bg-red-50'
                    )}
                  >
                    <select
                      value={d.lining}
                      onChange={(e) => updateRow(p.id, p, { lining: e.target.value })}
                      className={cn(
                        'w-full h-8 px-2 bg-transparent outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-black',
                        liningMissing ? 'text-red-500 font-semibold' : 'text-gray-700'
                      )}
                    >
                      <option value="">—</option>
                      {linings.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </td>

                  {/* Badge */}
                  <td className={cn('border border-gray-300 p-0', badgeDirty && 'bg-amber-50')}>
                    <select
                      value={d.badge}
                      onChange={(e) =>
                        updateRow(p.id, p, { badge: e.target.value as ProductBadge })
                      }
                      className="w-full h-8 px-2 bg-transparent outline-none focus:bg-white focus:ring-2 focus:ring-inset focus:ring-black text-gray-700"
                    >
                      <option value="none">—</option>
                      <option value="new">Новинка</option>
                      <option value="hit">Хіт</option>
                      <option value="sale">Акція</option>
                      <option value="low">Закінчується</option>
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Inline Sizes & CM Editor Modal for a Row */}
      {sizeEditorProduct && (() => {
        const d = getDraft(sizeEditorProduct);
        return (
          <div
            className="fixed inset-0 z-[130] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setSizeEditorProduct(null)}
          >
            <div
              className="bg-white rounded-3xl max-w-md w-full p-5 shadow-2xl space-y-4 select-text"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-black text-base text-gray-900">
                    Розміри та см: {d.name}
                  </h3>
                  <p className="text-xs text-gray-500">
                    Оберіть колодку або відредагуйте розміри та сантиметри вручну
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSizeEditorProduct(null)}
                  className="p-1.5 rounded-full hover:bg-gray-100 text-gray-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
                  Колодка
                </label>
                <select
                  value={d.lastName}
                  onChange={(e) => {
                    const preset = findLast(e.target.value);
                    if (preset) {
                      updateRow(sizeEditorProduct.id, sizeEditorProduct, {
                        lastName: preset.name,
                        sizes: [...preset.sizes],
                        sizeChart: lastPresetToSizeChart(preset),
                      });
                    } else {
                      updateRow(sizeEditorProduct.id, sizeEditorProduct, { lastName: '' });
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:border-black outline-none text-xs font-bold bg-white"
                >
                  <option value="">Вручну</option>
                  {shoeLasts.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name} ({preset.sizes[0]}–{preset.sizes[preset.sizes.length - 1]})
                      {preset.modelsHint ? ` — ${preset.modelsHint}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
                    Доступні розміри
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateRow(sizeEditorProduct.id, sizeEditorProduct, {
                          sizes: ['40', '41', '42', '43', '44', '45'],
                        })
                      }
                      className="text-[10px] font-bold text-gray-500 hover:text-black"
                    >
                      40–45
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateRow(sizeEditorProduct.id, sizeEditorProduct, {
                          sizes: [...AVAILABLE_SIZES],
                        })
                      }
                      className="text-[10px] font-bold text-gray-500 hover:text-black"
                    >
                      39–46
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {getEditableSizes(d.sizes).map((sz) => {
                    const active = d.sizes.includes(sz);
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => {
                          const next = active
                            ? d.sizes.filter((s) => s !== sz)
                            : sortSizes([...d.sizes, sz]);
                          updateRow(sizeEditorProduct.id, sizeEditorProduct, { sizes: next });
                        }}
                        className={cn(
                          'min-w-[40px] px-2 py-1.5 rounded-lg border text-xs font-bold tabular-nums',
                          active
                            ? 'bg-black text-white border-black'
                            : 'bg-white text-gray-600 border-gray-200 hover:border-black'
                        )}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>
                <CustomSizeAdder
                  compact
                  onAdd={(added) =>
                    updateRow(sizeEditorProduct.id, sizeEditorProduct, {
                      sizes: sortSizes(Array.from(new Set([...d.sizes, ...added]))),
                    })
                  }
                />
              </div>

              {d.sizes.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold uppercase text-gray-400 tracking-widest block">
                    Устілка (см)
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto">
                    {[...d.sizes]
                      .sort((a, b) => Number(a) - Number(b))
                      .map((sz) => (
                        <div
                          key={sz}
                          className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5"
                        >
                          <span className="text-xs font-extrabold text-gray-900 w-6 tabular-nums">
                            {sz}
                          </span>
                          <input
                            type="text"
                            value={d.sizeChart?.[sz] || ''}
                            onChange={(e) =>
                              updateRow(sizeEditorProduct.id, sizeEditorProduct, {
                                sizeChart: { ...(d.sizeChart || {}), [sz]: e.target.value },
                              })
                            }
                            placeholder="26,5 см"
                            className="w-full bg-transparent text-xs font-semibold text-gray-800 outline-none tabular-nums"
                          />
                        </div>
                      ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setSizeEditorProduct(null)}
                className="w-full py-2.5 rounded-xl bg-black hover:bg-gray-800 text-white text-xs font-bold"
              >
                Готово
              </button>
            </div>
          </div>
        );
      })()}

      {/* Hover Enlarged Photo Preview */}
      {hoverPreview && (
        <div
          className="fixed z-[90] pointer-events-none w-[280px] bg-white rounded-2xl border border-gray-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          style={{ left: hoverPreview.x, top: hoverPreview.y }}
        >
          <div className="w-full h-[260px] bg-white flex items-center justify-center p-2">
            <img
              src={hoverPreview.src}
              alt={hoverPreview.name}
              className="w-full h-full object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="px-3 py-2 border-t border-gray-100 bg-gray-50/90 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-gray-900 truncate">
                {hoverPreview.name}
              </div>
              {hoverPreview.subtitle && (
                <div className="text-[10px] font-medium text-gray-500 truncate">
                  {hoverPreview.subtitle}
                </div>
              )}
            </div>
            {hoverPreview.photoCount > 1 && (
              <span className="shrink-0 px-1.5 py-0.5 rounded bg-gray-200 text-[10px] font-bold text-gray-700 tabular-nums">
                {hoverPreview.photoCount} фото
              </span>
            )}
          </div>
        </div>
      )}

      {/* Click Lightbox for Full-Size Multi-Photo Inspection */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightbox(null)}
        >
          <div
            className="relative bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-sm font-extrabold text-gray-900 truncate">
                  {lightbox.name}
                </h3>
                {lightbox.images.length > 1 && (
                  <span className="text-xs font-semibold text-gray-400 tabular-nums">
                    {lightbox.index + 1} / {lightbox.images.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100 transition-colors"
                aria-label="Закрити"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative bg-white flex items-center justify-center h-[60vh] max-h-[540px] p-4">
              <img
                src={lightbox.images[lightbox.index]}
                alt={lightbox.name}
                className="max-w-full max-h-full object-contain"
                referrerPolicy="no-referrer"
              />
              {lightbox.images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((prev) =>
                        prev
                          ? {
                              ...prev,
                              index: (prev.index - 1 + prev.images.length) % prev.images.length,
                            }
                          : null
                      )
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white border border-gray-200 shadow-md flex items-center justify-center text-gray-800 transition-colors"
                    aria-label="Попереднє фото"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((prev) =>
                        prev ? { ...prev, index: (prev.index + 1) % prev.images.length } : null
                      )
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white border border-gray-200 shadow-md flex items-center justify-center text-gray-800 transition-colors"
                    aria-label="Наступне фото"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            {lightbox.images.length > 1 && (
              <div className="flex items-center justify-center gap-2 px-4 py-3 border-t border-gray-100 bg-gray-50 overflow-x-auto">
                {lightbox.images.map((img, i) => (
                  <button
                    key={img + i}
                    type="button"
                    onClick={() => setLightbox((prev) => (prev ? { ...prev, index: i } : null))}
                    className={cn(
                      'w-12 h-12 rounded-lg overflow-hidden border-2 bg-white shrink-0 transition-all',
                      i === lightbox.index
                        ? 'border-black scale-105'
                        : 'border-gray-200 opacity-70 hover:opacity-100'
                    )}
                  >
                    <img
                      src={img}
                      alt=""
                      className="w-full h-full object-contain"
                      referrerPolicy="no-referrer"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
