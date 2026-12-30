import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Clock,
  CheckCircle2,
  ShieldAlert,
  ArrowLeft,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import { useAuth, type AuthModalTab } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import {
  db,
  doc,
  setDoc,
  Timestamp,
  normalizePhone,
  isValidPhone,
  formatUaPhoneInput,
  signInWithEmailOrPhone,
  registerWithEmailAndPassword,
  resetPasswordByEmail,
  signInWithGoogle,
  logout,
} from '../firebase';
import type { UserProfile } from '../types';
import { notifyAccessRequest } from '../services/telegram';
import { getStoredUtm, trackMetaEvent } from '../lib/tracking';

export const AccessModal = () => {
  const {
    user,
    profile,
    isAdmin,
    canViewPrices,
    isAccessExpired,
    accessModalOpen,
    accessModalTab,
    closeAccessModal,
  } = useAuth();
  const { settings, getTelegramUrl, getViberUrl } = useSettings();

  const [tab, setTab] = useState<AuthModalTab>(accessModalTab);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Login form
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [forgotMode, setForgotMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);

  // Register form
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regCity, setRegCity] = useState('');
  const [regBusiness, setRegBusiness] = useState('');
  const [regPassword, setRegPassword] = useState('');

  useEffect(() => {
    setTab(accessModalTab);
    setForgotMode(false);
    setResetSent(false);
    setFormError(null);
  }, [accessModalTab, accessModalOpen]);

  useEffect(() => {
    if (accessModalOpen && canViewPrices) {
      closeAccessModal();
    }
  }, [accessModalOpen, canViewPrices, closeAccessModal]);

  const tgUrl = getTelegramUrl(
    profile?.phone
      ? `Добрий день! Я подав(ла) заявку на оптовий доступ BRAXTON.OPT. Телефон: ${profile.phone}`
      : 'Добрий день! Хочу отримати оптовий доступ до прайсу BRAXTON.OPT.'
  );
  const viberUrl = getViberUrl();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanId = loginIdentifier.trim();
    if (!cleanId) {
      setFormError('Введіть Email або номер телефону');
      return;
    }
    if (!cleanId.includes('@') && !isValidPhone(cleanId)) {
      setFormError('Введіть коректний Email або номер телефону');
      return;
    }
    setSubmitting(true);
    try {
      await signInWithEmailOrPhone(cleanId, loginPassword);
      toast.success('Вхід виконано');
    } catch (err: any) {
      console.error('Login error:', err);
      if (
        err.code === 'auth/invalid-credential' ||
        err.code === 'auth/wrong-password' ||
        err.code === 'auth/user-not-found' ||
        err.code === 'auth/invalid-email'
      ) {
        setFormError('Невірний Email/телефон або пароль');
      } else if (err.code === 'auth/too-many-requests') {
        setFormError('Забагато невдалих спроб. Зачекайте кілька хвилин або скиньте пароль.');
      } else {
        setFormError(`Помилка входу (${err.code || 'unknown'}). Спробуйте ще раз.`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const email = resetEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      setFormError('Введіть коректний Email');
      return;
    }
    setSubmitting(true);
    try {
      await resetPasswordByEmail(email);
      setResetSent(true);
      toast.success('Запит на скидання пароля надіслано');
    } catch (err: any) {
      console.error('Reset password error:', err);
      if (err.code === 'auth/user-not-found') {
        setFormError('Акаунт з таким Email не знайдено');
      } else if (err.code === 'auth/invalid-email') {
        setFormError('Некоректний формат Email');
      } else if (err.code === 'auth/too-many-requests') {
        setFormError('Забагато запитів. Спробуйте через кілька хвилин.');
      } else {
        setFormError(`Не вдалося надіслати лист (${err.code || err.message || 'error'}).`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!regName.trim()) {
      setFormError("Введіть ваше ім'я");
      return;
    }
    const cleanEmail = regEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setFormError('Введіть коректний Email (потрібен для входу та відновлення пароля)');
      return;
    }
    if (!isValidPhone(regPhone)) {
      setFormError('Введіть коректний український номер телефону, напр. +380 (67) 123-45-67');
      return;
    }
    if (regPassword.length < 6) {
      setFormError('Пароль має містити щонайменше 6 символів');
      return;
    }

    setSubmitting(true);
    try {
      const cred = await registerWithEmailAndPassword(cleanEmail, regPassword);
      const normalized = normalizePhone(regPhone);
      const displayPhone = `+${normalized}`;

      const utm = getStoredUtm();
      const userProfile: UserProfile = {
        uid: cred.user.uid,
        email: cleanEmail,
        phone: displayPhone,
        displayName: regName.trim(),
        city: regCity.trim(),
        businessInfo: regBusiness.trim(),
        role: 'client',
        accessStatus: 'pending',
        accessExpiresAt: null,
        ...(utm.utmSource ? { utmSource: utm.utmSource } : {}),
        ...(utm.utmCampaign ? { utmCampaign: utm.utmCampaign } : {}),
        createdAt: Timestamp.now(),
      };

      await setDoc(doc(db, 'users', cred.user.uid), userProfile);

      trackMetaEvent('Lead', {
        content_name: 'Wholesale Access Request',
        ...(utm.utmSource ? { utm_source: utm.utmSource } : {}),
      });

      notifyAccessRequest({
        webhookUrl: settings.telegramWebhookUrl,
        name: regName.trim(),
        phone: displayPhone,
        city: regCity.trim(),
        businessInfo: regBusiness.trim(),
        autoApproved: false,
      }).catch(() => {});

      toast.success('Заявку надіслано! Очікуйте дзвінка менеджера.');
    } catch (err: any) {
      console.error('Register error:', err);
      if (err.code === 'auth/email-already-in-use') {
        setFormError('Цей Email вже зареєстрований. Увійдіть або натисніть «Забули пароль?».');
        setLoginIdentifier(cleanEmail);
        setTab('login');
      } else if (err.code === 'auth/invalid-email') {
        setFormError('Некоректний формат Email');
      } else if (err.code === 'auth/weak-password') {
        setFormError('Занадто простий пароль — введіть мінімум 6 символів');
      } else {
        setFormError(`Не вдалося надіслати заявку (${err.code || err.message || 'error'}).`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch {
      // handled inside signInWithGoogle
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full py-2.5 bg-transparent border-b border-[#D4D4D2] focus:border-[#111111] outline-none text-sm text-[#111111] placeholder:text-[#A1A19D] transition-colors';

  return (
    <AnimatePresence>
      {accessModalOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-3 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeAccessModal}
            className="absolute inset-0 bg-black/50"
          />

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="relative bg-white border border-[#E5E5E2] w-full max-w-md max-h-[92vh] overflow-y-auto p-6 sm:p-8"
          >
            <button
              onClick={closeAccessModal}
              className="absolute top-5 right-5 p-1.5 text-[#6E6E6B] hover:text-[#111111] transition-colors"
              aria-label="Закрити"
            >
              <X className="w-5 h-5" strokeWidth={1.5} />
            </button>

            {user && !canViewPrices && !isAdmin ? (
              <div className="space-y-6 pt-2">
                <div className="space-y-3">
                  <div className="w-10 h-10 bg-[#F3F3F1] border border-[#E5E5E2] flex items-center justify-center text-[#111111]">
                    {isAccessExpired ||
                    profile?.accessStatus === 'revoked' ||
                    profile?.accessStatus === 'rejected' ? (
                      <ShieldAlert className="w-5 h-5" strokeWidth={1.5} />
                    ) : (
                      <Clock className="w-5 h-5" strokeWidth={1.5} />
                    )}
                  </div>

                  <h2 className="font-display text-2xl font-medium text-[#111111]">
                    {isAccessExpired
                      ? 'Тимчасовий доступ завершився'
                      : profile?.accessStatus === 'revoked'
                        ? 'Доступ тимчасово закрито'
                        : profile?.accessStatus === 'rejected'
                          ? 'Заявку не підтверджено'
                          : 'Заявку на доступ прийнято'}
                  </h2>

                  <p className="text-xs text-[#6E6E6B] leading-relaxed">
                    {isAccessExpired
                      ? 'Термін дії доступу закінчився. Зв’яжіться з менеджером для продовження.'
                      : profile?.accessStatus === 'revoked' || profile?.accessStatus === 'rejected'
                        ? 'Зв’яжіться з менеджером, якщо хочете уточнити умови співпраці.'
                        : 'Наш менеджер зателефонує вам найближчим часом для підтвердження та відкриє оптові ціни.'}
                  </p>

                  {profile?.phone && (
                    <div className="text-xs font-medium text-[#111111] tabular-nums pt-1">
                      {profile.phone}
                    </div>
                  )}
                </div>

                {(tgUrl || viberUrl || settings.managerPhone) && (
                  <div className="border-t border-[#E5E5E2] pt-4 space-y-2.5">
                    <p className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                      Зв’язок з менеджером
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {tgUrl && (
                        <a
                          href={tgUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 text-center py-2.5 px-4 bg-[#111111] hover:bg-[#2A2A28] text-white text-xs uppercase tracking-[0.08em] font-medium transition-colors"
                        >
                          Telegram
                        </a>
                      )}
                      {viberUrl && (
                        <a
                          href={viberUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 text-center py-2.5 px-4 border border-[#111111] hover:bg-[#F3F3F1] text-[#111111] text-xs uppercase tracking-[0.08em] font-medium transition-colors"
                        >
                          Viber
                        </a>
                      )}
                      {!tgUrl && !viberUrl && settings.managerPhone && (
                        <a
                          href={`tel:${settings.managerPhone}`}
                          className="w-full text-center py-2.5 px-4 bg-[#111111] text-white text-xs uppercase tracking-[0.08em] font-medium tabular-nums"
                        >
                          {settings.managerPhone}
                        </a>
                      )}
                    </div>
                  </div>
                )}

                <div className="border-t border-[#E5E5E2] pt-4 flex items-center justify-between text-xs">
                  <button
                    onClick={closeAccessModal}
                    className="text-[#6E6E6B] hover:text-[#111111] transition-colors"
                  >
                    Продовжити перегляд
                  </button>
                  <button
                    onClick={() => logout()}
                    className="text-[#111111] underline underline-offset-4 hover:text-[#6E6E6B] transition-colors"
                  >
                    Вийти
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="space-y-1.5 pr-8">
                  <div className="text-[10px] uppercase tracking-[0.12em] text-[#6E6E6B]">
                    B2B Оптовий портал
                  </div>
                  <h2 className="font-display text-2xl font-medium text-[#111111]">
                    {tab === 'login' ? 'Вхід для партнерів' : 'Заявка на оптовий доступ'}
                  </h2>
                  <p className="text-xs text-[#6E6E6B] leading-relaxed">
                    {tab === 'login'
                      ? forgotMode
                        ? 'Введіть Email — надішлемо посилання для створення нового пароля'
                        : 'Увійдіть за Email (або телефоном) та паролем'
                      : 'Залиште контакти — менеджер зателефонує та відкриє оптові ціни'}
                  </p>
                </div>

                {/* Minimalist Tab Switcher */}
                <div className="grid grid-cols-2 border-b border-[#E5E5E2]">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('register');
                      setForgotMode(false);
                      setFormError(null);
                    }}
                    className={cn(
                      'pb-2.5 text-xs uppercase tracking-[0.08em] font-medium border-b-2 -mb-px transition-colors',
                      tab !== 'login'
                        ? 'border-[#111111] text-[#111111]'
                        : 'border-transparent text-[#6E6E6B] hover:text-[#111111]'
                    )}
                  >
                    Заявка на доступ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('login');
                      setForgotMode(false);
                      setFormError(null);
                    }}
                    className={cn(
                      'pb-2.5 text-xs uppercase tracking-[0.08em] font-medium border-b-2 -mb-px transition-colors',
                      tab === 'login'
                        ? 'border-[#111111] text-[#111111]'
                        : 'border-transparent text-[#6E6E6B] hover:text-[#111111]'
                    )}
                  >
                    Вже є доступ
                  </button>
                </div>

                {formError && (
                  <div className="p-3 bg-[#F3F3F1] border-l-2 border-[#111111] text-[#111111] text-xs flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                    <span>{formError}</span>
                  </div>
                )}

                {tab === 'login' ? (
                  forgotMode ? (
                    <div className="space-y-5">
                      {resetSent ? (
                        <div className="bg-[#F3F3F1] border border-[#E5E5E2] p-4 space-y-2">
                          <div className="flex items-center gap-2 text-xs font-medium text-[#111111] uppercase tracking-[0.06em]">
                            <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                            <span>Запит надіслано</span>
                          </div>
                          <p className="text-xs text-[#6E6E6B] leading-relaxed">
                            Якщо акаунт із поштою <strong className="text-[#111111]">{resetEmail}</strong>{' '}
                            існує, лист уже в дорозі. Перевірте також папку «Спам».
                          </p>
                        </div>
                      ) : (
                        <form onSubmit={handleResetPassword} className="space-y-5">
                          <div className="space-y-1">
                            <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                              Ваш Email
                            </label>
                            <input
                              required
                              type="email"
                              value={resetEmail}
                              onChange={(e) => setResetEmail(e.target.value)}
                              placeholder="name@gmail.com"
                              className={inputClass}
                            />
                          </div>

                          <button
                            type="submit"
                            disabled={submitting}
                            className="w-full bg-[#111111] hover:bg-[#2A2A28] text-white py-3.5 text-xs uppercase tracking-[0.08em] font-medium transition-colors disabled:opacity-40"
                          >
                            {submitting ? 'Надсилаємо...' : 'Надіслати посилання'}
                          </button>
                        </form>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setForgotMode(false);
                          setResetSent(false);
                        }}
                        className="w-full py-2 text-xs text-[#6E6E6B] hover:text-[#111111] inline-flex items-center justify-center gap-1.5"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Повернутися до входу
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleLogin} className="space-y-5">
                      <div className="space-y-1">
                        <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                          Email або телефон
                        </label>
                        <input
                          required
                          type="text"
                          value={loginIdentifier}
                          onChange={(e) => setLoginIdentifier(e.target.value)}
                          placeholder="name@gmail.com"
                          className={inputClass}
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                            Пароль
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setForgotMode(true);
                              setResetSent(false);
                              if (loginIdentifier.includes('@')) setResetEmail(loginIdentifier);
                            }}
                            className="text-[11px] text-[#6E6E6B] hover:text-[#111111] underline underline-offset-4"
                          >
                            Забули пароль?
                          </button>
                        </div>
                        <input
                          required
                          type="password"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="••••••"
                          className={inputClass}
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full bg-[#111111] hover:bg-[#2A2A28] text-white py-3.5 text-xs uppercase tracking-[0.08em] font-medium transition-colors disabled:opacity-40"
                      >
                        {submitting ? 'Входимо...' : 'Увійти'}
                      </button>

                      <div className="border-t border-[#E5E5E2] pt-4">
                        <button
                          type="button"
                          onClick={handleGoogleSignIn}
                          disabled={submitting}
                          className="w-full py-2.5 border border-[#E5E5E2] hover:border-[#111111] text-[#6E6E6B] hover:text-[#111111] text-xs font-medium transition-colors"
                        >
                          Увійти через Google (для адміністратора)
                        </button>
                      </div>
                    </form>
                  )
                ) : (
                  <form onSubmit={handleRegister} className="space-y-4">
                    <div className="space-y-1">
                      <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                        Ім'я *
                      </label>
                      <input
                        required
                        type="text"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="Олександр"
                        className={inputClass}
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                        Email (для входу та відновлення пароля) *
                      </label>
                      <input
                        required
                        type="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="name@gmail.com"
                        className={inputClass}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                          Телефон *
                        </label>
                        <input
                          required
                          type="tel"
                          inputMode="tel"
                          maxLength={19}
                          value={regPhone}
                          onChange={(e) => setRegPhone(formatUaPhoneInput(e.target.value))}
                          placeholder="+380 (67) 123-45-67"
                          className={cn(inputClass, 'tabular-nums')}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                          Місто
                        </label>
                        <input
                          type="text"
                          value={regCity}
                          onChange={(e) => setRegCity(e.target.value)}
                          placeholder="Київ / Одеса"
                          className={inputClass}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                        Магазин / Instagram
                      </label>
                      <input
                        type="text"
                        value={regBusiness}
                        onChange={(e) => setRegBusiness(e.target.value)}
                        placeholder="@my_shoes_shop або назва"
                        className={inputClass}
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] uppercase tracking-[0.08em] text-[#6E6E6B]">
                        Пароль (від 6 символів) *
                      </label>
                      <input
                        required
                        minLength={6}
                        type="password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Мінімум 6 символів"
                        className={inputClass}
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full bg-[#111111] hover:bg-[#2A2A28] text-white py-3.5 text-xs uppercase tracking-[0.08em] font-medium transition-colors disabled:opacity-40 mt-2"
                    >
                      {submitting ? 'Надсилаємо...' : 'Подати заявку на доступ'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
