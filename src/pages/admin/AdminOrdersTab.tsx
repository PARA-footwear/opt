import React, { useMemo, useState } from 'react';
import { Copy, Search, Truck, Trash2, Check, Package, Table2, Printer, Send, MessageCircle, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import { db, doc, updateDoc, deleteDoc } from '../../firebase';
import { ORDER_STATUS_LABELS, type Order, type OrderStatus } from '../../types';
import { useCurrency } from '../../context/SettingsContext';
import { formatOrderForClipboard } from '../../services/telegram';
import { OrderSizeMatrix } from '../../components/OrderSizeMatrix';
import { OrderEditMatrix } from '../../components/OrderEditMatrix';
import { openWarehousePickingSheet } from '../../lib/printTemplates';

const STATUS_STYLE: Record<OrderStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-blue-100 text-blue-800',
  shipped: 'bg-purple-100 text-purple-800',
  completed: 'bg-green-100 text-green-800',
  cancelled: 'bg-red-100 text-red-700',
};

const ALL_STATUSES: OrderStatus[] = ['pending', 'confirmed', 'shipped', 'completed', 'cancelled'];

export const AdminOrdersTab = ({ orders }: { orders: Order[] }) => {
  const { formatUAH } = useCurrency();
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showCombinedMatrix, setShowCombinedMatrix] = useState(false);
  const [ttnDrafts, setTtnDrafts] = useState<Record<string, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (o.orderNumber || '').toLowerCase().includes(q) ||
        (o.customer?.name || '').toLowerCase().includes(q) ||
        (o.customer?.phone || '').toLowerCase().includes(q) ||
        (o.customer?.city || '').toLowerCase().includes(q) ||
        (o.ttn || '').toLowerCase().includes(q)
      );
    });
  }, [orders, statusFilter, searchTerm]);

  const combinedItems = useMemo(
    () => filtered.flatMap((o) => o.items || []),
    [filtered]
  );

  const handleStatusChange = async (orderId: string, status: OrderStatus) => {
    try {
      await updateDoc(doc(db, 'orders', orderId), { status });
      toast.success(`Статус: ${ORDER_STATUS_LABELS[status]}`);
    } catch {
      toast.error('Помилка оновлення статусу');
    }
  };

  const handleSaveTtn = async (order: Order) => {
    if (!order.id) return;
    const ttn = (ttnDrafts[order.id] ?? order.ttn ?? '').trim();
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        ttn,
        ...(ttn && (order.status === 'pending' || order.status === 'confirmed')
          ? { status: 'shipped' }
          : {}),
      });
      setTtnDrafts((prev) => {
        const next = { ...prev };
        delete next[order.id!];
        return next;
      });
      toast.success('ТТН збережено');
    } catch {
      toast.error('Помилка збереження ТТН');
    }
  };

  const handleDelete = async (orderId: string) => {
    try {
      await deleteDoc(doc(db, 'orders', orderId));
      toast.success('Замовлення видалено');
      setConfirmDeleteId(null);
    } catch {
      toast.error('Помилка видалення');
    }
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="bg-white p-4 border border-gray-100 rounded-3xl shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Пошук за №, клієнтом, телефоном, ТТН..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
            />
          </div>

          {filtered.length > 1 && (
            <button
              type="button"
              onClick={() => setShowCombinedMatrix((v) => !v)}
              className={cn(
                'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap',
                showCombinedMatrix
                  ? 'bg-emerald-600 text-white'
                  : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              )}
            >
              <Table2 className="w-4 h-4" />
              <span>
                {showCombinedMatrix
                  ? 'Сховати загальну зведену'
                  : `Загальна зведена (${filtered.length} зам.)`}
              </span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setStatusFilter('all')}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap',
              statusFilter === 'all' ? 'bg-black text-white' : 'bg-gray-100 text-gray-600'
            )}
          >
            Всі ({orders.length})
          </button>
          {ALL_STATUSES.map((st) => {
            const count = orders.filter((o) => o.status === st).length;
            return (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap',
                  statusFilter === st ? 'bg-black text-white' : 'bg-gray-100 text-gray-600'
                )}
              >
                {ORDER_STATUS_LABELS[st]} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Combined summary matrix across filtered orders */}
      {showCombinedMatrix && filtered.length > 0 && (
        <OrderSizeMatrix
          items={combinedItems}
          title={`Загальна зведена таблиця (${filtered.length} замовлень)`}
        />
      )}

      {/* Orders List */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-gray-100 rounded-3xl p-14 text-center text-gray-400">
          <Package className="w-10 h-10 mx-auto mb-3 text-gray-300" />
          Замовлень не знайдено
        </div>
      ) : (
        <div className="space-y-5">
          {filtered.map((order) => {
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
            const currentTtn = ttnDrafts[order.id || ''] ?? order.ttn ?? '';

            return (
              <div
                key={order.id}
                className="bg-white border border-gray-100 rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 shadow-sm space-y-4 sm:space-y-5 min-w-0"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-gray-100">
                  <div>
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="font-black text-base text-gray-900">
                        {order.orderNumber ? `#${order.orderNumber}` : `Замовлення`}
                      </span>
                      <select
                        value={order.status}
                        onChange={(e) =>
                          order.id && handleStatusChange(order.id, e.target.value as OrderStatus)
                        }
                        className={cn(
                          'px-3 py-1 rounded-full text-xs font-bold outline-none cursor-pointer',
                          STATUS_STYLE[order.status] || 'bg-gray-100 text-gray-700'
                        )}
                      >
                        {ALL_STATUSES.map((st) => (
                          <option key={st} value={st} className="bg-white text-black">
                            {ORDER_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                      <span className="text-xs text-gray-400">{dateStr}</span>
                    </div>

                    <div className="mt-2 text-sm text-gray-700 space-y-0.5">
                      <p className="font-bold">
                        {order.customer.name} •{' '}
                        <a href={`tel:${order.customer.phone}`} className="underline">
                          {order.customer.phone}
                        </a>
                      </p>
                      <p className="text-xs text-gray-500">
                        {order.customer.city}, {order.customer.delivery}
                      </p>
                      {order.customer.comment && (
                        <p className="text-xs text-amber-800 bg-amber-50 px-2.5 py-1 rounded-lg inline-block mt-1">
                          Коментар: {order.customer.comment}
                        </p>
                      )}
                      {order.adminNote && (
                        <p className="text-xs text-indigo-800 bg-indigo-50 px-2.5 py-1 rounded-lg inline-block mt-1 ml-1">
                          Примітка: {order.adminNote}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-xl font-black text-gray-900">${order.total}</div>
                    <div className="text-xs text-gray-400">
                      {formatUAH(order.total)} • {totalPairs} пар
                    </div>
                  </div>
                </div>

                {/* Size Matrix Table or Inline Editor */}
                {editingOrderId === order.id ? (
                  <OrderEditMatrix
                    order={order}
                    onClose={() => setEditingOrderId(null)}
                  />
                ) : (
                  <OrderSizeMatrix
                    items={order.items}
                    title="Зведена таблиця по моделях"
                    compact
                  />
                )}

                {/* TTN & Actions */}
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 pt-3 border-t border-gray-100">
                  <div className="flex items-center gap-2 w-full sm:flex-1 sm:min-w-[220px] sm:max-w-md min-w-0">
                    <Truck className="w-4 h-4 text-gray-400 shrink-0" />
                    <input
                      type="text"
                      value={currentTtn}
                      onChange={(e) =>
                        order.id &&
                        setTtnDrafts((prev) => ({ ...prev, [order.id!]: e.target.value }))
                      }
                      placeholder="Номер ТТН Нової Пошти"
                      className="flex-1 min-w-0 px-3 py-2 sm:py-1.5 rounded-xl border border-gray-200 focus:border-black outline-none text-xs font-medium"
                    />
                    <button
                      onClick={() => handleSaveTtn(order)}
                      className="px-3.5 py-2 sm:py-1.5 bg-black text-white rounded-xl text-xs font-bold hover:bg-gray-800 transition-colors shrink-0"
                    >
                      Зберегти
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingOrderId((prev) => (prev === order.id ? null : order.id || null))
                      }
                      className={cn(
                        'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors',
                        editingOrderId === order.id
                          ? 'bg-amber-500 text-white'
                          : 'bg-amber-50 hover:bg-amber-100 text-amber-900'
                      )}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      {editingOrderId === order.id ? 'Закрити редактор' : 'Редагувати'}
                    </button>

                    <button
                      type="button"
                      onClick={() => openWarehousePickingSheet(order, formatUAH)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded-xl text-xs font-bold transition-colors"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Лист збірки
                    </button>

                    {(() => {
                      const digits = (order.customer?.phone || '').replace(/\D/g, '');
                      const normPhone = digits.length === 10 && digits.startsWith('0') ? `38${digits}` : digits;
                      const ttnVal = (ttnDrafts[order.id || ''] ?? order.ttn ?? '').trim();
                      const clientMsg = ttnVal
                        ? `Добрий день! Ваше замовлення ${order.orderNumber ? `#${order.orderNumber} ` : ''}відправлено.\nТТН Нової Пошти: ${ttnVal}\nСума: $${order.total} (${formatUAH(order.total)}). Дякуємо за співпрацю!`
                        : `Добрий день! Ваше замовлення ${order.orderNumber ? `#${order.orderNumber} ` : ''}прийнято в роботу (${totalPairs} пар, $${order.total} / ${formatUAH(order.total)}).`;
                      return (
                        <>
                          {normPhone && (
                            <a
                              href={`https://t.me/+${normPhone}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                navigator.clipboard.writeText(clientMsg).catch(() => {});
                                toast.success('Текст для клієнта скопійовано — вставте в Telegram');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#229ED9]/10 hover:bg-[#229ED9]/20 text-[#229ED9] rounded-xl text-xs font-bold transition-colors"
                              title="Відкрити Telegram клієнта (текст скопіюється в буфер)"
                            >
                              <Send className="w-3.5 h-3.5" />
                              TG
                            </a>
                          )}
                          {normPhone && (
                            <a
                              href={`viber://chat?number=%2B${normPhone}`}
                              onClick={() => {
                                navigator.clipboard.writeText(clientMsg).catch(() => {});
                                toast.success('Текст для клієнта скопійовано — вставте у Viber');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#7360F2]/10 hover:bg-[#7360F2]/20 text-[#7360F2] rounded-xl text-xs font-bold transition-colors"
                              title="Відкрити Viber клієнта (текст скопіюється в буфер)"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              Viber
                            </a>
                          )}
                        </>
                      );
                    })()}

                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(
                          formatOrderForClipboard({
                            orderNumber: order.orderNumber,
                            customer: order.customer,
                            items: order.items,
                            total: order.total,
                            totalPairs,
                            ttn: order.ttn,
                          })
                        );
                        toast.success('Текст замовлення скопійовано');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 rounded-xl text-xs font-bold text-gray-700"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Текст
                    </button>

                    {order.id && confirmDeleteId === order.id ? (
                      <div className="flex items-center gap-1 bg-red-50 px-2 py-1 rounded-xl">
                        <button
                          onClick={() => handleDelete(order.id!)}
                          className="p-1 bg-red-500 text-white rounded-lg"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 text-[10px] font-bold text-gray-500"
                        >
                          Ні
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => order.id && setConfirmDeleteId(order.id)}
                        className="p-1.5 hover:bg-red-50 text-gray-400 hover:text-red-500 rounded-xl"
                        title="Видалити замовлення"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
