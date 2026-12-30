import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { Lock, Pencil } from 'lucide-react';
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
  const { canViewPrices, isAdmin, vipDiscount } = useAuth();
  const [hovered, setHovered] = useState(false);

  const hasSecondImage = product.images.length > 1;
  const activeImg = hovered && hasSecondImage ? product.images[1] : product.images[0];
  const badge =
    product.badge && product.badge !== 'none' ? PRODUCT_BADGE_META[product.badge] : null;
  const effectivePrice = getEffectivePrice(product.price, vipDiscount);
  const sortedSizes = [...product.sizes].sort((a, b) => Number(a) - Number(b));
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
      className="group cursor-pointer bg-white rounded-2xl sm:rounded-3xl overflow-hidden border border-gray-200/80 hover:border-zinc-900/25 hover:shadow-xl hover:shadow-zinc-900/5 transition-all duration-200 flex flex-col h-full"
      onClick={() => onOpen(product)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="w-full aspect-square overflow-hidden bg-white relative flex items-center justify-center">
        {activeImg && (
          <img
            src={activeImg}
            alt={product.name}
            loading="lazy"
            className="block w-full h-full object-contain object-center rounded-none border-0 group-hover:scale-105 transition-transform duration-500"
            referrerPolicy="no-referrer"
          />
        )}

        {/* Top-left badge */}
        {badge && product.inStock && (
          <span
            className={cn(
              'absolute top-2.5 left-2.5 px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider shadow-sm',
              badge.className
            )}
          >
            {badge.label}
          </span>
        )}

        {/* Admin quick-edit link (supports middle-click / Ctrl+click to open in new tab) */}
        {isAdmin && (
          <Link
            to={`/admin?edit=${encodeURIComponent(product.id)}`}
            onClick={(e) => e.stopPropagation()}
            onAuxClick={(e) => e.stopPropagation()}
            className="absolute top-2.5 right-2.5 z-10 p-2 rounded-full bg-zinc-900/85 hover:bg-black text-white shadow-md backdrop-blur-sm opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-all hover:scale-105"
            title="Редагувати модель (Адмін — коліщатко відкриє в новій вкладці)"
          >
            <Pencil className="w-3.5 h-3.5" />
          </Link>
        )}

        {/* Photo count indicator */}
        {product.images.length > 1 && (
          <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex gap-1 bg-black/45 backdrop-blur-sm ring-1 ring-white/20 px-2 py-1 rounded-full">
            {product.images.slice(0, 5).map((_, idx) => (
              <span
                key={idx}
                className={cn(
                  'w-1.5 h-1.5 rounded-full transition-all duration-200',
                  (hovered && idx === 1) || (!hovered && idx === 0)
                    ? 'bg-white w-3'
                    : 'bg-white/60'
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

      <div className="p-3 sm:p-3.5 space-y-2 flex-1 flex flex-col justify-between">
        <div>
          <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold truncate">
            {product.category}
            {product.season ? ` • ${product.season}` : ''}
          </p>
          <div className="flex justify-between items-start gap-2 mt-0.5">
            <h3 className="text-sm md:text-base font-extrabold text-zinc-900 leading-snug break-words min-w-0">
              {product.name}
            </h3>
            {canViewPrices && typeof effectivePrice === 'number' && effectivePrice > 0 ? (
              <div className="text-right shrink-0 tabular-nums">
                <div className="flex items-baseline justify-end gap-1">
                  {hasVipDiscount && (
                    <span className="text-[11px] text-zinc-500 line-through font-medium">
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
                <div className="text-[11px] text-zinc-500 font-semibold mt-0.5">
                  {formatUAH(effectivePrice)}
                </div>
              </div>
            ) : canViewPrices ? (
              <div className="shrink-0 inline-flex items-center px-2 py-1 rounded-lg bg-amber-50 border border-amber-200/80 text-amber-800 text-[10px] font-bold whitespace-nowrap">
                Ціна уточн.
              </div>
            ) : (
              <div className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-100 text-zinc-700 text-[10px] font-bold">
                <Lock className="w-3 h-3" />
                <span>Опт</span>
              </div>
            )}
          </div>
        </div>

        {sortedSizes.length > 0 && (
          <div className="pt-2 mt-auto flex items-center justify-between text-[11px] text-zinc-500 font-semibold border-t border-gray-100 tabular-nums">
            <span className="truncate">
              {sortedSizes[0]}–{sortedSizes[sortedSizes.length - 1]} ({sortedSizes.length} розм.)
            </span>
            <span className="text-zinc-900 font-bold opacity-0 group-hover:opacity-100 transition-opacity duration-150 hidden sm:inline shrink-0 ml-2">
              Обрати →
            </span>
          </div>
        )}
      </div>
    </motion.div>
  );
};
