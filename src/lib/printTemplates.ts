import { AVAILABLE_SIZES, ORDER_STATUS_LABELS, type Order, type Product } from '../types';

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function openPrintablePriceList(params: {
  products: Product[];
  rate: number;
  showPrices: boolean;
  markupPercent?: number;
  title?: string;
}) {
  const { products, rate, showPrices, markupPercent = 0, title = 'BRAXTON.OPT — Прайс-лист' } = params;
  const dateStr = new Date().toLocaleDateString('uk-UA');

  const rowsHtml = products
    .filter((p) => p.inStock)
    .map((p) => {
      const basePrice = typeof p.price === 'number' ? p.price : undefined;
      const finalPrice =
        showPrices && typeof basePrice === 'number'
          ? Math.round(basePrice * (1 + markupPercent / 100) * 100) / 100
          : undefined;
      const uah = typeof finalPrice === 'number' ? Math.round(finalPrice * rate).toLocaleString('uk-UA') : '';

      return `
        <div class="card">
          <div class="img-wrap">
            ${p.images[0] ? `<img src="${escapeHtml(p.images[0])}" alt="${escapeHtml(p.name)}" />` : ''}
          </div>
          <div class="info">
            <div class="cat">${escapeHtml(p.category)}</div>
            <div class="name">${escapeHtml(p.name)}</div>
            <div class="sizes">Розміри: ${escapeHtml(p.sizes.join(', '))}</div>
            ${
              typeof finalPrice === 'number'
                ? `<div class="price">$${finalPrice} <span>(${uah} грн)</span></div>`
                : `<div class="price locked">Ціна за запитом</div>`
            }
          </div>
        </div>
      `;
    })
    .join('');

  const html = `<!doctype html>
<html lang="uk">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; }
    body { margin: 0; padding: 24px; color: #111; background: #fff; }
    header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #111; padding-bottom: 12px; margin-bottom: 20px; }
    h1 { margin: 0; font-size: 22px; letter-spacing: -0.5px; }
    .meta { font-size: 12px; color: #555; text-align: right; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
    .card { border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; break-inside: avoid; page-break-inside: avoid; }
    .img-wrap { height: 170px; background: #f9fafb; display: flex; align-items: center; justify-content: center; padding: 8px; }
    .img-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .info { padding: 10px 12px; }
    .cat { font-size: 10px; text-transform: uppercase; color: #888; font-weight: 700; letter-spacing: 0.06em; }
    .name { font-size: 14px; font-weight: 800; margin: 2px 0 4px; }
    .sizes { font-size: 11px; color: #444; margin-bottom: 6px; }
    .price { font-size: 15px; font-weight: 900; color: #111; }
    .price span { font-size: 11px; font-weight: 600; color: #666; }
    .price.locked { font-size: 12px; color: #777; }
    .toolbar { margin-bottom: 16px; display: flex; gap: 10px; }
    .btn { background: #111; color: #fff; border: none; padding: 10px 18px; border-radius: 10px; font-weight: 700; cursor: pointer; font-size: 13px; }
    @media print {
      .toolbar { display: none; }
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="btn" onclick="window.print()">Зберегти PDF / Друкувати</button>
  </div>
  <header>
    <div>
      <h1>${escapeHtml(title)}</h1>
      <div style="font-size:12px;color:#555;margin-top:4px;">Актуальні моделі в наявності: ${products.filter((p) => p.inStock).length}</div>
    </div>
    <div class="meta">
      <div>Дата: ${dateStr}</div>
      ${showPrices ? `<div>Курс: ${rate.toFixed(2)} грн/$${markupPercent > 0 ? ` • Націнка +${markupPercent}%` : ''}</div>` : ''}
    </div>
  </header>
  <div class="grid">${rowsHtml}</div>
</body>
</html>`;

  const w = window.open('', '_blank');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}

