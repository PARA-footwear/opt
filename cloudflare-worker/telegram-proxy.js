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

    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers: corsHeaders });
    }

    try {
      const body = await request.json();
      const { photoBase64, caption, text, parse_mode = 'Markdown' } = body;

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

      const tgRes = await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: env.TELEGRAM_CHAT_ID,
            text,
            parse_mode,
          }),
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
