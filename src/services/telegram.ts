import type { CartItem, OrderCustomer } from '../types';

function resolveWebhookUrl(configuredUrl?: string): string | null {
  const envUrl = (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_TELEGRAM_WEBHOOK_URL;
  const url = (configuredUrl || envUrl || '').trim();
  return url || null;
}

async function sendChunkedMessage(webhookUrl: string, messages: string[]): Promise<boolean> {
  let allOk = true;
  for (const text of messages) {
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, parse_mode: 'Markdown' }),
      });
      if (!res.ok) {
        allOk = false;
        console.error('Telegram webhook returned non-OK:', res.status);
      }
    } catch (err) {
      allOk = false;
      console.error('Telegram webhook error:', err);
    }
  }
  return allOk;
}

export async function notifyNewOrder(params: {
  webhookUrl?: string;
  orderNumber: string;
  customer: OrderCustomer;
  items: CartItem[];
  total: number;
  totalPairs: number;
  totalUAH: string;
}): Promise<boolean> {
  const url = resolveWebhookUrl(params.webhookUrl);
  if (!url) return false;

  const groupedByProduct = params.items.reduce((acc, item) => {
    if (!acc[item.name]) acc[item.name] = [];
    acc[item.name].push(item);
    return acc;
  }, {} as Record<string, CartItem[]>);

  const header = [
    `🛍️ *Нове замовлення #${params.orderNumber}*`,
    `👤 *Клієнт:* ${params.customer.name}`,
    `📞 *Телефон:* ${params.customer.phone}`,
    `📍 *Місто:* ${params.customer.city}`,
    `🚚 *Доставка:* ${params.customer.delivery}`,
    params.customer.comment ? `💬 *Коментар:* ${params.customer.comment}` : null,
    '',
    '📦 *Товари:*',
  ]
    .filter((line) => line !== null)
    .join('\n');

  const productSections = Object.entries(groupedByProduct).map(([name, productItems]) => {
    const productTotalPairs = productItems.reduce((sum, item) => sum + item.quantity, 0);
    const itemsList = productItems
      .map(
        (item) =>
          `  • ${item.type === 'pack' ? 'Ростовка' : `${item.size}`}: ${item.quantity} ${
            item.type === 'pack' ? 'ящ' : 'пар'
          } × $${item.price}`
      )
      .join('\n');
    return `👟 *${name}*\n${itemsList}\n📊 *Всього по моделі:* ${productTotalPairs} пар\n────────────────`;
  });

  const footer = `\n📦 *Загальна кількість:* ${params.totalPairs} пар\n💰 *Разом:* $${params.total} (${params.totalUAH})`;

  const MAX_LENGTH = 3900;
  let current = header;
  const chunks: string[] = [];

  for (const section of productSections) {
    if ((current + '\n' + section).length > MAX_LENGTH) {
      chunks.push(current);
      current = section;
    } else {
      current += '\n' + section;
    }
  }
  chunks.push(current + footer);

  return sendChunkedMessage(url, chunks);
}

export async function notifyAccessRequest(params: {
  webhookUrl?: string;
  name: string;
  phone: string;
  city?: string;
  businessInfo?: string;
  inviteCode?: string;
  autoApproved?: boolean;
}): Promise<boolean> {
  const url = resolveWebhookUrl(params.webhookUrl);
  if (!url) return false;

  const title = params.autoApproved
    ? '✅ *Новий оптовик зайшов за інвайтом!*'
    : '🔐 *Нова заявка на оптовий доступ!*';

  const lines = [
    title,
    `👤 *Ім'я:* ${params.name}`,
    `📞 *Телефон:* ${params.phone}`,
    params.city ? `📍 *Місто:* ${params.city}` : null,
    params.businessInfo ? `🏪 *Магазин / Instagram:* ${params.businessInfo}` : null,
    params.inviteCode ? `🎟️ *Інвайт-код:* \`${params.inviteCode}\`` : null,
    '',
    params.autoApproved
      ? 'Доступ активовано автоматично.'
      : 'Перевірте заявку в адмін-панелі та натисніть «Схвалити».',
  ].filter((l) => l !== null);

  return sendChunkedMessage(url, [lines.join('\n')]);
}

export function formatOrderForClipboard(params: {
  orderNumber?: string;
  customer: OrderCustomer;
  items: CartItem[];
  total: number;
  totalPairs: number;
  ttn?: string;
}): string {
  const grouped = params.items.reduce((acc, item) => {
    if (!acc[item.name]) acc[item.name] = [];
    acc[item.name].push(item);
    return acc;
  }, {} as Record<string, CartItem[]>);

  const lines = [
    `Замовлення ${params.orderNumber ? `#${params.orderNumber}` : ''}`,
    `Клієнт: ${params.customer.name} (${params.customer.phone})`,
    `Доставка: ${params.customer.city}, ${params.customer.delivery}`,
    params.ttn ? `ТТН: ${params.ttn}` : null,
    params.customer.comment ? `Коментар: ${params.customer.comment}` : null,
    '',
    ...Object.entries(grouped).map(([name, items]) => {
      const sizes = items.map((i) => `${i.size}(${i.quantity})`).join(', ');
      const qty = items.reduce((s, i) => s + i.quantity, 0);
      const sum = items.reduce((s, i) => s + i.quantity * i.price, 0);
      return `• ${name}: ${sizes} — ${qty} пар ($${sum})`;
    }),
    '',
    `Разом: ${params.totalPairs} пар на суму $${params.total}`,
  ].filter((l) => l !== null);

  return lines.join('\n');
}
