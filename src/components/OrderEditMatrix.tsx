import React, { useMemo, useState } from 'react';
import { Save, X, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { db, doc, updateDoc } from '../firebase';
import { AVAILABLE_SIZES, type CartItem, type Order } from '../types';
import { useSettings } from '../context/SettingsContext';
import { calculateVolumeDiscount } from '../lib/pricing';

interface ModelDraft {
  key: string;
  productId: string;
  name: string;
  image: string;
  price: number;
  sizes: Record<string, number>;
}

interface OrderEditMatrixProps {
  order: Order;
  onClose: () => void;
}

export const OrderEditMatrix: React.FC<OrderEditMatrixProps> = ({ order, onClose }) => {
  const { settings, formatUAH } = useSettings();

  // Build editable per-model rows from order.items
  const initialModels = useMemo<ModelDraft[]>(() => {
    const map = new Map<string, ModelDraft>();
    for (const item of order.items || []) {
      const key = item.productId || item.name;
      if (!map.has(key)) {
        map.set(key, {
          key,
          productId: item.productId || key,
          name: item.name || 'Модель',
          image: item.image || '',
          price: Number(item.price) || 0,
          sizes: {},
        });
      }
      const row = map.get(key)!;
      const sz = String(item.size || '').trim();
      if (sz) {
        row.sizes[sz] = (row.sizes[sz] || 0) + (Number(item.quantity) || 0);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'uk'));
  }, [order.items]);

  const [models, setModels] = useState<ModelDraft[]>(initialModels);
  const [city, setCity] = useState(order.customer?.city || '');
  const [delivery, setDelivery] = useState(order.customer?.delivery || '');
  const [adminNote, setAdminNote] = useState(order.adminNote || '');
  const [saving, setSaving] = useState(false);

  const allSizes = useMemo(() => {
    const set = new Set<string>(AVAILABLE_SIZES);
    models.forEach((m) => Object.keys(m.sizes).forEach((s) => set.add(s)));
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [models]);

  const updateSizeQty = (modelKey: string, size: string, value: number) => {
    const clean = Math.max(0, Math.min(999, Math.floor(value || 0)));
    setModels((prev) =>
      prev.map((m) => {
        if (m.key !== modelKey) return m;
        const nextSizes = { ...m.sizes };
        if (clean === 0) delete nextSizes[size];
        else nextSizes[size] = clean;
        return { ...m, sizes: nextSizes };
      })
    );
  };

  const updateModelPrice = (modelKey: string, price: number) => {
    setModels((prev) =>
      prev.map((m) => (m.key === modelKey ? { ...m, price: Math.max(0, price || 0) } : m))
    );
  };

  const removeModel = (modelKey: string) => {
    setModels((prev) => prev.filter((m) => m.key !== modelKey));
  };

  const totals = useMemo(() => {
    let pairs = 0;
    let subtotal = 0;
    for (const m of models) {
      const rowPairs = (Object.values(m.sizes) as number[]).reduce((s, q) => s + (q || 0), 0);
      pairs += rowPairs;
      subtotal += rowPairs * m.price;
    }
    const vol = calculateVolumeDiscount(pairs, settings.volumeDiscounts);
    const total = Math.max(0, Number((subtotal - vol.totalSavings).toFixed(2)));
    return {
      pairs,
      subtotal: Number(subtotal.toFixed(2)),
      volumeDiscountTotal: vol.totalSavings,
      total,
    };
  }, [models, settings.volumeDiscounts]);

  const handleSave = async () => {
    if (!order.id) return;

    const nextItems: CartItem[] = [];
    for (const m of models) {
      for (const [size, qty] of Object.entries(m.sizes) as [string, number][]) {
        if (qty > 0) {
          nextItems.push({
            id: `${m.productId}-individual-${size}`,
            productId: m.productId,
            name: m.name,
            image: m.image,
            type: 'individual',
            size,
            quantity: qty,
            price: m.price,
          });
        }
      }
    }

    if (nextItems.length === 0 || totals.total <= 0) {
      toast.error('У замовленні має залишитися хоча б 1 пара. Якщо замовлення скасовано — змініть статус на «Скасовано».');
      return;
    }

    setSaving(true);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        items: nextItems,
        totalPairs: totals.pairs,
        subtotal: totals.subtotal,
        volumeDiscountTotal: totals.volumeDiscountTotal,
        total: totals.total,
        adminNote: adminNote.trim(),
        customer: {
          ...order.customer,
          city: city.trim() || order.customer.city,
          delivery: delivery.trim() || order.customer.delivery,
        },
      });
      toast.success('Замовлення оновлено');
      onClose();
    } catch (err) {
      console.error('Order edit save error:', err);
      toast.error('Помилка збереження змін у замовленні');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-amber-50/50 border-2 border-amber-300 rounded-2xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-black text-sm text-amber-950">
            Редагування замовлення {order.orderNumber ? `#${order.orderNumber}` : ''}
          </h4>
          <p className="text-xs text-amber-800">
            Змініть кількість пар (0 або порожньо = прибрати розмір). Сума перерахується автоматично.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-xl bg-white hover:bg-gray-100 text-gray-500 border border-gray-200"
          title="Закрити редагування"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Editable Matrix */}
      <div className="bg-white border border-gray-200 rounded-2xl overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-zinc-900 text-white text-[11px]">
              <th className="py-2.5 px-3 text-left font-bold min-w-[130px]">Модель</th>
              <th className="py-2.5 px-2 text-center font-bold w-16">Ціна ($)</th>
              {allSizes.map((sz) => (
                <th key={sz} className="py-2.5 px-1 text-center font-bold w-11">
                  {sz}
                </th>
              ))}
              <th className="py-2.5 px-2 text-center font-bold w-14">Разом</th>
              <th className="py-2.5 px-2 w-9" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {models.map((m) => {
              const rowPairs = (Object.values(m.sizes) as number[]).reduce((s, q) => s + (q || 0), 0);
              return (
                <tr key={m.key} className="hover:bg-gray-50">
                  <td className="py-2 px-3 font-bold text-gray-900 whitespace-nowrap">{m.name}</td>
                  <td className="py-2 px-1.5 text-center">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={m.price}
                      onChange={(e) => updateModelPrice(m.key, Number(e.target.value))}
                      className="w-14 h-8 text-center rounded-lg border border-gray-200 font-bold outline-none focus:border-black"
                    />
                  </td>
                  {allSizes.map((sz) => {
                    const val = m.sizes[sz] || 0;
                    return (
                      <td key={sz} className="py-1.5 px-1 text-center">
                        <input
                          type="number"
                          min={0}
                          max={999}
                          value={val === 0 ? '' : val}
                          placeholder="·"
                          onChange={(e) => updateSizeQty(m.key, sz, Number(e.target.value))}
                          className={`w-10 h-8 text-center rounded-lg border text-xs font-bold outline-none ${
                            val > 0
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                              : 'border-gray-200 bg-white focus:border-black'
                          }`}
                        />
                      </td>
                    );
                  })}
                  <td className="py-2 px-2 text-center font-black text-emerald-700">{rowPairs}</td>
                  <td className="py-2 px-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => removeModel(m.key)}
                      className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
                      title="Видалити всю модель із замовлення"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
            {models.length === 0 && (
              <tr>
                <td colSpan={allSizes.length + 4} className="py-6 text-center text-gray-400">
                  Усі моделі видалено
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Delivery & Admin Note */}
      <div className="grid sm:grid-cols-3 gap-2.5">
        <input
          type="text"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          placeholder="Місто"
          className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-medium outline-none focus:border-black"
        />
        <input
          type="text"
          value={delivery}
          onChange={(e) => setDelivery(e.target.value)}
          placeholder="Відділення пошти"
          className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-medium outline-none focus:border-black"
        />
        <input
          type="text"
          value={adminNote}
          onChange={(e) => setAdminNote(e.target.value)}
          placeholder="Примітка (напр. прибрано р.45 — немає)"
          className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-medium outline-none focus:border-black"
        />
      </div>

      {/* Summary & Save */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="text-xs text-gray-700">
          Новий підсумок: <strong className="text-gray-900">{totals.pairs} пар</strong> •{' '}
          <strong className="text-base text-zinc-950">${totals.total}</strong>{' '}
          <span className="text-gray-500">({formatUAH(totals.total)})</span>
          {totals.volumeDiscountTotal > 0 && (
            <span className="ml-1.5 text-emerald-700 font-bold">
              (знижка за обсяг -${totals.volumeDiscountTotal})
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white hover:bg-gray-100 border border-gray-200 text-xs font-bold text-gray-700"
          >
            Скасувати
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || totals.pairs === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Зберігаємо...' : 'Зберегти зміни'}
          </button>
        </div>
      </div>
    </div>
  );
};
