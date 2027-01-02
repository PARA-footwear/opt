import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  rectSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  X,
  Save,
  Star,
  ArrowLeft,
  ArrowRight,
  Trash2,
  Upload,
  ExternalLink,
  GripVertical,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import {
  db,
  doc,
  setDoc,
  storage,
  ref,
  uploadBytes,
  getDownloadURL,
  Timestamp,
} from '../firebase';
import {
  AVAILABLE_SIZES,
  type Product,
  type ProductBadge,
} from '../types';
import { useSettings } from '../context/SettingsContext';
import { lastPresetToSizeChart } from '../lib/lastPresets';
import { compressImageToWebp } from '../lib/imageUtils';
import { getEditableSizes, sortSizes } from '../lib/sizes';
import { CustomSizeAdder } from './CustomSizeAdder';

interface SortablePhotoCardProps {
  id: string;
  src: string;
  index: number;
  total: number;
  onMakeMain: () => void;
  onMoveLeft: () => void;
  onMoveRight: () => void;
  onRemove: () => void;
}

const SortablePhotoCard: React.FC<SortablePhotoCardProps> = ({
  id,
  src,
  index,
  total,
  onMakeMain,
  onMoveLeft,
  onMoveRight,
  onRemove,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 40 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'relative rounded-2xl border bg-white overflow-hidden flex flex-col transition-shadow',
        isDragging ? 'shadow-2xl ring-2 ring-zinc-900 opacity-95' : 'border-gray-200 hover:border-zinc-400',
        index === 0 && 'ring-2 ring-emerald-500 border-emerald-500'
      )}
    >
      <div
        {...attributes}
        {...listeners}
        className="relative aspect-square bg-white flex items-center justify-center p-1.5 cursor-grab active:cursor-grabbing"
        title="Перетягніть, щоб змінити порядок фото"
      >
        <img
          src={src}
          alt=""
          className="w-full h-full object-contain pointer-events-none select-none"
          referrerPolicy="no-referrer"
        />
        <span
          className={cn(
            'absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase tabular-nums shadow-sm',
            index === 0 ? 'bg-emerald-600 text-white' : 'bg-zinc-900/80 text-white'
          )}
        >
          {index === 0 ? 'Головне' : `#${index + 1}`}
        </span>
        <span className="absolute top-1.5 right-1.5 p-1 rounded-md bg-white/90 text-gray-500 border border-gray-200">
          <GripVertical className="w-3 h-3" />
        </span>
      </div>

      <div className="flex items-center justify-between gap-0.5 px-1.5 py-1 bg-gray-50 border-t border-gray-100">
        <div className="flex items-center gap-0.5">
          {index > 0 && (
            <button
              type="button"
              onClick={onMakeMain}
              className="p-1 rounded-md hover:bg-amber-100 text-amber-600 transition-colors"
              title="Зробити головним (#1)"
            >
              <Star className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={index === 0}
            onClick={onMoveLeft}
            className="p-1 rounded-md hover:bg-gray-200 text-gray-600 disabled:opacity-25 transition-colors"
            title="Вліво"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={onMoveRight}
            className="p-1 rounded-md hover:bg-gray-200 text-gray-600 disabled:opacity-25 transition-colors"
            title="Вправо"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="p-1 rounded-md hover:bg-red-100 text-red-500 transition-colors"
          title="Видалити фото"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

interface AdminQuickEditModalProps {
  product: Product;
  onClose: () => void;
}

export const AdminQuickEditModal: React.FC<AdminQuickEditModalProps> = ({ product, onClose }) => {
  const { categories, seasons, materials, colors, linings, shoeLasts } = useSettings();

  const [name, setName] = useState(product.name);
  const [category, setCategory] = useState(product.category);
  const [price, setPrice] = useState<string>(String(product.price ?? 0));
  const [inStock, setInStock] = useState(product.inStock);
  const [badge, setBadge] = useState<ProductBadge>(product.badge || 'none');
  const [pushedToBottom, setPushedToBottom] = useState(Boolean(product.pushedToBottom));
  const [season, setSeason] = useState(product.season || '');
  const [material, setMaterial] = useState(product.material || '');
  const [color, setColor] = useState(product.color || '');
  const [lining, setLining] = useState(product.lining || '');
  const [description, setDescription] = useState(product.description || '');
  const [lastName, setLastName] = useState(product.lastName || '');
  const [sizes, setSizes] = useState<string[]>(
    [...(product.sizes || [])].sort((a, b) => Number(a) - Number(b))
  );
  const [sizeChart, setSizeChart] = useState<Record<string, string>>(product.sizeChart || {});
  const [images, setImages] = useState<string[]>(product.images || []);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const uploadFiles = async (files: File[]) => {
    const imgFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imgFiles.length === 0) return;
    setUploading(true);
    try {
      const safeFolder = (name || product.id).trim().replace(/[^a-z0-9_-]/gi, '_').toLowerCase() || 'model';
      const uploadedUrls: string[] = [];
      for (let i = 0; i < imgFiles.length; i++) {
        const compressed = await compressImageToWebp(imgFiles[i]);
        const safeName = `${Date.now()}_${i}_${compressed.name.replace(/[^a-z0-9._-]/gi, '_')}`;
        const fileRef = ref(storage, `products/${safeFolder}/${safeName}`);
        const snap = await uploadBytes(fileRef, compressed);
        uploadedUrls.push(await getDownloadURL(snap.ref));
      }
      setImages((prev) => [...prev, ...uploadedUrls]);
      toast.success(`Додано фото: ${uploadedUrls.length}`);
    } catch (err) {
      console.error('Quick edit upload error:', err);
      toast.error('Помилка завантаження фото');
    } finally {
      setUploading(false);
    }
  };

  // Escape & body scroll lock + Ctrl+V photo paste
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    const onPaste = (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items || []);
      const files = items
        .filter((it) => it.type.startsWith('image/'))
        .map((it) => it.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (files.length > 0) {
        e.preventDefault();
        uploadFiles(files);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onPaste);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onPaste);
      document.body.style.overflow = prevOverflow;
    };
  }, [saving, onClose]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setImages((prev) => {
      const oldIndex = prev.findIndex((u, idx) => `${u}__${idx}` === active.id);
      const newIndex = prev.findIndex((u, idx) => `${u}__${idx}` === over.id);
      if (oldIndex === -1 || newIndex === -1) return prev;
      return arrayMove(prev, oldIndex, newIndex);
    });
  };

  const toggleSize = (sz: string) => {
    setSizes((prev) =>
      prev.includes(sz)
        ? prev.filter((s) => s !== sz)
        : [...prev, sz].sort((a, b) => Number(a) - Number(b))
    );
  };

  const applyLast = (val: string) => {
    const preset = shoeLasts.find((l) => l.name === val || l.id === val);
    if (!preset) {
      setLastName('');
      return;
    }
    setLastName(preset.name);
    setSizes([...preset.sizes].sort((a, b) => Number(a) - Number(b)));
    setSizeChart(lastPresetToSizeChart(preset));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      toast.error('Введіть назву моделі');
      return;
    }
    const numericPrice = Math.max(0, Number(price.replace(',', '.')) || 0);
    setSaving(true);
    try {
      const cleanedChart: Record<string, string> = {};
      for (const sz of sizes) {
        const cm = (sizeChart[sz] || '').trim();
        if (cm) cleanedChart[sz] = cm;
      }

      await setDoc(
        doc(db, 'products', product.id),
        {
          id: product.id,
          name: cleanName,
          category,
          inStock,
          badge,
          pushedToBottom: badge === 'hit' ? false : pushedToBottom,
          season,
          material,
          color,
          lining,
          description: description.trim(),
          lastName,
          sizes,
          sizeChart: cleanedChart,
          images,
        },
        { merge: true }
      );

      await setDoc(
        doc(db, 'product_prices', product.id),
        {
          price: numericPrice,
          updatedAt: Timestamp.now(),
        },
        { merge: true }
      );

      toast.success(`Модель «${cleanName}» оновлено`);
      onClose();
    } catch (err) {
      console.error('Quick edit save error:', err);
      toast.error('Помилка збереження змін');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
      onClick={() => !saving && onClose()}
    >
      <form
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-gray-200"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-gray-100 bg-gray-50/80 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-black text-gray-900 truncate">
              Швидке редагування: {product.name}
            </h2>
            <p className="text-[11px] text-gray-500">
              Перетягуйте фото мишкою або натисніть ★ щоб зробити фото головним • Ctrl+V вставляє фото
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Link
              to={`/admin?edit=${encodeURIComponent(product.id)}`}
              target="_blank"
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-gray-200 hover:border-black text-[11px] font-bold text-gray-700 transition-colors"
              title="Відкрити в повній адмін-панелі у новій вкладці"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              В адмінці
            </Link>
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="p-2 rounded-full hover:bg-gray-200 text-gray-500 hover:text-black transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Photos section with drag-and-drop */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[10px] font-bold uppercase tracking-widest text-gray-500">
                Фотографії ({images.length}) — перетягніть для зміни порядку
              </label>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-black text-white text-[11px] font-bold cursor-pointer transition-colors">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploading ? 'Завантаження...' : '+ Додати фото'}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={uploading}
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []) as File[];
                    e.target.value = '';
                    if (files.length) uploadFiles(files);
                  }}
                  className="hidden"
                />
              </label>
            </div>

            {images.length > 0 ? (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext
                  items={images.map((u, idx) => `${u}__${idx}`)}
                  strategy={rectSortingStrategy}
                >
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                    {images.map((src, idx) => (
                      <SortablePhotoCard
                        key={`${src}__${idx}`}
                        id={`${src}__${idx}`}
                        src={src}
                        index={idx}
                        total={images.length}
                        onMakeMain={() => setImages((prev) => arrayMove(prev, idx, 0))}
                        onMoveLeft={() =>
                          idx > 0 && setImages((prev) => arrayMove(prev, idx, idx - 1))
                        }
                        onMoveRight={() =>
                          idx < images.length - 1 &&
                          setImages((prev) => arrayMove(prev, idx, idx + 1))
                        }
                        onRemove={() =>
                          setImages((prev) => prev.filter((_, i) => i !== idx))
                        }
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            ) : (
              <div className="p-6 rounded-2xl border border-dashed border-gray-300 text-center text-xs text-gray-400">
                Немає фотографій. Натисніть «+ Додати фото» або вставте через Ctrl+V.
              </div>
            )}
          </div>

          {/* Core Fields */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="col-span-2 sm:col-span-1 space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider">
                Назва *
              </label>
              <input
                required
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:border-black outline-none text-xs font-bold"
              />
            </div>

            <div className="col-span-2 sm:col-span-1 space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider">
                Категорія
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-gray-200 focus:border-black outline-none bg-white text-xs font-semibold"
              >
                {category && !categories.includes(category) && (
                  <option value={category}>{category}</option>
                )}
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider">
                Оптова ціна ($)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:border-black outline-none text-xs font-black tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider">
                Бейдж
              </label>
              <select
                value={badge}
                onChange={(e) => setBadge(e.target.value as ProductBadge)}
                className="w-full px-2.5 py-2 rounded-xl border border-gray-200 focus:border-black outline-none bg-white text-xs font-semibold"
              >
                <option value="none">Без бейджа</option>
                <option value="hit">Хіт (в топ)</option>
                <option value="new">Новинка</option>
                <option value="sale">Акція</option>
                <option value="low">Мало залишилось</option>
              </select>
            </div>
          </div>

          {/* Toggles */}
          <div className="flex flex-wrap items-center gap-4 px-3.5 py-2.5 rounded-2xl bg-gray-50 border border-gray-200/80 text-xs font-bold">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={inStock}
                onChange={(e) => setInStock(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              <span className={inStock ? 'text-emerald-700' : 'text-red-600'}>
                {inStock ? 'В наявності' : 'Немає в наявності'}
              </span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={pushedToBottom}
                disabled={badge === 'hit'}
                onChange={(e) => setPushedToBottom(e.target.checked)}
                className="w-4 h-4 accent-indigo-600"
              />
              <span className={pushedToBottom ? 'text-indigo-700' : 'text-gray-600'}>
                Опустити в самий низ вітрини
              </span>
            </label>
          </div>

          {/* Characteristics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider">
                Сезон
              </label>
              <select
                value={season}
                onChange={(e) => setSeason(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-gray-200 focus:border-black outline-none bg-white text-xs font-medium"
              >
                <option value="">Не вказано</option>
                {season && !seasons.includes(season) && <option value={season}>{season}</option>}
                {seasons.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider">
                Матеріал
              </label>
              <select
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-gray-200 focus:border-black outline-none bg-white text-xs font-medium"
              >
                <option value="">Не вказано</option>
                {material && !materials.includes(material) && (
                  <option value={material}>{material}</option>
                )}
                {materials.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider">
                Колір
              </label>
              <select
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-gray-200 focus:border-black outline-none bg-white text-xs font-medium"
              >
                <option value="">Не вказано</option>
                {color && !colors.includes(color) && <option value={color}>{color}</option>}
                {colors.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider">
                Підкладка
              </label>
              <select
                value={lining}
                onChange={(e) => setLining(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-gray-200 focus:border-black outline-none bg-white text-xs font-medium"
              >
                <option value="">Не вказано</option>
                {lining && !linings.includes(lining) && <option value={lining}>{lining}</option>}
                {linings.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Shoe Last & Sizes */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider">
                Колодка (автозаповнення розмірів і см)
              </label>
              <select
                value={lastName}
                onChange={(e) => applyLast(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-gray-200 focus:border-black outline-none bg-white text-xs font-semibold"
              >
                <option value="">Вручну</option>
                {lastName && !shoeLasts.some((l) => l.name === lastName) && (
                  <option value={lastName}>{lastName}</option>
                )}
                {shoeLasts.map((l) => (
                  <option key={l.id} value={l.name}>
                    {l.name} ({l.sizes[0]}–{l.sizes[l.sizes.length - 1]})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider">
                Розміри в наявності
              </label>
              <div className="flex flex-wrap gap-1">
                {getEditableSizes(sizes).map((sz) => {
                  const active = sizes.includes(sz);
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => toggleSize(sz)}
                      className={cn(
                        'min-w-[34px] px-1.5 py-1.5 rounded-lg text-xs font-bold tabular-nums transition-colors',
                        active
                          ? 'bg-zinc-950 text-white'
                          : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                      )}
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>
              <CustomSizeAdder
                compact
                onAdd={(added) =>
                  setSizes((prev) => sortSizes(Array.from(new Set([...prev, ...added]))))
                }
              />
            </div>
          </div>

          {/* Description */}
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider">
              Опис (необов'язково)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Особливості моделі..."
              className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:border-black outline-none text-xs"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-gray-100 bg-gray-50/80 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-white border border-gray-200 hover:border-black text-xs font-bold text-gray-700 transition-colors"
          >
            Скасувати
          </button>
          <button
            type="submit"
            disabled={saving || uploading}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold transition-colors disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Зберігаємо...' : 'Зберегти зміни'}
          </button>
        </div>
      </form>
    </div>
  );
};
