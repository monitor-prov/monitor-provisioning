// Supabase Edge Function: telegram-dispatch
// Menangani:
// - Admin diagnostics: get_bot_info, setup_webhook, test_group, test_drive
// - Upload eviden foto/video ke Google Drive (via GAS Bridge)
// - Kirim MediaGroup + Caption REQ AKTIVASI / KENDALA ke Group Telegram per SA
// - Kirim Reply 2 arah (HD Pickup, Chat HD -> Group, Notifikasi PS anti-dobel)
//
// Required Supabase Secrets:
//   TELEGRAM_BOT_TOKEN       -> Token bot Telegram
//   TELEGRAM_WEBHOOK_SECRET  -> Secret acak untuk verifikasi webhook (opsional tapi disarankan)
//   GAS_DRIVE_URL            -> URL Web App GAS Google Drive (.../exec)
//   GAS_DRIVE_SECRET         -> Harus sama dengan BRIDGE_SECRET di kawal_drive_bridge.gs
//   KAWAL_INTERNAL_SECRET    -> Opsional, untuk pemanggilan otomatis dari script Python / trigger
//   (SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY otomatis disediakan oleh Supabase)

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-internal-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MAX_TELEGRAM_CAPTION = 1024;
const MAX_MEDIA_GROUP_ITEMS = 10;

function jsonResp(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function getEnv(key: string): string {
  return (Deno.env.get(key) || '').trim();
}

async function callTelegramJson(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok || data.ok !== true) {
    const desc = String(data.description || `HTTP ${resp.status}`);
    throw new Error(`Telegram API (${method}): ${desc}`);
  }
  return data;
}

async function callTelegramMultipart(
  token: string,
  method: string,
  form: FormData,
): Promise<Record<string, unknown>> {
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    body: form,
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok || data.ok !== true) {
    const desc = String(data.description || `HTTP ${resp.status}`);
    throw new Error(`Telegram API (${method}): ${desc}`);
  }
  return data;
}

function splitCaptionIfNeeded(caption: string): { main: string; overflow: string | null } {
  const text = caption.trim();
  if (text.length <= MAX_TELEGRAM_CAPTION) {
    return { main: text, overflow: null };
  }
  const cut = text.lastIndexOf('\n', MAX_TELEGRAM_CAPTION - 25);
  const splitAt = cut > 400 ? cut : MAX_TELEGRAM_CAPTION - 25;
  return {
    main: `${text.slice(0, splitAt).trim()}\n…(lanjutan di bawah)`,
    overflow: text.slice(splitAt).trim(),
  };
}

async function downloadDriveBlob(
  driveFileId: string,
  mediaType: 'image' | 'video',
): Promise<{ blob: Blob; ext: string }> {
  const urls =
    mediaType === 'image'
      ? [
          `https://lh3.googleusercontent.com/d/${driveFileId}=w1600`,
          `https://drive.google.com/uc?export=download&id=${driveFileId}`,
        ]
      : [`https://drive.google.com/uc?export=download&id=${driveFileId}`];

  for (const url of urls) {
    const resp = await fetch(url, { redirect: 'follow' });
    if (!resp.ok) continue;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    // Hindari halaman HTML error/konfirmasi Google Drive
    if (ct.includes('text/html')) continue;
    const blob = await resp.blob();
    if (blob.size === 0) continue;
    const ext = mediaType === 'video' ? 'mp4' : ct.includes('png') ? 'png' : 'jpg';
    return { blob, ext };
  }
  throw new Error(`Gagal mengambil media dari Google Drive (ID: ${driveFileId}).`);
}

