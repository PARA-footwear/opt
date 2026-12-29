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
  Sparkles,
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
    vipDiscount,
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
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/"
            className="text-xl sm:text-2xl font-black tracking-tighter text-zinc-950 shrink-0 flex items-center gap-1"
          >
            <span>BRAXTON</span>
            <span className="text-emerald-600">.OPT</span>
          </Link>

          {canViewPrices && (
            <div className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-100 text-[11px] font-bold text-zinc-600">
              <span>$1 = {rate.toFixed(2)} ₴</span>
            </div>
          )}

          {vipDiscount > 0 && (
            <div className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-extrabold">
              <Sparkles className="w-3 h-3 text-amber-600" />
              <span>VIP -${vipDiscount}/пара</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5">
          {installPrompt && (
            <button
              onClick={handleInstallPwa}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-xs font-bold transition-colors"
              title="Встановити як додаток на телефон/ПК"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Додаток</span>
            </button>
          )}

          {!loading && isAdmin && (
            <Link
              to="/admin"
              className="flex items-center gap-2 px-3 py-2 bg-zinc-900 hover:bg-zinc-800 text-white rounded-xl transition-colors font-bold text-xs sm:text-sm"
            >
              <Settings className="w-4 h-4" />
              <span className="hidden sm:inline">Адмін</span>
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
              className="flex items-center gap-2 px-3 py-2 hover:bg-gray-100 rounded-xl transition-colors text-gray-700 font-semibold"
              title="Мої замовлення"
            >
              <ClipboardList className="w-5 h-5" />
              <span className="hidden md:inline text-sm">Замовлення</span>
            </Link>
          )}

          {canViewPrices ? (
            <Link
              to="/cart"
              className="relative p-2.5 bg-zinc-950 hover:bg-zinc-800 text-white rounded-xl transition-all shadow-sm group"
              title="Кошик"
            >
              <ShoppingCart className="w-5 h-5" />
              {cartCount > 0 && (
                <span className="absolute -top-2 -right-2 bg-emerald-500 text-zinc-950 text-[10px] font-black min-w-5 h-5 px-1 flex items-center justify-center rounded-full shadow-lg border-2 border-white">
                  {cartCount}
                </span>
              )}
            </Link>
          ) : (
            !loading &&
            !user && (
              <button
                onClick={() => openAccessModal('register')}
                className="flex items-center gap-1.5 px-3.5 sm:px-4 py-2 bg-zinc-950 text-white rounded-xl hover:bg-zinc-800 transition-all font-bold text-xs sm:text-sm shadow-sm"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Відкрити ціни</span>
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
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 hover:bg-gray-100 rounded-xl transition-colors text-gray-500 font-medium"
                title={profile?.displayName || profile?.phone || 'Вийти'}
              >
                <LogOut className="w-4 h-4 sm:w-5 sm:h-5" />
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
