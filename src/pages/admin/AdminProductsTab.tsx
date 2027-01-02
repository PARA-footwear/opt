import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
  horizontalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Image as ImageIcon,
  Trash2,
  Search,
  Settings,
  CheckCircle2,
  X,
  ShieldCheck,
  Table2,
  Download,
  Upload,
  Save,
  Copy,
  FileSpreadsheet,
  FileDown,
  Flame,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/src/lib/utils';
import {
  db,
  storage,
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  onSnapshot,
  query,
  orderBy,
  ref,
  uploadBytes,
  getDownloadURL,
  Timestamp,
  writeBatch,
  handleFirestoreError,
  OperationType,
} from '../../firebase';
import {
  AVAILABLE_SIZES,
  CATEGORIES,
  type Product,
  type ProductBadge,
} from '../../types';
import { useSettings } from '../../context/SettingsContext';
import { compressImageToWebp } from '../../lib/imageUtils';
import { lastPresetToSizeChart } from '../../lib/lastPresets';
import { getEditableSizes, sortSizes } from '../../lib/sizes';
import { CustomSizeAdder } from '../../components/CustomSizeAdder';
import { BulkProductSheet, type BulkDraft } from './BulkProductSheet';
import { ExcelBulkImportModal } from './ExcelBulkImportModal';
import { CostSyncModal } from './CostSyncModal';
import { HitsOrderModal } from './HitsOrderModal';
import { AdminPdfExportModal } from './AdminPdfExportModal';

interface SortableImageProps {
  key?: React.Key;
  url: string;
  index: number;
  onRemove: (index: number) => void;
}

function SortableImage({ url, index, onRemove }: SortableImageProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: url,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 10 : 1,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="relative group aspect-square rounded-xl overflow-hidden bg-gray-100 border border-gray-200"
    >
      <img
        src={url}
        alt={`Product ${index}`}
        className="w-full h-full object-contain p-1"
        referrerPolicy="no-referrer"
      />
      <div
        {...attributes}
        {...listeners}
        className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors cursor-move flex items-center justify-center"
      >
        <div className="opacity-0 group-hover:opacity-100 bg-white/90 p-1.5 rounded-lg shadow-sm">
          <ImageIcon className="w-4 h-4 text-gray-600" />
        </div>
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRemove(index);
        }}
        className="absolute top-2 right-2 p-1.5 bg-white/90 rounded-lg text-red-500 opacity-0 group-hover:opacity-100 transition-opacity shadow-sm hover:bg-red-50"
      >
        <Trash2 className="w-4 h-4" />
      </button>
      <div className="absolute bottom-2 left-2 px-2 py-0.5 bg-black/50 text-white text-[10px] rounded-full backdrop-blur-sm">
        {index + 1}
      </div>
    </div>
  );
}

const initialFormState: Partial<Product> = {
  name: '',
  category: CATEGORIES[0],
  price: 0,
  sizes: [],
  sizeChart: {},
  lastName: '',
  images: [],
  inStock: true,
  description: '',
  badge: 'none',
  season: '',
  material: '',
  color: '',
  lining: '',
};

const BULK_DRAFTS_STORAGE_KEY = 'braxton_bulk_drafts_v1';

function isDraftChanged(p: Product, d: BulkDraft): boolean {
  const sizesChanged =
    (p.sizes || []).length !== (d.sizes || []).length ||
    [...(p.sizes || [])].sort().join(',') !== [...(d.sizes || [])].sort().join(',');
  const chartChanged =
    JSON.stringify(p.sizeChart || {}) !== JSON.stringify(d.sizeChart || {});
  return (
    p.name !== (d.name || '').trim() ||
    (p.price ?? 0) !== Number(d.price) ||
    (p.costPrice ?? 0) !== Number(d.costPrice || 0) ||
    Boolean(p.manualPrice) !== Boolean(d.manualPrice) ||
    p.category !== d.category ||
    p.inStock !== d.inStock ||
    (p.badge || 'none') !== d.badge ||
    sizesChanged ||
    chartChanged ||
    (p.lastName || '') !== (d.lastName || '') ||
    (p.season || '') !== (d.season || '') ||
    (p.material || '') !== (d.material || '') ||
    (p.color || '') !== (d.color || '') ||
    (p.lining || '') !== (d.lining || '')
  );
}

