import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ShoppingCart,
  ChevronRight,
  CheckCircle2,
  Check,
  Trash2,
  Plus,
  Minus,
  Lock,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn, pluralUk } from '@/src/lib/utils';
import type { CartItem } from '../types';
import {
  db,
  collection,
  doc,
  getDoc,
  addDoc,
  updateDoc,
  Timestamp,
  handleFirestoreError,
  OperationType,
  isValidPhone,
  formatUaPhoneInput,
} from '../firebase';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { notifyNewOrder } from '../services/telegram';
import { calculateVolumeDiscount, formatUSD } from '../lib/pricing';
import { trackMetaEvent } from '../lib/tracking';

function generateOrderNumber(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `OPT-${dd}${mm}-${rand}`;
}

export const Cart = ({
  items,
  onRemove,
  onClear,
  onUpdateQuantity,
  onSetQuantity,
  onSyncItems,
}: {
  items: CartItem[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onUpdateQuantity: (id: string, delta: number) => void;
  onSetQuantity: (id: string, nextQty: number) => void;
  onSyncItems: (updater: (prev: CartItem[]) => CartItem[]) => void;
}) => {
  const { user, profile, canViewPrices, openAccessModal } = useAuth();
  const { settings, rate, formatUAH } = useSettings();

  const [step, setStep] = useState<'cart' | 'checkout' | 'success'>('cart');
  const [lastOrderNumber, setLastOrderNumber] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    city: '',
    delivery: '',
    comment: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null);
  const [unavailableProductIds, setUnavailableProductIds] = useState<Record<string, string>>({});
  const [productSizesMap, setProductSizesMap] = useState<Record<string, string[]>>({});

  const productIdsKey = Array.from(new Set(items.map((i) => i.productId))).sort().join(',');

  // Keep cart prices & stock fresh against live Firestore data (also protects Repeat Order)
  useEffect(() => {
    if (!canViewPrices || !productIdsKey) {
      setUnavailableProductIds({});
      return;
    }
    let cancelled = false;
    const ids = productIdsKey.split(',').filter(Boolean);

    (async () => {
      try {
        const priceUpdates: Record<string, number> = {};
        const nameUpdates: Record<string, string> = {};
        const sizesUpdates: Record<string, string[]> = {};
        const unavailable: Record<string, string> = {};

        await Promise.all(
          ids.map(async (pid) => {
            const [prodSnap, priceSnap] = await Promise.all([
              getDoc(doc(db, 'products', pid)),
              getDoc(doc(db, 'product_prices', pid)),
            ]);
            if (!prodSnap.exists()) {
              unavailable[pid] = 'Модель видалено з каталогу';
              return;
            }
            const prodData = prodSnap.data() as {
              name?: string;
              inStock?: boolean;
              sizes?: string[];
            };
            if (prodData.name) nameUpdates[pid] = prodData.name;
            if (Array.isArray(prodData.sizes) && prodData.sizes.length > 0) {
              sizesUpdates[pid] = prodData.sizes;
            }
            if (prodData.inStock === false) {
              unavailable[pid] = 'Немає в наявності';
            }
            const livePrice = priceSnap.exists()
              ? (priceSnap.data() as { price?: number }).price
              : undefined;
            if (typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice >= 0) {
              priceUpdates[pid] = livePrice;
            }
          })
        );

        if (cancelled) return;
        setUnavailableProductIds(unavailable);
        setProductSizesMap(sizesUpdates);

        let priceChanged = false;
        onSyncItems((prev) =>
          prev.map((item) => {
            const nextPrice = priceUpdates[item.productId];
            const nextName = nameUpdates[item.productId];
            if (
              (typeof nextPrice === 'number' && nextPrice !== item.price) ||
              (nextName && nextName !== item.name)
            ) {
              if (typeof nextPrice === 'number' && nextPrice !== item.price) {
                priceChanged = true;
              }
              return {
                ...item,
                ...(typeof nextPrice === 'number' ? { price: nextPrice } : {}),
                ...(nextName ? { name: nextName } : {}),
              };
            }
            return item;
          })
        );
        if (priceChanged) {
          toast.info('Ціни в кошику оновлено до актуальних');
        }
      } catch (err) {
        console.error('Failed to sync cart prices:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [canViewPrices, productIdsKey, onSyncItems]);

  // Auto-fill checkout fields from saved user profile
  useEffect(() => {
    if (!profile) return;
    setFormData((prev) => ({
      name: prev.name || profile.displayName || '',
      phone: prev.phone || (profile.phone ? formatUaPhoneInput(profile.phone) : ''),
      city: prev.city || profile.city || '',
      delivery: prev.delivery || profile.delivery || '',
      comment: prev.comment,
    }));
  }, [profile]);

  if (!canViewPrices) {
    return (
      <div className="max-w-xl mx-auto px-4 py-24 text-center">
        <div className="bg-gray-100 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6">
          <Lock className="w-8 h-8 text-gray-500" />
        </div>
        <h2 className="text-2xl font-bold text-gray-900">Доступ до кошика обмежено</h2>
        <p className="text-gray-500 mt-2 mb-8">
          Оформлення оптових замовлень доступне тільки для схвалених партнерів.
        </p>
        <button
          onClick={() => openAccessModal('register')}
          className="inline-flex items-center gap-2 bg-black text-white px-8 py-4 rounded-2xl font-bold hover:bg-gray-800 transition-all"
        >
          Отримати доступ <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    );
  }

  const subtotal = Math.round(items.reduce((acc, item) => acc + item.price * item.quantity, 0) * 100) / 100;
  const totalQuantity = items.reduce((acc, item) => acc + item.quantity, 0);
  const volumeInfo = calculateVolumeDiscount(totalQuantity, settings.volumeDiscounts);
  const total = Math.max(0, Number((subtotal - volumeInfo.totalSavings).toFixed(2)));
  const minPairs = settings.minOrderPairs || 0;
  const belowMinPairs = minPairs > 0 && totalQuantity < minPairs;
  const hasUnavailableItems = items.some((item) => Boolean(unavailableProductIds[item.productId]));
  const hasUnpricedItems = items.some((item) => !(item.price > 0));

  const groupedItems = items.reduce((acc, item) => {
    if (!acc[item.productId]) {
      acc[item.productId] = {
        name: item.name,
        image: item.image,
        price: item.price,
        items: [],
      };
    }
    acc[item.productId].items.push(item);
    return acc;
  }, {} as Record<string, { name: string; image: string; price: number; items: CartItem[] }>);

  const tableSizes = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      if (item.size) set.add(item.size);
    });
    (Object.values(productSizesMap) as string[][]).forEach((sizes) => {
      sizes.forEach((sz) => set.add(sz));
    });
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [items, productSizesMap]);

  const sizeTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    items.forEach((item) => {
      if (!item.size) return;
      totals[item.size] = (totals[item.size] || 0) + item.quantity;
    });
    return totals;
  }, [items]);

  const handleMatrixQtyChange = (
    productId: string,
    group: { name: string; image: string; price: number; items: CartItem[] },
    size: string,
    rawVal: string
  ) => {
    const parsed = rawVal === '' ? 0 : Math.max(0, Math.min(999, parseInt(rawVal, 10) || 0));
    const existing = group.items.find((i) => i.size === size);
    if (existing) {
      if (parsed <= 0) {
        onRemove(existing.id);
      } else {
        onSetQuantity(existing.id, parsed);
      }
    } else if (parsed > 0) {
      onSyncItems((prev) => [
        ...prev,
        {
          id: `${productId}-individual-${size}-${Date.now()}`,
          productId,
          name: group.name,
          image: group.image,
          type: 'individual',
          size,
          quantity: parsed,
          price: group.price,
        },
      ]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      toast.error('Увійдіть в акаунт для оформлення замовлення');
      return;
    }
    if (belowMinPairs) {
      toast.error(`Мінімальне замовлення — ${minPairs} пар`);
      return;
    }
    if (hasUnavailableItems) {
      toast.error('Видаліть з кошика недоступні моделі');
      return;
    }
    if (!isValidPhone(formData.phone)) {
      toast.error('Введіть коректний український номер телефону, напр. +380 (67) 123-45-67');
      return;
    }

    setIsSubmitting(true);
    try {
      const orderNumber = generateOrderNumber();
      const customerPayload = {
        uid: user.uid,
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        city: formData.city.trim(),
        delivery: formData.delivery.trim(),
        ...(formData.comment.trim() ? { comment: formData.comment.trim() } : {}),
      };

      const orderData = {
        orderNumber,
        customer: customerPayload,
        items,
        subtotal,
        volumeDiscountTotal: volumeInfo.totalSavings,
        total,
        totalPairs: totalQuantity,
        rateUsed: rate,
        createdAt: Timestamp.now(),
        status: 'pending' as const,
      };

      await addDoc(collection(db, 'orders'), orderData);

      trackMetaEvent('Purchase', {
        value: total,
        currency: 'USD',
        num_items: totalQuantity,
      });

      // Save delivery info to user profile for faster future orders
      updateDoc(doc(db, 'users', user.uid), {
        displayName: customerPayload.name,
        city: customerPayload.city,
        delivery: customerPayload.delivery,
      }).catch(() => {});

      // Send Telegram notification via secure webhook (if configured)
      notifyNewOrder({
        webhookUrl: settings.telegramWebhookUrl,
        orderNumber,
        customer: customerPayload,
        items,
        total,
        totalPairs: totalQuantity,
        totalUAH: formatUAH(total),
      }).catch(() => {});

      setLastOrderNumber(orderNumber);
      setStep('success');
      onClear();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, 'orders');
      } catch {}
      toast.error('Помилка при оформленні замовлення');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (items.length === 0 && step !== 'success') {
    return (
      <div className="max-w-xl mx-auto px-4 py-24 text-center">
        <div className="bg-gray-50 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6">
          <ShoppingCart className="w-8 h-8 text-gray-300" />
        </div>
        <h2 className="text-2xl font-bold text-gray-900">Кошик порожній</h2>
        <p className="text-gray-500 mt-2 mb-8">Додайте товари з каталогу, щоб зробити замовлення</p>
        <Link
          to="/"
          className="inline-flex items-center gap-2 bg-black text-white px-8 py-4 rounded-2xl font-bold hover:bg-gray-800 transition-all"
        >
          До каталогу <ChevronRight className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  if (step === 'success') {
    return (
      <div className="max-w-xl mx-auto px-4 py-24 text-center">
        <motion.div
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="bg-green-50 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6"
        >
          <CheckCircle2 className="w-10 h-10 text-green-600" />
        </motion.div>
        <h2 className="text-3xl font-bold text-gray-900">Дякуємо за замовлення!</h2>
        {lastOrderNumber && (
          <p className="mt-2 text-sm font-bold text-gray-700">Номер замовлення: #{lastOrderNumber}</p>
        )}
        <p className="text-gray-500 mt-3 mb-8 text-base">
          Ми отримали вашу заявку і скоро зв'яжемося з вами для підтвердження. Ви можете відстежувати статус у розділі «Замовлення».
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link
            to="/orders"
            className="inline-flex items-center gap-2 bg-gray-100 text-gray-900 px-6 py-4 rounded-2xl font-bold hover:bg-gray-200 transition-all"
          >
            Мої замовлення
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-2 bg-black text-white px-8 py-4 rounded-2xl font-bold hover:bg-gray-800 transition-all"
          >
            До каталогу
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-2 sm:px-4 py-6 md:py-10">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_350px] gap-6 lg:gap-8">
        <div className="min-w-0 space-y-5">
          <header className="flex items-center justify-between gap-3">
            <h1 className="text-2xl md:text-3xl font-bold text-gray-900">
              {step === 'cart' ? 'Ваш кошик' : 'Оформлення замовлення'}
            </h1>
            {step === 'cart' && (
              <span className="text-xs font-bold text-zinc-500 tabular-nums">
                {Object.keys(groupedItems).length} мод. • {totalQuantity}{' '}
                {pluralUk(totalQuantity, ['пара', 'пари', 'пар'])}
              </span>
            )}
          </header>

          {step === 'cart' ? (
            <div className="space-y-4">
              {/* MOBILE / TABLET: Compact cards with thumb-friendly size tiles */}
              <div className="lg:hidden space-y-3">
                {Object.entries(groupedItems).map(([productId, group]) => {
                  const groupTotal =
                    Math.round(group.items.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) /
                    100;
                  const totalPairs = group.items.reduce((sum, i) => sum + i.quantity, 0);
                  const unavailableReason = unavailableProductIds[productId] || '';
                  const isUnpricedGroup = group.items.every((i) => !(i.price > 0));
                  const sortedGroupItems = [...group.items].sort(
                    (a, b) => Number(a.size || 0) - Number(b.size || 0)
                  );

                  return (
                    <div
                      key={productId}
                      className={cn(
                        'bg-white border rounded-2xl overflow-hidden shadow-sm',
                        unavailableReason ? 'border-red-300' : 'border-gray-200'
                      )}
                    >
                      {unavailableReason && (
                        <div className="px-3 py-1.5 bg-red-50 border-b border-red-200 text-red-700 text-[11px] font-bold flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{unavailableReason}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 p-3 border-b border-gray-100">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-11 h-11 bg-white rounded-xl overflow-hidden shrink-0 border border-gray-200 p-0.5 flex items-center justify-center">
                            <img
                              src={group.image}
                              alt={group.name}
                              className="block w-full h-full object-contain"
                              referrerPolicy="no-referrer"
                            />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm font-bold text-gray-900 truncate leading-tight">
                              {group.name}
                            </h3>
                            <div className="text-[11px] text-zinc-500 font-medium tabular-nums mt-0.5">
                              {isUnpricedGroup ? 'Ціна уточн.' : `$${formatUSD(group.price)} / пара`} •{' '}
                              <span className="font-bold text-zinc-900">
                                {totalPairs} {pluralUk(totalPairs, ['пара', 'пари', 'пар'])}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right tabular-nums">
                            {isUnpricedGroup ? (
                              <span className="text-[10px] font-bold text-amber-700">Ціна уточн.</span>
                            ) : (
                              <>
                                <div className="text-sm font-black text-gray-900">
                                  ${formatUSD(groupTotal)}
                                </div>
                                <div className="text-[10px] text-zinc-500">{formatUAH(groupTotal)}</div>
                              </>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirmDeleteGroupId === productId) {
                                group.items.forEach((item) => onRemove(item.id));
                                setConfirmDeleteGroupId(null);
                              } else {
                                setConfirmDeleteGroupId(productId);
                                setTimeout(() => setConfirmDeleteGroupId(null), 3000);
                              }
                            }}
                            className={cn(
                              'p-1.5 rounded-lg transition-all flex items-center justify-center',
                              confirmDeleteGroupId === productId
                                ? 'bg-red-500 text-white'
                                : 'text-gray-400 hover:text-red-500 hover:bg-red-50'
                            )}
                            title="Видалити модель"
                          >
                            {confirmDeleteGroupId === productId ? (
                              <Check className="w-4 h-4" />
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="p-2.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                        {sortedGroupItems.map((item) => (
                          <div
                            key={item.id}
                            className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-2 flex flex-col gap-1.5"
                          >
                            <div className="flex items-center justify-between px-0.5">
                              <span className="text-xs font-bold uppercase text-zinc-400">Розмір</span>
                              <span className="text-sm font-black text-zinc-900 tabular-nums">
                                {item.size}
                              </span>
                            </div>
                            <div className="flex items-center border border-zinc-300 rounded-xl bg-white h-10 w-full overflow-hidden shadow-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  if (item.quantity <= 1) onRemove(item.id);
                                  else onUpdateQuantity(item.id, -1);
                                }}
                                className="w-10 h-full flex items-center justify-center bg-zinc-100 active:bg-zinc-200 text-zinc-900 border-r border-zinc-300 shrink-0"
                                aria-label="Зменшити кількість"
                              >
                                <Minus className="w-4 h-4 stroke-[2.5]" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                max={999}
                                inputMode="numeric"
                                value={item.quantity}
                                onChange={(e) => {
                                  const parsed = parseInt(e.target.value, 10);
                                  if (!isNaN(parsed)) {
                                    if (parsed <= 0) onRemove(item.id);
                                    else onSetQuantity(item.id, parsed);
                                  }
                                }}
                                className="w-full min-w-0 h-full text-center font-extrabold text-sm text-zinc-950 outline-none bg-white tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                              <button
                                type="button"
                                onClick={() => onUpdateQuantity(item.id, 1)}
                                className="w-10 h-full flex items-center justify-center bg-zinc-100 active:bg-zinc-200 text-zinc-900 border-l border-zinc-300 shrink-0"
                                aria-label="Збільшити кількість"
                              >
                                <Plus className="w-4 h-4 stroke-[2.5]" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* DESKTOP: Compact matrix table (models × sizes) */}
              <div className="hidden lg:block bg-white border border-gray-200 rounded-3xl shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="bg-zinc-950 text-white text-[11px] uppercase tracking-wider">
                        <th className="py-3 px-4 text-left font-bold min-w-[200px]">Модель</th>
                        <th className="py-3 px-2.5 text-right font-bold whitespace-nowrap">Ціна</th>
                        {tableSizes.map((sz) => (
                          <th key={sz} className="py-3 px-1 text-center font-bold w-12 tabular-nums">
                            {sz}
                          </th>
                        ))}
                        <th className="py-3 px-2.5 text-center font-bold whitespace-nowrap">Пар</th>
                        <th className="py-3 px-3 text-right font-bold whitespace-nowrap">Сума</th>
                        <th className="py-3 px-2.5 w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {Object.entries(groupedItems).map(([productId, group]) => {
                        const groupTotal =
                          Math.round(
                            group.items.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100
                          ) / 100;
                        const totalPairs = group.items.reduce((sum, i) => sum + i.quantity, 0);
                        const unavailableReason = unavailableProductIds[productId] || '';
                        const isUnpricedGroup = group.items.every((i) => !(i.price > 0));
                        const availableSizes = productSizesMap[productId];
                        const itemBySize = new Map<string, CartItem>();
                        group.items.forEach((it) => {
                          if (it.size) itemBySize.set(it.size, it);
                        });

                        return (
                          <tr
                            key={productId}
                            className={cn(
                              'transition-colors hover:bg-gray-50/70',
                              unavailableReason && 'bg-red-50/40'
                            )}
                          >
                            <td className="py-2.5 px-4">
                              <div className="flex items-center gap-3 min-w-0">
                                <Link
                                  to={`/?product=${encodeURIComponent(productId)}`}
                                  className="w-10 h-10 bg-white rounded-xl overflow-hidden shrink-0 border border-gray-200 p-0.5 flex items-center justify-center hover:border-zinc-400 transition-colors"
                                >
                                  <img
                                    src={group.image}
                                    alt={group.name}
                                    className="block w-full h-full object-contain"
                                    referrerPolicy="no-referrer"
                                  />
                                </Link>
                                <div className="min-w-0">
                                  <Link
                                    to={`/?product=${encodeURIComponent(productId)}`}
                                    className="font-bold text-gray-900 hover:underline block truncate"
                                  >
                                    {group.name}
                                  </Link>
                                  {unavailableReason && (
                                    <div className="text-[11px] font-bold text-red-600 flex items-center gap-1 mt-0.5">
                                      <AlertCircle className="w-3 h-3 shrink-0" />
                                      <span>{unavailableReason}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td className="py-2.5 px-2.5 text-right whitespace-nowrap tabular-nums">
                              {isUnpricedGroup ? (
                                <span className="text-[11px] font-bold text-amber-700">Уточн.</span>
                              ) : (
                                <span className="font-semibold text-zinc-700">
                                  ${formatUSD(group.price)}
                                </span>
                              )}
                            </td>

                            {tableSizes.map((sz) => {
                              const item = itemBySize.get(sz);
                              const canEditSize =
                                Boolean(item) ||
                                (!unavailableReason &&
                                  (!availableSizes || availableSizes.includes(sz)));
                              const qty = item?.quantity || 0;

                              return (
                                <td key={sz} className="py-2 px-1 text-center">
                                  {canEditSize ? (
                                    <input
                                      type="number"
                                      min={0}
                                      max={999}
                                      inputMode="numeric"
                                      value={qty === 0 ? '' : qty}
                                      placeholder="·"
                                      onChange={(e) =>
                                        handleMatrixQtyChange(productId, group, sz, e.target.value)
                                      }
                                      className={cn(
                                        'w-10 h-8 text-center rounded-lg border text-sm font-bold outline-none transition-all tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none',
                                        qty > 0
                                          ? 'border-zinc-900 bg-zinc-50 text-zinc-950'
                                          : 'border-gray-200/80 bg-white text-gray-400 hover:border-gray-400 focus:border-zinc-900 focus:text-zinc-950'
                                      )}
                                    />
                                  ) : (
                                    <span className="text-gray-200 text-xs">—</span>
                                  )}
                                </td>
                              );
                            })}

                            <td className="py-2.5 px-2.5 text-center font-extrabold text-zinc-900 tabular-nums whitespace-nowrap">
                              {totalPairs}
                            </td>

                            <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums">
                              {isUnpricedGroup ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200/80 text-amber-800 text-[10px] font-bold">
                                  Ціна уточн.
                                </span>
                              ) : (
                                <>
                                  <div className="font-black text-gray-900">
                                    ${formatUSD(groupTotal)}
                                  </div>
                                  <div className="text-[11px] text-zinc-500 font-medium">
                                    {formatUAH(groupTotal)}
                                  </div>
                                </>
                              )}
                            </td>

                            <td className="py-2.5 px-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  if (confirmDeleteGroupId === productId) {
                                    group.items.forEach((item) => onRemove(item.id));
                                    setConfirmDeleteGroupId(null);
                                  } else {
                                    setConfirmDeleteGroupId(productId);
                                    setTimeout(() => setConfirmDeleteGroupId(null), 3000);
                                  }
                                }}
                                className={cn(
                                  'p-1.5 rounded-lg transition-all inline-flex items-center justify-center',
                                  confirmDeleteGroupId === productId
                                    ? 'bg-red-500 text-white'
                                    : 'text-gray-300 hover:text-red-500 hover:bg-red-50'
                                )}
                                title="Видалити всю модель"
                              >
                                {confirmDeleteGroupId === productId ? (
                                  <Check className="w-4 h-4" />
                                ) : (
                                  <Trash2 className="w-4 h-4" />
                                )}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-zinc-50 border-t border-gray-200 text-xs font-bold text-zinc-700 tabular-nums">
                        <td colSpan={2} className="py-2.5 px-4 text-left uppercase tracking-wider text-zinc-500">
                          Разом по розмірах
                        </td>
                        {tableSizes.map((sz) => (
                          <td key={sz} className="py-2.5 px-1 text-center font-extrabold text-zinc-900">
                            {sizeTotals[sz] || <span className="text-gray-300 font-normal">0</span>}
                          </td>
                        ))}
                        <td className="py-2.5 px-2.5 text-center font-black text-zinc-950">
                          {totalQuantity}
                        </td>
                        <td className="py-2.5 px-3 text-right font-black text-zinc-950 whitespace-nowrap">
                          ${formatUSD(subtotal)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              <div className="flex justify-end">
                {confirmClear ? (
                  <div className="flex items-center gap-3 bg-red-50 px-4 py-2 rounded-2xl border border-red-100">
                    <span className="text-xs font-bold text-red-600">Очистити кошик?</span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          onClear();
                          setConfirmClear(false);
                        }}
                        className="bg-red-500 text-white px-3 py-1 rounded-lg text-[10px] font-black uppercase hover:bg-red-600 transition-colors"
                      >
                        Так
                      </button>
                      <button
                        onClick={() => setConfirmClear(false)}
                        className="bg-white text-gray-400 px-3 py-1 rounded-lg text-[10px] font-black uppercase border border-gray-200 hover:text-black transition-colors"
                      >
                        Ні
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => setConfirmClear(true)}
                    className="flex items-center gap-2 text-gray-400 hover:text-red-500 text-sm font-medium transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    Очистити кошик
                  </button>
                )}
              </div>
            </div>
          ) : (
            <form
              id="checkout-form"
              onSubmit={handleSubmit}
              className="space-y-5 bg-white p-6 md:p-8 border border-gray-100 rounded-3xl"
            >
              <div className="grid md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase text-gray-400 tracking-widest">
                    Ім'я та Прізвище *
                  </label>
                  <input
                    required
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="Олександр Коваленко"
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none transition-all"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase text-gray-400 tracking-widest">
                    Телефон *
                  </label>
                  <input
                    required
                    type="tel"
                    inputMode="tel"
                    maxLength={19}
                    value={formData.phone}
                    onChange={(e) =>
                      setFormData({ ...formData, phone: formatUaPhoneInput(e.target.value) })
                    }
                    placeholder="+380 (67) 123-45-67"
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none transition-all"
                  />
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase text-gray-400 tracking-widest">
                    Місто *
                  </label>
                  <input
                    required
                    type="text"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    placeholder="Київ"
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none transition-all"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase text-gray-400 tracking-widest">
                    Відділення пошти *
                  </label>
                  <input
                    required
                    type="text"
                    value={formData.delivery}
                    onChange={(e) => setFormData({ ...formData, delivery: e.target.value })}
                    placeholder="Нова Пошта №5"
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none transition-all"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase text-gray-400 tracking-widest">
                  Коментар до замовлення (необов'язково)
                </label>
                <textarea
                  value={formData.comment}
                  onChange={(e) => setFormData({ ...formData, comment: e.target.value })}
                  placeholder="Побажання по відправці, оплаті тощо..."
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none transition-all min-h-[84px] resize-none text-sm"
                />
              </div>
            </form>
          )}
        </div>

        <div className="space-y-6">
          <div className="bg-zinc-950 text-white p-7 rounded-3xl sticky top-24 shadow-xl shadow-zinc-950/15">
            <h2 className="text-xl font-black mb-5">Підсумок</h2>

            {/* Volume Discount Progress Bar */}
            {(volumeInfo.activeTier || volumeInfo.nextTier) && (
              <div className="mb-5 p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="inline-flex items-center gap-1.5 text-emerald-300">
                    <Sparkles className="w-3.5 h-3.5" />
                    {volumeInfo.activeTier
                      ? `Оптова знижка -$${volumeInfo.discountPerPair}/пара`
                      : 'Знижка за обсяг'}
                  </span>
                  {volumeInfo.nextTier && (
                    <span className="text-zinc-400">
                      {totalQuantity}/{volumeInfo.nextTier.minPairs} пар
                    </span>
                  )}
                </div>
                <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 rounded-full transition-all duration-300"
                    style={{ width: `${volumeInfo.progressPercent}%` }}
                  />
                </div>
                <p className="text-[11px] text-zinc-300">
                  {volumeInfo.nextTier ? (
                    <>
                      Додайте ще <strong>{volumeInfo.pairsToNext} пар</strong> для знижки{' '}
                      <strong className="text-emerald-300">
                        -${volumeInfo.nextTier.discountPerPair}/пара
                      </strong>
                    </>
                  ) : (
                    <span className="text-emerald-300 font-semibold">
                      Максимальна знижка активна! Ви економите ${volumeInfo.totalSavings}
                    </span>
                  )}
                </p>
              </div>
            )}

            <div className="space-y-3.5 mb-6 tabular-nums">
              <div className="flex justify-between text-gray-400 text-sm">
                <span>Всього пар</span>
                <span className="font-bold text-white">{totalQuantity}</span>
              </div>
              {volumeInfo.totalSavings > 0 && (
                <>
                  <div className="flex justify-between text-gray-400 text-sm">
                    <span>Сума без знижки</span>
                    <span>${subtotal}</span>
                  </div>
                  <div className="flex justify-between text-emerald-400 text-sm font-bold">
                    <span>Знижка за обсяг</span>
                    <span>-${volumeInfo.totalSavings}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-gray-400 text-sm">
                <span>Курс ($)</span>
                <span>{rate.toFixed(2)} грн</span>
              </div>
              <div className="flex justify-between text-gray-400 text-sm">
                <span>Доставка</span>
                <span>За тарифами перевізника</span>
              </div>
              <div className="h-px bg-white/10" />
              <div className="flex justify-between text-xl font-bold">
                <span>Разом</span>
                <div className="text-right">
                  <div>${formatUSD(total)}</div>
                  <div className="text-xs text-gray-400 font-medium">{formatUAH(total)}</div>
                </div>
              </div>
            </div>

            {hasUnavailableItems && (
              <div className="mb-4 p-3 rounded-xl bg-red-500/20 border border-red-400/40 text-red-200 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>У кошику є недоступні моделі. Видаліть їх для оформлення.</span>
              </div>
            )}

            {hasUnpricedItems && !hasUnavailableItems && (
              <div className="mb-4 p-3 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-200 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Для частини моделей ціна уточнюється — ви можете оформити замовлення, менеджер підтвердить підсумкову суму.
                </span>
              </div>
            )}

            {belowMinPairs && (
              <div className="mb-4 p-3 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-200 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Мінімальне оптове замовлення — <strong>{minPairs} {pluralUk(minPairs, ['пара', 'пари', 'пар'])}</strong>. Додайте ще{' '}
                  {minPairs - totalQuantity} {pluralUk(minPairs - totalQuantity, ['пару', 'пари', 'пар'])}.
                </span>
              </div>
            )}

            {step === 'cart' ? (
              <button
                onClick={() => setStep('checkout')}
                disabled={belowMinPairs || hasUnavailableItems}
                className="w-full bg-white text-black hover:bg-gray-100 py-4 rounded-2xl font-bold transition-all disabled:opacity-40"
              >
                Оформити замовлення
              </button>
            ) : (
              <button
                form="checkout-form"
                disabled={isSubmitting || belowMinPairs || hasUnavailableItems}
                className="w-full bg-white text-black hover:bg-gray-100 py-4 rounded-2xl font-bold transition-all disabled:opacity-40"
              >
                {isSubmitting ? 'Надсилаємо...' : 'Підтвердити замовлення'}
              </button>
            )}

            {step === 'checkout' && (
              <button
                onClick={() => setStep('cart')}
                className="w-full mt-4 text-gray-400 hover:text-white text-sm font-medium transition-all"
              >
                Повернутися до кошика
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
