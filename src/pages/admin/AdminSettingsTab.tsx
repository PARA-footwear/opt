import React, { useEffect, useRef, useState } from 'react';
import { Save, Send } from 'lucide-react';
import { toast } from 'sonner';
import { db, doc, setDoc, deleteField } from '../../firebase';
import { useSettings } from '../../context/SettingsContext';
import type { StoreSettings } from '../../types';
import { notifyAccessRequest } from '../../services/telegram';
import { AdminDictionariesManager } from './AdminDictionariesManager';

export const AdminSettingsTab = () => {
  const { settings, nbuRate } = useSettings();
  const [form, setForm] = useState<StoreSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [testingTg, setTestingTg] = useState(false);
  const dirtyRef = useRef(false);

  useEffect(() => {
    if (!dirtyRef.current) {
      setForm(settings);
    }
  }, [settings]);

  const updateForm = (next: StoreSettings) => {
    dirtyRef.current = true;
    setForm(next);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const {
        commissionPerPair,
        markupRegular,
        markupWinter,
        roundMarkupPrice,
        customCategories: _c1,
        customSeasons: _c2,
        customMaterials: _c3,
        customColors: _c4,
        customLinings: _c5,
        customLasts: _c6,
        ...publicFields
      } = form;

      await Promise.all([
        setDoc(
          doc(db, 'settings', 'store'),
          {
            ...publicFields,
            manualRate: Number(form.manualRate) || 42,
            minOrderPairs: Math.max(0, Number(form.minOrderPairs) || 0),
            volumeDiscounts: [],
            metaPixelId: (form.metaPixelId || '').trim(),
            // Remove legacy admin-only fields from public settings/store
            commissionPerPair: deleteField(),
            markupRegular: deleteField(),
            markupWinter: deleteField(),
            roundMarkupPrice: deleteField(),
          },
          { merge: true }
        ),
        setDoc(
          doc(db, 'settings', 'admin'),
          {
            commissionPerPair: Math.max(0, Number(commissionPerPair) || 0),
            ...(typeof markupRegular === 'number' ? { markupRegular } : {}),
            ...(typeof markupWinter === 'number' ? { markupWinter } : {}),
            ...(typeof roundMarkupPrice === 'boolean' ? { roundMarkupPrice } : {}),
          },
          { merge: true }
        ),
      ]);
      dirtyRef.current = false;
      toast.success('Налаштування збережено');
    } catch (err) {
      console.error('Save settings error:', err);
      toast.error('Помилка збереження налаштувань');
    } finally {
      setSaving(false);
    }
  };

  const handleTestTelegram = async () => {
    if (!form.telegramWebhookUrl.trim()) {
      toast.error('Спочатку вкажіть URL Cloudflare Worker');
      return;
    }
    setTestingTg(true);
    const ok = await notifyAccessRequest({
      webhookUrl: form.telegramWebhookUrl.trim(),
      name: 'Тест сповіщень BRAXTON.OPT',
      phone: '+380000000000',
      city: 'Київ',
      businessInfo: 'Перевірка підключення Telegram Webhook',
    });
    setTestingTg(false);
    if (ok) toast.success('Тестове повідомлення надіслано в Telegram!');
    else toast.error('Не вдалося надіслати. Перевірте URL воркера.');
  };

  return (
    <div className="max-w-3xl space-y-6">
      <AdminDictionariesManager />

      <form onSubmit={handleSave} className="space-y-6">
      {/* Currency Rate */}
      <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
        <h3 className="font-bold text-base text-gray-900">Курс долара (USD → UAH)</h3>

        <div className="grid sm:grid-cols-2 gap-3">
          <label className="flex items-center gap-3 p-3.5 rounded-2xl border border-gray-200 cursor-pointer has-[:checked]:border-black has-[:checked]:bg-gray-50">
            <input
              type="radio"
              name="rateMode"
              checked={form.rateMode === 'nbu'}
              onChange={() => updateForm({ ...form, rateMode: 'nbu' })}
              className="accent-black"
            />
            <div>
              <p className="text-sm font-bold">Автоматично (НБУ)</p>
              <p className="text-xs text-gray-400">Зараз: {nbuRate.toFixed(2)} грн</p>
            </div>
          </label>

          <label className="flex items-center gap-3 p-3.5 rounded-2xl border border-gray-200 cursor-pointer has-[:checked]:border-black has-[:checked]:bg-gray-50">
            <input
              type="radio"
              name="rateMode"
              checked={form.rateMode === 'manual'}
              onChange={() => updateForm({ ...form, rateMode: 'manual' })}
              className="accent-black"
            />
            <div>
              <p className="text-sm font-bold">Власний комерційний</p>
              <p className="text-xs text-gray-400">Вказується вручну</p>
            </div>
          </label>
        </div>

        {form.rateMode === 'manual' && (
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
              Курс продажу ($1 в грн)
            </label>
            <input
              type="number"
              step="0.05"
              value={form.manualRate}
              onChange={(e) => updateForm({ ...form, manualRate: Number(e.target.value) })}
              className="w-40 px-4 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm font-bold"
            />
          </div>
        )}
      </div>

      {/* Manager Contacts & Showroom Hero */}
      <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
        <div>
          <h3 className="font-bold text-base text-gray-900">Контакти менеджера та банер для реклами</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Показуються оптовикам на головній та на екрані очікування доступу
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
              Telegram (@username або посилання)
            </label>
            <input
              type="text"
              value={form.managerTelegram}
              onChange={(e) => updateForm({ ...form, managerTelegram: e.target.value })}
              placeholder="@braxton_opt"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
              Viber (номер телефону)
            </label>
            <input
              type="text"
              value={form.managerViber}
              onChange={(e) => updateForm({ ...form, managerViber: e.target.value })}
              placeholder="+380671234567"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
              Телефон менеджера
            </label>
            <input
              type="tel"
              value={form.managerPhone}
              onChange={(e) => updateForm({ ...form, managerPhone: e.target.value })}
              placeholder="+380671234567"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
              Мін. кількість пар у замовленні (0 = без ліміту)
            </label>
            <input
              type="number"
              min={0}
              value={form.minOrderPairs}
              onChange={(e) => updateForm({ ...form, minOrderPairs: Number(e.target.value) })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm font-bold"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
            Заголовок шоуруму для гостей (з реклами)
          </label>
          <input
            type="text"
            value={form.heroTitle || ''}
            onChange={(e) => updateForm({ ...form, heroTitle: e.target.value })}
            placeholder="Закритий оптовий шоурум взуття"
            className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm font-bold"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
            Підзаголовок / Умови роботи
          </label>
          <input
            type="text"
            value={form.heroSubtitle || ''}
            onChange={(e) => updateForm({ ...form, heroSubtitle: e.target.value })}
            placeholder="Виготовлення під замовлення 1–2 тижні • Опт поштучно та ростовками • Власне виробництво"
            className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
          />
        </div>
      </div>

      {/* Admin Commission Setting */}
      <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-3">
        <div>
          <h3 className="font-bold text-base text-gray-900">
            Комісія з кожної пари (тільки для адміністратора)
          </h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Використовується у фінансовому звіті виплат за місяцями (вкладка «Аналітика»). Клієнти цю суму ніде не бачать.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-gray-500">$</span>
          <input
            type="number"
            step="0.5"
            min={0}
            value={form.commissionPerPair ?? 2}
            onChange={(e) =>
              updateForm({ ...form, commissionPerPair: Math.max(0, Number(e.target.value) || 0) })
            }
            className="w-28 px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm font-bold tabular-nums"
          />
          <span className="text-xs font-semibold text-gray-500">за 1 продану пару</span>
        </div>
      </div>

      {/* Admin Markup Defaults */}
      <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
        <div>
          <h3 className="font-bold text-base text-gray-900">
            Базові націнки до собівартості (тільки для адміністратора)
          </h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Використовуються під час синхронізації з «Расход.xlsx» та у масовому редагуванні. Зберігаються у закритому документі.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
              Весна / Літо / Осінь (+$)
            </label>
            <input
              type="number"
              step="0.5"
              min={0}
              value={form.markupRegular ?? 9}
              onChange={(e) =>
                updateForm({ ...form, markupRegular: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-32 px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm font-bold tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
              Зима (+$)
            </label>
            <input
              type="number"
              step="0.5"
              min={0}
              value={form.markupWinter ?? 11}
              onChange={(e) =>
                updateForm({ ...form, markupWinter: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-32 px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm font-bold tabular-nums"
            />
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
          <input
            type="checkbox"
            checked={form.roundMarkupPrice !== false}
            onChange={(e) => updateForm({ ...form, roundMarkupPrice: e.target.checked })}
            className="w-4 h-4 accent-black"
          />
          Округляти розраховану оптову ціну вгору до $0.50
        </label>
      </div>

      {/* Meta Pixel (FB / IG Ads) */}
      <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-3">
        <div>
          <h3 className="font-bold text-base text-gray-900">Meta Pixel ID (Facebook / Instagram Ads)</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Автоматично відправляє події <code>Lead</code> (заявка на доступ) та <code>Purchase</code> (оформлене замовлення) для оптимізації реклами.
          </p>
        </div>
        <input
          type="text"
          value={form.metaPixelId || ''}
          onChange={(e) => updateForm({ ...form, metaPixelId: e.target.value })}
          placeholder="Наприклад: 123456789012345"
          className="w-full max-w-sm px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm font-mono"
        />
      </div>

      {/* Secure Telegram Webhook */}
      <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
        <div>
          <h3 className="font-bold text-base text-gray-900">Telegram-сповіщення (безпечний Webhook)</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Вставте URL вашого Cloudflare Worker (код у файлі <code>cloudflare-worker/telegram-proxy.js</code>), щоб токен бота не зберігався у відкритому коді.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={form.telegramWebhookUrl}
            onChange={(e) => updateForm({ ...form, telegramWebhookUrl: e.target.value })}
            placeholder="https://braxton-tg.yourname.workers.dev"
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
          />
          <button
            type="button"
            onClick={handleTestTelegram}
            disabled={testingTg}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-gray-100 hover:bg-gray-200 rounded-xl text-xs font-bold whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            {testingTg ? 'Надсилаємо...' : 'Тест'}
          </button>
        </div>
      </div>

      <button
        type="submit"
        disabled={saving}
        className="inline-flex items-center gap-2 px-6 py-3.5 bg-black hover:bg-gray-800 text-white rounded-2xl font-bold text-sm transition-colors disabled:opacity-50"
      >
        <Save className="w-4 h-4" />
        {saving ? 'Зберігаємо...' : 'Зберегти налаштування'}
      </button>
      </form>
    </div>
  );
};
