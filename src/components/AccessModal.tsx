import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Lock,
  Phone,
  KeyRound,
  User,
  MapPin,
  Store,
  Ticket,
  Clock,
  CheckCircle2,
  Send,
  MessageCircle,
  ShieldAlert,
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
  phoneToAuthEmail,
  signInWithPhoneAndPassword,
  registerWithPhoneAndPassword,
  signInWithGoogle,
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

  // Login form
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register / Request Access form
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regCity, setRegCity] = useState('');
  const [regBusiness, setRegBusiness] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  // Activate invite for already logged-in pending user
  const [pendingInviteInput, setPendingInviteInput] = useState('');

  useEffect(() => {
    setTab(accessModalTab);
  }, [accessModalTab, accessModalOpen]);

  useEffect(() => {
    if (prefillInviteCode) {
      setInviteCode(prefillInviteCode);
      setPendingInviteInput(prefillInviteCode);
    }
  }, [prefillInviteCode]);

  // Auto-close modal if user just got approved while modal was open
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
    if (!isValidPhone(loginPhone)) {
      toast.error('Введіть коректний номер телефону');
      return;
    }
    setSubmitting(true);
    try {
      await signInWithPhoneAndPassword(loginPhone, loginPassword);
      toast.success('Вхід виконано');
    } catch (err: any) {
      console.error('Phone login error:', err);
      if (
        err.code === 'auth/invalid-credential' ||
        err.code === 'auth/wrong-password' ||
        err.code === 'auth/user-not-found'
      ) {
        toast.error('Невірний номер телефону або пароль');
      } else if (err.code === 'auth/operation-not-allowed') {
        toast.error('Вхід за паролем ще не увімкнено в Firebase Console');
      } else {
        toast.error('Помилка входу. Спробуйте ще раз.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim()) {
      toast.error("Введіть ваше ім'я");
      return;
    }
    if (!isValidPhone(regPhone)) {
      toast.error('Введіть коректний номер телефону (наприклад, +380671234567)');
      return;
    }
    if (regPassword.length < 6) {
      toast.error('Пароль має містити щонайменше 6 символів');
      return;
    }

    setSubmitting(true);
    try {
      let validInvite: InviteCode | null = null;
      const trimmedInvite = inviteCode.trim().toUpperCase();
      if (trimmedInvite) {
        validInvite = await validateInviteCode(trimmedInvite);
        if (!validInvite) {
          toast.error('Інвайт-код недійсний або термін його дії вичерпано');
          setSubmitting(false);
          return;
        }
      }

      const cred = await registerWithPhoneAndPassword(regPhone, regPassword);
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
        email: phoneToAuthEmail(regPhone),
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
        toast.success('Заявку надіслано! Очікуйте підтвердження менеджера.');
      }
    } catch (err: any) {
      console.error('Register error:', err);
      if (err.code === 'auth/email-already-in-use') {
        toast.error('Цей номер телефону вже зареєстрований. Спробуйте увійти.');
        setLoginPhone(regPhone);
        setTab('login');
      } else if (err.code === 'auth/operation-not-allowed') {
        toast.error('Реєстрацію за паролем ще не увімкнено в Firebase Console (Email/Password).');
      } else {
        toast.error('Не вдалося надіслати заявку. Спробуйте ще раз.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivateInviteForExistingUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const code = pendingInviteInput.trim().toUpperCase();
    if (!code) {
      toast.error('Введіть інвайт-код');
      return;
    }

    setSubmitting(true);
    try {
      const validInvite = await validateInviteCode(code);
      if (!validInvite) {
        toast.error('Інвайт-код недійсний або термін його дії вичерпано');
        setSubmitting(false);
        return;
      }

      let accessExpiresAt: Timestamp | null = null;
      if (validInvite.accessDurationHours > 0) {
        accessExpiresAt = Timestamp.fromMillis(
          Date.now() + validInvite.accessDurationHours * 60 * 60 * 1000
        );
      }

      await updateDoc(doc(db, 'users', user.uid), {
        accessStatus: 'approved',
        inviteCodeUsed: validInvite.code,
        accessExpiresAt,
      });

      await updateDoc(doc(db, 'invites', validInvite.code), {
        usedCount: increment(1),
      }).catch(() => {});

      toast.success('Інвайт активовано! Оптові ціни відкрито.');
      closeAccessModal();
    } catch (err) {
      console.error('Invite activation error:', err);
      toast.error('Не вдалося активувати інвайт-код');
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
                      : 'Менеджер перевірить ваші дані та відкриє оптові ціни. Як тільки доступ буде підтверджено — ціни з’являться автоматично.'}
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

                {/* Invite code activation for pending/expired users */}
                {profile?.accessStatus === 'pending' && (
                  <form
                    onSubmit={handleActivateInviteForExistingUser}
                    className="pt-4 border-t border-gray-100 space-y-2.5"
                  >
                    <label className="text-[11px] font-bold uppercase tracking-widest text-gray-400 block">
                      Отримали інвайт-код від менеджера?
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={pendingInviteInput}
                        onChange={(e) => setPendingInviteInput(e.target.value.toUpperCase())}
                        placeholder="Введіть код"
                        className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm font-bold uppercase tracking-wider"
                      />
                      <button
                        type="submit"
                        disabled={submitting}
                        className="px-4 py-2.5 bg-black text-white rounded-xl text-sm font-bold hover:bg-gray-800 transition-colors disabled:opacity-50"
                      >
                        Активувати
                      </button>
                    </div>
                  </form>
                )}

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
                      ? 'Увійдіть за номером телефону та паролем'
                      : 'Заповніть коротку форму — доступ відкривається після швидкої перевірки'}
                  </p>
                </div>

                {/* Tab switcher */}
                <div className="grid grid-cols-2 bg-gray-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setTab('register')}
                    className={cn(
                      'py-2 rounded-lg text-xs font-bold transition-all',
                      tab !== 'login' ? 'bg-white text-black shadow-sm' : 'text-gray-500 hover:text-black'
                    )}
                  >
                    Заявка на доступ
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('login')}
                    className={cn(
                      'py-2 rounded-lg text-xs font-bold transition-all',
                      tab === 'login' ? 'bg-white text-black shadow-sm' : 'text-gray-500 hover:text-black'
                    )}
                  >
                    Вже є доступ
                  </button>
                </div>

                {tab === 'login' ? (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                        Номер телефону
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          required
                          type="tel"
                          value={loginPhone}
                          onChange={(e) => setLoginPhone(e.target.value)}
                          placeholder="+380 67 123 45 67"
                          className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                        Пароль
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          required
                          type="password"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="••••••"
                          className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full bg-black hover:bg-gray-800 text-white py-3.5 rounded-xl font-bold text-sm transition-all disabled:opacity-50"
                    >
                      {submitting ? 'Входимо...' : 'Увійти'}
                    </button>

                    <div className="relative py-1">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-gray-100" />
                      </div>
                      <div className="relative flex justify-center text-[10px] uppercase tracking-widest">
                        <span className="bg-white px-2 text-gray-400 font-bold">або</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={submitting}
                      className="w-full py-3 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 font-semibold text-xs transition-colors flex items-center justify-center gap-2"
                    >
                      <span>Увійти через Google (для адміністратора)</span>
                    </button>
                  </form>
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
                            value={regPhone}
                            onChange={(e) => setRegPhone(e.target.value)}
                            placeholder="+380..."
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
                          type="password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          placeholder="Мінімум 6 символів"
                          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                        Інвайт-код (якщо є)
                      </label>
                      <div className="relative">
                        <Ticket className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={inviteCode}
                          onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                          placeholder="Необов'язково"
                          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm uppercase tracking-wider font-medium"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full bg-black hover:bg-gray-800 text-white py-3.5 rounded-xl font-bold text-sm transition-all disabled:opacity-50 mt-1"
                    >
                      {submitting
                        ? 'Надсилаємо...'
                        : inviteCode.trim()
                        ? 'Активувати доступ і показати ціни'
                        : 'Подати заявку на оптовий доступ'}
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
