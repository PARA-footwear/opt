/**
 * Cloudflare Worker: безпечний проксі для Telegram-сповіщень BRAXTON.OPT
 *
 * Як розгорнути за 2 хвилини (безкоштовно):
 * 1. Перейдіть на https://dash.cloudflare.com -> Workers & Pages -> Create Worker.
 * 2. Вставте цей код і натисніть Deploy.
 * 3. У налаштуваннях воркера (Settings -> Variables and Secrets) додайте 2 секрети:
 *    - TELEGRAM_BOT_TOKEN (новий токен від @BotFather)
 *    - TELEGRAM_CHAT_ID   (ваш Telegram chat_id)
 * 4. Скопіюйте URL воркера (наприклад, https://braxton-tg.yourname.workers.dev)
 *    і вставте його в Адмін-панель -> Налаштування -> Telegram Webhook URL.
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
      const { text, parse_mode = 'Markdown' } = await request.json();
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
