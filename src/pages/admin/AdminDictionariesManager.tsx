import React, { useState } from 'react';
import { Plus, X, Ruler, Pencil, Trash2, Save, Layers } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import { db, doc, setDoc } from '../../firebase';
import { useSettings } from '../../context/SettingsContext';
import { AVAILABLE_SIZES } from '../../types';
import type { ShoeLastPreset } from '../../lib/lastPresets';
import { getEditableSizes, sortSizes } from '../../lib/sizes';
import { CustomSizeAdder } from '../../components/CustomSizeAdder';

type DictKey =
  | 'customColors'
  | 'customMaterials'
  | 'customCategories'
  | 'customSeasons'
  | 'customLinings';

const DICT_TABS: { key: DictKey; label: string; placeholder: string }[] = [
  { key: 'customColors', label: 'Кольори', placeholder: 'Напр.: Темно-синій, Пісочний...' },
  { key: 'customMaterials', label: 'Матеріали', placeholder: 'Напр.: Шкіра флотар, Екошкіра...' },
  { key: 'customCategories', label: 'Категорії', placeholder: 'Напр.: Сліпони, Сандалі...' },
  { key: 'customSeasons', label: 'Сезони', placeholder: 'Напр.: Єврозима...' },
  { key: 'customLinings', label: 'Підкладки', placeholder: 'Напр.: Цигейка, Фліс...' },
];

