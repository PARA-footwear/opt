import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Lock } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { PRODUCT_BADGE_META, type Product } from '../types';
import { useCurrency } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import { getEffectivePrice } from '../lib/pricing';

export const ProductCard: React.FC<{ product: Product; onOpen: (p: Product) => void }> = ({
  product,
  onOpen,
}) => {
  const { formatUAH } = useCurrency();
  const { canViewPrices, vipDiscount } = useAuth();
  const [hovered, setHovered] = useState(false);

  const hasSecondImage = product.images.length > 1;
  const activeImg = hovered && hasSecondImage ? product.images[1] : product.images[0];
  const badge =
    product.badge && product.badge !== 'none' ? PRODUCT_BADGE_META[product.badge] : null;
  const effectivePrice = getEffectivePrice(product.price, vipDiscount);
  const hasVipDiscount =
    canViewPrices &&
    vipDiscount > 0 &&
    typeof product.price === 'number' &&
    typeof effectivePrice === 'number' &&
    effectivePrice < product.price;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="group cursor-pointer bg-white rounded-2xl sm:rounded-3xl p-2 sm:p-2.5 border border-gray-200/70 hover:border-zinc-900/20 hover:shadow-xl hover:shadow-zinc-900/5 transition-all duration-300 flex flex-col"
      onClick={() => onOpen(product)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="aspect-square overflow-hidden rounded-xl sm:rounded-2xl bg-[#f4f4f5] relative flex items-center justify-center">
        {activeImg && (
          <img
            src={activeImg}
            alt={product.name}
            loading="lazy"
            className="max-w-full max-h-full object-contain group-hover:scale-105 transition-transform duration-500 p-1"
            referrerPolicy="no-referrer"
          />
        )}

        {/* Top-left badge */}
        {badge && product.inStock && (
          <span
            className={cn(
              'absolute top-2 left-2 px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider shadow-sm',
              badge.className
            )}
          >
            {badge.label}
          </span>
        )}

        {/* Photo count indicator */}
        {product.images.length > 1 && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-1 bg-black/30 backdrop-blur-sm px-2 py-1 rounded-full">
            {product.images.slice(0, 5).map((_, idx) => (
              <span
                key={idx}
                className={cn(
                  'w-1.5 h-1.5 rounded-full transition-all',
                  (hovered && idx === 1) || (!hovered && idx === 0)
                    ? 'bg-white w-3'
                    : 'bg-white/50'
                )}
              />
            ))}
          </div>
        )}

        {!product.inStock && (
          <div className="absolute inset-0 bg-white/70 backdrop-blur-[2px] flex items-center justify-center">
            <span className="text-[11px] sm:text-xs font-extrabold uppercase tracking-widest text-zinc-600 bg-white px-3 py-1.5 rounded-full shadow-sm border border-gray-200">
              Немає в наявності
            </span>
          </div>
        )}
      </div>

      <div className="mt-3 px-1 pb-1 space-y-1.5 flex-1 flex flex-col justify-between">
        <div>
          <p className="text-[10px] text-zinc-400 uppercase tracking-widest font-bold">
            {product.category}
          </p>
          <div className="flex justify-between items-start gap-2 mt-0.5">
            <h3 className="text-sm md:text-base font-extrabold text-zinc-900 leading-tight">
              {product.name}
            </h3>
            {canViewPrices && typeof effectivePrice === 'number' ? (
              <div className="text-right shrink-0">
                <div className="flex items-baseline justify-end gap-1">
                  {hasVipDiscount && (
                    <span className="text-[11px] text-zinc-400 line-through font-medium">
                      ${product.price}
                    </span>
                  )}
                  <span
                    className={cn(
                      'text-base md:text-lg font-black leading-none',
                      hasVipDiscount ? 'text-emerald-700' : 'text-zinc-950'
                    )}
                  >
                    ${effectivePrice}
                  </span>
                </div>
                <div className="text-[10px] md:text-xs text-zinc-400 font-semibold mt-0.5">
                  {formatUAH(effectivePrice)}
                </div>
              </div>
            ) : (
              <div className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-100 text-zinc-700 text-[10px] font-bold">
                <Lock className="w-3 h-3" />
                <span>Опт</span>
              </div>
            )}
          </div>
        </div>

        {product.sizes.length > 0 && (
          <div className="pt-1 flex items-center justify-between text-[10px] text-zinc-400 font-semibold border-t border-gray-100">
            <span className="truncate">
              {product.sizes[0]}–{product.sizes[product.sizes.length - 1]} ({product.sizes.length}{' '}
              розм.)
            </span>
            <span className="text-zinc-900 font-bold opacity-0 group-hover:opacity-100 transition-opacity hidden sm:inline">
              Обрати →
            </span>
          </div>
        )}
      </div>
    </motion.div>
  );
};
