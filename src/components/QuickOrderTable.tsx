import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShoppingCart, Lock, RotateCcw, Plus, Minus, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn, pluralUk } from '@/src/lib/utils';
import { AVAILABLE_SIZES, PRODUCT_BADGE_META, type CartItem, type Product } from '../types';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/SettingsContext';
import { getEffectivePrice, formatUSD } from '../lib/pricing';
import { getSizePresets } from '../lib/sizePresets';
import { sortSizes } from '../lib/sizes';

interface QuickOrderTableProps {
  products: Product[];
  onAddToCart: (item: CartItem) => void;
  onOpenProduct: (product: Product) => void;
}

export const QuickOrderTable: React.FC<QuickOrderTableProps> = ({
  products,
  onAddToCart,
  onOpenProduct,
}) => {
  const { canViewPrices, vipDiscount, openAccessModal } = useAuth();
  const { formatUAH } = useCurrency();
  const navigate = useNavigate();

  // quantities[productId][size] = number
  const [quantities, setQuantities] = useState<Record<string, Record<string, number>>>({});

  const tableSizes = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => p.sizes.forEach((s) => set.add(s)));
    return set.size > 0 ? sortSizes(Array.from(set)) : AVAILABLE_SIZES;
  }, [products]);

  const setQty = (productId: string, size: string, value: number) => {
    const clean = Math.max(0, Math.min(999, Math.floor(value || 0)));
    setQuantities((prev) => ({
      ...prev,
      [productId]: {
        ...(prev[productId] || {}),
        [size]: clean,
      },
    }));
  };

  const bumpQty = (productId: string, size: string, delta: number) => {
    setQuantities((prev) => {
      const current = prev[productId]?.[size] || 0;
      const next = Math.max(0, Math.min(999, current + delta));
      return {
        ...prev,
        [productId]: {
          ...(prev[productId] || {}),
          [size]: next,
        },
      };
    });
  };

  const applyPresetToRow = (productId: string, presetMap: Record<string, number>) => {
    setQuantities((prev) => {
      const current = { ...(prev[productId] || {}) };
      for (const [size, delta] of Object.entries(presetMap)) {
        current[size] = Math.min(999, (current[size] || 0) + delta);
      }
      return { ...prev, [productId]: current };
    });
  };

  const clearRow = (productId: string) => {
    setQuantities((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  };

  const summary = useMemo(() => {
    let pairs = 0;
    let totalUsd = 0;
    let modelsCount = 0;

    for (const p of products) {
      const row = quantities[p.id];
      if (!row) continue;
      const effPrice = getEffectivePrice(p.price, vipDiscount) ?? 0;
      let rowPairs = 0;
      for (const q of Object.values(row) as number[]) {
        rowPairs += q || 0;
      }
      if (rowPairs > 0) {
        modelsCount += 1;
        pairs += rowPairs;
        totalUsd += rowPairs * effPrice;
      }
    }
    return { pairs, totalUsd: Number(totalUsd.toFixed(2)), modelsCount };
  }, [products, quantities, vipDiscount]);

  const handleBulkAdd = () => {
    if (!canViewPrices) {
      openAccessModal('register');
      return;
    }
    if (summary.pairs === 0) return;

    let addedLines = 0;
    for (const p of products) {
      const row = quantities[p.id];
      if (!row || !p.inStock) continue;
      const effPrice = getEffectivePrice(p.price, vipDiscount);
      const unitPrice = typeof effPrice === 'number' && effPrice > 0 ? effPrice : 0;

      for (const [size, rawQty] of Object.entries(row) as [string, number][]) {
        const qty = Number(rawQty) || 0;
        if (qty > 0) {
          onAddToCart({
            id: `${p.id}-individual-${size}`,
            productId: p.id,
            name: p.name,
            image: p.images[0] || '',
            type: 'individual',
            size,
            quantity: qty,
            price: unitPrice,
          });
          addedLines += 1;
        }
      }
    }

    if (addedLines > 0) {
      toast.success(
        `Додано ${summary.pairs} ${pluralUk(summary.pairs, ['пару', 'пари', 'пар'])} (${summary.modelsCount} мод.) до кошика`,
        {
          action: {
            label: 'До кошика',
            onClick: () => navigate('/cart'),
          },
        }
      );
      setQuantities({});
    }
  };

  return (
    <div className="space-y-4">
      {/* MOBILE / TABLET VIEW: Thumb-friendly compact cards (no horizontal scroll) */}
      <div className="lg:hidden space-y-3">
        {products.map((product) => {
          const effPrice = getEffectivePrice(product.price, vipDiscount);
          const row = quantities[product.id] || {};
          const rowPairs = (Object.values(row) as number[]).reduce(
            (s, q) => s + (Number(q) || 0),
            0
          );
          const badge =
            product.badge && product.badge !== 'none'
              ? PRODUCT_BADGE_META[product.badge]
              : null;

          return (
            <div
              key={product.id}
              className={cn(
                'bg-white rounded-2xl border p-3.5 shadow-sm space-y-3 transition-colors',
                rowPairs > 0 ? 'border-emerald-400 bg-emerald-50/20' : 'border-gray-200',
                !product.inStock && 'opacity-60'
              )}
            >
              {/* Header row */}
              <div className="flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenProduct(product)}
                  className="flex items-center gap-3 text-left min-w-0 flex-1"
                >
                  <div className="w-12 h-12 rounded-xl bg-white border border-gray-200 overflow-hidden shrink-0 p-0.5 flex items-center justify-center">
                    {product.images[0] && (
                      <img
                        src={product.images[0]}
                        alt={product.name}
                        className="block w-full h-full object-contain object-center"
                        referrerPolicy="no-referrer"
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-extrabold text-sm text-gray-900 truncate">
                        {product.name}
                      </span>
                      {badge && (
                        <span
                          className={cn(
                            'px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase',
                            badge.className
                          )}
                        >
                          {badge.label}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-gray-400 truncate">
                      {product.category}
                      {!product.inStock && ' • Немає'}
                    </div>
                  </div>
                </button>

                <div className="text-right shrink-0 tabular-nums">
                  {canViewPrices && typeof effPrice === 'number' && effPrice > 0 ? (
                    <>
                      <div className="text-base font-black text-zinc-950 leading-none">
                        ${formatUSD(effPrice)}
                      </div>
                      <div className="text-[11px] text-zinc-500 font-semibold mt-0.5">
                        {formatUAH(effPrice)}
                      </div>
                    </>
                  ) : canViewPrices ? (
                    <span className="inline-flex items-center px-2 py-1 rounded-lg bg-amber-50 border border-amber-200/80 text-amber-800 text-[10px] font-bold">
                      Ціна уточн.
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openAccessModal('register')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 text-zinc-700 text-[11px] font-bold"
                    >
                      <Lock className="w-3 h-3" /> Опт
                    </button>
                  )}
                </div>
              </div>

              {/* Size tap grid */}
              {product.inStock && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    {[...product.sizes].sort((a, b) => Number(a) - Number(b)).map((size) => {
                      const val = row[size] || 0;
                      const isActive = val > 0;
                      if (!canViewPrices) {
                        return (
                          <div
                            key={size}
                            onClick={() => openAccessModal('register')}
                            className="py-2.5 rounded-xl border border-gray-200 bg-gray-50 text-center text-xs font-bold text-gray-500"
                          >
                            {size}
                          </div>
                        );
                      }

                      return (
                        <div
                          key={size}
                          className={cn(
                            'rounded-xl border transition-all overflow-hidden select-none',
                            isActive
                              ? 'border-zinc-900 bg-zinc-50 shadow-xs'
                              : 'border-gray-200 bg-gray-50/70'
                          )}
                        >
                          {!isActive ? (
                            <button
                              type="button"
                              onClick={() => bumpQty(product.id, size, 1)}
                              className="w-full py-3 flex items-center justify-between px-3 active:bg-gray-100 transition-colors"
                            >
                              <span className="text-sm font-extrabold text-gray-900 tabular-nums">
                                {size}
                              </span>
                              <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white border border-zinc-300 text-zinc-900">
                                <Plus className="w-4 h-4 stroke-[2.5]" />
                              </span>
                            </button>
                          ) : (
                            <div className="flex flex-col p-1.5 gap-1.5">
                              <div className="flex items-center justify-between px-1">
                                <span className="text-[11px] font-bold uppercase text-zinc-400">
                                  Розмір
                                </span>
                                <span className="text-sm font-black text-zinc-950 tabular-nums">
                                  {size}
                                </span>
                              </div>
                              <div className="flex items-center border border-zinc-300 rounded-xl bg-white h-10 w-full overflow-hidden">
                                <button
                                  type="button"
                                  onClick={() => bumpQty(product.id, size, -1)}
                                  className="w-10 h-full bg-zinc-100 active:bg-zinc-200 border-r border-zinc-300 flex items-center justify-center text-zinc-900 shrink-0"
                                >
                                  <Minus className="w-4 h-4 stroke-[2.5]" />
                                </button>
                                <span className="flex-1 text-sm font-black text-zinc-950 text-center tabular-nums">
                                  {val}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => bumpQty(product.id, size, 1)}
                                  className="w-10 h-full bg-zinc-900 active:bg-black border-l border-zinc-900 flex items-center justify-center text-white shrink-0"
                                >
                                  <Plus className="w-4 h-4 stroke-[2.5]" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Quick row footer */}
                  {canViewPrices && (() => {
                    const presets = getSizePresets(product.sizes);
                    return (
                      <div className="space-y-2 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => applyPresetToRow(product.id, presets.rostovka.map)}
                            title={presets.rostovka.tooltip}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 active:border-zinc-900 text-zinc-900 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums"
                          >
                            + Ростовка ({presets.rostovka.total})
                          </button>
                          {presets.popular && (
                            <button
                              type="button"
                              onClick={() => applyPresetToRow(product.id, presets.popular!.map)}
                              title={presets.popular.tooltip}
                              className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 active:border-zinc-900 text-zinc-900 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums"
                            >
                              + Ходові ({presets.popular.total})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => applyPresetToRow(product.id, presets.oneEach.map)}
                            title={presets.oneEach.tooltip}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 active:border-zinc-900 text-zinc-900 text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            + По 1 парі
                          </button>
                        </div>

                        {rowPairs > 0 && (
                          <div className="flex items-center justify-between pt-0.5">
                            <button
                              type="button"
                              onClick={() => clearRow(product.id)}
                              className="text-xs font-medium text-zinc-400 active:text-zinc-900"
                            >
                              Очистити
                            </button>
                            <span className="text-xs font-black text-emerald-700 tabular-nums">
                              {rowPairs} {pluralUk(rowPairs, ['пара', 'пари', 'пар'])}
                              {typeof effPrice === 'number' && effPrice > 0
                                ? ` • $${formatUSD(rowPairs * effPrice)}`
                                : ' • ціна уточн.'}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* DESKTOP VIEW: Fast spreadsheet matrix table */}
      <div className="hidden lg:block bg-white border border-gray-200 rounded-3xl shadow-sm overflow-clip">
        <div className={tableSizes.length > 10 ? 'overflow-x-auto' : 'overflow-x-visible'}>
          <table className="w-full border-collapse text-sm">
            <thead className="sticky top-16 z-20">
              <tr className="bg-zinc-950 text-white text-[11px] uppercase tracking-wider">
                <th className="py-3 px-4 text-left font-bold min-w-[210px]">Модель</th>
                <th className="py-3 px-3 text-right font-bold whitespace-nowrap">Ціна</th>
                {tableSizes.map((s) => (
                  <th key={s} className="py-3 px-1.5 text-center font-bold w-12">
                    {s}
                  </th>
                ))}
                <th className="py-3 px-3 text-center font-bold whitespace-nowrap">Швидкий вибір</th>
                <th className="py-3 px-3 text-right font-bold whitespace-nowrap">Разом</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {products.map((product) => {
                const effPrice = getEffectivePrice(product.price, vipDiscount);
                const row = quantities[product.id] || {};
                const rowPairs = (Object.values(row) as number[]).reduce(
                  (s, q) => s + (Number(q) || 0),
                  0
                );
                const badge =
                  product.badge && product.badge !== 'none'
                    ? PRODUCT_BADGE_META[product.badge]
                    : null;

                return (
                  <tr
                    key={product.id}
                    className={cn(
                      'transition-colors',
                      !product.inStock ? 'opacity-50 bg-gray-50/70' : 'hover:bg-gray-50/80',
                      rowPairs > 0 && 'bg-emerald-50/40'
                    )}
                  >
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenProduct(product)}
                        className="flex items-center gap-3 text-left group"
                      >
                        <div className="w-11 h-11 rounded-xl bg-white border border-gray-200 overflow-hidden shrink-0 p-0.5 flex items-center justify-center">
                          {product.images[0] && (
                            <img
                              src={product.images[0]}
                              alt={product.name}
                              className="block w-full h-full object-contain object-center"
                              referrerPolicy="no-referrer"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-gray-900 group-hover:underline">
                              {product.name}
                            </span>
                            {badge && (
                              <span
                                className={cn(
                                  'px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase',
                                  badge.className
                                )}
                              >
                                {badge.label}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-gray-400">
                            {product.category}
                            {!product.inStock && ' • Немає в наявності'}
                          </div>
                        </div>
                      </button>
                    </td>

                    <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums">
                      {canViewPrices && typeof effPrice === 'number' && effPrice > 0 ? (
                        <div>
                          <div className="font-black text-gray-900">${formatUSD(effPrice)}</div>
                          <div className="text-[11px] text-zinc-500 font-medium">{formatUAH(effPrice)}</div>
                        </div>
                      ) : canViewPrices ? (
                        <span className="inline-flex items-center px-2 py-1 rounded-lg bg-amber-50 border border-amber-200/80 text-amber-800 text-[10px] font-bold">
                          Ціна уточн.
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openAccessModal('register')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-gray-100 text-gray-600 text-[10px] font-bold"
                        >
                          <Lock className="w-3 h-3" /> Опт
                        </button>
                      )}
                    </td>

                    {tableSizes.map((size) => {
                      const hasSize = product.sizes.includes(size);
                      const val = row[size] || 0;
                      const canOrder = canViewPrices;
                      return (
                        <td key={size} className="py-2 px-1 text-center">
                          {hasSize && product.inStock ? (
                            <input
                              type="number"
                              min={0}
                              max={999}
                              disabled={!canOrder}
                              value={val === 0 ? '' : val}
                              placeholder="·"
                              onChange={(e) => setQty(product.id, size, Number(e.target.value))}
                              className={cn(
                                'w-10 h-9 text-center rounded-lg border text-sm font-bold outline-none transition-all tabular-nums',
                                val > 0
                                  ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                                  : 'border-gray-200 bg-white focus:border-black',
                                !canOrder && 'cursor-not-allowed bg-gray-50'
                              )}
                            />
                          ) : (
                            <span className="text-gray-200 text-xs">—</span>
                          )}
                        </td>
                      );
                    })}

                    <td className="py-2 px-2 text-center">
                      {product.inStock && canViewPrices && product.sizes.length > 0 ? (() => {
                        const presets = getSizePresets(product.sizes);
                        return (
                          <div className="inline-flex items-center justify-center flex-wrap xl:flex-nowrap gap-1">
                            <button
                              type="button"
                              onClick={() => applyPresetToRow(product.id, presets.rostovka.map)}
                              title={presets.rostovka.tooltip}
                              className="px-2 py-1 rounded-lg bg-white border border-gray-200 hover:border-zinc-900 text-zinc-900 text-[11px] font-semibold transition-colors active:scale-95 whitespace-nowrap tabular-nums"
                            >
                              + Ростовка ({presets.rostovka.total})
                            </button>
                            {presets.popular && (
                              <button
                                type="button"
                                onClick={() => applyPresetToRow(product.id, presets.popular!.map)}
                                title={presets.popular.tooltip}
                                className="px-2 py-1 rounded-lg bg-white border border-gray-200 hover:border-zinc-900 text-zinc-900 text-[11px] font-semibold transition-colors active:scale-95 whitespace-nowrap tabular-nums"
                              >
                                + Ходові ({presets.popular.total})
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => applyPresetToRow(product.id, presets.oneEach.map)}
                              title={presets.oneEach.tooltip}
                              className="px-2 py-1 rounded-lg bg-white border border-gray-200 hover:border-zinc-900 text-zinc-900 text-[11px] font-semibold transition-colors active:scale-95 whitespace-nowrap"
                            >
                              + По 1
                            </button>
                            {rowPairs > 0 && (
                              <button
                                type="button"
                                onClick={() => clearRow(product.id)}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-zinc-900 hover:bg-gray-100 transition-colors"
                                title="Очистити рядок"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })() : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>

                    <td className="py-2 px-3 text-right whitespace-nowrap tabular-nums">
                      {rowPairs > 0 ? (
                        <div>
                          <div className="font-black text-emerald-700">
                            {rowPairs} {pluralUk(rowPairs, ['пара', 'пари', 'пар'])}
                          </div>
                          {typeof effPrice === 'number' && effPrice > 0 && (
                            <div className="text-[10px] text-gray-500 font-bold">
                              ${formatUSD(rowPairs * effPrice)}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-gray-300 text-xs">0</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sticky Bulk Action Bar */}
      {summary.pairs > 0 && (
        <div className="sticky bottom-3 z-30 bg-zinc-950 text-white rounded-2xl p-3.5 sm:p-4 shadow-2xl border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold">
              Обрано у швидкому прайсі
            </div>
            <div className="text-sm sm:text-lg font-black tabular-nums">
              {summary.pairs} {pluralUk(summary.pairs, ['пара', 'пари', 'пар'])} ({summary.modelsCount} мод.) • ${formatUSD(summary.totalUsd)}
              <span className="text-xs font-medium text-zinc-400 ml-1.5">
                ({formatUAH(summary.totalUsd)})
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setQuantities({})}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Очистити</span>
            </button>
            <button
              type="button"
              onClick={handleBulkAdd}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-black transition-colors"
            >
              <ShoppingCart className="w-4 h-4" />
              Додати все до кошика
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
