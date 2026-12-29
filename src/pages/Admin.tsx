import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { cn } from '@/src/lib/utils';
import { db, collection, onSnapshot, query, orderBy } from '../firebase';
import { useAuth } from '../context/AuthContext';
import type { Order, UserProfile } from '../types';
import { AdminProductsTab } from './admin/AdminProductsTab';
import { AdminOrdersTab } from './admin/AdminOrdersTab';
import { AdminClientsTab } from './admin/AdminClientsTab';
import { AdminAnalyticsTab } from './admin/AdminAnalyticsTab';
import { AdminSettingsTab } from './admin/AdminSettingsTab';

type AdminTab = 'products' | 'orders' | 'clients' | 'analytics' | 'settings';

export const Admin = () => {
  const { isAdmin, loading: authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('products');
  const [orders, setOrders] = useState<Order[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);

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
  if (!isAdmin) return <Navigate to="/" replace />;

  const pendingOrdersCount = orders.filter((o) => o.status === 'pending').length;
  const pendingClientsCount = users.filter((u) => u.accessStatus === 'pending').length;

  return (
    <div className="max-w-7xl mx-auto px-4 py-6">
      <header className="mb-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-baseline gap-3">
          <h1 className="text-xl font-bold text-gray-900">Адмін-панель</h1>
          <p className="text-xs text-gray-400 hidden sm:block">
            Товари, замовлення, доступи оптовиків та налаштування
          </p>
        </div>

        <div className="flex flex-wrap bg-gray-100 p-1 rounded-xl gap-1">
          <button
            onClick={() => setActiveTab('products')}
            className={cn(
              'px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all',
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
              'px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5',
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
              'px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5',
              activeTab === 'clients'
                ? 'bg-white text-black shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            )}
          >
            <span>Клієнти та інвайти</span>
            {pendingClientsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] leading-none">
                {pendingClientsCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('analytics')}
            className={cn(
              'px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all',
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
              'px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all',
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
