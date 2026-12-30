import React, { useMemo, useState } from 'react';
import {
  User,
  UserPlus,
  CheckCircle2,
  XCircle,
  Clock,
  Copy,
  Shield,
  Phone,
  Store,
  MapPin,
  KeyRound,
  Search,
  X,
  RefreshCw,
  Send,
  MessageCircle,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import {
  db,
  doc,
  setDoc,
  updateDoc,
  Timestamp,
  PRIMARY_ADMIN_EMAIL,
  createClientAccountAsAdmin,
  resetPasswordByEmail,
  adminSetClientPassword,
  formatUaPhoneInput,
  normalizePhone,
} from '../../firebase';
import {
  ACCESS_STATUS_LABELS,
  type AccessStatus,
  type UserProfile,
} from '../../types';

function generateReadablePassword(): string {
  const digits = Math.floor(100000 + Math.random() * 900000);
  return `bx${digits}`;
}

const ACCESS_BADGE: Record<AccessStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  approved: 'bg-green-100 text-green-800',
  rejected: 'bg-red-100 text-red-700',
  revoked: 'bg-gray-200 text-gray-700',
};

export const AdminClientsTab = ({ users }: { users: UserProfile[] }) => {
  const [filter, setFilter] = useState<'pending' | 'approved' | 'all'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmResetUid, setConfirmResetUid] = useState<string | null>(null);
  const [confirmAdminUid, setConfirmAdminUid] = useState<string | null>(null);
  const [passwordModalUser, setPasswordModalUser] = useState<UserProfile | null>(null);
  const [generatedPassword, setGeneratedPassword] = useState('');
  const [settingPassword, setSettingPassword] = useState(false);
  const [passwordSavedMessage, setPasswordSavedMessage] = useState<string | null>(null);

  // Manual client creation form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [creatingClient, setCreatingClient] = useState(false);
  const [createFormOpen, setCreateFormOpen] = useState(false);

  const pendingCount = useMemo(
    () => users.filter((u) => u.accessStatus === 'pending').length,
    [users]
  );

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    const sorted = [...users].sort((a, b) => {
      if (a.accessStatus === 'pending' && b.accessStatus !== 'pending') return -1;
      if (b.accessStatus === 'pending' && a.accessStatus !== 'pending') return 1;
      return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
    });
    return sorted.filter((u) => {
      if (filter !== 'all' && u.accessStatus !== filter) return false;
      if (!q) return true;
      const phoneDigits = (u.phone || '').replace(/\D/g, '');
      return (
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q) ||
        (qDigits.length >= 3 && phoneDigits.includes(qDigits)) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.city || '').toLowerCase().includes(q) ||
        (u.businessInfo || '').toLowerCase().includes(q)
      );
    });
  }, [users, filter, searchTerm]);

  const handleSendPasswordReset = async (email: string) => {
    try {
      await resetPasswordByEmail(email);
      toast.success(`Посилання для нового пароля надіслано на ${email} (клієнт сам задасть пароль)`);
      setConfirmResetUid(null);
    } catch (err: any) {
      toast.error(`Помилка надсилання: ${err.code || err.message}`);
    }
  };

  const openPasswordModal = (u: UserProfile) => {
    setPasswordModalUser(u);
    setGeneratedPassword(generateReadablePassword());
    setPasswordSavedMessage(null);
    setSettingPassword(false);
  };

  const handleConfirmSetPassword = async () => {
    if (!passwordModalUser) return;
    const pwd = generatedPassword.trim();
    if (pwd.length < 6) {
      toast.error('Пароль має містити щонайменше 6 символів');
      return;
    }
    setSettingPassword(true);
    try {
      await adminSetClientPassword(passwordModalUser.uid, pwd);
      const isRealEmail =
        passwordModalUser.email && !passwordModalUser.email.endsWith('@braxton-opt.local');
      const loginLine = isRealEmail
        ? `Логін (Email): ${passwordModalUser.email}`
        : `Логін (Телефон): ${passwordModalUser.phone || passwordModalUser.email}`;
      const siteUrl = `${window.location.origin}${window.location.pathname}`;
      const msg = `Ваш новий пароль для оптового каталогу BRAXTON.OPT:\nСайт: ${siteUrl}\n${loginLine}\nНовий пароль: ${pwd}`;
      setPasswordSavedMessage(msg);
      navigator.clipboard.writeText(msg).catch(() => {});
      toast.success('Новий пароль встановлено і скопійовано в буфер обміну!');
    } catch (err: any) {
      console.error('Set password error:', err);
      toast.error(err?.message || 'Помилка зміни пароля');
    } finally {
      setSettingPassword(false);
    }
  };

  const setVipDiscount = async (uid: string, discountPerPair: number) => {
    try {
      await updateDoc(doc(db, 'users', uid), { discountPerPair });
      toast.success(
        discountPerPair > 0
          ? `Персональна знижка -$${discountPerPair}/пара активована`
          : 'Персональну знижку знято'
      );
    } catch {
      toast.error('Помилка оновлення знижки');
    }
  };

  const setAccessStatus = async (
    uid: string,
    status: AccessStatus,
    durationHours: number | null = null
  ) => {
    try {
      const accessExpiresAt =
        status === 'approved' && durationHours && durationHours > 0
          ? Timestamp.fromMillis(Date.now() + durationHours * 60 * 60 * 1000)
          : null;

      await updateDoc(doc(db, 'users', uid), {
        accessStatus: status,
        accessExpiresAt,
      });
      toast.success(
        durationHours
          ? `Доступ відкрито на ${durationHours} год`
          : `Статус: ${ACCESS_STATUS_LABELS[status]}`
      );
    } catch {
      toast.error('Помилка оновлення доступу');
    }
  };

  const toggleAdminRole = async (u: UserProfile) => {
    if (u.email === PRIMARY_ADMIN_EMAIL) {
      toast.error('Неможливо змінити роль головного адміністратора');
      return;
    }
    try {
      const nextRole = u.role === 'admin' ? 'client' : 'admin';
      await updateDoc(doc(db, 'users', u.uid), {
        role: nextRole,
        ...(nextRole === 'admin' ? { accessStatus: 'approved', accessExpiresAt: null } : {}),
      });
      toast.success(nextRole === 'admin' ? 'Призначено адміністратором' : 'Права адміна знято');
      setConfirmAdminUid(null);
    } catch {
      toast.error('Помилка зміни ролі');
    }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingClient(true);
    try {
      const { uid, email, phone } = await createClientAccountAsAdmin(
        newPhone,
        newPassword,
        newEmail
      );
      const profile: UserProfile = {
        uid,
        email,
        phone,
        displayName: newName.trim() || phone,
        city: newCity.trim(),
        role: 'client',
        accessStatus: 'approved',
        accessExpiresAt: null,
        createdAt: Timestamp.now(),
      };
      await setDoc(doc(db, 'users', uid), profile);

      const loginLabel = newEmail.trim() ? `Email: ${email}` : `Телефон: ${phone}`;
      const copyText = `Доступ до оптового каталогу BRAXTON.OPT:\nСайт: ${window.location.origin}${window.location.pathname}\n${loginLabel}\nПароль: ${newPassword}`;
      navigator.clipboard.writeText(copyText).catch(() => {});
      toast.success('Клієнта створено! Дані для входу скопійовано в буфер обміну.');

      setNewName('');
      setNewEmail('');
      setNewPhone('');
      setNewCity('');
      setNewPassword('');
    } catch (err: any) {
      console.error('Create client error:', err);
      if (err.code === 'auth/email-already-in-use') {
        toast.error('Цей номер телефону або Email вже зареєстрований');
      } else if (err.code === 'auth/operation-not-allowed') {
        toast.error('Увімкніть Email/Password у Firebase Console -> Authentication');
      } else {
        toast.error(err.message || 'Помилка створення клієнта');
      }
    } finally {
      setCreatingClient(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Collapsible Create Client Manually */}
      <div className="max-w-2xl">
        <div className="bg-white border border-gray-100 rounded-3xl shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={() => setCreateFormOpen((v) => !v)}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 hover:bg-gray-50/70 transition-colors text-left"
          >
            <div className="flex items-center gap-2.5">
              <UserPlus className="w-5 h-5 text-black shrink-0" />
              <div>
                <h3 className="font-bold text-sm sm:text-base text-gray-900">
                  Створити клієнта вручну
                </h3>
                <p className="text-xs text-gray-400">
                  Одразу відкриває доступ до цін та копіює логін/пароль для відправки
                </p>
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-xl bg-zinc-950 text-white text-xs font-bold shrink-0">
              {createFormOpen ? 'Сховати' : '+ Створити'}
            </span>
          </button>

          {createFormOpen && (
            <form
              onSubmit={handleCreateClient}
              className="px-5 pb-5 pt-2 border-t border-gray-100 space-y-4"
            >
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  required
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ім'я / Магазин *"
                  className="px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                />
                <input
                  required
                  type="tel"
                  inputMode="tel"
                  maxLength={19}
                  value={newPhone}
                  onChange={(e) => setNewPhone(formatUaPhoneInput(e.target.value))}
                  placeholder="+380 (67) 123-45-67 *"
                  className="px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                />
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="Email (для скидання пароля)"
                  className="px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                />
                <input
                  type="text"
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  placeholder="Місто (необов'язково)"
                  className="px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
                />
                <div className="sm:col-span-2 flex gap-2">
                  <input
                    required
                    minLength={6}
                    type="text"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Пароль (від 6 символів) *"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setNewPassword(generateReadablePassword())}
                    className="px-3.5 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold whitespace-nowrap transition-colors"
                  >
                    Згенерувати
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={creatingClient}
                className="w-full py-2.5 bg-black hover:bg-gray-800 text-white rounded-xl text-sm font-bold transition-colors disabled:opacity-50"
              >
                {creatingClient ? 'Створюємо...' : 'Створити та скопіювати доступ'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Clients & Access Requests */}
      <div className="bg-white border border-gray-100 rounded-3xl overflow-hidden shadow-sm">
        <div className="p-5 border-b border-gray-100 bg-gray-50/50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-gray-900">Клієнти та заявки на доступ</h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Схвалюйте нових оптовиків в 1 клік — ціни відкриються у них миттєво
              </p>
            </div>

            <div className="flex bg-gray-100 p-1 rounded-xl">
              <button
                onClick={() => setFilter('pending')}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                  filter === 'pending' ? 'bg-white text-black shadow-sm' : 'text-gray-500'
                )}
              >
                Очікують ({pendingCount})
              </button>
              <button
                onClick={() => setFilter('approved')}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                  filter === 'approved' ? 'bg-white text-black shadow-sm' : 'text-gray-500'
                )}
              >
                Схвалені
              </button>
              <button
                onClick={() => setFilter('all')}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                  filter === 'all' ? 'bg-white text-black shadow-sm' : 'text-gray-500'
                )}
              >
                Всі ({users.length})
              </button>
            </div>
          </div>

          {/* Search Clients */}
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Пошук за телефоном, ім'ям, Email, містом..."
              className="w-full pl-10 pr-9 py-2 rounded-xl bg-white border border-gray-200 focus:border-black outline-none text-sm"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="divide-y divide-gray-100">
          {filteredUsers.map((u) => {
            const expiresText = u.accessExpiresAt?.toDate
              ? `до ${u.accessExpiresAt.toDate().toLocaleString('uk-UA', {
                  day: '2-digit',
                  month: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : null;

            return (
              <div
                key={u.uid}
                className={cn(
                  'p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4',
                  u.accessStatus === 'pending' && 'bg-amber-50/40'
                )}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center flex-wrap gap-2">
                    <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 shrink-0">
                      <User className="w-4 h-4" />
                    </div>
                    <span className="font-bold text-sm text-gray-900">
                      {u.displayName || 'Без імені'}
                    </span>
                    <span
                      className={cn(
                        'px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase',
                        ACCESS_BADGE[u.accessStatus || 'pending']
                      )}
                    >
                      {ACCESS_STATUS_LABELS[u.accessStatus || 'pending']}
                    </span>
                    {expiresText && (
                      <span className="text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full">
                        {expiresText}
                      </span>
                    )}
                    {u.role === 'admin' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-black text-white">
                        Адмін
                      </span>
                    )}
                    {u.utmSource && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
                        UTM: {u.utmSource}
                        {u.utmCampaign ? ` / ${u.utmCampaign}` : ''}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-gray-500 pl-10">
                    {u.phone && (() => {
                      const normPhone = normalizePhone(u.phone);
                      return (
                        <div className="inline-flex items-center flex-wrap gap-1.5">
                          <a
                            href={`tel:${u.phone}`}
                            className="inline-flex items-center gap-1 font-semibold text-gray-700 hover:underline"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            {u.phone}
                          </a>
                          {normPhone && (
                            <>
                              <a
                                href={`https://t.me/+${normPhone}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#229ED9]/10 hover:bg-[#229ED9]/20 text-[#229ED9] rounded-lg text-[11px] font-bold transition-colors"
                                title="Написати клієнту в Telegram"
                              >
                                <Send className="w-3 h-3" />
                                Telegram
                              </a>
                              <a
                                href={`viber://chat?number=%2B${normPhone}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#7360F2]/10 hover:bg-[#7360F2]/20 text-[#7360F2] rounded-lg text-[11px] font-bold transition-colors"
                                title="Написати клієнту у Viber"
                              >
                                <MessageCircle className="w-3 h-3" />
                                Viber
                              </a>
                            </>
                          )}
                        </div>
                      );
                    })()}
                    {u.city && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        {u.city}
                      </span>
                    )}
                    {u.businessInfo && (
                      <span className="inline-flex items-center gap-1 font-medium text-gray-800">
                        <Store className="w-3.5 h-3.5" />
                        {u.businessInfo}
                      </span>
                    )}
                    {u.email && !u.email.endsWith('@braxton-opt.local') && (
                      <span>{u.email}</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pl-10 md:pl-0">
                  {u.accessStatus !== 'approved' && (
                    <>
                      <button
                        onClick={() => setAccessStatus(u.uid, 'approved', null)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-green-600 hover:bg-green-700 text-white rounded-xl text-xs font-bold transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Схвалити
                      </button>
                      <button
                        onClick={() => setAccessStatus(u.uid, 'approved', 24)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-purple-100 hover:bg-purple-200 text-purple-800 rounded-xl text-xs font-bold transition-colors"
                        title="Дати тимчасовий гостьовий доступ на 24 години"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        На 24 год
                      </button>
                    </>
                  )}

                  {u.accessStatus === 'approved' && u.email !== PRIMARY_ADMIN_EMAIL && (
                    <button
                      onClick={() => {
                        if (window.confirm(`Закрити оптовий доступ для ${u.displayName || u.phone || u.email}?`)) {
                          setAccessStatus(u.uid, 'revoked', null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl text-xs font-bold transition-colors"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Закрити доступ
                    </button>
                  )}

                  {u.accessStatus === 'pending' && (
                    <button
                      onClick={() => {
                        if (window.confirm(`Відхилити заявку від ${u.displayName || u.phone || u.email}?`)) {
                          setAccessStatus(u.uid, 'rejected', null);
                        }
                      }}
                      className="px-3 py-2 bg-gray-100 hover:bg-red-50 text-gray-500 hover:text-red-600 rounded-xl text-xs font-bold transition-colors"
                    >
                      Відхилити
                    </button>
                  )}

                  {u.email !== PRIMARY_ADMIN_EMAIL && (
                    <button
                      type="button"
                      onClick={() => openPasswordModal(u)}
                      className="inline-flex items-center gap-1 px-2.5 py-2 bg-black hover:bg-gray-800 text-white rounded-xl text-xs font-bold transition-colors"
                      title="Згенерувати новий пароль та скопіювати для відправки клієнту"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Новий пароль
                    </button>
                  )}

                  {u.email && !u.email.endsWith('@braxton-opt.local') && (
                    confirmResetUid === u.uid ? (
                      <div className="inline-flex items-center gap-1.5 bg-amber-50 border border-amber-300 px-2.5 py-1.5 rounded-xl">
                        <span className="text-[11px] font-bold text-amber-950">
                          Надіслати лист скидання?
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSendPasswordReset(u.email)}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold"
                        >
                          Так
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmResetUid(null)}
                          className="px-2 py-1 rounded-lg bg-white border border-gray-200 text-gray-600 hover:text-black text-[11px] font-bold"
                        >
                          Ні
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmResetUid(u.uid)}
                        className="inline-flex items-center gap-1 px-2.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition-colors"
                        title={`Надіслати посилання для встановлення нового пароля на ${u.email}`}
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        Лист скидання
                      </button>
                    )
                  )}

                  {u.email !== PRIMARY_ADMIN_EMAIL && (
                    confirmAdminUid === u.uid ? (
                      <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-300 px-2.5 py-1.5 rounded-xl">
                        <span className="text-[11px] font-bold text-red-900">
                          {u.role === 'admin' ? 'Зняти права адміна?' : 'Зробити адміном?'}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleAdminRole(u)}
                          className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold"
                        >
                          Так
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAdminUid(null)}
                          className="px-2 py-1 rounded-lg bg-white border border-gray-200 text-gray-600 hover:text-black text-[11px] font-bold"
                        >
                          Ні
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmAdminUid(u.uid)}
                        className="p-2 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-xl transition-colors"
                        title={u.role === 'admin' ? 'Зняти права адміна' : 'Зробити адміном'}
                      >
                        <Shield className="w-4 h-4" />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}

          {filteredUsers.length === 0 && (
            <div className="p-12 text-center text-gray-400">Користувачів не знайдено</div>
          )}
        </div>
      </div>

      {/* Generate / Set New Password Modal */}
      {passwordModalUser && (
        <div
          className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !settingPassword && setPasswordModalUser(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-gray-900">
                  Новий пароль для клієнта
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {passwordModalUser.displayName || 'Клієнт'} •{' '}
                  {passwordModalUser.phone || passwordModalUser.email}
                </p>
              </div>
              <button
                type="button"
                disabled={settingPassword}
                onClick={() => setPasswordModalUser(null)}
                className="p-1.5 rounded-full hover:bg-gray-100 text-gray-400 hover:text-black"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!passwordSavedMessage ? (
              <>
                <div className="space-y-2">
                  <label className="block text-[11px] font-bold uppercase text-gray-400">
                    Новий пароль (від 6 символів)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={generatedPassword}
                      onChange={(e) => setGeneratedPassword(e.target.value)}
                      className="flex-1 px-4 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-base font-mono font-bold tracking-wider"
                    />
                    <button
                      type="button"
                      onClick={() => setGeneratedPassword(generateReadablePassword())}
                      className="px-3.5 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs inline-flex items-center gap-1.5"
                      title="Згенерувати інший пароль"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    Старий пароль клієнта перестане діяти одразу після підтвердження.
                  </p>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    disabled={settingPassword}
                    onClick={() => setPasswordModalUser(null)}
                    className="flex-1 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-bold"
                  >
                    Скасувати
                  </button>
                  <button
                    type="button"
                    disabled={settingPassword || generatedPassword.trim().length < 6}
                    onClick={handleConfirmSetPassword}
                    className="flex-1 py-2.5 rounded-xl bg-black hover:bg-gray-800 text-white text-sm font-bold disabled:opacity-50"
                  >
                    {settingPassword ? 'Зберігаємо...' : 'Встановити пароль'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="bg-green-50 border border-green-200 rounded-2xl p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-green-800 text-xs font-extrabold uppercase">
                    <CheckCircle2 className="w-4 h-4" />
                    Пароль змінено та скопійовано
                  </div>
                  <pre className="text-xs text-gray-800 whitespace-pre-wrap font-sans bg-white border border-green-100 rounded-xl p-3 select-all">
                    {passwordSavedMessage}
                  </pre>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(passwordSavedMessage);
                      toast.success('Скопійовано!');
                    }}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-black hover:bg-gray-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Скопіювати текст
                  </button>

                  {passwordModalUser.phone && (
                    <>
                      <a
                        href={`https://t.me/+${normalizePhone(passwordModalUser.phone)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="py-2.5 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Telegram
                      </a>
                      <a
                        href={`viber://chat?number=%2B${normalizePhone(passwordModalUser.phone)}`}
                        className="py-2.5 px-3.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        Viber
                      </a>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setPasswordModalUser(null)}
                  className="w-full py-2 rounded-xl text-xs font-bold text-gray-500 hover:text-black"
                >
                  Закрити
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
