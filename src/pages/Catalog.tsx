import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import {
  Search,
  X,
  LayoutGrid,
  Table2,
  FileDown,
  ArrowDownRight,
} from 'lucide-react';
import { cn } from '@/src/lib/utils';
import {
  db,
  collection,
  onSnapshot,
  query,
  orderBy,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import { CATEGORIES, type CartItem, type Product, type ProductBadge } from '../types';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { ProductCard } from '../components/ProductCard';
import { ProductModal } from '../components/ProductModal';
import { QuickOrderTable } from '../components/QuickOrderTable';
import { openPrintablePriceList } from '../lib/printTemplates';

export const Catalog = ({
  onAddToCart,
  cartItems,
}: {
  onAddToCart: (item: CartItem) => void;
  cartItems: CartItem[];
}) => {
  const { user, canViewPrices, isAccessExpired, openAccessModal } = useAuth();
  const { settings, rate, getTelegramUrl, getViberUrl } = useSettings();
  const [searchParams, setSearchParams] = useSearchParams();

  const [rawProducts, setRawProducts] = useState<Product[]>([]);
  const [priceMap, setPriceMap] = useState<Record<string, number>>({});
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState<string>('Всі');
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [sortBy, setSortBy] = useState<'name' | 'price-asc' | 'price-desc'>('name');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfMarkup, setPdfMarkup] = useState<number>(0);
  const [termsOpen, setTermsOpen] = useState(false);

  // Handle ?product=ID in URL (direct shareable product link)
  useEffect(() => {
    const productIdParam = searchParams.get('product');
    if (productIdParam && rawProducts.some((p) => p.id === productIdParam)) {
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
            images: Array.isArray(data.images) ? data.images : [],
            description: data.description || '',
            badge: (data.badge as ProductBadge) || 'none',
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
  const heroProduct = useMemo(
    () => products.find((p) => p.inStock && p.images.length > 0) || products[0] || null,
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = products.filter((p) => {
      if (activeCategory !== 'Всі' && p.category !== activeCategory) return false;
      if (onlyInStock && !p.inStock) return false;
      if (q) {
        const matchesName = p.name.toLowerCase().includes(q);
        const matchesCat = p.category.toLowerCase().includes(q);
        const matchesDesc = (p.description || '').toLowerCase().includes(q);
        if (!matchesName && !matchesCat && !matchesDesc) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
      if (canViewPrices && sortBy === 'price-asc') {
        return (a.price ?? 999999) - (b.price ?? 999999);
      }
      if (canViewPrices && sortBy === 'price-desc') {
        return (b.price ?? -1) - (a.price ?? -1);
      }
      return a.name.localeCompare(b.name, 'uk');
    });
  }, [products, activeCategory, onlyInStock, searchTerm, sortBy, canViewPrices]);

  const handleOpenProduct = (p: Product) => {
    setSelectedProductId(p.id);
    const next = new URLSearchParams(searchParams);
    next.set('product', p.id);
    setSearchParams(next, { replace: true });
  };

  const handleCloseProduct = () => {
    setSelectedProductId(null);
    const next = new URLSearchParams(searchParams);
    next.delete('product');
    setSearchParams(next, { replace: true });
  };

  const handleExportPdf = () => {
    openPrintablePriceList({
      products: filteredProducts,
      rate,
      showPrices: canViewPrices,
      markupPercent: pdfMarkup,
      title:
        activeCategory === 'Всі'
          ? 'BRAXTON.OPT — Оптовий каталог'
          : `BRAXTON.OPT — ${activeCategory}`,
    });
    setPdfModalOpen(false);
  };

  const scrollToCatalog = () => {
    document.getElementById('catalog-section')?.scrollIntoView({ behavior: 'smooth' });
  };

  const tgUrl = getTelegramUrl('Добрий день! Хочу отримати оптовий доступ до каталогу BRAXTON.OPT.');
  const viberUrl = getViberUrl();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-6 h-6 border border-[#E5E5E2] border-t-[#111111] rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pb-20">
      {/* Editorial Minimalist Hero */}
      <section className="py-10 sm:py-14 lg:py-16 grid lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        <div className="lg:col-span-6 space-y-6">
          <div className="text-[11px] uppercase tracking-[0.12em] font-medium text-[#6E6E6B] tabular-nums">
            {!canViewPrices && user
              ? isAccessExpired
                ? 'ТЕРМІН ДОСТУПУ ЗАВЕРШИВСЯ'
                : 'ЗАЯВКА НА ПЕРЕВІРЦІ'
              : `B2B ОПТОВИЙ ШОУРУМ • ${inStockCount} МОДЕЛЕЙ`}
          </div>

          <h1 className="font-display text-3xl sm:text-5xl font-medium tracking-[-0.03em] leading-[1.08] text-[#111111] max-w-xl">
            {!canViewPrices && user
              ? isAccessExpired
                ? 'Продовжіть оптовий доступ у менеджера'
                : 'Заявку отримано — очікуйте підтвердження'
              : settings.heroTitle || 'Оптовий шоурум шкіряного взуття'}
          </h1>

          <p className="text-sm sm:text-base text-[#6E6E6B] leading-relaxed max-w-md">
            {!canViewPrices && user
              ? 'Наш менеджер зателефонує вам для підтвердження та відкриє оптові ціни. Ви можете переглядати моделі вже зараз.'
              : settings.heroSubtitle ||
                'Виготовлення під замовлення 1–2 тижні. Опт поштучно та ростовками напряму з виробництва.'}
          </p>

          <div className="flex flex-wrap items-center gap-5 pt-2">
            {canViewPrices ? (
              <button
                type="button"
                onClick={scrollToCatalog}
                className="inline-flex items-center gap-2 px-7 py-3.5 bg-[#111111] hover:bg-[#2A2A28] text-white text-xs uppercase tracking-[0.08em] font-medium transition-colors"
              >
                <span>Дивитись каталог</span>
                <ArrowDownRight className="w-4 h-4" strokeWidth={1.5} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openAccessModal('register')}
                className="inline-flex items-center gap-2 px-7 py-3.5 bg-[#111111] hover:bg-[#2A2A28] text-white text-xs uppercase tracking-[0.08em] font-medium transition-colors"
              >
                <span>{user ? 'Статус заявки' : 'Відкрити оптові ціни'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setTermsOpen((v) => !v)}
              className="text-xs uppercase tracking-[0.08em] font-medium text-[#111111] border-b border-[#111111] pb-0.5 hover:text-[#6E6E6B] hover:border-[#6E6E6B] transition-colors"
            >
              Умови опту
            </button>

            {canViewPrices && (
              <button
                type="button"
                onClick={() => setPdfModalOpen(true)}
                className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.08em] font-medium text-[#6E6E6B] hover:text-[#111111] transition-colors"
              >
                <FileDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>PDF-прайс</span>
              </button>
            )}
          </div>

          {termsOpen && (
            <div className="border-t border-[#E5E5E2] pt-4 mt-4 grid sm:grid-cols-3 gap-4 text-xs text-[#6E6E6B]">
              <div>
                <div className="text-[#111111] font-medium uppercase tracking-[0.06em] mb-1">
                  Виробництво
                </div>
                Виготовлення під замовлення 1–2 тижні.
              </div>
              <div>
                <div className="text-[#111111] font-medium uppercase tracking-[0.06em] mb-1">
                  Замовлення
                </div>
                Поштучно будь-які розміри або ростовками.
              </div>
              <div>
                <div className="text-[#111111] font-medium uppercase tracking-[0.06em] mb-1">
                  Доступ до цін
                </div>
                Закритий прайс виключно для оптових партнерів.
                {(tgUrl || viberUrl) && (
                  <div className="flex gap-3 mt-1.5">
                    {tgUrl && (
                      <a
                        href={tgUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#111111] underline underline-offset-2"
                      >
                        Telegram
                      </a>
                    )}
                    {viberUrl && (
                      <a
                        href={viberUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#111111] underline underline-offset-2"
                      >
                        Viber
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Clean Studio Hero Image */}
        <div className="lg:col-span-6">
          <div
            onClick={() => heroProduct && handleOpenProduct(heroProduct)}
            className="bg-[#F3F3F1] aspect-square sm:aspect-[4/3] lg:aspect-[5/4] relative overflow-hidden cursor-pointer group border border-[#E5E5E2]"
          >
            {heroProduct?.images?.[0] ? (
              <img
                src={heroProduct.images[0]}
                alt={heroProduct.name}
                className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <span className="font-display text-2xl tracking-[-0.03em] text-[#6E6E6B]">
                  BRAXTON.OPT
                </span>
              </div>
            )}
            {heroProduct && (
              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-[11px] uppercase tracking-[0.08em] text-[#111111]">
                <span className="bg-white/90 px-2 py-0.5 border border-[#E5E5E2]">
                  {heroProduct.name}
                </span>
                <span className="bg-white/90 px-2 py-0.5 border border-[#E5E5E2] text-[#6E6E6B]">
                  {heroProduct.category}
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* B2B Filter Terminal Bar */}
      <section id="catalog-section" className="scroll-mt-20">
        <div className="border-y border-[#E5E5E2] py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Left: Single-row horizontally scrollable categories & stock */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {['Всі', ...CATEGORIES].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={cn(
                  'px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors border',
                  activeCategory === cat
                    ? 'bg-[#111111] text-white border-[#111111]'
                    : 'bg-white text-[#6E6E6B] border-transparent hover:border-[#E5E5E2] hover:text-[#111111]'
                )}
              >
                {cat}
              </button>
            ))}

            <span className="h-4 w-px bg-[#E5E5E2] mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => setOnlyInStock((v) => !v)}
              className={cn(
                'px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors border',
                onlyInStock
                  ? 'bg-[#111111] text-white border-[#111111]'
                  : 'bg-white text-[#6E6E6B] border-[#E5E5E2] hover:border-[#111111] hover:text-[#111111]'
              )}
            >
              В наявності
            </button>
          </div>

          {/* Right: Search, View mode, Counter, Sort */}
          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 shrink-0">
            {/* Minimalist search */}
            <div className="relative flex-1 sm:flex-none sm:w-48">
              <Search
                className="w-3.5 h-3.5 text-[#6E6E6B] absolute left-0 top-1/2 -translate-y-1/2"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Пошук моделі..."
                className="w-full pl-5 pr-5 py-1 bg-transparent border-b border-[#D4D4D2] focus:border-[#111111] outline-none text-xs text-[#111111] placeholder:text-[#6E6E6B] transition-colors"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-0 top-1/2 -translate-y-1/2 text-[#6E6E6B] hover:text-[#111111]"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              {/* View Switcher */}
              <div className="inline-flex border border-[#E5E5E2]">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium transition-colors',
                    viewMode === 'grid'
                      ? 'bg-[#111111] text-white'
                      : 'bg-white text-[#6E6E6B] hover:text-[#111111]'
                  )}
                  title="Сітка"
                >
                  <LayoutGrid className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span className="hidden sm:inline">Вітрина</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium transition-colors border-l border-[#E5E5E2]',
                    viewMode === 'table'
                      ? 'bg-[#111111] text-white'
                      : 'bg-white text-[#6E6E6B] hover:text-[#111111]'
                  )}
                  title="Швидкий прайс"
                >
                  <Table2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span className="hidden sm:inline">Прайс</span>
                </button>
              </div>

              {canViewPrices && (
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'name' | 'price-asc' | 'price-desc')}
                  className="text-xs text-[#111111] bg-transparent border-b border-[#D4D4D2] focus:border-[#111111] py-1 outline-none cursor-pointer"
                >
                  <option value="name">За назвою</option>
                  <option value="price-asc">Ціна ↑</option>
                  <option value="price-desc">Ціна ↓</option>
                </select>
              )}

              <span className="text-xs text-[#6E6E6B] tabular-nums whitespace-nowrap">
                {filteredProducts.length} мод.
              </span>
            </div>
          </div>
        </div>

        {/* Product Grid or Quick Order Table */}
        <div className="pt-8 sm:pt-10">
          {filteredProducts.length === 0 ? (
            <div className="py-24 text-center border border-[#E5E5E2] bg-[#F3F3F1]">
              <p className="font-display text-base font-medium text-[#111111]">
                Моделей не знайдено
              </p>
              <p className="text-xs text-[#6E6E6B] mt-1">
                Спробуйте змінити фільтри або пошуковий запит
              </p>
            </div>
          ) : viewMode === 'table' ? (
            <QuickOrderTable
              products={filteredProducts}
              onAddToCart={onAddToCart}
              onOpenProduct={handleOpenProduct}
            />
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-10 lg:gap-x-6 lg:gap-y-12">
              {filteredProducts.map((product) => (
                <ProductCard key={product.id} product={product} onOpen={handleOpenProduct} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Product Modal */}
      <AnimatePresence>
        {selectedProduct && (
          <ProductModal
            product={selectedProduct}
            onClose={handleCloseProduct}
            onAddToCart={onAddToCart}
            cartItems={cartItems}
          />
        )}
      </AnimatePresence>

      {/* PDF Export Modal */}
      {pdfModalOpen && (
        <div
          className="fixed inset-0 z-[110] bg-black/50 flex items-center justify-center p-4"
          onClick={() => setPdfModalOpen(false)}
        >
          <div
            className="bg-white border border-[#E5E5E2] max-w-md w-full p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E5E2] pb-3">
              <h3 className="font-display font-medium text-base uppercase tracking-[0.04em] text-[#111111]">
                Експорт PDF-прайсу
              </h3>
              <button
                type="button"
                onClick={() => setPdfModalOpen(false)}
                className="p-1 text-[#6E6E6B] hover:text-[#111111]"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
            <p className="text-xs text-[#6E6E6B] leading-relaxed tabular-nums">
              Сформує каталог моделей у наявності (
              {filteredProducts.filter((p) => p.inStock).length} шт.) з фото, розмірами та цінами.
              За потреби додайте свою націнку.
            </p>
            <div className="space-y-1.5">
              <label className="block text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                Націнка до цін (%, 0 = оптові ціни)
              </label>
              <input
                type="number"
                min={0}
                max={300}
                value={pdfMarkup}
                onChange={(e) => setPdfMarkup(Math.max(0, Number(e.target.value)))}
                className="w-full py-2 bg-transparent border-b border-[#D4D4D2] focus:border-[#111111] outline-none text-sm font-medium tabular-nums"
              />
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setPdfModalOpen(false)}
                className="flex-1 py-3 border border-[#E5E5E2] hover:border-[#111111] text-xs uppercase tracking-[0.08em] font-medium text-[#111111] transition-colors"
              >
                Скасувати
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="flex-1 py-3 bg-[#111111] hover:bg-[#2A2A28] text-xs uppercase tracking-[0.08em] font-medium text-white inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <FileDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                Відкрити PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
