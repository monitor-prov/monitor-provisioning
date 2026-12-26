// Supabase Edge Function: telegram-webhook
// Mode: ONE-WAY MIRRORING (Web KAWAL -> Telegram Group).
// Balasan dari anggota Group Telegram sengaja diabaikan (return 200 OK)
// agar percakapan & transaksi hanya bersumber dari Web KAWAL dan bebas dari salah reply.

function getEnv(key: string): string {
  return (Deno.env.get(key) || '').trim();
}

Deno.serve((req: Request) => {
  if (req.method !== 'POST') {
    return new Response('OK', { status: 200 });
  }

  const webhookSecret = getEnv('TELEGRAM_WEBHOOK_SECRET');
  if (webhookSecret) {
    const incomingSecret = (req.headers.get('x-telegram-bot-api-secret-token') || '').trim();
    if (incomingSecret !== webhookSecret) {
      return new Response('Forbidden', { status: 403 });
    }
  }

  // Abaikan seluruh pesan/reply masuk dari Group Telegram
  return new Response('OK', { status: 200 });
});
