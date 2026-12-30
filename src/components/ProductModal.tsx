import React, { useState, useEffect, useRef } from 'react';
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
  Clock,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import type { Product, CartItem } from '../types';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';

export const ProductModal = ({
  product,
  onClose,
  onAddToCart,
  cartItems,
}: {
  product: Product;
  onClose: () => void;
  onAddToCart: (item: CartItem) => void;
  cartItems: CartItem[];
}) => {
  const { formatUAH, getTelegramUrl, getViberUrl } = useSettings();
  const { user, canViewPrices, openAccessModal } = useAuth();

  const [individualQuantities, setIndividualQuantities] = useState<Record<string, number>>(
    product.sizes.reduce((acc, size) => ({ ...acc, [size]: 0 }), {})
  );
  const [activeImage, setActiveImage] = useState(0);
  const [isZoomed, setIsZoomed] = useState(false);
  const tapStartPos = useRef({ x: 0, y: 0 });

  const hasPrice = canViewPrices && typeof product.price === 'number';
  const unitPrice = product.price ?? 0;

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
    setIndividualQuantities(product.sizes.reduce((acc, size) => ({ ...acc, [size]: 0 }), {}));
  }, [product.id]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') nextImage();
      if (e.key === 'ArrowLeft') prevImage();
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

  const handleAddAllSizes = () => {
    setIndividualQuantities((prev) => {
      const next = { ...prev };
      product.sizes.forEach((size) => {
        next[size] = (next[size] || 0) + 1;
      });
      return next;
    });
  };

  const handleAdd = () => {
    if (!hasPrice) return;
    const sizesToAdd = Object.entries(individualQuantities).filter(([_, qty]) => (qty as number) > 0);
    if (sizesToAdd.length === 0) {
      toast.error('Виберіть хоча б одну пару');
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
    toast.success('Додано в заявку');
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
  const totalIndividualPrice = totalPairsSelected * unitPrice;

  const tgUrl = getTelegramUrl(`Добрий день! Цікавить оптова ціна на модель "${product.name}".`);
  const viberUrl = getViberUrl();

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4">
      <AnimatePresence>
        {isZoomed && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] bg-[#111111]/95 flex items-center justify-center p-4 touch-none"
          >
            <div className="absolute inset-0 cursor-zoom-out" onClick={() => setIsZoomed(false)} />

            {product.images.length > 1 && (
              <>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    prevImage();
                  }}
                  className="hidden md:flex fixed left-6 top-1/2 -translate-y-1/2 p-4 border border-white/20 hover:border-white text-white transition-colors z-[210]"
                >
                  <ChevronLeft className="w-6 h-6" strokeWidth={1.5} />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    nextImage();
                  }}
                  className="hidden md:flex fixed right-6 top-1/2 -translate-y-1/2 p-4 border border-white/20 hover:border-white text-white transition-colors z-[210]"
                >
                  <ChevronRight className="w-6 h-6" strokeWidth={1.5} />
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
              className="relative z-10 w-full h-full flex items-center justify-center cursor-grab active:cursor-grabbing px-6 md:px-24"
            >
              <motion.img
                key={activeImage}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                src={product.images[activeImage]}
                alt={product.name}
                className="max-w-full max-h-[85vh] w-auto h-auto object-contain"
                referrerPolicy="no-referrer"
              />

              {product.images.length > 1 && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 text-white/70 text-xs tabular-nums tracking-[0.12em]">
                  {activeImage + 1} / {product.images.length}
                </div>
              )}
            </motion.div>

            <button
              className="absolute top-6 right-6 p-3 border border-white/20 hover:border-white text-white transition-colors z-20"
              onClick={() => setIsZoomed(false)}
            >
              <X className="w-5 h-5" strokeWidth={1.5} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/50"
      />

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 12 }}
        className="bg-white border border-[#E5E5E2] w-full max-w-4xl overflow-hidden relative overscroll-contain"
      >
        <div className="absolute top-3 right-3 flex items-center gap-1 z-10">
          <button
            onClick={handleShare}
            className="p-2 bg-white border border-[#E5E5E2] hover:border-[#111111] text-[#111111] transition-colors"
            title="Скопіювати посилання"
          >
            <Share2 className="w-4 h-4" strokeWidth={1.5} />
          </button>
          <button
            onClick={onClose}
            className="p-2 bg-white border border-[#E5E5E2] hover:border-[#111111] text-[#111111] transition-colors"
            aria-label="Закрити"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="grid md:grid-cols-2 max-h-[90vh] overflow-y-auto overflow-x-hidden">
          {/* Gallery */}
          <div className="bg-[#F3F3F1] flex flex-col relative group/gallery border-b md:border-b-0 md:border-r border-[#E5E5E2] w-full overflow-hidden">
            <div className="relative w-full">
              <motion.div
                className="w-full aspect-square md:aspect-[4/5] overflow-hidden flex items-center justify-center p-6 relative cursor-zoom-in touch-pan-y"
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
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    src={product.images[activeImage]}
                    alt={product.name}
                    className="max-w-full max-h-full object-contain"
                    referrerPolicy="no-referrer"
                  />
                </AnimatePresence>

                <div className="absolute top-3 left-3 p-2 bg-white/90 border border-[#E5E5E2] opacity-0 group-hover/gallery:opacity-100 transition-opacity">
                  <ZoomIn className="w-4 h-4 text-[#111111]" strokeWidth={1.5} />
                </div>
              </motion.div>

              {product.images.length > 1 && (
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      prevImage();
                    }}
                    className="absolute left-3 top-1/2 -translate-y-1/2 p-2 bg-white/90 border border-[#E5E5E2] hover:border-[#111111] z-20 hidden md:flex items-center justify-center transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4 text-[#111111]" strokeWidth={1.5} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      nextImage();
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-2 bg-white/90 border border-[#E5E5E2] hover:border-[#111111] z-20 hidden md:flex items-center justify-center transition-colors"
                  >
                    <ChevronRight className="w-4 h-4 text-[#111111]" strokeWidth={1.5} />
                  </button>
                </>
              )}
            </div>

            {product.images.length > 1 && (
              <div className="p-3 flex gap-2 overflow-x-auto no-scrollbar bg-white border-t border-[#E5E5E2]">
                {product.images.map((img, idx) => (
                  <button
                    key={idx}
                    onClick={() => setActiveImage(idx)}
                    className={cn(
                      'w-12 h-14 overflow-hidden border transition-colors flex-shrink-0 flex items-center justify-center bg-[#F3F3F1]',
                      activeImage === idx ? 'border-[#111111]' : 'border-[#E5E5E2] opacity-70 hover:opacity-100'
                    )}
                  >
                    <img
                      src={img}
                      alt=""
                      className="max-w-full max-h-full object-contain p-0.5"
                      referrerPolicy="no-referrer"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Product Details */}
          <div className="p-6 md:p-8 flex flex-col min-w-0">
            <div className="pb-5 border-b border-[#E5E5E2]">
              <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B] mb-2">
                <span>{product.category}</span>
                {!product.inStock && (
                  <>
                    <span>•</span>
                    <span className="text-[#111111] font-medium">Немає в наявності</span>
                  </>
                )}
              </div>

              <h2 className="font-display text-2xl font-medium text-[#111111] tracking-[-0.03em] leading-tight pr-16">
                {product.name}
              </h2>

              {hasPrice ? (
                <div className="flex items-baseline gap-3 mt-3 tabular-nums">
                  <span className="text-xl font-medium text-[#111111]">
                    ${unitPrice} <span className="text-xs text-[#6E6E6B] font-normal">/ пара</span>
                  </span>
                  <span className="text-xs text-[#6E6E6B]">({formatUAH(unitPrice)})</span>
                </div>
              ) : (
                <div className="mt-3 inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.06em] text-[#6E6E6B]">
                  <Lock className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Оптова ціна прихована</span>
                </div>
              )}

              {product.description && (
                <p className="text-xs text-[#6E6E6B] mt-3 leading-relaxed">
                  {product.description}
                </p>
              )}
            </div>

            {hasPrice ? (
              <>
                <div className="flex-1 pt-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                      Розміри
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleAddAllSizes}
                        className="px-3 py-1 bg-[#111111] hover:bg-[#2A2A28] text-white text-[11px] uppercase tracking-[0.06em] font-medium transition-colors"
                      >
                        + Ростовка
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setIndividualQuantities(
                            product.sizes.reduce((acc, size) => ({ ...acc, [size]: 0 }), {})
                          )
                        }
                        className="px-2.5 py-1 border border-[#E5E5E2] hover:border-[#111111] text-[#6E6E6B] hover:text-[#111111] text-[11px] uppercase tracking-[0.06em] font-medium transition-colors"
                      >
                        Очистити
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-[#E5E5E2] border-y border-[#E5E5E2]">
                    {product.sizes.map((size) => {
                      const inCart = getInCartCount(size);
                      const current = individualQuantities[size] || 0;
                      return (
                        <div
                          key={size}
                          className="flex items-center justify-between py-2.5 gap-3"
                        >
                          <div className="flex items-center gap-2.5 tabular-nums">
                            <span className="text-sm font-medium text-[#111111] w-8">{size}</span>
                            {inCart > 0 && (
                              <span className="text-[10px] uppercase tracking-[0.06em] px-1.5 py-0.5 bg-[#F3F3F1] border border-[#E5E5E2] text-[#111111]">
                                у заявці: {inCart}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center border border-[#E5E5E2]">
                            <button
                              type="button"
                              onClick={() => updateIndividualQty(size, -1)}
                              disabled={current === 0}
                              className="w-9 h-8 flex items-center justify-center hover:bg-[#F3F3F1] disabled:opacity-30 transition-colors"
                            >
                              <Minus className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </button>
                            <input
                              type="number"
                              inputMode="numeric"
                              value={current || ''}
                              onChange={(e) => updateIndividualQty(size, e.target.value)}
                              placeholder="0"
                              className="w-10 h-8 text-center text-xs font-medium tabular-nums outline-none border-x border-[#E5E5E2] text-[#111111]"
                            />
                            <button
                              type="button"
                              onClick={() => updateIndividualQty(size, 1)}
                              className="w-9 h-8 flex items-center justify-center hover:bg-[#F3F3F1] transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-6 space-y-2">
                  <button
                    type="button"
                    onClick={handleAdd}
                    disabled={totalPairsSelected === 0 || !product.inStock}
                    className="w-full py-3.5 bg-[#111111] hover:bg-[#2A2A28] text-white text-xs uppercase tracking-[0.08em] font-medium transition-colors disabled:opacity-35 tabular-nums"
                  >
                    {totalPairsSelected > 0
                      ? `Додати в заявку (${totalPairsSelected} пар) — $${totalIndividualPrice}`
                      : 'Виберіть розміри'}
                  </button>
                </div>
              </>
            ) : (
              <div className="flex-1 pt-5 flex flex-col justify-between gap-6">
                <div className="space-y-2.5">
                  <span className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B] block">
                    Доступні розміри
                  </span>
                  <div className="flex flex-wrap gap-1.5 tabular-nums">
                    {product.sizes.map((size) => (
                      <span
                        key={size}
                        className="px-3 py-1.5 border border-[#E5E5E2] bg-[#F3F3F1] text-[#111111] text-xs font-medium"
                      >
                        {size}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="bg-[#F3F3F1] border border-[#E5E5E2] p-5 space-y-4">
                  <div className="flex items-start gap-3">
                    {user ? (
                      <Clock className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" strokeWidth={1.5} />
                    ) : (
                      <Lock className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" strokeWidth={1.5} />
                    )}
                    <div>
                      <h3 className="text-xs uppercase tracking-[0.06em] font-medium text-[#111111]">
                        {user ? 'Заявка на розгляді' : 'Оптові ціни закриті для роздрібу'}
                      </h3>
                      <p className="text-xs text-[#6E6E6B] mt-1 leading-relaxed">
                        {user
                          ? 'Наш менеджер зателефонує вам для підтвердження, і ціни відкриються автоматично.'
                          : 'Залиште заявку — наш менеджер зателефонує вам та відкриє доступ до оптового прайсу.'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openAccessModal('register')}
                    className="w-full py-3 bg-[#111111] hover:bg-[#2A2A28] text-white text-xs uppercase tracking-[0.08em] font-medium transition-colors"
                  >
                    {user ? 'Статус заявки' : 'Відкрити оптові ціни'}
                  </button>

                  {(tgUrl || viberUrl) && (
                    <div className="flex gap-4 text-xs">
                      {tgUrl && (
                        <a
                          href={tgUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#111111] underline underline-offset-4 hover:text-[#6E6E6B]"
                        >
                          Написати в Telegram
                        </a>
                      )}
                      {viberUrl && (
                        <a
                          href={viberUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#111111] underline underline-offset-4 hover:text-[#6E6E6B]"
                        >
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
