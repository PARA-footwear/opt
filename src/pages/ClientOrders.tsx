import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Package, Copy, Truck, ChevronRight, Lock, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { cn, pluralUk } from '@/src/lib/utils';
import { formatUSD } from '../lib/pricing';
import { db, collection, query, where, orderBy, onSnapshot } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/SettingsContext';
import { ORDER_STATUS_LABELS, type CartItem, type Order, type OrderStatus } from '../types';

const STATUS_BADGE: Record<OrderStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-blue-100 text-blue-800',
  shipped: 'bg-purple-100 text-purple-800',
  completed: 'bg-green-100 text-green-800',
  cancelled: 'bg-red-100 text-red-700',
};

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
        // Fallback without orderBy if Firestore composite index isn't created yet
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
      <div className="max-w-xl mx-auto px-4 py-24 text-center">
        <div className="bg-gray-100 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6">
          <Lock className="w-8 h-8 text-gray-500" />
        </div>
        <h2 className="text-2xl font-bold text-gray-900">Історія замовлень</h2>
        <p className="text-gray-500 mt-2 mb-8">Увійдіть у схвалений акаунт, щоб переглянути свої замовлення.</p>
        <button
          onClick={() => openAccessModal('login')}
          className="inline-flex items-center gap-2 bg-black text-white px-8 py-4 rounded-2xl font-bold hover:bg-gray-800 transition-all"
        >
          Увійти <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="w-8 h-8 border-4 border-black border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 md:py-12">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Мої замовлення</h1>
          <p className="text-sm text-gray-500 mt-1">Історія заявок, статуси та номери ТТН</p>
        </div>
        <Link
          to="/"
          className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 rounded-xl text-sm font-bold text-gray-900 transition-colors"
        >
          До каталогу
        </Link>
      </div>

      {orders.length === 0 ? (
        <div className="bg-gray-50 rounded-3xl p-12 text-center">
          <Package className="w-10 h-10 text-gray-300 mx-auto mb-4" />
          <p className="font-bold text-gray-700">У вас ще немає замовлень</p>
          <p className="text-sm text-gray-400 mt-1 mb-6">Оберіть моделі в каталозі та оформіть перше замовлення.</p>
          <Link
            to="/"
            className="inline-flex items-center gap-2 bg-black text-white px-6 py-3 rounded-xl font-bold text-sm hover:bg-gray-800 transition-colors"
          >
            Перейти до каталогу
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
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
              <div
                key={order.id}
                className="bg-white border border-gray-100 rounded-3xl p-5 shadow-sm space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-gray-900">
                        {order.orderNumber ? `#${order.orderNumber}` : `Замовлення`}
                      </span>
                      <span
                        className={cn(
                          'px-2.5 py-0.5 rounded-full text-[11px] font-bold',
                          STATUS_BADGE[order.status] || 'bg-gray-100 text-gray-700'
                        )}
                      >
                        {ORDER_STATUS_LABELS[order.status] || order.status}
                      </span>
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">{dateStr}</p>
                  </div>

                  <div className="text-right tabular-nums">
                    <div className="text-lg font-black text-gray-900">${formatUSD(order.total)}</div>
                    <div className="text-xs text-zinc-500">
                      {formatUAH(order.total)} • {totalPairs} {pluralUk(totalPairs, ['пара', 'пари', 'пар'])}
                    </div>
                  </div>
                </div>

                {order.ttn && (
                  <div className="flex items-center justify-between bg-purple-50 border border-purple-100 px-4 py-2.5 rounded-2xl">
                    <div className="flex items-center gap-2 text-sm text-purple-900">
                      <Truck className="w-4 h-4 text-purple-600" />
                      <span className="font-medium">ТТН:</span>
                      <span className="font-black tracking-wide">{order.ttn}</span>
                    </div>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(order.ttn || '');
                        toast.success('ТТН скопійовано');
                      }}
                      className="p-1.5 hover:bg-purple-100 rounded-lg text-purple-700 transition-colors"
                      title="Скопіювати ТТН"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <div className="space-y-1.5 text-sm tabular-nums">
                  {order.items.map((item, idx) => (
                    <div key={idx} className="flex justify-between text-gray-700">
                      <span>
                        {item.name} <span className="text-gray-400">({item.size})</span> ×{' '}
                        {item.quantity}
                      </span>
                      <span className="font-bold">${formatUSD(item.price * item.quantity)}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-50">
                  <div className="text-xs text-gray-400">
                    Доставка: {order.customer.city}, {order.customer.delivery}
                  </div>
                  {onRepeatOrder && order.items?.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onRepeatOrder(order.items);
                        toast.success('Товари із замовлення додано до кошика');
                        navigate('/cart');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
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
