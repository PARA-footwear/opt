import React, { useState } from 'react';
import { Lock, Plus } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { PRODUCT_BADGE_META, type Product } from '../types';
import { useCurrency } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';

export const ProductCard: React.FC<{ product: Product; onOpen: (p: Product) => void }> = ({
  product,
  onOpen,
}) => {
  const { formatUAH } = useCurrency();
  const { canViewPrices, openAccessModal } = useAuth();
  const [hovered, setHovered] = useState(false);

  const hasSecondImage = product.images.length > 1;
  const activeImg = hovered && hasSecondImage ? product.images[1] : product.images[0];

  const sortedSizes = [...product.sizes].sort((a, b) => Number(a) - Number(b));
  const sizeRange =
    sortedSizes.length > 1
      ? `${sortedSizes[0]}–${sortedSizes[sortedSizes.length - 1]}`
      : sortedSizes[0] || '';

  // Strictly max one micro-badge in corner
  const badgeText = !product.inStock
    ? 'НЕМАЄ'
    : product.badge && product.badge !== 'none'
      ? PRODUCT_BADGE_META[product.badge].label.toUpperCase()
      : 'В НАЯВНОСТІ';

  return (
    <article
      className="group cursor-pointer flex flex-col h-full bg-white"
      onClick={() => onOpen(product)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Studio Image Surface */}
      <div className="aspect-[4/5] bg-[#F3F3F1] relative overflow-hidden flex items-center justify-center">
        {activeImg && (
          <img
            src={activeImg}
            alt={product.name}
            loading="lazy"
            className={cn(
              'w-full h-full object-contain p-4 sm:p-6 transition-transform duration-500 ease-out group-hover:scale-[1.03]',
              !product.inStock && 'opacity-50'
            )}
            referrerPolicy="no-referrer"
          />
        )}

        {/* Single Micro-Badge */}
        <span
          className={cn(
            'absolute top-2.5 left-2.5 px-2 py-1 text-[10px] leading-none font-medium uppercase tracking-[0.06em]',
            !product.inStock
              ? 'bg-[#111111] text-white'
              : 'bg-white/90 text-[#111111] border border-[#E5E5E2]'
          )}
        >
          {badgeText}
        </span>
      </div>

      {/* Product Info — Strict Hierarchy */}
      <div className="pt-3.5 flex flex-col flex-1">
        <h3 className="font-display text-sm sm:text-[15px] font-medium text-[#111111] leading-snug tracking-[-0.02em] group-hover:underline underline-offset-4 decoration-[#111111]/40">
          {product.name}
        </h3>

        <p className="text-[12px] text-[#6E6E6B] mt-1 tabular-nums truncate">
          {product.category}
          {sizeRange ? ` • ${sizeRange}` : ''}
        </p>

        {/* Bottom Price + Quick Action pinned to bottom */}
        <div className="mt-auto pt-3.5 flex items-end justify-between gap-2 border-t border-transparent">
          {canViewPrices && typeof product.price === 'number' ? (
            <div className="tabular-nums">
              <div className="text-sm sm:text-[15px] font-medium text-[#111111] leading-none">
                ${product.price}
              </div>
              <div className="text-[11px] text-[#6E6E6B] mt-1 leading-none">
                {formatUAH(product.price)}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openAccessModal('register');
              }}
              className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.06em] font-medium text-[#6E6E6B] hover:text-[#111111] transition-colors"
            >
              <Lock className="w-3 h-3" strokeWidth={1.5} />
              <span>Оптова ціна</span>
            </button>
          )}

          {canViewPrices && product.inStock && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(product);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#E5E5E2] hover:border-[#111111] hover:bg-[#111111] hover:text-white text-[#111111] text-[11px] font-medium transition-colors shrink-0"
            >
              <Plus className="w-3 h-3" strokeWidth={1.5} />
              <span>В заявку</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
