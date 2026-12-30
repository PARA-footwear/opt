import QRCode from 'qrcode';
import type { Product, ProductBadge } from '../types';

const LOOKBOOK_BADGE_LABELS: Record<ProductBadge, string> = {
  none: '',
  hit: 'ХІТ',
  new: 'НОВИНКА',
  sale: 'АКЦІЯ',
  low: 'ОБМЕЖЕНО',
};

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildQrSvg(url: string): string {
  try {
    const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    const data = qr.modules.data;
    const pad = 2;
    const total = size + pad * 2;
    let paths = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (data[r * size + c]) {
          paths += `M${c + pad},${r + pad}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="136" height="136" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${paths}" fill="#09090b"/></svg>`;
  } catch {
    return '';
  }
}

function formatPriceNum(val: number): string {
  return Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.00$/, '').replace(/0$/, '');
}

function pluralModelsUk(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'модель';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'моделі';
  return 'моделей';
}

export interface LookbookPdfParams {
  products: Product[];
  rate: number;
  showPrices: boolean;
  hidePrices?: boolean;
  markupPercent?: number;
  collectionTitle?: string;
  seasonLabel?: string;
  partLabel?: string;
  maxExtraPhotos?: number;
  siteUrl: string;
  contacts: {
    phone?: string;
    telegram?: string;
    viber?: string;
    wholesaleNotice?: string;
  };
}

