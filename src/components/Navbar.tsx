import React from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingCart,
  Settings,
  LogIn,
  LogOut,
  Lock,
  Clock,
  ClipboardList,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { logout } from '../firebase';

export const Navbar = ({ cartCount }: { cartCount: number }) => {
  const { user, profile, isAdmin, canViewPrices, isAccessExpired, loading, openAccessModal } =
    useAuth();

  return (
    <nav className="sticky top-0 z-50 bg-white/85 backdrop-blur-md border-b border-gray-100">
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
        <Link to="/" className="text-xl sm:text-2xl font-bold tracking-tighter text-black shrink-0">
          BRAXTON.<span className="text-gray-400">OPT</span>
        </Link>

        <div className="flex items-center gap-2 md:gap-3">
          {!loading && isAdmin && (
            <Link
              to="/admin"
              className="flex items-center gap-2 px-3 py-2 hover:bg-gray-50 rounded-xl transition-colors text-gray-700 font-medium"
            >
              <Settings className="w-5 h-5" />
              <span className="hidden sm:inline text-sm">Адмін</span>
            </Link>
          )}

          {!loading && user && !isAdmin && !canViewPrices && (
            <button
              onClick={() => openAccessModal('register')}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition-colors"
            >
              <Clock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {isAccessExpired ? 'Доступ завершився' : 'Очікує доступу'}
              </span>
              <span className="sm:hidden">Статус</span>
            </button>
          )}

          {!loading && user && canViewPrices && !isAdmin && (
            <Link
              to="/orders"
              className="flex items-center gap-2 px-3 py-2 hover:bg-gray-50 rounded-xl transition-colors text-gray-700 font-medium"
              title="Мої замовлення"
            >
              <ClipboardList className="w-5 h-5" />
              <span className="hidden md:inline text-sm">Замовлення</span>
            </Link>
          )}

          {canViewPrices ? (
            <Link
              to="/cart"
              className="relative p-2.5 bg-gray-50 hover:bg-gray-100 rounded-xl transition-all border border-gray-100 group"
              title="Кошик"
            >
              <ShoppingCart className="w-5 h-5 text-gray-700 group-hover:text-black" />
              {cartCount > 0 && (
                <span className="absolute -top-2 -right-2 bg-black text-white text-[10px] font-bold w-5 h-5 flex items-center justify-center rounded-full shadow-lg border-2 border-white">
                  {cartCount}
                </span>
              )}
            </Link>
          ) : (
            !loading &&
            !user && (
              <button
                onClick={() => openAccessModal('register')}
                className="flex items-center gap-1.5 px-3 sm:px-4 py-2 bg-black text-white rounded-xl hover:bg-gray-800 transition-all font-bold text-xs sm:text-sm"
              >
                <Lock className="w-4 h-4" />
                <span>Отримати ціни</span>
              </button>
            )
          )}

          {loading && (
            <div className="w-5 h-5 border-2 border-gray-200 border-t-black rounded-full animate-spin" />
          )}

          {!loading &&
            (user ? (
              <button
                onClick={logout}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 hover:bg-gray-50 rounded-xl transition-colors text-gray-500 font-medium"
                title={profile?.displayName || profile?.phone || 'Вийти'}
              >
                <LogOut className="w-5 h-5" />
                <span className="hidden sm:inline text-sm">Вийти</span>
              </button>
            ) : (
              <button
                onClick={() => openAccessModal('login')}
                className="flex items-center gap-1.5 px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-900 rounded-xl transition-all font-semibold text-xs sm:text-sm"
                title="Увійти"
              >
                <LogIn className="w-4 h-4" />
                <span>Увійти</span>
              </button>
            ))}
        </div>
      </div>
    </nav>
  );
};
