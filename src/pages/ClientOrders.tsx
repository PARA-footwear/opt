import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Package, Copy, Truck, ChevronRight, Lock, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { db, collection, query, where, orderBy, onSnapshot } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/SettingsContext';
import { ORDER_STATUS_LABELS, type CartItem, type Order } from '../types';

export const ClientOrders = ({
  onRepeatOrder,
}: {
  onRepeatOrder?: (items: CartItem[]) => void;
}) => {
  const { user, canViewPrices, openAccessModal } = useAuth();
  const { formatUAH } = useCurrency();
  const navigate = useNavigate();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    const q = query(
      collection(db, 'orders'),
      where('customer.uid', '==', user.uid),
      orderBy('createdAt', 'desc')
    );

    let fallbackUnsub: (() => void) | null = null;

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        setOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Order) })));
        setLoading(false);
      },
      (err) => {
        console.warn('Orders query error (may need composite index):', err.message);
        const fallbackQ = query(collection(db, 'orders'), where('customer.uid', '==', user.uid));
        fallbackUnsub = onSnapshot(
          fallbackQ,
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Order) }))
              .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
            setOrders(list);
            setLoading(false);
          },
          () => setLoading(false)
        );
      }
    );

    return () => {
      unsubscribe();
      if (fallbackUnsub) fallbackUnsub();
    };
  }, [user]);

  if (!user || !canViewPrices) {
    return (
      <div className="max-w-lg mx-auto px-4 py-24 text-center space-y-5">
        <div className="w-12 h-12 mx-auto bg-[#F3F3F1] border border-[#E5E5E2] flex items-center justify-center">
          <Lock className="w-5 h-5 text-[#111111]" strokeWidth={1.5} />
        </div>
        <h2 className="font-display text-2xl font-medium text-[#111111]">Історія замовлень</h2>
        <p className="text-sm text-[#6E6E6B]">
          Увійдіть у схвалений акаунт, щоб переглянути свої замовлення.
        </p>
        <button
          onClick={() => openAccessModal('login')}
          className="inline-flex items-center gap-2 bg-[#111111] hover:bg-[#2A2A28] text-white px-7 py-3.5 text-xs uppercase tracking-[0.08em] font-medium transition-colors"
        >
          Увійти <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="w-6 h-6 border border-[#E5E5E2] border-t-[#111111] rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
      <div className="flex items-end justify-between border-b border-[#E5E5E2] pb-5 mb-8">
        <div>
          <span className="text-[11px] uppercase tracking-[0.12em] text-[#6E6E6B]">
            Особистий кабінет
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-medium text-[#111111] mt-1">
            Мої замовлення
          </h1>
        </div>
        <Link
          to="/"
          className="px-4 py-2 border border-[#E5E5E2] hover:border-[#111111] text-xs uppercase tracking-[0.08em] font-medium text-[#111111] transition-colors"
        >
          До каталогу
        </Link>
      </div>

      {orders.length === 0 ? (
        <div className="bg-[#F3F3F1] border border-[#E5E5E2] p-14 text-center space-y-3">
          <Package className="w-7 h-7 text-[#6E6E6B] mx-auto" strokeWidth={1.5} />
          <p className="font-display text-base font-medium text-[#111111]">
            У вас ще немає замовлень
          </p>
          <p className="text-xs text-[#6E6E6B]">
            Виберіть моделі в каталозі та оформіть першу заявку.
          </p>
          <div className="pt-2">
            <Link
              to="/"
              className="inline-flex items-center gap-2 bg-[#111111] text-white px-6 py-3 text-xs uppercase tracking-[0.08em] font-medium hover:bg-[#2A2A28] transition-colors"
            >
              Перейти в каталог
            </Link>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-[#E5E5E2] border-y border-[#E5E5E2]">
          {orders.map((order) => {
            const totalPairs =
              order.totalPairs || order.items.reduce((sum, i) => sum + i.quantity, 0);
            const dateStr = order.createdAt?.toDate
              ? order.createdAt.toDate().toLocaleString('uk-UA', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '';

            return (
              <div key={order.id} className="py-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-3">
                      <span className="font-display text-base font-medium text-[#111111] tabular-nums">
                        {order.orderNumber ? `#${order.orderNumber}` : 'Замовлення'}
                      </span>
                      <span className="px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] font-medium border border-[#E5E5E2] bg-[#F3F3F1] text-[#111111]">
                        {ORDER_STATUS_LABELS[order.status] || order.status}
                      </span>
                    </div>
                    <p className="text-xs text-[#6E6E6B] mt-1 tabular-nums">{dateStr}</p>
                  </div>

                  <div className="text-right tabular-nums">
                    <div className="font-display text-lg font-medium text-[#111111]">
                      ${order.total}
                    </div>
                    <div className="text-xs text-[#6E6E6B]">
                      {formatUAH(order.total)} • {totalPairs} пар
                    </div>
                  </div>
                </div>

                {order.ttn && (
                  <div className="flex items-center justify-between bg-[#F3F3F1] border border-[#E5E5E2] px-4 py-2.5">
                    <div className="flex items-center gap-2 text-xs text-[#111111] tabular-nums">
                      <Truck className="w-4 h-4 text-[#6E6E6B]" strokeWidth={1.5} />
                      <span className="uppercase tracking-[0.06em] text-[#6E6E6B]">ТТН:</span>
                      <span className="font-medium tracking-wide">{order.ttn}</span>
                    </div>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(order.ttn || '');
                        toast.success('ТТН скопійовано');
                      }}
                      className="p-1 text-[#6E6E6B] hover:text-[#111111] transition-colors"
                      title="Скопіювати ТТН"
                    >
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                )}

                <div className="space-y-1.5 text-xs tabular-nums">
                  {order.items.map((item, idx) => (
                    <div key={idx} className="flex justify-between text-[#111111]">
                      <span>
                        {item.name}{' '}
                        <span className="text-[#6E6E6B]">(р. {item.size})</span> × {item.quantity}
                      </span>
                      <span className="font-medium">${item.price * item.quantity}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div className="text-xs text-[#6E6E6B]">
                    Доставка: {order.customer.city}, {order.customer.delivery}
                  </div>
                  {onRepeatOrder && order.items?.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onRepeatOrder(order.items);
                        toast.success('Товари з замовлення додано в заявку');
                        navigate('/cart');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#111111] hover:bg-[#111111] hover:text-white text-[#111111] text-[11px] uppercase tracking-[0.06em] font-medium transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Повторити замовлення
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
