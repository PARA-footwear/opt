import React, { useMemo, useState } from 'react';
import { ShoppingCart, Layers, Lock, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import { AVAILABLE_SIZES, PRODUCT_BADGE_META, type CartItem, type Product } from '../types';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/SettingsContext';
import { getEffectivePrice } from '../lib/pricing';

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

  // quantities[productId][size] = number
  const [quantities, setQuantities] = useState<Record<string, Record<string, number>>>({});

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

  const addPackToRow = (product: Product) => {
    setQuantities((prev) => {
      const current = { ...(prev[product.id] || {}) };
      for (const s of product.sizes) {
        current[s] = (current[s] || 0) + 1;
      }
      return { ...prev, [product.id]: current };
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
      if (!row) continue;
      const effPrice = getEffectivePrice(p.price, vipDiscount);
      if (typeof effPrice !== 'number') continue;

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
            price: effPrice,
          });
          addedLines += 1;
        }
      }
    }

    if (addedLines > 0) {
      toast.success(`Додано ${summary.pairs} пар (${summary.modelsCount} мод.) у кошик`);
      setQuantities({});
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-gray-200 rounded-3xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-zinc-950 text-white text-[11px] uppercase tracking-wider">
                <th className="py-3 px-4 text-left font-bold min-w-[210px]">Модель</th>
                <th className="py-3 px-3 text-right font-bold whitespace-nowrap">Ціна</th>
                {AVAILABLE_SIZES.map((s) => (
                  <th key={s} className="py-3 px-1.5 text-center font-bold w-12">
                    {s}
                  </th>
                ))}
                <th className="py-3 px-3 text-center font-bold whitespace-nowrap">Ростовка</th>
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
                        <div className="w-11 h-11 rounded-xl bg-gray-100 border border-gray-200 overflow-hidden shrink-0 flex items-center justify-center">
                          {product.images[0] && (
                            <img
                              src={product.images[0]}
                              alt={product.name}
                              className="max-w-full max-h-full object-contain"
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

                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {canViewPrices && typeof effPrice === 'number' ? (
                        <div>
                          <div className="font-black text-gray-900">${effPrice}</div>
                          <div className="text-[10px] text-gray-400">{formatUAH(effPrice)}</div>
                        </div>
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

                    {AVAILABLE_SIZES.map((size) => {
                      const hasSize = product.sizes.includes(size);
                      const val = row[size] || 0;
                      return (
                        <td key={size} className="py-2 px-1 text-center">
                          {hasSize && product.inStock ? (
                            <input
                              type="number"
                              min={0}
                              max={999}
                              disabled={!canViewPrices}
                              value={val === 0 ? '' : val}
                              placeholder="·"
                              onChange={(e) => setQty(product.id, size, Number(e.target.value))}
                              className={cn(
                                'w-10 h-9 text-center rounded-lg border text-sm font-bold outline-none transition-all',
                                val > 0
                                  ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                                  : 'border-gray-200 bg-white focus:border-black',
                                !canViewPrices && 'cursor-not-allowed bg-gray-50'
                              )}
                            />
                          ) : (
                            <span className="text-gray-200 text-xs">—</span>
                          )}
                        </td>
                      );
                    })}

                    <td className="py-2 px-2 text-center">
                      {product.inStock && canViewPrices ? (
                        <button
                          type="button"
                          onClick={() => addPackToRow(product)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-black hover:text-white text-gray-700 text-[11px] font-bold transition-colors whitespace-nowrap"
                          title="Додати +1 до кожного доступного розміру"
                        >
                          <Layers className="w-3.5 h-3.5" /> +1
                        </button>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>

                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {rowPairs > 0 ? (
                        <div>
                          <div className="font-black text-emerald-700">{rowPairs} пар</div>
                          {typeof effPrice === 'number' && (
                            <div className="text-[10px] text-gray-500 font-bold">
                              ${(rowPairs * effPrice).toFixed(0)}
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
        <div className="sticky bottom-4 z-30 bg-zinc-950 text-white rounded-2xl p-4 shadow-2xl border border-white/10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-zinc-400 font-bold">
                Обрано у таблиці
              </div>
              <div className="text-base sm:text-lg font-black">
                {summary.pairs} пар ({summary.modelsCount} мод.) • ${summary.totalUsd}
                <span className="text-xs font-medium text-zinc-400 ml-2">
                  ({formatUAH(summary.totalUsd)})
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setQuantities({})}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Очистити
            </button>
            <button
              type="button"
              onClick={handleBulkAdd}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-black transition-colors"
            >
              <ShoppingCart className="w-4 h-4" />
              Додати все в кошик
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