export function openWarehousePickingSheet(order: Order, formatUAH: (usd: number) => string) {
  const sizesSet = new Set<string>(AVAILABLE_SIZES);
  const byModel = new Map<string, Record<string, number>>();

  for (const item of order.items || []) {
    const model = item.name || 'Модель';
    const sz = String(item.size || '').trim();
    if (sz) sizesSet.add(sz);
    if (!byModel.has(model)) byModel.set(model, {});
    const row = byModel.get(model)!;
    row[sz] = (row[sz] || 0) + (Number(item.quantity) || 0);
  }

  const sizes = Array.from(sizesSet).sort((a, b) => Number(a) - Number(b));
  const models = Array.from(byModel.keys()).sort((a, b) => a.localeCompare(b, 'uk'));
  const totalPairs = order.totalPairs || order.items.reduce((s, i) => s + i.quantity, 0);
  const dateStr = order.createdAt?.toDate
    ? order.createdAt.toDate().toLocaleString('uk-UA')
    : new Date().toLocaleString('uk-UA');

  const rowsHtml = models
    .map((model) => {
      const counts = byModel.get(model)!;
      const rowTotal = Object.values(counts).reduce((s, q) => s + q, 0);
      const cells = sizes
        .map((sz) => `<td class="num">${counts[sz] ? counts[sz] : ''}</td>`)
        .join('');
      return `
        <tr>
          <td class="check">☐</td>
          <td class="model">${escapeHtml(model)}</td>
          ${cells}
          <td class="total">${rowTotal}</td>
        </tr>
      `;
    })
    .join('');

  const html = `<!doctype html>
<html lang="uk">
<head>
  <meta charset="UTF-8" />
  <title>Лист збірки ${escapeHtml(order.orderNumber || '')}</title>
  <style>
    * { box-sizing: border-box; font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; }
    body { margin: 0; padding: 24px; color: #111; }
    .toolbar { margin-bottom: 16px; }
    .btn { background: #111; color: #fff; border: none; padding: 10px 18px; border-radius: 10px; font-weight: 700; cursor: pointer; font-size: 13px; }
    .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 12px; margin-bottom: 16px; }
    h1 { margin: 0; font-size: 20px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 18px; font-size: 13px; background: #f9fafb; padding: 12px; border-radius: 10px; border: 1px solid #e5e7eb; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #333; padding: 7px 6px; font-size: 13px; }
    th { background: #f3f4f6; font-weight: 800; }
    td.check { width: 32px; text-align: center; font-size: 16px; }
    td.model { font-weight: 800; text-align: left; padding-left: 10px; }
    td.num { text-align: center; font-weight: 700; width: 38px; }
    td.total { text-align: center; font-weight: 900; background: #f3f4f6; width: 54px; }
    .footer { margin-top: 24px; display: flex; justify-content: space-between; font-size: 12px; color: #444; }
    @media print { .toolbar { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="btn" onclick="window.print()">Друкувати / Зберегти PDF</button>
  </div>
  <div class="top">
    <div>
      <h1>ЛИСТ ЗБІРКИ ${order.orderNumber ? `#${escapeHtml(order.orderNumber)}` : ''}</h1>
      <div style="font-size:12px;color:#555;margin-top:4px;">BRAXTON.OPT • ${dateStr} • Статус: ${escapeHtml(ORDER_STATUS_LABELS[order.status] || order.status)}</div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:18px;font-weight:900;">${totalPairs} пар</div>
      <div style="font-size:13px;font-weight:700;">$${order.total} (${escapeHtml(formatUAH(order.total))})</div>
    </div>
  </div>

  <div class="grid">
    <div>
      <div><strong>Клієнт:</strong> ${escapeHtml(order.customer?.name || '')}</div>
      <div><strong>Телефон:</strong> ${escapeHtml(order.customer?.phone || '')}</div>
      ${order.ttn ? `<div><strong>ТТН:</strong> ${escapeHtml(order.ttn)}</div>` : ''}
    </div>
    <div>
      <div><strong>Місто:</strong> ${escapeHtml(order.customer?.city || '')}</div>
      <div><strong>Доставка:</strong> ${escapeHtml(order.customer?.delivery || '')}</div>
      ${order.customer?.comment ? `<div><strong>Коментар:</strong> ${escapeHtml(order.customer.comment)}</div>` : ''}
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>✓</th>
        <th style="text-align:left;padding-left:10px;">Модель</th>
        ${sizes.map((s) => `<th>${escapeHtml(s)}</th>`).join('')}
        <th>Разом</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
      <tr>
        <td colspan="${sizes.length + 2}" style="text-align:right;font-weight:800;padding-right:12px;">Всього пар:</td>
        <td class="total">${totalPairs}</td>
      </tr>
    </tbody>
  </table>

  <div class="footer">
    <div>Зібрав: _______________________</div>
    <div>Перевірив: _______________________</div>
    <div>Місць (коробок): _______</div>
  </div>
</body>
</html>`;

  const w = window.open('', '_blank');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}
