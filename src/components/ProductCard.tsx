import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { Lock, Pencil, ArrowDownToLine, Eye, EyeOff, Flame, MoreVertical, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import { db, doc, updateDoc } from '../firebase';
import { PRODUCT_BADGE_META, type Product } from '../types';
import { useCurrency } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import { getEffectivePrice } from '../lib/pricing';

export const ProductCard: React.FC<{
  product: Product;
  onOpen: (p: Product) => void;
  onQuickEdit?: (p: Product) => void;
}> = ({ product, onOpen, onQuickEdit }) => {
  const { formatUAH } = useCurrency();
  const { canViewPrices, isAdmin, vipDiscount } = useAuth();
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [busyAction, setBusyAction] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipedRef = useRef(false);
  const actionsBarRef = useRef<HTMLDivElement | null>(null);

  // Auto-collapse mobile quick-actions bar on scroll or tap anywhere outside it
  useEffect(() => {
    if (!mobileActionsOpen) return;
    const handleScroll = () => setMobileActionsOpen(false);
    const handlePointerDown = (e: PointerEvent) => {
      if (actionsBarRef.current && !actionsBarRef.current.contains(e.target as Node)) {
        setMobileActionsOpen(false);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('scroll', handleScroll);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [mobileActionsOpen]);

  const handleQuickToggleStock = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busyAction) return;
    setBusyAction(true);
    try {
      const next = !product.inStock;
      await updateDoc(doc(db, 'products', product.id), { inStock: next });
      setMobileActionsOpen(false);
      toast.success(next ? `${product.name}: в наявності` : `${product.name}: немає в наявності`);
    } catch {
      toast.error('Помилка оновлення наявності');
    } finally {
      setBusyAction(false);
    }
  };

  const handleQuickToggleBottom = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busyAction) return;
    setBusyAction(true);
    try {
      const next = !product.pushedToBottom;
      await updateDoc(doc(db, 'products', product.id), {
        pushedToBottom: next,
        ...(next && product.badge === 'hit' ? { badge: 'none' } : {}),
      });
      setMobileActionsOpen(false);
      toast.success(next ? `${product.name}: опущено в самий низ` : `${product.name}: повернуто в каталог`);
    } catch {
      toast.error('Помилка зміни позиції');
    } finally {
      setBusyAction(false);
    }
  };

  const handleQuickToggleHit = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busyAction) return;
    setBusyAction(true);
    try {
      const nextIsHit = product.badge !== 'hit';
      await updateDoc(doc(db, 'products', product.id), {
        badge: nextIsHit ? 'hit' : 'none',
        ...(nextIsHit ? { pushedToBottom: false } : {}),
      });
      setMobileActionsOpen(false);
      toast.success(nextIsHit ? `${product.name}: додано в Хіти (топ)` : `${product.name}: прибрано з Хітів`);
    } catch {
      toast.error('Помилка оновлення бейджа');
    } finally {
      setBusyAction(false);
    }
  };

  const hasMultipleImages = product.images.length > 1;
  const displayIdx = activeImgIdx < product.images.length ? activeImgIdx : 0;
  const activeImg = product.images[displayIdx] || product.images[0];

  const prevCardImage = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!hasMultipleImages) return;
    setActiveImgIdx((prev) => (prev - 1 + product.images.length) % product.images.length);
  };

  const nextCardImage = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!hasMultipleImages) return;
    setActiveImgIdx((prev) => (prev + 1) % product.images.length);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!hasMultipleImages || e.touches.length !== 1) return;
    swipedRef.current = false;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!hasMultipleImages || !touchStartRef.current || e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    if (Math.abs(dx) >= 35 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      swipedRef.current = true;
      setActiveImgIdx((prev) =>
        dx < 0
          ? (prev + 1) % product.images.length
          : (prev - 1 + product.images.length) % product.images.length
      );
    }
  };

  const handleCardClick = () => {
    if (mobileActionsOpen) {
      setMobileActionsOpen(false);
      return;
    }
    if (swipedRef.current) {
      swipedRef.current = false;
      return;
    }
    onOpen(product);
  };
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
      onClick={handleCardClick}
    >
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="w-full aspect-square overflow-hidden bg-white relative flex items-center justify-center touch-pan-y"
      >
        {activeImg && (
          <img
            src={activeImg}
            alt={product.name}
            loading="lazy"
            className="block w-full h-full object-contain object-center rounded-none border-0 group-hover:scale-105 transition-transform duration-500"
            referrerPolicy="no-referrer"
          />
        )}

        {/* Desktop subtle left/right edge click zones (no arrows covering the shoe) */}
        {hasMultipleImages && (
          <>
            <button
              type="button"
              onClick={prevCardImage}
              aria-label="Попереднє фото"
              title="Попереднє фото"
              className="hidden sm:block absolute inset-y-0 left-0 w-1/5 z-[5] bg-gradient-to-r from-zinc-900/12 via-zinc-900/[0.03] to-transparent opacity-0 hover:opacity-100 transition-opacity duration-200 cursor-pointer focus:outline-none"
            />
            <button
              type="button"
              onClick={nextCardImage}
              aria-label="Наступне фото"
              title="Наступне фото"
              className="hidden sm:block absolute inset-y-0 right-0 w-1/5 z-[5] bg-gradient-to-l from-zinc-900/12 via-zinc-900/[0.03] to-transparent opacity-0 hover:opacity-100 transition-opacity duration-200 cursor-pointer focus:outline-none"
            />
          </>
        )}

        {/* Top-left badge */}
        {!product.inStock ? (
          <span className="absolute top-2.5 left-2.5 z-[6] px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider shadow-sm bg-red-600 text-white pointer-events-none">
            Немає в наявності
          </span>
        ) : (
          badge && (
            <span
              className={cn(
                'absolute top-2.5 left-2.5 z-[6] px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider shadow-sm pointer-events-none',
                badge.className
              )}
            >
              {badge.label}
            </span>
          )
        )}

        {/* Admin quick-action toolbar (collapsed to a single trigger on mobile to prevent accidental taps) */}
        {isAdmin && (
          <div
            ref={actionsBarRef}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'absolute top-2 right-2 z-10 flex items-center gap-1 p-1 rounded-full bg-zinc-900/85 backdrop-blur-sm shadow-md transition-opacity duration-150',
              mobileActionsOpen || product.pushedToBottom
                ? 'opacity-100'
                : 'opacity-90 sm:opacity-0 sm:group-hover:opacity-100'
            )}
          >
            {/* Mobile single-button toggle when collapsed */}
            {!mobileActionsOpen && (
              <button
                type="button"
                onClick={() => setMobileActionsOpen(true)}
                className={cn(
                  'sm:hidden p-1.5 rounded-full transition-colors',
                  product.pushedToBottom ? 'bg-indigo-500 text-white' : 'text-zinc-100'
                )}
                aria-label="Швидкі дії адміна"
                title="Швидкі дії адміна"
              >
                <MoreVertical className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Action buttons: always rendered on desktop (sm:flex), revealed on mobile only when expanded */}
            <div className={cn('items-center gap-1', mobileActionsOpen ? 'flex' : 'hidden sm:flex')}>
              <button
                type="button"
                disabled={busyAction}
                onClick={handleQuickToggleHit}
                className={cn(
                  'p-1.5 rounded-full transition-colors disabled:opacity-40',
                  product.badge === 'hit'
                    ? 'bg-amber-400 text-zinc-950 hover:bg-amber-300'
                    : 'text-zinc-200 hover:bg-white/15 hover:text-amber-300'
                )}
                title={product.badge === 'hit' ? 'Прибрати з Хітів' : 'Зробити Хітом (підняти в топ)'}
              >
                <Flame className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                disabled={busyAction}
                onClick={handleQuickToggleBottom}
                className={cn(
                  'p-1.5 rounded-full transition-colors disabled:opacity-40',
                  product.pushedToBottom
                    ? 'bg-indigo-500 text-white hover:bg-indigo-400'
                    : 'text-zinc-200 hover:bg-white/15 hover:text-indigo-300'
                )}
                title={
                  product.pushedToBottom
                    ? 'Повернути модель з низу в основний список'
                    : 'Опустити модель в самий низ вітрини'
                }
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                disabled={busyAction}
                onClick={handleQuickToggleStock}
                className={cn(
                  'p-1.5 rounded-full transition-colors disabled:opacity-40',
                  product.inStock
                    ? 'text-emerald-400 hover:bg-white/15'
                    : 'bg-red-500 text-white hover:bg-red-400'
                )}
                title={product.inStock ? 'Прибрати з наявності' : 'Повернути в наявність'}
              >
                {product.inStock ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>

              <Link
                to={`/admin?edit=${encodeURIComponent(product.id)}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setMobileActionsOpen(false);
                  if (
                    onQuickEdit &&
                    !e.metaKey &&
                    !e.ctrlKey &&
                    !e.shiftKey &&
                    !e.altKey &&
                    e.button === 0
                  ) {
                    e.preventDefault();
                    onQuickEdit(product);
                  }
                }}
                onAuxClick={(e) => e.stopPropagation()}
                className="p-1.5 rounded-full text-zinc-200 hover:bg-white/15 hover:text-white transition-colors"
                title="Швидке редагування (фото, ціна, налаштування) • коліщатко — повна адмінка"
              >
                <Pencil className="w-3.5 h-3.5" />
              </Link>

              {mobileActionsOpen && (
                <button
                  type="button"
                  onClick={() => setMobileActionsOpen(false)}
                  className="sm:hidden p-1.5 rounded-full text-zinc-400 hover:text-white"
                  aria-label="Закрити меню дій"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Photo count indicator */}
        {product.images.length > 1 && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-[6] flex gap-1 bg-black/45 backdrop-blur-sm ring-1 ring-white/20 px-2 py-1 rounded-full"
          >
            {product.images.slice(0, 6).map((_, idx) => {
              const dotActive =
                product.images.length <= 6
                  ? displayIdx === idx
                  : Math.min(5, displayIdx) === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveImgIdx(idx)}
                  aria-label={`Фото ${idx + 1}`}
                  className={cn(
                    'h-1.5 rounded-full transition-all duration-200',
                    dotActive ? 'bg-white w-3' : 'bg-white/60 hover:bg-white/85 w-1.5'
                  )}
                />
              );
            })}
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
