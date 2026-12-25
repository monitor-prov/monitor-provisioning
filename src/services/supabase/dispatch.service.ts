import { sbClient } from './client';
import {
  sendTelegramMediaGroup,
  sendTelegramTicketReply,
  uploadEvidenceToDrive,
} from './dispatch-bridge.service';
import { updateOrderManual } from './orders.service';
import {
  buildActivationTelegramCaption,
  buildKendalaTelegramCaption,
  generateTicketNo,
} from 'src/lib/dispatch-constants';
import {
  getEffectiveStatus,
  getKendalaCategory,
  getOrderCategory,
  getOrderSA,
} from 'src/lib/kawal-logic';
import type {
  ActivationSubmissionRecord,
  DispatchTicketRecord,
  OrderRecord,
  OrderTimHistoryRecord,
  TicketEvidenceRecord,
  TicketLogRecord,
} from 'src/types/kawal';
import type { CompressedMediaResult } from 'src/lib/media-utils';

export interface BcDcCheckResult {
  available: boolean;
  conflict_sc?: string;
  reason?: string;
}

export async function checkBcDcAvailable(
  bcDc: string,
  currentSc?: string | null,
): Promise<BcDcCheckResult> {
  const clean = bcDc.trim();
  if (!clean) return { available: false, reason: 'BC DC wajib diisi.' };
  const { data, error } = await sbClient.rpc('check_bc_dc_available', {
    p_bc_dc: clean,
    p_current_sc: currentSc || null,
  });
  if (error) throw new Error(error.message);
  return (data || { available: true }) as BcDcCheckResult;
}

export async function fetchTicketsByScList(
  scList: string[],
): Promise<Record<string, DispatchTicketRecord>> {
  const unique = Array.from(new Set(scList.filter(Boolean)));
  if (unique.length === 0) return {};

  const out: Record<string, DispatchTicketRecord> = {};
  const CHUNK = 150;
  for (let i = 0; i < unique.length; i += CHUNK) {
    const slice = unique.slice(i, i + CHUNK);
    const { data, error } = await sbClient
      .from('dispatch_tickets')
      .select('*')
      .in('sc_normalized', slice)
      .order('updated_at', { ascending: false });
    if (error) throw new Error(error.message);
    ((data || []) as DispatchTicketRecord[]).forEach((row) => {
      if (!out[row.sc_normalized]) {
        out[row.sc_normalized] = row;
      }
    });
  }
  return out;
}

export interface TicketFullDetail {
  ticket: DispatchTicketRecord;
  activation: ActivationSubmissionRecord | null;
  evidences: TicketEvidenceRecord[];
  logs: TicketLogRecord[];
}

export async function fetchTicketFullDetailBySc(
  scNormalized: string,
): Promise<TicketFullDetail | null> {
  const { data: tk, error } = await sbClient
    .from('dispatch_tickets')
    .select('*')
    .eq('sc_normalized', scNormalized)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !tk) return null;
  return fetchTicketFullDetailById(String(tk.id), tk as DispatchTicketRecord);
}

export async function fetchTicketFullDetailById(
  ticketId: string,
  prefetchedTicket?: DispatchTicketRecord,
): Promise<TicketFullDetail | null> {
  const [tkRes, actRes, evRes, logRes] = await Promise.all([
    prefetchedTicket
      ? Promise.resolve({ data: prefetchedTicket, error: null })
      : sbClient.from('dispatch_tickets').select('*').eq('id', ticketId).maybeSingle(),
    sbClient
      .from('activation_submissions')
      .select('*')
      .eq('ticket_id', ticketId)
      .maybeSingle(),
    sbClient
      .from('ticket_evidences')
      .select('*')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: true }),
    sbClient
      .from('ticket_logs')
      .select('*')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: true }),
  ]);

  if (tkRes.error || !tkRes.data) return null;
  const act = actRes.data
    ? ({
        ...actRes.data,
        nomor_smooa: Array.isArray(actRes.data.nomor_smooa) ? actRes.data.nomor_smooa : [],
      } as ActivationSubmissionRecord)
    : null;

  return {
    ticket: tkRes.data as DispatchTicketRecord,
    activation: act,
    evidences: (evRes.data || []) as TicketEvidenceRecord[],
    logs: (logRes.data || []) as TicketLogRecord[],
  };
}

