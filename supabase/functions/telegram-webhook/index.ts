// Supabase Edge Function: telegram-webhook
// Menerima balasan langsung dari Teknisi di Group Telegram (reply pesan Bot):
// 1. Menyimpan balasan teks/media ke public.ticket_logs + menyalakan lonceng notifikasi.
// 2. Jika tiket sedang menunggu Valins Akhir (REQUESTED / MISMATCH) dan teknisi membalas dengan FOTO,
//    otomatis unduh foto -> simpan ke Drive -> OCR via Gemini -> cocokkan ID VALINS -> reply hasil ke Group.
//
// PENTING SAAT DEPLOY:
//   Nonaktifkan "Verify JWT with legacy secret" (CLI: --no-verify-jwt).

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
  document?: { file_id: string; file_name?: string; mime_type?: string };
  reply_to_message?: {
    message_id: number;
    from?: TgUser;
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function sendTelegramReply(
  botToken: string,
  chatId: string,
  replyToId: number,
  text: string,
): Promise<number | null> {
  try {
    const resp = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        reply_to_message_id: replyToId,
        text,
      }),
    });
    const json = (await resp.json().catch(() => ({}))) as { result?: { message_id?: number } };
    return json.result?.message_id ?? null;
  } catch {
    return null;
  }
}

