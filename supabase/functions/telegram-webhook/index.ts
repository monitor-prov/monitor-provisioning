// Supabase Edge Function: telegram-webhook
// Menerima balasan langsung dari Teknisi di Group Telegram (reply pesan Bot)
// dan menyimpannya ke public.ticket_logs + menyalakan notifikasi lonceng di web KAWAL.
//
// PENTING SAAT DEPLOY:
//   Nonaktifkan "Verify JWT with legacy secret" (CLI: --no-verify-jwt)
//   karena Telegram server tidak mengirim Supabase JWT. Keamanan diverifikasi
//   menggunakan header X-Telegram-Bot-Api-Secret-Token == TELEGRAM_WEBHOOK_SECRET.

import { createClient } from 'npm:@supabase/supabase-js@2';

function getEnv(key: string): string {
  return (Deno.env.get(key) || '').trim();
}

interface TgUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TgMessage {
  message_id: number;
  chat: { id: number; title?: string; type?: string };
  from?: TgUser;
  text?: string;
  caption?: string;
  photo?: { file_id: string }[];
  video?: { file_id: string };
  document?: { file_id: string; file_name?: string };
  reply_to_message?: {
    message_id: number;
    from?: TgUser;
  };
}

Deno.serve(async (req: Request) => {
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

  const supabaseUrl = getEnv('SUPABASE_URL');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return new Response('Server misconfigured', { status: 500 });
  }

  let update: { message?: TgMessage };
  try {
    update = (await req.json()) as { message?: TgMessage };
  } catch {
    return new Response('OK', { status: 200 });
  }

  const msg = update?.message;
  // Hanya proses balasan (reply) dari manusia di dalam group
  if (!msg || !msg.reply_to_message || msg.from?.is_bot) {
    return new Response('OK', { status: 200 });
  }

  const chatId = String(msg.chat.id);
  const replyToId = Number(msg.reply_to_message.message_id);

  const sbAdmin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Cari tiket yang cocok berdasarkan pesan awal di dispatch_tickets
  let ticketId: string | null = null;
  let scNormalized = '';
  let ticketType = 'AKTIVASI';
  let currentUnread: string[] = [];

  const { data: directTicket } = await sbAdmin
    .from('dispatch_tickets')
    .select('id, sc_normalized, ticket_type, unread_for_roles')
    .eq('telegram_chat_id', chatId)
    .eq('telegram_message_id', replyToId)
    .maybeSingle();

  if (directTicket) {
    ticketId = String(directTicket.id);
    scNormalized = String(directTicket.sc_normalized);
    ticketType = String(directTicket.ticket_type || 'AKTIVASI');
    currentUnread = Array.isArray(directTicket.unread_for_roles)
      ? directTicket.unread_for_roles
      : [];
  } else {
    // 2. Fallback: cari di ticket_logs (jika teknisi me-reply pesan lanjutan dari HD)
    const { data: logMatch } = await sbAdmin
      .from('ticket_logs')
      .select('ticket_id, sc_normalized')
      .eq('telegram_chat_id', chatId)
      .eq('telegram_message_id', replyToId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (logMatch?.ticket_id) {
      const { data: parentTk } = await sbAdmin
        .from('dispatch_tickets')
        .select('id, sc_normalized, ticket_type, unread_for_roles')
        .eq('id', logMatch.ticket_id)
        .maybeSingle();

      if (parentTk) {
        ticketId = String(parentTk.id);
        scNormalized = String(parentTk.sc_normalized);
        ticketType = String(parentTk.ticket_type || 'AKTIVASI');
        currentUnread = Array.isArray(parentTk.unread_for_roles)
          ? parentTk.unread_for_roles
          : [];
      }
    }
  }

  if (!ticketId) {
    // Bukan reply ke pesan tiket KAWAL — abaikan dengan 200 OK agar Telegram tidak retry
    return new Response('OK', { status: 200 });
  }

  const fullNameParts = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim();
  const senderLabel = msg.from?.username
    ? `${fullNameParts || msg.from.username} (@${msg.from.username})`
    : fullNameParts || `Telegram User #${msg.from?.id || 0}`;

  const rawText = (msg.text || msg.caption || '').trim();
  const hasPhoto = Array.isArray(msg.photo) && msg.photo.length > 0;
  const hasVideo = Boolean(msg.video);
  const hasDoc = Boolean(msg.document);

  let finalMessage = rawText;
  if (!finalMessage) {
    if (hasPhoto) finalMessage = '[Mengirim foto balasan di Group Telegram]';
    else if (hasVideo) finalMessage = '[Mengirim video balasan di Group Telegram]';
    else if (hasDoc) finalMessage = `[Mengirim file: ${msg.document?.file_name || 'dokumen'}]`;
    else finalMessage = '[Balasan dari Group Telegram]';
  } else if (hasPhoto || hasVideo) {
    finalMessage = `${finalMessage} ${hasPhoto ? '[+Foto]' : '[+Video]'}`;
  }

  await sbAdmin.from('ticket_logs').insert({
    ticket_id: ticketId,
    sc_normalized: scNormalized,
    action_type: 'TECH_REPLY',
    actor_user_id: null,
    actor_name: senderLabel,
    actor_role: 'teknisi',
    source_channel: 'TELEGRAM',
    message: finalMessage,
    metadata: {
      telegram_user_id: msg.from?.id || null,
      telegram_username: msg.from?.username || null,
      has_photo: hasPhoto,
      has_video: hasVideo,
    },
    telegram_chat_id: chatId,
    telegram_message_id: msg.message_id,
    telegram_reply_to_id: replyToId,
  });

  // Nyalakan lonceng notifikasi di web KAWAL untuk role penerima yang relevan
  const targetRoles =
    ticketType === 'KENDALA' ? ['service_area', 'admin'] : ['helpdesk', 'admin'];
  const nextUnread = Array.from(new Set([...currentUnread, ...targetRoles]));

  await sbAdmin
    .from('dispatch_tickets')
    .update({
      unread_for_roles: nextUnread,
      last_activity_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', ticketId);

  return new Response('OK', { status: 200 });
});
