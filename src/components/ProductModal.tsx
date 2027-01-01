import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Plus,
  Minus,
  ZoomIn,
  Lock,
  Share2,
  Send,
  MessageCircle,
  Clock,
  Ruler,
  ChevronDown,
  Pencil,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn, pluralUk } from '@/src/lib/utils';
import type { Product, CartItem } from '../types';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import { getEffectivePrice, formatUSD } from '../lib/pricing';
import { getRecommendedFootCm } from '../lib/lastPresets';

export const ProductModal = ({
  product,
  onClose,
  onAddToCart,
  cartItems,
  onQuickEdit,
}: {
  product: Product;
  onClose: () => void;
  onAddToCart: (item: CartItem) => void;
  cartItems: CartItem[];
  onQuickEdit?: (p: Product) => void;
}) => {
  const { formatUAH, getTelegramUrl, getViberUrl } = useSettings();
  const { user, isAdmin, canViewPrices, vipDiscount, openAccessModal } = useAuth();

  const [individualQuantities, setIndividualQuantities] = useState<Record<string, number>>(
    product.sizes.reduce((acc, size) => ({ ...acc, [size]: 0 }), {})
  );
  const [activeImage, setActiveImage] = useState(0);
  const [isZoomed, setIsZoomed] = useState(false);
  const [showSizeChart, setShowSizeChart] = useState(false);
  const tapStartPos = useRef({ x: 0, y: 0 });
  const thumbsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = thumbsRef.current;
    if (!container) return;
    const activeBtn = container.children[activeImage] as HTMLElement | undefined;
    if (activeBtn) {
      activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [activeImage]);

  const sortedSizes = useMemo(
    () => [...product.sizes].sort((a, b) => Number(a) - Number(b)),
    [product.sizes]
  );

  const sizePresets = useMemo(() => {
    const len = sortedSizes.length;
    const midIndices = new Set<number>();
    if (len >= 3) {
      if (len % 2 === 0) {
        midIndices.add(len / 2 - 1);
        midIndices.add(len / 2);
      } else {
        midIndices.add(Math.floor(len / 2));
      }
    }

    const formatTooltip = (entries: [string, number][]) =>
      entries.map(([sz, qty]) => `${sz}:${qty}`).join(', ');

    // 1. Класична ростовка: крайні та проміжні +1, центральні 1–2 розміри +2
    const rostovkaEntries: [string, number][] = sortedSizes.map((sz, idx) => [
      sz,
      midIndices.has(idx) ? 2 : 1,
    ]);
    const rostovkaMap = Object.fromEntries(rostovkaEntries);
    const rostovkaTotal = rostovkaEntries.reduce((sum, [, q]) => sum + q, 0);

    // 2. Ходові: без крайніх (тільки якщо розмірів >= 4), центральні +2, інші середні +1
    const popularEntries: [string, number][] =
      len >= 4
        ? sortedSizes
            .slice(1, -1)
            .map((sz, i) => [sz, midIndices.has(i + 1) ? 2 : 1] as [string, number])
        : [];
    const popularMap = Object.fromEntries(popularEntries);
    const popularTotal = popularEntries.reduce((sum, [, q]) => sum + q, 0);

    // 3. По 1 парі кожного доступного розміру
    const oneEachEntries: [string, number][] = sortedSizes.map((sz) => [sz, 1]);
    const oneEachMap = Object.fromEntries(oneEachEntries);

    return {
      rostovka: {
        map: rostovkaMap,
        total: rostovkaTotal,
        tooltip: formatTooltip(rostovkaEntries),
      },
      popular:
        len >= 4
          ? {
              map: popularMap,
              total: popularTotal,
              tooltip: formatTooltip(popularEntries),
            }
          : null,
      oneEach: {
        map: oneEachMap,
        total: len,
        tooltip: formatTooltip(oneEachEntries),
      },
    };
  }, [sortedSizes]);

  const sizeChartRows = sortedSizes
    .map((sz) => {
      const insole = product.sizeChart?.[sz];
      const foot = getRecommendedFootCm(insole);
      return { size: sz, insole: insole || '', foot: foot || '' };
    })
    .filter((r) => Boolean(r.insole));

  const effectivePrice = getEffectivePrice(product.price, vipDiscount);
  const hasPrice = canViewPrices && typeof effectivePrice === 'number' && effectivePrice > 0;
  const canOrder = canViewPrices;
  const unitPrice = hasPrice ? effectivePrice! : 0;

  const nextImage = () => {
    if (!product.images.length) return;
    setActiveImage((prev) => (prev + 1) % product.images.length);
  };

  const prevImage = () => {
    if (!product.images.length) return;
    setActiveImage((prev) => (prev - 1 + product.images.length) % product.images.length);
  };

  useEffect(() => {
    setActiveImage(0);
    setIsZoomed(false);
    setShowSizeChart(false);
    setIndividualQuantities(product.sizes.reduce((acc, size) => ({ ...acc, [size]: 0 }), {}));
  }, [product.id]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const isEditingInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (!isEditingInput && e.key === 'ArrowRight') nextImage();
      if (!isEditingInput && e.key === 'ArrowLeft') prevImage();
      if (e.key === 'Escape') {
        if (isZoomed) setIsZoomed(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    const originalStyle = window.getComputedStyle(document.body).overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = originalStyle;
    };
  }, [product.images.length, onClose, isZoomed]);

  const getInCartCount = (size: string) => {
    return cartItems
      .filter((item) => item.productId === product.id && item.type === 'individual' && item.size === size)
      .reduce((acc, item) => acc + item.quantity, 0);
  };

  const applyPreset = (presetMap: Record<string, number>) => {
    setIndividualQuantities((prev) => {
      const next = { ...prev };
      for (const [size, delta] of Object.entries(presetMap)) {
        next[size] = Math.min(999, (next[size] || 0) + delta);
      }
      return next;
    });
  };

  const handleAdd = () => {
    if (!canOrder || !product.inStock) return;
    const sizesToAdd = Object.entries(individualQuantities).filter(([_, qty]) => (qty as number) > 0);
    if (sizesToAdd.length === 0) {
      toast.error('Оберіть хоча б одну пару');
      return;
    }
    sizesToAdd.forEach(([size, qty]) => {
      onAddToCart({
        id: Math.random().toString(36).substring(2, 11),
        productId: product.id,
        name: product.name,
        image: product.images[0],
        type: 'individual',
        quantity: qty as number,
        price: unitPrice,
        size,
      });
    });
    setIndividualQuantities(product.sizes.reduce((acc, size) => ({ ...acc, [size]: 0 }), {}));
    toast.success('Додано до кошика');
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}#/?product=${encodeURIComponent(
      product.id
    )}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success('Посилання на модель скопійовано');
    } catch {
      toast.error('Не вдалося скопіювати посилання');
    }
  };

  const updateIndividualQty = (size: string, delta: number | string) => {
    setIndividualQuantities((prev) => {
      const currentVal = prev[size] || 0;
      const newVal = typeof delta === 'string' ? parseInt(delta, 10) || 0 : currentVal + delta;
      return {
        ...prev,
        [size]: Math.max(0, newVal),
      };
    });
  };

  const totalPairsSelected = (Object.values(individualQuantities) as number[]).reduce(
    (acc, qty) => acc + qty,
    0
  );
  const totalIndividualPrice = Math.round(totalPairsSelected * unitPrice * 100) / 100;

  const tgUrl = getTelegramUrl(`Добрий день! Цікавить оптова ціна на модель "${product.name}".`);
  const viberUrl = getViberUrl();

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 md:p-4">
      <AnimatePresence>
        {isZoomed && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] bg-black/90 flex items-center justify-center p-4 touch-none"
          >
            <div className="absolute inset-0 cursor-zoom-out" onClick={() => setIsZoomed(false)} />

            {product.images.length > 1 && (
              <>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    prevImage();
                  }}
                  className="hidden md:flex fixed left-4 lg:left-12 top-1/2 -translate-y-1/2 p-5 bg-white/10 hover:bg-white/20 rounded-full text-white transition-all z-[210] group backdrop-blur-sm border border-white/10"
                >
                  <ChevronLeft className="w-10 h-10 group-hover:-translate-x-1 transition-transform" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    nextImage();
                  }}
                  className="hidden md:flex fixed right-4 lg:right-12 top-1/2 -translate-y-1/2 p-5 bg-white/10 hover:bg-white/20 rounded-full text-white transition-all z-[210] group backdrop-blur-sm border border-white/10"
                >
                  <ChevronRight className="w-10 h-10 group-hover:translate-x-1 transition-transform" />
                </button>
              </>
            )}

            <motion.div
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.2}
              onDragEnd={(_, info) => {
                if (product.images.length <= 1) return;
                if (info.offset.x < -50) nextImage();
                else if (info.offset.x > 50) prevImage();
              }}
              className="relative z-10 w-full h-full flex items-center justify-center cursor-grab active:cursor-grabbing px-8 md:px-20 lg:px-40"
            >
              <motion.img
                key={activeImage}
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                src={product.images[activeImage]}
                alt={product.name}
                className="max-w-full max-h-[85vh] md:max-h-[90vh] w-auto h-auto object-contain shadow-2xl rounded-sm"
                referrerPolicy="no-referrer"
              />

              {product.images.length > 1 && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2">
                  <div className="flex gap-2">
                    {product.images.map((_, idx) => (
                      <button
                        key={idx}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveImage(idx);
                        }}
                        className={cn(
                          'w-2 h-2 rounded-full transition-all',
                          activeImage === idx ? 'bg-white w-8' : 'bg-white/30 hover:bg-white/50'
                        )}
                      />
                    ))}
                  </div>
                  <span className="text-white/60 text-xs font-bold tracking-widest uppercase">
                    {activeImage + 1} / {product.images.length}
                  </span>
                </div>
              )}
            </motion.div>

            <button
              className="absolute top-6 right-6 p-3 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors z-20"
              onClick={() => setIsZoomed(false)}
            >
              <X className="w-7 h-7" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="bg-white rounded-3xl w-full max-w-6xl xl:max-w-[1360px] overflow-hidden relative shadow-2xl overscroll-contain"
      >
        <div className="absolute top-4 right-4 flex items-center gap-1.5 z-10">
          {isAdmin && (
            <Link
              to={`/admin?edit=${encodeURIComponent(product.id)}`}
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                  if (onQuickEdit) {
                    e.preventDefault();
                    onQuickEdit(product);
                  } else {
                    onClose();
                  }
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-zinc-900 hover:bg-black text-white rounded-full text-xs font-bold shadow-sm transition-colors"
              title="Швидке редагування моделі (коліщатко — повна адмінка в новій вкладці)"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Редагувати</span>
            </Link>
          )}
          <button
            onClick={handleShare}
            className="p-2 bg-white/90 hover:bg-gray-100 rounded-full shadow-sm transition-colors"
            title="Скопіювати посилання"
          >
            <Share2 className="w-5 h-5 text-gray-600" />
          </button>
          <button
            onClick={onClose}
            className="p-2 bg-white/90 hover:bg-gray-100 rounded-full shadow-sm transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid md:grid-cols-[minmax(0,1.45fr)_minmax(360px,420px)] lg:grid-cols-[minmax(0,1.7fr)_440px] max-h-[92vh] md:h-[min(90vh,880px)] overflow-y-auto md:overflow-hidden overflow-x-hidden">
          {/* Gallery */}
          <div className="bg-white flex flex-col relative group/gallery border-b md:border-b-0 md:border-r border-gray-100 w-full md:h-full md:min-h-0 overflow-hidden">
            <div className="relative w-full md:flex-1 md:min-h-0 flex items-center justify-center">
              <motion.div
                className="w-full aspect-square md:aspect-auto md:h-full overflow-hidden flex items-center justify-center p-2 md:p-4 relative cursor-zoom-in touch-pan-y"
                onPanEnd={(_, info) => {
                  if (product.images.length <= 1) return;
                  if (info.offset.x < -50) nextImage();
                  else if (info.offset.x > 50) prevImage();
                }}
                onTapStart={(_, info) => {
                  tapStartPos.current = info.point;
                }}
                onTap={(_, info) => {
                  const distance = Math.hypot(
                    info.point.x - tapStartPos.current.x,
                    info.point.y - tapStartPos.current.y
                  );
                  if (distance < 10) setIsZoomed(true);
                }}
              >
                <AnimatePresence mode="wait">
                  <motion.img
                    key={activeImage}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    transition={{ duration: 0.2 }}
                    src={product.images[activeImage]}
                    alt={product.name}
                    className="w-full h-full object-contain"
                    referrerPolicy="no-referrer"
                  />
                </AnimatePresence>

                <div className="absolute top-4 left-4 flex items-center gap-2">
                  <div className="p-2 bg-white/85 rounded-full opacity-0 group-hover/gallery:opacity-100 transition-opacity shadow-sm border border-gray-100">
                    <ZoomIn className="w-5 h-5 text-gray-600" />
                  </div>
                </div>

                {product.images.length > 1 && (
                  <div className="hidden md:flex absolute bottom-3 right-4 px-2.5 py-1 rounded-full bg-black/65 text-white text-[11px] font-bold tabular-nums pointer-events-none">
                    {activeImage + 1} / {product.images.length}
                  </div>
                )}
              </motion.div>

              {product.images.length > 1 && (
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      prevImage();
                    }}
                    className="absolute left-4 top-1/2 -translate-y-1/2 p-2.5 bg-white/90 hover:bg-white rounded-full shadow-lg z-20 transition-all hover:scale-110 active:scale-95 hidden md:flex items-center justify-center border border-gray-100"
                  >
                    <ChevronLeft className="w-5 h-5 text-gray-900" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      nextImage();
                    }}
                    className="absolute right-4 top-1/2 -translate-y-1/2 p-2.5 bg-white/90 hover:bg-white rounded-full shadow-lg z-20 transition-all hover:scale-110 active:scale-95 hidden md:flex items-center justify-center border border-gray-100"
                  >
                    <ChevronRight className="w-5 h-5 text-gray-900" />
                  </button>

                  <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-1.5 md:hidden z-10">
                    {product.images.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveImage(idx);
                        }}
                        className={cn(
                          'w-1.5 h-1.5 rounded-full transition-all',
                          activeImage === idx ? 'bg-black w-4' : 'bg-black/20'
                        )}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>

            {product.images.length > 1 && (
              <div
                ref={thumbsRef}
                onWheel={(e) => {
                  const el = thumbsRef.current;
                  if (!el || el.scrollWidth <= el.clientWidth) return;
                  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                    e.preventDefault();
                    el.scrollLeft += e.deltaY;
                  }
                }}
                className="p-2.5 md:px-4 md:py-3 flex md:flex-wrap md:justify-center gap-2 overflow-x-auto md:overflow-x-hidden md:overflow-y-auto md:max-h-[156px] bg-white border-t border-gray-100 shrink-0"
              >
                {product.images.map((img, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveImage(idx)}
                    className={cn(
                      'w-12 h-12 md:w-14 md:h-14 lg:w-16 lg:h-16 rounded-xl overflow-hidden border-2 transition-all flex-shrink-0 flex items-center justify-center bg-white',
                      activeImage === idx
                        ? 'border-black ring-1 ring-black/15 opacity-100'
                        : 'border-gray-200 hover:border-gray-400 opacity-75 hover:opacity-100'
                    )}
                  >
                    <img src={img} className="w-full h-full object-contain" referrerPolicy="no-referrer" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Product Details */}
          <div className="p-5 md:p-6 flex flex-col min-w-0 md:h-full md:overflow-y-auto">
            <div className="mb-4">
              <div className="flex items-center gap-2 mb-2">
                <span className="inline-block px-2 py-1 bg-gray-100 text-gray-500 text-[10px] font-bold uppercase tracking-widest rounded-md">
                  {product.category}
                </span>
                {!product.inStock && (
                  <span className="inline-block px-2 py-1 bg-red-50 text-red-600 text-[10px] font-bold uppercase tracking-widest rounded-md">
                    Немає в наявності
                  </span>
                )}
              </div>

              <h2 className="text-xl md:text-2xl font-bold text-gray-900 break-words leading-tight pr-12">
                {product.name}
              </h2>

              {hasPrice ? (
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mt-2 tabular-nums">
                  <p className="text-black font-bold text-xl md:text-2xl">
                    ${formatUSD(unitPrice)} <span className="text-xs text-gray-400 font-normal">/ пара</span>
                  </p>
                  <p className="text-gray-400 text-xs md:text-sm font-medium">
                    ({formatUAH(unitPrice)})
                  </p>
                </div>
              ) : canViewPrices ? (
                <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                  <span>Ціна уточнюється</span>
                </div>
              ) : (
                <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Оптова ціна прихована</span>
                </div>
              )}

              {(product.season || product.material || product.sole || product.color || product.lining) && (
                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 bg-gray-50 border border-gray-100 rounded-2xl p-3 text-xs">
                  {product.season && (
                    <div>
                      <span className="text-zinc-400 font-medium">Сезон: </span>
                      <span className="font-bold text-zinc-800">{product.season}</span>
                    </div>
                  )}
                  {product.material && (
                    <div>
                      <span className="text-zinc-400 font-medium">Матеріал: </span>
                      <span className="font-bold text-zinc-800">{product.material}</span>
                    </div>
                  )}
                  {product.sole && (
                    <div>
                      <span className="text-zinc-400 font-medium">Підошва: </span>
                      <span className="font-bold text-zinc-800">{product.sole}</span>
                    </div>
                  )}
                  {product.color && (
                    <div>
                      <span className="text-zinc-400 font-medium">Колір: </span>
                      <span className="font-bold text-zinc-800">{product.color}</span>
                    </div>
                  )}
                  {product.lining && (
                    <div>
                      <span className="text-zinc-400 font-medium">Підкладка: </span>
                      <span className="font-bold text-zinc-800">{product.lining}</span>
                    </div>
                  )}
                </div>
              )}

              {product.description && (
                <p className="text-xs md:text-sm text-gray-500 mt-3 leading-relaxed break-words">
                  {product.description}
                </p>
              )}

              {sizeChartRows.length > 0 && (
                <div className="mt-3 border border-gray-200 rounded-2xl overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => setShowSizeChart((v) => !v)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-zinc-900 bg-gray-50/80 hover:bg-gray-100/80 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Ruler className="w-3.5 h-3.5 text-zinc-500" />
                      <span>Розмірна сітка (устілка / стопа)</span>
                      {product.lastName && (
                        <span className="px-2 py-0.5 rounded-md bg-zinc-200/70 text-zinc-700 text-[10px] font-bold">
                          {product.lastName}
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className={cn(
                        'w-4 h-4 text-zinc-500 transition-transform',
                        showSizeChart && 'rotate-180'
                      )}
                    />
                  </button>

                  {showSizeChart && (
                    <div className="border-t border-gray-200 overflow-x-auto">
                      <table className="w-full text-xs border-collapse tabular-nums">
                        <thead>
                          <tr className="bg-gray-50 text-[10px] uppercase tracking-wider text-zinc-500 border-b border-gray-100">
                            <th className="py-2 px-3 text-left font-bold">Розмір</th>
                            <th className="py-2 px-3 text-center font-bold">Устілка (колодка)</th>
                            <th className="py-2 px-3 text-right font-bold">Реком. стопа</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {sizeChartRows.map((row) => (
                            <tr key={row.size} className="hover:bg-gray-50/60">
                              <td className="py-1.5 px-3 font-extrabold text-zinc-900">
                                {row.size}
                              </td>
                              <td className="py-1.5 px-3 text-center font-semibold text-zinc-800">
                                {row.insole}
                              </td>
                              <td className="py-1.5 px-3 text-right text-zinc-500 font-medium">
                                {row.foot ? `${row.foot}*` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="px-3 py-1.5 bg-gray-50/70 border-t border-gray-100 text-[10px] text-zinc-400">
                        * Рекомендована довжина стопи = довжина устілки мінус 0,5 см
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {canOrder ? (
              <>
                <div className="flex-1 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold uppercase text-gray-400 tracking-wider whitespace-nowrap">
                      Оберіть розміри
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setIndividualQuantities(
                          product.sizes.reduce((acc, size) => ({ ...acc, [size]: 0 }), {})
                        )
                      }
                      disabled={!product.inStock || totalPairsSelected === 0}
                      className="text-xs font-medium text-zinc-400 hover:text-zinc-900 disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                    >
                      Очистити
                    </button>
                  </div>

                  {sortedSizes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyPreset(sizePresets.rostovka.map)}
                        disabled={!product.inStock}
                        title={sizePresets.rostovka.tooltip}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 hover:border-zinc-900 text-zinc-900 text-xs font-semibold transition-colors active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap tabular-nums"
                      >
                        + Ростовка ({sizePresets.rostovka.total})
                      </button>

                      {sizePresets.popular && (
                        <button
                          type="button"
                          onClick={() => applyPreset(sizePresets.popular!.map)}
                          disabled={!product.inStock}
                          title={sizePresets.popular.tooltip}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 hover:border-zinc-900 text-zinc-900 text-xs font-semibold transition-colors active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap tabular-nums"
                        >
                          + Ходові ({sizePresets.popular.total})
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => applyPreset(sizePresets.oneEach.map)}
                        disabled={!product.inStock}
                        title={sizePresets.oneEach.tooltip}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 hover:border-zinc-900 text-zinc-900 text-xs font-semibold transition-colors active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        + По 1 парі
                      </button>
                    </div>
                  )}

                  <div className="flex flex-col w-fit max-w-full border border-gray-200/80 rounded-2xl overflow-hidden bg-white">
                    {sortedSizes.map((size) => {
                      const inCart = getInCartCount(size);
                      const current = individualQuantities[size] || 0;
                      const cmLabel = product.sizeChart?.[size];
                      const isSelected = current > 0;
                      return (
                        <div
                          key={size}
                          className={cn(
                            'flex items-center gap-4 sm:gap-5 px-3 py-1.5 border-b border-gray-100 last:border-b-0 transition-colors',
                            !product.inStock
                              ? 'opacity-55 bg-gray-50/50'
                              : isSelected
                              ? 'bg-zinc-50 shadow-[inset_3px_0_0_0_#18181b]'
                              : 'bg-white hover:bg-gray-50/60'
                          )}
                        >
                          <button
                            type="button"
                            disabled={!product.inStock}
                            onClick={() => updateIndividualQty(size, 1)}
                            className="flex items-baseline gap-1.5 min-w-[104px] text-left disabled:cursor-not-allowed shrink-0"
                            title="Натисніть, щоб додати +1 пару"
                          >
                            <span className="text-sm font-extrabold text-gray-900 tabular-nums w-6">
                              {size}
                            </span>
                            {cmLabel && (
                              <span className="text-xs font-medium text-zinc-400 tabular-nums whitespace-nowrap">
                                {cmLabel}
                              </span>
                            )}
                          </button>

                          <div className="flex items-center border border-gray-200 rounded-lg bg-white overflow-hidden h-8 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateIndividualQty(size, -1)}
                              className="w-8 h-full flex items-center justify-center hover:bg-gray-50 active:bg-gray-100 transition-colors border-r border-gray-100 disabled:cursor-not-allowed shrink-0"
                              disabled={!product.inStock || current === 0}
                            >
                              <Minus
                                className={cn(
                                  'w-3.5 h-3.5',
                                  !product.inStock || current === 0 ? 'text-gray-200' : 'text-gray-700'
                                )}
                              />
                            </button>
                            <input
                              type="number"
                              min={0}
                              max={999}
                              inputMode="numeric"
                              disabled={!product.inStock}
                              value={current || ''}
                              onChange={(e) => updateIndividualQty(size, e.target.value)}
                              placeholder="0"
                              className={cn(
                                'w-11 h-full text-center font-bold text-sm outline-none bg-transparent tabular-nums disabled:cursor-not-allowed [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none',
                                current > 0 ? 'text-black' : 'text-gray-400'
                              )}
                            />
                            <button
                              type="button"
                              onClick={() => updateIndividualQty(size, 1)}
                              disabled={!product.inStock}
                              className="w-8 h-full flex items-center justify-center hover:bg-gray-50 active:bg-gray-100 transition-colors border-l border-gray-100 disabled:cursor-not-allowed shrink-0"
                            >
                              <Plus className={cn('w-3.5 h-3.5', !product.inStock ? 'text-gray-200' : 'text-gray-700')} />
                            </button>
                          </div>

                          {inCart > 0 && (
                            <span
                              className="text-[10px] bg-zinc-900 text-white px-1.5 py-0.5 rounded-md font-bold tabular-nums shrink-0 leading-none"
                              title={`У кошику вже ${inCart}`}
                            >
                              +{inCart}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="sticky bottom-0 bg-white pt-3 pb-1 mt-4 border-t border-gray-100 space-y-2">
                  <button
                    onClick={handleAdd}
                    disabled={totalPairsSelected === 0 || !product.inStock}
                    className="w-full bg-black hover:bg-gray-800 text-white py-3.5 rounded-2xl font-bold transition-all shadow-lg shadow-gray-200 disabled:opacity-50 disabled:shadow-none text-sm md:text-base tabular-nums"
                  >
                    {!product.inStock
                      ? 'Немає в наявності'
                      : totalPairsSelected > 0
                      ? hasPrice
                        ? `Додати до кошика (${totalPairsSelected} ${pluralUk(totalPairsSelected, ['пара', 'пари', 'пар'])}) — $${formatUSD(totalIndividualPrice)}`
                        : `Додати до кошика (${totalPairsSelected} ${pluralUk(totalPairsSelected, ['пара', 'пари', 'пар'])}) — ціна уточн.`
                      : 'Оберіть розміри'}
                  </button>
                  <button
                    onClick={onClose}
                    className="w-full py-1.5 text-gray-400 hover:text-gray-600 text-xs font-medium transition-all md:hidden"
                  >
                    Закрити
                  </button>
                </div>
              </>
            ) : (
              /* Locked state for guests / pending users */
              <div className="flex-1 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest block">
                    Доступні розміри
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {product.sizes.map((size) => {
                      const cmLabel = product.sizeChart?.[size];
                      return (
                        <span
                          key={size}
                          className="px-3.5 py-2 rounded-xl bg-gray-100 text-gray-900 font-bold text-sm tabular-nums"
                        >
                          {size}
                          {cmLabel && (
                            <span className="text-xs font-medium text-zinc-500 ml-1">
                              ({cmLabel})
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-gray-50 border border-gray-100 rounded-2xl p-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 bg-white rounded-xl border border-gray-100 shrink-0">
                      {user ? (
                        <Clock className="w-5 h-5 text-amber-600" />
                      ) : (
                        <Lock className="w-5 h-5 text-black" />
                      )}
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-gray-900">
                        {user ? 'Заявка на розгляді' : 'Оптові ціни закриті для роздрібу'}
                      </h3>
                      <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                        {user
                          ? 'Наш менеджер зателефонує вам для підтвердження, і оптові ціни відкриються автоматично.'
                          : 'Залиште заявку на доступ — наш менеджер зателефонує вам, підтвердить акаунт та відкриє оптові ціни.'}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => openAccessModal('register')}
                    className="w-full bg-black hover:bg-gray-800 text-white py-3.5 rounded-xl font-bold text-sm transition-all"
                  >
                    {user ? 'Статус заявки' : 'Відкрити оптові ціни'}
                  </button>

                  {(tgUrl || viberUrl) && (
                    <div className="grid grid-cols-2 gap-2">
                      {tgUrl && (
                        <a
                          href={tgUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#229ED9]/10 hover:bg-[#229ED9]/20 text-[#229ED9] font-bold text-xs transition-colors"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Telegram
                        </a>
                      )}
                      {viberUrl && (
                        <a
                          href={viberUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#7360F2]/10 hover:bg-[#7360F2]/20 text-[#7360F2] font-bold text-xs transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          Viber
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
};
