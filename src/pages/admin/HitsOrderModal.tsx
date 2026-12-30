import React, { useEffect, useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { X, GripVertical, Flame, ChevronLeft, ChevronRight, ArrowUpToLine, Save } from 'lucide-react';
import { toast } from 'sonner';
import { db, doc, writeBatch } from '../../firebase';
import type { Product } from '../../types';

interface HitsOrderModalProps {
  products: Product[];
  onClose: () => void;
}

interface SortableHitCardProps {
  key?: React.Key;
  product: Product;
  index: number;
  total: number;
  onMove: (from: number, to: number) => void;
}

function SortableHitCard({ product, index, total, onMove }: SortableHitCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: product.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 30 : 1,
    opacity: isDragging ? 0.65 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="bg-white border border-gray-200 rounded-2xl overflow-hidden flex flex-col shadow-sm hover:border-amber-400 transition-colors select-none"
    >
      {/* Draggable image area */}
      <div
        {...attributes}
        {...listeners}
        className="relative aspect-square bg-white cursor-grab active:cursor-grabbing flex items-center justify-center p-2 border-b border-gray-100"
        title="Перетягніть, щоб змінити порядок"
      >
        {product.images[0] ? (
          <img
            src={product.images[0]}
            alt={product.name}
            className="w-full h-full object-contain pointer-events-none"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="text-[11px] text-gray-400">Без фото</span>
        )}

        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-lg bg-amber-500 text-white text-[11px] font-black tabular-nums shadow-sm">
          #{index + 1}
        </span>

        <span className="absolute top-2 right-2 p-1 rounded-lg bg-white/90 border border-gray-200 text-gray-500 shadow-sm">
          <GripVertical className="w-3.5 h-3.5" />
        </span>

        {!product.inStock && (
          <span className="absolute bottom-1.5 left-1.5 right-1.5 text-center py-0.5 rounded bg-red-100/95 text-red-700 text-[10px] font-bold">
            Немає в наявності
          </span>
        )}
      </div>

      {/* Info + quick move controls */}
      <div className="p-2.5 flex flex-col gap-1.5 bg-gray-50/60">
        <div className="flex items-baseline justify-between gap-1">
          <span className="text-xs font-extrabold text-gray-900 truncate" title={product.name}>
            {product.name}
          </span>
          {typeof product.price === 'number' && product.price > 0 && (
            <span className="text-[11px] font-bold text-gray-600 tabular-nums shrink-0">
              ${product.price}
            </span>
          )}
        </div>
        <div className="text-[10px] text-gray-400 truncate">
          {product.category}
          {product.season ? ` • ${product.season}` : ''}
        </div>

        <div className="flex items-center justify-between gap-1 pt-1 border-t border-gray-200/70">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(index, 0)}
            className="p-1 rounded-lg bg-white border border-gray-200 hover:border-black text-gray-600 hover:text-black disabled:opacity-30 transition-colors"
            title="На перше місце (#1)"
          >
            <ArrowUpToLine className="w-3.5 h-3.5" />
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={index === 0}
              onClick={() => onMove(index, index - 1)}
              className="p-1 rounded-lg bg-white border border-gray-200 hover:border-black text-gray-600 hover:text-black disabled:opacity-30 transition-colors"
              title="Перемістити раніше"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={index === total - 1}
              onClick={() => onMove(index, index + 1)}
              className="p-1 rounded-lg bg-white border border-gray-200 hover:border-black text-gray-600 hover:text-black disabled:opacity-30 transition-colors"
              title="Перемістити пізніше"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export const HitsOrderModal: React.FC<HitsOrderModalProps> = ({ products, onClose }) => {
  const [orderedHits, setOrderedHits] = useState<Product[]>(() =>
    products
      .filter((p) => p.badge === 'hit')
      .sort((a, b) => {
        const ao = typeof a.sortOrder === 'number' ? a.sortOrder : 999999;
        const bo = typeof b.sortOrder === 'number' ? b.sortOrder : 999999;
        if (ao !== bo) return ao - bo;
        return a.name.localeCompare(b.name, 'uk', { numeric: true });
      })
  );
  const [saving, setSaving] = useState(false);
  const [hasOrderChanged, setHasOrderChanged] = useState(false);

  const requestClose = () => {
    if (saving) return;
    if (hasOrderChanged && !window.confirm('Закрити без збереження нового порядку хітів?')) {
      return;
    }
    onClose();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasOrderChanged, saving, onClose]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setHasOrderChanged(true);
    setOrderedHits((items) => {
      const oldIndex = items.findIndex((i) => i.id === active.id);
      const newIndex = items.findIndex((i) => i.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return items;
      return arrayMove(items, oldIndex, newIndex);
    });
  };

  const handleMove = (from: number, to: number) => {
    setHasOrderChanged(true);
    setOrderedHits((items) => {
      if (to < 0 || to >= items.length) return items;
      return arrayMove(items, from, to);
    });
  };

  const handleSave = async () => {
    if (orderedHits.length === 0) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      const batch = writeBatch(db);
      orderedHits.forEach((p, idx) => {
        batch.update(doc(db, 'products', p.id), { sortOrder: idx + 1 });
      });
      await batch.commit();
      toast.success(`Порядок хітів збережено (${orderedHits.length} шт.)`);
      onClose();
    } catch (err) {
      console.error('Save hits order error:', err);
      toast.error('Помилка збереження порядку хітів');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={requestClose}
    >
      <div
        className="bg-white rounded-3xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl border border-gray-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3 bg-amber-50/50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
              <Flame className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-gray-900 truncate">
                Порядок хітів на вітрині ({orderedHits.length})
              </h3>
              <p className="text-xs text-gray-500">
                Перетягуйте картки мишкою або використовуйте стрілки — саме в такому порядку хіти
                будуть йти першими в каталозі.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white text-gray-500 hover:text-black transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 bg-gray-50/40">
          {orderedHits.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <Flame className="w-10 h-10 text-amber-300 mx-auto" />
              <p className="text-sm font-bold text-gray-700">Поки немає моделей з бейджем «Хіт»</p>
              <p className="text-xs text-gray-500 max-w-md mx-auto">
                Позначте потрібні моделі бейджем <strong>Хіт</strong> у масовому редагуванні
                (стовпець M • Бейдж) або в картці товару, а потім налаштуйте їхній порядок тут.
              </p>
            </div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={orderedHits.map((p) => p.id)}
                strategy={rectSortingStrategy}
              >
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                  {orderedHits.map((product, index) => (
                    <SortableHitCard
                      key={product.id}
                      product={product}
                      index={index}
                      total={orderedHits.length}
                      onMove={handleMove}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-gray-100 bg-white flex items-center justify-between gap-3">
          <span className="text-xs text-gray-400">
            Підказка: кнопка «На перше місце» одразу переносить модель на позицію #1
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold transition-colors"
            >
              Скасувати
            </button>
            <button
              type="button"
              disabled={saving || orderedHits.length === 0}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-black hover:bg-zinc-800 text-white text-xs font-bold transition-colors disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Зберігаємо...' : 'Зберегти порядок'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
