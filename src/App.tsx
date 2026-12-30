import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { HashRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'sonner';
import type { CartItem } from './types';
import { SettingsProvider } from './context/SettingsContext';
import { AuthProvider } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { AccessModal } from './components/AccessModal';
import { Catalog } from './pages/Catalog';

const Cart = lazy(() => import('./pages/Cart').then((m) => ({ default: m.Cart })));
const ClientOrders = lazy(() =>
  import('./pages/ClientOrders').then((m) => ({ default: m.ClientOrders }))
);
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })));

const PageFallback = () => (
  <div className="flex items-center justify-center min-h-[60vh]">
    <div className="w-8 h-8 border-4 border-zinc-900 border-t-transparent rounded-full animate-spin" />
  </div>
);

function isValidCartItem(value: unknown): value is CartItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<CartItem>;
  return (
    typeof item.id === 'string' &&
    typeof item.productId === 'string' &&
    typeof item.name === 'string' &&
    typeof item.price === 'number' &&
    Number.isFinite(item.price) &&
    typeof item.quantity === 'number' &&
    Number.isFinite(item.quantity) &&
    item.quantity > 0
  );
}

export default function App() {
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('cart');
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(isValidCartItem);
    } catch (error) {
      console.error('Cart initialization error:', error);
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('cart', JSON.stringify(cart));
    } catch {
      // ignore storage quota / private mode errors
    }
  }, [cart]);

  const addToCart = useCallback((item: CartItem) => {
    setCart((prev) => {
      const existingIndex = prev.findIndex(
        (i) => i.productId === item.productId && i.type === item.type && i.size === item.size
      );

      if (existingIndex !== -1) {
        const newCart = [...prev];
        newCart[existingIndex] = {
          ...newCart[existingIndex],
          name: item.name,
          image: item.image,
          price: item.price,
          quantity: newCart[existingIndex].quantity + item.quantity,
        };
        return newCart;
      }
      return [...prev, item];
    });
  }, []);

  const removeFromCart = useCallback((id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const updateQuantity = useCallback((id: string, delta: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const newQty = Math.min(999, Math.max(1, item.quantity + delta));
          return { ...item, quantity: newQty };
        }
        return item;
      })
    );
  }, []);

  const setItemQuantity = useCallback((id: string, nextQty: number) => {
    const safe = Math.min(999, Math.max(1, Math.floor(nextQty) || 1));
    setCart((prev) =>
      prev.map((item) => (item.id === id ? { ...item, quantity: safe } : item))
    );
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const syncCartItems = useCallback((updater: (prev: CartItem[]) => CartItem[]) => {
    setCart(updater);
  }, []);

  const repeatOrder = useCallback((items: CartItem[]) => {
    items.forEach((item) => {
      addToCart({
        ...item,
        id: `${item.productId}-${item.type}-${item.size || ''}-${Math.random().toString(36).slice(2, 6)}`,
      });
    });
  }, [addToCart]);

  return (
    <AuthProvider>
      <SettingsProvider>
        <Router>
          <div className="min-h-screen bg-[#fafafa] font-sans text-gray-900">
            <Navbar cartCount={cart.reduce((acc, item) => acc + item.quantity, 0)} />
            <main>
              <Suspense fallback={<PageFallback />}>
                <Routes>
                  <Route path="/" element={<Catalog onAddToCart={addToCart} cartItems={cart} />} />
                  <Route
                    path="/cart"
                    element={
                      <Cart
                        items={cart}
                        onRemove={removeFromCart}
                        onClear={clearCart}
                        onUpdateQuantity={updateQuantity}
                        onSetQuantity={setItemQuantity}
                        onSyncItems={syncCartItems}
                      />
                    }
                  />
                  <Route path="/orders" element={<ClientOrders onRepeatOrder={repeatOrder} />} />
                  <Route path="/admin" element={<Admin />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </main>
            <AccessModal />
            <Toaster position="bottom-right" />
          </div>
        </Router>
      </SettingsProvider>
    </AuthProvider>
  );
}
