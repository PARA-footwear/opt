import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  TrendingUp,
  Users,
  Package,
  Award,
  Megaphone,
  FileText,
  Printer,
  ChevronDown,
  Save,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import { AVAILABLE_SIZES, ORDER_STATUS_LABELS, type Order, type UserProfile } from '../../types';
import { useSettings } from '../../context/SettingsContext';
import { db, doc, setDoc, deleteField, normalizePhone } from '../../firebase';
import {
  openCommissionReportPrint,
  type MonthlyCommissionRow,
} from '../../lib/printTemplates';

export const AdminAnalyticsTab = ({
  orders,
  users,
}: {
  orders: Order[];
  users: UserProfile[];
}) => {
  const { settings, rate, formatUAH } = useSettings();
  const [commissionScope, setCommissionScope] = useState<'active' | 'shipped_completed'>('active');
  const [commissionDraft, setCommissionDraft] = useState<string>(
    String(settings.commissionPerPair ?? 2)
  );
  const [savingCommission, setSavingCommission] = useState(false);
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null);

  useEffect(() => {
    setCommissionDraft(String(settings.commissionPerPair ?? 2));
  }, [settings.commissionPerPair]);

  const commissionPerPair = Math.max(0, Number(settings.commissionPerPair ?? 2));

  const handleSaveCommissionRate = async () => {
    const val = Math.max(0, Number(commissionDraft.replace(',', '.')));
    if (isNaN(val)) {
      toast.error('Введіть коректну суму комісії');
      return;
    }
    setSavingCommission(true);
    try {
      await Promise.all([
        setDoc(doc(db, 'settings', 'admin'), { commissionPerPair: val }, { merge: true }),
        setDoc(doc(db, 'settings', 'store'), { commissionPerPair: deleteField() }, { merge: true }),
      ]);
      toast.success(`Ставку комісії оновлено: $${val.toFixed(2)} / пара`);
    } catch {
      toast.error('Помилка збереження ставки');
    } finally {
      setSavingCommission(false);
    }
  };

  // Monthly Commission Settlement Breakdown
  const commissionReport = useMemo(() => {
    const eligible = orders.filter((o) =>
      commissionScope === 'active'
        ? o.status !== 'cancelled'
        : o.status === 'shipped' || o.status === 'completed'
    );

    const monthMap = new Map<
      string,
      MonthlyCommissionRow & { orders: { order: Order; pairs: number; commission: number }[] }
    >();

    for (const o of eligible) {
      const dt = o.createdAt?.toDate ? o.createdAt.toDate() : new Date();
      const yyyy = dt.getFullYear();
      const mm = String(dt.getMonth() + 1).padStart(2, '0');
      const monthKey = `${yyyy}-${mm}`;
      const rawLabel = dt.toLocaleDateString('uk-UA', { month: 'long', year: 'numeric' });
      const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);

      const pairs =
        o.totalPairs || (o.items || []).reduce((acc, i) => acc + (Number(i.quantity) || 0), 0);
      const rev = Number(o.total) || 0;
      const comm = Number((pairs * commissionPerPair).toFixed(2));

      const entry = monthMap.get(monthKey) || {
        monthKey,
        label,
        ordersCount: 0,
        pairs: 0,
        revenue: 0,
        commissionUsd: 0,
        orders: [],
      };
      entry.ordersCount += 1;
      entry.pairs += pairs;
      entry.revenue = Number((entry.revenue + rev).toFixed(2));
      entry.commissionUsd = Number((entry.commissionUsd + comm).toFixed(2));
      entry.orders.push({ order: o, pairs, commission: comm });
      monthMap.set(monthKey, entry);
    }

    const rows = Array.from(monthMap.values()).sort((a, b) =>
      b.monthKey.localeCompare(a.monthKey)
    );

    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const currentMonth = rows.find((r) => r.monthKey === currentMonthKey) || null;

    const totalOrders = rows.reduce((s, r) => s + r.ordersCount, 0);
    const totalPairs = rows.reduce((s, r) => s + r.pairs, 0);
    const totalRevenue = Number(rows.reduce((s, r) => s + r.revenue, 0).toFixed(2));
    const totalCommission = Number(rows.reduce((s, r) => s + r.commissionUsd, 0).toFixed(2));

    return {
      rows,
      currentMonth,
      totalOrders,
      totalPairs,
      totalRevenue,
      totalCommission,
    };
  }, [orders, commissionScope, commissionPerPair]);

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
      {/* Official Commission Settlement Report (Admin Only) */}
      <section className="bg-white border border-zinc-200 rounded-3xl overflow-hidden shadow-sm">
        {/* Formal Header */}
        <div className="bg-zinc-950 text-white px-6 py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-zinc-400">
              <Lock className="w-3 h-3" />
              <span>Конфіденційно • Тільки для адміністратора</span>
            </div>
            <div className="flex items-center gap-2.5">
              <FileText className="w-5 h-5 text-emerald-400 shrink-0" />
              <h2 className="text-lg sm:text-xl font-black tracking-tight">
                Звіт про нарахування комісії
              </h2>
            </div>
            <p className="text-xs text-zinc-400">
              Щомісячний розрахунок винагороди за реалізовані оптові пари BRAXTON.OPT
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Inline adjustable commission rate */}
            <div className="flex items-center gap-1.5 bg-white/10 border border-white/15 rounded-xl px-3 py-1.5">
              <span className="text-[11px] font-semibold text-zinc-300">Ставка:</span>
              <span className="text-xs font-bold text-white">$</span>
              <input
                type="number"
                step="0.5"
                min={0}
                value={commissionDraft}
                onChange={(e) => setCommissionDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSaveCommissionRate()}
                className="w-12 bg-white/10 border border-white/20 rounded-lg px-1.5 py-0.5 text-center text-xs font-black text-white outline-none focus:border-emerald-400 tabular-nums"
              />
              <span className="text-[11px] text-zinc-300">/ пара</span>
              {Number(commissionDraft.replace(',', '.')) !== commissionPerPair && (
                <button
                  type="button"
                  disabled={savingCommission}
                  onClick={handleSaveCommissionRate}
                  className="ml-1 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[11px] font-black transition-colors disabled:opacity-50"
                >
                  <Save className="w-3 h-3" />
                  Ок
                </button>
              )}
            </div>

            {/* Print / PDF Statement */}
            <button
              type="button"
              onClick={() =>
                openCommissionReportPrint({
                  rows: commissionReport.rows,
                  commissionPerPair,
                  scopeLabel:
                    commissionScope === 'active'
                      ? 'Усі активні замовлення (без скасованих)'
                      : 'Тільки відправлені та виконані замовлення',
                  rate,
                  formatUAH,
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-zinc-100 text-zinc-950 text-xs font-bold transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Друк / PDF акт
            </button>
          </div>
        </div>

        {/* Summary KPI Strip + Scope Filter */}
        <div className="p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex bg-zinc-100 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setCommissionScope('active')}
                className={cn(
                  'px-3 py-1.5 rounded-lg transition-colors',
                  commissionScope === 'active'
                    ? 'bg-white text-zinc-950 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-900'
                )}
              >
                Всі активні (без скасованих)
              </button>
              <button
                type="button"
                onClick={() => setCommissionScope('shipped_completed')}
                className={cn(
                  'px-3 py-1.5 rounded-lg transition-colors',
                  commissionScope === 'shipped_completed'
                    ? 'bg-white text-zinc-950 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-900'
                )}
              >
                Тільки відправлені та виконані
              </button>
            </div>

            <div className="text-xs text-zinc-500 tabular-nums">
              Курс перерахунку: <strong className="text-zinc-800">{rate.toFixed(2)} грн/$</strong>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="border border-emerald-200 bg-emerald-50/60 rounded-2xl p-4 tabular-nums">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                Поточний місяць до виплати
              </div>
              <div className="text-2xl sm:text-3xl font-black text-emerald-950 mt-1">
                $
                {(commissionReport.currentMonth?.commissionUsd || 0).toLocaleString('uk-UA', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <div className="text-xs text-emerald-800/80 font-medium mt-1">
                {commissionReport.currentMonth?.pairs || 0} пар × ${commissionPerPair.toFixed(2)} •{' '}
                {formatUAH(commissionReport.currentMonth?.commissionUsd || 0)}
              </div>
            </div>

            <div className="border border-zinc-200 bg-zinc-50 rounded-2xl p-4 tabular-nums">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                Разом за весь період
              </div>
              <div className="text-2xl sm:text-3xl font-black text-zinc-950 mt-1">
                $
                {commissionReport.totalCommission.toLocaleString('uk-UA', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <div className="text-xs text-zinc-500 font-medium mt-1">
                {commissionReport.totalPairs} пар • {formatUAH(commissionReport.totalCommission)}
              </div>
            </div>

            <div className="border border-zinc-200 bg-white rounded-2xl p-4 tabular-nums">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                Діюча ставка та обсяг
              </div>
              <div className="text-2xl sm:text-3xl font-black text-zinc-950 mt-1">
                ${commissionPerPair.toFixed(2)}
                <span className="text-sm font-semibold text-zinc-400"> / пара</span>
              </div>
              <div className="text-xs text-zinc-500 font-medium mt-1">
                {commissionReport.totalOrders} замовлень • оборот $
                {commissionReport.totalRevenue.toLocaleString('uk-UA')}
              </div>
            </div>
          </div>

          {/* Monthly Accounting Table */}
          {commissionReport.rows.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-400 border border-dashed border-zinc-200 rounded-2xl">
              Немає замовлень для розрахунку комісії за обраним фільтром
            </div>
          ) : (
            <div className="border border-zinc-200 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-zinc-100 text-zinc-600 uppercase tracking-wider text-[10px] font-bold border-b border-zinc-200">
                      <th className="py-3 px-4 text-left">Місяць</th>
                      <th className="py-3 px-3 text-right">Замовлень</th>
                      <th className="py-3 px-3 text-right">Пар</th>
                      <th className="py-3 px-3 text-right">Оборот ($)</th>
                      <th className="py-3 px-3 text-right">Ставка</th>
                      <th className="py-3 px-4 text-right">Комісія ($)</th>
                      <th className="py-3 px-4 text-right">Еквівалент (грн)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200">
                    {commissionReport.rows.map((row) => {
                      const isExpanded = expandedMonth === row.monthKey;
                      return (
                        <React.Fragment key={row.monthKey}>
                          <tr
                            onClick={() =>
                              setExpandedMonth(isExpanded ? null : row.monthKey)
                            }
                            className="hover:bg-zinc-50 cursor-pointer transition-colors"
                          >
                            <td className="py-3 px-4 font-bold text-zinc-900 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5">
                                <ChevronDown
                                  className={cn(
                                    'w-3.5 h-3.5 text-zinc-400 transition-transform',
                                    isExpanded && 'rotate-180 text-zinc-900'
                                  )}
                                />
                                {row.label}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right text-zinc-700 font-medium">
                              {row.ordersCount}
                            </td>
                            <td className="py-3 px-3 text-right font-bold text-zinc-900">
                              {row.pairs}
                            </td>
                            <td className="py-3 px-3 text-right text-zinc-600">
                              ${row.revenue.toLocaleString('uk-UA')}
                            </td>
                            <td className="py-3 px-3 text-right text-zinc-500">
                              ${commissionPerPair.toFixed(2)}
                            </td>
                            <td className="py-3 px-4 text-right font-black text-emerald-700 text-sm">
                              $
                              {row.commissionUsd.toLocaleString('uk-UA', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </td>
                            <td className="py-3 px-4 text-right text-zinc-500 font-medium">
                              {formatUAH(row.commissionUsd)}
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr>
                              <td colSpan={7} className="bg-zinc-50/80 px-4 py-3">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                                  Деталізація замовлень за {row.label}
                                </div>
                                <div className="divide-y divide-zinc-200/70 border border-zinc-200 rounded-xl bg-white overflow-hidden">
                                  {row.orders.map(({ order, pairs, commission }) => {
                                    const dtStr = order.createdAt?.toDate
                                      ? order.createdAt.toDate().toLocaleDateString('uk-UA')
                                      : '';
                                    return (
                                      <div
                                        key={order.id}
                                        className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                                      >
                                        <div className="flex items-center gap-2.5">
                                          <span className="font-bold text-zinc-900">
                                            {order.orderNumber ? `#${order.orderNumber}` : 'Замовлення'}
                                          </span>
                                          <span className="text-zinc-400">{dtStr}</span>
                                          <span className="text-zinc-700 font-medium">
                                            {order.customer?.name}
                                          </span>
                                          <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 text-[10px] font-bold">
                                            {ORDER_STATUS_LABELS[order.status] || order.status}
                                          </span>
                                        </div>
                                        <div className="flex items-center gap-4">
                                          <span className="text-zinc-500">{pairs} пар</span>
                                          <span className="font-black text-emerald-700">
                                            +${commission.toFixed(2)}
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-zinc-900 text-white font-bold">
                      <td className="py-3 px-4 uppercase tracking-wider text-[11px]">Разом</td>
                      <td className="py-3 px-3 text-right">{commissionReport.totalOrders}</td>
                      <td className="py-3 px-3 text-right">{commissionReport.totalPairs}</td>
                      <td className="py-3 px-3 text-right">
                        ${commissionReport.totalRevenue.toLocaleString('uk-UA')}
                      </td>
                      <td className="py-3 px-3 text-right text-zinc-400">
                        ${commissionPerPair.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-black text-emerald-400 text-sm">
                        $
                        {commissionReport.totalCommission.toLocaleString('uk-UA', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td className="py-3 px-4 text-right text-zinc-300">
                        {formatUAH(commissionReport.totalCommission)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>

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
          <div className="text-xs text-gray-400 mt-1">
            всього клієнтів: {users.filter((u) => u.role !== 'admin').length}
          </div>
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
