import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { Search, Lock, Clock, Send, MessageCircle, X } from 'lucide-react';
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
import { CATEGORIES, type CartItem, type Product } from '../types';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { ProductCard } from '../components/ProductCard';
import { ProductModal } from '../components/ProductModal';

export const Catalog = ({
  onAddToCart,
  cartItems,
}: {
  onAddToCart: (item: CartItem) => void;
  cartItems: CartItem[];
}) => {
  const { user, canViewPrices, isAccessExpired, openAccessModal } = useAuth();
  const { settings, getTelegramUrl, getViberUrl } = useSettings();
  const [searchParams, setSearchParams] = useSearchParams();

  const [rawProducts, setRawProducts] = useState<Product[]>([]);
  const [priceMap, setPriceMap] = useState<Record<string, number>>({});
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState<string>('Всі');
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [sortBy, setSortBy] = useState<'name' | 'price-asc' | 'price-desc'>('name');

  // Handle ?invite=CODE in URL
  useEffect(() => {
    const invite = searchParams.get('invite');
    if (invite && !canViewPrices) {
      openAccessModal('register', invite);
      const next = new URLSearchParams(searchParams);
      next.delete('invite');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, canViewPrices, openAccessModal, setSearchParams]);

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
    return rawProducts.map((p) => ({
      ...p,
      price: canViewPrices
        ? typeof priceMap[p.id] === 'number'
          ? priceMap[p.id]
          : p.legacyPrice
        : undefined,
    }));
  }, [rawProducts, priceMap, canViewPrices]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId]
  );

  const openProduct = (p: Product) => {
    setSelectedProductId(p.id);
    const next = new URLSearchParams(searchParams);
    next.set('product', p.id);
    setSearchParams(next, { replace: false });
  };

  const closeProduct = () => {
    setSelectedProductId(null);
    if (searchParams.has('product')) {
      const next = new URLSearchParams(searchParams);
      next.delete('product');
      setSearchParams(next, { replace: true });
    }
  };

  const filteredProducts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return products
      .filter((p) => {
        if (activeCategory !== 'Всі' && p.category !== activeCategory) return false;
        if (onlyInStock && !p.inStock) return false;
        if (term && !p.name.toLowerCase().includes(term) && !p.category.toLowerCase().includes(term)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'price-asc' && canViewPrices) {
          return (a.price ?? Infinity) - (b.price ?? Infinity);
        }
        if (sortBy === 'price-desc' && canViewPrices) {
          return (b.price ?? -1) - (a.price ?? -1);
        }
        return a.name.localeCompare(b.name);
      });
  }, [products, activeCategory, onlyInStock, searchTerm, sortBy, canViewPrices]);

  const tgUrl = getTelegramUrl('Добрий день! Хочу отримати оптовий доступ до прайсу BRAXTON.OPT.');
  const viberUrl = getViberUrl();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-8 h-8 border-4 border-black border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 md:py-10">
      {/* B2B Access Banner for Guests / Pending Partners */}
      {!canViewPrices && (
        <div className="mb-8 rounded-3xl border border-gray-200 bg-gradient-to-br from-gray-50 to-white p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-start gap-3.5">
            <div className="p-3 rounded-2xl bg-black text-white shrink-0">
              {user ? <Clock className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-gray-900">
                {user
                  ? isAccessExpired
                    ? 'Термін тимчасового доступу завершився'
                    : 'Ваша заявка на оптовий доступ на розгляді'
                  : 'Оптовий каталог взуття BRAXTON.OPT'}
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-1">
                {user
                  ? 'Ціни відкриються автоматично одразу після підтвердження менеджером. Для швидшого доступу напишіть нам:'
                  : settings.wholesaleNotice ||
                    'Оптові ціни приховані від роздрібних покупців. Подайте заявку за 15 секунд, щоб відкрити прайс.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {user ? (
              <>
                {tgUrl && (
                  <a
                    href={tgUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#229ED9] hover:bg-[#1b8cc2] text-white font-bold text-xs sm:text-sm transition-colors"
                  >
                    <Send className="w-4 h-4" />
                    Telegram
                  </a>
                )}
                {viberUrl && (
                  <a
                    href={viberUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#7360F2] hover:bg-[#5e4ce0] text-white font-bold text-xs sm:text-sm transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Viber
                  </a>
                )}
                <button
                  onClick={() => openAccessModal('register')}
                  className="px-4 py-2.5 rounded-xl bg-black hover:bg-gray-800 text-white font-bold text-xs sm:text-sm transition-colors"
                >
                  Ввести інвайт-код
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => openAccessModal('register')}
                  className="px-5 py-2.5 rounded-xl bg-black hover:bg-gray-800 text-white font-bold text-xs sm:text-sm transition-colors"
                >
                  Отримати оптові ціни
                </button>
                <button
                  onClick={() => openAccessModal('login')}
                  className="px-4 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-900 font-bold text-xs sm:text-sm transition-colors"
                >
                  Увійти
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <header className="mb-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-gray-900">
              Каталог взуття
            </h1>
            <p className="text-gray-500 mt-1.5 text-sm md:text-base">
              Оптові замовлення поштучно та ростовками • Швидка доставка по Україні
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            <div className="relative flex-1 md:w-64">
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Пошук моделі..."
                className="w-full pl-10 pr-8 py-2.5 rounded-xl bg-gray-100 focus:bg-white border border-transparent focus:border-black outline-none text-sm font-medium transition-all"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-black"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="bg-gray-100 border-none rounded-xl px-4 py-2.5 text-sm font-bold focus:ring-2 focus:ring-black outline-none cursor-pointer transition-all"
            >
              <option value="name">За алфавітом</option>
              {canViewPrices && <option value="price-asc">Від дешевих</option>}
              {canViewPrices && <option value="price-desc">Від дорогих</option>}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2.5 mt-6 overflow-x-auto pb-3 scrollbar-hide -mx-4 px-4 md:mx-0 md:px-0">
          {['Всі', ...CATEGORIES].map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={cn(
                'px-5 md:px-7 py-2.5 rounded-2xl text-sm font-bold transition-all whitespace-nowrap border-2',
                activeCategory === cat
                  ? 'bg-black border-black text-white shadow-lg shadow-gray-200'
                  : 'bg-gray-50 border-transparent text-gray-500 hover:bg-gray-100 hover:text-black'
              )}
            >
              {cat}
            </button>
          ))}
          <button
            onClick={() => setOnlyInStock((v) => !v)}
            className={cn(
              'ml-auto px-4 py-2.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap border-2',
              onlyInStock
                ? 'bg-green-600 border-green-600 text-white'
                : 'bg-white border-gray-200 text-gray-600 hover:border-black'
            )}
          >
            Тільки в наявності
          </button>
        </div>
      </header>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-5 gap-y-9">
        {filteredProducts.map((product) => (
          <ProductCard key={product.id} product={product} onOpen={openProduct} />
        ))}
      </div>

      {filteredProducts.length === 0 && (
        <div className="text-center py-24">
          <p className="text-gray-400">За вашим запитом товарів не знайдено</p>
        </div>
      )}

      <AnimatePresence>
        {selectedProduct && (
          <ProductModal
            product={selectedProduct}
            onClose={closeProduct}
            onAddToCart={onAddToCart}
            cartItems={cartItems}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
