import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Lock, ShieldAlert, LogOut } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { db, collection, onSnapshot, query, orderBy, signInWithGoogle, logout } from '../firebase';
import { useAuth } from '../context/AuthContext';
import type { Order, UserProfile } from '../types';
import { AdminProductsTab } from './admin/AdminProductsTab';
import { AdminOrdersTab } from './admin/AdminOrdersTab';
import { AdminClientsTab } from './admin/AdminClientsTab';
import { AdminAnalyticsTab } from './admin/AdminAnalyticsTab';
import { AdminSettingsTab } from './admin/AdminSettingsTab';

type AdminTab = 'products' | 'orders' | 'clients' | 'analytics' | 'settings';

export const Admin = () => {
  const { user, isAdmin, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const [signingIn, setSigningIn] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('products');
  const [orders, setOrders] = useState<Order[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);

  useEffect(() => {
    if (searchParams.get('edit')) {
      setActiveTab('products');
    }
  }, [searchParams]);

  useEffect(() => {
    if (!isAdmin) return;

    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), orderBy('createdAt', 'desc')),
      (snap) => {
        setOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Order) })));
      },
      (err) => console.warn('Admin orders listener error:', err.message)
    );

    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        setUsers(
          snap.docs.map((d) => {
            const data = d.data() as Partial<UserProfile>;
            return {
              uid: d.id,
              email: data.email || '',
              phone: data.phone,
              displayName: data.displayName,
              photoURL: data.photoURL,
              city: data.city,
              delivery: data.delivery,
              businessInfo: data.businessInfo,
              role: data.role || 'client',
              accessStatus: data.accessStatus || (data.role === 'admin' ? 'approved' : 'pending'),
              accessExpiresAt: data.accessExpiresAt ?? null,
              inviteCodeUsed: data.inviteCodeUsed,
              discountPerPair: typeof data.discountPerPair === 'number' ? data.discountPerPair : 0,
              utmSource: data.utmSource,
              utmCampaign: data.utmCampaign,
              createdAt: data.createdAt,
            };
          })
        );
      },
      (err) => console.warn('Admin users listener error:', err.message)
    );

    return () => {
      unsubOrders();
      unsubUsers();
    };
  }, [isAdmin]);

  if (authLoading) return <div className="p-12 text-center">Завантаження...</div>;

  if (!isAdmin) {
    const handleAdminGoogleLogin = async () => {
      setSigningIn(true);
      try {
        await signInWithGoogle();
      } catch {
        // handled inside signInWithGoogle
      } finally {
        setSigningIn(false);
      }
    };

    return (
      <div className="min-h-[75vh] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm bg-white border border-gray-200 rounded-3xl p-7 shadow-sm text-center space-y-5">
          {user ? (
            <>
              <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 mx-auto flex items-center justify-center">
                <ShieldAlert className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-xl font-bold text-gray-900">Немає прав адміністратора</h1>
                <p className="text-xs text-gray-500 leading-relaxed">
                  Ви увійшли як <span className="font-semibold text-gray-800">{user.email}</span>.
                  Цей акаунт не має доступу до адмін-панелі.
                </p>
              </div>
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => logout()}
                  className="w-full py-3 rounded-xl bg-black hover:bg-gray-800 text-white text-xs font-bold transition-colors inline-flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  Вийти та змінити акаунт
                </button>
                <Link
                  to="/"
                  className="block w-full py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold transition-colors"
                >
                  Повернутися до каталогу
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className="w-14 h-14 rounded-2xl bg-gray-100 text-gray-900 mx-auto flex items-center justify-center">
                <Lock className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-xl font-bold text-gray-900">Вхід в адмін-панель</h1>
                <p className="text-xs text-gray-500">
                  Доступ лише для адміністраторів BRAXTON.OPT
                </p>
              </div>
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleAdminGoogleLogin}
                  disabled={signingIn}
                  className="w-full py-3.5 rounded-xl bg-black hover:bg-gray-800 text-white text-sm font-bold transition-colors disabled:opacity-50"
                >
                  {signingIn ? 'Входимо...' : 'Увійти через Google'}
                </button>
                <Link
                  to="/"
                  className="block w-full py-2.5 rounded-xl text-gray-500 hover:text-black text-xs font-semibold transition-colors"
                >
                  Повернутися до каталогу
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const pendingOrdersCount = orders.filter((o) => o.status === 'pending').length;
  const pendingClientsCount = users.filter((u) => u.accessStatus === 'pending').length;

  return (
    <div className="max-w-[1720px] mx-auto px-3 sm:px-6 py-4 sm:py-5 overflow-x-clip">
      <header className="mb-5 flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg sm:text-xl font-bold text-gray-900">Адмін-панель</h1>
          <p className="text-xs text-gray-400 hidden sm:block">
            Товари, замовлення, доступи оптовиків та налаштування
          </p>
        </div>

        <div className="flex flex-wrap bg-gray-100 p-1 rounded-xl gap-1 w-full md:w-auto">
          <button
            onClick={() => setActiveTab('products')}
            className={cn(
              'px-3 sm:px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all',
              activeTab === 'products'
                ? 'bg-white text-black shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            )}
          >
            Товари
          </button>

          <button
            onClick={() => setActiveTab('orders')}
            className={cn(
              'px-3 sm:px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5',
              activeTab === 'orders'
                ? 'bg-white text-black shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            )}
          >
            <span>Замовлення</span>
            {pendingOrdersCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] leading-none">
                {pendingOrdersCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('clients')}
            className={cn(
              'px-3 sm:px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5',
              activeTab === 'clients'
                ? 'bg-white text-black shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            )}
          >
            <span>Клієнти</span>
            {pendingClientsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] leading-none">
                {pendingClientsCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('analytics')}
            className={cn(
              'px-3 sm:px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all',
              activeTab === 'analytics'
                ? 'bg-white text-black shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            )}
          >
            Аналітика
          </button>

          <button
            onClick={() => setActiveTab('settings')}
            className={cn(
              'px-3 sm:px-3.5 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all',
              activeTab === 'settings'
                ? 'bg-white text-black shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            )}
          >
            Налаштування
          </button>
        </div>
      </header>

      {activeTab === 'products' && <AdminProductsTab />}
      {activeTab === 'orders' && <AdminOrdersTab orders={orders} />}
      {activeTab === 'clients' && <AdminClientsTab users={users} />}
      {activeTab === 'analytics' && <AdminAnalyticsTab orders={orders} users={users} />}
      {activeTab === 'settings' && <AdminSettingsTab />}
    </div>
  );
};
