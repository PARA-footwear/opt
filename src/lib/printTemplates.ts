import { AVAILABLE_SIZES, ORDER_STATUS_LABELS, type Order, type Product } from '../types';

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function openPrintablePriceList(params: {
  products: Product[];
  rate: number;
  showPrices: boolean;
  markupPercent?: number;
  title?: string;
  mode?: 'photos' | 'table';
}) {
  const {
    products,
    rate,
    showPrices,
    markupPercent = 0,
    title = 'BRAXTON.OPT — Прайс-лист',
    mode = 'photos',
  } = params;
  const dateStr = new Date().toLocaleDateString('uk-UA');
  const inStockList = products.filter((p) => p.inStock);

  const calcPrice = (p: Product) => {
    const basePrice = typeof p.price === 'number' ? p.price : undefined;
    const finalPrice =
      showPrices && typeof basePrice === 'number'
        ? Math.round(basePrice * (1 + markupPercent / 100) * 100) / 100
        : undefined;
    const uah =
      typeof finalPrice === 'number' ? Math.round(finalPrice * rate).toLocaleString('uk-UA') : '';
    return { finalPrice, uah };
  };

  let bodyContent = '';
  let optimizationScript = '';

  if (mode === 'table') {
    const tableRows = inStockList
      .map((p, idx) => {
        const { finalPrice, uah } = calcPrice(p);
        const sortedSizes = [...(p.sizes || [])].sort((a, b) => Number(a) - Number(b));
        const sizesText =
          sortedSizes.length > 1
            ? `${sortedSizes[0]}–${sortedSizes[sortedSizes.length - 1]}`
            : sortedSizes[0] || '—';
        return `
          <tr>
            <td class="c-num">${idx + 1}</td>
            <td class="c-name">${escapeHtml(p.name)}</td>
            <td>${escapeHtml(p.category || '—')}</td>
            <td>${escapeHtml(p.season || '—')}</td>
            <td class="c-sizes">${escapeHtml(sizesText)}</td>
            <td class="c-price">${
              typeof finalPrice === 'number' ? `$${finalPrice}` : 'За запитом'
            }</td>
            <td class="c-uah">${typeof finalPrice === 'number' ? `${uah} грн` : '—'}</td>
          </tr>
        `;
      })
      .join('');

    bodyContent = `
      <header>
        <div>
          <h1>${escapeHtml(title)}</h1>
          <div class="sub">Актуальні моделі в наявності: ${inStockList.length}</div>
        </div>
        <div class="meta">
          <div>Дата: ${dateStr}</div>
          ${showPrices ? `<div>Курс: ${rate.toFixed(2)} грн/$${markupPercent > 0 ? ` • Націнка +${markupPercent}%` : ''}</div>` : ''}
        </div>
      </header>
      <table class="price-table">
        <thead>
          <tr>
            <th style="width:36px;text-align:center;">#</th>
            <th>Модель</th>
            <th>Категорія</th>
            <th>Сезон</th>
            <th style="width:82px;text-align:center;">Розміри</th>
            <th style="width:76px;text-align:right;">Ціна ($)</th>
            <th style="width:92px;text-align:right;">Ціна (грн)</th>
          </tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
    `;
  } else {
    // Explicit A4 pages (12 cards = 3 cols x 4 rows per page) avoids Chrome CSS-Grid print freeze/corruption
    const PER_PAGE = 12;
    const pages: Product[][] = [];
    for (let i = 0; i < inStockList.length; i += PER_PAGE) {
      pages.push(inStockList.slice(i, i + PER_PAGE));
    }
    if (pages.length === 0) pages.push([]);

    bodyContent = pages
      .map((chunk, pageIdx) => {
        const cardsHtml = chunk
          .map((p) => {
            const { finalPrice, uah } = calcPrice(p);
            const sortedSizes = [...(p.sizes || [])].sort((a, b) => Number(a) - Number(b));
            const sizesText =
              sortedSizes.length > 1
                ? `${sortedSizes[0]}–${sortedSizes[sortedSizes.length - 1]}`
                : sortedSizes[0] || '—';
            const imgUrl = p.images[0] || '';
            return `
              <div class="card">
                <div class="img-wrap">
                  ${imgUrl ? `<img class="pdf-img" data-src="${escapeHtml(imgUrl)}" alt="${escapeHtml(p.name)}" />` : '<span class="no-img">Без фото</span>'}
                </div>
                <div class="info">
                  <div class="cat">${escapeHtml(p.category)}${p.season ? ` • ${escapeHtml(p.season)}` : ''}</div>
                  <div class="name">${escapeHtml(p.name)}</div>
                  <div class="sizes">Розміри: ${escapeHtml(sizesText)}</div>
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

        return `
          <section class="pdf-page ${pageIdx < pages.length - 1 ? 'page-break' : ''}">
            ${
              pageIdx === 0
                ? `<header>
                    <div>
                      <h1>${escapeHtml(title)}</h1>
                      <div class="sub">Актуальні моделі в наявності: ${inStockList.length}</div>
                    </div>
                    <div class="meta">
                      <div>Дата: ${dateStr}</div>
                      ${showPrices ? `<div>Курс: ${rate.toFixed(2)} грн/$${markupPercent > 0 ? ` • Націнка +${markupPercent}%` : ''}</div>` : ''}
                    </div>
                  </header>`
                : `<div class="page-head">
                    <span>${escapeHtml(title)}</span>
                    <span>Стор. ${pageIdx + 1} / ${pages.length}</span>
                  </div>`
            }
            <div class="cards-wrap">${cardsHtml}</div>
          </section>
        `;
      })
      .join('');

    // Downscale images in small batches to 220x220 JPEG (~8KB each) so Chrome PDF stays ~2-3MB and never corrupts
    optimizationScript = `
      <script>
        (function() {
          var imgs = Array.prototype.slice.call(document.querySelectorAll('img.pdf-img'));
          var btn = document.getElementById('print-btn');
          var statusEl = document.getElementById('pdf-status');
          var total = imgs.length;
          if (!total) {
            if (btn) btn.disabled = false;
            if (statusEl) statusEl.textContent = 'Готово до збереження PDF';
            return;
          }

          var done = 0;
          function updateStatus() {
            if (statusEl) {
              statusEl.textContent = done < total
                ? 'Оптимізуємо фото для швидкого PDF: ' + done + ' / ' + total + '...'
                : 'Готово! Всі ' + total + ' фото оптимізовано — можна зберігати PDF.';
            }
            if (done >= total && btn) {
              btn.disabled = false;
              btn.textContent = 'Зберегти PDF / Друкувати';
            }
          }

          function compressOne(imgEl) {
            return new Promise(function(resolve) {
              var src = imgEl.getAttribute('data-src');
              if (!src) { done++; updateStatus(); return resolve(); }
              var finished = false;
              var timer = setTimeout(function() {
                if (!finished) {
                  finished = true;
                  imgEl.src = src;
                  done++;
                  updateStatus();
                  resolve();
                }
              }, 7000);

              var loader = new Image();
              loader.crossOrigin = 'anonymous';
              loader.onload = function() {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                try {
                  var size = 220;
                  var canvas = document.createElement('canvas');
                  canvas.width = size;
                  canvas.height = size;
                  var ctx = canvas.getContext('2d');
                  ctx.fillStyle = '#ffffff';
                  ctx.fillRect(0, 0, size, size);
                  var ratio = Math.min(size / loader.naturalWidth, size / loader.naturalHeight);
                  var w = loader.naturalWidth * ratio;
                  var h = loader.naturalHeight * ratio;
                  ctx.drawImage(loader, (size - w) / 2, (size - h) / 2, w, h);
                  imgEl.src = canvas.toDataURL('image/jpeg', 0.72);
                } catch (e) {
                  imgEl.src = src;
                }
                done++;
                updateStatus();
                resolve();
              };
              loader.onerror = function() {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                imgEl.src = src;
                done++;
                updateStatus();
                resolve();
              };
              loader.src = src;
            });
          }

          async function runBatches() {
            updateStatus();
            var BATCH = 8;
            for (var i = 0; i < imgs.length; i += BATCH) {
              await Promise.all(imgs.slice(i, i + BATCH).map(compressOne));
            }
          }
          runBatches();
        })();
      </script>
    `;
  }

  const html = `<!doctype html>
<html lang="uk">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; }
    body { margin: 0; padding: 20px; color: #111; background: #fff; }
    .toolbar { position: sticky; top: 0; z-index: 50; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 14px; margin-bottom: 16px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    .btn { background: #111; color: #fff; border: none; padding: 9px 18px; border-radius: 10px; font-weight: 700; cursor: pointer; font-size: 13px; }
    .btn:disabled { background: #9ca3af; cursor: wait; }
    .status { font-size: 12px; font-weight: 600; color: #475569; }
    header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 14px; }
    h1 { margin: 0; font-size: 20px; letter-spacing: -0.4px; }
    .sub { font-size: 11px; color: #555; margin-top: 3px; }
    .meta { font-size: 11px; color: #555; text-align: right; }
    .page-head { display: flex; justify-content: space-between; font-size: 10px; color: #666; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; margin-bottom: 10px; font-weight: 600; }
    .pdf-page { margin-bottom: 16px; }
    .page-break { break-after: page; page-break-after: always; }
    .cards-wrap { display: flex; flex-wrap: wrap; gap: 10px; }
    .card { width: calc(33.333% - 7px); border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden; break-inside: avoid; page-break-inside: avoid; background: #fff; }
    .img-wrap { height: 130px; background: #fff; display: flex; align-items: center; justify-content: center; padding: 6px; border-bottom: 1px solid #f3f4f6; }
    .img-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
    .no-img { font-size: 10px; color: #9ca3af; }
    .info { padding: 7px 9px; }
    .cat { font-size: 9px; text-transform: uppercase; color: #71717a; font-weight: 700; letter-spacing: 0.05em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .name { font-size: 13px; font-weight: 800; margin: 2px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sizes { font-size: 10px; color: #52525b; margin-bottom: 4px; }
    .price { font-size: 14px; font-weight: 900; color: #111; }
    .price span { font-size: 10px; font-weight: 600; color: #666; }
    .price.locked { font-size: 11px; color: #777; }
    .price-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .price-table thead { display: table-header-group; }
    .price-table tr { break-inside: avoid; page-break-inside: avoid; }
    .price-table th, .price-table td { border: 1px solid #d4d4d8; padding: 5px 8px; }
    .price-table th { background: #f4f4f5; text-align: left; font-size: 11px; font-weight: 800; }
    .price-table td.c-num { text-align: center; color: #71717a; font-size: 11px; }
    .price-table td.c-name { font-weight: 800; }
    .price-table td.c-sizes { text-align: center; font-size: 11px; }
    .price-table td.c-price { text-align: right; font-weight: 900; }
    .price-table td.c-uah { text-align: right; color: #52525b; font-size: 11px; }
    @media print {
      .toolbar { display: none !important; }
      body { padding: 0; }
      .pdf-page { margin-bottom: 0; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span id="pdf-status" class="status">${mode === 'photos' ? 'Підготовка фото...' : 'Готово до збереження PDF'}</span>
    <button id="print-btn" class="btn" onclick="window.print()" ${mode === 'photos' ? 'disabled' : ''}>
      ${mode === 'photos' ? 'Готуємо PDF...' : 'Зберегти PDF / Друкувати'}
    </button>
  </div>
  ${bodyContent}
  ${optimizationScript}
</body>
</html>`;

  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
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
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}

export interface MonthlyCommissionRow {
  monthKey: string;
  label: string;
  ordersCount: number;
  pairs: number;
  revenue: number;
  commissionUsd: number;
}

export function openCommissionReportPrint(params: {
  rows: MonthlyCommissionRow[];
  commissionPerPair: number;
  scopeLabel: string;
  rate: number;
  formatUAH: (usd: number) => string;
}) {
  const { rows, commissionPerPair, scopeLabel, rate, formatUAH } = params;
  const dateStr = new Date().toLocaleDateString('uk-UA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const totalOrders = rows.reduce((s, r) => s + r.ordersCount, 0);
  const totalPairs = rows.reduce((s, r) => s + r.pairs, 0);
  const totalRevenue = Number(rows.reduce((s, r) => s + r.revenue, 0).toFixed(2));
  const totalCommission = Number(rows.reduce((s, r) => s + r.commissionUsd, 0).toFixed(2));

  const bodyRows = rows
    .map(
      (r) => `
      <tr>
        <td class="left bold">${escapeHtml(r.label)}</td>
        <td class="num">${r.ordersCount}</td>
        <td class="num bold">${r.pairs}</td>
        <td class="num">$${r.revenue.toLocaleString('uk-UA')}</td>
        <td class="num">$${commissionPerPair.toFixed(2)}</td>
        <td class="num bold accent">$${r.commissionUsd.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="num muted">${escapeHtml(formatUAH(r.commissionUsd))}</td>
      </tr>
    `
    )
    .join('');

  const html = `<!doctype html>
<html lang="uk">
<head>
  <meta charset="UTF-8" />
  <title>Звіт про нарахування комісії — BRAXTON.OPT</title>
  <style>
    * { box-sizing: border-box; font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; }
    body { margin: 0; padding: 32px; color: #111827; background: #fff; }
    .toolbar { margin-bottom: 20px; }
    .btn { background: #111827; color: #fff; border: none; padding: 10px 18px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 13px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111827; padding-bottom: 16px; margin-bottom: 24px; }
    .brand { font-size: 11px; text-transform: uppercase; letter-spacing: 0.14em; color: #6b7280; font-weight: 700; }
    h1 { margin: 4px 0 6px; font-size: 22px; letter-spacing: -0.02em; }
    .meta { font-size: 12px; color: #4b5563; line-height: 1.6; text-align: right; }
    .summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 24px; }
    .box { border: 1px solid #d1d5db; border-radius: 8px; padding: 14px 16px; background: #f9fafb; }
    .box.dark { background: #111827; color: #fff; border-color: #111827; }
    .box-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #6b7280; font-weight: 700; }
    .box.dark .box-label { color: #9ca3af; }
    .box-val { font-size: 22px; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
    .box-sub { font-size: 11px; color: #6b7280; margin-top: 2px; }
    .box.dark .box-sub { color: #d1d5db; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { border: 1px solid #d1d5db; padding: 10px 12px; font-size: 13px; }
    th { background: #f3f4f6; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #374151; font-weight: 700; }
    .left { text-align: left; }
    .num { text-align: right; }
    .bold { font-weight: 700; }
    .muted { color: #6b7280; }
    .accent { color: #065f46; }
    tfoot td { background: #f3f4f6; font-weight: 800; border-top: 2px solid #111827; }
    .signatures { margin-top: 40px; display: grid; grid-template-columns: 1fr 1fr; gap: 40px; font-size: 12px; color: #374151; }
    .sig-line { margin-top: 28px; border-top: 1px solid #9ca3af; padding-top: 6px; display: flex; justify-content: space-between; }
    @media print { .toolbar { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="btn" onclick="window.print()">Друкувати / Зберегти PDF</button>
  </div>

  <div class="header">
    <div>
      <div class="brand">BRAXTON.OPT • Фінансовий облік</div>
      <h1>ЗВІТ ПРО НАРАХУВАННЯ КОМІСІЇ</h1>
      <div style="font-size:12px;color:#4b5563;">Період: усі місяці • Включено: ${escapeHtml(scopeLabel)}</div>
    </div>
    <div class="meta">
      <div><strong>Дата формування:</strong> ${dateStr}</div>
      <div><strong>Ставка комісії:</strong> $${commissionPerPair.toFixed(2)} / пара</div>
      <div><strong>Курс розрахунку:</strong> ${rate.toFixed(2)} грн / $</div>
    </div>
  </div>

  <div class="summary">
    <div class="box dark">
      <div class="box-label">Разом до виплати</div>
      <div class="box-val">$${totalCommission.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
      <div class="box-sub">${escapeHtml(formatUAH(totalCommission))}</div>
    </div>
    <div class="box">
      <div class="box-label">Всього реалізовано пар</div>
      <div class="box-val">${totalPairs}</div>
      <div class="box-sub">у ${totalOrders} замовленнях</div>
    </div>
    <div class="box">
      <div class="box-label">Загальний оборот</div>
      <div class="box-val">$${totalRevenue.toLocaleString('uk-UA')}</div>
      <div class="box-sub">Ставка: $${commissionPerPair.toFixed(2)} / пара</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="left">Місяць</th>
        <th class="num">Замовлень</th>
        <th class="num">Пар</th>
        <th class="num">Оборот ($)</th>
        <th class="num">Ставка</th>
        <th class="num">До виплати ($)</th>
        <th class="num">Еквівалент (грн)</th>
      </tr>
    </thead>
    <tbody>
      ${bodyRows}
    </tbody>
    <tfoot>
      <tr>
        <td class="left">РАЗОМ</td>
        <td class="num">${totalOrders}</td>
        <td class="num">${totalPairs}</td>
        <td class="num">$${totalRevenue.toLocaleString('uk-UA')}</td>
        <td class="num">$${commissionPerPair.toFixed(2)}</td>
        <td class="num accent">$${totalCommission.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="num">${escapeHtml(formatUAH(totalCommission))}</td>
      </tr>
    </tfoot>
  </table>

  <div class="signatures">
    <div>
      <div>Звіт сформував (Адміністратор):</div>
      <div class="sig-line"><span>Підпис</span><span>${dateStr}</span></div>
    </div>
    <div>
      <div>Погоджено до виплати:</div>
      <div class="sig-line"><span>Підпис</span><span>«____» __________ 202__ р.</span></div>
    </div>
  </div>
</body>
</html>`;

  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}