/**
 * Sinkronkan tiket penugasan secara halus saat SA/Admin meng-assign tim di Monitoring Order.
 */
export async function syncAssignmentTicketOnOrderSave(params: {
  order: OrderRecord;
  timId: string | null;
  timNama: string | null;
  mitra?: string | null;
  teknisi1Id?: string | null;
  teknisi1Nama?: string | null;
  teknisi2Id?: string | null;
  teknisi2Nama?: string | null;
  actorUserId?: string | null;
}): Promise<void> {
  if (!params.timId) return;
  const sc = params.order.sc_normalized;
  const sa = getOrderSA(params.order);
  const firstWo = Array.isArray(params.order.workorders)
    ? params.order.workorders[0]?.wo_number || null
    : null;

  try {
    const { data: existing } = await sbClient
      .from('dispatch_tickets')
      .select('id, workflow_stage')
      .eq('sc_normalized', sc)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const nowIso = new Date().toISOString();
    if (existing?.id) {
      const patch: Record<string, unknown> = {
        tim_id: params.timId,
        tim_nama: params.timNama,
        mitra: params.mitra || null,
        teknisi_1_id: params.teknisi1Id || null,
        teknisi_1_nama: params.teknisi1Nama || null,
        teknisi_2_id: params.teknisi2Id || null,
        teknisi_2_nama: params.teknisi2Nama || null,
        updated_at: nowIso,
      };
      if (existing.workflow_stage === 'RETURNED_TO_SA') {
        patch.workflow_stage = 'ASSIGNED_TO_TECH';
        patch.unread_for_roles = ['teknisi'];
        patch.last_activity_at = nowIso;
      }
      await sbClient.from('dispatch_tickets').update(patch).eq('id', existing.id);
    } else {
      await sbClient.from('dispatch_tickets').insert({
        ticket_no: generateTicketNo(),
        sc_normalized: sc,
        wo_number: firstWo,
        service_area: sa,
        ticket_type: 'ASSIGNMENT',
        workflow_stage: 'ASSIGNED_TO_TECH',
        tim_id: params.timId,
        tim_nama: params.timNama,
        mitra: params.mitra || null,
        teknisi_1_id: params.teknisi1Id || null,
        teknisi_1_nama: params.teknisi1Nama || null,
        teknisi_2_id: params.teknisi2Id || null,
        teknisi_2_nama: params.teknisi2Nama || null,
        assigned_by: params.actorUserId || null,
        assigned_at: nowIso,
        unread_for_roles: ['teknisi'],
        last_activity_at: nowIso,
      });
    }
  } catch {
    // Non-blocking agar simpan order eksisting tidak terganggu
  }
}

export interface ActivationSubmitInput {
  order: OrderRecord;
  existingTicket: DispatchTicketRecord | null;
  actorUserId: string;
  actorName: string;
  teamId: string | null;
  teamName: string | null;
  mitra: string | null;
  teknisi1Id: string | null;
  teknisi1Nama: string | null;
  teknisi2Id: string | null;
  teknisi2Nama: string | null;
  form: {
    id_valins: string;
    odp_real: string;
    port_odp: string;
    sisa_port_idle: number;
    bc_dc: string;
    sn_ont_lama: string;
    sn_ont_baru: string;
    stb_id: string;
    ip_cam: string;
    wifi_ext: string;
    dc: string;
    soc: string;
    precon: string;
    sclam: string;
    breket: string;
    otp: string;
    prekso: string;
    t7: string;
    ass_tiang: string;
    nomor_smooa: string[];
    odp_lat: number | null;
    odp_lng: number | null;
    cust_lat: number | null;
    cust_lng: number | null;
    distance_meters: number | null;
    alamat: string;
  };
  photos: {
    key: string;
    label: string;
    media: CompressedMediaResult;
  }[];
  historyEntry: OrderTimHistoryRecord | null;
  onProgress?: (label: string, pct: number) => void;
}