async function extractValinsWithGemini(
  base64: string,
  mimeType: string,
  apiKey: string,
): Promise<{ valins_id: string | null; onu_status: string | null; raw_text: string }> {
  const model = getEnv('GEMINI_OCR_MODEL') || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt =
    'You are a strict OCR engine. Transcribe the exact text visible in this Valins Apps screenshot. ' +
    'DO NOT guess or invent numbers. Return ONLY valid JSON with keys: ' +
    '{"full_text":"exact verbatim text inside the Info popup","valins_id":"exact digits immediately after Valins ID: or null","onu_status":"ONLINE or OFFLINE or null"}.';

  const cleanBase64 = base64.includes('base64,') ? base64.split('base64,').pop() || '' : base64;

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType || 'image/jpeg', data: cleanBase64 } },
          ],
        },
      ],
      generationConfig: { temperature: 0, responseMimeType: 'application/json' },
    }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const rawText = String(data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()) as Record<
      string,
      unknown
    >;
  } catch {
    parsed = { full_text: rawText };
  }
  const fullText = String(parsed.full_text || rawText || '');
  const regexMatch = fullText.match(/valins\s*id\s*[:#-]?\s*(\d{4,20})/i);
  const jsonId = parsed.valins_id ? String(parsed.valins_id).replace(/\D/g, '') : '';
  const finalId = (regexMatch ? regexMatch[1] : '') || jsonId;
  const onuMatch = fullText.match(/\b(ONLINE|OFFLINE)\b/i);
  const onuStatus =
    (onuMatch ? onuMatch[1].toUpperCase() : null) ||
    (parsed.onu_status ? String(parsed.onu_status).trim().toUpperCase() : null);

  return {
    valins_id: finalId || null,
    onu_status: onuStatus,
    raw_text: rawText.slice(0, 600),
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
  if (!msg || !msg.reply_to_message || msg.from?.is_bot) {
    return new Response('OK', { status: 200 });
  }

  const chatId = String(msg.chat.id);
  const replyToId = Number(msg.reply_to_message.message_id);

  const sbAdmin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Cari tiket induk
  let ticket: Record<string, unknown> | null = null;
  const { data: directTicket } = await sbAdmin
    .from('dispatch_tickets')
    .select('*')
    .eq('telegram_chat_id', chatId)
    .eq('telegram_message_id', replyToId)
    .maybeSingle();

  if (directTicket) {
    ticket = directTicket as Record<string, unknown>;
  } else {
    const { data: logMatch } = await sbAdmin
      .from('ticket_logs')
      .select('ticket_id')
      .eq('telegram_chat_id', chatId)
      .eq('telegram_message_id', replyToId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (logMatch?.ticket_id) {
      const { data: parentTk } = await sbAdmin
        .from('dispatch_tickets')
        .select('*')
        .eq('id', logMatch.ticket_id)
        .maybeSingle();
      if (parentTk) ticket = parentTk as Record<string, unknown>;
    }
  }

  if (!ticket || !ticket.id) {
    return new Response('OK', { status: 200 });
  }

  const ticketId = String(ticket.id);
  const ticketNo = String(ticket.ticket_no || '');
  const scNormalized = String(ticket.sc_normalized || '');
  const serviceArea = String(ticket.service_area || 'UMUM');
  const ticketType = String(ticket.ticket_type || 'AKTIVASI');
  const valinsStatus = String(ticket.valins_final_status || 'NONE');
  const currentUnread = Array.isArray(ticket.unread_for_roles)
    ? (ticket.unread_for_roles as string[])
    : [];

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

  // 2. Jika tiket sedang menunggu Valins Akhir & teknisi membalas dengan FOTO -> OCR via Gemini
  const botToken = getEnv('TELEGRAM_BOT_TOKEN');
  const geminiKey = getEnv('GEMINI_API_KEY');
  const gasUrl = getEnv('GAS_DRIVE_URL') || getEnv('GAS_DRIVE_BRIDGE_URL');
  const gasSecret = getEnv('GAS_DRIVE_SECRET') || getEnv('GAS_DRIVE_BRIDGE_SECRET');

  if (
    hasPhoto &&
    botToken &&
    geminiKey &&
    (valinsStatus === 'REQUESTED' || valinsStatus === 'MISMATCH')
  ) {
    try {
      const { data: actSub } = await sbAdmin
        .from('activation_submissions')
        .select('id_valins')
        .eq('ticket_id', ticketId)
        .maybeSingle();

      const expectedValins = String(actSub?.id_valins || '').replace(/\D/g, '');
      const largestPhoto = msg.photo![msg.photo!.length - 1];

      if (expectedValins && largestPhoto?.file_id) {
        const gfRes = await fetch(
          `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(largestPhoto.file_id)}`,
        );
        const gfJson = (await gfRes.json()) as { result?: { file_path?: string } };
        const filePath = gfJson.result?.file_path;

        if (filePath) {
          const imgRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`);
          const bytes = new Uint8Array(await imgRes.arrayBuffer());
          const base64 = uint8ToBase64(bytes);

          // Simpan foto ke Google Drive (jika bridge aktif)
          if (gasUrl && gasSecret) {
            try {
              const upResp = await fetch(gasUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  secret: gasSecret,
                  action: 'upload',
                  base64,
                  mime_type: 'image/jpeg',
                  file_name: `valins_akhir_tg_${scNormalized}.jpg`,
                  service_area: serviceArea,
                  ticket_no: ticketNo,
                  sc_normalized: scNormalized,
                }),
                redirect: 'follow',
              });
              const upJson = (await upResp.json().catch(() => ({}))) as Record<string, unknown>;
              if (upJson.ok && upJson.drive_file_id) {
                await sbAdmin.from('ticket_evidences').insert({
                  ticket_id: ticketId,
                  sc_normalized: scNormalized,
                  evidence_key: 'valins_akhir',
                  evidence_label: 'Eviden Valins Akhir (Telegram)',
                  media_type: 'image',
                  drive_file_id: String(upJson.drive_file_id),
                  drive_url: String(upJson.drive_url || ''),
                  preview_url: String(upJson.preview_url || ''),
                  mime_type: 'image/jpeg',
                  file_size_bytes: bytes.length,
                });
              }
            } catch {
              // non-blocking
            }
          }

          const ocr = await extractValinsWithGemini(base64, 'image/jpeg', geminiKey);
          const matched = Boolean(ocr.valins_id && ocr.valins_id === expectedValins);
          const nowIso = new Date().toISOString();
          const nextStatus = matched ? 'VERIFIED' : 'MISMATCH';

          const replyMsg = matched
            ? `✅ Valins Akhir COCOK (ID: ${ocr.valins_id}${ocr.onu_status ? ` • ${ocr.onu_status}` : ''}) untuk ${ticketNo} / ${scNormalized}. Silakan HD lanjutkan proses PS.`
            : `❌ Valins Akhir TIDAK COCOK untuk ${ticketNo} / ${scNormalized} (Terbaca OCR: ${ocr.valins_id || 'Tidak terbaca'}, Seharusnya: ${expectedValins}). Mohon kirim ulang screenshot Valins Akhir yang sesuai.`;

          const sentId = await sendTelegramReply(botToken, chatId, msg.message_id, replyMsg);

          const nextUnread = matched
            ? Array.from(new Set([...currentUnread.filter((r) => r !== 'teknisi'), 'helpdesk', 'admin']))
            : Array.from(new Set([...currentUnread, 'teknisi', 'helpdesk']));

          await sbAdmin
            .from('dispatch_tickets')
            .update({
              valins_final_status: nextStatus,
              valins_final_ocr_id: ocr.valins_id,
              valins_final_ocr_status: ocr.onu_status,
              valins_final_ocr_raw: ocr.raw_text,
              valins_final_verified_at: matched ? nowIso : null,
              unread_for_roles: nextUnread,
              last_activity_at: nowIso,
              updated_at: nowIso,
            })
            .eq('id', ticketId);

          await sbAdmin.from('ticket_logs').insert({
            ticket_id: ticketId,
            sc_normalized: scNormalized,
            action_type: matched ? 'VALINS_FINAL_VERIFIED' : 'VALINS_FINAL_MISMATCH',
            actor_user_id: null,
            actor_name: 'KAWAL OCR Bot',
            actor_role: 'system',
            source_channel: 'SYSTEM',
            message: replyMsg,
            metadata: {
              ocr_valins_id: ocr.valins_id,
              expected_valins_id: expectedValins,
              onu_status: ocr.onu_status,
            },
            telegram_chat_id: chatId,
            telegram_message_id: sentId,
            telegram_reply_to_id: msg.message_id,
          });

          return new Response('OK', { status: 200 });
        }
      }
    } catch {
      // fallback ke alur balasan biasa di bawah
    }
  }

  // 3. Alur normal: nyalakan lonceng notifikasi di web KAWAL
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
