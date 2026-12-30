import React, { useEffect, useState } from 'react';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import { Toaster } from 'sonner';
import type { CartItem } from './types';
import { SettingsProvider } from './context/SettingsContext';
import { AuthProvider } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { AccessModal } from './components/AccessModal';
import { Catalog } from './pages/Catalog';
import { Cart } from './pages/Cart';
import { ClientOrders } from './pages/ClientOrders';
import { Admin } from './pages/Admin';

export default function App() {
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('cart');
      return saved ? JSON.parse(saved) : [];
    } catch (error) {
      console.error('Cart initialization error:', error);
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem('cart', JSON.stringify(cart));
  }, [cart]);

  const addToCart = (item: CartItem) => {
    setCart((prev) => {
      const existingIndex = prev.findIndex(
        (i) => i.productId === item.productId && i.type === item.type && i.size === item.size
      );

      if (existingIndex !== -1) {
        const newCart = [...prev];
        newCart[existingIndex] = {
          ...newCart[existingIndex],
          quantity: newCart[existingIndex].quantity + item.quantity,
        };
        return newCart;
      }
      return [...prev, item];
    });
  };

  const removeFromCart = (id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
  };

  const updateQuantity = (id: string, delta: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const newQty = Math.max(1, item.quantity + delta);
          return { ...item, quantity: newQty };
        }
        return item;
      })
    );
  };

  const clearCart = () => setCart([]);

  const repeatOrder = (items: CartItem[]) => {
    items.forEach((item) => {
      addToCart({
        ...item,
        id: `${item.productId}-${item.type}-${item.size || ''}-${Math.random().toString(36).slice(2, 6)}`,
      });
    });
  };

  return (
    <SettingsProvider>
      <AuthProvider>
        <Router>
          <div className="min-h-screen bg-white font-sans text-[#111111]">
            <Navbar cartCount={cart.reduce((acc, item) => acc + item.quantity, 0)} />
            <main>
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
                    />
                  }
                />
                <Route path="/orders" element={<ClientOrders onRepeatOrder={repeatOrder} />} />
                <Route path="/admin" element={<Admin />} />
              </Routes>
            </main>
            <AccessModal />
            <Toaster
              position="bottom-right"
              toastOptions={{
                style: {
                  borderRadius: '0px',
                  border: '1px solid #E5E5E2',
                  background: '#FFFFFF',
                  color: '#111111',
                  boxShadow: 'none',
                  fontSize: '13px',
                },
              }}
            />
          </div>
        </Router>
      </AuthProvider>
    </SettingsProvider>
  );
}
