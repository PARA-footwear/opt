import type { Timestamp } from 'firebase/firestore';

export type AccessStatus = 'pending' | 'approved' | 'rejected' | 'revoked';
export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'completed' | 'cancelled';

export interface Product {
  id: string;
  name: string;
  category: string;
  price?: number; // Protected price merged from product_prices (undefined for unapproved users)
  legacyPrice?: number; // Detected if old doc still stores price publicly on products/{id}
  inStock: boolean;
  sizes: string[];
  images: string[];
  description?: string;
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

export interface StoreSettings {
  rateMode: 'nbu' | 'manual';
  manualRate: number;
  managerTelegram: string;
  managerViber: string;
  managerPhone: string;
  minOrderPairs: number;
  wholesaleNotice: string;
  telegramWebhookUrl: string;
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
