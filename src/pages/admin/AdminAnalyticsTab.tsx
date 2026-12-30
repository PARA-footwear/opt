import React, { useMemo } from 'react';
import { BarChart3, TrendingUp, Users, Package, Award, Megaphone } from 'lucide-react';
import { AVAILABLE_SIZES, type Order, type UserProfile } from '../../types';
import { useCurrency } from '../../context/SettingsContext';
import { normalizePhone } from '../../firebase';

export const AdminAnalyticsTab = ({
  orders,
  users,
}: {
  orders: Order[];
  users: UserProfile[];
}) => {
  const { formatUAH } = useCurrency();

  const stats = useMemo(() => {
    const validOrders = orders.filter((o) => o.status !== 'cancelled');
    const totalRevenue = validOrders.reduce((s, o) => s + (Number(o.total) || 0), 0);
    const totalPairs = validOrders.reduce(
      (s, o) => s + (o.totalPairs || (o.items || []).reduce((acc, i) => acc + i.quantity, 0)),
      0
    );
    const avgOrder = validOrders.length > 0 ? totalRevenue / validOrders.length : 0;
    const avgPairs = validOrders.length > 0 ? totalPairs / validOrders.length : 0;

    // Size distribution
    const sizeCounts: Record<string, number> = {};
    for (const sz of AVAILABLE_SIZES) sizeCounts[sz] = 0;

    // Model performance
    const modelMap = new Map<string, { name: string; pairs: number; revenue: number }>();

    // Client leaderboard
    const clientMap = new Map<
      string,
      { name: string; phone: string; orders: number; pairs: number; revenue: number }
    >();

    for (const o of validOrders) {
      const normPhone = o.customer?.phone ? normalizePhone(o.customer.phone) : '';
      const cKey = o.customer?.uid || normPhone || 'unknown';
      const existingClient = clientMap.get(cKey) || {
        name: o.customer?.name || 'Клієнт',
        phone: o.customer?.phone || '',
        orders: 0,
        pairs: 0,
        revenue: 0,
      };
      const orderPairs =
        o.totalPairs || (o.items || []).reduce((acc, i) => acc + (Number(i.quantity) || 0), 0);
      existingClient.orders += 1;
      existingClient.pairs += orderPairs;
      existingClient.revenue += Number(o.total) || 0;
      clientMap.set(cKey, existingClient);

      for (const item of o.items || []) {
        const qty = Number(item.quantity) || 0;
        const sz = String(item.size || '').trim();
        if (sz) sizeCounts[sz] = (sizeCounts[sz] || 0) + qty;

        const mName = item.name || 'Модель';
        const existingModel = modelMap.get(mName) || { name: mName, pairs: 0, revenue: 0 };
        existingModel.pairs += qty;
        existingModel.revenue += qty * (Number(item.price) || 0);
        modelMap.set(mName, existingModel);
      }
    }

    const topModels = Array.from(modelMap.values())
      .sort((a, b) => b.pairs - a.pairs)
      .slice(0, 10);

    const topClients = Array.from(clientMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8);

    const sizeEntries = Object.entries(sizeCounts).sort((a, b) => Number(a[0]) - Number(b[0]));
    const maxSizeCount = Math.max(1, ...sizeEntries.map(([, c]) => c));

    // UTM sources
    const utmMap = new Map<string, { source: string; total: number; approved: number }>();
    for (const u of users) {
      if (u.role === 'admin') continue;
      const src = u.utmSource
        ? u.utmCampaign
          ? `${u.utmSource} / ${u.utmCampaign}`
          : u.utmSource
        : 'Прямий перехід';
      const entry = utmMap.get(src) || { source: src, total: 0, approved: 0 };
      entry.total += 1;
      if (u.accessStatus === 'approved') entry.approved += 1;
      utmMap.set(src, entry);
    }
    const utmList = Array.from(utmMap.values()).sort((a, b) => b.total - a.total);

    const approvedClients = users.filter(
      (u) => u.role !== 'admin' && u.accessStatus === 'approved'
    ).length;

    return {
      ordersCount: validOrders.length,
      totalRevenue: Number(totalRevenue.toFixed(2)),
      totalPairs,
      avgOrder: Number(avgOrder.toFixed(0)),
      avgPairs: Number(avgPairs.toFixed(1)),
      approvedClients,
      sizeEntries,
      maxSizeCount,
      topModels,
      topClients,
      utmList,
    };
  }, [orders, users]);

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-zinc-950 text-white rounded-3xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-zinc-400 text-xs font-bold uppercase tracking-wider">
            <span>Виторг (без скасованих)</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black mt-2">
            ${stats.totalRevenue.toLocaleString('uk-UA')}
          </div>
          <div className="text-xs text-zinc-400 mt-1">{formatUAH(stats.totalRevenue)}</div>
        </div>

        <div className="bg-white border border-gray-100 rounded-3xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-gray-400 text-xs font-bold uppercase tracking-wider">
            <span>Продано пар</span>
            <Package className="w-4 h-4 text-gray-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-gray-900 mt-2">
            {stats.totalPairs}
          </div>
          <div className="text-xs text-gray-400 mt-1">
            у {stats.ordersCount} замовленнях
          </div>
        </div>

        <div className="bg-white border border-gray-100 rounded-3xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-gray-400 text-xs font-bold uppercase tracking-wider">
            <span>Середній чек</span>
            <BarChart3 className="w-4 h-4 text-gray-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-gray-900 mt-2">
            ${stats.avgOrder}
          </div>
          <div className="text-xs text-gray-400 mt-1">~{stats.avgPairs} пар / замовлення</div>
        </div>

        <div className="bg-white border border-gray-100 rounded-3xl p-5 shadow-sm">
          <div className="flex items-center justify-between text-gray-400 text-xs font-bold uppercase tracking-wider">
            <span>Активних партнерів</span>
            <Users className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-gray-900 mt-2">
            {stats.approvedClients}
          </div>
          <div className="text-xs text-gray-400 mt-1">всього клієнтів: {users.length}</div>
        </div>
      </div>

      {/* Size Demand Distribution */}
      <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
        <div>
          <h3 className="font-black text-base text-gray-900">Попит за розмірами (39–46)</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Показує, які розміри оптовики замовляють найчастіше — зручно для планування закупки та відшиву
          </p>
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 items-end pt-2">
          {stats.sizeEntries.map(([size, count]) => {
            const pct = Math.round((count / stats.maxSizeCount) * 100);
            const share = stats.totalPairs > 0 ? Math.round((count / stats.totalPairs) * 100) : 0;
            return (
              <div key={size} className="flex flex-col items-center gap-1.5">
                <span className="text-xs font-black text-gray-900">{count}</span>
                <div className="w-full h-28 bg-gray-100 rounded-xl flex items-end overflow-hidden p-1">
                  <div
                    className="w-full bg-zinc-900 rounded-lg transition-all duration-500"
                    style={{ height: `${Math.max(count > 0 ? 12 : 0, pct)}%` }}
                  />
                </div>
                <span className="text-xs font-extrabold text-gray-700">{size}</span>
                <span className="text-[10px] text-gray-400">{share}%</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Top Models */}
        <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-amber-500" />
            <h3 className="font-black text-base text-gray-900">Топ моделей за продажами</h3>
          </div>

          {stats.topModels.length === 0 ? (
            <p className="text-sm text-gray-400 py-6 text-center">Ще немає даних по замовленнях</p>
          ) : (
            <div className="space-y-2.5">
              {stats.topModels.map((m, idx) => {
                const maxPairs = stats.topModels[0].pairs || 1;
                const widthPct = Math.round((m.pairs / maxPairs) * 100);
                return (
                  <div key={m.name} className="space-y-1">
                    <div className="flex justify-between text-xs font-bold">
                      <span className="text-gray-900">
                        <span className="text-gray-400 mr-1.5">#{idx + 1}</span>
                        {m.name}
                      </span>
                      <span className="text-gray-700">
                        {m.pairs} пар • <span className="text-emerald-700">${m.revenue.toFixed(0)}</span>
                      </span>
                    </div>
                    <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Top Clients & UTM Sources */}
        <div className="space-y-6">
          <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
            <h3 className="font-black text-base text-gray-900">Найкращі оптові клієнти</h3>
            {stats.topClients.length === 0 ? (
              <p className="text-sm text-gray-400 py-4 text-center">Ще немає замовлень</p>
            ) : (
              <div className="divide-y divide-gray-100">
                {stats.topClients.map((c, idx) => (
                  <div key={c.phone + idx} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <div className="font-bold text-gray-900 truncate">{c.name}</div>
                      <div className="text-xs text-gray-400">
                        {c.phone} • {c.orders} зам. • {c.pairs} пар
                      </div>
                    </div>
                    <div className="font-black text-gray-900 shrink-0">${c.revenue.toFixed(0)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-indigo-600" />
              <h3 className="font-black text-base text-gray-900">Джерела заявок (UTM / Реклама)</h3>
            </div>
            <div className="space-y-2">
              {stats.utmList.map((u) => (
                <div
                  key={u.source}
                  className="flex items-center justify-between text-xs bg-gray-50 px-3.5 py-2.5 rounded-xl"
                >
                  <span className="font-bold text-gray-800">{u.source}</span>
                  <span className="text-gray-500">
                    Заявок: <strong className="text-gray-900">{u.total}</strong> • Схвалено:{' '}
                    <strong className="text-emerald-700">{u.approved}</strong>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
