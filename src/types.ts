import type { Timestamp } from 'firebase/firestore';
import type { ShoeLastPreset } from './lib/lastPresets';

export type AccessStatus = 'pending' | 'approved' | 'rejected' | 'revoked';
export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'completed' | 'cancelled';
export type ProductBadge = 'none' | 'new' | 'hit' | 'sale' | 'low';

export interface Product {
  id: string;
  name: string;
  category: string;
  price?: number; // Protected price merged from product_prices (undefined for unapproved users)
  costPrice?: number; // Admin-only factory cost merged from product_costs
  manualPrice?: boolean; // Admin-only flag: true if wholesale price was overridden manually
  legacyPrice?: number; // Detected if old doc still stores price publicly on products/{id}
  inStock: boolean;
  sizes: string[];
  sizeChart?: Record<string, string>; // e.g. { "40": "26,5 см", "41": "27 см" }
  lastName?: string; // Shoe last preset name, e.g. "Taimer", "Grin", "Missouri"
  images: string[];
  description?: string;
  badge?: ProductBadge;
  sortOrder?: number; // Lower number = earlier on storefront (used for Hit ordering)
  pushedToBottom?: boolean; // Admin flag: push model to the bottom of in-stock catalog
  season?: string;
  material?: string;
  sole?: string;
  color?: string;
  lining?: string;
}

export interface ProductPriceDoc {
  price: number;
  updatedAt?: Timestamp;
}

export interface CartItem {
  id: string;
  productId: string;
  name: string;
  image: string;
  type: 'pack' | 'individual';
  quantity: number;
  price: number;
  size?: string;
}

export interface OrderCustomer {
  uid: string;
  name: string;
  phone: string;
  city: string;
  delivery: string;
  comment?: string;
}

export interface Order {
  id?: string;
  orderNumber?: string;
  customer: OrderCustomer;
  items: CartItem[];
  total: number;
  subtotal?: number;
  volumeDiscountTotal?: number;
  totalPairs?: number;
  rateUsed?: number;
  createdAt: Timestamp;
  status: OrderStatus;
  ttn?: string;
  adminNote?: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  phone?: string;
  displayName?: string;
  photoURL?: string;
  city?: string;
  delivery?: string;
  businessInfo?: string;
  role: 'admin' | 'client';
  accessStatus: AccessStatus;
  accessExpiresAt?: Timestamp | null;
  inviteCodeUsed?: string;
  discountPerPair?: number; // Personal VIP discount ($ per pair)
  utmSource?: string;
  utmCampaign?: string;
  createdAt?: Timestamp;
}

export interface InviteCode {
  code: string;
  label?: string;
  active: boolean;
  maxUses: number; // 0 = unlimited
  usedCount: number;
  accessDurationHours: number; // 0 = permanent
  expiresAt?: Timestamp | null; // when the invite link itself expires
  createdAt: Timestamp;
  createdBy?: string;
}

export interface VolumeDiscountTier {
  minPairs: number;
  discountPerPair: number; // $ off per pair
}

export interface StoreSettings {
  rateMode: 'nbu' | 'manual';
  manualRate: number;
  managerTelegram: string;
  managerViber: string;
  managerPhone: string;
  minOrderPairs: number;
  wholesaleNotice: string;
  telegramWebhookUrl: string;
  volumeDiscounts: VolumeDiscountTier[];
  metaPixelId: string;
  heroTitle: string;
  heroSubtitle: string;
  commissionPerPair: number;
  markupRegular?: number; // Default +$ markup for Spring/Autumn/Summer/Demiseason
  markupWinter?: number; // Default +$ markup for Winter
  roundMarkupPrice?: boolean; // Round calculated wholesale price to whole $1
  customCategories?: string[];
  customSeasons?: string[];
  customMaterials?: string[];
  customColors?: string[];
  customLinings?: string[];
  customLasts?: ShoeLastPreset[];
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  rateMode: 'nbu',
  manualRate: 42.0,
  managerTelegram: '',
  managerViber: '',
  managerPhone: '',
  minOrderPairs: 0,
  wholesaleNotice: 'Оптові ціни доступні після швидкої перевірки партнера',
  telegramWebhookUrl: '',
  volumeDiscounts: [],
  metaPixelId: '',
  heroTitle: 'Закритий оптовий шоурум взуття',
  heroSubtitle: 'Виготовлення під замовлення 1–2 тижні • Опт поштучно та ростовками • Власне виробництво',
  commissionPerPair: 2,
  markupRegular: 9,
  markupWinter: 11,
  roundMarkupPrice: true,
};

export const CATEGORIES = [
  'Мокасини',
  'Кеди',
  'Туфлі',
  'Кросівки',
  'Черевики',
  'Тактичне Взуття',
  'Лофери',
];

export const AVAILABLE_SIZES = ['39', '40', '41', '42', '43', '44', '45', '46'];

export const SEASONS = ['Літо', 'Весна-Осінь', 'Зима', 'Демісезон'];

export const MATERIALS = [
  'Натуральна шкіра',
  'Натуральна замша',
  'Нубук',
  'Шкіра + замша',
  'Текстиль',
  'Комбінований',
];

export const COLORS = [
  'Чорний',
  'Білий',
  'Бежевий',
  'Коричневий',
  'Сірий',
  'Синій',
  'Хакі',
  'Олива',
  'Бордовий',
  'Комбінований',
];

export const LININGS = [
  'Натуральна шкіра',
  'Текстиль / Сітка',
  'Байка',
  'Вовна / Хутро',
  'Без підкладки',
];

export const PRODUCT_BADGE_META: Record<
  Exclude<ProductBadge, 'none'>,
  { label: string; className: string }
> = {
  new: { label: 'Новинка', className: 'bg-emerald-600 text-white' },
  hit: { label: 'Хіт', className: 'bg-amber-500 text-white' },
  sale: { label: 'Акція', className: 'bg-rose-600 text-white' },
  low: { label: 'Закінчується', className: 'bg-zinc-900 text-amber-300' },
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Нове',
  confirmed: 'Підтверджено',
  shipped: 'Відправлено',
  completed: 'Виконано',
  cancelled: 'Скасовано',
};

export const ACCESS_STATUS_LABELS: Record<AccessStatus, string> = {
  pending: 'Очікує перевірки',
  approved: 'Доступ відкрито',
  rejected: 'Відхилено',
  revoked: 'Заблоковано',
};
