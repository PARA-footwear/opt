import React, { useMemo, useState } from 'react';
import { ShoppingBag, Layers, Lock, RotateCcw, Plus, Minus } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import { AVAILABLE_SIZES, type CartItem, type Product } from '../types';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/SettingsContext';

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
  const { canViewPrices, openAccessModal } = useAuth();
  const { formatUAH } = useCurrency();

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

  const addPackToRow = (product: Product) => {
    setQuantities((prev) => {
      const current = { ...(prev[product.id] || {}) };
      for (const s of product.sizes) {
        current[s] = (current[s] || 0) + 1;
      }
      return { ...prev, [product.id]: current };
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
      const price = typeof p.price === 'number' ? p.price : 0;
      let rowPairs = 0;
      for (const q of Object.values(row) as number[]) {
        rowPairs += q || 0;
      }
      if (rowPairs > 0) {
        modelsCount += 1;
        pairs += rowPairs;
        totalUsd += rowPairs * price;
      }
    }
    return { pairs, totalUsd: Number(totalUsd.toFixed(2)), modelsCount };
  }, [products, quantities]);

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
      if (typeof p.price !== 'number') continue;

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
            price: p.price,
          });
          addedLines += 1;
        }
      }
    }

    if (addedLines > 0) {
      toast.success(`Додано ${summary.pairs} пар (${summary.modelsCount} мод.) у заявку`);
      setQuantities({});
    }
  };

  return (
    <div className="space-y-6">
      {/* MOBILE VIEW: Crisp monochrome tap cards */}
      <div className="md:hidden divide-y divide-[#E5E5E2] border-y border-[#E5E5E2]">
        {products.map((product) => {
          const row = quantities[product.id] || {};
          const rowPairs = (Object.values(row) as number[]).reduce(
            (s, q) => s + (Number(q) || 0),
            0
          );

          return (
            <div
              key={product.id}
              className={cn(
                'py-4 space-y-3 transition-colors',
                rowPairs > 0 ? 'bg-[#F3F3F1]/60 px-2 -mx-2' : 'bg-white',
                !product.inStock && 'opacity-50'
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onOpenProduct(product)}
                  className="flex items-center gap-3 text-left min-w-0 flex-1"
                >
                  <div className="w-12 h-15 bg-[#F3F3F1] overflow-hidden shrink-0 flex items-center justify-center">
                    {product.images[0] && (
                      <img
                        src={product.images[0]}
                        alt={product.name}
                        className="w-full h-full object-contain p-1"
                        referrerPolicy="no-referrer"
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="font-display font-medium text-sm text-[#111111] truncate">
                      {product.name}
                    </div>
                    <div className="text-[11px] text-[#6E6E6B] truncate">
                      {product.category}
                      {!product.inStock && ' • Немає'}
                    </div>
                  </div>
                </button>

                <div className="text-right shrink-0 tabular-nums">
                  {canViewPrices && typeof product.price === 'number' ? (
                    <>
                      <div className="text-sm font-medium text-[#111111] leading-none">
                        ${product.price}
                      </div>
                      <div className="text-[10px] text-[#6E6E6B] mt-1">
                        {formatUAH(product.price)}
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openAccessModal('register')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#E5E5E2] text-[#6E6E6B] text-[10px] uppercase tracking-[0.06em] font-medium"
                    >
                      <Lock className="w-3 h-3" strokeWidth={1.5} /> Опт
                    </button>
                  )}
                </div>
              </div>

              {product.inStock && (
                <>
                  <div className="grid grid-cols-4 gap-1.5">
                    {product.sizes.map((size) => {
                      const val = row[size] || 0;
                      const isActive = val > 0;

                      if (!canViewPrices) {
                        return (
                          <div
                            key={size}
                            onClick={() => openAccessModal('register')}
                            className="py-2 border border-[#E5E5E2] bg-[#F3F3F1] text-center text-xs text-[#6E6E6B] tabular-nums"
                          >
                            {size}
                          </div>
                        );
                      }

                      return (
                        <div
                          key={size}
                          className={cn(
                            'border transition-colors select-none',
                            isActive
                              ? 'border-[#111111] bg-white'
                              : 'border-[#E5E5E2] bg-[#F3F3F1]/50'
                          )}
                        >
                          {!isActive ? (
                            <button
                              type="button"
                              onClick={() => bumpQty(product.id, size, 1)}
                              className="w-full py-2 flex flex-col items-center justify-center"
                            >
                              <span className="text-xs font-medium text-[#111111] tabular-nums leading-none">
                                {size}
                              </span>
                              <span className="text-[10px] text-[#6E6E6B] mt-0.5">+1</span>
                            </button>
                          ) : (
                            <div className="flex flex-col items-center py-1 px-1">
                              <span className="text-[10px] text-[#6E6E6B] leading-none mb-1 tabular-nums">
                                {size}
                              </span>
                              <div className="flex items-center justify-between w-full">
                                <button
                                  type="button"
                                  onClick={() => bumpQty(product.id, size, -1)}
                                  className="w-6 h-6 border border-[#E5E5E2] flex items-center justify-center text-[#111111]"
                                >
                                  <Minus className="w-3 h-3" strokeWidth={1.5} />
                                </button>
                                <span className="text-xs font-medium text-[#111111] tabular-nums">
                                  {val}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => bumpQty(product.id, size, 1)}
                                  className="w-6 h-6 bg-[#111111] flex items-center justify-center text-white"
                                >
                                  <Plus className="w-3 h-3" strokeWidth={1.5} />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {canViewPrices && (
                    <div className="flex items-center justify-between pt-0.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => addPackToRow(product)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#111111] text-white text-[11px] uppercase tracking-[0.06em] font-medium"
                        >
                          <Layers className="w-3 h-3" strokeWidth={1.5} />+ Ростовка
                        </button>
                        {rowPairs > 0 && (
                          <button
                            type="button"
                            onClick={() => clearRow(product.id)}
                            className="px-2.5 py-1.5 border border-[#E5E5E2] text-[#6E6E6B] text-[11px] font-medium"
                          >
                            Скинути
                          </button>
                        )}
                      </div>

                      {rowPairs > 0 && typeof product.price === 'number' && (
                        <span className="text-xs font-medium text-[#111111] tabular-nums">
                          {rowPairs} пар • ${(rowPairs * product.price).toFixed(0)}
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* DESKTOP VIEW: Minimalist B2B Matrix Table */}
      <div className="hidden md:block border border-[#E5E5E2] bg-white overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-[#E5E5E2] bg-[#F3F3F1] text-[#6E6E6B] text-[11px] uppercase tracking-[0.08em]">
              <th className="py-3 px-4 text-left font-medium min-w-[220px]">Модель</th>
              <th className="py-3 px-3 text-right font-medium whitespace-nowrap">Ціна</th>
              {AVAILABLE_SIZES.map((s) => (
                <th key={s} className="py-3 px-1.5 text-center font-medium w-12 tabular-nums">
                  {s}
                </th>
              ))}
              <th className="py-3 px-3 text-center font-medium whitespace-nowrap">Ростовка</th>
              <th className="py-3 px-4 text-right font-medium whitespace-nowrap">Разом</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E5E2]">
            {products.map((product) => {
              const row = quantities[product.id] || {};
              const rowPairs = (Object.values(row) as number[]).reduce(
                (s, q) => s + (Number(q) || 0),
                0
              );

              return (
                <tr
                  key={product.id}
                  className={cn(
                    'transition-colors',
                    !product.inStock ? 'opacity-45 bg-[#F3F3F1]/40' : 'hover:bg-[#F3F3F1]/50',
                    rowPairs > 0 && 'bg-[#F3F3F1]/80'
                  )}
                >
                  <td className="py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => onOpenProduct(product)}
                      className="flex items-center gap-3 text-left group"
                    >
                      <div className="w-11 h-14 bg-[#F3F3F1] overflow-hidden shrink-0 flex items-center justify-center">
                        {product.images[0] && (
                          <img
                            src={product.images[0]}
                            alt={product.name}
                            className="w-full h-full object-contain p-1"
                            referrerPolicy="no-referrer"
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-display font-medium text-[#111111] group-hover:underline underline-offset-4">
                          {product.name}
                        </div>
                        <div className="text-[11px] text-[#6E6E6B]">
                          {product.category}
                          {!product.inStock && ' • Немає'}
                        </div>
                      </div>
                    </button>
                  </td>

                  <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums">
                    {canViewPrices && typeof product.price === 'number' ? (
                      <div>
                        <div className="font-medium text-[#111111]">${product.price}</div>
                        <div className="text-[11px] text-[#6E6E6B]">{formatUAH(product.price)}</div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openAccessModal('register')}
                        className="inline-flex items-center gap-1 px-2 py-1 border border-[#E5E5E2] text-[#6E6E6B] hover:text-[#111111] text-[10px] uppercase tracking-[0.06em] font-medium"
                      >
                        <Lock className="w-3 h-3" strokeWidth={1.5} /> Опт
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
                              'w-10 h-9 text-center border text-xs font-medium tabular-nums outline-none transition-colors',
                              val > 0
                                ? 'border-[#111111] bg-[#111111] text-white'
                                : 'border-[#E5E5E2] bg-white text-[#111111] focus:border-[#111111]',
                              !canViewPrices && 'cursor-not-allowed bg-[#F3F3F1]'
                            )}
                          />
                        ) : (
                          <span className="text-[#D4D4D2] text-xs">—</span>
                        )}
                      </td>
                    );
                  })}

                  <td className="py-2 px-2 text-center">
                    {product.inStock && canViewPrices ? (
                      <button
                        type="button"
                        onClick={() => addPackToRow(product)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#E5E5E2] hover:border-[#111111] hover:bg-[#111111] hover:text-white text-[#111111] text-[11px] font-medium transition-colors whitespace-nowrap"
                        title="Додати +1 до кожного доступного розміру"
                      >
                        <Layers className="w-3 h-3" strokeWidth={1.5} /> +1
                      </button>
                    ) : (
                      <span className="text-[#D4D4D2]">—</span>
                    )}
                  </td>

                  <td className="py-2 px-4 text-right whitespace-nowrap tabular-nums">
                    {rowPairs > 0 ? (
                      <div>
                        <div className="font-medium text-[#111111]">{rowPairs} пар</div>
                        {typeof product.price === 'number' && (
                          <div className="text-[11px] text-[#6E6E6B]">
                            ${(rowPairs * product.price).toFixed(0)}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-[#D4D4D2] text-xs">0</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Sticky Bulk Action Bar */}
      {summary.pairs > 0 && (
        <div className="sticky bottom-3 z-30 bg-[#111111] text-white p-4 border border-[#111111] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="tabular-nums">
            <div className="text-[10px] uppercase tracking-[0.1em] text-[#A1A19D]">
              Обрано у швидкому прайсі
            </div>
            <div className="text-sm sm:text-base font-medium mt-0.5">
              {summary.pairs} пар ({summary.modelsCount} мод.) — ${summary.totalUsd}
              <span className="text-xs text-[#A1A19D] ml-2">
                ({formatUAH(summary.totalUsd)})
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setQuantities({})}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 border border-white/25 hover:border-white text-xs uppercase tracking-[0.06em] font-medium transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">Очистити</span>
            </button>
            <button
              type="button"
              onClick={handleBulkAdd}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-white hover:bg-[#F3F3F1] text-[#111111] text-xs uppercase tracking-[0.08em] font-medium transition-colors"
            >
              <ShoppingBag className="w-3.5 h-3.5" strokeWidth={1.5} />
              Додати в заявку
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
