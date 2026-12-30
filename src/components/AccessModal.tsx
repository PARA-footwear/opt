import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Lock,
  Phone,
  Mail,
  KeyRound,
  User,
  MapPin,
  Store,
  Clock,
  CheckCircle2,
  Send,
  MessageCircle,
  ShieldAlert,
  ArrowLeft,
  Eye,
  EyeOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import { useAuth, type AuthModalTab } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import {
  db,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  increment,
  Timestamp,
  normalizePhone,
  isValidPhone,
  formatUaPhoneInput,
  signInWithEmailOrPhone,
  registerWithEmailAndPassword,
  resetPasswordByEmail,
  logout,
} from '../firebase';
import type { InviteCode, UserProfile } from '../types';
import { notifyAccessRequest } from '../services/telegram';
import { getStoredUtm, trackMetaEvent } from '../lib/tracking';

async function validateInviteCode(rawCode: string): Promise<InviteCode | null> {
  const code = rawCode.trim().toUpperCase();
  if (code.length < 4) return null;
  const snap = await getDoc(doc(db, 'invites', code));
  if (!snap.exists()) return null;
  const data = snap.data() as InviteCode;
  if (!data.active) return null;
  if (data.maxUses > 0 && data.usedCount >= data.maxUses) return null;
  if (data.expiresAt && data.expiresAt.toMillis() <= Date.now()) return null;
  return { ...data, code };
}