function base64ToBlob(base64Input: string, mimeType: string): Blob {
  let clean = base64Input;
  const idx = clean.indexOf(',');
  if (idx !== -1 && clean.slice(0, idx).includes('base64')) {
    clean = clean.slice(idx + 1);
  }
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

interface MediaInputItem {
  drive_file_id?: string;
  base64?: string;
  mime_type?: string;
  media_type?: 'image' | 'video';
  evidence_label?: string;
}

async function sendMediaGroupOrMessage(params: {
  token: string;
  chatId: string;
  threadId?: number | null;
  caption: string;
  mediaItems: MediaInputItem[];
}): Promise<{ primaryMessageId: number; allMessageIds: number[] }> {
  const { token, chatId, threadId, mediaItems } = params;

  // Pisahkan video agar tidak dikirim sebagai file biner ke Telegram (hindari connection reset).
  // Video tetap aman tersimpan di Google Drive dan dilampirkan sebagai link di caption.
  const photoItems = (mediaItems || []).filter((m) => m.media_type !== 'video');
  const videoItems = (mediaItems || []).filter((m) => m.media_type === 'video');

  let finalCaption = params.caption.trim();
  if (videoItems.length > 0) {
    const videoLinks = videoItems
      .map((v, idx) => {
        const label = v.evidence_label || `Video #${idx + 1}`;
        return v.drive_file_id
          ? `🎬 ${label}: https://drive.google.com/file/d/${v.drive_file_id}/view`
          : `🎬 ${label} (tersimpan di Web KAWAL)`;
      })
      .join('\n');
    finalCaption = `${finalCaption}\n\n${videoLinks}`;
  }

  const { main, overflow } = splitCaptionIfNeeded(finalCaption);

  if (photoItems.length === 0) {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      text: finalCaption,
      disable_web_page_preview: true,
    };
    if (threadId) body.message_thread_id = threadId;
    const res = await callTelegramJson(token, 'sendMessage', body);
    const msg = res.result as { message_id: number };
    return { primaryMessageId: msg.message_id, allMessageIds: [msg.message_id] };
  }

  // Batasi maksimal 10 foto per group sesuai limit Telegram Bot API
  const slice = photoItems.slice(0, MAX_MEDIA_GROUP_ITEMS);
  const form = new FormData();
  form.append('chat_id', chatId);
  if (threadId) form.append('message_thread_id', String(threadId));

  const mediaDescriptors: Record<string, unknown>[] = [];
  for (let i = 0; i < slice.length; i++) {
    const item = slice[i];
    const mType: 'image' | 'video' = item.media_type === 'video' ? 'video' : 'image';
    const fieldName = `file_${i}`;

    let blob: Blob;
    let ext = mType === 'video' ? 'mp4' : 'jpg';
    if (item.base64) {
      const mime = item.mime_type || (mType === 'video' ? 'video/mp4' : 'image/jpeg');
      blob = base64ToBlob(item.base64, mime);
      ext = mType === 'video' ? 'mp4' : mime.includes('png') ? 'png' : 'jpg';
    } else if (item.drive_file_id) {
      const dl = await downloadDriveBlob(item.drive_file_id, mType);
      blob = dl.blob;
      ext = dl.ext;
    } else {
      continue;
    }

    form.append(fieldName, blob, `${fieldName}.${ext}`);
    const desc: Record<string, unknown> = {
      type: mType === 'video' ? 'video' : 'photo',
      media: `attach://${fieldName}`,
    };
    if (mediaDescriptors.length === 0) {
      desc.caption = main;
    }
    mediaDescriptors.push(desc);
  }

  if (mediaDescriptors.length === 0) {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      text: caption,
      disable_web_page_preview: true,
    };
    if (threadId) body.message_thread_id = threadId;
    const res = await callTelegramJson(token, 'sendMessage', body);
    const msg = res.result as { message_id: number };
    return { primaryMessageId: msg.message_id, allMessageIds: [msg.message_id] };
  }

  form.append('media', JSON.stringify(mediaDescriptors));
  const res = await callTelegramMultipart(token, 'sendMediaGroup', form);
  const sentMsgs = (Array.isArray(res.result) ? res.result : []) as { message_id: number }[];
  const allIds = sentMsgs.map((m) => m.message_id);
  const primaryId = allIds[0];

  // Jika caption melebihi 1024 karakter, kirim lanjutan langsung sebagai reply
  if (overflow && primaryId) {
    const ovBody: Record<string, unknown> = {
      chat_id: chatId,
      text: overflow,
      reply_to_message_id: primaryId,
      disable_web_page_preview: true,
    };
    if (threadId) ovBody.message_thread_id = threadId;
    const ovRes = await callTelegramJson(token, 'sendMessage', ovBody);
    const ovMsg = ovRes.result as { message_id?: number };
    if (ovMsg?.message_id) allIds.push(ovMsg.message_id);
  }

  return { primaryMessageId: primaryId, allMessageIds: allIds };
}


interface GeminiValinsResult {
  valins_id: string | null;
  onu_status: string | null;
  odp_summary: string | null;
  ont_rx_new: string | null;
  raw_text: string;
}

async function extractValinsWithGemini(
  base64: string,
  mimeType: string,
  apiKey: string,
): Promise<GeminiValinsResult> {
  const model = getEnv('GEMINI_OCR_MODEL') || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt =
    'You are a strict OCR engine. Transcribe the exact text visible in this Valins Apps screenshot. ' +
    'DO NOT guess or invent numbers. Return ONLY valid JSON with keys: ' +
    '{"full_text":"exact verbatim text inside the Info popup","valins_id":"exact digits immediately after Valins ID: or null","onu_status":"ONLINE or OFFLINE or null","odp_summary":"text after Summary ODP: or null","ont_rx_new":"optical rx value or null"}.';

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
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
      },
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    error?: { message?: string };
  };
  if (!resp.ok || data.error) {
    throw new Error(`Gemini OCR gagal: ${data.error?.message || `HTTP ${resp.status}`}`);
  }

  const rawText = String(data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
  let parsed: Record<string, unknown> = {};
  try {
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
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
    odp_summary: parsed.odp_summary ? String(parsed.odp_summary).trim() : null,
    ont_rx_new: parsed.ont_rx_new ? String(parsed.ont_rx_new).trim() : null,
    raw_text: rawText.slice(0, 600),
  };
}