export function openLookbookPdf(params: LookbookPdfParams): boolean {
  const {
    products,
    rate,
    showPrices,
    hidePrices = false,
    markupPercent = 0,
    collectionTitle,
    seasonLabel,
    partLabel,
    maxExtraPhotos = 3,
    siteUrl,
    contacts,
  } = params;

  const effectiveShowPrices = showPrices && !hidePrices;
  const inStockList = products.filter((p) => p.inStock);
  const year = new Date().getFullYear();
  const dateStr = new Date().toLocaleDateString('uk-UA', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const cleanBaseUrl = siteUrl.replace(/#.*$/, '').replace(/\/+$/, '');
  const displayHost = cleanBaseUrl.replace(/^https?:\/\//, '');

  const uniqueCategories = Array.from(
    new Set(inStockList.map((p) => p.category).filter(Boolean))
  );

  // Pick up to 4 hero photos for the cover collage (hits first, then any with images)
  const coverProducts: Product[] = [];
  const withPhotos = inStockList.filter((p) => p.images && p.images.length > 0);
  const hitsWithPhotos = withPhotos.filter((p) => p.badge === 'hit');
  for (const p of [...hitsWithPhotos, ...withPhotos]) {
    if (coverProducts.length >= 4) break;
    if (!coverProducts.some((c) => c.id === p.id)) {
      coverProducts.push(p);
    }
  }

  const coverTitle = collectionTitle || (uniqueCategories.length === 1 ? uniqueCategories[0] : 'COLLECTION');
  const coverEyebrow = [
    'LOOKBOOK',
    seasonLabel ? `${seasonLabel.toUpperCase()} ${year}` : String(year),
    partLabel ? partLabel.toUpperCase() : '',
  ]
    .filter(Boolean)
    .join(' • ');

  const calcPrice = (p: Product) => {
    const basePrice = typeof p.price === 'number' ? p.price : undefined;
    if (!effectiveShowPrices || typeof basePrice !== 'number') {
      return { finalPrice: undefined, uah: '' };
    }
    if (basePrice <= 0) {
      return { finalPrice: 0, uah: '' };
    }
    const finalPrice = Math.round(basePrice * (1 + markupPercent / 100) * 100) / 100;
    const uah = Math.round(finalPrice * rate).toLocaleString('uk-UA');
    return { finalPrice, uah };
  };

  // Chunk into 2 models per A4 portrait page
  const pairs: Product[][] = [];
  for (let i = 0; i < inStockList.length; i += 2) {
    pairs.push(inStockList.slice(i, i + 2));
  }

  const totalPages = 1 + pairs.length + 1; // Cover + Model pages + Back cover
  const padPage = (n: number) => String(n).padStart(2, '0');

  // --- Cover Page ---
  const coverGridHtml = coverProducts
    .map(
      (p) => `
      <div class="cover-card">
        <div class="cover-img-box">
          <img class="lb-img" data-max="520" data-src="${escapeHtml(p.images[0])}" alt="${escapeHtml(p.name)}" />
        </div>
        <div class="cover-caption">
          <span class="cover-model">${escapeHtml(p.name)}</span>
          <span class="cover-cat">${escapeHtml(p.category)}${p.season ? ` · ${escapeHtml(p.season)}` : ''}</span>
        </div>
      </div>
    `
    )
    .join('');

  const coverHtml = `
    <section class="page cover-page page-break">
      <div class="cover-top">
        <div class="brand-mark">BRAXTON<span class="brand-dot">.OPT</span></div>
        <div class="cover-meta">
          <div>${escapeHtml(coverEyebrow)}</div>
          <div class="muted">${dateStr}</div>
        </div>
      </div>

      <div class="cover-hero">
        <div class="cover-eyebrow">ЧОЛОВІЧЕ ШКІРЯНЕ ВЗУТТЯ • ВЛАСНЕ ВИРОБНИЦТВО</div>
        <h1 class="cover-title">${escapeHtml(coverTitle)}</h1>
        <div class="cover-stats">
          <span>${inStockList.length} ${pluralModelsUk(inStockList.length)}</span>
          <span class="dot">•</span>
          <span>Розміри 39–46</span>
          <span class="dot">•</span>
          <span>Пошив 1–2 тижні</span>
          ${
            uniqueCategories.length > 1
              ? `<span class="dot">•</span><span>${escapeHtml(uniqueCategories.slice(0, 4).join(', '))}${uniqueCategories.length > 4 ? ' та ін.' : ''}</span>`
              : ''
          }
        </div>
      </div>

      ${
        coverProducts.length > 0
          ? `<div class="cover-grid count-${coverProducts.length}">${coverGridHtml}</div>`
          : `<div class="cover-empty">Актуальний каталог моделей</div>`
      }

      <div class="cover-footer">
        <span>НАТУРАЛЬНА ШКІРА ТА ЗАМША • ПРЯМІ ПОСТАВКИ</span>
        <span>${escapeHtml(displayHost)}</span>
      </div>
    </section>
  `;

  // --- Model Pages (2 per page) ---
  const modelPagesHtml = pairs
    .map((pair, pageIdx) => {
      const pageNum = pageIdx + 2;
      const pageCats = Array.from(new Set(pair.map((p) => p.category).filter(Boolean))).join(' / ');

      const itemsHtml = pair
        .map((p, idxInPage) => {
          const globalIdx = pageIdx * 2 + idxInPage + 1;
          const mainImg = p.images?.[0] || '';
          const extraImgs = maxExtraPhotos > 0 ? (p.images || []).slice(1, 1 + maxExtraPhotos) : [];
          const { finalPrice, uah } = calcPrice(p);

          const sortedSizes = [...(p.sizes || [])].sort((a, b) => Number(a) - Number(b));
          const badgeText =
            p.badge && p.badge !== 'none' ? LOOKBOOK_BADGE_LABELS[p.badge] || '' : '';

          const specs: Array<[string, string]> = [];
          if (p.material) specs.push(['Матеріал', p.material]);
          if (p.lining) specs.push(['Підкладка', p.lining]);
          if (p.color) specs.push(['Колір', p.color]);
          if (p.season) specs.push(['Сезон', p.season]);
          if (p.sole) specs.push(['Підошва', p.sole]);

          const specsHtml = specs
            .slice(0, 5)
            .map(
              ([k, v]) => `
              <div class="spec-row">
                <span class="spec-k">${escapeHtml(k)}</span>
                <span class="spec-v">${escapeHtml(v)}</span>
              </div>
            `
            )
            .join('');

          const descTrimmed =
            p.description && p.description.trim().length > 0
              ? p.description.trim().length > 115
                ? `${p.description.trim().slice(0, 112)}…`
                : p.description.trim()
              : '';

          const productUrl = `${cleanBaseUrl}/#/?product=${encodeURIComponent(p.id)}`;

          const priceHtml = effectiveShowPrices
            ? typeof finalPrice === 'number' && finalPrice > 0
              ? `<div class="lb-price-block">
                  <span class="lb-price-usd">$${formatPriceNum(finalPrice)}</span>
                  <span class="lb-price-uah">${uah} грн</span>
                </div>`
              : `<div class="lb-price-block">
                  <span class="lb-price-ask">Ціна уточнюється</span>
                </div>`
            : '';

          return `
            <article class="lb-item">
              <div class="lb-media ${extraImgs.length === 0 ? 'single-photo' : ''}">
                <div class="lb-main-img">
                  ${
                    mainImg
                      ? `<img class="lb-img" data-max="540" data-src="${escapeHtml(mainImg)}" alt="${escapeHtml(p.name)}" />`
                      : `<span class="no-img">Без фото</span>`
                  }
                </div>
                ${
                  extraImgs.length > 0
                    ? `<div class="lb-thumbs cols-${extraImgs.length}">
                        ${extraImgs
                          .map(
                            (url, i) => `
                            <div class="lb-thumb">
                              <img class="lb-img" data-max="240" data-src="${escapeHtml(url)}" alt="${escapeHtml(p.name)} ${i + 2}" />
                            </div>
                          `
                          )
                          .join('')}
                      </div>`
                    : ''
                }
              </div>

              <div class="lb-body">
                <div>
                  <div class="lb-top-meta">
                    <span class="lb-num">№ ${padPage(globalIdx)}</span>
                    <span class="lb-cat">${escapeHtml(p.category)}${p.season ? ` · ${escapeHtml(p.season)}` : ''}</span>
                    ${badgeText ? `<span class="lb-badge badge-${escapeHtml(p.badge || 'none')}">${escapeHtml(badgeText)}</span>` : ''}
                  </div>

                  <h2 class="lb-name">${escapeHtml(p.name)}</h2>
                  ${priceHtml}

                  ${specsHtml ? `<div class="lb-specs">${specsHtml}</div>` : ''}
                  ${descTrimmed ? `<p class="lb-desc">${escapeHtml(descTrimmed)}</p>` : ''}
                </div>

                <div class="lb-bottom">
                  <div class="lb-sizes-head">
                    <span>РОЗМІРИ</span>
                    <span>${sortedSizes.length > 0 ? `${sortedSizes[0]}–${sortedSizes[sortedSizes.length - 1]}` : '—'}</span>
                  </div>
                  <div class="lb-sizes">
                    ${
                      sortedSizes.length > 0
                        ? sortedSizes.map((s) => `<span class="size-pill">${escapeHtml(s)}</span>`).join('')
                        : `<span class="muted" style="font-size:10px;">Уточнюйте у менеджера</span>`
                    }
                  </div>
                  <a class="lb-link" href="${escapeHtml(productUrl)}" target="_blank" rel="noopener">
                    Відкрити модель на сайті →
                  </a>
                </div>
              </div>
            </article>
          `;
        })
        .join('');

      return `
        <section class="page model-page page-break">
          <div class="page-head">
            <span class="ph-brand">BRAXTON.OPT • LOOKBOOK</span>
            <span class="ph-cat">${escapeHtml(pageCats.toUpperCase())}</span>
            <span class="ph-num">${padPage(pageNum)} / ${padPage(totalPages)}</span>
          </div>
          <div class="models-stack">${itemsHtml}</div>
        </section>
      `;
    })
    .join('');

  // --- Back Cover (Contacts + QR) ---
  const qrSvg = buildQrSvg(cleanBaseUrl);
  const tgHandle = (contacts.telegram || '').replace(/^@/, '').trim();
  const viberDigits = (contacts.viber || contacts.phone || '').replace(/[^\d+]/g, '');
  const phoneDisplay = (contacts.phone || '').trim();

  const contactRows: string[] = [];
  if (phoneDisplay) {
    contactRows.push(`
      <div class="contact-row">
        <span class="c-label">Телефон</span>
        <a class="c-val" href="tel:${escapeHtml(phoneDisplay.replace(/[^\d+]/g, ''))}">${escapeHtml(phoneDisplay)}</a>
      </div>
    `);
  }
  if (tgHandle) {
    contactRows.push(`
      <div class="contact-row">
        <span class="c-label">Telegram</span>
        <a class="c-val" href="https://t.me/${escapeHtml(tgHandle)}" target="_blank" rel="noopener">@${escapeHtml(tgHandle)}</a>
      </div>
    `);
  }
  if (viberDigits) {
    contactRows.push(`
      <div class="contact-row">
        <span class="c-label">Viber</span>
        <span class="c-val">${escapeHtml(contacts.viber || phoneDisplay)}</span>
      </div>
    `);
  }

  const backCoverHtml = `
    <section class="page back-page">
      <div class="page-head">
        <span class="ph-brand">BRAXTON.OPT • LOOKBOOK</span>
        <span class="ph-cat">УМОВИ ТА КОНТАКТИ</span>
        <span class="ph-num">${padPage(totalPages)} / ${padPage(totalPages)}</span>
      </div>

      <div class="back-center">
        <div class="back-brand">BRAXTON<span class="brand-dot">.OPT</span></div>
        <p class="back-lead">Чоловіче шкіряне взуття оптом напряму від виробника</p>

        <div class="terms-grid">
          <div class="term-box">
            <div class="term-num">01</div>
            <div class="term-title">Пошив під замовлення</div>
            <div class="term-text">${escapeHtml(
              contacts.wholesaleNotice || 'Виготовлення партії 1–2 тижні. Контроль якості на кожному етапі.'
            )}</div>
          </div>
          <div class="term-box">
            <div class="term-num">02</div>
            <div class="term-title">Розмірний ряд 39–46</div>
            <div class="term-text">Повна чоловіча сітка розмірів. Заміри устілок по кожній колодці доступні на сайті.</div>
          </div>
          <div class="term-box">
            <div class="term-num">03</div>
            <div class="term-title">Доставка по Україні</div>
            <div class="term-text">Відправка Новою Поштою напряму з виробництва. Оперативний супровід менеджера.</div>
          </div>
        </div>

        <div class="back-contact-card">
          <div class="back-contacts-col">
            <div class="bc-eyebrow">ЗВ’ЯЗОК З МЕНЕДЖЕРОМ</div>
            <div class="bc-title">Оформити оптове замовлення</div>
            <div class="contact-list">
              ${
                contactRows.length > 0
                  ? contactRows.join('')
                  : `<div class="contact-row"><span class="c-label">Каталог</span><a class="c-val" href="${escapeHtml(cleanBaseUrl)}">${escapeHtml(displayHost)}</a></div>`
              }
            </div>
          </div>

          <div class="back-qr-col">
            <div class="qr-frame">${qrSvg}</div>
            <div class="qr-caption">Відскануйте камерою,<br/>щоб відкрити онлайн-каталог</div>
            <a class="qr-url" href="${escapeHtml(cleanBaseUrl)}" target="_blank" rel="noopener">${escapeHtml(displayHost)}</a>
          </div>
        </div>
      </div>

      <div class="cover-footer">
        <span>Сформовано ${dateStr}${effectiveShowPrices ? ` • Курс ${rate.toFixed(2)} грн/$${markupPercent > 0 ? ` • +${markupPercent}%` : ''}` : ' • Вітринна версія (без цін)'}</span>
        <span>BRAXTON.OPT © ${year}</span>
      </div>
    </section>
  `;

  const html = `<!doctype html>
<html lang="uk">
<head>
  <meta charset="UTF-8" />
  <title>BRAXTON.OPT — Lookbook ${year}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; padding: 20px; background: #f4f4f5; color: #09090b; }

    .toolbar {
      position: sticky; top: 12px; z-index: 60;
      max-width: 210mm; margin: 0 auto 18px;
      background: #ffffff; border: 1px solid #e4e4e7; border-radius: 14px;
      padding: 12px 16px; box-shadow: 0 8px 24px rgba(0,0,0,0.06);
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
    }
    .status { font-size: 13px; font-weight: 600; color: #3f3f46; }
    .btn {
      background: #09090b; color: #fff; border: none; padding: 10px 20px;
      border-radius: 10px; font-weight: 700; cursor: pointer; font-size: 13px;
    }
    .btn:disabled { background: #a1a1aa; cursor: wait; }

    .page {
      width: 190mm;
      height: 276mm;
      margin: 0 auto 18px;
      background: #ffffff;
      padding: 8mm;
      box-shadow: 0 4px 24px rgba(0,0,0,0.07);
      border-radius: 4px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .page-break { break-after: page; page-break-after: always; }
    .muted { color: #71717a; }

    /* Cover */
    .cover-page { justify-content: space-between; }
    .cover-top {
      display: flex; justify-content: space-between; align-items: flex-start;
      border-bottom: 1.5px solid #09090b; padding-bottom: 10px;
    }
    .brand-mark { font-size: 22px; font-weight: 900; letter-spacing: -0.04em; color: #09090b; }
    .brand-dot { color: #059669; }
    .cover-meta { text-align: right; font-size: 10px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; line-height: 1.5; }

    .cover-hero { padding: 18px 0 14px; }
    .cover-eyebrow { font-size: 10px; font-weight: 700; letter-spacing: 0.18em; color: #71717a; text-transform: uppercase; margin-bottom: 8px; }
    .cover-title {
      margin: 0; font-size: 42px; font-weight: 900; letter-spacing: -0.04em; line-height: 0.98;
      text-transform: uppercase; color: #09090b;
    }
    .cover-stats {
      margin-top: 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
      font-size: 11px; font-weight: 600; color: #52525b;
    }
    .cover-stats .dot { color: #d4d4d8; }

    .cover-grid {
      flex: 1;
      display: grid;
      grid-template-columns: 1fr 1fr;
      grid-template-rows: 1fr 1fr;
      gap: 10px;
      margin: 8px 0 14px;
      min-height: 0;
    }
    .cover-grid.count-1 { grid-template-columns: 1fr; grid-template-rows: 1fr; }
    .cover-grid.count-2 { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr; }
    .cover-card {
      border: 1px solid #e4e4e7; border-radius: 12px; overflow: hidden;
      display: flex; flex-direction: column; background: #fff; min-height: 0;
    }
    .cover-img-box {
      flex: 1; min-height: 0; background: #fff;
      display: flex; align-items: center; justify-content: center; padding: 8px;
    }
    .cover-img-box img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
    .cover-caption {
      border-top: 1px solid #f4f4f5; padding: 7px 10px;
      display: flex; justify-content: space-between; align-items: baseline; gap: 8px;
    }
    .cover-model { font-size: 13px; font-weight: 900; letter-spacing: -0.02em; }
    .cover-cat { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #71717a; }
    .cover-empty { flex: 1; display: flex; align-items: center; justify-content: center; color: #a1a1aa; font-size: 14px; }

    .cover-footer {
      border-top: 1px solid #e4e4e7; padding-top: 9px;
      display: flex; justify-content: space-between; align-items: center;
      font-size: 9px; font-weight: 700; letter-spacing: 0.08em; color: #71717a; text-transform: uppercase;
    }

    /* Page header */
    .page-head {
      display: flex; justify-content: space-between; align-items: center;
      border-bottom: 1px solid #e4e4e7; padding-bottom: 7px; margin-bottom: 10px;
      font-size: 9px; font-weight: 700; letter-spacing: 0.1em; color: #71717a;
    }
    .ph-brand { color: #09090b; }
    .ph-num { font-variant-numeric: tabular-nums; }

    /* Model cards (2 per page) */
    .models-stack {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-height: 0;
    }
    .lb-item {
      height: 121mm;
      border: 1px solid #e4e4e7;
      border-radius: 14px;
      padding: 12px;
      display: flex;
      gap: 14px;
      background: #ffffff;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .lb-media {
      width: 54%;
      display: flex;
      flex-direction: column;
      gap: 7px;
      min-height: 0;
    }
    .lb-main-img {
      flex: 1;
      min-height: 0;
      background: #ffffff;
      border: 1px solid #f4f4f5;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 6px;
      overflow: hidden;
    }
    .lb-main-img img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
    .no-img { font-size: 11px; color: #a1a1aa; }

    .lb-thumbs {
      height: 25mm;
      display: grid;
      gap: 6px;
      flex-shrink: 0;
    }
    .lb-thumbs.cols-1 { grid-template-columns: 1fr 1fr 1fr; }
    .lb-thumbs.cols-2 { grid-template-columns: 1fr 1fr; }
    .lb-thumbs.cols-3 { grid-template-columns: 1fr 1fr 1fr; }
    .lb-thumb {
      background: #ffffff;
      border: 1px solid #f4f4f5;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 3px;
      overflow: hidden;
    }
    .lb-thumb img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }

    .lb-body {
      width: 46%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 0;
      padding: 2px 0;
    }
    .lb-top-meta {
      display: flex; align-items: center; flex-wrap: wrap; gap: 6px;
      font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #71717a;
    }
    .lb-num { color: #09090b; font-variant-numeric: tabular-nums; }
    .lb-badge {
      padding: 2px 6px; border-radius: 999px; font-size: 8px; font-weight: 800; letter-spacing: 0.08em;
      background: #09090b; color: #fff;
    }
    .lb-badge.badge-hit { background: #f59e0b; color: #fff; }
    .lb-badge.badge-new { background: #059669; color: #fff; }
    .lb-badge.badge-sale { background: #dc2626; color: #fff; }

    .lb-name {
      margin: 5px 0 6px;
      font-size: 24px;
      font-weight: 900;
      letter-spacing: -0.03em;
      line-height: 1.05;
      color: #09090b;
      word-break: break-word;
    }

    .lb-price-block {
      display: flex; align-items: baseline; gap: 8px;
      margin-bottom: 10px;
      padding-bottom: 8px;
      border-bottom: 1px solid #f4f4f5;
    }
    .lb-price-usd { font-size: 22px; font-weight: 900; letter-spacing: -0.03em; color: #09090b; font-variant-numeric: tabular-nums; }
    .lb-price-uah { font-size: 11px; font-weight: 600; color: #71717a; font-variant-numeric: tabular-nums; }
    .lb-price-ask {
      font-size: 10px; font-weight: 700; color: #92400e; background: #fef3c7;
      border: 1px solid #fde68a; padding: 3px 8px; border-radius: 999px;
    }

    .lb-specs { margin-top: 4px; }
    .spec-row {
      display: flex; justify-content: space-between; align-items: baseline; gap: 8px;
      padding: 4px 0;
      border-bottom: 1px solid #f4f4f5;
      font-size: 10.5px;
    }
    .spec-row:last-child { border-bottom: none; }
    .spec-k { color: #71717a; font-weight: 500; flex-shrink: 0; }
    .spec-v { color: #09090b; font-weight: 700; text-align: right; }

    .lb-desc {
      margin: 7px 0 0;
      font-size: 10px;
      line-height: 1.45;
      color: #52525b;
    }

    .lb-bottom { margin-top: 8px; }
    .lb-sizes-head {
      display: flex; justify-content: space-between; align-items: center;
      font-size: 8.5px; font-weight: 800; letter-spacing: 0.1em; color: #71717a;
      margin-bottom: 5px;
    }
    .lb-sizes { display: flex; flex-wrap: wrap; gap: 4px; }
    .size-pill {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 24px; height: 22px; padding: 0 5px;
      border: 1px solid #d4d4d8; border-radius: 6px;
      font-size: 10px; font-weight: 800; color: #09090b;
      font-variant-numeric: tabular-nums;
    }
    .lb-link {
      display: inline-block;
      margin-top: 8px;
      font-size: 9.5px;
      font-weight: 700;
      color: #09090b;
      text-decoration: none;
      border-bottom: 1px solid #d4d4d8;
      padding-bottom: 1px;
    }

    /* Back Cover */
    .back-page { justify-content: space-between; }
    .back-center { flex: 1; display: flex; flex-direction: column; justify-content: center; padding: 10px 0; }
    .back-brand { font-size: 34px; font-weight: 900; letter-spacing: -0.04em; color: #09090b; }
    .back-lead { margin: 8px 0 26px; font-size: 14px; color: #52525b; font-weight: 500; }

    .terms-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 24px; }
    .term-box { border: 1px solid #e4e4e7; border-radius: 12px; padding: 14px; background: #fafafa; }
    .term-num { font-size: 10px; font-weight: 800; letter-spacing: 0.12em; color: #059669; margin-bottom: 6px; }
    .term-title { font-size: 13px; font-weight: 800; color: #09090b; margin-bottom: 5px; }
    .term-text { font-size: 10.5px; line-height: 1.5; color: #52525b; }

    .back-contact-card {
      border: 1.5px solid #09090b; border-radius: 16px; padding: 20px 22px;
      display: flex; justify-content: space-between; align-items: center; gap: 20px;
      background: #ffffff;
    }
    .back-contacts-col { flex: 1; }
    .bc-eyebrow { font-size: 9px; font-weight: 800; letter-spacing: 0.14em; color: #71717a; margin-bottom: 4px; }
    .bc-title { font-size: 20px; font-weight: 900; letter-spacing: -0.02em; margin-bottom: 14px; }
    .contact-list { display: flex; flex-direction: column; gap: 8px; }
    .contact-row {
      display: flex; align-items: baseline; gap: 12px;
      padding-bottom: 7px; border-bottom: 1px solid #f4f4f5; font-size: 12.5px;
    }
    .contact-row:last-child { border-bottom: none; padding-bottom: 0; }
    .c-label { width: 72px; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #71717a; }
    .c-val { font-weight: 800; color: #09090b; text-decoration: none; }

    .back-qr-col { text-align: center; flex-shrink: 0; }
    .qr-frame {
      display: inline-flex; padding: 8px; border: 1px solid #e4e4e7; border-radius: 12px; background: #fff;
    }
    .qr-caption { margin-top: 8px; font-size: 9.5px; color: #52525b; line-height: 1.35; }
    .qr-url { display: inline-block; margin-top: 4px; font-size: 10px; font-weight: 800; color: #09090b; text-decoration: none; }

    @media print {
      body { padding: 0; background: #ffffff; }
      .toolbar { display: none !important; }
      .page {
        width: auto;
        height: 276mm;
        margin: 0;
        padding: 0;
        box-shadow: none;
        border-radius: 0;
      }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div>
      <div id="pdf-status" class="status">Підготовка фото лукбуку...</div>
      <div style="font-size:11px;color:#b45309;margin-top:3px;font-weight:600;">
        У вікні друку оберіть: <strong>Save as PDF / Зберегти як PDF</strong> (не Microsoft Print to PDF!)
      </div>
    </div>
    <button id="print-btn" class="btn" onclick="window.print()" disabled>
      Готуємо Lookbook PDF...
    </button>
  </div>

  ${coverHtml}
  ${modelPagesHtml}
  ${backCoverHtml}

  <script>
    (function() {
      var imgs = Array.prototype.slice.call(document.querySelectorAll('img.lb-img'));
      var btn = document.getElementById('print-btn');
      var statusEl = document.getElementById('pdf-status');
      var total = imgs.length;
      if (!total) {
        if (btn) { btn.disabled = false; btn.textContent = 'Зберегти Lookbook PDF'; }
        if (statusEl) statusEl.textContent = 'Lookbook готовий до збереження PDF';
        return;
      }

      var done = 0;
      function updateStatus() {
        if (statusEl) {
          statusEl.textContent = done < total
            ? 'Оптимізуємо фото для Lookbook PDF: ' + done + ' / ' + total + '...'
            : 'Готово! Всі ' + total + ' фото оптимізовано — можна зберігати Lookbook PDF.';
        }
        if (done >= total && btn) {
          btn.disabled = false;
          btn.textContent = 'Зберегти Lookbook PDF';
        }
      }

      function compressOne(imgEl) {
        return new Promise(function(resolve) {
          var src = imgEl.getAttribute('data-src');
          var maxDim = parseInt(imgEl.getAttribute('data-max') || '640', 10);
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
          }, 8000);

          var loader = new Image();
          loader.crossOrigin = 'anonymous';
          loader.onload = function() {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            try {
              var nw = loader.naturalWidth || maxDim;
              var nh = loader.naturalHeight || maxDim;
              var scale = Math.min(1, maxDim / Math.max(nw, nh));
              var w = Math.max(1, Math.round(nw * scale));
              var h = Math.max(1, Math.round(nh * scale));
              var canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              var ctx = canvas.getContext('2d');
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, w, h);
              ctx.drawImage(loader, 0, 0, w, h);
              var quality = maxDim >= 480 ? 0.78 : 0.70;
              imgEl.src = canvas.toDataURL('image/jpeg', quality);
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
        var BATCH = 10;
        for (var i = 0; i < imgs.length; i += BATCH) {
          await Promise.all(imgs.slice(i, i + BATCH).map(compressOne));
        }
      }
      runBatches();
    })();
  </script>
</body>
</html>`;

  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}