export const AccessModal = () => {
  const {
    user,
    profile,
    isAdmin,
    canViewPrices,
    isAccessExpired,
    accessModalOpen,
    accessModalTab,
    prefillInviteCode,
    closeAccessModal,
  } = useAuth();
  const { settings, getTelegramUrl, getViberUrl } = useSettings();

  const [tab, setTab] = useState<AuthModalTab>(accessModalTab);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Login form
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [forgotMode, setForgotMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);

  // Register / Request Access form
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regCity, setRegCity] = useState('');
  const [regBusiness, setRegBusiness] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  useEffect(() => {
    setTab(accessModalTab);
    setForgotMode(false);
    setResetSent(false);
    setFormError(null);
  }, [accessModalTab, accessModalOpen]);

  useEffect(() => {
    if (prefillInviteCode) {
      setInviteCode(prefillInviteCode);
    }
  }, [prefillInviteCode]);

  // Auto-close modal if user just got approved while modal was open
  useEffect(() => {
    if (accessModalOpen && canViewPrices) {
      closeAccessModal();
    }
  }, [accessModalOpen, canViewPrices, closeAccessModal]);

  // Escape key & body scroll lock
  useEffect(() => {
    if (!accessModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAccessModal();
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [accessModalOpen, closeAccessModal]);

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
      } else if (err.code === 'auth/operation-not-allowed') {
        setFormError('Вхід за паролем ще не увімкнено в Firebase Console');
      } else {
        setFormError('Помилка входу. Перевірте з’єднання з інтернетом та спробуйте ще раз.');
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
      let validInvite: InviteCode | null = null;
      const trimmedInvite = inviteCode.trim().toUpperCase();
      if (trimmedInvite) {
        validInvite = await validateInviteCode(trimmedInvite);
        if (!validInvite) {
          setFormError('Інвайт-код недійсний або термін його дії вичерпано');
          setSubmitting(false);
          return;
        }
      }

      const cred = await registerWithEmailAndPassword(cleanEmail, regPassword);
      const normalized = normalizePhone(regPhone);
      const displayPhone = `+${normalized}`;

      let accessExpiresAt: Timestamp | null = null;
      if (validInvite && validInvite.accessDurationHours > 0) {
        accessExpiresAt = Timestamp.fromMillis(
          Date.now() + validInvite.accessDurationHours * 60 * 60 * 1000
        );
      }

      const utm = getStoredUtm();
      const userProfile: UserProfile = {
        uid: cred.user.uid,
        email: cleanEmail,
        phone: displayPhone,
        displayName: regName.trim(),
        city: regCity.trim(),
        businessInfo: regBusiness.trim(),
        role: 'client',
        accessStatus: validInvite ? 'approved' : 'pending',
        accessExpiresAt,
        ...(validInvite ? { inviteCodeUsed: validInvite.code } : {}),
        ...(utm.utmSource ? { utmSource: utm.utmSource } : {}),
        ...(utm.utmCampaign ? { utmCampaign: utm.utmCampaign } : {}),
        createdAt: Timestamp.now(),
      };

      await setDoc(doc(db, 'users', cred.user.uid), userProfile);

      trackMetaEvent('Lead', {
        content_name: validInvite ? 'Wholesale Invite Activation' : 'Wholesale Access Request',
        ...(utm.utmSource ? { utm_source: utm.utmSource } : {}),
      });

      if (validInvite) {
        await updateDoc(doc(db, 'invites', validInvite.code), {
          usedCount: increment(1),
        }).catch((err) => console.warn('Could not increment invite count:', err));
      }

      // Notify manager in Telegram (non-blocking)
      notifyAccessRequest({
        webhookUrl: settings.telegramWebhookUrl,
        name: regName.trim(),
        phone: displayPhone,
        city: regCity.trim(),
        businessInfo: regBusiness.trim(),
        inviteCode: validInvite?.code,
        autoApproved: Boolean(validInvite),
      }).catch(() => {});

      if (validInvite) {
        toast.success('Доступ активовано! Оптові ціни вже відкриті.');
        closeAccessModal();
      } else {
        toast.success('Заявку надіслано! Очікуйте дзвінка менеджера.');
      }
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
      } else if (err.code === 'auth/operation-not-allowed') {
        setFormError('Реєстрацію за паролем ще не увімкнено в Firebase Console (Email/Password).');
      } else {
        setFormError('Не вдалося надіслати заявку. Перевірте дані та спробуйте ще раз.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {accessModalOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-3 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeAccessModal}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 16 }}
            className="relative bg-white rounded-3xl w-full max-w-md max-h-[92vh] overflow-y-auto shadow-2xl p-6 sm:p-7"
          >
            <button
              onClick={closeAccessModal}
              className="absolute top-4 right-4 p-2 hover:bg-gray-100 rounded-full transition-colors"
              aria-label="Закрити"
            >
              <X className="w-5 h-5 text-gray-500" />
            </button>

            {/* Logged in, waiting for approval / expired / revoked */}
            {user && !canViewPrices && !isAdmin ? (
              <div className="space-y-6 pt-2">
                <div className="text-center space-y-3">
                  <div
                    className={cn(
                      'w-16 h-16 rounded-2xl mx-auto flex items-center justify-center',
                      isAccessExpired || profile?.accessStatus === 'revoked' || profile?.accessStatus === 'rejected'
                        ? 'bg-red-50 text-red-600'
                        : 'bg-amber-50 text-amber-600'
                    )}
                  >
                    {isAccessExpired || profile?.accessStatus === 'revoked' || profile?.accessStatus === 'rejected' ? (
                      <ShieldAlert className="w-8 h-8" />
                    ) : (
                      <Clock className="w-8 h-8" />
                    )}
                  </div>

                  <h2 className="text-2xl font-bold text-gray-900">
                    {isAccessExpired
                      ? 'Тимчасовий доступ завершився'
                      : profile?.accessStatus === 'revoked'
                      ? 'Доступ тимчасово закрито'
                      : profile?.accessStatus === 'rejected'
                      ? 'Заявку не підтверджено'
                      : 'Заявку на доступ прийнято!'}
                  </h2>

                  <p className="text-sm text-gray-500 leading-relaxed">
                    {isAccessExpired
                      ? 'Термін дії гостьового прайсу закінчився. Напишіть менеджеру, щоб отримати постійний доступ оптового партнера.'
                      : profile?.accessStatus === 'revoked' || profile?.accessStatus === 'rejected'
                      ? 'Зв’яжіться з менеджером, якщо вважаєте, що сталася помилка або хочете уточнити умови опту.'
                      : 'Наш менеджер зателефонує вам найближчим часом для підтвердження та відкриє доступ до оптових цін.'}
                  </p>

                  {profile?.phone && (
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-gray-100 rounded-xl text-xs font-bold text-gray-700">
                      <Phone className="w-3.5 h-3.5" />
                      {profile.phone}
                    </div>
                  )}
                </div>

                {/* Quick contact buttons */}
                <div className="space-y-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-gray-400 text-center">
                    Потрібен доступ швидше? Напишіть нам
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {tgUrl ? (
                      <a
                        href={tgUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#229ED9] hover:bg-[#1b8cc2] text-white font-bold text-sm transition-colors"
                      >
                        <Send className="w-4 h-4" />
                        Telegram
                      </a>
                    ) : null}
                    {viberUrl ? (
                      <a
                        href={viberUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#7360F2] hover:bg-[#5e4ce0] text-white font-bold text-sm transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" />
                        Viber
                      </a>
                    ) : null}
                  </div>
                  {!tgUrl && !viberUrl && settings.managerPhone && (
                    <a
                      href={`tel:${settings.managerPhone}`}
                      className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-black text-white font-bold text-sm hover:bg-gray-800 transition-colors"
                    >
                      <Phone className="w-4 h-4" />
                      {settings.managerPhone}
                    </a>
                  )}
                  {!tgUrl && !viberUrl && !settings.managerPhone && (
                    <p className="text-xs text-center text-gray-400">
                      Очікуйте повідомлення від менеджера на ваш номер.
                    </p>
                  )}
                </div>

                <div className="pt-2 flex items-center justify-between text-xs">
                  <button
                    onClick={closeAccessModal}
                    className="text-gray-500 hover:text-black font-medium"
                  >
                    Продовжити перегляд каталогу
                  </button>
                  <button
                    onClick={() => logout()}
                    className="text-red-500 hover:text-red-700 font-bold"
                  >
                    Вийти з акаунта
                  </button>
                </div>
              </div>
            ) : (
              /* Guest: Register / Login tabs */
              <div className="space-y-5">
                <div className="space-y-1.5 pr-8">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-gray-100 rounded-lg text-[10px] font-bold uppercase tracking-widest text-gray-600">
                    <Lock className="w-3 h-3" />
                    B2B Оптовий портал
                  </div>
                  <h2 className="text-2xl font-bold text-gray-900">
                    {tab === 'login' ? 'Вхід для партнерів' : 'Отримати оптові ціни'}
                  </h2>
                  <p className="text-xs text-gray-500">
                    {tab === 'login'
                      ? forgotMode
                        ? 'Введіть ваш Email — ми надішлемо посилання для створення нового пароля'
                        : 'Увійдіть за Email (або телефоном) та паролем'
                      : 'Залиште заявку — наш менеджер зателефонує вам та відкриє доступ до цін'}
                  </p>
                </div>

                {/* Tab switcher */}
                <div className="grid grid-cols-2 bg-gray-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('register');
                      setForgotMode(false);
                      setFormError(null);
                    }}
                    className={cn(
                      'py-2 rounded-lg text-xs font-bold transition-all',
                      tab !== 'login' ? 'bg-white text-black shadow-sm' : 'text-gray-500 hover:text-black'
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
                      'py-2 rounded-lg text-xs font-bold transition-all',
                      tab === 'login' ? 'bg-white text-black shadow-sm' : 'text-gray-500 hover:text-black'
                    )}
                  >
                    Вже є доступ
                  </button>
                </div>

                {formError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
                    <span>{formError}</span>
                  </div>
                )}

                {tab === 'login' ? (
                  forgotMode ? (
                    <div className="space-y-4">
                      {resetSent ? (
                        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-center space-y-2">
                          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                          <p className="font-bold text-sm text-emerald-950">Запит надіслано!</p>
                          <p className="text-xs text-emerald-800 leading-relaxed">
                            Якщо акаунт із поштою <strong>{resetEmail}</strong> зареєстровано,
                            лист уже в дорозі. Обов'язково перевірте папку <strong>«Спам»</strong>{' '}
                            (відправник <code>noreply@...firebaseapp.com</code>).
                          </p>
                          <p className="text-[11px] text-emerald-700/80">
                            Якщо ви реєструвалися раніше лише за телефоном без Email — напишіть менеджеру.
                          </p>
                        </div>
                      ) : (
                        <form onSubmit={handleResetPassword} className="space-y-4">
                          <div className="space-y-1.5">
                            <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                              Ваш Email
                            </label>
                            <div className="relative">
                              <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                              <input
                                required
                                type="email"
                                value={resetEmail}
                                onChange={(e) => setResetEmail(e.target.value)}
                                placeholder="name@gmail.com"
                                className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                              />
                            </div>
                          </div>

                          <button
                            type="submit"
                            disabled={submitting}
                            className="w-full bg-black hover:bg-gray-800 text-white py-3.5 rounded-xl font-bold text-sm transition-all disabled:opacity-50"
                          >
                            {submitting ? 'Надсилаємо...' : 'Надіслати посилання на пошту'}
                          </button>
                        </form>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setForgotMode(false);
                          setResetSent(false);
                        }}
                        className="w-full py-2 text-xs font-bold text-gray-500 hover:text-black inline-flex items-center justify-center gap-1.5"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Повернутися до входу
                      </button>
                    </div>
                  ) : (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                        Email (або номер телефону)
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          required
                          type="text"
                          value={loginIdentifier}
                          onChange={(e) => setLoginIdentifier(e.target.value)}
                          placeholder="name@gmail.com"
                          className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                          Пароль
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotMode(true);
                            setResetSent(false);
                            if (loginIdentifier.includes('@')) setResetEmail(loginIdentifier);
                          }}
                          className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900"
                        >
                          Забули пароль?
                        </button>
                      </div>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          required
                          type={showPassword ? 'text' : 'password'}
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="••••••"
                          className="w-full pl-10 pr-11 py-3 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700"
                          aria-label={showPassword ? 'Сховати пароль' : 'Показати пароль'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full bg-black hover:bg-gray-800 text-white py-3.5 rounded-xl font-bold text-sm transition-all disabled:opacity-50"
                    >
                      {submitting ? 'Входимо...' : 'Увійти'}
                    </button>
                  </form>
                  )
                ) : (
                  <form onSubmit={handleRegister} className="space-y-3.5">
                    {inviteCode && (
                      <div className="p-3 bg-green-50 border border-green-200 rounded-xl flex items-center gap-2 text-xs text-green-800 font-medium">
                        <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
                        <span>
                          Інвайт-код <strong>{inviteCode}</strong> застосовано — ціни відкриються одразу!
                        </span>
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                        Ваше ім'я *
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          required
                          type="text"
                          value={regName}
                          onChange={(e) => setRegName(e.target.value)}
                          placeholder="Олександр"
                          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                        Email (для входу та відновлення пароля) *
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          required
                          type="email"
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          placeholder="name@gmail.com"
                          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                          Телефон *
                        </label>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            required
                            type="tel"
                            inputMode="tel"
                            maxLength={19}
                            value={regPhone}
                            onChange={(e) => setRegPhone(formatUaPhoneInput(e.target.value))}
                            placeholder="+380 (67) 123-45-67"
                            className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                          Місто
                        </label>
                        <div className="relative">
                          <MapPin className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={regCity}
                            onChange={(e) => setRegCity(e.target.value)}
                            placeholder="Київ / Одеса"
                            className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                        Магазин / Instagram / торгова точка
                      </label>
                      <div className="relative">
                        <Store className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={regBusiness}
                          onChange={(e) => setRegBusiness(e.target.value)}
                          placeholder="@my_shoes_shop або назва магазину"
                          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                        Придумайте пароль (від 6 символів) *
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          required
                          minLength={6}
                          type={showPassword ? 'text' : 'password'}
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          placeholder="Мінімум 6 символів"
                          className="w-full pl-10 pr-11 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700"
                          aria-label={showPassword ? 'Сховати пароль' : 'Показати пароль'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full bg-black hover:bg-gray-800 text-white py-3.5 rounded-xl font-bold text-sm transition-all disabled:opacity-50 mt-1"
                    >
                      {submitting ? 'Надсилаємо...' : 'Подати заявку на оптовий доступ'}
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
