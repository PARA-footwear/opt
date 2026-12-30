import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import {
  Search,
  Lock,
  Clock,
  Send,
  MessageCircle,
  X,
  LayoutGrid,
  Table2,
  FileDown,
  Truck,
  ShieldCheck,
  Layers,
  SlidersHorizontal,
} from 'lucide-react';
import { cn, pluralUk } from '@/src/lib/utils';
import { toast } from 'sonner';
import {
  db,
  collection,
  onSnapshot,
  query,
  orderBy,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  type CartItem,
  type Product,
  type ProductBadge,
} from '../types';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { ProductCard } from '../components/ProductCard';
import { ProductModal } from '../components/ProductModal';
import { QuickOrderTable } from '../components/QuickOrderTable';
import { openPrintablePriceList } from '../lib/printTemplates';
import { openLookbookPdf } from '../lib/lookbookTemplate';
import { getEffectivePrice } from '../lib/pricing';

const AdminQuickEditModal = lazy(() =>
  import('../components/AdminQuickEditModal').then((m) => ({ default: m.AdminQuickEditModal }))
);

export const Catalog = ({
  onAddToCart,
  cartItems,
}: {
  onAddToCart: (item: CartItem) => void;
  cartItems: CartItem[];
}) => {
  const {
    user,
    canViewPrices,
    isAccessExpired,
    loading: authLoading,
    vipDiscount,
    openAccessModal,
  } = useAuth();
  const {
    settings,
    rate,
    categories,
    seasons,
    materials,
    colors,
    linings,
    getTelegramUrl,
    getViberUrl,
  } = useSettings();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const pushedProductHistoryRef = useRef(false);

  const [rawProducts, setRawProducts] = useState<Product[]>([]);
  const [priceMap, setPriceMap] = useState<Record<string, number>>({});
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [quickEditProductId, setQuickEditProductId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState<string>('Всі');
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [seasonFilter, setSeasonFilter] = useState('');
  const [materialFilter, setMaterialFilter] = useState('');
  const [colorFilter, setColorFilter] = useState('');
  const [liningFilter, setLiningFilter] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'price-asc' | 'price-desc'>('name');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfMarkup, setPdfMarkup] = useState<number>(0);
  const [pdfMode, setPdfMode] = useState<'lookbook' | 'photos' | 'table'>('lookbook');
  const [pdfHidePrices, setPdfHidePrices] = useState<boolean>(false);

  // Handle ?invite=CODE in URL (wait for auth to finish so approved users don't see a flash)
  useEffect(() => {
    if (authLoading) return;
    const invite = searchParams.get('invite');
    if (invite && !canViewPrices) {
      openAccessModal('register', invite);
      const next = new URLSearchParams(searchParams);
      next.delete('invite');
      setSearchParams(next, { replace: true });
    }
  }, [authLoading, searchParams, canViewPrices, openAccessModal, setSearchParams]);

  // Escape & body scroll lock for PDF export modal
  useEffect(() => {
    if (!pdfModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPdfModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [pdfModalOpen]);

  // Sync modal with ?product=ID so phone Back gesture / browser Back closes the modal cleanly
  useEffect(() => {
    const productIdParam = searchParams.get('product');
    if (!productIdParam) {
      pushedProductHistoryRef.current = false;
      setSelectedProductId(null);
      return;
    }
    if (rawProducts.some((p) => p.id === productIdParam)) {
      setSelectedProductId(productIdParam);
    }
  }, [searchParams, rawProducts]);

  // Load public catalog
  useEffect(() => {
    const q = query(collection(db, 'products'), orderBy('name'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const productsData = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            name: data.name || '',
            category: data.category || '',
            inStock: data.inStock !== false,
            sizes: Array.isArray(data.sizes) ? data.sizes : [],
            sizeChart:
              data.sizeChart && typeof data.sizeChart === 'object' ? data.sizeChart : undefined,
            lastName: data.lastName || '',
            images: Array.isArray(data.images) ? data.images : [],
            description: data.description || '',
            badge: (data.badge as ProductBadge) || 'none',
            sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : undefined,
            pushedToBottom: Boolean(data.pushedToBottom),
            season: data.season || '',
            material: data.material || '',
            sole: data.sole || '',
            color: data.color || '',
            lining: data.lining || '',
            legacyPrice: typeof data.price === 'number' ? data.price : undefined,
          } as Product;
        });
        setRawProducts(productsData);
        setLoading(false);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'products');
        } catch {}
        setLoading(false);
      }
    );
    return unsubscribe;
  }, []);

  // Load protected prices ONLY when user is approved or admin
  useEffect(() => {
    if (!canViewPrices) {
      setPriceMap({});
      return;
    }

    const unsubscribe = onSnapshot(
      collection(db, 'product_prices'),
      (snapshot) => {
        const map: Record<string, number> = {};
        snapshot.docs.forEach((d) => {
          const data = d.data();
          if (typeof data.price === 'number') {
            map[d.id] = data.price;
          }
        });
        setPriceMap(map);
      },
      (error) => {
        console.warn('Protected prices read error:', error.message);
      }
    );

    return unsubscribe;
  }, [canViewPrices]);

  // Merge prices strictly when canViewPrices is true
  const products = useMemo<Product[]>(() => {
    return rawProducts.map((p) => {
      if (!canViewPrices) {
        return { ...p, price: undefined };
      }
      const protectedPrice = priceMap[p.id];
      const mergedPrice =
        typeof protectedPrice === 'number'
          ? protectedPrice
          : typeof p.legacyPrice === 'number'
            ? p.legacyPrice
            : undefined;
      return { ...p, price: mergedPrice };
    });
  }, [rawProducts, priceMap, canViewPrices]);

  const selectedProduct = useMemo(
    () => (selectedProductId ? products.find((p) => p.id === selectedProductId) || null : null),
    [selectedProductId, products]
  );

  const inStockCount = useMemo(() => products.filter((p) => p.inStock).length, [products]);

  const activeFiltersCount = [seasonFilter, materialFilter, colorFilter, liningFilter].filter(
    Boolean
  ).length;

  const clearSpecFilters = () => {
    setSeasonFilter('');
    setMaterialFilter('');
    setColorFilter('');
    setLiningFilter('');
  };

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = products.filter((p) => {
      if (activeCategory !== 'Всі' && p.category !== activeCategory) return false;
      if (onlyInStock && !p.inStock) return false;
      if (seasonFilter && p.season !== seasonFilter) return false;
      if (materialFilter && p.material !== materialFilter) return false;
      if (colorFilter && p.color !== colorFilter) return false;
      if (liningFilter && p.lining !== liningFilter) return false;
      if (q) {
        const matchesName = p.name.toLowerCase().includes(q);
        const matchesCat = p.category.toLowerCase().includes(q);
        const matchesDesc = (p.description || '').toLowerCase().includes(q);
        const matchesSpecs = [p.season, p.material, p.color, p.lining]
          .filter(Boolean)
          .some((s) => s!.toLowerCase().includes(q));
        if (!matchesName && !matchesCat && !matchesDesc && !matchesSpecs) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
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
      if (canViewPrices && sortBy === 'price-asc') {
        return (a.price ?? 999999) - (b.price ?? 999999);
      }
      if (canViewPrices && sortBy === 'price-desc') {
        return (b.price ?? -1) - (a.price ?? -1);
      }
      return a.name.localeCompare(b.name, 'uk', { numeric: true });
    });
  }, [
    products,
    activeCategory,
    onlyInStock,
    seasonFilter,
    materialFilter,
    colorFilter,
    liningFilter,
    searchTerm,
    sortBy,
    canViewPrices,
  ]);

  const handleOpenProduct = (p: Product) => {
    setSelectedProductId(p.id);
    const next = new URLSearchParams(searchParams);
    next.set('product', p.id);
    pushedProductHistoryRef.current = true;
    setSearchParams(next);
  };

  const handleCloseProduct = () => {
    setSelectedProductId(null);
    if (pushedProductHistoryRef.current) {
      pushedProductHistoryRef.current = false;
      navigate(-1);
    } else {
      const next = new URLSearchParams(searchParams);
      next.delete('product');
      setSearchParams(next, { replace: true });
    }
  };

  const handleExportPdf = () => {
    const listForPdf = filteredProducts.map((p) => ({
      ...p,
      price: getEffectivePrice(p.price, vipDiscount),
    }));
    const opened =
      pdfMode === 'lookbook'
        ? openLookbookPdf({
            products: listForPdf,
            rate,
            showPrices: canViewPrices,
            hidePrices: pdfHidePrices,
            markupPercent: pdfMarkup,
            collectionTitle: activeCategory === 'Всі' ? undefined : activeCategory,
            seasonLabel: seasonFilter || undefined,
            siteUrl: `${window.location.origin}${window.location.pathname}`,
            contacts: {
              phone: settings.managerPhone,
              telegram: settings.managerTelegram,
              viber: settings.managerViber,
              wholesaleNotice: settings.wholesaleNotice,
            },
          })
        : openPrintablePriceList({
            products: listForPdf,
            rate,
            showPrices: canViewPrices && !pdfHidePrices,
            markupPercent: pdfMarkup,
            mode: pdfMode,
            title:
              activeCategory === 'Всі'
                ? 'BRAXTON.OPT — Оптовий каталог'
                : `BRAXTON.OPT — ${activeCategory}`,
          });
    if (!opened) {
      toast.error('Браузер заблокував спливаюче вікно. Дозвольте спливаючі вікна для збереження PDF.');
      return;
    }
    setPdfModalOpen(false);
  };

  const resetAllFilters = () => {
    setSearchTerm('');
    setActiveCategory('Всі');
    setOnlyInStock(false);
    setSeasonFilter('');
    setMaterialFilter('');
    setColorFilter('');
    setLiningFilter('');
  };

  const tgUrl = getTelegramUrl('Добрий день! Хочу отримати оптовий доступ до каталогу BRAXTON.OPT.');
  const partnerTgUrl = getTelegramUrl('Добрий день! Питання щодо оптового замовлення BRAXTON.OPT.');
  const viberUrl = getViberUrl();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-8 h-8 border-4 border-zinc-900 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-[1560px] mx-auto px-2.5 sm:px-4 py-4 md:py-6 space-y-5">
      {/* Guest / Pending Editorial B2B Showroom Hero */}
      {!canViewPrices ? (
        <div className="relative overflow-hidden rounded-[2rem] bg-zinc-950 text-white p-6 sm:p-8 md:p-10 shadow-2xl shadow-zinc-950/15">
          <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />
          <div className="absolute -left-24 -bottom-24 w-72 h-72 rounded-full bg-amber-500/10 blur-3xl pointer-events-none" />

          <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-3.5 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/10 text-[11px] font-bold uppercase tracking-widest text-emerald-300">
                {user ? (
                  <>
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    <span>{isAccessExpired ? 'Доступ завершився' : 'Заявка на перевірці'}</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>
                      Оптовий шоурум • <span className="tabular-nums">{inStockCount}</span>{' '}
                      {pluralUk(inStockCount, ['модель', 'моделі', 'моделей'])} у наявності
                    </span>
                  </>
                )}
              </div>

              <h1 className="text-2xl sm:text-4xl font-black tracking-tight leading-[1.1]">
                {user
                  ? isAccessExpired
                    ? 'Термін доступу завершився — продовжіть у менеджера'
                    : 'Ваша заявка отримана! Ціни відкриються одразу після підтвердження'
                  : settings.heroTitle || 'Закритий оптовий шоурум взуття'}
              </h1>

              <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
                {user
                  ? 'Наш менеджер зателефонує вам для підтвердження та відкриє доступ. Якщо потрібно швидше — напишіть у Telegram або Viber.'
                  : settings.heroSubtitle || settings.wholesaleNotice}
              </p>

              <div className="flex flex-wrap gap-3 pt-1 text-xs font-semibold text-zinc-300">
                <span className="inline-flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1.5 rounded-xl">
                  <Truck className="w-3.5 h-3.5 text-emerald-400" />
                  Виготовлення 1–2 тижні
                </span>
                <span className="inline-flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1.5 rounded-xl">
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  Поштучно та ростовками
                </span>
                <span className="inline-flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1.5 rounded-xl">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Захист оптових цін від роздрібу
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0 lg:w-64">
              <button
                onClick={() => openAccessModal('register')}
                className="w-full px-6 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-sm transition-all shadow-lg shadow-emerald-500/20"
              >
                {user ? 'Статус заявки' : 'Відкрити оптові ціни'}
              </button>

              {!user && (
                <button
                  onClick={() => openAccessModal('login')}
                  className="w-full px-6 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-white font-bold text-sm transition-all border border-white/10"
                >
                  Вже є акаунт? Увійти
                </button>
              )}

              {(tgUrl || viberUrl) && (
                <div className="grid grid-cols-2 gap-2">
                  {tgUrl && (
                    <a
                      href={tgUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#229ED9]/20 hover:bg-[#229ED9]/30 text-sky-300 font-bold text-xs transition-colors"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Telegram
                    </a>
                  )}
                  {viberUrl && (
                    <a
                      href={viberUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#7360F2]/25 hover:bg-[#7360F2]/35 text-violet-200 font-bold text-xs transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Viber
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Approved Partner Strip */
        <div className="bg-zinc-950 text-white rounded-2xl sm:rounded-3xl px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="font-black tracking-tight text-sm text-white">
              Оптовий кабінет
            </span>
            <span className="text-zinc-500">•</span>
            <span className="text-zinc-300 font-semibold tabular-nums">
              Курс: <strong className="text-white">{rate.toFixed(2)} грн/$</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {partnerTgUrl && (
              <a
                href={partnerTgUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-[#229ED9]/20 hover:bg-[#229ED9]/30 text-sky-300 text-xs font-bold transition-colors duration-150"
                title="Написати менеджеру в Telegram"
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Менеджер TG</span>
                <span className="sm:hidden">TG</span>
              </a>
            )}
            {viberUrl && (
              <a
                href={viberUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-[#7360F2]/25 hover:bg-[#7360F2]/35 text-violet-200 text-xs font-bold transition-colors duration-150"
                title="Написати менеджеру у Viber"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Viber</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => setPdfModalOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-colors duration-150"
            >
              <FileDown className="w-3.5 h-3.5 shrink-0" />
              <span>PDF-прайс</span>
            </button>
          </div>
        </div>
      )}

      {/* Search, Filters & View Switcher */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Пошук моделі, артикулу, категорії..."
              className="w-full h-10 pl-10 pr-9 rounded-xl bg-white border border-gray-200 focus:border-zinc-900 outline-none text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors duration-150 shadow-sm"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-900 transition-colors duration-150"
                aria-label="Очистити пошук"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Switcher */}
            <div className="inline-flex items-center h-10 bg-white border border-gray-200 p-1 rounded-xl shadow-sm">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 h-full px-3 rounded-lg text-xs font-bold transition-colors duration-150',
                  viewMode === 'grid'
                    ? 'bg-zinc-950 text-white shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-950'
                )}
              >
                <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                <span>Вітрина</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 h-full px-3 rounded-lg text-xs font-bold transition-colors duration-150',
                  viewMode === 'table'
                    ? 'bg-zinc-950 text-white shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-950'
                )}
              >
                <Table2 className="w-3.5 h-3.5 shrink-0" />
                <span>Швидкий прайс</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setOnlyInStock((v) => !v)}
              className={cn(
                'inline-flex items-center justify-center h-10 px-3.5 rounded-xl text-xs font-bold border transition-colors duration-150 shadow-sm',
                onlyInStock
                  ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                  : 'bg-white text-zinc-700 border-gray-200 hover:border-zinc-400 hover:text-zinc-950'
              )}
            >
              Тільки в наявності
            </button>

            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-xl text-xs font-bold border transition-colors duration-150 shadow-sm',
                filtersOpen || activeFiltersCount > 0
                  ? 'bg-zinc-950 text-white border-zinc-950'
                  : 'bg-white text-zinc-700 border-gray-200 hover:border-zinc-400 hover:text-zinc-950'
              )}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>Фільтри</span>
              {activeFiltersCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-zinc-950 text-[10px] font-black leading-none tabular-nums">
                  {activeFiltersCount}
                </span>
              )}
            </button>

            {canViewPrices && (
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'name' | 'price-asc' | 'price-desc')}
                className="h-10 px-3 rounded-xl text-xs font-bold text-zinc-800 bg-white border border-gray-200 hover:border-zinc-400 outline-none focus:border-zinc-900 transition-colors duration-150 shadow-sm"
              >
                <option value="name">За назвою</option>
                <option value="price-asc">Дешевші спочатку</option>
                <option value="price-desc">Дорожчі спочатку</option>
              </select>
            )}
          </div>
        </div>

        {/* Collapsible Specs Filter Panel */}
        {filtersOpen && (
          <div className="bg-white border border-gray-200 rounded-2xl p-3.5 shadow-sm">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <select
                value={seasonFilter}
                onChange={(e) => setSeasonFilter(e.target.value)}
                className="h-9 px-3 rounded-xl text-xs font-semibold text-zinc-800 bg-gray-50 border border-gray-200 focus:border-zinc-900 outline-none"
              >
                <option value="">Сезон: Всі</option>
                {seasons.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={materialFilter}
                onChange={(e) => setMaterialFilter(e.target.value)}
                className="h-9 px-3 rounded-xl text-xs font-semibold text-zinc-800 bg-gray-50 border border-gray-200 focus:border-zinc-900 outline-none"
              >
                <option value="">Матеріал: Всі</option>
                {materials.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                value={colorFilter}
                onChange={(e) => setColorFilter(e.target.value)}
                className="h-9 px-3 rounded-xl text-xs font-semibold text-zinc-800 bg-gray-50 border border-gray-200 focus:border-zinc-900 outline-none"
              >
                <option value="">Колір: Всі</option>
                {colors.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={liningFilter}
                onChange={(e) => setLiningFilter(e.target.value)}
                className="h-9 px-3 rounded-xl text-xs font-semibold text-zinc-800 bg-gray-50 border border-gray-200 focus:border-zinc-900 outline-none"
              >
                <option value="">Підкладка: Всі</option>
                {linings.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            {activeFiltersCount > 0 && (
              <div className="flex justify-end mt-2.5">
                <button
                  type="button"
                  onClick={clearSpecFilters}
                  className="text-xs font-bold text-zinc-500 hover:text-zinc-950 transition-colors"
                >
                  Скинути фільтри ({activeFiltersCount})
                </button>
              </div>
            )}
          </div>
        )}

        {/* Categories */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {['Всі', ...categories].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={cn(
                'inline-flex items-center justify-center h-8 sm:h-9 px-3 sm:px-4 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap border transition-colors duration-150',
                activeCategory === cat
                  ? 'bg-zinc-950 text-white border-zinc-950 shadow-sm'
                  : 'bg-white text-zinc-700 border-gray-200 hover:border-zinc-400 hover:text-zinc-950'
              )}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Product Grid or Quick Order Matrix Table */}
      {filteredProducts.length === 0 ? (
        <div className="py-16 px-4 text-center text-zinc-500 bg-white rounded-3xl border border-gray-200/80 shadow-sm space-y-3">
          <p className="font-bold text-zinc-900 text-base">Нічого не знайдено</p>
          <p className="text-sm text-zinc-500">Спробуйте змінити фільтри або пошуковий запит</p>
          <button
            type="button"
            onClick={resetAllFilters}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            Скинути всі фільтри
          </button>
        </div>
      ) : viewMode === 'table' ? (
        <QuickOrderTable
          products={filteredProducts}
          onAddToCart={onAddToCart}
          onOpenProduct={handleOpenProduct}
        />
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3">
          {filteredProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              onOpen={handleOpenProduct}
              onQuickEdit={(p) => setQuickEditProductId(p.id)}
            />
          ))}
        </div>
      )}

      {/* Product Modal */}
      <AnimatePresence>
        {selectedProduct && (
          <ProductModal
            product={selectedProduct}
            onClose={handleCloseProduct}
            onAddToCart={onAddToCart}
            cartItems={cartItems}
            onQuickEdit={(p) => {
              handleCloseProduct();
              setQuickEditProductId(p.id);
            }}
          />
        )}
      </AnimatePresence>

      {/* Admin Quick Edit Modal (in-place over catalog, keeps scroll position) */}
      {quickEditProductId && (() => {
        const target = products.find((p) => p.id === quickEditProductId);
        if (!target) return null;
        return (
          <Suspense fallback={null}>
            <AdminQuickEditModal
              product={target}
              onClose={() => setQuickEditProductId(null)}
            />
          </Suspense>
        );
      })()}

      {/* PDF Export Modal */}
      {pdfModalOpen && (
        <div
          className="fixed inset-0 z-[110] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPdfModalOpen(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-black text-lg text-gray-900">Експорт PDF-прайсу</h3>
              <button
                onClick={() => setPdfModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-gray-100 text-gray-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-gray-500 leading-relaxed">
              {(() => {
                const count = filteredProducts.filter((p) => p.inStock).length;
                return `Сформує каталог моделей у наявності (${count} ${pluralUk(count, ['модель', 'моделі', 'моделей'])}) з фото, розмірами та цінами. Якщо ви формуєте каталог для своїх покупців — можете одразу додати свою націнку.`;
              })()}
            </p>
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
                    <div className={cn('text-[10px] mt-0.5', pdfMode === 'photos' ? 'text-gray-300' : 'text-gray-400')}>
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
                    <div className={cn('text-[10px] mt-0.5', pdfMode === 'table' ? 'text-gray-300' : 'text-gray-400')}>
                      Миттєво • легкий файл
                    </div>
                  </button>
                </div>
              </div>
              {pdfMode === 'lookbook' &&
                filteredProducts.filter((p) => p.inStock).length > 40 && (
                  <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 leading-snug">
                    Зараз обрано {filteredProducts.filter((p) => p.inStock).length} моделей (≈{' '}
                    {Math.ceil(filteredProducts.filter((p) => p.inStock).length / 2) + 2} стор.). Для
                    легшого лукбуку можна попередньо обрати потрібну категорію чи сезон.
                  </p>
                )}
            </div>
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
                onClick={() => setPdfModalOpen(false)}
                className="flex-1 py-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-sm font-bold text-gray-700"
              >
                Скасувати
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="flex-1 py-3 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-sm font-bold text-white inline-flex items-center justify-center gap-1.5"
              >
                <FileDown className="w-4 h-4" />
                Відкрити PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