export const AdminDictionariesManager: React.FC = () => {
  const { categories, seasons, materials, colors, linings, shoeLasts } = useSettings();

  const [activeDict, setActiveDict] = useState<DictKey>('customColors');
  const [newItemText, setNewItemText] = useState('');
  const [savingDict, setSavingDict] = useState(false);

  // Shoe Last editor state
  const [editingLastId, setEditingLastId] = useState<string | null>(null);
  const [lastFormOpen, setLastFormOpen] = useState(false);
  const [lastName, setLastName] = useState('');
  const [lastHint, setLastHint] = useState('');
  const [lastSizes, setLastSizes] = useState<string[]>(['40', '41', '42', '43', '44', '45']);
  const [lastInsole, setLastInsole] = useState<Record<string, string>>({
    '40': '26.5',
    '41': '27',
    '42': '28',
    '43': '28.5',
    '44': '29',
    '45': '30',
  });
  const [savingLast, setSavingLast] = useState(false);

  const getCurrentList = (key: DictKey): string[] => {
    switch (key) {
      case 'customCategories':
        return categories;
      case 'customSeasons':
        return seasons;
      case 'customMaterials':
        return materials;
      case 'customColors':
        return colors;
      case 'customLinings':
        return linings;
    }
  };

  const currentList = getCurrentList(activeDict);
  const activeTabMeta = DICT_TABS.find((t) => t.key === activeDict)!;

  const saveList = async (key: DictKey, nextList: string[], msg: string) => {
    setSavingDict(true);
    try {
      await setDoc(doc(db, 'settings', 'store'), { [key]: nextList }, { merge: true });
      toast.success(msg);
    } catch (err) {
      console.error('Save dictionary error:', err);
      toast.error('Помилка збереження довідника');
    } finally {
      setSavingDict(false);
    }
  };

  const handleAddDictItem = async () => {
    const val = newItemText.trim();
    if (!val) return;
    if (currentList.some((x) => x.toLowerCase() === val.toLowerCase())) {
      toast.error('Таке значення вже є у списку');
      return;
    }
    const next = [...currentList, val];
    setNewItemText('');
    await saveList(activeDict, next, `Додано: ${val}`);
  };

  const handleRemoveDictItem = async (item: string) => {
    if (currentList.length <= 1) {
      toast.error('У списку має залишитися хоча б один елемент');
      return;
    }
    if (!window.confirm(`Видалити «${item}» зі списку?`)) return;
    const next = currentList.filter((x) => x !== item);
    await saveList(activeDict, next, `Видалено: ${item}`);
  };

  const openNewLastForm = () => {
    setEditingLastId(null);
    setLastName('');
    setLastHint('');
    setLastSizes(['40', '41', '42', '43', '44', '45']);
    setLastInsole({
      '40': '26.5',
      '41': '27',
      '42': '28',
      '43': '28.5',
      '44': '29',
      '45': '30',
    });
    setLastFormOpen(true);
  };

  const openEditLastForm = (preset: ShoeLastPreset) => {
    setEditingLastId(preset.id);
    setLastName(preset.name);
    setLastHint(preset.modelsHint || '');
    setLastSizes([...preset.sizes]);
    const strMap: Record<string, string> = {};
    for (const sz of preset.sizes) {
      if (typeof preset.insoleCm[sz] === 'number') {
        strMap[sz] = String(preset.insoleCm[sz]);
      }
    }
    setLastInsole(strMap);
    setLastFormOpen(true);
  };

  const toggleLastSize = (sz: string) => {
    setLastSizes((prev) =>
      prev.includes(sz)
        ? prev.filter((s) => s !== sz)
        : [...prev, sz].sort((a, b) => Number(a) - Number(b))
    );
  };

  const handleSaveLast = async () => {
    const cleanName = lastName.trim();
    if (!cleanName) {
      toast.error('Введіть назву колодки');
      return;
    }
    if (lastSizes.length === 0) {
      toast.error('Виберіть хоча б один розмір');
      return;
    }

    const insoleCm: Record<string, number> = {};
    for (const sz of lastSizes) {
      const num = Number((lastInsole[sz] || '').replace(',', '.'));
      if (!isNaN(num) && num > 10) {
        insoleCm[sz] = num;
      }
    }

    const preset: ShoeLastPreset = {
      id: editingLastId || cleanName,
      name: cleanName,
      ...(lastHint.trim() ? { modelsHint: lastHint.trim() } : {}),
      sizes: [...lastSizes].sort((a, b) => Number(a) - Number(b)),
      insoleCm,
    };

    let nextLasts: ShoeLastPreset[];
    if (editingLastId) {
      nextLasts = shoeLasts.map((l) => (l.id === editingLastId ? preset : l));
    } else {
      if (shoeLasts.some((l) => l.name.toLowerCase() === cleanName.toLowerCase())) {
        toast.error('Колодка з такою назвою вже існує');
        return;
      }
      nextLasts = [...shoeLasts, preset];
    }

    setSavingLast(true);
    try {
      await setDoc(doc(db, 'settings', 'store'), { customLasts: nextLasts }, { merge: true });
      toast.success(editingLastId ? `Колодку «${cleanName}» оновлено` : `Колодку «${cleanName}» додано`);
      setLastFormOpen(false);
    } catch (err) {
      console.error('Save last error:', err);
      toast.error('Помилка збереження колодки');
    } finally {
      setSavingLast(false);
    }
  };

  const handleDeleteLast = async (preset: ShoeLastPreset) => {
    if (!window.confirm(`Видалити колодку «${preset.name}»?`)) return;
    const nextLasts = shoeLasts.filter((l) => l.id !== preset.id);
    try {
      await setDoc(doc(db, 'settings', 'store'), { customLasts: nextLasts }, { merge: true });
      toast.success(`Колодку «${preset.name}» видалено`);
    } catch {
      toast.error('Помилка видалення колодки');
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Dictionaries (Colors, Materials, Categories, Seasons, Linings) */}
      <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <Layers className="w-5 h-5 text-zinc-900" />
          <div>
            <h3 className="font-bold text-base text-gray-900">
              Довідники (Кольори, Матеріали, Категорії, Сезони, Підкладки)
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Усі зміни миттєво з’являються у випадаючих списках товарів, фільтрах та масовому редакторі
            </p>
          </div>
        </div>

        {/* Dictionary Tabs */}
        <div className="flex flex-wrap gap-1.5 bg-gray-100 p-1 rounded-2xl">
          {DICT_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setActiveDict(t.key);
                setNewItemText('');
              }}
              className={cn(
                'px-3 py-1.5 rounded-xl text-xs font-bold transition-colors',
                activeDict === t.key
                  ? 'bg-white text-black shadow-sm'
                  : 'text-gray-500 hover:text-black'
              )}
            >
              {t.label} ({getCurrentList(t.key).length})
            </button>
          ))}
        </div>

        {/* Current Chips */}
        <div className="flex flex-wrap gap-2">
          {currentList.map((item) => (
            <span
              key={item}
              className="inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-xl bg-gray-50 border border-gray-200 text-xs font-bold text-gray-800"
            >
              <span>{item}</span>
              <button
                type="button"
                disabled={savingDict}
                onClick={() => handleRemoveDictItem(item)}
                className="p-0.5 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                title="Видалити зі списку"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
        </div>

        {/* Add New Item */}
        <div className="flex gap-2 pt-1">
          <input
            type="text"
            value={newItemText}
            onChange={(e) => setNewItemText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddDictItem();
              }
            }}
            placeholder={activeTabMeta.placeholder}
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-black outline-none text-sm"
          />
          <button
            type="button"
            disabled={savingDict || !newItemText.trim()}
            onClick={handleAddDictItem}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-black hover:bg-gray-800 text-white text-xs font-bold transition-colors disabled:opacity-40"
          >
            <Plus className="w-4 h-4" />
            Додати
          </button>
        </div>
      </div>

      {/* 2. Shoe Lasts (Колодки) Manager */}
      <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Ruler className="w-5 h-5 text-zinc-900" />
            <div>
              <h3 className="font-bold text-base text-gray-900">
                Колодки (шаблони розмірів та устілок)
              </h3>
              <p className="text-xs text-gray-400 mt-0.5">
                Додавайте нові колодки або редагуйте існуючі — вони одразу доступні при додаванні моделей
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openNewLastForm}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-black hover:bg-gray-800 text-white text-xs font-bold transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Нова колодка
          </button>
        </div>

        {/* Add / Edit Last Inline Form */}
        {lastFormOpen && (
          <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-extrabold text-sm text-gray-900">
                {editingLastId ? `Редагування колодки «${lastName}»` : 'Нова колодка'}
              </h4>
              <button
                type="button"
                onClick={() => setLastFormOpen(false)}
                className="p-1 text-gray-400 hover:text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
                  Назва колодки *
                </label>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Напр.: Taimer 2"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white focus:border-black outline-none text-sm font-bold"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-gray-400 tracking-widest">
                  Підказка по моделях (необов'язково)
                </label>
                <input
                  type="text"
                  value={lastHint}
                  onChange={(e) => setLastHint(e.target.value)}
                  placeholder="Напр.: Кеди 310, 319"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white focus:border-black outline-none text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-[10px] font-bold uppercase text-gray-400 tracking-widest block">
                Розміри колодки
              </span>
              <div className="flex flex-wrap gap-1.5">
                {getEditableSizes(lastSizes).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => toggleLastSize(sz)}
                    className={cn(
                      'min-w-[40px] px-2 py-1.5 rounded-lg border text-xs font-bold tabular-nums transition-colors',
                      lastSizes.includes(sz)
                        ? 'bg-black text-white border-black'
                        : 'bg-white text-gray-600 border-gray-200 hover:border-black'
                    )}
                  >
                    {sz}
                  </button>
                ))}
              </div>
              <CustomSizeAdder
                onAdd={(added) =>
                  setLastSizes((prev) => sortSizes(Array.from(new Set([...prev, ...added]))))
                }
              />
            </div>

            {lastSizes.length > 0 && (
              <div className="space-y-2">
                <span className="text-[10px] font-bold uppercase text-gray-400 tracking-widest block">
                  Довжина устілки в см (стопа = устілка − 0,5 см)
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[...lastSizes]
                    .sort((a, b) => Number(a) - Number(b))
                    .map((sz) => {
                      const num = Number((lastInsole[sz] || '').replace(',', '.'));
                      const foot = !isNaN(num) && num > 10 ? (num - 0.5).toFixed(1).replace(/\.0$/, '') : '';
                      return (
                        <div
                          key={sz}
                          className="flex items-center gap-1.5 bg-white border border-gray-200 rounded-xl px-2.5 py-1.5 tabular-nums"
                        >
                          <span className="text-xs font-extrabold text-gray-900 w-6">{sz}</span>
                          <input
                            type="text"
                            value={lastInsole[sz] || ''}
                            onChange={(e) =>
                              setLastInsole((prev) => ({ ...prev, [sz]: e.target.value }))
                            }
                            placeholder="26.5"
                            className="w-12 text-xs font-bold text-gray-900 outline-none border-b border-gray-200 focus:border-black text-center"
                          />
                          <span className="text-[10px] text-gray-400 whitespace-nowrap">
                            {foot ? `→ ${foot}*` : 'см'}
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLastFormOpen(false)}
                className="px-4 py-2 rounded-xl bg-white border border-gray-200 text-xs font-bold text-gray-600 hover:text-black"
              >
                Скасувати
              </button>
              <button
                type="button"
                disabled={savingLast}
                onClick={handleSaveLast}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingLast ? 'Зберігаємо...' : 'Зберегти колодку'}
              </button>
            </div>
          </div>
        )}

        {/* Existing Lasts List — compact spreadsheet-style mini-tables */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3 items-start">
          {shoeLasts.map((preset) => {
            const orderedSizes = sortSizes(preset.sizes);
            return (
              <div
                key={preset.id}
                className="border border-gray-200 rounded-2xl overflow-hidden bg-white shadow-xs hover:border-zinc-400 transition-colors"
              >
                <div className="px-3 py-2 bg-gray-50/90 border-b border-gray-200 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {preset.modelsHint && (
                      <p
                        className="text-[10px] font-semibold text-zinc-500 truncate"
                        title={preset.modelsHint}
                      >
                        {preset.modelsHint}
                      </p>
                    )}
                    <div className="font-extrabold text-sm text-zinc-950 leading-tight truncate">
                      {preset.name}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditLastForm(preset)}
                      className="p-1 rounded-md hover:bg-white text-gray-500 hover:text-black transition-colors"
                      title="Редагувати колодку"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteLast(preset)}
                      className="p-1 rounded-md hover:bg-red-50 text-gray-400 hover:text-red-600 transition-colors"
                      title="Видалити колодку"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <table className="w-full border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-zinc-50/80 text-[10px] leading-tight text-zinc-500 border-b border-gray-200">
                      <th className="py-1.5 px-2 text-center font-bold border-r border-gray-200 w-10">
                        Розм.
                      </th>
                      <th className="py-1.5 px-2 text-center font-bold border-r border-gray-200">
                        Устілка
                        <span className="block text-[9px] font-medium text-zinc-400">
                          (колодка)
                        </span>
                      </th>
                      <th className="py-1.5 px-2 text-center font-bold">
                        Реком.
                        <span className="block text-[9px] font-medium text-zinc-400">
                          стопа
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderedSizes.map((sz) => {
                      const insole = preset.insoleCm[sz];
                      const foot =
                        typeof insole === 'number' && !Number.isNaN(insole)
                          ? Number((insole - 0.5).toFixed(1))
                          : null;
                      return (
                        <tr
                          key={sz}
                          className="border-b border-gray-100 last:border-b-0 hover:bg-zinc-50/70"
                        >
                          <td className="py-1 px-2 text-center font-extrabold text-zinc-900 bg-gray-50/60 border-r border-gray-200">
                            {sz}
                          </td>
                          <td className="py-1 px-2 text-center font-semibold text-zinc-800 border-r border-gray-100">
                            {typeof insole === 'number' ? insole : '—'}
                          </td>
                          <td className="py-1 px-2 text-center font-medium text-zinc-600">
                            {foot !== null ? foot : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
