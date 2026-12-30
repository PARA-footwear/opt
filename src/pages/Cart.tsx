import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShoppingCart,
  ChevronRight,
  ChevronDown,
  CheckCircle2,
  Check,
  Trash2,
  Plus,
  Minus,
  Lock,
  AlertCircle,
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
import { Sparkles } from 'lucide-react';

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
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null);
  const [unavailableProductIds, setUnavailableProductIds] = useState<Record<string, string>>({});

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
            const prodData = prodSnap.data() as { name?: string; inStock?: boolean };
            if (prodData.name) nameUpdates[pid] = prodData.name;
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

  const toggleGroup = (productId: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [productId]: !prev[productId] }));
  };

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
        items: [],
      };
    }
    acc[item.productId].items.push(item);
    return acc;
  }, {} as Record<string, { name: string; image: string; items: CartItem[] }>);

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
    <div className="max-w-7xl mx-auto px-2 sm:px-4 py-6 md:py-12">
      <div className="grid lg:grid-cols-3 gap-6 lg:gap-12">
        <div className="lg:col-span-2 space-y-6">
          <header>
            <h1 className="text-3xl font-bold text-gray-900">
              {step === 'cart' ? 'Ваш кошик' : 'Оформлення замовлення'}
            </h1>
          </header>

          {step === 'cart' ? (
            <div className="space-y-4">
              {Object.entries(groupedItems).map(([productId, group]) => {
                const groupTotal = Math.round(group.items.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;
                const totalPairs = group.items.reduce((sum, i) => sum + i.quantity, 0);
                const isExpanded = !collapsedGroups[productId];
                const summary = group.items.map((item) => `${item.size}(${item.quantity})`).join(', ');
                const unavailableReason = unavailableProductIds[productId] || '';
                const isUnpricedGroup = group.items.every((i) => !(i.price > 0));

                return (
                  <div
                    key={productId}
                    className={cn(
                      'bg-white border rounded-3xl overflow-hidden shadow-sm',
                      unavailableReason ? 'border-red-300' : 'border-gray-100'
                    )}
                  >
                    {unavailableReason && (
                      <div className="px-4 py-2 bg-red-50 border-b border-red-200 text-red-700 text-xs font-bold flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{unavailableReason} — видаліть позицію, щоб оформити замовлення</span>
                      </div>
                    )}
                    <div
                      onClick={() => toggleGroup(productId)}
                      className="flex items-center justify-between p-3 md:p-4 bg-gray-50/50 border-b border-gray-100 cursor-pointer hover:bg-gray-100/50 transition-colors gap-2"
                    >
                      <div className="flex items-center gap-3 md:gap-4 min-w-0">
                        <div className="w-12 h-12 md:w-14 md:h-14 bg-white rounded-xl overflow-hidden shrink-0 border border-gray-200/80 p-0.5 flex items-center justify-center">
                          <img
                            src={group.image}
                            alt={group.name}
                            className="block w-full h-full object-contain object-center"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm md:text-base font-bold text-gray-900 leading-tight truncate">
                            {group.name}
                          </h3>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[10px] bg-black text-white px-1.5 py-0.5 rounded-md font-bold whitespace-nowrap tabular-nums">
                              {totalPairs} {pluralUk(totalPairs, ['пара', 'пари', 'пар'])}
                            </span>
                            {!isExpanded && (
                              <p className="text-[10px] md:text-xs text-gray-500 font-medium truncate">
                                {summary}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 md:gap-4 shrink-0">
                        <div className="text-right tabular-nums">
                          {isUnpricedGroup ? (
                            <span className="inline-flex items-center px-2 py-1 rounded-lg bg-amber-50 border border-amber-200/80 text-amber-800 text-[10px] font-bold">
                              Ціна уточн.
                            </span>
                          ) : (
                            <>
                              <div className="text-sm md:text-base font-black text-gray-900">
                                ${formatUSD(groupTotal)}
                              </div>
                              <div className="text-[11px] text-zinc-500 font-medium">
                                {formatUAH(groupTotal)}
                              </div>
                            </>
                          )}
                        </div>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirmDeleteGroupId === productId) {
                              group.items.forEach((item) => onRemove(item.id));
                              setConfirmDeleteGroupId(null);
                            } else {
                              setConfirmDeleteGroupId(productId);
                              setTimeout(() => setConfirmDeleteGroupId(null), 3000);
                            }
                          }}
                          className={cn(
                            'p-2 rounded-xl transition-all flex items-center justify-center',
                            confirmDeleteGroupId === productId
                              ? 'bg-red-500 text-white'
                              : 'bg-red-50 text-red-400 hover:bg-red-100 hover:text-red-500'
                          )}
                          title="Видалити всю модель"
                        >
                          {confirmDeleteGroupId === productId ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>

                        <motion.div
                          animate={{ rotate: isExpanded ? 180 : 0 }}
                          transition={{ duration: 0.2 }}
                        >
                          <ChevronDown className="w-4 h-4 md:w-5 md:h-5 text-gray-400" />
                        </motion.div>
                      </div>
                    </div>

                    <AnimatePresence>
                      {isExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="overflow-hidden"
                        >
                          <div className="p-3 grid grid-cols-1 gap-2 bg-white border-t border-gray-50">
                            {group.items.map((item) => (
                              <div
                                key={item.id}
                                className="flex items-center justify-between bg-gray-50/50 p-3 rounded-2xl border border-gray-100/50 hover:border-gray-200 transition-colors"
                              >
                                <div className="flex items-center gap-4 md:gap-10">
                                  <div className="w-9 h-9 rounded-xl bg-white border border-gray-100 flex items-center justify-center shadow-sm">
                                    <span className="text-sm font-black text-gray-900">
                                      {item.size}
                                    </span>
                                  </div>

                                  <div className="flex items-center border border-gray-200 rounded-xl bg-white h-10 overflow-hidden shadow-sm">
                                    <button
                                      type="button"
                                      disabled={item.quantity <= 1}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onUpdateQuantity(item.id, -1);
                                      }}
                                      className="px-3 h-full hover:bg-gray-50 transition-colors text-gray-500 hover:text-black disabled:opacity-30 disabled:cursor-not-allowed"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <input
                                      type="number"
                                      min={1}
                                      max={999}
                                      inputMode="numeric"
                                      value={item.quantity}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={(e) => {
                                        const parsed = parseInt(e.target.value, 10);
                                        if (!isNaN(parsed) && parsed >= 1) {
                                          onSetQuantity(item.id, parsed);
                                        }
                                      }}
                                      className="w-11 text-center font-bold text-sm text-gray-900 outline-none bg-transparent tabular-nums"
                                    />
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onUpdateQuantity(item.id, 1);
                                      }}
                                      className="px-3 h-full hover:bg-gray-50 transition-colors text-gray-500 hover:text-black"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (confirmDeleteId === item.id) {
                                      onRemove(item.id);
                                      setConfirmDeleteId(null);
                                    } else {
                                      setConfirmDeleteId(item.id);
                                      setTimeout(() => setConfirmDeleteId(null), 3000);
                                    }
                                  }}
                                  className={cn(
                                    'p-2 transition-all ml-4 rounded-xl flex items-center justify-center',
                                    confirmDeleteId === item.id
                                      ? 'bg-red-500 text-white'
                                      : 'text-gray-300 hover:text-red-500'
                                  )}
                                >
                                  {confirmDeleteId === item.id ? (
                                    <Check className="w-5 h-5" />
                                  ) : (
                                    <Trash2 className="w-5 h-5" />
                                  )}
                                </button>
                              </div>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}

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