interface ValinsOcrResult {
  valins_id: string | null;
  onu_status: string | null;
  odp_summary: string | null;
  ont_rx_new: string | null;
  raw_text: string;
  engine: 'OCR.space' | 'Gemini';
}

function parseValinsFromRawText(text: string): {
  valins_id: string | null;
  onu_status: string | null;
  odp_summary: string | null;
} {
  const idMatch = text.match(/valins\s*id\s*[:#-]?\s*(\d{4,20})/i);
  const onuMatch = text.match(/\b(ONLINE|OFFLINE)\b/i);
  const odpMatch = text.match(/summary\s*odp\s*[:#-]?\s*([A-Z0-9/_-]+)/i);
  return {
    valins_id: idMatch ? idMatch[1] : null,
    onu_status: onuMatch ? onuMatch[1].toUpperCase() : null,
    odp_summary: odpMatch ? odpMatch[1].trim() : null,
  };
}

async function extractValinsWithOcrSpace(
  base64: string,
  mimeType: string,
  apiKey: string,
): Promise<ValinsOcrResult> {
  const cleanBase64 = base64.includes('base64,') ? base64.split('base64,').pop() || '' : base64;
  const form = new FormData();
  form.append('apikey', apiKey);
  form.append('base64Image', `data:${mimeType || 'image/jpeg'};base64,${cleanBase64}`);
  form.append('language', 'eng');
  form.append('OCREngine', '2');
  form.append('scale', 'true');

  const resp = await fetch('https://api.ocr.space/parse/image', {
    method: 'POST',
    body: form,
  });
  const data = (await resp.json().catch(() => ({}))) as {
    IsErroredOnProcessing?: boolean;
    ErrorMessage?: string[] | string;
    ParsedResults?: { ParsedText?: string }[];
  };
  if (!resp.ok || data.IsErroredOnProcessing) {
    const errMsg = Array.isArray(data.ErrorMessage)
      ? data.ErrorMessage.join(', ')
      : String(data.ErrorMessage || `HTTP ${resp.status}`);
    throw new Error(`OCR.space gagal: ${errMsg}`);
  }
  const rawText = String(data.ParsedResults?.[0]?.ParsedText || '').trim();
  const parsed = parseValinsFromRawText(rawText);
  return {
    valins_id: parsed.valins_id,
    onu_status: parsed.onu_status,
    odp_summary: parsed.odp_summary,
    ont_rx_new: null,
    raw_text: rawText.slice(0, 600),
    engine: 'OCR.space',
  };
}

async function extractValinsDualHoming(
  base64: string,
  mimeType: string,
  ocrSpaceKey: string,
  geminiKey: string,
): Promise<ValinsOcrResult> {
  const errors: string[] = [];

  // 1. Primary: OCR.space (25.000/bulan gratis, sangat tajam untuk teks screenshot)
  if (ocrSpaceKey) {
    try {
      const res = await extractValinsWithOcrSpace(base64, mimeType, ocrSpaceKey);
      if (res.valins_id) return res;
      errors.push('OCR.space tidak menemukan angka Valins ID');
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  // 2. Fallback: Gemini Vision
  if (geminiKey) {
    const gRes = await extractValinsWithGemini(base64, mimeType, geminiKey);
    return { ...gRes, engine: 'Gemini' };
  }

  throw new Error(
    errors.length > 0
      ? errors.join(' | ')
      : 'Secret OCR_SPACE_API_KEY atau GEMINI_API_KEY belum diatur di Supabase.',
  );
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResp({ error: 'Method tidak diizinkan.' }, 405);
  }

  const supabaseUrl = getEnv('SUPABASE_URL');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  const botToken = getEnv('TELEGRAM_BOT_TOKEN');
  const webhookSecret = getEnv('TELEGRAM_WEBHOOK_SECRET');
  const gasUrl = getEnv('GAS_DRIVE_URL');
  const gasSecret = getEnv('GAS_DRIVE_SECRET');
  const internalSecret = getEnv('KAWAL_INTERNAL_SECRET');

  if (!supabaseUrl || !serviceKey) {
    return jsonResp({ error: 'Konfigurasi SUPABASE_URL / SERVICE_ROLE_KEY tidak lengkap.' }, 500);
  }

  const sbAdmin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Verifikasi pemanggil: JWT user terautentikasi ATAU internal secret
  const reqInternalSecret = (req.headers.get('x-internal-secret') || '').trim();
  const isInternalCall =
    Boolean(reqInternalSecret) &&
    (reqInternalSecret === serviceKey || (Boolean(internalSecret) && reqInternalSecret === internalSecret));

  let actorUserId: string | null = null;
  let actorRole = 'system';
  let actorName = 'System';

  if (!isInternalCall) {
    const authHeader = req.headers.get('authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) {
      return jsonResp({ error: 'Unauthorized: token sesi tidak ditemukan.' }, 401);
    }
    const { data: userRes, error: authErr } = await sbAdmin.auth.getUser(jwt);
    if (authErr || !userRes?.user) {
      return jsonResp({ error: 'Unauthorized: sesi login tidak valid atau kedaluwarsa.' }, 401);
    }
    actorUserId = userRes.user.id;
    const { data: prof } = await sbAdmin
      .from('user_profiles')
      .select('full_name, role, is_active')
      .eq('id', actorUserId)
      .maybeSingle();

    if (prof && prof.is_active === false) {
      return jsonResp({ error: 'Akun Anda dinonaktifkan.' }, 403);
    }
    actorRole = String(prof?.role || userRes.user.app_metadata?.role || 'viewer').toLowerCase();
    actorName = String(prof?.full_name || userRes.user.email?.split('@')[0] || 'User');
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResp({ error: 'Body JSON tidak valid.' }, 400);
  }

  const action = String(body.action || '').trim();

  try {
    // ------------------------------------------------------------------------
    // 1. ADMIN: Cek info Bot & Webhook status
    // ------------------------------------------------------------------------
    if (action === 'get_bot_info') {
      if (!isInternalCall && actorRole !== 'admin') {
        return jsonResp({ error: 'Hanya Admin yang dapat mengecek status Bot.' }, 403);
      }
      if (!botToken) {
        return jsonResp({ error: 'Secret TELEGRAM_BOT_TOKEN belum diatur di Supabase.' }, 400);
      }
      const [meRes, whRes] = await Promise.all([
        callTelegramJson(botToken, 'getMe', {}),
        callTelegramJson(botToken, 'getWebhookInfo', {}),
      ]);
      const me = meRes.result as Record<string, unknown>;
      const wh = whRes.result as Record<string, unknown>;
      const expectedWebhookUrl = `${supabaseUrl.replace(/\/$/, '')}/functions/v1/telegram-webhook`;
      return jsonResp({
        ok: true,
        bot: {
          id: me.id,
          username: me.username,
          first_name: me.first_name,
        },
        webhook: {
          url: String(wh.url || ''),
          expected_url: expectedWebhookUrl,
          is_connected: String(wh.url || '') === expectedWebhookUrl,
          pending_update_count: Number(wh.pending_update_count || 0),
          last_error_message: wh.last_error_message ? String(wh.last_error_message) : null,
        },
        drive_configured: Boolean(gasUrl && gasSecret),
      });
    }

    // ------------------------------------------------------------------------
    // 2. ADMIN: Aktivasi 1-Klik Telegram Webhook untuk balasan 2 arah teknisi
    // ------------------------------------------------------------------------
    if (action === 'setup_webhook') {
      if (!isInternalCall && actorRole !== 'admin') {
        return jsonResp({ error: 'Hanya Admin yang dapat mengatur Webhook.' }, 403);
      }
      if (!botToken) {
        return jsonResp({ error: 'Secret TELEGRAM_BOT_TOKEN belum diatur di Supabase.' }, 400);
      }
      const webhookUrl = `${supabaseUrl.replace(/\/$/, '')}/functions/v1/telegram-webhook`;
      const whPayload: Record<string, unknown> = {
        url: webhookUrl,
        allowed_updates: ['message'],
        drop_pending_updates: false,
      };
      if (webhookSecret) {
        whPayload.secret_token = webhookSecret;
      }
      await callTelegramJson(botToken, 'setWebhook', whPayload);
      return jsonResp({
        ok: true,
        webhook_url: webhookUrl,
        secret_protected: Boolean(webhookSecret),
      });
    }

    // ------------------------------------------------------------------------
    // 3. ADMIN: Tes kirim pesan ke 1 Group Telegram
    // ------------------------------------------------------------------------
    if (action === 'test_group') {
      if (!isInternalCall && actorRole !== 'admin') {
        return jsonResp({ error: 'Hanya Admin yang dapat mengirim tes Bot.' }, 403);
      }
      if (!botToken) {
        return jsonResp({ error: 'Secret TELEGRAM_BOT_TOKEN belum diatur di Supabase.' }, 400);
      }
      const chatId = String(body.chat_id || '').trim();
      const threadId = body.message_thread_id ? Number(body.message_thread_id) : null;
      const groupName = String(body.group_name || 'Group');
      const sa = String(body.service_area || '-');
      const gType = String(body.group_type || '-');
      if (!chatId) return jsonResp({ error: 'chat_id wajib diisi.' }, 400);

      const text = [
        '✅ KONEKSI BOT KAWAL AKTIF',
        `Service Area: ${sa}`,
        `Jenis Group: ${gType}`,
        `Nama Group: ${groupName}`,
        `Diuji oleh: ${actorName}`,
      ].join('\n');

      const sendPayload: Record<string, unknown> = {
        chat_id: chatId,
        text,
      };
      if (threadId) sendPayload.message_thread_id = threadId;

      const res = await callTelegramJson(botToken, 'sendMessage', sendPayload);
      const msg = res.result as { message_id?: number };
      return jsonResp({ ok: true, message_id: msg?.message_id || null });
    }

    // ------------------------------------------------------------------------
    // 4. ADMIN: Tes koneksi Google Drive Bridge (GAS)
    // ------------------------------------------------------------------------
    if (action === 'test_drive') {
      if (!isInternalCall && actorRole !== 'admin') {
        return jsonResp({ error: 'Hanya Admin yang dapat menguji koneksi Drive.' }, 403);
      }
      if (!gasUrl || !gasSecret) {
        return jsonResp(
          { error: 'Secret GAS_DRIVE_URL atau GAS_DRIVE_SECRET belum diatur di Supabase.' },
          400,
        );
      }
      const resp = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ping', secret: gasSecret }),
        redirect: 'follow',
      });
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok || data.ok !== true) {
        return jsonResp(
          { error: `Google Drive Bridge gagal: ${String(data.error || `HTTP ${resp.status}`)}` },
          400,
        );
      }
      return jsonResp({
        ok: true,
        folder_id: data.folder_id,
        folder_name: data.folder_name,
        folder_url: data.folder_url,
      });
    }

    // ------------------------------------------------------------------------
    // 5. OPERASIONAL: Upload 1 eviden foto/video ke Google Drive via GAS
    // ------------------------------------------------------------------------
    if (action === 'upload_evidence') {
      if (!isInternalCall && !['admin', 'service_area', 'teknisi', 'helpdesk', 'oc3', 'tif', 'tsel'].includes(actorRole)) {
        return jsonResp({ error: 'Role Anda tidak diizinkan mengunggah eviden.' }, 403);
      }
      if (!gasUrl || !gasSecret) {
        return jsonResp(
          { error: 'Storage Google Drive belum dikonfigurasi (GAS_DRIVE_URL / GAS_DRIVE_SECRET).' },
          500,
        );
      }

      const resp = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upload',
          secret: gasSecret,
          base64: body.base64,
          mime_type: body.mime_type || 'image/jpeg',
          file_name: body.file_name || `eviden_${Date.now()}.jpg`,
          service_area: body.service_area || 'UMUM',
          ticket_no: body.ticket_no || body.sc_normalized || 'TANPA_TIKET',
          sc_normalized: body.sc_normalized || '',
        }),
        redirect: 'follow',
      });
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok || data.ok !== true) {
        return jsonResp(
          { error: `Upload Drive gagal: ${String(data.error || `HTTP ${resp.status}`)}` },
          500,
        );
      }
      return jsonResp(data);
    }

    // ------------------------------------------------------------------------
    // 6. OPERASIONAL: Kirim MediaGroup Aktivasi / Kendala ke Group SA
    // ------------------------------------------------------------------------
    if (action === 'send_media_group') {
      if (!isInternalCall && !['admin', 'service_area', 'teknisi', 'helpdesk'].includes(actorRole)) {
        return jsonResp({ error: 'Role Anda tidak diizinkan mengirim laporan ke Telegram.' }, 403);
      }
      if (!botToken) {
        return jsonResp({ error: 'Secret TELEGRAM_BOT_TOKEN belum diatur.' }, 500);
      }

      const ticketId = String(body.ticket_id || '').trim();
      const serviceArea = String(body.service_area || '').trim();
      const groupType = String(body.group_type || 'AKTIVASI').toUpperCase();
      const caption = String(body.caption || '').trim();
      const mediaItems = (Array.isArray(body.media_items) ? body.media_items : []) as MediaInputItem[];

      if (!serviceArea || !caption) {
        return jsonResp({ error: 'service_area dan caption wajib diisi.' }, 400);
      }

      // Cari semua group aktif sesuai SA + group_type
      const { data: groups, error: grpErr } = await sbAdmin
        .from('telegram_groups')
        .select('id, chat_id, message_thread_id, group_name')
        .eq('service_area', serviceArea)
        .eq('group_type', groupType)
        .eq('is_active', true)
        .order('created_at', { ascending: true });

      if (grpErr) throw new Error(grpErr.message);
      if (!groups || groups.length === 0) {
        return jsonResp(
          {
            error: `Belum ada Group Telegram ${groupType} yang aktif untuk ${serviceArea}. Atur di menu Admin -> Bot & Group Telegram.`,
          },
          404,
        );
      }

      const sentResults: { group_id: string; chat_id: string; message_id: number }[] = [];
      for (const grp of groups) {
        const res = await sendMediaGroupOrMessage({
          token: botToken,
          chatId: String(grp.chat_id),
          threadId: grp.message_thread_id ? Number(grp.message_thread_id) : null,
          caption,
          mediaItems,
        });
        sentResults.push({
          group_id: String(grp.id),
          chat_id: String(grp.chat_id),
          message_id: res.primaryMessageId,
        });
      }

      // Simpan telegram_chat_id & telegram_message_id utama ke dispatch_tickets agar bisa di-reply
      const primary = sentResults[0];
      if (ticketId && primary) {
        await sbAdmin
          .from('dispatch_tickets')
          .update({
            telegram_group_id: primary.group_id,
            telegram_chat_id: primary.chat_id,
            telegram_message_id: primary.message_id,
            updated_at: new Date().toISOString(),
          })
          .eq('id', ticketId);
      }

      return jsonResp({
        ok: true,
        sent_count: sentResults.length,
        primary_chat_id: primary?.chat_id || null,
        primary_message_id: primary?.message_id || null,
        results: sentResults,
      });
    }

    // ------------------------------------------------------------------------
    // 7. OPERASIONAL: Reply Pesan Tiket (HD Pickup, Chat 2 Arah, dll.)
    // ------------------------------------------------------------------------
    if (action === 'reply_ticket') {
      if (!isInternalCall && !['admin', 'service_area', 'teknisi', 'helpdesk', 'oc3', 'tif', 'tsel'].includes(actorRole)) {
        return jsonResp({ error: 'Role Anda tidak diizinkan mengirim reply Telegram.' }, 403);
      }
      if (!botToken) {
        return jsonResp({ error: 'Secret TELEGRAM_BOT_TOKEN belum diatur.' }, 500);
      }

      const ticketId = String(body.ticket_id || '').trim();
      const messageText = String(body.message || '').trim();
      const actionType = String(body.log_action_type || 'CHAT_MESSAGE');
      const saveLog = body.save_log !== false;

      if (!ticketId || !messageText) {
        return jsonResp({ error: 'ticket_id dan message wajib diisi.' }, 400);
      }

      const { data: ticket, error: tkErr } = await sbAdmin
        .from('dispatch_tickets')
        .select('id, sc_normalized, telegram_group_id, telegram_chat_id, telegram_message_id')
        .eq('id', ticketId)
        .single();

      if (tkErr || !ticket) {
        return jsonResp({ error: 'Tiket tidak ditemukan.' }, 404);
      }
      if (!ticket.telegram_chat_id) {
        return jsonResp({ error: 'Tiket belum memiliki referensi pesan Telegram.' }, 400);
      }

      let threadId: number | null = null;
      if (ticket.telegram_group_id) {
        const { data: grp } = await sbAdmin
          .from('telegram_groups')
          .select('message_thread_id')
          .eq('id', ticket.telegram_group_id)
          .maybeSingle();
        if (grp?.message_thread_id) threadId = Number(grp.message_thread_id);
      }

      const sendPayload: Record<string, unknown> = {
        chat_id: String(ticket.telegram_chat_id),
        text: messageText,
        disable_web_page_preview: true,
      };
      if (ticket.telegram_message_id) {
        sendPayload.reply_to_message_id = Number(ticket.telegram_message_id);
      }
      if (threadId) sendPayload.message_thread_id = threadId;

      const res = await callTelegramJson(botToken, 'sendMessage', sendPayload);
      const sentMsg = res.result as { message_id?: number };
      const sentMsgId = sentMsg?.message_id ?? null;

      if (saveLog) {
        await sbAdmin.from('ticket_logs').insert({
          ticket_id: ticket.id,
          sc_normalized: ticket.sc_normalized,
          action_type: actionType,
          actor_user_id: actorUserId,
          actor_name: actorName,
          actor_role: actorRole,
          source_channel: 'WEB',
          message: messageText,
          telegram_chat_id: String(ticket.telegram_chat_id),
          telegram_message_id: sentMsgId,
          telegram_reply_to_id: ticket.telegram_message_id ? Number(ticket.telegram_message_id) : null,
        });
      }

      return jsonResp({
        ok: true,
        telegram_message_id: sentMsgId,
      });
    }

    // ------------------------------------------------------------------------
    // 8. OPERASIONAL: Notifikasi PS Anti-Dobel (First-Wins via claim_ps_notification)
    // ------------------------------------------------------------------------
    if (action === 'notify_ps') {
      if (!isInternalCall && !['admin', 'helpdesk', 'service_area'].includes(actorRole)) {
        return jsonResp({ error: 'Role Anda tidak diizinkan memicu notifikasi PS.' }, 403);
      }
      if (!botToken) {
        return jsonResp({ error: 'Secret TELEGRAM_BOT_TOKEN belum diatur.' }, 500);
      }

      const ticketId = String(body.ticket_id || '').trim();
      const psSource = String(body.ps_source || 'MANUAL_HD');
      if (!ticketId) return jsonResp({ error: 'ticket_id wajib diisi.' }, 400);

      const { data: claim, error: claimErr } = await sbAdmin.rpc('claim_ps_notification', {
        p_ticket_id: ticketId,
        p_ps_source: psSource,
      });
      if (claimErr) throw new Error(claimErr.message);

      const claimObj = (claim || {}) as {
        claimed?: boolean;
        ticket_no?: string;
        sc_normalized?: string;
        wo_number?: string | null;
        telegram_chat_id?: string | null;
        telegram_message_id?: number | null;
      };

      if (!claimObj.claimed) {
        return jsonResp({ ok: true, skipped: true, reason: 'Notifikasi PS sudah pernah dikirim.' });
      }

      const woSuffix = claimObj.wo_number ? ` ${claimObj.wo_number}` : '';
      const psText = `${claimObj.ticket_no} status sudah PS untuk ${claimObj.sc_normalized}${woSuffix}`;

      let sentMsgId: number | null = null;
      if (claimObj.telegram_chat_id) {
        const sendPayload: Record<string, unknown> = {
          chat_id: String(claimObj.telegram_chat_id),
          text: psText,
        };
        if (claimObj.telegram_message_id) {
          sendPayload.reply_to_message_id = Number(claimObj.telegram_message_id);
        }
        const res = await callTelegramJson(botToken, 'sendMessage', sendPayload);
        const sentMsg = res.result as { message_id?: number };
        sentMsgId = sentMsg?.message_id ?? null;
      }

      await sbAdmin.from('ticket_logs').insert({
        ticket_id: ticketId,
        sc_normalized: claimObj.sc_normalized || '',
        action_type: 'PS_NOTIFIED',
        to_stage: 'PS_COMPLETED',
        actor_user_id: actorUserId,
        actor_name: actorName,
        actor_role: actorRole,
        source_channel: isInternalCall ? 'SYSTEM' : 'WEB',
        message: psText,
        metadata: { ps_source: psSource },
        telegram_chat_id: claimObj.telegram_chat_id || null,
        telegram_message_id: sentMsgId,
        telegram_reply_to_id: claimObj.telegram_message_id || null,
      });

      return jsonResp({ ok: true, skipped: false, telegram_message_id: sentMsgId });
    }


    // ------------------------------------------------------------------------
    // 9. OPERASIONAL: Verifikasi Eviden Valins Akhir (Upload Drive + Gemini OCR + Bot Reply)
    // ------------------------------------------------------------------------
    if (action === 'verify_valins_final') {
      if (!isInternalCall && !['admin', 'teknisi', 'helpdesk'].includes(actorRole)) {
        return jsonResp({ error: 'Role Anda tidak diizinkan mengunggah Valins Akhir.' }, 403);
      }

      const ocrSpaceKey = getEnv('OCR_SPACE_API_KEY');
      const geminiKey = getEnv('GEMINI_API_KEY');
      if (!ocrSpaceKey && !geminiKey) {
        return jsonResp(
          { error: 'Secret OCR_SPACE_API_KEY atau GEMINI_API_KEY belum diatur di Supabase Edge Function.' },
          500,
        );
      }

      const ticketId = String(body.ticket_id || '').trim();
      const base64 = String(body.base64 || '').trim();
      const mimeType = String(body.mime_type || 'image/jpeg').trim();
      const fileName = String(body.file_name || 'valins_akhir.jpg').trim();

      if (!ticketId || !base64) {
        return jsonResp({ error: 'ticket_id dan base64 foto wajib diisi.' }, 400);
      }

      const { data: ticket, error: tkErr } = await sbAdmin
        .from('dispatch_tickets')
        .select('*')
        .eq('id', ticketId)
        .single();
      if (tkErr || !ticket) {
        return jsonResp({ error: 'Tiket tidak ditemukan.' }, 404);
      }

      const { data: actSub } = await sbAdmin
        .from('activation_submissions')
        .select('id_valins')
        .eq('ticket_id', ticketId)
        .maybeSingle();

      const expectedValins = String(actSub?.id_valins || '').replace(/\D/g, '');
      if (!expectedValins) {
        return jsonResp({ error: 'ID VALINS awal tidak ditemukan pada tiket ini.' }, 400);
      }

      // 1. Upload eviden Valins Akhir ke Google Drive (jika bridge dikonfigurasi)
      let driveData: Record<string, unknown> | null = null;
      if (gasUrl && gasSecret) {
        const upResp = await fetch(gasUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'upload',
            secret: gasSecret,
            base64,
            mime_type: mimeType,
            file_name: fileName,
            service_area: String(ticket.service_area || 'UMUM'),
            ticket_no: String(ticket.ticket_no || ticketId),
            sc_normalized: String(ticket.sc_normalized || ''),
          }),
          redirect: 'follow',
        });
        const upRes = (await upResp.json().catch(() => ({}))) as Record<string, unknown>;
        if (!upResp.ok || upRes.ok !== true) {
          return jsonResp(
            { error: `Upload Drive Valins Akhir gagal: ${String(upRes.error || `HTTP ${upResp.status}`)}` },
            500,
          );
        }
        driveData = upRes;

        await sbAdmin.from('ticket_evidences').insert({
          ticket_id: ticket.id,
          sc_normalized: ticket.sc_normalized,
          evidence_key: 'valins_akhir',
          evidence_label: 'Eviden Valins Akhir',
          media_type: 'image',
          drive_file_id: String(upRes.drive_file_id || ''),
          drive_url: String(upRes.drive_url || ''),
          preview_url: String(upRes.preview_url || ''),
          mime_type: mimeType,
          file_size_bytes: Number(upRes.size_bytes || 0),
          uploaded_by: actorUserId,
        });
      }

      // 2. Jalankan Dual-Homing OCR (OCR.space Primary -> Gemini Fallback)
      const ocr = await extractValinsDualHoming(base64, mimeType, ocrSpaceKey, geminiKey);
      const matched = Boolean(ocr.valins_id && ocr.valins_id === expectedValins);
      const nowIso = new Date().toISOString();
      const nextStatus = matched ? 'VERIFIED' : 'MISMATCH';

      const curUnread = Array.isArray(ticket.unread_for_roles) ? ticket.unread_for_roles : [];
      const nextUnread = matched
        ? Array.from(new Set([...curUnread.filter((r: string) => r !== 'teknisi'), 'helpdesk', 'admin']))
        : Array.from(new Set([...curUnread, 'teknisi', 'helpdesk']));

      const { data: updatedTicket, error: updErr } = await sbAdmin
        .from('dispatch_tickets')
        .update({
          valins_final_status: nextStatus,
          valins_final_ocr_id: ocr.valins_id,
          valins_final_ocr_status: ocr.onu_status,
          valins_final_ocr_raw: `[${ocr.engine}] ${ocr.raw_text}`.slice(0, 600),
          valins_final_verified_at: matched ? nowIso : null,
          unread_for_roles: nextUnread,
          last_activity_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', ticket.id)
        .select()
        .single();
      if (updErr) throw new Error(updErr.message);

      const tgReplyText = [
        matched ? '✅ VALINS AKHIR COCOK' : '❌ VALINS AKHIR TIDAK COCOK',
        `Tiket: ${ticket.ticket_no}`,
        `SC: ${ticket.sc_normalized}`,
        `Tim: ${ticket.tim_nama || '-'} (${ticket.service_area || '-'})`,
        `ID Valins Awal: ${expectedValins}`,
        `Hasil OCR (${ocr.engine}): ${ocr.valins_id || 'Tidak terbaca'}`,
        ocr.onu_status ? `Status ONU: ${ocr.onu_status}` : null,
        matched
          ? 'Status: CLEAR — Silakan HD lanjutkan proses PS.'
          : 'Status: Mohon kirim ulang screenshot Valins Akhir yang sesuai.',
      ]
        .filter(Boolean)
        .join('\n');

      // 3. Kirim FOTO Valins Akhir + Caption detail ke Group Telegram (reply ke pesan tiket)
      let sentMsgId: number | null = null;
      if (botToken && ticket.telegram_chat_id) {
        try {
          const photoForm = new FormData();
          photoForm.append('chat_id', String(ticket.telegram_chat_id));
          if (ticket.telegram_message_id) {
            photoForm.append('reply_to_message_id', String(ticket.telegram_message_id));
          }
          const imgBlob = base64ToBlob(base64, mimeType || 'image/jpeg');
          photoForm.append('photo', imgBlob, fileName || 'valins_akhir.jpg');
          photoForm.append('caption', tgReplyText.slice(0, MAX_TELEGRAM_CAPTION));
          const tgRes = await callTelegramMultipart(botToken, 'sendPhoto', photoForm);
          const sentMsg = tgRes.result as { message_id?: number };
          sentMsgId = sentMsg?.message_id ?? null;
        } catch {
          // Fallback ke text bila sendPhoto gagal
          try {
            const sendPayload: Record<string, unknown> = {
              chat_id: String(ticket.telegram_chat_id),
              text: tgReplyText,
            };
            if (ticket.telegram_message_id) {
              sendPayload.reply_to_message_id = Number(ticket.telegram_message_id);
            }
            const tgRes = await callTelegramJson(botToken, 'sendMessage', sendPayload);
            const sentMsg = tgRes.result as { message_id?: number };
            sentMsgId = sentMsg?.message_id ?? null;
          } catch {
            // non-blocking
          }
        }
      }

      // 4. Catat di ticket_logs
      await sbAdmin.from('ticket_logs').insert({
        ticket_id: ticket.id,
        sc_normalized: ticket.sc_normalized,
        action_type: matched ? 'VALINS_FINAL_VERIFIED' : 'VALINS_FINAL_MISMATCH',
        actor_user_id: actorUserId,
        actor_name: actorName,
        actor_role: actorRole,
        source_channel: 'WEB',
        message: tgReplyText,
        metadata: {
          ocr_valins_id: ocr.valins_id,
          expected_valins_id: expectedValins,
          onu_status: ocr.onu_status,
          drive_file_id: driveData?.drive_file_id || null,
        },
        telegram_chat_id: ticket.telegram_chat_id || null,
        telegram_message_id: sentMsgId,
        telegram_reply_to_id: ticket.telegram_message_id || null,
      });

      return jsonResp({
        ok: true,
        matched,
        valins_final_status: nextStatus,
        ocr_valins_id: ocr.valins_id,
        expected_valins_id: expectedValins,
        onu_status: ocr.onu_status,
        message: tgReplyText,
        ticket: updatedTicket,
      });
    }

    return jsonResp({ error: `Action tidak dikenal: ${action}` }, 400);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = rawMsg.replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot***MASKED***');
    return jsonResp({ error: safeMsg }, 500);
  }
});
