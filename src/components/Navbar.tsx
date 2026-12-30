import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingCart,
  Settings,
  LogIn,
  LogOut,
  Lock,
  Clock,
  ClipboardList,
  Download,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/SettingsContext';
import { logout } from '../firebase';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const Navbar = ({ cartCount }: { cartCount: number }) => {
  const {
    user,
    profile,
    isAdmin,
    canViewPrices,
    isAccessExpired,
    loading,
    openAccessModal,
  } = useAuth();
  const { rate } = useCurrency();
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  };

  return (
    <nav className="sticky top-0 z-50 bg-white/90 backdrop-blur-xl border-b border-gray-200/70">
      <div className="max-w-[1560px] mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-1.5 sm:gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/"
            className="text-lg sm:text-2xl font-black tracking-tighter text-zinc-950 shrink-0 flex items-center gap-0.5 sm:gap-1"
          >
            <span>BRAXTON</span>
            <span className="text-emerald-600">.OPT</span>
          </Link>

          {canViewPrices && (
            <div className="hidden lg:inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-zinc-100 border border-zinc-200/70 text-[11px] font-bold text-zinc-700 tabular-nums">
              <span>$1 = {rate.toFixed(2)} ₴</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {installPrompt && (
            <button
              onClick={handleInstallPwa}
              className="hidden sm:inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-xs font-bold transition-colors duration-150"
              title="Встановити як додаток на телефон/ПК"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Додаток</span>
            </button>
          )}

          {!loading && isAdmin && (
            <Link
              to="/admin"
              className="inline-flex items-center justify-center gap-2 h-10 px-3.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded-xl transition-colors duration-150 font-bold text-xs sm:text-sm"
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Адмін</span>
            </Link>
          )}

          {!loading && user && !isAdmin && !canViewPrices && (
            <button
              onClick={() => openAccessModal('register')}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-xl text-xs font-bold transition-colors duration-150"
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">
                {isAccessExpired ? 'Доступ завершився' : 'Очікує доступу'}
              </span>
              <span className="sm:hidden">Статус</span>
            </button>
          )}

          {!loading && user && canViewPrices && !isAdmin && (
            <Link
              to="/orders"
              className="inline-flex items-center justify-center gap-2 h-10 px-2.5 sm:px-3 hover:bg-zinc-100 rounded-xl transition-colors duration-150 text-zinc-700 hover:text-zinc-950 font-semibold whitespace-nowrap"
              title="Мої замовлення"
              aria-label="Мої замовлення"
            >
              <ClipboardList className="w-4 h-4 shrink-0" />
              <span className="hidden md:inline text-sm">Замовлення</span>
            </Link>
          )}

          {canViewPrices ? (
            <Link
              to="/cart"
              className="relative inline-flex items-center justify-center w-10 h-10 bg-zinc-950 hover:bg-zinc-800 text-white rounded-xl transition-colors duration-150 shadow-sm group shrink-0"
              title="Кошик"
              aria-label="Кошик"
            >
              <ShoppingCart className="w-4 h-4" />
              {cartCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 bg-emerald-500 text-zinc-950 text-[10px] font-black tabular-nums min-w-5 h-5 px-1 flex items-center justify-center rounded-full shadow-sm border-2 border-white">
                  {cartCount}
                </span>
              )}
            </Link>
          ) : (
            !loading &&
            !user && (
              <button
                onClick={() => openAccessModal('register')}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-2.5 sm:px-4 bg-zinc-950 text-white rounded-xl hover:bg-zinc-800 transition-colors duration-150 font-bold text-xs sm:text-sm shadow-sm whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Відкрити ціни</span>
                <span className="sm:hidden">Ціни</span>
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
                className="inline-flex items-center justify-center gap-1.5 h-10 px-2.5 sm:px-3 hover:bg-zinc-100 rounded-xl transition-colors duration-150 text-zinc-600 hover:text-zinc-950 font-medium whitespace-nowrap shrink-0"
                title={profile?.displayName || profile?.phone || 'Вийти'}
                aria-label="Вийти"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline text-sm">Вийти</span>
              </button>
            ) : (
              <button
                onClick={() => openAccessModal('login')}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-2.5 sm:px-3.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-900 rounded-xl transition-colors duration-150 font-semibold text-xs sm:text-sm whitespace-nowrap shrink-0"
                title="Увійти"
              >
                <LogIn className="w-4 h-4 shrink-0" />
                <span>Увійти</span>
              </button>
            ))}
        </div>
      </div>
    </nav>
  );
};
