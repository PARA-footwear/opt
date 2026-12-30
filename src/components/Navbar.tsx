import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ShoppingBag,
  Settings,
  LogOut,
  Clock,
  Download,
} from 'lucide-react';
import { cn } from '@/src/lib/utils';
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
  const location = useLocation();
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
    <header className="sticky top-0 z-50 h-16 bg-white/90 backdrop-blur-md border-b border-[#E5E5E2]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-full flex items-center justify-between gap-4">
        {/* Left: Brand Logo */}
        <Link
          to="/"
          className="font-display text-lg sm:text-xl font-semibold uppercase tracking-[-0.04em] text-[#111111] shrink-0 flex items-baseline"
        >
          <span>BRAXTON</span>
          <span className="text-[#6E6E6B] font-medium">.OPT</span>
        </Link>

        {/* Center: Minimal Navigation Links */}
        <nav className="hidden md:flex items-center gap-7 text-xs uppercase tracking-[0.08em] font-medium">
          <Link
            to="/"
            className={cn(
              'py-1 transition-colors border-b',
              location.pathname === '/'
                ? 'text-[#111111] border-[#111111]'
                : 'text-[#6E6E6B] border-transparent hover:text-[#111111]'
            )}
          >
            Каталог
          </Link>

          {!loading && user && canViewPrices && !isAdmin && (
            <Link
              to="/orders"
              className={cn(
                'py-1 transition-colors border-b',
                location.pathname === '/orders'
                  ? 'text-[#111111] border-[#111111]'
                  : 'text-[#6E6E6B] border-transparent hover:text-[#111111]'
              )}
            >
              Замовлення
            </Link>
          )}

          {!loading && isAdmin && (
            <Link
              to="/admin"
              className={cn(
                'py-1 transition-colors border-b',
                location.pathname === '/admin'
                  ? 'text-[#111111] border-[#111111]'
                  : 'text-[#6E6E6B] border-transparent hover:text-[#111111]'
              )}
            >
              Адмін-панель
            </Link>
          )}

          {canViewPrices && (
            <span className="text-[11px] text-[#6E6E6B] tabular-nums pl-3 border-l border-[#E5E5E2] normal-case tracking-normal">
              $1 = {rate.toFixed(2)} ₴
            </span>
          )}
        </nav>

        {/* Right: Actions & Bag */}
        <div className="flex items-center gap-2 sm:gap-3">
          {installPrompt && (
            <button
              type="button"
              onClick={handleInstallPwa}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 border border-[#E5E5E2] hover:border-[#111111] text-[#111111] text-[11px] uppercase tracking-[0.06em] font-medium transition-colors"
              title="Встановити додаток"
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Додаток</span>
            </button>
          )}

          {!loading && isAdmin && (
            <Link
              to="/admin"
              className="md:hidden inline-flex items-center justify-center p-2 border border-[#E5E5E2] hover:border-[#111111] text-[#111111] transition-colors"
              title="Адмін-панель"
            >
              <Settings className="w-4 h-4" strokeWidth={1.5} />
            </Link>
          )}

          {!loading && user && canViewPrices && !isAdmin && (
            <Link
              to="/orders"
              className="md:hidden text-[11px] uppercase tracking-[0.06em] font-medium text-[#6E6E6B] hover:text-[#111111] px-2 py-1.5"
            >
              Замовлення
            </Link>
          )}

          {!loading && user && !isAdmin && !canViewPrices && (
            <button
              type="button"
              onClick={() => openAccessModal('register')}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#E5E5E2] hover:border-[#111111] bg-[#F3F3F1] text-[#111111] text-[11px] uppercase tracking-[0.06em] font-medium transition-colors"
            >
              <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">
                {isAccessExpired ? 'Доступ завершився' : 'На перевірці'}
              </span>
              <span className="sm:hidden">Статус</span>
            </button>
          )}

          {canViewPrices ? (
            <Link
              to="/cart"
              className="relative inline-flex items-center gap-2 px-3 py-2 border border-[#E5E5E2] hover:border-[#111111] text-[#111111] transition-colors"
              title="Заявка / Кошик"
            >
              <ShoppingBag className="w-4 h-4" strokeWidth={1.5} />
              <span className="hidden sm:inline text-xs uppercase tracking-[0.06em] font-medium">
                Заявка
              </span>
              {cartCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#111111] text-white text-[10px] font-medium tabular-nums flex items-center justify-center">
                  {cartCount}
                </span>
              )}
            </Link>
          ) : (
            !loading &&
            !user && (
              <>
                <button
                  type="button"
                  onClick={() => openAccessModal('login')}
                  className="px-2.5 sm:px-3 py-2 text-xs uppercase tracking-[0.06em] font-medium text-[#6E6E6B] hover:text-[#111111] transition-colors"
                >
                  Увійти
                </button>
                <button
                  type="button"
                  onClick={() => openAccessModal('register')}
                  className="px-3.5 sm:px-4 py-2 bg-[#111111] hover:bg-[#2A2A28] text-white text-[11px] sm:text-xs uppercase tracking-[0.06em] font-medium transition-colors"
                >
                  Відкрити ціни
                </button>
              </>
            )
          )}

          {loading && (
            <div className="w-4 h-4 border border-[#E5E5E2] border-t-[#111111] rounded-full animate-spin" />
          )}

          {!loading && user && (
            <button
              type="button"
              onClick={logout}
              className="p-2 text-[#6E6E6B] hover:text-[#111111] transition-colors"
              title={profile?.displayName || profile?.phone || 'Вийти'}
              aria-label="Вийти"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