export const AdminProductsTab = () => {
  const { formatUAH, categories, seasons, materials, colors, linings, shoeLasts } = useSettings();
  const [searchParams, setSearchParams] = useSearchParams();
  const [rawProducts, setRawProducts] = useState<Product[]>([]);
  const [priceMap, setPriceMap] = useState<Record<string, number>>({});
  const [costMap, setCostMap] = useState<Record<string, { costPrice: number; manualPrice: boolean }>>({});
  const [uploading, setUploading] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [adminCategory, setAdminCategory] = useState('Всі');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [mobileFormOpen, setMobileFormOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [inlinePriceEditId, setInlinePriceEditId] = useState<string | null>(null);
  const [inlinePriceValue, setInlinePriceValue] = useState<string>('');
  const [bulkMode, setBulkMode] = useState(false);
  const [excelImportOpen, setExcelImportOpen] = useState(false);
  const [costSyncOpen, setCostSyncOpen] = useState(false);
  const [hitsOrderOpen, setHitsOrderOpen] = useState(false);
  const [pdfExportOpen, setPdfExportOpen] = useState(false);
  const [bulkDrafts, setBulkDrafts] = useState<Record<string, BulkDraft>>({});
  const [savingBulk, setSavingBulk] = useState(false);
  const [restoredDraftsChecked, setRestoredDraftsChecked] = useState(false);
  const [newProduct, setNewProduct] = useState<Partial<Product>>(initialFormState);
  const [uploadSessionId, setUploadSessionId] = useState(() =>
    Math.random().toString(36).substring(7)
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  useEffect(() => {
    const q = query(collection(db, 'products'), orderBy('name'));
    const unsubProducts = onSnapshot(
      q,
      (snapshot) => {
        setRawProducts(
          snapshot.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              name: data.name || '',
              category: data.category || '',
              inStock: data.inStock !== false,
              sizes: Array.isArray(data.sizes) ? data.sizes : [],
              sizeChart:
                data.sizeChart && typeof data.sizeChart === 'object' ? data.sizeChart : undefined,
              lastName: data.lastName || '',
              images: Array.isArray(data.images) ? data.images : [],
              description: data.description || '',
              badge: (data.badge as ProductBadge) || 'none',
              sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : undefined,
              season: data.season || '',
              material: data.material || '',
              sole: data.sole || '',
              color: data.color || '',
              lining: data.lining || '',
              legacyPrice: typeof data.price === 'number' ? data.price : undefined,
            } as Product;
          })
        );
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, 'products');
        } catch {}
      }
    );

    const unsubPrices = onSnapshot(collection(db, 'product_prices'), (snapshot) => {
      const map: Record<string, number> = {};
      snapshot.docs.forEach((d) => {
        const data = d.data();
        if (typeof data.price === 'number') map[d.id] = data.price;
      });
      setPriceMap(map);
    });

    const unsubCosts = onSnapshot(
      collection(db, 'product_costs'),
      (snapshot) => {
        const map: Record<string, { costPrice: number; manualPrice: boolean }> = {};
        snapshot.docs.forEach((d) => {
          const data = d.data();
          if (typeof data.costPrice === 'number') {
            map[d.id] = {
              costPrice: data.costPrice,
              manualPrice: Boolean(data.manualPrice),
            };
          }
        });
        setCostMap(map);
      },
      (err) => console.warn('product_costs listener warning:', err.message)
    );

    return () => {
      unsubProducts();
      unsubPrices();
      unsubCosts();
    };
  }, []);

  const products = useMemo(
    () =>
      rawProducts.map((p) => ({
        ...p,
        price: typeof priceMap[p.id] === 'number' ? priceMap[p.id] : p.legacyPrice ?? 0,
        costPrice: costMap[p.id]?.costPrice,
        manualPrice: costMap[p.id]?.manualPrice ?? false,
      })),
    [rawProducts, priceMap, costMap]
  );

  const legacyCount = useMemo(
    () => rawProducts.filter((p) => typeof p.legacyPrice === 'number').length,
    [rawProducts]
  );

  const filteredProducts = useMemo(
    () =>
      products
        .filter((p) => {
          const matchesSearch = p.name.toLowerCase().includes(searchTerm.toLowerCase());
          const matchesCategory = adminCategory === 'Всі' || p.category === adminCategory;
          return matchesSearch && matchesCategory;
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    [products, searchTerm, adminCategory]
  );

  const handleMigrateLegacyPrices = async () => {
    const toMigrate = rawProducts.filter((p) => typeof p.legacyPrice === 'number');
    if (!toMigrate.length) return;
    setMigrating(true);
    try {
      // Chunk into batches of 200 products (400 writes < Firestore 500-op limit)
      for (let i = 0; i < toMigrate.length; i += 200) {
        const chunk = toMigrate.slice(i, i + 200);
        const batch = writeBatch(db);
        chunk.forEach((p) => {
          const finalPrice = typeof priceMap[p.id] === 'number' ? priceMap[p.id] : p.legacyPrice!;
          batch.set(
            doc(db, 'product_prices', p.id),
            { price: finalPrice, updatedAt: Timestamp.now() },
            { merge: true }
          );
          batch.update(doc(db, 'products', p.id), { price: deleteField() });
        });
        await batch.commit();
      }
      toast.success(`Перенесено ${toMigrate.length} цін у захищену колекцію!`);
    } catch (err) {
      console.error('Migration error:', err);
      toast.error('Помилка міграції цін. Перевірте оновлені Firestore Rules.');
    } finally {
      setMigrating(false);
    }
  };

  const updatePrice = async (id: string, newPrice: number) => {
    if (isNaN(newPrice) || newPrice < 0) {
      toast.error('Некоректна ціна');
      return;
    }
    try {
      await setDoc(
        doc(db, 'product_prices', id),
        { price: newPrice, updatedAt: Timestamp.now() },
        { merge: true }
      );
      // Strip legacy public price if it still existed
      const existing = rawProducts.find((p) => p.id === id);
      if (existing && typeof existing.legacyPrice === 'number') {
        await updateDoc(doc(db, 'products', id), { price: deleteField() });
      }
      toast.success('Ціну оновлено');
      setInlinePriceEditId(null);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `product_prices/${id}`);
      } catch {}
      toast.error('Помилка оновлення ціни');
    }
  };

  const toggleStock = async (id: string, currentStatus: boolean) => {
    try {
      await updateDoc(doc(db, 'products', id), { inStock: !currentStatus });
      toast.success(`Статус змінено: ${!currentStatus ? 'В наявності' : 'Немає'}`);
    } catch (error) {
      toast.error('Помилка зміни статусу');
    }
  };

  const startEdit = (product: Product) => {
    setEditingId(product.id);
    setMobileFormOpen(true);
    setNewProduct({
      name: product.name,
      category: product.category,
      price: product.price ?? 0,
      sizes: product.sizes,
      sizeChart: product.sizeChart ? { ...product.sizeChart } : {},
      lastName: product.lastName || '',
      images: product.images,
      inStock: product.inStock,
      description: product.description || '',
      badge: product.badge || 'none',
      season: product.season || '',
      material: product.material || '',
      color: product.color || '',
      lining: product.lining || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Deep-link from customer catalog (?edit=PRODUCT_ID) directly into edit form
  useEffect(() => {
    const editId = searchParams.get('edit');
    if (!editId || products.length === 0) return;
    const target = products.find((p) => p.id === editId);
    if (!target) return;
    setBulkMode(false);
    startEdit(target);
    const next = new URLSearchParams(searchParams);
    next.delete('edit');
    setSearchParams(next, { replace: true });
  }, [searchParams, products, setSearchParams]);

  const duplicateProduct = (product: Product) => {
    setEditingId(null);
    setUploadSessionId(Math.random().toString(36).substring(7));
    setNewProduct({
      name: `${product.name} (копія)`,
      category: product.category,
      price: product.price ?? 0,
      sizes: [...product.sizes],
      sizeChart: product.sizeChart ? { ...product.sizeChart } : {},
      lastName: product.lastName || '',
      images: [],
      inStock: product.inStock,
      description: product.description || '',
      badge: product.badge || 'none',
      season: product.season || '',
      material: product.material || '',
      color: product.color || '',
      lining: product.lining || '',
    });
    toast.info('Модель скопійовано у форму — змініть назву, колір та додайте фото');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetForm = () => {
    setEditingId(null);
    setNewProduct(initialFormState);
    setUploadSessionId(Math.random().toString(36).substring(7));
  };

  const processFiles = async (files: FileList | File[]) => {
    if (!files.length) return;
    setUploading(true);
    const uploadedUrls: string[] = [];

    try {
      const productName = (newProduct.name || '')
        .trim()
        .replace(/[^a-z0-9]/gi, '_')
        .toLowerCase();
      const folder = productName || editingId || `new_${uploadSessionId}`;
      for (const rawFile of Array.from(files)) {
        const compressed = await compressImageToWebp(rawFile);
        const safeName = `${Date.now()}_${compressed.name.replace(/[^a-z0-9._-]/gi, '_')}`;
        const fileRef = ref(storage, `products/${folder}/${safeName}`);
        const snapshot = await uploadBytes(fileRef, compressed);
        const url = await getDownloadURL(snapshot.ref);
        if (!newProduct.images?.includes(url)) {
          uploadedUrls.push(url);
        }
      }
      if (uploadedUrls.length > 0) {
        setNewProduct((prev) => ({
          ...prev,
          images: [...(prev.images || []), ...uploadedUrls],
        }));
        toast.success('Фото оптимізовано (WebP) та завантажено');
      }
    } catch (err) {
      console.error('Upload error:', err);
      toast.error('Помилка завантаження фото');
    } finally {
      setUploading(false);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      setNewProduct((prev) => {
        const images = prev.images || [];
        const oldIndex = images.indexOf(active.id as string);
        const newIndex = images.indexOf(over.id as string);
        if (oldIndex === -1 || newIndex === -1) return prev;
        return { ...prev, images: arrayMove(images, oldIndex, newIndex) };
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProduct.images?.length) {
      toast.error('Додайте хоча б одне фото');
      return;
    }
    if (!newProduct.sizes?.length) {
      toast.error('Виберіть хоча б один розмір');
      return;
    }

    const toastId = toast.loading(editingId ? 'Оновлення товару...' : 'Додавання товару...');
    try {
      const cleanSizeChart: Record<string, string> = {};
      for (const sz of newProduct.sizes || []) {
        const val = (newProduct.sizeChart?.[sz] || '').trim();
        if (val) cleanSizeChart[sz] = val;
      }
      const publicData: Record<string, unknown> = {
        name: (newProduct.name || '').trim(),
        category: newProduct.category || CATEGORIES[0],
        sizes: newProduct.sizes || [],
        sizeChart: cleanSizeChart,
        lastName: newProduct.lastName || '',
        images: newProduct.images || [],
        inStock: newProduct.inStock !== false,
        description: (newProduct.description || '').trim(),
        badge: (newProduct.badge as ProductBadge) || 'none',
        season: newProduct.season || '',
        material: newProduct.material || '',
        color: newProduct.color || '',
        lining: newProduct.lining || '',
      };
      const numericPrice = Number(newProduct.price) || 0;

      if (editingId) {
        await setDoc(
          doc(db, 'products', editingId),
          { ...publicData, id: editingId },
          { merge: true }
        );
        await setDoc(doc(db, 'product_prices', editingId), {
          price: numericPrice,
          updatedAt: Timestamp.now(),
        });
        toast.success('Товар оновлено', { id: toastId });
      } else {
        const newDocRef = doc(collection(db, 'products'));
        await setDoc(newDocRef, { ...publicData, id: newDocRef.id });
        await setDoc(doc(db, 'product_prices', newDocRef.id), {
          price: numericPrice,
          updatedAt: Timestamp.now(),
        });
        toast.success('Товар додано', { id: toastId });
      }

      resetForm();
    } catch (err) {
      console.error('Error saving product:', err);
      toast.error('Помилка при збереженні', { id: toastId });
    }
  };

  const toggleSize = (size: string) => {
    const currentSizes = newProduct.sizes || [];
    if (currentSizes.includes(size)) {
      setNewProduct({ ...newProduct, sizes: currentSizes.filter((s) => s !== size) });
    } else {
      setNewProduct({
        ...newProduct,
        sizes: [...currentSizes, size].sort((a, b) => Number(a) - Number(b)),
      });
    }
  };

  const applyLastPresetToForm = (lastId: string) => {
    const preset = shoeLasts.find((l) => l.id === lastId || l.name === lastId);
    if (!preset) {
      setNewProduct((prev) => ({ ...prev, lastName: '' }));
      return;
    }
    setNewProduct((prev) => ({
      ...prev,
      lastName: preset.name,
      sizes: [...preset.sizes],
      sizeChart: lastPresetToSizeChart(preset),
    }));
  };

  const enterBulkMode = () => {
    const drafts: Record<string, BulkDraft> = {};
    products.forEach((p) => {
      drafts[p.id] = {
        name: p.name,
        price: p.price ?? 0,
        costPrice: p.costPrice ?? 0,
        manualPrice: Boolean(p.manualPrice),
        category: p.category,
        inStock: p.inStock,
        badge: p.badge || 'none',
        sizes: p.sizes || [],
        sizeChart: p.sizeChart ? { ...p.sizeChart } : {},
        lastName: p.lastName || '',
        season: p.season || '',
        material: p.material || '',
        color: p.color || '',
        lining: p.lining || '',
      };
    });
    setBulkDrafts(drafts);
    setBulkMode(true);
  };

  // Auto-restore unsaved bulk edits from localStorage after reload/re-login
  useEffect(() => {
    if (restoredDraftsChecked || products.length === 0) return;
    setRestoredDraftsChecked(true);
    try {
      const raw = localStorage.getItem(BULK_DRAFTS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        savedAt?: number;
        drafts?: Record<string, BulkDraft>;
      };
      if (
        !parsed?.drafts ||
        (parsed.savedAt && Date.now() - parsed.savedAt > 24 * 60 * 60 * 1000)
      ) {
        localStorage.removeItem(BULK_DRAFTS_STORAGE_KEY);
        return;
      }
      const restoredCount = Object.keys(parsed.drafts).filter((id) =>
        products.some((p) => p.id === id)
      ).length;
      if (restoredCount === 0) {
        localStorage.removeItem(BULK_DRAFTS_STORAGE_KEY);
        return;
      }
      const merged: Record<string, BulkDraft> = {};
      products.forEach((p) => {
        merged[p.id] = parsed.drafts![p.id] || {
          name: p.name,
          price: p.price ?? 0,
          costPrice: p.costPrice ?? 0,
          manualPrice: Boolean(p.manualPrice),
          category: p.category,
          inStock: p.inStock,
          badge: p.badge || 'none',
          sizes: p.sizes || [],
          sizeChart: p.sizeChart ? { ...p.sizeChart } : {},
          lastName: p.lastName || '',
          season: p.season || '',
          material: p.material || '',
          color: p.color || '',
          lining: p.lining || '',
        };
      });
      setBulkDrafts(merged);
      setBulkMode(true);
      toast.info(`Відновлено ${restoredCount} незбережених змін у таблиці!`, {
        duration: 6000,
      });
    } catch {
      localStorage.removeItem(BULK_DRAFTS_STORAGE_KEY);
    }
  }, [products, restoredDraftsChecked]);

  // Continuously persist modified bulk drafts to localStorage so edits are never lost
  useEffect(() => {
    if (!bulkMode || products.length === 0) return;
    try {
      const changedOnly: Record<string, BulkDraft> = {};
      for (const p of products) {
        const d = bulkDrafts[p.id];
        if (d && isDraftChanged(p, d)) {
          changedOnly[p.id] = d;
        }
      }
      if (Object.keys(changedOnly).length > 0) {
        localStorage.setItem(
          BULK_DRAFTS_STORAGE_KEY,
          JSON.stringify({ savedAt: Date.now(), drafts: changedOnly })
        );
      } else {
        localStorage.removeItem(BULK_DRAFTS_STORAGE_KEY);
      }
    } catch {
      // ignore quota errors
    }
  }, [bulkMode, bulkDrafts, products]);

  // Warn before closing/reloading tab if there are unsaved bulk edits
  useEffect(() => {
    if (!bulkMode) return;
    const hasUnsaved = products.some((p) => {
      const d = bulkDrafts[p.id];
      return Boolean(d && isDraftChanged(p, d));
    });
    if (!hasUnsaved) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [bulkMode, bulkDrafts, products]);

  const handleCancelBulk = () => {
    const unsavedCount = products.filter((p) => {
      const d = bulkDrafts[p.id];
      return Boolean(d && isDraftChanged(p, d));
    }).length;
    if (
      unsavedCount > 0 &&
      !window.confirm(`У вас є ${unsavedCount} незбережених змін. Закрити без збереження?`)
    ) {
      return;
    }
    localStorage.removeItem(BULK_DRAFTS_STORAGE_KEY);
    setBulkMode(false);
  };

  const handleSaveBulk = async () => {
    setSavingBulk(true);
    try {
      let batch = writeBatch(db);
      let opsInBatch = 0;
      let changed = 0;

      const flushIfNeeded = async () => {
        if (opsInBatch >= 380) {
          await batch.commit();
          batch = writeBatch(db);
          opsInBatch = 0;
        }
      };

      for (const p of products) {
        const d = bulkDrafts[p.id];
        if (!d) continue;
        const priceChanged = (p.price ?? 0) !== Number(d.price);
        const costChanged =
          (p.costPrice ?? 0) !== Number(d.costPrice || 0) ||
          Boolean(p.manualPrice) !== Boolean(d.manualPrice);
        const sizesChanged =
          (p.sizes || []).length !== (d.sizes || []).length ||
          [...(p.sizes || [])].sort().join(',') !== [...(d.sizes || [])].sort().join(',');
        const chartChanged =
          JSON.stringify(p.sizeChart || {}) !== JSON.stringify(d.sizeChart || {});
        const metaChanged =
          p.name !== d.name.trim() ||
          p.category !== d.category ||
          p.inStock !== d.inStock ||
          (p.badge || 'none') !== d.badge ||
          sizesChanged ||
          chartChanged ||
          (p.lastName || '') !== (d.lastName || '') ||
          (p.season || '') !== (d.season || '') ||
          (p.material || '') !== (d.material || '') ||
          (p.color || '') !== (d.color || '') ||
          (p.lining || '') !== (d.lining || '');

        if (metaChanged) {
          batch.update(doc(db, 'products', p.id), {
            name: d.name.trim() || p.name,
            category: d.category,
            inStock: d.inStock,
            badge: d.badge,
            sizes: d.sizes,
            sizeChart: d.sizeChart || {},
            lastName: d.lastName || '',
            season: d.season || '',
            material: d.material || '',
            color: d.color || '',
            lining: d.lining || '',
          });
          opsInBatch += 1;
          changed += 1;
        }
        if (priceChanged) {
          batch.set(
            doc(db, 'product_prices', p.id),
            { price: Math.max(0, Number(d.price) || 0), updatedAt: Timestamp.now() },
            { merge: true }
          );
          opsInBatch += 1;
          changed += 1;
        }
        if (costChanged) {
          batch.set(
            doc(db, 'product_costs', p.id),
            {
              costPrice: Math.max(0, Number(d.costPrice) || 0),
              manualPrice: Boolean(d.manualPrice),
              updatedAt: Timestamp.now(),
            },
            { merge: true }
          );
          opsInBatch += 1;
          changed += 1;
        }
        await flushIfNeeded();
      }
      if (changed === 0) {
        toast.info('Змін не виявлено');
      } else {
        if (opsInBatch > 0) await batch.commit();
        toast.success('Масові зміни збережено!');
      }
      localStorage.removeItem(BULK_DRAFTS_STORAGE_KEY);
      setBulkMode(false);
    } catch (err) {
      console.error('Bulk save error:', err);
      toast.error('Помилка масового збереження');
    } finally {
      setSavingBulk(false);
    }
  };

  const handleBulkDelete = async (ids: string[]) => {
    try {
      for (let i = 0; i < ids.length; i += 150) {
        const chunk = ids.slice(i, i + 150);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          batch.delete(doc(db, 'products', id));
          batch.delete(doc(db, 'product_prices', id));
          batch.delete(doc(db, 'product_costs', id));
        });
        await batch.commit();
      }
      toast.success(`Видалено ${ids.length} товарів`);
    } catch (err) {
      console.error('Bulk delete error:', err);
      toast.error('Помилка масового видалення');
    }
  };

  const handleExportCsv = () => {
    // Columns A..M match BulkProductSheet 1-to-1; technical ID is in column N
    const header = [
      'Модель',
      'Категорія',
      'Собів. ($)',
      'Опт ($)',
      'Розрахунок',
      'Є/Ні',
      'Колодка',
      'Розміри',
      'Сезон',
      'Матеріал',
      'Колір',
      'Підкладка',
      'Бейдж',
      'id',
    ].join(',');
    const esc = (v: string) => `"${(v || '').replace(/"/g, '""')}"`;
    const rows = products.map((p) => {
      const calcLabel =
        p.costPrice && p.costPrice > 0
          ? p.manualPrice
            ? 'вручну'
            : 'авто'
          : '';
      const sizesStr = [...(p.sizes || [])]
        .sort((a, b) => Number(a) - Number(b))
        .map((sz) => {
          const cm = p.sizeChart?.[sz]?.trim();
          return cm ? `${sz} (${cm})` : sz;
        })
        .join(', ');
      return [
        esc(p.name || ''),
        esc(p.category || ''),
        p.costPrice ?? '',
        p.price ?? 0,
        esc(calcLabel),
        p.inStock ? '1' : '0',
        esc(p.lastName || ''),
        esc(sizesStr),
        esc(p.season || ''),
        esc(p.material || ''),
        esc(p.color || ''),
        esc(p.lining || ''),
        p.badge || 'none',
        p.id,
      ].join(',');
    });
    const csv = '\uFEFF' + [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `braxton-opt-products-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('CSV-прайс експортовано (стовпці A–M ідентичні таблиці на сайті)');
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
      if (lines.length < 2) {
        toast.error('Файл порожній');
        return;
      }
      // Auto-detect semicolon (Windows Excel) vs comma delimiter
      const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
      const splitRegex =
        delimiter === ';'
          ? /;(?=(?:[^"]*"[^"]*")*[^"]*$)/
          : /,(?=(?:[^"]*"[^"]*")*[^"]*$)/;

      const parseRow = (line: string) =>
        line.split(splitRegex).map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"').trim());

      const headers = parseRow(lines[0]).map((h) => h.toLowerCase());
      const findCol = (...candidates: string[]) =>
        headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

      const colIdx = {
        id: findCol('id'),
        name: findCol('модель', 'name'),
        category: findCol('категорія', 'category'),
        cost: findCol('собів', 'cost_usd', 'cost'),
        price: findCol('опт', 'price_usd', 'price'),
        inStock: findCol('є/ні', 'instock'),
        lastName: findCol('колодка', 'lastname'),
        sizes: findCol('розміри', 'sizes'),
        season: findCol('сезон', 'season'),
        material: findCol('матеріал', 'material'),
        color: findCol('колір', 'color'),
        lining: findCol('підкладка', 'lining'),
        badge: findCol('бейдж', 'badge'),
      };

      const getVal = (cols: string[], idx: number): string | undefined =>
        idx >= 0 && idx < cols.length ? cols[idx] : undefined;

      let batch = writeBatch(db);
      let opsInBatch = 0;
      let updated = 0;

      for (let i = 1; i < lines.length; i++) {
        const cols = parseRow(lines[i]);
        const idOrEmpty = getVal(cols, colIdx.id) || '';
        const name = getVal(cols, colIdx.name) || '';
        const match =
          (idOrEmpty && products.find((p) => p.id === idOrEmpty)) ||
          (name && products.find((p) => p.name.toLowerCase() === name.toLowerCase()));
        if (!match) continue;

        const category = getVal(cols, colIdx.category);
        const costStr = getVal(cols, colIdx.cost);
        const priceStr = getVal(cols, colIdx.price);
        const stockStr = getVal(cols, colIdx.inStock);
        const lastNameStr = getVal(cols, colIdx.lastName);
        const sizesStr = getVal(cols, colIdx.sizes);
        const seasonStr = getVal(cols, colIdx.season);
        const materialStr = getVal(cols, colIdx.material);
        const colorStr = getVal(cols, colIdx.color);
        const liningStr = getVal(cols, colIdx.lining);
        const badgeStr = getVal(cols, colIdx.badge);

        const updatePayload: Record<string, unknown> = {};
        if (category) updatePayload.category = category;
        if (stockStr !== undefined && stockStr !== '') {
          updatePayload.inStock = stockStr !== '0' && stockStr.toLowerCase() !== 'false';
        }
        if (badgeStr && ['none', 'new', 'hit', 'sale', 'low'].includes(badgeStr)) {
          updatePayload.badge = badgeStr as ProductBadge;
        }
        if (lastNameStr !== undefined) updatePayload.lastName = lastNameStr;
        if (sizesStr !== undefined && sizesStr !== '') {
          const parsedSizes: string[] = [];
          const parsedChart: Record<string, string> = {};
          const regex = /(\d{2})(?:\s*\(([^)]+)\))?/g;
          let m: RegExpExecArray | null;
          while ((m = regex.exec(sizesStr)) !== null) {
            const sz = m[1];
            if (!parsedSizes.includes(sz)) parsedSizes.push(sz);
            if (m[2] && m[2].trim()) {
              parsedChart[sz] = m[2].trim();
            }
          }
          if (parsedSizes.length > 0) {
            updatePayload.sizes = parsedSizes.sort((a, b) => Number(a) - Number(b));
            if (Object.keys(parsedChart).length > 0) {
              updatePayload.sizeChart = parsedChart;
            }
          }
        }
        if (seasonStr !== undefined) updatePayload.season = seasonStr;
        if (materialStr !== undefined) updatePayload.material = materialStr;
        if (colorStr !== undefined) updatePayload.color = colorStr;
        if (liningStr !== undefined) updatePayload.lining = liningStr;

        if (Object.keys(updatePayload).length > 0) {
          batch.update(doc(db, 'products', match.id), updatePayload);
          opsInBatch += 1;
        }

        if (priceStr !== undefined && priceStr !== '') {
          const price = Number(priceStr.replace(',', '.'));
          if (!isNaN(price) && price >= 0) {
            batch.set(
              doc(db, 'product_prices', match.id),
              { price, updatedAt: Timestamp.now() },
              { merge: true }
            );
            opsInBatch += 1;
          }
        }

        if (costStr !== undefined && costStr !== '') {
          const costPrice = Number(costStr.replace(',', '.'));
          if (!isNaN(costPrice) && costPrice >= 0) {
            batch.set(
              doc(db, 'product_costs', match.id),
              { costPrice, updatedAt: Timestamp.now() },
              { merge: true }
            );
            opsInBatch += 1;
          }
        }

        updated += 1;
        if (opsInBatch >= 380) {
          await batch.commit();
          batch = writeBatch(db);
          opsInBatch = 0;
        }
      }

      if (updated > 0) {
        if (opsInBatch > 0) await batch.commit();
        toast.success(`Оновлено ${updated} товарів з CSV`);
      } else {
        toast.error('Не знайдено збігів за ID або назвою моделі');
      }
    } catch (err) {
      console.error('CSV import error:', err);
      toast.error('Помилка імпорту CSV');
    }
  };

  const deleteProduct = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'products', id));
      await deleteDoc(doc(db, 'product_prices', id)).catch(() => {});
      await deleteDoc(doc(db, 'product_costs', id)).catch(() => {});
      toast.success('Товар видалено');
      setConfirmDeleteId(null);
      if (editingId === id) resetForm();
    } catch {
      toast.error('Помилка при видаленні');
    }
  };

  return (
    <div className="space-y-6">
      {legacyCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-6 h-6 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-sm text-amber-950">
                Знайдено {legacyCount} товарів із відкритими цінами у старому форматі
              </h3>
              <p className="text-xs text-amber-800 mt-0.5">
                Натисніть кнопку, щоб перенести їхні ціни в захищену колекцію <code>product_prices</code> (гості більше не зможуть прочитати їх навіть через DevTools).
              </p>
            </div>
          </div>
          <button
            onClick={handleMigrateLegacyPrices}
            disabled={migrating}
            className="px-4 py-2.5 bg-amber-900 hover:bg-black text-white rounded-xl text-xs font-bold whitespace-nowrap transition-colors disabled:opacity-50"
          >
            {migrating ? 'Переносимо...' : 'Перенести ціни в захист'}
          </button>
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-4 lg:gap-8">
        {/* Form (hidden in full-width Excel bulk mode; collapsible on mobile portrait) */}
        {!bulkMode && (
        <div className="lg:col-span-1 min-w-0">
          <div className="lg:hidden mb-2">
            <button
              type="button"
              onClick={() => setMobileFormOpen((v) => !v)}
              className="w-full py-2.5 px-4 rounded-2xl bg-zinc-950 text-white text-xs font-bold flex items-center justify-between shadow-sm"
            >
              <span>{editingId ? 'Редагування товару' : '+ Додати новий товар'}</span>
              <span className="text-zinc-300">{mobileFormOpen ? 'Сховати ▲' : 'Відкрити ▼'}</span>
            </button>
          </div>
          <form
            onSubmit={handleSave}
            onPaste={(e) => {
              const items = Array.from(e.clipboardData.items || []) as DataTransferItem[];
              const imageFiles = items
                .filter((it) => it.type.startsWith('image/'))
                .map((it) => it.getAsFile())
                .filter((f): f is File => Boolean(f));
              if (imageFiles.length > 0) {
                e.preventDefault();
                processFiles(imageFiles);
              }
            }}
            className={cn(
              'bg-white p-3.5 border border-gray-200/80 rounded-2xl space-y-2.5 lg:sticky lg:top-16 lg:max-h-[calc(100vh-5rem)] lg:overflow-y-auto shadow-sm',
              mobileFormOpen || editingId ? 'block' : 'hidden lg:block'
            )}
          >
            <div className="flex justify-between items-center">
              <h2 className="text-sm font-extrabold text-gray-900">
                {editingId ? 'Редагувати товар' : 'Додати товар'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-[10px] text-gray-400 hover:text-black font-bold uppercase tracking-wider"
                >
                  Скасувати
                </button>
              )}
            </div>

            <div className="space-y-2">
              {/* Row 1: Name + Category */}
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-0.5">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Назва
                  </label>
                  <input
                    required
                    type="text"
                    value={newProduct.name || ''}
                    onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 outline-none focus:border-black transition-all text-xs font-bold"
                  />
                </div>
                <div className="space-y-0.5">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Категорія
                  </label>
                  <select
                    value={newProduct.category || categories[0]}
                    onChange={(e) => setNewProduct({ ...newProduct, category: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg border border-gray-200 outline-none focus:border-black transition-all bg-white text-xs font-medium"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 2: Price + Stock + Badge */}
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-0.5">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Опт ($)
                  </label>
                  <input
                    required
                    type="number"
                    step="0.5"
                    value={newProduct.price ?? 0}
                    onChange={(e) =>
                      setNewProduct({ ...newProduct, price: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 outline-none focus:border-black transition-all text-xs font-bold tabular-nums"
                  />
                </div>
                <div className="space-y-0.5">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Наявність
                  </label>
                  <select
                    value={newProduct.inStock ? 'true' : 'false'}
                    onChange={(e) =>
                      setNewProduct({ ...newProduct, inStock: e.target.value === 'true' })
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-gray-200 outline-none focus:border-black transition-all bg-white text-xs font-medium"
                  >
                    <option value="true">Є</option>
                    <option value="false">Немає</option>
                  </select>
                </div>
                <div className="space-y-0.5">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Бейдж
                  </label>
                  <select
                    value={newProduct.badge || 'none'}
                    onChange={(e) =>
                      setNewProduct({ ...newProduct, badge: e.target.value as ProductBadge })
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-gray-200 focus:border-black outline-none bg-white text-xs font-medium"
                  >
                    <option value="none">Без бейджа</option>
                    <option value="new">Новинка</option>
                    <option value="hit">Хіт</option>
                    <option value="sale">Акція</option>
                    <option value="low">Закінчується</option>
                  </select>
                </div>
              </div>

              {/* Row 3: Specs 2x2 */}
              <div className="grid grid-cols-2 gap-1.5">
                <div className="space-y-0.5">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Сезон
                  </label>
                  <select
                    value={newProduct.season || ''}
                    onChange={(e) => setNewProduct({ ...newProduct, season: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg border border-gray-200 focus:border-black outline-none bg-white text-xs font-medium"
                  >
                    <option value="">Не вказано</option>
                    {seasons.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-0.5">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Матеріал
                  </label>
                  <select
                    value={newProduct.material || ''}
                    onChange={(e) => setNewProduct({ ...newProduct, material: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg border border-gray-200 focus:border-black outline-none bg-white text-xs font-medium"
                  >
                    <option value="">Не вказано</option>
                    {materials.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-0.5">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Колір
                  </label>
                  <select
                    value={newProduct.color || ''}
                    onChange={(e) => setNewProduct({ ...newProduct, color: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg border border-gray-200 focus:border-black outline-none bg-white text-xs font-medium"
                  >
                    <option value="">Не вказано</option>
                    {colors.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-0.5">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Підкладка
                  </label>
                  <select
                    value={newProduct.lining || ''}
                    onChange={(e) => setNewProduct({ ...newProduct, lining: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg border border-gray-200 focus:border-black outline-none bg-white text-xs font-medium"
                  >
                    <option value="">Не вказано</option>
                    {linings.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 4: Compact description */}
              <div className="space-y-0.5">
                <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                  Опис (опціонально)
                </label>
                <textarea
                  rows={1}
                  value={newProduct.description || ''}
                  onChange={(e) => setNewProduct({ ...newProduct, description: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 outline-none focus:border-black transition-all min-h-[34px] text-xs resize-y"
                  placeholder="Матеріал, сезон, особливості..."
                />
              </div>

              {/* Row 5: Last + Sizes (1 row of 8) + Compact cm */}
              <div className="space-y-1.5">
                <div className="space-y-0.5">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Колодка (автозаповнення розмірів і см)
                  </label>
                  <select
                    value={newProduct.lastName || ''}
                    onChange={(e) => applyLastPresetToForm(e.target.value)}
                    className="w-full px-2 py-1.5 rounded-lg border border-gray-200 focus:border-black outline-none bg-white text-xs font-bold"
                  >
                    <option value="">Вручну (без шаблону колодки)</option>
                    {shoeLasts.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name} ({preset.sizes[0]}–{preset.sizes[preset.sizes.length - 1]})
                        {preset.modelsHint ? ` — ${preset.modelsHint}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex justify-between items-center">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Розміри
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setNewProduct({ ...newProduct, sizes: [...AVAILABLE_SIZES] })}
                      className="text-[9px] text-gray-400 hover:text-black font-bold uppercase"
                    >
                      Всі
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setNewProduct({
                          ...newProduct,
                          sizes: ['40', '41', '42', '43', '44', '45'],
                        })
                      }
                      className="text-[9px] text-gray-400 hover:text-black font-bold uppercase"
                    >
                      40-45
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setNewProduct({
                          ...newProduct,
                          sizes: ['40', '41', '42', '43', '44', '45', '46'],
                        })
                      }
                      className="text-[9px] text-gray-400 hover:text-black font-bold uppercase"
                    >
                      40-46
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewProduct({ ...newProduct, sizes: [] })}
                      className="text-[9px] text-red-400 hover:text-red-600 font-bold uppercase"
                    >
                      Очистити
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {getEditableSizes(newProduct.sizes || []).map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => toggleSize(size)}
                      className={cn(
                        'min-w-[32px] px-1.5 py-1 rounded-md border text-[11px] font-bold tabular-nums transition-all',
                        newProduct.sizes?.includes(size)
                          ? 'border-black bg-black text-white'
                          : 'border-gray-200 hover:border-gray-400 text-gray-700'
                      )}
                    >
                      {size}
                    </button>
                  ))}
                </div>
                <CustomSizeAdder
                  compact
                  onAdd={(added) =>
                    setNewProduct((prev) => ({
                      ...prev,
                      sizes: sortSizes(Array.from(new Set([...(prev.sizes || []), ...added]))),
                    }))
                  }
                />

                {(newProduct.sizes?.length || 0) > 0 && (
                  <div className="space-y-1">
                    <span className="text-[9px] font-bold uppercase text-gray-400 tracking-wider block">
                      Устілка в см
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {[...(newProduct.sizes || [])]
                        .sort((a, b) => Number(a) - Number(b))
                        .map((sz) => (
                          <div
                            key={sz}
                            className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-md px-1.5 py-0.5"
                          >
                            <span className="text-[11px] font-extrabold text-gray-800 shrink-0 tabular-nums">
                              {sz}
                            </span>
                            <input
                              type="text"
                              value={newProduct.sizeChart?.[sz] || ''}
                              onChange={(e) =>
                                setNewProduct((prev) => ({
                                  ...prev,
                                  sizeChart: {
                                    ...(prev.sizeChart || {}),
                                    [sz]: e.target.value,
                                  },
                                }))
                              }
                              placeholder="26,5"
                              className="w-full min-w-0 bg-transparent text-[11px] font-medium text-gray-800 outline-none tabular-nums"
                            />
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Row 6: Photos */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[9px] font-bold uppercase text-gray-400 tracking-wider">
                    Фотографії ({(newProduct.images || []).length})
                  </label>
                  <span className="text-[9px] text-gray-400">WebP авто • Ctrl+V</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext
                      items={newProduct.images || []}
                      strategy={horizontalListSortingStrategy}
                    >
                      {(newProduct.images || []).map((url, index) => (
                        <SortableImage
                          key={url}
                          url={url}
                          index={index}
                          onRemove={(idx) =>
                            setNewProduct((prev) => ({
                              ...prev,
                              images: (prev.images || []).filter((_, i) => i !== idx),
                            }))
                          }
                        />
                      ))}
                    </SortableContext>
                  </DndContext>

                  <label
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      if (e.dataTransfer.files) processFiles(e.dataTransfer.files);
                    }}
                    className={cn(
                      'aspect-square rounded-lg border-2 border-dashed flex flex-col items-center justify-center cursor-pointer transition-all',
                      isDragging
                        ? 'border-black bg-gray-50'
                        : 'border-gray-200 hover:border-black hover:bg-gray-50'
                    )}
                  >
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => e.target.files && processFiles(e.target.files)}
                      disabled={uploading}
                    />
                    {uploading ? (
                      <div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <ImageIcon className="w-4 h-4 text-gray-400" />
                        <span className="text-[8px] text-gray-400 mt-0.5 font-bold uppercase">
                          Додати
                        </span>
                      </>
                    )}
                  </label>
                </div>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2 pt-1">
              <button className="flex-1 bg-black text-white py-2.5 rounded-xl font-bold hover:bg-gray-800 transition-all text-xs">
                {editingId ? 'Зберегти зміни' : 'Зберегти товар'}
              </button>

              {editingId &&
                (confirmDeleteId === editingId ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => deleteProduct(editingId)}
                      className="px-3 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors"
                    >
                      Так
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2.5 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold transition-colors"
                    >
                      Ні
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(editingId)}
                    className="p-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 transition-colors shrink-0"
                    title="Видалити модель"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                ))}
            </div>
          </form>
        </div>
        )}

        {/* Product List */}
        <div className={cn('min-w-0', bulkMode ? 'lg:col-span-3 space-y-2' : 'lg:col-span-2 space-y-4')}>
          <div
            className={cn(
              'bg-white border border-gray-100 shadow-sm min-w-0',
              bulkMode ? 'px-3 py-2 rounded-2xl space-y-2' : 'p-3.5 sm:p-4 rounded-2xl sm:rounded-3xl space-y-3'
            )}
          >
            <div className="flex flex-col md:flex-row gap-2 justify-between items-stretch md:items-center">
              <div className="relative flex-1 min-w-0 md:max-w-xs">
                <input
                  type="text"
                  placeholder="Пошук за назвою..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className={cn(
                    'w-full pl-9 pr-3 rounded-xl border border-gray-200 outline-none focus:border-black transition-all text-xs font-medium',
                    bulkMode ? 'py-1.5' : 'py-2 text-sm'
                  )}
                />
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              </div>
              <div className="flex flex-wrap gap-1 flex-1 min-w-0">
                {['Всі', ...categories].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setAdminCategory(cat)}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-all',
                      adminCategory === cat
                        ? 'bg-black text-white'
                        : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              {bulkMode && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setHitsOrderOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-bold tabular-nums"
                    title="Налаштувати порядок хітів на вітрині"
                  >
                    <Flame className="w-3.5 h-3.5 text-amber-500" />
                    Хіти ({products.filter((p) => p.badge === 'hit').length})
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-bold"
                    title="Експорт CSV"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>
                  <label
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-bold cursor-pointer"
                    title="Імпорт CSV"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Імпорт
                    <input type="file" accept=".csv,text/csv" onChange={handleImportCsv} className="hidden" />
                  </label>
                </div>
              )}
            </div>
            {!bulkMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={enterBulkMode}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold transition-colors"
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    Масове редагування
                  </button>
                  <button
                    type="button"
                    onClick={() => setExcelImportOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Залив Excel + фото
                  </button>
                  <button
                    type="button"
                    onClick={() => setCostSyncOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition-colors"
                    title="Оновити собівартість та оптові ціни напряму з файлу «Расход.xlsx»"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Оновити ціни (Расход)
                  </button>
                  <button
                    type="button"
                    onClick={() => setHitsOrderOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold transition-colors tabular-nums"
                    title="Налаштувати порядок хітів на вітрині (перетягуванням)"
                  >
                    <Flame className="w-3.5 h-3.5 text-amber-500" />
                    Порядок хітів ({products.filter((p) => p.badge === 'hit').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfExportOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold transition-colors"
                    title="Згенерувати брендовий Lookbook або прайс-лист у PDF"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    PDF / Lookbook
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Експорт CSV
                  </button>
                  <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Імпорт CSV
                    <input type="file" accept=".csv,text/csv" onChange={handleImportCsv} className="hidden" />
                  </label>
                </div>
              </div>
            )}
          </div>

          {bulkMode ? (
            <BulkProductSheet
              products={products}
              filteredProducts={filteredProducts}
              drafts={bulkDrafts}
              setDrafts={setBulkDrafts}
              saving={savingBulk}
              onSave={handleSaveBulk}
              onCancel={handleCancelBulk}
              onBulkDelete={handleBulkDelete}
            />
          ) : (
          <div className="bg-white border border-gray-100 rounded-3xl overflow-hidden shadow-sm">
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-gray-50 border-b border-gray-100">
                  <tr>
                    <th className="px-4 py-3 text-[10px] font-bold uppercase text-gray-400 tracking-widest">
                      Товар
                    </th>
                    <th className="px-4 py-3 text-[10px] font-bold uppercase text-gray-400 tracking-widest">
                      Ціна
                    </th>
                    <th className="px-4 py-3 text-[10px] font-bold uppercase text-gray-400 tracking-widest">
                      Статус
                    </th>
                    <th className="px-4 py-3 text-[10px] font-bold uppercase text-gray-400 tracking-widest text-right">
                      Дії
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredProducts.map((product) => (
                    <tr
                      key={product.id}
                      className={cn(
                        'hover:bg-gray-50/50 transition-colors',
                        editingId === product.id && 'bg-gray-50'
                      )}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3.5">
                          <div className="w-14 h-14 rounded-xl bg-white border border-gray-100 overflow-hidden flex items-center justify-center shrink-0">
                            {product.images[0] ? (
                              <img
                                src={product.images[0]}
                                alt={product.name}
                                className="max-w-full max-h-full object-contain p-1"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <span className="text-[9px] font-bold text-red-400">Немає</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-sm text-gray-900 truncate">
                              {product.name}
                            </p>
                            <p className="text-[10px] text-gray-400 font-medium uppercase tracking-wider">
                              {product.category}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        {inlinePriceEditId === product.id ? (
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-bold text-gray-400">$</span>
                              <input
                                autoFocus
                                type="number"
                                step="0.5"
                                value={inlinePriceValue}
                                onChange={(e) => setInlinePriceValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter')
                                    updatePrice(product.id, Number(inlinePriceValue));
                                  if (e.key === 'Escape') setInlinePriceEditId(null);
                                }}
                                className="w-16 px-1.5 py-1 text-xs font-bold border border-black rounded-lg outline-none"
                              />
                              <button
                                onClick={() => updatePrice(product.id, Number(inlinePriceValue))}
                                className="p-1 text-green-600 hover:bg-green-50 rounded-lg"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => setInlinePriceEditId(null)}
                                className="p-1 text-red-600 hover:bg-red-50 rounded-lg"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div
                            className="group cursor-pointer inline-flex flex-col"
                            onClick={() => {
                              setInlinePriceEditId(product.id);
                              setInlinePriceValue(String(product.price ?? 0));
                            }}
                            title="Натисніть для швидкого редагування"
                          >
                            <div
                              className={cn(
                                'text-sm font-bold tabular-nums',
                                (product.price ?? 0) <= 0 ? 'text-red-600' : 'text-gray-900'
                              )}
                            >
                              ${product.price ?? 0}
                            </div>
                            <div className="text-[10px] text-gray-400 font-medium tabular-nums">
                              {formatUAH(product.price ?? 0)}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <button
                          onClick={() => toggleStock(product.id, product.inStock)}
                          className={cn(
                            'px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider transition-all',
                            product.inStock
                              ? 'bg-green-100 text-green-700 hover:bg-green-200'
                              : 'bg-red-100 text-red-700 hover:bg-red-200'
                          )}
                        >
                          {product.inStock ? 'В наявності' : 'Немає'}
                        </button>
                      </td>
                      <td className="px-4 py-2 text-right">
                        <div className="flex justify-end items-center gap-1.5">
                          {confirmDeleteId === product.id ? (
                            <div className="flex items-center gap-1 bg-red-50 p-1 rounded-xl border border-red-100">
                              <button
                                onClick={() => deleteProduct(product.id)}
                                className="px-2 py-1 bg-red-500 text-white text-[10px] font-bold rounded-lg"
                              >
                                Видалити
                              </button>
                              <button
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-gray-400 text-[10px] font-bold"
                              >
                                Ні
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                onClick={() => duplicateProduct(product)}
                                className="p-1.5 hover:bg-gray-100 text-gray-400 hover:text-black rounded-lg"
                                title="Дублювати модель (для іншого кольору)"
                              >
                                <Copy className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => startEdit(product)}
                                className="p-1.5 hover:bg-gray-100 text-gray-400 hover:text-black rounded-lg"
                                title="Редагувати"
                              >
                                <Settings className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setConfirmDeleteId(product.id)}
                                className="p-1.5 hover:bg-red-50 text-gray-400 hover:text-red-500 rounded-lg"
                                title="Видалити"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-gray-100">
              {filteredProducts.map((product) => (
                <div key={product.id} className="p-4 space-y-3">
                  <div className="flex items-center gap-3.5">
                    <div className="w-16 h-16 rounded-2xl bg-white border border-gray-100 overflow-hidden flex items-center justify-center shrink-0">
                      {product.images[0] ? (
                        <img
                          src={product.images[0]}
                          alt={product.name}
                          className="max-w-full max-h-full object-contain p-1"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="text-[9px] font-bold text-red-400">Немає</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm text-gray-900 truncate">{product.name}</p>
                      <p className="text-[10px] text-gray-400 font-bold uppercase">
                        {product.category}
                      </p>
                      <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                        <span
                          className={cn(
                            'text-sm font-black',
                            (product.price ?? 0) <= 0 ? 'text-red-600' : 'text-black'
                          )}
                        >
                          ${product.price ?? 0}
                        </span>
                        <span className="text-[10px] text-gray-400">
                          {formatUAH(product.price ?? 0)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <button
                      onClick={() => toggleStock(product.id, product.inStock)}
                      className={cn(
                        'px-3 py-1 rounded-xl text-[10px] font-bold uppercase',
                        product.inStock ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                      )}
                    >
                      {product.inStock ? 'В наявності' : 'Немає'}
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => startEdit(product)}
                        className="p-2 bg-gray-100 text-gray-600 rounded-xl"
                      >
                        <Settings className="w-4 h-4" />
                      </button>
                      {confirmDeleteId === product.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => deleteProduct(product.id)}
                            className="px-2.5 py-1.5 bg-red-600 text-white rounded-xl text-[10px] font-bold"
                          >
                            Видалити
                          </button>
                          <button
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 bg-gray-100 text-gray-600 rounded-xl text-[10px] font-bold"
                          >
                            Ні
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setConfirmDeleteId(product.id)}
                          className="p-2 bg-red-50 text-red-500 rounded-xl"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {filteredProducts.length === 0 && (
              <div className="p-12 text-center text-gray-400">Товарів не знайдено</div>
            )}
          </div>
          )}
        </div>
      </div>

      {excelImportOpen && (
        <ExcelBulkImportModal
          existingProducts={products}
          onClose={() => setExcelImportOpen(false)}
        />
      )}

      {costSyncOpen && (
        <CostSyncModal
          products={products}
          onClose={() => setCostSyncOpen(false)}
        />
      )}

      {hitsOrderOpen && (
        <HitsOrderModal
          products={products}
          onClose={() => setHitsOrderOpen(false)}
        />
      )}

      {pdfExportOpen && (
        <AdminPdfExportModal
          products={products}
          initialCategory={adminCategory}
          onClose={() => setPdfExportOpen(false)}
        />
      )}
    </div>
  );
};
