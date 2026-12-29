import React, { useMemo, useState } from 'react';
import { ClipboardCopy, Check } from 'lucide-react';
import { toast } from 'sonner';
import type { CartItem } from '../types';

const BASE_SIZES = ['40', '41', '42', '43', '44', '45', '46'];

interface OrderSizeMatrixProps {
  items: CartItem[];
  title?: string;
  compact?: boolean;
}

export const OrderSizeMatrix = ({
  items,
  title = 'Зведена таблиця по моделях',
  compact = false,
}: OrderSizeMatrixProps) => {
  const [includeHeaderAndFooter, setIncludeHeaderAndFooter] = useState(true);
  const [copied, setCopied] = useState(false);

  const { sizes, rows, colTotals, grandTotal } = useMemo(() => {
    const sizeSet = new Set<string>(BASE_SIZES);
    const modelMap = new Map<string, Record<string, number>>();

    items.forEach((item) => {
      const sizeKey = item.size ? String(item.size).trim() : 'Ростовка';
      sizeSet.add(sizeKey);

      const current = modelMap.get(item.name) || {};
      current[sizeKey] = (current[sizeKey] || 0) + item.quantity;
      modelMap.set(item.name, current);
    });

    const sortedSizes = Array.from(sizeSet).sort((a, b) => {
      const numA = Number(a);
      const numB = Number(b);
      if (!Number.isNaN(numA) && !Number.isNaN(numB)) return numA - numB;
      return a.localeCompare(b);
    });

    const sortedModels = Array.from(modelMap.entries())
      .sort(([a], [b]) => a.localeCompare(b, 'uk', { numeric: true }))
      .map(([name, sizeCounts]) => {
        const total = Object.values(sizeCounts).reduce((sum, qty) => sum + qty, 0);
        return { name, sizeCounts, total };
      });

    const totalsBySize: Record<string, number> = {};
    sortedSizes.forEach((s) => {
      totalsBySize[s] = sortedModels.reduce((sum, row) => sum + (row.sizeCounts[s] || 0), 0);
    });

    const totalAll = sortedModels.reduce((sum, row) => sum + row.total, 0);

    return {
      sizes: sortedSizes,
      rows: sortedModels,
      colTotals: totalsBySize,
      grandTotal: totalAll,
    };
  }, [items]);

  const handleCopyForSheets = async () => {
    const lines: string[] = [];

    if (includeHeaderAndFooter) {
      lines.push(['Модель', ...sizes, 'Разом'].join('\t'));
    }

    rows.forEach((row) => {
      const cells = sizes.map((s) => (row.sizeCounts[s] ? String(row.sizeCounts[s]) : ''));
      lines.push([row.name, ...cells, String(row.total)].join('\t'));
    });

    if (includeHeaderAndFooter) {
      const footerCells = sizes.map((s) => (colTotals[s] ? String(colTotals[s]) : ''));
      lines.push(['Всього', ...footerCells, String(grandTotal)].join('\t'));
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      toast.success('Таблицю скопійовано! Натисніть Ctrl+V в Excel або Google Таблицях');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Не вдалося скопіювати таблицю');
    }
  };

  if (rows.length === 0) return null;

  return (
    <div className={compact ? 'space-y-3' : 'bg-white border border-gray-200 rounded-3xl p-5 shadow-sm space-y-4'}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-sm sm:text-base text-gray-900">{title}</h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Моделей: <strong className="text-gray-900">{rows.length}</strong> • Всього пар:{' '}
            <strong className="text-emerald-700">{grandTotal}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopyForSheets}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors active:scale-95"
        >
          {copied ? <Check className="w-4 h-4" /> : <ClipboardCopy className="w-4 h-4" />}
          <span>{copied ? 'Скопійовано!' : 'Скопіювати для Excel / Google Таблиць'}</span>
        </button>
      </div>

      {/* Size Matrix Table */}
      <div className="overflow-x-auto pb-1">
        <table className="border-collapse text-sm mx-auto sm:mx-0">
          <thead>
            <tr>
              <th className="py-2 pr-4 text-right font-semibold text-gray-500 min-w-[110px]" />
              {sizes.map((size) => (
                <th
                  key={size}
                  className="py-2 px-2 text-center font-mono font-bold text-gray-800 w-12 sm:w-14"
                >
                  {size}
                </th>
              ))}
              {/* Visual spacer column */}
              <th className="w-3 sm:w-4" />
              <th className="py-2 px-3 text-center font-bold text-gray-800 w-16 sm:w-20">
                Разом
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name} className="hover:bg-gray-50/70 transition-colors">
                <td className="py-2 pr-4 text-right font-bold text-gray-900 whitespace-nowrap">
                  {row.name}
                </td>
                {sizes.map((size) => {
                  const qty = row.sizeCounts[size] || 0;
                  return (
                    <td
                      key={size}
                      className="border border-gray-700 text-center font-mono font-semibold text-gray-900 h-10 w-12 sm:w-14"
                    >
                      {qty > 0 ? qty : ''}
                    </td>
                  );
                })}
                <td className="w-3 sm:w-4" />
                <td className="border border-gray-700 text-center font-mono font-bold text-gray-900 bg-gray-50/60 h-10 w-16 sm:w-20">
                  {row.total}
                </td>
              </tr>
            ))}

            {/* Summary Row */}
            <tr className="bg-slate-100/80">
              <td className="py-2.5 pr-4 text-right font-bold text-gray-700 bg-white">
                Всього
              </td>
              {sizes.map((size) => {
                const total = colTotals[size] || 0;
                return (
                  <td
                    key={size}
                    className="border border-gray-700 border-t-2 text-center font-mono font-bold text-gray-900 h-10"
                  >
                    {total > 0 ? total : ''}
                  </td>
                );
              })}
              <td className="w-3 sm:w-4 border-t-2 border-gray-700 bg-slate-100/80" />
              <td className="border border-gray-700 border-t-2 text-center font-mono font-black text-emerald-700 h-10">
                {grandTotal}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Footer tip + checkbox */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gray-50 border border-gray-100 rounded-2xl px-4 py-2.5 text-xs text-gray-500">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
          <span>
            Таблиця готова до вставки: натисніть кнопку вище, виберіть комірку в Google Таблицях або Excel та натисніть{' '}
            <strong className="text-gray-800">Ctrl+V</strong>.
          </span>
        </div>

        <label className="inline-flex items-center gap-2 font-semibold text-gray-800 cursor-pointer select-none shrink-0">
          <input
            type="checkbox"
            checked={includeHeaderAndFooter}
            onChange={(e) => setIncludeHeaderAndFooter(e.target.checked)}
            className="w-4 h-4 rounded accent-blue-600 cursor-pointer"
          />
          <span>З шапкою та підсумком</span>
        </label>
      </div>
    </div>
  );
};
