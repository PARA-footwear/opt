import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingBag,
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
import { cn } from '@/src/lib/utils';
import type { CartItem } from '../types';
import {
  db,
  collection,
  doc,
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
}: {
  items: CartItem[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onUpdateQuantity: (id: string, delta: number) => void;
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
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null);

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
      <div className="max-w-lg mx-auto px-4 py-24 text-center space-y-5">
        <div className="w-12 h-12 mx-auto bg-[#F3F3F1] border border-[#E5E5E2] flex items-center justify-center">
          <Lock className="w-5 h-5 text-[#111111]" strokeWidth={1.5} />
        </div>
        <h2 className="font-display text-2xl font-medium text-[#111111]">
          Доступ до заявки обмежено
        </h2>
        <p className="text-sm text-[#6E6E6B]">
          Оформлення оптових замовлень доступне тільки для схвалених партнерів.
        </p>
        <button
          onClick={() => openAccessModal('register')}
          className="inline-flex items-center gap-2 bg-[#111111] hover:bg-[#2A2A28] text-white px-7 py-3.5 text-xs uppercase tracking-[0.08em] font-medium transition-colors"
        >
          Отримати доступ <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>
    );
  }

  const toggleGroup = (productId: string) => {
    setExpandedGroups((prev) => ({ ...prev, [productId]: !prev[productId] }));
  };

  const subtotal = Number(items.reduce((acc, item) => acc + item.price * item.quantity, 0).toFixed(2));
  const totalQuantity = items.reduce((acc, item) => acc + item.quantity, 0);
  const total = Math.max(0, subtotal);
  const minPairs = settings.minOrderPairs || 0;
  const belowMinPairs = minPairs > 0 && totalQuantity < minPairs;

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
        volumeDiscountTotal: 0,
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

      updateDoc(doc(db, 'users', user.uid), {
        displayName: customerPayload.name,
        city: customerPayload.city,
        delivery: customerPayload.delivery,
      }).catch(() => {});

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
      <div className="max-w-lg mx-auto px-4 py-24 text-center space-y-5">
        <div className="w-12 h-12 mx-auto bg-[#F3F3F1] border border-[#E5E5E2] flex items-center justify-center">
          <ShoppingBag className="w-5 h-5 text-[#6E6E6B]" strokeWidth={1.5} />
        </div>
        <h2 className="font-display text-2xl font-medium text-[#111111]">Заявка порожня</h2>
        <p className="text-sm text-[#6E6E6B]">
          Додайте моделі з каталогу, щоб сформувати оптову заявку.
        </p>
        <Link
          to="/"
          className="inline-flex items-center gap-2 bg-[#111111] hover:bg-[#2A2A28] text-white px-7 py-3.5 text-xs uppercase tracking-[0.08em] font-medium transition-colors"
        >
          До каталогу <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
        </Link>
      </div>
    );
  }

  if (step === 'success') {
    return (
      <div className="max-w-lg mx-auto px-4 py-24 text-center space-y-5">
        <div className="w-12 h-12 mx-auto bg-[#F3F3F1] border border-[#E5E5E2] flex items-center justify-center">
          <CheckCircle2 className="w-6 h-6 text-[#111111]" strokeWidth={1.5} />
        </div>
        <h2 className="font-display text-3xl font-medium text-[#111111]">
          Заявку надіслано
        </h2>
        {lastOrderNumber && (
          <p className="text-xs uppercase tracking-[0.1em] text-[#111111] font-medium tabular-nums">
            Номер замовлення: #{lastOrderNumber}
          </p>
        )}
        <p className="text-sm text-[#6E6E6B] leading-relaxed">
          Ми отримали вашу заявку і скоро зв’яжемося з вами для підтвердження. Відстежувати статус
          можна у розділі «Замовлення».
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            to="/orders"
            className="px-6 py-3.5 border border-[#E5E5E2] hover:border-[#111111] text-[#111111] text-xs uppercase tracking-[0.08em] font-medium transition-colors"
          >
            Мої замовлення
          </Link>
          <Link
            to="/"
            className="px-7 py-3.5 bg-[#111111] hover:bg-[#2A2A28] text-white text-xs uppercase tracking-[0.08em] font-medium transition-colors"
          >
            До каталогу
          </Link>
        </div>
      </div>
    );
  }

  const inputClass =
    'w-full py-2.5 bg-transparent border-b border-[#D4D4D2] focus:border-[#111111] outline-none text-sm text-[#111111] placeholder:text-[#A1A19D] transition-colors';

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <div className="grid lg:grid-cols-12 gap-10 lg:gap-14">
        {/* Left: Selected Models or Checkout Form */}
        <div className="lg:col-span-8 space-y-6">
          <header className="flex items-end justify-between border-b border-[#E5E5E2] pb-4">
            <div>
              <span className="text-[11px] uppercase tracking-[0.12em] text-[#6E6E6B]">
                {step === 'cart' ? 'Крок 1 / 2' : 'Крок 2 / 2'}
              </span>
              <h1 className="font-display text-2xl sm:text-3xl font-medium text-[#111111] mt-1">
                {step === 'cart' ? 'Оптова заявка' : 'Дані для відправки'}
              </h1>
            </div>
            <span className="text-xs text-[#6E6E6B] tabular-nums">
              {totalQuantity} пар
            </span>
          </header>

          {step === 'cart' ? (
            <div>
              <div className="divide-y divide-[#E5E5E2] border-b border-[#E5E5E2]">
                {Object.entries(groupedItems).map(([productId, group]) => {
                  const groupTotal = group.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
                  const totalPairs = group.items.reduce((sum, i) => sum + i.quantity, 0);
                  const isExpanded = expandedGroups[productId] ?? true;
                  const summary = group.items
                    .map((item) => `${item.size} (${item.quantity})`)
                    .join(', ');

                  return (
                    <div key={productId} className="py-5">
                      <div
                        onClick={() => toggleGroup(productId)}
                        className="flex items-center justify-between gap-4 cursor-pointer"
                      >
                        <div className="flex items-center gap-4 min-w-0">
                          <div className="w-16 h-20 bg-[#F3F3F1] overflow-hidden shrink-0 flex items-center justify-center">
                            <img
                              src={group.image}
                              alt={group.name}
                              className="w-full h-full object-contain p-1.5"
                              referrerPolicy="no-referrer"
                            />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-display text-base font-medium text-[#111111] truncate">
                              {group.name}
                            </h3>
                            <div className="text-xs text-[#6E6E6B] mt-1 tabular-nums truncate">
                              {totalPairs} пар • {summary}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 shrink-0">
                          <div className="text-right tabular-nums">
                            <div className="text-sm font-medium text-[#111111]">${groupTotal}</div>
                            <div className="text-[11px] text-[#6E6E6B]">
                              {formatUAH(groupTotal)}
                            </div>
                          </div>

                          <button
                            type="button"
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
                              'p-2 border transition-colors',
                              confirmDeleteGroupId === productId
                                ? 'bg-[#111111] border-[#111111] text-white'
                                : 'border-[#E5E5E2] text-[#6E6E6B] hover:border-[#111111] hover:text-[#111111]'
                            )}
                            title="Видалити модель"
                          >
                            {confirmDeleteGroupId === productId ? (
                              <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                            )}
                          </button>

                          <ChevronDown
                            className={cn(
                              'w-4 h-4 text-[#6E6E6B] transition-transform',
                              isExpanded && 'rotate-180'
                            )}
                            strokeWidth={1.5}
                          />
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="mt-4 pl-0 sm:pl-20 divide-y divide-[#E5E5E2] border-t border-[#E5E5E2]">
                          {group.items.map((item) => (
                            <div
                              key={item.id}
                              className="py-2.5 flex items-center justify-between gap-4"
                            >
                              <div className="flex items-center gap-6">
                                <span className="text-xs uppercase tracking-[0.06em] text-[#6E6E6B] w-14 tabular-nums">
                                  р. <strong className="text-[#111111] font-medium">{item.size}</strong>
                                </span>

                                <div className="flex items-center border border-[#E5E5E2]">
                                  <button
                                    type="button"
                                    onClick={() => onUpdateQuantity(item.id, -1)}
                                    className="w-8 h-8 flex items-center justify-center hover:bg-[#F3F3F1] text-[#111111] transition-colors"
                                  >
                                    <Minus className="w-3 h-3" strokeWidth={1.5} />
                                  </button>
                                  <span className="w-9 text-center text-xs font-medium tabular-nums border-x border-[#E5E5E2] leading-8">
                                    {item.quantity}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onUpdateQuantity(item.id, 1)}
                                    className="w-8 h-8 flex items-center justify-center hover:bg-[#F3F3F1] text-[#111111] transition-colors"
                                  >
                                    <Plus className="w-3 h-3" strokeWidth={1.5} />
                                  </button>
                                </div>
                              </div>

                              <div className="flex items-center gap-4">
                                <span className="text-xs font-medium text-[#111111] tabular-nums">
                                  ${item.price * item.quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (confirmDeleteId === item.id) {
                                      onRemove(item.id);
                                      setConfirmDeleteId(null);
                                    } else {
                                      setConfirmDeleteId(item.id);
                                      setTimeout(() => setConfirmDeleteId(null), 3000);
                                    }
                                  }}
                                  className={cn(
                                    'p-1.5 transition-colors',
                                    confirmDeleteId === item.id
                                      ? 'bg-[#111111] text-white'
                                      : 'text-[#6E6E6B] hover:text-[#111111]'
                                  )}
                                >
                                  {confirmDeleteId === item.id ? (
                                    <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                                  ) : (
                                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                                  )}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end pt-4">
                {confirmClear ? (
                  <div className="flex items-center gap-3 border border-[#E5E5E2] bg-[#F3F3F1] px-4 py-2">
                    <span className="text-xs text-[#111111]">Очистити всю заявку?</span>
                    <button
                      type="button"
                      onClick={() => {
                        onClear();
                        setConfirmClear(false);
                      }}
                      className="px-3 py-1 bg-[#111111] text-white text-[11px] uppercase tracking-[0.06em]"
                    >
                      Так
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="px-3 py-1 border border-[#E5E5E2] bg-white text-[#6E6E6B] text-[11px] uppercase tracking-[0.06em]"
                    >
                      Ні
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="text-xs text-[#6E6E6B] hover:text-[#111111] underline underline-offset-4 transition-colors"
                  >
                    Очистити заявку
                  </button>
                )}
              </div>
            </div>
          ) : (
            <form id="checkout-form" onSubmit={handleSubmit} className="space-y-6 pt-2">
              <div className="grid sm:grid-cols-2 gap-6">
                <div className="space-y-1">
                  <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                    Ім'я та Прізвище *
                  </label>
                  <input
                    required
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="Іван Іванов"
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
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
                    className={cn(inputClass, 'tabular-nums')}
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-6">
                <div className="space-y-1">
                  <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                    Місто *
                  </label>
                  <input
                    required
                    type="text"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    placeholder="Київ"
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                    Відділення пошти *
                  </label>
                  <input
                    required
                    type="text"
                    value={formData.delivery}
                    onChange={(e) => setFormData({ ...formData, delivery: e.target.value })}
                    placeholder="Нова Пошта №5"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                  Коментар (необов'язково)
                </label>
                <textarea
                  value={formData.comment}
                  onChange={(e) => setFormData({ ...formData, comment: e.target.value })}
                  placeholder="Побажання по відправці, оплаті тощо..."
                  className={cn(inputClass, 'min-h-[76px] resize-none')}
                />
              </div>
            </form>
          )}
        </div>

        {/* Right: Order Summary */}
        <aside className="lg:col-span-4">
          <div className="bg-[#F3F3F1] border border-[#E5E5E2] p-6 sm:p-7 sticky top-24 space-y-6">
            <h2 className="font-display text-lg font-medium text-[#111111] uppercase tracking-[0.04em]">
              Підсумок
            </h2>

            <div className="space-y-3 text-xs tabular-nums">
              <div className="flex justify-between text-[#6E6E6B]">
                <span>Всього пар</span>
                <span className="text-[#111111] font-medium">{totalQuantity}</span>
              </div>
              <div className="flex justify-between text-[#6E6E6B]">
                <span>Курс ($)</span>
                <span className="text-[#111111]">{rate.toFixed(2)} грн</span>
              </div>
              <div className="flex justify-between text-[#6E6E6B]">
                <span>Термін виготовлення</span>
                <span className="text-[#111111]">1–2 тижні</span>
              </div>
              <div className="flex justify-between text-[#6E6E6B]">
                <span>Доставка</span>
                <span className="text-[#111111]">За тарифами НП</span>
              </div>
              <div className="border-t border-[#E5E5E2] pt-4 flex justify-between items-baseline">
                <span className="text-xs uppercase tracking-[0.08em] text-[#111111] font-medium">
                  Разом
                </span>
                <div className="text-right">
                  <div className="font-display text-2xl font-medium text-[#111111]">${total}</div>
                  <div className="text-xs text-[#6E6E6B]">{formatUAH(total)}</div>
                </div>
              </div>
            </div>

            {belowMinPairs && (
              <div className="p-3 bg-white border border-[#111111] text-xs text-[#111111] flex items-start gap-2 tabular-nums">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                <span>
                  Мінімальне замовлення — <strong>{minPairs} пар</strong>. Додайте ще{' '}
                  {minPairs - totalQuantity} пар.
                </span>
              </div>
            )}

            <div className="space-y-3">
              {step === 'cart' ? (
                <button
                  type="button"
                  onClick={() => setStep('checkout')}
                  disabled={belowMinPairs}
                  className="w-full py-3.5 bg-[#111111] hover:bg-[#2A2A28] text-white text-xs uppercase tracking-[0.08em] font-medium transition-colors disabled:opacity-40"
                >
                  Перейти до оформлення
                </button>
              ) : (
                <>
                  <button
                    form="checkout-form"
                    type="submit"
                    disabled={isSubmitting || belowMinPairs}
                    className="w-full py-3.5 bg-[#111111] hover:bg-[#2A2A28] text-white text-xs uppercase tracking-[0.08em] font-medium transition-colors disabled:opacity-40"
                  >
                    {isSubmitting ? 'Надсилаємо...' : 'Надіслати заявку'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('cart')}
                    className="w-full py-2 text-xs text-[#6E6E6B] hover:text-[#111111] transition-colors"
                  >
                    Повернутися до позицій
                  </button>
                </>
              )}

              <p className="text-[11px] text-[#6E6E6B] text-center leading-relaxed">
                Менеджер зв’яжеться з вами для підтвердження протягом робочого дня.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
