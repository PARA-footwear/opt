import React, { useEffect, useMemo, useState } from 'react';
import {
  User,
  UserPlus,
  CheckCircle2,
  XCircle,
  Clock,
  Ticket,
  Copy,
  Trash2,
  Shield,
  Phone,
  Store,
  MapPin,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import {
  auth,
  db,
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  Timestamp,
  PRIMARY_ADMIN_EMAIL,
  createClientAccountAsAdmin,
} from '../../firebase';
import {
  ACCESS_STATUS_LABELS,
  type AccessStatus,
  type InviteCode,
  type UserProfile,
} from '../../types';

function generateInviteCode(length = 8): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

const ACCESS_BADGE: Record<AccessStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  approved: 'bg-green-100 text-green-800',
  rejected: 'bg-red-100 text-red-700',
  revoked: 'bg-gray-200 text-gray-700',
};

export const AdminClientsTab = ({ users }: { users: UserProfile[] }) => {
  const [filter, setFilter] = useState<'pending' | 'approved' | 'all'>('all');
  const [invites, setInvites] = useState<InviteCode[]>([]);

  // Manual client creation form
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [creatingClient, setCreatingClient] = useState(false);

  // Invite creation form
  const [inviteLabel, setInviteLabel] = useState('');
  const [inviteMaxUses, setInviteMaxUses] = useState<number>(1);
  const [inviteDurationHours, setInviteDurationHours] = useState<number>(0); // 0 = permanent

  useEffect(() => {
    const q = query(collection(db, 'invites'), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setInvites(snap.docs.map((d) => ({ ...(d.data() as InviteCode), code: d.id })));
      },
      (err) => console.warn('Invites load error:', err.message)
    );
    return unsub;
  }, []);

  const pendingCount = useMemo(
    () => users.filter((u) => u.accessStatus === 'pending').length,
    [users]
  );

  const filteredUsers = useMemo(() => {
    const sorted = [...users].sort((a, b) => {
      if (a.accessStatus === 'pending' && b.accessStatus !== 'pending') return -1;
      if (b.accessStatus === 'pending' && a.accessStatus !== 'pending') return 1;
      return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
    });
    if (filter === 'all') return sorted;
    return sorted.filter((u) => u.accessStatus === filter);
  }, [users, filter]);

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
    } catch {
      toast.error('Помилка зміни ролі');
    }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingClient(true);
    try {
      const { uid, email, phone } = await createClientAccountAsAdmin(newPhone, newPassword);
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

      const copyText = `Доступ до оптового каталогу BRAXTON.OPT:\nСайт: ${window.location.origin}${window.location.pathname}\nТелефон: ${phone}\nПароль: ${newPassword}`;
      navigator.clipboard.writeText(copyText).catch(() => {});
      toast.success('Клієнта створено! Дані для входу скопійовано в буфер обміну.');

      setNewName('');
      setNewPhone('');
      setNewCity('');
      setNewPassword('');
    } catch (err: any) {
      console.error('Create client error:', err);
      if (err.code === 'auth/email-already-in-use') {
        toast.error('Цей номер телефону вже зареєстрований');
      } else if (err.code === 'auth/operation-not-allowed') {
        toast.error('Увімкніть Email/Password у Firebase Console -> Authentication');
      } else {
        toast.error(err.message || 'Помилка створення клієнта');
      }
    } finally {
      setCreatingClient(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = generateInviteCode(8);
    try {
      const invite: InviteCode = {
        code,
        label: inviteLabel.trim() || 'Інвайт-посилання',
        active: true,
        maxUses: Number(inviteMaxUses) || 0,
        usedCount: 0,
        accessDurationHours: Number(inviteDurationHours) || 0,
        expiresAt: null,
        createdAt: Timestamp.now(),
        createdBy: auth.currentUser?.email || 'admin',
      };
      await setDoc(doc(db, 'invites', code), invite);

      const url = `${window.location.origin}${window.location.pathname}#/?invite=${code}`;
      navigator.clipboard.writeText(url).catch(() => {});
      toast.success(`Інвайт ${code} створено і посилання скопійовано!`);
      setInviteLabel('');
    } catch {
      toast.error('Помилка створення інвайту');
    }
  };

  const copyInviteLink = (code: string) => {
    const url = `${window.location.origin}${window.location.pathname}#/?invite=${code}`;
    navigator.clipboard.writeText(url);
    toast.success('Інвайт-посилання скопійовано');
  };

  return (
    <div className="space-y-8">
      {/* Top Grid: Create Client + Create Invite */}
      <div className="grid lg:grid-cols-2 gap-6">
        {/* Manual client creation */}
        <form
          onSubmit={handleCreateClient}
          className="bg-white border border-gray-100 rounded-3xl p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-black" />
            <div>
              <h3 className="font-bold text-base text-gray-900">Створити клієнта вручну</h3>
              <p className="text-xs text-gray-400">
                Одразу відкриває доступ до цін та копіює логін/пароль для відправки
              </p>
            </div>
          </div>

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
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Телефон (+380...) *"
              className="px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
            />
            <input
              type="text"
              value={newCity}
              onChange={(e) => setNewCity(e.target.value)}
              placeholder="Місто (необов'язково)"
              className="px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
            />
            <input
              required
              minLength={6}
              type="text"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Пароль (від 6 символів) *"
              className="px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={creatingClient}
            className="w-full py-2.5 bg-black hover:bg-gray-800 text-white rounded-xl text-sm font-bold transition-colors disabled:opacity-50"
          >
            {creatingClient ? 'Створюємо...' : 'Створити та скопіювати доступ'}
          </button>
        </form>

        {/* Invite Generator */}
        <form
          onSubmit={handleCreateInvite}
          className="bg-white border border-gray-100 rounded-3xl p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2">
            <Ticket className="w-5 h-5 text-black" />
            <div>
              <h3 className="font-bold text-base text-gray-900">Згенерувати інвайт-посилання</h3>
              <p className="text-xs text-gray-400">
                Клієнт переходить за посиланням, реєструється і одразу бачить ціни
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={inviteLabel}
              onChange={(e) => setInviteLabel(e.target.value)}
              placeholder="Мітка (напр. Лід Instagram)"
              className="sm:col-span-3 px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
            />
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400">Використань</label>
              <select
                value={inviteMaxUses}
                onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-bold outline-none"
              >
                <option value={1}>1 раз (одноразовий)</option>
                <option value={5}>До 5 разів</option>
                <option value={0}>Без обмежень</option>
              </select>
            </div>
            <div className="sm:col-span-2 space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400">
                Термін доступу до цін
              </label>
              <select
                value={inviteDurationHours}
                onChange={(e) => setInviteDurationHours(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-bold outline-none"
              >
                <option value={0}>Постійний доступ</option>
                <option value={24}>Гостьовий на 24 години</option>
                <option value={72}>На 3 дні</option>
                <option value={168}>На 7 днів</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-2.5 bg-black hover:bg-gray-800 text-white rounded-xl text-sm font-bold transition-colors"
          >
            Створити та скопіювати посилання
          </button>
        </form>
      </div>

      {/* Active Invites List */}
      {invites.length > 0 && (
        <div className="bg-white border border-gray-100 rounded-3xl overflow-hidden shadow-sm">
          <div className="px-5 py-4 border-b border-gray-100 bg-gray-50/50">
            <h3 className="font-bold text-sm text-gray-900">Інвайт-посилання ({invites.length})</h3>
          </div>
          <div className="divide-y divide-gray-100">
            {invites.map((inv) => (
              <div
                key={inv.code}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-black text-sm bg-gray-100 px-2.5 py-0.5 rounded-lg">
                      {inv.code}
                    </span>
                    <span className="text-sm font-semibold text-gray-800">{inv.label}</span>
                    {inv.accessDurationHours > 0 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                        {inv.accessDurationHours} год
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Використано: {inv.usedCount} / {inv.maxUses === 0 ? '∞' : inv.maxUses}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => copyInviteLink(inv.code)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 rounded-xl text-xs font-bold"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Посилання
                  </button>
                  <button
                    onClick={() =>
                      updateDoc(doc(db, 'invites', inv.code), { active: !inv.active })
                    }
                    className={cn(
                      'px-3 py-1.5 rounded-xl text-xs font-bold',
                      inv.active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
                    )}
                  >
                    {inv.active ? 'Активний' : 'Вимкнено'}
                  </button>
                  <button
                    onClick={() => deleteDoc(doc(db, 'invites', inv.code))}
                    className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-xl"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Clients & Access Requests */}
      <div className="bg-white border border-gray-100 rounded-3xl overflow-hidden shadow-sm">
        <div className="p-5 border-b border-gray-100 bg-gray-50/50 flex flex-wrap items-center justify-between gap-3">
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
                    {(u.discountPerPair || 0) > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900">
                        VIP -${u.discountPerPair}/пара
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 pl-10">
                    {u.phone && (
                      <a
                        href={`tel:${u.phone}`}
                        className="inline-flex items-center gap-1 font-semibold text-gray-700 hover:underline"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        {u.phone}
                      </a>
                    )}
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

                  {u.accessStatus === 'approved' && u.role !== 'admin' && (
                    <select
                      value={u.discountPerPair || 0}
                      onChange={(e) => setVipDiscount(u.uid, Number(e.target.value))}
                      className="px-2.5 py-2 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs font-bold outline-none cursor-pointer"
                      title="Персональна VIP-знижка на кожну пару"
                    >
                      <option value={0}>Ціна: Базова</option>
                      <option value={1}>VIP: -$1 / пара</option>
                      <option value={2}>VIP: -$2 / пара</option>
                      <option value={3}>VIP: -$3 / пара</option>
                      <option value={5}>VIP: -$5 / пара</option>
                    </select>
                  )}

                  {u.accessStatus === 'approved' && u.email !== PRIMARY_ADMIN_EMAIL && (
                    <button
                      onClick={() => setAccessStatus(u.uid, 'revoked', null)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl text-xs font-bold transition-colors"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Закрити доступ
                    </button>
                  )}

                  {u.accessStatus === 'pending' && (
                    <button
                      onClick={() => setAccessStatus(u.uid, 'rejected', null)}
                      className="px-3 py-2 bg-gray-100 hover:bg-red-50 text-gray-500 hover:text-red-600 rounded-xl text-xs font-bold transition-colors"
                    >
                      Відхилити
                    </button>
                  )}

                  {u.email !== PRIMARY_ADMIN_EMAIL && (
                    <button
                      onClick={() => toggleAdminRole(u)}
                      className="p-2 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-xl transition-colors"
                      title={u.role === 'admin' ? 'Зняти права адміна' : 'Зробити адміном'}
                    >
                      <Shield className="w-4 h-4" />
                    </button>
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
    </div>
  );
};
