import React, { useEffect, useMemo, useState } from 'react';
import { FileDown, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn, pluralUk } from '@/src/lib/utils';
import type { Product } from '../../types';
import { useSettings } from '../../context/SettingsContext';
import { openPrintablePriceList } from '../../lib/printTemplates';
import { openLookbookPdf } from '../../lib/lookbookTemplate';

interface AdminPdfExportModalProps {
  products: Product[];
  initialCategory?: string;
  onClose: () => void;
}

export const AdminPdfExportModal: React.FC<AdminPdfExportModalProps> = ({
  products,
  initialCategory = 'Всі',
  onClose,
}) => {
  const { settings, rate, categories, seasons } = useSettings();
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory);
  const [selectedSeason, setSelectedSeason] = useState<string>('');
  const [pdfMode, setPdfMode] = useState<'lookbook' | 'photos' | 'table'>('lookbook');
  const [lookbookPhotos, setLookbookPhotos] = useState<3 | 0>(3);
  const [partIndex, setPartIndex] = useState<number>(0); // 0 = all, 1..N = chunk of 40 models
  const [pdfHidePrices, setPdfHidePrices] = useState<boolean>(false);
  const [pdfMarkup, setPdfMarkup] = useState<number>(0);

  const CHUNK_SIZE = 40;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  const matchedProducts = useMemo(() => {
    return products
      .filter((p) => {
        if (!p.inStock) return false;
        if (selectedCategory !== 'Всі' && p.category !== selectedCategory) return false;
        if (selectedSeason && p.season !== selectedSeason) return false;
        return true;
      })
      .sort((a, b) => {
        const aIsHit = a.badge === 'hit';
        const bIsHit = b.badge === 'hit';
        if (aIsHit !== bIsHit) return aIsHit ? -1 : 1;
        if (aIsHit && bIsHit) {
          const ao = typeof a.sortOrder === 'number' ? a.sortOrder : 999999;
          const bo = typeof b.sortOrder === 'number' ? b.sortOrder : 999999;
          if (ao !== bo) return ao - bo;
        }
        const aBottom = Boolean(a.pushedToBottom);
        const bBottom = Boolean(b.pushedToBottom);
        if (aBottom !== bBottom) return aBottom ? 1 : -1;
        return a.name.localeCompare(b.name, 'uk', { numeric: true });
      });
  }, [products, selectedCategory, selectedSeason]);

  const totalParts = Math.ceil(matchedProducts.length / CHUNK_SIZE);

  // Reset part selection when filters change
  useEffect(() => {
    setPartIndex(matchedProducts.length > CHUNK_SIZE ? 1 : 0);
  }, [selectedCategory, selectedSeason, matchedProducts.length]);

  const exportList = useMemo(() => {
    if (pdfMode !== 'lookbook' || partIndex === 0 || matchedProducts.length <= CHUNK_SIZE) {
      return matchedProducts;
    }
    const start = (partIndex - 1) * CHUNK_SIZE;
    return matchedProducts.slice(start, start + CHUNK_SIZE);
  }, [matchedProducts, pdfMode, partIndex]);

  const handleExport = () => {
    if (exportList.length === 0) {
      toast.error('Немає моделей у наявності за обраними фільтрами');
      return;
    }

    const partLabel =
      pdfMode === 'lookbook' && partIndex > 0 && totalParts > 1
        ? `Частина ${partIndex} з ${totalParts}`
        : undefined;

    const opened =
      pdfMode === 'lookbook'
        ? openLookbookPdf({
            products: exportList,
            rate,
            showPrices: true,
            hidePrices: pdfHidePrices,
            markupPercent: pdfMarkup,
            collectionTitle: selectedCategory === 'Всі' ? undefined : selectedCategory,
            seasonLabel: selectedSeason || undefined,
            partLabel,
            maxExtraPhotos: lookbookPhotos,
            siteUrl: `${window.location.origin}${window.location.pathname}`,
            contacts: {
              phone: settings.managerPhone,
              telegram: settings.managerTelegram,
              viber: settings.managerViber,
              wholesaleNotice: settings.wholesaleNotice,
            },
          })
        : openPrintablePriceList({
            products: matchedProducts,
            rate,
            showPrices: !pdfHidePrices,
            markupPercent: pdfMarkup,
            mode: pdfMode,
            title:
              selectedCategory === 'Всі'
                ? 'BRAXTON.OPT — Оптовий каталог'
                : `BRAXTON.OPT — ${selectedCategory}`,
          });

    if (!opened) {
      toast.error('Браузер заблокував спливаюче вікно. Дозвольте спливаючі вікна для збереження PDF.');
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-black text-lg text-gray-900">Експорт PDF / Lookbook</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-gray-100 text-gray-400"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-gray-500 leading-relaxed">
          У PDF потрапить{' '}
          <strong className="text-gray-900">
            {matchedProducts.length}{' '}
            {pluralUk(matchedProducts.length, ['модель', 'моделі', 'моделей'])}
          </strong>{' '}
          у наявності (хіти йдуть першими).
        </p>

        {/* Category & Season filters */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
              Категорія
            </label>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:border-black outline-none text-xs font-bold bg-white"
            >
              <option value="Всі">Всі категорії</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
              Сезон
            </label>
            <select
              value={selectedSeason}
              onChange={(e) => setSelectedSeason(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:border-black outline-none text-xs font-bold bg-white"
            >
              <option value="">Всі сезони</option>
              {seasons.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Format */}
        <div className="space-y-1.5">
          <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
            Формат PDF
          </label>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setPdfMode('lookbook')}
              className={cn(
                'w-full p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2',
                pdfMode === 'lookbook'
                  ? 'bg-zinc-950 border-zinc-950 text-white'
                  : 'bg-white border-gray-200 text-gray-700 hover:border-gray-400'
              )}
            >
              <div>
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <span>Брендовий Lookbook</span>
                  <span
                    className={cn(
                      'text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full font-extrabold',
                      pdfMode === 'lookbook'
                        ? 'bg-emerald-500 text-white'
                        : 'bg-emerald-100 text-emerald-800'
                    )}
                  >
                    Журнал
                  </span>
                </div>
                <div
                  className={cn(
                    'text-[10px] mt-0.5',
                    pdfMode === 'lookbook' ? 'text-gray-300' : 'text-gray-400'
                  )}
                >
                  Обкладинка • 2 моделі/стор. з кількома ракурсами • Контакти та QR
                </div>
              </div>
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPdfMode('photos')}
                className={cn(
                  'p-2.5 rounded-xl border text-left transition-all',
                  pdfMode === 'photos'
                    ? 'bg-zinc-950 border-zinc-950 text-white'
                    : 'bg-white border-gray-200 text-gray-700 hover:border-gray-400'
                )}
              >
                <div className="text-xs font-bold">Каталог з фото</div>
                <div
                  className={cn(
                    'text-[10px] mt-0.5',
                    pdfMode === 'photos' ? 'text-gray-300' : 'text-gray-400'
                  )}
                >
                  Компактно • 12 на стор.
                </div>
              </button>
              <button
                type="button"
                onClick={() => setPdfMode('table')}
                className={cn(
                  'p-2.5 rounded-xl border text-left transition-all',
                  pdfMode === 'table'
                    ? 'bg-zinc-950 border-zinc-950 text-white'
                    : 'bg-white border-gray-200 text-gray-700 hover:border-gray-400'
                )}
              >
                <div className="text-xs font-bold">Таблиця (без фото)</div>
                <div
                  className={cn(
                    'text-[10px] mt-0.5',
                    pdfMode === 'table' ? 'text-gray-300' : 'text-gray-400'
                  )}
                >
                  Миттєво • легкий файл
                </div>
              </button>
            </div>
          </div>

          {pdfMode === 'lookbook' && (
            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLookbookPhotos(3)}
                  className={cn(
                    'px-2.5 py-2 rounded-xl border text-left transition-all',
                    lookbookPhotos === 3
                      ? 'bg-zinc-900 border-zinc-900 text-white'
                      : 'bg-gray-50 border-gray-200 text-gray-700 hover:border-gray-400'
                  )}
                >
                  <div className="text-[11px] font-bold">4 ракурси / модель</div>
                  <div className={cn('text-[9px]', lookbookPhotos === 3 ? 'text-gray-300' : 'text-gray-400')}>
                    Головне + 3 дод. фото
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setLookbookPhotos(0)}
                  className={cn(
                    'px-2.5 py-2 rounded-xl border text-left transition-all',
                    lookbookPhotos === 0
                      ? 'bg-zinc-900 border-zinc-900 text-white'
                      : 'bg-gray-50 border-gray-200 text-gray-700 hover:border-gray-400'
                  )}
                >
                  <div className="text-[11px] font-bold">1 фото / модель</div>
                  <div className={cn('text-[9px]', lookbookPhotos === 0 ? 'text-gray-300' : 'text-gray-400')}>
                    У 3× швидше та легше
                  </div>
                </button>
              </div>

              {matchedProducts.length > CHUNK_SIZE && (
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                    Розбиття на частини (щоб PDF зберігався за секунди)
                  </label>
                  <select
                    value={partIndex}
                    onChange={(e) => setPartIndex(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-amber-50/70 text-amber-950 focus:border-black outline-none text-xs font-bold"
                  >
                    {Array.from({ length: totalParts }, (_, i) => {
                      const pNum = i + 1;
                      const from = i * CHUNK_SIZE + 1;
                      const to = Math.min(matchedProducts.length, pNum * CHUNK_SIZE);
                      const pages = Math.ceil((to - from + 1) / 2) + 2;
                      return (
                        <option key={pNum} value={pNum}>
                          Частина {pNum} з {totalParts} (моделі {from}–{to} • {pages} стор.)
                        </option>
                      );
                    })}
                    <option value={0}>
                      Усі {matchedProducts.length} моделей одразу (≈ {Math.ceil(matchedProducts.length / 2) + 2} стор. — довше)
                    </option>
                  </select>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 leading-snug">
          <strong>Важливо:</strong> у вікні друку оберіть{' '}
          <strong>«Зберегти як PDF» (Save as PDF)</strong> — не використовуйте{' '}
          <em>Microsoft Print to PDF</em>, бо він не справляється з великими каталогами.
        </div>

        {/* Hide prices */}
        <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-gray-50 border border-gray-200 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={pdfHidePrices}
            onChange={(e) => setPdfHidePrices(e.target.checked)}
            className="w-4 h-4 rounded accent-zinc-950"
          />
          <div>
            <div className="text-xs font-bold text-gray-800">Приховати ціни</div>
            <div className="text-[10px] text-gray-500">
              Вітринний лукбук для розсилки без оптових цін
            </div>
          </div>
        </label>

        {!pdfHidePrices && (
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
              Додати націнку до цін (%, 0 = оптові ціни)
            </label>
            <input
              type="number"
              min={0}
              max={300}
              value={pdfMarkup}
              onChange={(e) => setPdfMarkup(Math.max(0, Number(e.target.value)))}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm font-bold"
            />
          </div>
        )}

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-sm font-bold text-gray-700"
          >
            Скасувати
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={matchedProducts.length === 0}
            className="flex-1 py-3 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:bg-gray-300 text-sm font-bold text-white inline-flex items-center justify-center gap-1.5"
          >
            <FileDown className="w-4 h-4" />
            Відкрити PDF
          </button>
        </div>
      </div>
    </div>
  );
};
