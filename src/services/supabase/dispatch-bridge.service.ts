import { sbClient } from './client';
import type { TelegramGroupType } from 'src/types/kawal';

export interface BotBridgeStatus {
  bot: {
    id: number;
    username: string;
    first_name: string;
  };
  webhook: {
    url: string;
    expected_url: string;
    is_connected: boolean;
    pending_update_count: number;
    last_error_message: string | null;
  };
  drive_configured: boolean;
}

export interface DriveUploadResponse {
  ok: boolean;
  drive_file_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  folder_path: string;
  drive_url: string;
  preview_url: string;
  thumbnail_url: string;
  download_url: string;
}

async function getFreshAccessToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh) {
    const { data } = await sbClient.auth.getSession();
    const sess = data.session;
    if (sess?.access_token) {
      const expMs = (sess.expires_at || 0) * 1000;
      // Jika masih berlaku > 2 menit, langsung pakai
      if (!expMs || expMs - Date.now() > 120_000) {
        return sess.access_token;
      }
    }
  }
  const { data: refreshed } = await sbClient.auth.refreshSession();
  return refreshed.session?.access_token || null;
}

async function invokeDispatch<T>(body: Record<string, unknown>, retried = false): Promise<T> {
  const token = await getFreshAccessToken(retried);
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const { data, error } = await sbClient.functions.invoke('telegram-dispatch', {
    body,
    headers,
  });

  if (error) {
    let detail = error.message;
    let statusCode = 0;
    try {
      const ctx = (error as unknown as { context?: Response }).context;
      if (ctx) {
        statusCode = ctx.status || 0;
        const json = (await ctx.json()) as { error?: string };
        if (json?.error) detail = json.error;
      }
    } catch {
      // gunakan detail default
    }

    // Jika 401 / sesi kedaluwarsa saat HP kembali dari background/kamera, refresh token & coba 1x lagi
    if (!retried && (statusCode === 401 || /unauthorized|sesi login tidak valid|jwt/i.test(detail))) {
      const nextToken = await getFreshAccessToken(true);
      if (nextToken) {
        return invokeDispatch<T>(body, true);
      }
    }

    throw new Error(detail);
  }
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String((data as { error: unknown }).error));
  }
  return data as T;
}

export function getBotBridgeStatus(): Promise<BotBridgeStatus> {
  return invokeDispatch<BotBridgeStatus>({ action: 'get_bot_info' });
}

export function setupTelegramWebhook(): Promise<{
  ok: boolean;
  webhook_url: string;
  secret_protected: boolean;
}> {
  return invokeDispatch({ action: 'setup_webhook' });
}

export function testGoogleDriveBridge(): Promise<{
  ok: boolean;
  folder_id: string;
  folder_name: string;
  folder_url: string;
}> {
  return invokeDispatch({ action: 'test_drive' });
}

export function uploadEvidenceToDrive(params: {
  base64: string;
  mimeType: string;
  fileName: string;
  serviceArea: string;
  ticketNo: string;
  scNormalized: string;
}): Promise<DriveUploadResponse> {
  return invokeDispatch<DriveUploadResponse>({
    action: 'upload_evidence',
    base64: params.base64,
    mime_type: params.mimeType,
    file_name: params.fileName,
    service_area: params.serviceArea,
    ticket_no: params.ticketNo,
    sc_normalized: params.scNormalized,
  });
}

export function sendTelegramMediaGroup(params: {
  ticketId: string;
  serviceArea: string;
  groupType: TelegramGroupType;
  caption: string;
  mediaItems: {
    drive_file_id?: string;
    base64?: string;
    mime_type?: string;
    media_type: 'image' | 'video';
    evidence_label?: string;
  }[];
}): Promise<{
  ok: boolean;
  sent_count: number;
  primary_chat_id: string | null;
  primary_message_id: number | null;
}> {
  return invokeDispatch({
    action: 'send_media_group',
    ticket_id: params.ticketId,
    service_area: params.serviceArea,
    group_type: params.groupType,
    caption: params.caption,
    media_items: params.mediaItems,
  });
}

export function sendTelegramTicketReply(params: {
  ticketId: string;
  message: string;
  logActionType?: string;
  saveLog?: boolean;
}): Promise<{ ok: boolean; telegram_message_id: number | null }> {
  return invokeDispatch({
    action: 'reply_ticket',
    ticket_id: params.ticketId,
    message: params.message,
    log_action_type: params.logActionType || 'CHAT_MESSAGE',
    save_log: params.saveLog !== false,
  });
}

export function notifyTelegramPsCompleted(
  ticketId: string,
  psSource: 'MANUAL_HD' | 'BIMA' | 'KPRO' | 'XPRO' = 'MANUAL_HD',
): Promise<{ ok: boolean; skipped?: boolean; telegram_message_id?: number | null }> {
  return invokeDispatch({
    action: 'notify_ps',
    ticket_id: ticketId,
    ps_source: psSource,
  });
}


export interface VerifyValinsFinalResponse {
  ok: boolean;
  matched: boolean;
  valins_final_status: 'VERIFIED' | 'MISMATCH';
  ocr_valins_id: string | null;
  expected_valins_id: string;
  onu_status: string | null;
  message: string;
}

export function verifyValinsFinalWeb(params: {
  ticketId: string;
  base64: string;
  mimeType: string;
  fileName: string;
}): Promise<VerifyValinsFinalResponse> {
  return invokeDispatch<VerifyValinsFinalResponse>({
    action: 'verify_valins_final',
    ticket_id: params.ticketId,
    base64: params.base64,
    mime_type: params.mimeType,
    file_name: params.fileName,
  });
}
