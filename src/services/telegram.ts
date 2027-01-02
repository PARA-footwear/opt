import type { CartItem, OrderCustomer } from '../types';

function resolveWebhookUrl(configuredUrl?: string): string | null {
  const envUrl = (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_TELEGRAM_WEBHOOK_URL;
  const url = (configuredUrl || envUrl || '').trim();
  return url || null;
}

function normalizePhoneDigits(raw?: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('0')) return `38${digits}`;
  if (digits.length === 9 && !digits.startsWith('0')) return `380${digits}`;
  return digits;
}

function buildContactReplyMarkup(phone: string | undefined, webhookUrl: string) {
  const digits = normalizePhoneDigits(phone);
  if (!digits) return undefined;

  const buttons: Array<{ text: string; url: string }> = [
    { text: '✈️ Telegram', url: `https://t.me/+${digits}` },
  ];

  try {
    const origin = new URL(webhookUrl).origin;
    if (origin.startsWith('https://')) {
      buttons.push({ text: '💬 Viber', url: `${origin}/viber?phone=${digits}` });
    }
  } catch {
    // ignore invalid URL
  }

  return { inline_keyboard: [buttons] };
}

function escapeHtml(value: string | number | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function splitMessageChunks(text: string, maxLen = 3900): string[] {
  if (text.length <= maxLen) return [text];
  const lines = text.split('\n');
  const chunks: string[] = [];
  let current = '';
  for (const line of lines) {
    if (line.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      for (let i = 0; i < line.length; i += maxLen) {
        chunks.push(line.slice(i, i + maxLen));
      }
      continue;
    }
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > maxLen) {
      chunks.push(current);
      current = line;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function sendChunkedMessage(
  webhookUrl: string,
  messages: string[],
  replyMarkup?: Record<string, unknown>
): Promise<boolean> {
  const chunks = messages.flatMap((m) => splitMessageChunks(m));
  let allOk = true;
  for (let idx = 0; idx < chunks.length; idx++) {
    const text = chunks[idx];
    const isLast = idx === chunks.length - 1;
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          parse_mode: 'HTML',
          ...(isLast && replyMarkup ? { reply_markup: replyMarkup } : {}),
        }),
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

/**
 * Renders the order size-matrix ("Зведена таблиця по моделях") onto an offscreen Retina canvas
 * and returns a base64 PNG (without data URL prefix) for Telegram sendPhoto.
 */
function renderOrderMatrixPngBase64(params: {
  orderNumber: string;
  items: CartItem[];
  totalPairs: number;
}): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const byModel = new Map<string, Record<string, number>>();
    const presentSizes = new Set<string>();
    const standardSet = new Set(['39', '40', '41', '42', '43', '44', '45', '46']);
    let has39 = false;
    let hasStandard = false;

    for (const item of params.items) {
      const name = item.name || 'Модель';
      const sz = String(item.size || '').trim();
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) continue;
      if (!byModel.has(name)) byModel.set(name, {});
      const row = byModel.get(name)!;
      if (sz) {
        row[sz] = (row[sz] || 0) + qty;
        presentSizes.add(sz);
        if (sz === '39') has39 = true;
        if (standardSet.has(sz)) hasStandard = true;
      }
    }

    const baseSizes = hasStandard
      ? has39
        ? ['39', '40', '41', '42', '43', '44', '45', '46']
        : ['40', '41', '42', '43', '44', '45', '46']
      : [];
    const sizes = Array.from(new Set([...baseSizes, ...presentSizes])).sort((a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
      return a.localeCompare(b, 'uk', { numeric: true });
    });
    const models = Array.from(byModel.keys()).sort((a, b) => a.localeCompare(b, 'uk'));
    if (models.length === 0) return null;

    // Layout measurements
    const padX = 36;
    const padY = 30;
    const headerBlockH = 66;
    const colHeaderH = 34;
    const rowH = 44;
    const cellW = 64;
    const gapBeforeTotal = 16;
    const totalColW = 92;

    // Measure longest model name
    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');
    let labelColW = 130;
    if (mCtx) {
      mCtx.font = '700 16px Inter, system-ui, -apple-system, sans-serif';
      for (const m of models) {
        const w = mCtx.measureText(m).width + 28;
        if (w > labelColW) labelColW = Math.min(260, Math.ceil(w));
      }
    }

    const tableX = padX + labelColW;
    const totalColX = tableX + sizes.length * cellW + gapBeforeTotal;
    const width = totalColX + totalColW + padX;
    const height = padY + headerBlockH + colHeaderH + models.length * rowH + rowH + padY;

    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scale, scale);

    // White background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // Title
    ctx.fillStyle = '#111827';
    ctx.font = '800 20px Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('Зведена таблиця по моделях', padX, padY);

    // Order number badge on top right
    if (params.orderNumber) {
      ctx.fillStyle = '#6b7280';
      ctx.font = '700 14px Inter, system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`#${params.orderNumber}`, width - padX, padY + 4);
    }

    // Subtitle: Моделей: X • Всього пар: Y
    ctx.textAlign = 'left';
    const subY = padY + 30;
    ctx.font = '500 14px Inter, system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#6b7280';
    let cursorX = padX;
    const drawSegment = (text: string, color: string, weight = '500') => {
      ctx.font = `${weight} 14px Inter, system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = color;
      ctx.fillText(text, cursorX, subY);
      cursorX += ctx.measureText(text).width;
    };
    drawSegment('Моделей: ', '#6b7280', '500');
    drawSegment(String(models.length), '#111827', '800');
    drawSegment('  •  Всього пар: ', '#6b7280', '500');
    drawSegment(String(params.totalPairs), '#059669', '800');

    // Column headers (sizes + Разом)
    const headerY = padY + headerBlockH;
    ctx.fillStyle = '#111827';
    ctx.font = '700 15px Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    sizes.forEach((sz, idx) => {
      ctx.fillText(sz, tableX + idx * cellW + cellW / 2, headerY + colHeaderH / 2);
    });
    ctx.fillText('Разом', totalColX + totalColW / 2, headerY + colHeaderH / 2);

    // Model rows
    const gridTop = headerY + colHeaderH;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.25;

    models.forEach((modelName, rowIdx) => {
      const y = gridTop + rowIdx * rowH;
      const counts = byModel.get(modelName)!;
      const rowTotal = Object.values(counts).reduce((s, q) => s + q, 0);

      // Model name (right-aligned)
      ctx.fillStyle = '#111827';
      ctx.font = '700 16px Inter, system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(modelName, tableX - 18, y + rowH / 2);

      // Size cells
      ctx.font = '600 16px Inter, system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      sizes.forEach((sz, colIdx) => {
        const x = tableX + colIdx * cellW;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, cellW, rowH);
        ctx.strokeRect(x, y, cellW, rowH);
        const qty = counts[sz] || 0;
        if (qty > 0) {
          ctx.fillStyle = '#111827';
          ctx.fillText(String(qty), x + cellW / 2, y + rowH / 2);
        }
      });

      // Row total cell
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(totalColX, y, totalColW, rowH);
      ctx.strokeRect(totalColX, y, totalColW, rowH);
      ctx.fillStyle = '#111827';
      ctx.font = '700 16px Inter, system-ui, -apple-system, sans-serif';
      ctx.fillText(String(rowTotal), totalColX + totalColW / 2, y + rowH / 2);
    });

    // Bottom "Всього" row
    const totalRowY = gridTop + models.length * rowH;
    ctx.fillStyle = '#111827';
    ctx.font = '800 16px Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('Всього', totalColX - 16, totalRowY + rowH / 2);

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(totalColX, totalRowY, totalColW, rowH);
    ctx.strokeRect(totalColX, totalRowY, totalColW, rowH);
    ctx.fillStyle = '#059669';
    ctx.font = '800 17px Inter, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(params.totalPairs), totalColX + totalColW / 2, totalRowY + rowH / 2);

    const dataUrl = canvas.toDataURL('image/png');
    return dataUrl.replace(/^data:image\/png;base64,/, '');
  } catch (err) {
    console.error('Failed to render order matrix PNG:', err);
    return null;
  }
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

  const caption = [
    `🛍️ <b>Нове замовлення #${escapeHtml(params.orderNumber)}</b>`,
    `👤 <b>Клієнт:</b> ${escapeHtml(params.customer.name)}`,
    `📞 <b>Телефон:</b> ${escapeHtml(params.customer.phone)}`,
    `📍 <b>Місто:</b> ${escapeHtml(params.customer.city)}`,
    `🚚 <b>Доставка:</b> ${escapeHtml(params.customer.delivery)}`,
    params.customer.comment ? `💬 <b>Коментар:</b> ${escapeHtml(params.customer.comment)}` : null,
    '',
    `📦 <b>Всього пар:</b> ${params.totalPairs}`,
    `💰 <b>Разом:</b> $${Number(params.total.toFixed(2))} (${escapeHtml(params.totalUAH)})`,
  ]
    .filter((line) => line !== null)
    .join('\n');

  // Fallback text in case Cloudflare Worker hasn't been updated to sendPhoto yet
  const groupedByProduct = params.items.reduce((acc, item) => {
    if (!acc[item.name]) acc[item.name] = [];
    acc[item.name].push(item);
    return acc;
  }, {} as Record<string, CartItem[]>);

  const fallbackList = Object.entries(groupedByProduct)
    .map(([name, productItems]) => {
      const sizesStr = productItems.map((i) => `${escapeHtml(i.size)}(${i.quantity})`).join(', ');
      const qty = productItems.reduce((s, i) => s + i.quantity, 0);
      return `• <b>${escapeHtml(name)}</b>: ${sizesStr} — ${qty} пар`;
    })
    .join('\n');

  const fallbackText = `${caption}\n\n${fallbackList}`;

  const replyMarkup = buildContactReplyMarkup(params.customer.phone, url);

  const photoBase64 = renderOrderMatrixPngBase64({
    orderNumber: params.orderNumber,
    items: params.items,
    totalPairs: params.totalPairs,
  });

  if (photoBase64) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          photoBase64,
          caption,
          text: fallbackText,
          parse_mode: 'HTML',
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
        }),
      });
      if (res.ok) return true;
      console.error('Telegram photo webhook returned non-OK:', res.status);
    } catch (err) {
      console.error('Telegram photo webhook error:', err);
    }
  }

  return sendChunkedMessage(url, [fallbackText], replyMarkup);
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
    ? '✅ <b>Новий оптовик зайшов за інвайтом!</b>'
    : '🔐 <b>Нова заявка на оптовий доступ!</b>';

  const lines = [
    title,
    `👤 <b>Ім'я:</b> ${escapeHtml(params.name)}`,
    `📞 <b>Телефон:</b> ${escapeHtml(params.phone)}`,
    params.city ? `📍 <b>Місто:</b> ${escapeHtml(params.city)}` : null,
    params.businessInfo ? `🏪 <b>Магазин / Instagram:</b> ${escapeHtml(params.businessInfo)}` : null,
    params.inviteCode ? `🎟️ <b>Інвайт-код:</b> <code>${escapeHtml(params.inviteCode)}</code>` : null,
    '',
    params.autoApproved
      ? 'Доступ активовано автоматично.'
      : 'Перевірте заявку в адмін-панелі та натисніть «Схвалити».',
  ].filter((l) => l !== null);

  const replyMarkup = buildContactReplyMarkup(params.phone, url);
  return sendChunkedMessage(url, [lines.join('\n')], replyMarkup);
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
