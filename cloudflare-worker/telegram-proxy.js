/**
 * Cloudflare Worker: безпечний проксі для Telegram-сповіщень BRAXTON.OPT
 * Підтримує як текстові сповіщення (sendMessage), так і фото зведеної таблиці замовлення (sendPhoto).
 *
 * Як оновити в Cloudflare:
 * 1. Відкрийте ваш воркер -> Edit code.
 * 2. Замініть увесь код на цей і натисніть Deploy.
 * 3. Секрети TELEGRAM_BOT_TOKEN та TELEGRAM_CHAT_ID вже збережені, чіпати їх не потрібно.
 */

export default {
  async fetch(request, env) {
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // Viber deep-link redirect helper (Telegram inline buttons require https:// URLs)
    const reqUrl = new URL(request.url);
    if (request.method === 'GET' && reqUrl.pathname === '/viber') {
      const digits = (reqUrl.searchParams.get('phone') || '').replace(/\D/g, '');
      if (!digits) {
        return new Response('Missing phone parameter', { status: 400 });
      }
      const viberUrl = `viber://chat?number=%2B${digits}`;
      const html = `<!doctype html>
<html lang="uk">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Відкрити чат у Viber</title>
  <meta http-equiv="refresh" content="0;url=${viberUrl}" />
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #f8fafc; color: #111827; text-align: center; padding: 20px; }
    .card { background: #fff; padding: 28px 24px; border-radius: 20px; box-shadow: 0 8px 30px rgba(0,0,0,0.06); max-width: 340px; width: 100%; }
    a { display: inline-block; margin-top: 16px; padding: 12px 24px; background: #7360F2; color: #fff; text-decoration: none; border-radius: 12px; font-weight: 700; }
  </style>
</head>
<body>
  <div class="card">
    <h2 style="margin:0 0 8px;">Перехід у Viber…</h2>
    <p style="margin:0;color:#6b7280;font-size:14px;">Номер: +${digits}</p>
    <a href="${viberUrl}">Відкрити Viber</a>
  </div>
  <script>window.location.href = ${JSON.stringify(viberUrl)};</script>
</body>
</html>`;
      return new Response(html, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers: corsHeaders });
    }

    try {
      const body = await request.json();
      const { photoBase64, caption, text, parse_mode = 'Markdown', reply_markup } = body;

      // 1. Send order size-matrix image via sendPhoto
      if (photoBase64 && typeof photoBase64 === 'string') {
        const binaryStr = atob(photoBase64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }

        const form = new FormData();
        form.append('chat_id', env.TELEGRAM_CHAT_ID);
        form.append('photo', new Blob([bytes], { type: 'image/png' }), 'order-table.png');
        if (caption && typeof caption === 'string') {
          form.append('caption', caption.slice(0, 1024));
          form.append('parse_mode', parse_mode);
        }
        if (reply_markup && typeof reply_markup === 'object') {
          form.append('reply_markup', JSON.stringify(reply_markup));
        }

        const tgRes = await fetch(
          `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendPhoto`,
          { method: 'POST', body: form }
        );
        const data = await tgRes.json();
        return new Response(JSON.stringify({ ok: tgRes.ok, result: data }), {
          status: tgRes.ok ? 200 : 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      // 2. Fallback / standard text message via sendMessage
      if (!text || typeof text !== 'string' || text.length > 4096) {
        return new Response(JSON.stringify({ error: 'Invalid text' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const payload = {
        chat_id: env.TELEGRAM_CHAT_ID,
        text,
        parse_mode,
      };
      if (reply_markup && typeof reply_markup === 'object') {
        payload.reply_markup = reply_markup;
      }

      const tgRes = await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );

      const data = await tgRes.json();
      return new Response(JSON.stringify({ ok: tgRes.ok, result: data }), {
        status: tgRes.ok ? 200 : 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: 'Bad Request' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  },
};