export async function submitActivationWorkflow(input: ActivationSubmitInput): Promise<{
  ticket: DispatchTicketRecord;
  nextOrder: OrderRecord;
  telegramWarning: string | null;
}> {
  const { order, existingTicket, form, photos, onProgress } = input;
  const sc = order.sc_normalized;
  const sa = getOrderSA(order);
  const firstWo = Array.isArray(order.workorders) ? order.workorders[0]?.wo_number || null : null;
  const jenisOrder = order.effective_crm_type || order.crm_order_type || getOrderCategory(order);

  onProgress?.('Memvalidasi kode BC DC...', 5);
  const bcCheck = await checkBcDcAvailable(form.bc_dc, sc);
  if (!bcCheck.available) {
    throw new Error(bcCheck.reason || `BC DC ${form.bc_dc} sudah pernah digunakan.`);
  }

  const nowIso = new Date().toISOString();
  const ticketNo = existingTicket?.ticket_no || generateTicketNo();

  onProgress?.('Menyimpan tiket permintaan aktivasi...', 12);
  let ticket: DispatchTicketRecord;
  if (existingTicket?.id) {
    const { data, error } = await sbClient
      .from('dispatch_tickets')
      .update({
        wo_number: firstWo || existingTicket.wo_number || null,
        service_area: sa,
        ticket_type: 'AKTIVASI',
        workflow_stage: 'REQ_AKTIVASI',
        tim_id: input.teamId,
        tim_nama: input.teamName,
        mitra: input.mitra,
        teknisi_1_id: input.teknisi1Id,
        teknisi_1_nama: input.teknisi1Nama,
        teknisi_2_id: input.teknisi2Id,
        teknisi_2_nama: input.teknisi2Nama,
        submitted_by: input.actorUserId,
        submitted_by_name: input.actorName,
        submitted_at: nowIso,
        picked_by_hd: null,
        picked_by_hd_name: null,
        picked_at: null,
        unread_for_roles: ['helpdesk', 'admin'],
        last_activity_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', existingTicket.id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    ticket = data as DispatchTicketRecord;
  } else {
    const { data, error } = await sbClient
      .from('dispatch_tickets')
      .insert({
        ticket_no: ticketNo,
        sc_normalized: sc,
        wo_number: firstWo,
        service_area: sa,
        ticket_type: 'AKTIVASI',
        workflow_stage: 'REQ_AKTIVASI',
        tim_id: input.teamId,
        tim_nama: input.teamName,
        mitra: input.mitra,
        teknisi_1_id: input.teknisi1Id,
        teknisi_1_nama: input.teknisi1Nama,
        teknisi_2_id: input.teknisi2Id,
        teknisi_2_nama: input.teknisi2Nama,
        submitted_by: input.actorUserId,
        submitted_by_name: input.actorName,
        submitted_at: nowIso,
        unread_for_roles: ['helpdesk', 'admin'],
        last_activity_at: nowIso,
        updated_at: nowIso,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    ticket = data as DispatchTicketRecord;
  }

  // Simpan 24 parameter aktivasi + GPS
  const cleanSmooa = form.nomor_smooa.map((s) => s.trim()).filter(Boolean);
  const { error: actErr } = await sbClient.from('activation_submissions').upsert(
    {
      ticket_id: ticket.id,
      sc_normalized: sc,
      id_valins: form.id_valins.trim(),
      jenis_order: jenisOrder,
      wonum: firstWo,
      odp_real: form.odp_real.trim(),
      port_odp: form.port_odp.trim(),
      sisa_port_idle: Number.isFinite(form.sisa_port_idle) ? form.sisa_port_idle : 0,
      bc_dc: form.bc_dc.trim().toUpperCase(),
      sn_ont_lama: form.sn_ont_lama.trim() || null,
      sn_ont_baru: form.sn_ont_baru.trim().toUpperCase(),
      stb_id: form.stb_id.trim() || null,
      ip_cam: form.ip_cam.trim() || null,
      wifi_ext: form.wifi_ext.trim() || null,
      dc: form.dc.trim() || null,
      soc: form.soc.trim() || null,
      precon: form.precon.trim() || null,
      sclam: form.sclam.trim() || null,
      breket: form.breket.trim() || null,
      otp: form.otp.trim() || null,
      prekso: form.prekso.trim() || null,
      t7: form.t7.trim() || null,
      ass_tiang: form.ass_tiang.trim() || null,
      nomor_smooa: cleanSmooa,
      mitra: input.mitra,
      nama_tim: input.teamName,
      nama_teknisi_1: input.teknisi1Nama,
      nama_teknisi_2: input.teknisi2Nama,
      odp_lat: form.odp_lat,
      odp_lng: form.odp_lng,
      cust_lat: form.cust_lat,
      cust_lng: form.cust_lng,
      distance_meters: form.distance_meters,
      alamat: form.alamat.trim() || null,
      created_by: input.actorUserId,
      updated_at: nowIso,
    },
    { onConflict: 'ticket_id' },
  );
  if (actErr) throw new Error(`Gagal menyimpan parameter aktivasi: ${actErr.message}`);

  // Upload foto eviden satu per satu ke Google Drive
  const uploadedForTelegram: {
    drive_file_id: string;
    media_type: 'image' | 'video';
    evidence_label: string;
  }[] = [];
  const uploadedKeys = new Set<string>();
  const evidenceRows: Record<string, unknown>[] = [];

  for (let i = 0; i < photos.length; i++) {
    const item = photos[i];
    const pct = 18 + Math.round(((i + 1) / Math.max(1, photos.length)) * 58);
    onProgress?.(`Mengunggah ${item.label} (${i + 1}/${photos.length}) ke Drive...`, pct);

    const drv = await uploadEvidenceToDrive({
      base64: item.media.base64,
      mimeType: item.media.mimeType,
      fileName: `${String(i + 1).padStart(2, '0')}_${item.key}_${sc}.jpg`,
      serviceArea: sa,
      ticketNo: ticket.ticket_no,
      scNormalized: sc,
    });

    uploadedKeys.add(item.key);
    uploadedForTelegram.push({
      drive_file_id: drv.drive_file_id,
      media_type: 'image',
      evidence_label: item.label,
    });
    evidenceRows.push({
      ticket_id: ticket.id,
      sc_normalized: sc,
      evidence_key: item.key,
      evidence_label: item.label,
      media_type: 'image',
      drive_file_id: drv.drive_file_id,
      drive_url: drv.drive_url,
      preview_url: drv.preview_url,
      mime_type: drv.mime_type,
      file_size_bytes: drv.size_bytes,
      uploaded_by: input.actorUserId,
    });
  }

  if (evidenceRows.length > 0) {
    const { error: evErr } = await sbClient.from('ticket_evidences').insert(evidenceRows);
    if (evErr) throw new Error(`Eviden tersimpan di Drive, tetapi gagal dicatat di DB: ${evErr.message}`);
  }

  // Update status GLOBAL order otomatis menjadi OGP (kecuali bila sistem sudah PS)
  onProgress?.('Memperbarui status order menjadi OGP...', 82);
  const curEffStatus = getEffectiveStatus(order);
  const shouldSetOgp = curEffStatus !== 'PS';
  const orderPatch = {
    ...(shouldSetOgp ? { status_manual: 'OGP', ps_date_manual: null } : {}),
    odp_manual: form.odp_real.trim() || order.odp_manual || null,
    tim_id: input.teamId || order.tim_id || null,
    tim_nama: input.teamName || order.tim_nama || null,
  };

  const nextOrder: OrderRecord = {
    ...order,
    ...orderPatch,
    odp_display: orderPatch.odp_manual || order.odp_system || '',
    tim_display: orderPatch.tim_nama || '',
    updated_at: nowIso,
  };

  await updateOrderManual(sc, orderPatch, input.historyEntry);

  // Catat log submit aktivasi
  await sbClient.from('ticket_logs').insert({
    ticket_id: ticket.id,
    sc_normalized: sc,
    action_type: 'SUBMIT_AKTIVASI',
    from_stage: existingTicket?.workflow_stage || 'ASSIGNED_TO_TECH',
    to_stage: 'REQ_AKTIVASI',
    actor_user_id: input.actorUserId,
    actor_name: input.actorName,
    actor_role: 'teknisi',
    source_channel: 'WEB',
    message: `Permintaan aktivasi dikirim (${ticket.ticket_no}) • SN ONT: ${form.sn_ont_baru.trim().toUpperCase()} • BC DC: ${form.bc_dc.trim().toUpperCase()}`,
  });

  // Kirim MediaGroup ke Group Aktivasi Telegram sesuai Service Area
  onProgress?.('Mengirim MediaGroup REQ AKTIVASI ke Group Telegram...', 90);
  const caption = buildActivationTelegramCaption({
    ticketNo: ticket.ticket_no,
    scNormalized: sc,
    woNumber: firstWo,
    snOntBaru: form.sn_ont_baru.trim().toUpperCase(),
    serviceNo: order.service_no,
    odpLat: form.odp_lat,
    odpLng: form.odp_lng,
    custLat: form.cust_lat,
    custLng: form.cust_lng,
    distanceMeters: form.distance_meters,
    alamat: form.alamat.trim(),
    uploadedKeys,
    updatedByName: input.actorName,
    teamName: input.teamName,
  });

  let telegramWarning: string | null = null;
  try {
    const tgRes = await sendTelegramMediaGroup({
      ticketId: ticket.id,
      serviceArea: sa,
      groupType: 'AKTIVASI',
      caption,
      mediaItems: uploadedForTelegram,
    });
    if (tgRes.primary_chat_id) {
      ticket = {
        ...ticket,
        telegram_chat_id: tgRes.primary_chat_id,
        telegram_message_id: tgRes.primary_message_id,
      };
    }
  } catch (err) {
    telegramWarning = err instanceof Error ? err.message : 'Gagal mengirim ke Group Telegram.';
  }

  onProgress?.('Selesai!', 100);
  return { ticket, nextOrder, telegramWarning };
}

export interface KendalaSubmitInput {
  order: OrderRecord;
  existingTicket: DispatchTicketRecord | null;
  actorUserId: string;
  actorName: string;
  teamId: string | null;
  teamName: string | null;
  mitra: string | null;
  teknisi1Id: string | null;
  teknisi1Nama: string | null;
  teknisi2Id: string | null;
  teknisi2Nama: string | null;
  kendalaSub: string;
  keterangan: string;
  catatan: string;
  mediaFiles: {
    id: string;
    label: string;
    media: CompressedMediaResult;
  }[];
  historyEntry: OrderTimHistoryRecord | null;
  onProgress?: (label: string, pct: number) => void;
}

export async function submitKendalaWorkflow(input: KendalaSubmitInput): Promise<{
  ticket: DispatchTicketRecord;
  nextOrder: OrderRecord;
  telegramWarning: string | null;
}> {
  const { order, existingTicket, mediaFiles, onProgress } = input;
  const sc = order.sc_normalized;
  const sa = getOrderSA(order);
  const firstWo = Array.isArray(order.workorders) ? order.workorders[0]?.wo_number || null : null;
  const kendalaKat = getKendalaCategory(input.kendalaSub);
  const nowIso = new Date().toISOString();
  const ticketNo = existingTicket?.ticket_no || generateTicketNo();

  onProgress?.('Menyimpan tiket kendala...', 12);
  let ticket: DispatchTicketRecord;
  const ticketBody = {
    wo_number: firstWo || existingTicket?.wo_number || null,
    service_area: sa,
    ticket_type: 'KENDALA' as const,
    workflow_stage: 'KENDALA_REVIEW_SA' as const,
    tim_id: input.teamId,
    tim_nama: input.teamName,
    mitra: input.mitra,
    teknisi_1_id: input.teknisi1Id,
    teknisi_1_nama: input.teknisi1Nama,
    teknisi_2_id: input.teknisi2Id,
    teknisi_2_nama: input.teknisi2Nama,
    submitted_by: input.actorUserId,
    submitted_by_name: input.actorName,
    submitted_at: nowIso,
    kendala_kategori: kendalaKat,
    kendala_sub: input.kendalaSub,
    kendala_keterangan: input.keterangan.trim(),
    kendala_catatan: input.catatan.trim() || null,
    unread_for_roles: ['service_area', 'admin'],
    last_activity_at: nowIso,
    updated_at: nowIso,
  };

  if (existingTicket?.id) {
    const { data, error } = await sbClient
      .from('dispatch_tickets')
      .update(ticketBody)
      .eq('id', existingTicket.id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    ticket = data as DispatchTicketRecord;
  } else {
    const { data, error } = await sbClient
      .from('dispatch_tickets')
      .insert({ ...ticketBody, ticket_no: ticketNo })
      .select()
      .single();
    if (error) throw new Error(error.message);
    ticket = data as DispatchTicketRecord;
  }

  // Upload eviden foto/video ke Google Drive
  const uploadedForTelegram: {
    drive_file_id: string;
    media_type: 'image' | 'video';
    evidence_label: string;
  }[] = [];
  const evidenceRows: Record<string, unknown>[] = [];

  for (let i = 0; i < mediaFiles.length; i++) {
    const item = mediaFiles[i];
    const pct = 18 + Math.round(((i + 1) / Math.max(1, mediaFiles.length)) * 58);
    onProgress?.(`Mengunggah eviden ${i + 1}/${mediaFiles.length} ke Drive...`, pct);

    const drv = await uploadEvidenceToDrive({
      base64: item.media.base64,
      mimeType: item.media.mimeType,
      fileName: `kendala_${String(i + 1).padStart(2, '0')}_${sc}_${item.media.fileName}`,
      serviceArea: sa,
      ticketNo: ticket.ticket_no,
      scNormalized: sc,
    });

    uploadedForTelegram.push({
      drive_file_id: drv.drive_file_id,
      media_type: item.media.mediaType,
      evidence_label: item.label,
    });
    evidenceRows.push({
      ticket_id: ticket.id,
      sc_normalized: sc,
      evidence_key: `kendala_${i + 1}`,
      evidence_label: item.label,
      media_type: item.media.mediaType,
      drive_file_id: drv.drive_file_id,
      drive_url: drv.drive_url,
      preview_url: drv.preview_url,
      mime_type: drv.mime_type,
      file_size_bytes: drv.size_bytes,
      uploaded_by: input.actorUserId,
    });
  }

  if (evidenceRows.length > 0) {
    const { error: evErr } = await sbClient.from('ticket_evidences').insert(evidenceRows);
    if (evErr) throw new Error(`Eviden tersimpan di Drive, tetapi gagal dicatat di DB: ${evErr.message}`);
  }

  // Update order kendala fields & status (tidak menimpa bila sistem sudah PS)
  onProgress?.('Memperbarui data kendala order...', 82);
  const curEffStatus = getEffectiveStatus(order);
  const orderPatch = {
    ...(curEffStatus !== 'PS' ? { status_manual: 'KENDALA', ps_date_manual: null } : {}),
    kendala_kategori: kendalaKat,
    kendala_sub: input.kendalaSub,
    keterangan_manual: input.keterangan.trim() || null,
    detail_kendala_manual: input.catatan.trim() || null,
    tim_id: input.teamId || order.tim_id || null,
    tim_nama: input.teamName || order.tim_nama || null,
  };

  const nextOrder: OrderRecord = {
    ...order,
    ...orderPatch,
    tim_display: orderPatch.tim_nama || '',
    updated_at: nowIso,
  };

  await updateOrderManual(sc, orderPatch, input.historyEntry);

  // Catat log kendala
  await sbClient.from('ticket_logs').insert({
    ticket_id: ticket.id,
    sc_normalized: sc,
    action_type: 'SUBMIT_KENDALA',
    from_stage: existingTicket?.workflow_stage || 'ASSIGNED_TO_TECH',
    to_stage: 'KENDALA_REVIEW_SA',
    actor_user_id: input.actorUserId,
    actor_name: input.actorName,
    actor_role: 'teknisi',
    source_channel: 'WEB',
    message: `[${input.kendalaSub}] ${input.keterangan.trim()}${input.catatan.trim() ? ` — ${input.catatan.trim()}` : ''}`,
  });

  // Kirim MediaGroup ke Group Kendala Telegram sesuai Service Area
  onProgress?.('Mengirim laporan ke Group Kendala Telegram...', 90);
  const caption = buildKendalaTelegramCaption({
    ticketNo: ticket.ticket_no,
    scNormalized: sc,
    woNumber: firstWo,
    customerName: order.customer_name,
    serviceArea: sa,
    workzone: order.workzone,
    odpDisplay: order.odp_display,
    kendalaKategori: kendalaKat,
    kendalaSub: input.kendalaSub,
    keterangan: input.keterangan.trim(),
    catatan: input.catatan.trim(),
    evidenceCount: uploadedForTelegram.length,
    updatedByName: input.actorName,
    teamName: input.teamName,
  });

  let telegramWarning: string | null = null;
  try {
    const tgRes = await sendTelegramMediaGroup({
      ticketId: ticket.id,
      serviceArea: sa,
      groupType: 'KENDALA',
      caption,
      mediaItems: uploadedForTelegram,
    });
    if (tgRes.primary_chat_id) {
      ticket = {
        ...ticket,
        telegram_chat_id: tgRes.primary_chat_id,
        telegram_message_id: tgRes.primary_message_id,
      };
    }
  } catch (err) {
    telegramWarning = err instanceof Error ? err.message : 'Gagal mengirim ke Group Kendala Telegram.';
  }

  onProgress?.('Selesai!', 100);
  return { ticket, nextOrder, telegramWarning };
}

export async function sendTechnicianWebReply(params: {
  ticket: DispatchTicketRecord;
  message: string;
  actorUserId: string;
  actorName: string;
}): Promise<void> {
  const cleanMsg = params.message.trim();
  if (!cleanMsg) return;

  const formatted = `[Teknisi - ${params.actorName}]: ${cleanMsg}`;

  if (params.ticket.telegram_chat_id) {
    await sendTelegramTicketReply({
      ticketId: params.ticket.id,
      message: formatted,
      logActionType: 'TECH_REPLY',
      saveLog: true,
    });
  } else {
    const { error } = await sbClient.from('ticket_logs').insert({
      ticket_id: params.ticket.id,
      sc_normalized: params.ticket.sc_normalized,
      action_type: 'TECH_REPLY',
      actor_user_id: params.actorUserId,
      actor_name: params.actorName,
      actor_role: 'teknisi',
      source_channel: 'WEB',
      message: cleanMsg,
    });
    if (error) throw new Error(error.message);
  }

  const targetRoles =
    params.ticket.ticket_type === 'KENDALA' ? ['service_area', 'admin'] : ['helpdesk', 'admin'];
  const nextUnread = Array.from(new Set([...(params.ticket.unread_for_roles || []), ...targetRoles]));
  await sbClient
    .from('dispatch_tickets')
    .update({
      unread_for_roles: nextUnread,
      last_activity_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.ticket.id);
}
