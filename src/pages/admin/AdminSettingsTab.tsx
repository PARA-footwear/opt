import React, { useEffect, useState } from 'react';
import { Save, Send, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { db, doc, setDoc } from '../../firebase';
import { useSettings } from '../../context/SettingsContext';
import type { StoreSettings, VolumeDiscountTier } from '../../types';
import { notifyAccessRequest } from '../../services/telegram';

export const AdminSettingsTab = () => {
  const { settings, nbuRate } = useSettings();
  const [form, setForm] = useState<StoreSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [testingTg, setTestingTg] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleanTiers = (form.volumeDiscounts || [])
        .map((t) => ({
          minPairs: Math.max(1, Number(t.minPairs) || 0),
          discountPerPair: Math.max(0.5, Number(t.discountPerPair) || 0),
        }))
        .sort((a, b) => a.minPairs - b.minPairs);

      await setDoc(doc(db, 'settings', 'store'), {
        ...form,
        manualRate: Number(form.manualRate) || 42,
        minOrderPairs: Math.max(0, Number(form.minOrderPairs) || 0),
        volumeDiscounts: cleanTiers,
        metaPixelId: (form.metaPixelId || '').trim(),
      });
      toast.success('Налаштування збережено');
    } catch (err) {
      console.error('Save settings error:', err);
      toast.error('Помилка збереження налаштувань');
    } finally {
      setSaving(false);
    }
  };

  const updateTier = (idx: number, patch: Partial<VolumeDiscountTier>) => {
    const next = [...(form.volumeDiscounts || [])];
    next[idx] = { ...next[idx], ...patch };
    setForm({ ...form, volumeDiscounts: next });
  };

  const addTier = () => {
    const next = [...(form.volumeDiscounts || []), { minPairs: 20, discountPerPair: 1 }];
    setForm({ ...form, volumeDiscounts: next });
  };

  const removeTier = (idx: number) => {
    const next = (form.volumeDiscounts || []).filter((_, i) => i !== idx);
    setForm({ ...form, volumeDiscounts: next });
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
    <form onSubmit={handleSave} className="max-w-2xl space-y-6">
      {/* Currency Rate */}
      <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
        <h3 className="font-bold text-base text-gray-900">Курс долара (USD → UAH)</h3>

        <div className="grid sm:grid-cols-2 gap-3">
          <label className="flex items-center gap-3 p-3.5 rounded-2xl border border-gray-200 cursor-pointer has-[:checked]:border-black has-[:checked]:bg-gray-50">
            <input
              type="radio"
              name="rateMode"
              checked={form.rateMode === 'nbu'}
              onChange={() => setForm({ ...form, rateMode: 'nbu' })}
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
              onChange={() => setForm({ ...form, rateMode: 'manual' })}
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
              onChange={(e) => setForm({ ...form, manualRate: Number(e.target.value) })}
              className="w-40 px-4 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm font-bold"
            />
          </div>
        )}
      </div>

      {/* Volume Discounts */}
      <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-base text-gray-900">Шкала знижок за обсяг у кошику</h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Мотивує оптовика добирати пари до наступної знижки (автоматичний прогрес-бар у кошику)
            </p>
          </div>
          <button
            type="button"
            onClick={addTier}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-800 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Додати рівень
          </button>
        </div>

        <div className="space-y-2.5">
          {(form.volumeDiscounts || []).map((tier, idx) => (
            <div key={idx} className="flex items-center gap-2.5 bg-gray-50 p-3 rounded-2xl">
              <span className="text-xs font-bold text-gray-500">Від</span>
              <input
                type="number"
                min={1}
                value={tier.minPairs}
                onChange={(e) => updateTier(idx, { minPairs: Number(e.target.value) })}
                className="w-20 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-sm font-bold text-center outline-none focus:border-black"
              />
              <span className="text-xs font-bold text-gray-500">пар → знижка -$</span>
              <input
                type="number"
                step="0.5"
                min={0.5}
                value={tier.discountPerPair}
                onChange={(e) => updateTier(idx, { discountPerPair: Number(e.target.value) })}
                className="w-20 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-sm font-bold text-center outline-none focus:border-black"
              />
              <span className="text-xs text-gray-400">/ пара</span>
              <button
                type="button"
                onClick={() => removeTier(idx)}
                className="ml-auto p-1.5 text-gray-400 hover:text-red-500 rounded-lg"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
          {(form.volumeDiscounts || []).length === 0 && (
            <p className="text-xs text-gray-400">Знижки за обсяг вимкнено</p>
          )}
        </div>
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
              onChange={(e) => setForm({ ...form, managerTelegram: e.target.value })}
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
              onChange={(e) => setForm({ ...form, managerViber: e.target.value })}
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
              onChange={(e) => setForm({ ...form, managerPhone: e.target.value })}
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
              onChange={(e) => setForm({ ...form, minOrderPairs: Number(e.target.value) })}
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
            onChange={(e) => setForm({ ...form, heroTitle: e.target.value })}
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
            onChange={(e) => setForm({ ...form, heroSubtitle: e.target.value })}
            placeholder="Виготовлення під замовлення 1–2 тижні • Опт поштучно та ростовками • Власне виробництво"
            className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
          />
        </div>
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
          onChange={(e) => setForm({ ...form, metaPixelId: e.target.value })}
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
            onChange={(e) => setForm({ ...form, telegramWebhookUrl: e.target.value })}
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
  );
};
