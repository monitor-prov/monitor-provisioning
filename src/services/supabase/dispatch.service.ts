import { sbClient } from './client';
import {
  notifyTelegramPsCompleted,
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

  // LANGKAH 1: Unggah SEMUA foto eviden ke Google Drive terlebih dahulu.
  // Jika sesi/jaringan gagal di tengah upload, tiket BELUM masuk ke REQ_AKTIVASI (aman dari tiket tanpa eviden).
  const uploadedForTelegram: {
    drive_file_id: string;
    media_type: 'image' | 'video';
    evidence_label: string;
  }[] = [];
  const uploadedKeys = new Set<string>();
  const uploadedEvidencePayloads: {
    evidence_key: string;
    evidence_label: string;
    media_type: 'image';
    drive_file_id: string;
    drive_url: string;
    preview_url: string;
    mime_type: string;
    file_size_bytes: number;
  }[] = [];

  if (photos.length > 0) {
    let doneCount = 0;
    const totalPhotos = photos.length;
    const orderedResults = new Array<{
      key: string;
      label: string;
      drv: Awaited<ReturnType<typeof uploadEvidenceToDrive>>;
    }>(totalPhotos);

    const uploadOne = async (idx: number) => {
      const item = photos[idx];
      const drv = await uploadEvidenceToDrive({
        base64: item.media.base64,
        mimeType: item.media.mimeType,
        fileName: `${String(idx + 1).padStart(2, '0')}_${item.key}_${sc}.jpg`,
        serviceArea: sa,
        ticketNo,
        scNormalized: sc,
      });
      orderedResults[idx] = { key: item.key, label: item.label, drv };
      doneCount += 1;
      const pct = 10 + Math.round((doneCount / totalPhotos) * 58);
      onProgress?.(`Mengunggah eviden (${doneCount}/${totalPhotos})...`, pct);
    };

    // Foto #1 diunggah lebih dulu agar folder periode/SA/tiket terbentuk tanpa duplikat
    onProgress?.(`Mengunggah eviden (0/${totalPhotos})...`, 10);
    await uploadOne(0);

    // Sisa foto diunggah paralel 3 sekaligus (~3x lebih cepat)
    const CONCURRENCY = 3;
    let cursor = 1;
    const workers = Array.from({ length: Math.min(CONCURRENCY, Math.max(0, totalPhotos - 1)) }, async () => {
      while (cursor < totalPhotos) {
        const idx = cursor;
        cursor += 1;
        await uploadOne(idx);
      }
    });
    await Promise.all(workers);

    for (const res of orderedResults) {
      if (!res) continue;
      uploadedKeys.add(res.key);
      uploadedForTelegram.push({
        drive_file_id: res.drv.drive_file_id,
        media_type: 'image',
        evidence_label: res.label,
      });
      uploadedEvidencePayloads.push({
        evidence_key: res.key,
        evidence_label: res.label,
        media_type: 'image',
        drive_file_id: res.drv.drive_file_id,
        drive_url: res.drv.drive_url,
        preview_url: res.drv.preview_url,
        mime_type: res.drv.mime_type,
        file_size_bytes: res.drv.size_bytes,
      });
    }
  }

  // LANGKAH 2: Setelah seluruh eviden sukses di Drive, baru simpan tiket ke REQ_AKTIVASI
  onProgress?.('Menyimpan tiket permintaan aktivasi...', 72);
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
      dc: form.dc.trim() || '0',
      soc: form.soc.trim() || '0',
      precon: form.precon.trim() || '0',
      sclam: form.sclam.trim() || '0',
      breket: form.breket.trim() || '0',
      otp: form.otp.trim() || '0',
      prekso: form.prekso.trim() || '0',
      t7: form.t7.trim() || '0',
      ass_tiang: form.ass_tiang.trim() || '0',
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

  if (uploadedEvidencePayloads.length > 0) {
    const evidenceRows = uploadedEvidencePayloads.map((ev) => ({
      ...ev,
      ticket_id: ticket.id,
      sc_normalized: sc,
      uploaded_by: input.actorUserId,
    }));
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

  // LANGKAH 1: Unggah semua foto/video kendala ke Google Drive terlebih dahulu
  const uploadedForTelegram: {
    drive_file_id: string;
    media_type: 'image' | 'video';
    evidence_label: string;
  }[] = [];
  const uploadedEvidencePayloads: {
    evidence_key: string;
    evidence_label: string;
    media_type: 'image' | 'video';
    drive_file_id: string;
    drive_url: string;
    preview_url: string;
    mime_type: string;
    file_size_bytes: number;
  }[] = [];

  if (mediaFiles.length > 0) {
    let doneCount = 0;
    const totalMedia = mediaFiles.length;
    const orderedResults = new Array<{
      idx: number;
      label: string;
      mediaType: 'image' | 'video';
      drv: Awaited<ReturnType<typeof uploadEvidenceToDrive>>;
    }>(totalMedia);

    const uploadOne = async (idx: number) => {
      const item = mediaFiles[idx];
      const drv = await uploadEvidenceToDrive({
        base64: item.media.base64,
        mimeType: item.media.mimeType,
        fileName: `kendala_${String(idx + 1).padStart(2, '0')}_${sc}_${item.media.fileName}`,
        serviceArea: sa,
        ticketNo,
        scNormalized: sc,
      });
      orderedResults[idx] = { idx, label: item.label, mediaType: item.media.mediaType, drv };
      doneCount += 1;
      const pct = 10 + Math.round((doneCount / totalMedia) * 58);
      onProgress?.(`Mengunggah eviden (${doneCount}/${totalMedia})...`, pct);
    };

    onProgress?.(`Mengunggah eviden (0/${totalMedia})...`, 10);
    await uploadOne(0);

    const CONCURRENCY = 3;
    let cursor = 1;
    const workers = Array.from({ length: Math.min(CONCURRENCY, Math.max(0, totalMedia - 1)) }, async () => {
      while (cursor < totalMedia) {
        const idx = cursor;
        cursor += 1;
        await uploadOne(idx);
      }
    });
    await Promise.all(workers);

    for (const res of orderedResults) {
      if (!res) continue;
      uploadedForTelegram.push({
        drive_file_id: res.drv.drive_file_id,
        media_type: res.mediaType,
        evidence_label: res.label,
      });
      uploadedEvidencePayloads.push({
        evidence_key: `kendala_${res.idx + 1}`,
        evidence_label: res.label,
        media_type: res.mediaType,
        drive_file_id: res.drv.drive_file_id,
        drive_url: res.drv.drive_url,
        preview_url: res.drv.preview_url,
        mime_type: res.drv.mime_type,
        file_size_bytes: res.drv.size_bytes,
      });
    }
  }

  // LANGKAH 2: Setelah eviden aman di Drive, baru simpan tiket kendala ke KENDALA_REVIEW_SA
  onProgress?.('Menyimpan tiket kendala...', 74);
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

  if (uploadedEvidencePayloads.length > 0) {
    const evidenceRows = uploadedEvidencePayloads.map((ev) => ({
      ...ev,
      ticket_id: ticket.id,
      sc_normalized: sc,
      uploaded_by: input.actorUserId,
    }));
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


// ============================================================================
// FASE 4: HELPDESK WORKSPACE, ANTI-DOBEL PICKUP, CHAT 2 ARAH & AUTO-NOTIF PS
// ============================================================================

export async function fetchActiveDispatchTickets(options?: {
  serviceArea?: string | null;
  limit?: number;
}): Promise<DispatchTicketRecord[]> {
  let q = sbClient
    .from('dispatch_tickets')
    .select('*')
    .order('last_activity_at', { ascending: false })
    .limit(options?.limit ?? 300);

  if (options?.serviceArea) {
    q = q.eq('service_area', options.serviceArea);
  }

  const { data, error } = await q;
  if (error) {
    if (/relation|does not exist|schema cache/i.test(error.message)) return [];
    throw new Error(error.message);
  }
  return (data || []) as DispatchTicketRecord[];
}

export async function markTicketReadForRole(
  ticketId: string,
  roleToClear: string,
  currentUnread?: string[] | null,
): Promise<string[]> {
  const cur = Array.isArray(currentUnread) ? currentUnread : [];
  if (!cur.includes(roleToClear)) return cur;
  const nextUnread = cur.filter((r) => r !== roleToClear);
  const { error } = await sbClient
    .from('dispatch_tickets')
    .update({ unread_for_roles: nextUnread })
    .eq('id', ticketId);
  if (error) throw new Error(error.message);
  return nextUnread;
}

/**
 * Pickup Tiket oleh Helpdesk dengan pengunci atomik di PostgreSQL (anti-dobel pickup)
 * + otomatis reply pesan awal REQ AKTIVASI di Group Telegram.
 */
export async function hdPickupTicketWorkflow(ticket: DispatchTicketRecord): Promise<{
  ticket: DispatchTicketRecord;
  telegramWarning: string | null;
}> {
  const { data, error } = await sbClient.rpc('hd_pickup_ticket', {
    p_ticket_id: ticket.id,
  });
  if (error) throw new Error(error.message);

  const res = (data || {}) as {
    id?: string;
    ticket_no?: string;
    picked_by_hd_name?: string;
    telegram_chat_id?: string | null;
    telegram_message_id?: number | null;
  };

  const hdName = res.picked_by_hd_name || 'Helpdesk';
  const ticketNo = res.ticket_no || ticket.ticket_no;
  let telegramWarning: string | null = null;

  if (res.telegram_chat_id || ticket.telegram_chat_id) {
    try {
      await sendTelegramTicketReply({
        ticketId: ticket.id,
        message: `Tiket ${ticketNo} berhasil diambil oleh ${hdName}`,
        logActionType: 'HD_PICKUP',
        saveLog: false, // Log HD_PICKUP sudah dicatat otomatis oleh RPC hd_pickup_ticket
      });
    } catch (err) {
      telegramWarning =
        err instanceof Error ? err.message : 'Gagal mengirim notifikasi pickup ke Telegram.';
    }
  }

  // Ambil state terbaru tiket dari DB
  const { data: fresh } = await sbClient
    .from('dispatch_tickets')
    .select('*')
    .eq('id', ticket.id)
    .maybeSingle();

  const updatedTicket: DispatchTicketRecord = fresh
    ? (fresh as DispatchTicketRecord)
    : {
        ...ticket,
        workflow_stage: 'HD_IN_PROGRESS',
        picked_by_hd_name: hdName,
        picked_at: new Date().toISOString(),
        unread_for_roles: (ticket.unread_for_roles || []).filter((r) => r !== 'helpdesk'),
        last_activity_at: new Date().toISOString(),
      };

  return { ticket: updatedTicket, telegramWarning };
}

/**
 * Komunikasi 2 arah dari Helpdesk (Web KAWAL) -> Group Telegram (reply pesan tiket) + Log DB.
 * Mendukung percakapan berulang (> 1x) dan menyalakan notifikasi lonceng di sisi teknisi.
 */
export async function sendHelpdeskChatReply(params: {
  ticket: DispatchTicketRecord;
  message: string;
  actorUserId: string;
  actorName: string;
  actorRole?: string;
}): Promise<{ telegramWarning: string | null }> {
  const cleanMsg = params.message.trim();
  if (!cleanMsg) return { telegramWarning: null };

  const senderPrefix = params.actorRole === 'admin' ? 'Admin' : 'Helpdesk';
  const tgText = `[${senderPrefix} - ${params.actorName}]: ${cleanMsg}`;
  let telegramWarning: string | null = null;

  if (params.ticket.telegram_chat_id) {
    try {
      await sendTelegramTicketReply({
        ticketId: params.ticket.id,
        message: tgText,
        logActionType: 'HD_REPLY',
        saveLog: true,
      });
    } catch (err) {
      telegramWarning =
        err instanceof Error ? err.message : 'Gagal meneruskan pesan ke Group Telegram.';
      // Tetap simpan ke ticket_logs agar histori komunikasi tidak hilang
      await sbClient.from('ticket_logs').insert({
        ticket_id: params.ticket.id,
        sc_normalized: params.ticket.sc_normalized,
        action_type: 'HD_REPLY',
        actor_user_id: params.actorUserId,
        actor_name: params.actorName,
        actor_role: params.actorRole || 'helpdesk',
        source_channel: 'WEB',
        message: cleanMsg,
      });
    }
  } else {
    const { error } = await sbClient.from('ticket_logs').insert({
      ticket_id: params.ticket.id,
      sc_normalized: params.ticket.sc_normalized,
      action_type: 'HD_REPLY',
      actor_user_id: params.actorUserId,
      actor_name: params.actorName,
      actor_role: params.actorRole || 'helpdesk',
      source_channel: 'WEB',
      message: cleanMsg,
    });
    if (error) throw new Error(error.message);
  }

  const nextUnread = Array.from(
    new Set([
      ...(params.ticket.unread_for_roles || []).filter((r) => r !== 'helpdesk'),
      'teknisi',
    ]),
  );
  await sbClient
    .from('dispatch_tickets')
    .update({
      unread_for_roles: nextUnread,
      last_activity_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.ticket.id);

  return { telegramWarning };
}

/**
 * Helpdesk menandai order PS secara manual + Auto-Notif PS First-Wins ke Telegram.
 */
export async function hdMarkManualPsWorkflow(params: {
  ticket: DispatchTicketRecord;
  order: OrderRecord | null;
  psDateIso?: string;
  historyEntry: OrderTimHistoryRecord | null;
}): Promise<{
  ticket: DispatchTicketRecord;
  nextOrder: OrderRecord | null;
  skippedTelegram: boolean;
  telegramWarning: string | null;
}> {
  const nowIso = params.psDateIso || new Date().toISOString();
  let nextOrder: OrderRecord | null = null;

  if (params.order) {
    const orderPatch = {
      status_manual: 'PS',
      ps_date_manual: nowIso,
    };
    await updateOrderManual(params.order.sc_normalized, orderPatch, params.historyEntry);
    nextOrder = {
      ...params.order,
      ...orderPatch,
      updated_at: new Date().toISOString(),
    };
  }

  let skippedTelegram = false;
  let telegramWarning: string | null = null;
  try {
    const res = await notifyTelegramPsCompleted(params.ticket.id, 'MANUAL_HD');
    skippedTelegram = Boolean(res.skipped);
  } catch (err) {
    telegramWarning =
      err instanceof Error ? err.message : 'Order sudah PS, tetapi gagal kirim reply Telegram.';
  }

  const { data: fresh } = await sbClient
    .from('dispatch_tickets')
    .select('*')
    .eq('id', params.ticket.id)
    .maybeSingle();

  const updatedTicket: DispatchTicketRecord = fresh
    ? (fresh as DispatchTicketRecord)
    : {
        ...params.ticket,
        workflow_stage: 'PS_COMPLETED',
        ps_completed_at: nowIso,
        ps_source: 'MANUAL_HD',
        ps_notified_at: nowIso,
        unread_for_roles: [],
        last_activity_at: nowIso,
      };

  return { ticket: updatedTicket, nextOrder, skippedTelegram, telegramWarning };
}

/**
 * Trigger Auto-Notif PS First-Wins saat sistem BIMA / KPRO / XPRO sudah mendeteksi status PS.
 */
export async function syncSystemPsForTicket(
  ticketId: string,
  systemSource: 'BIMA' | 'KPRO' | 'XPRO',
): Promise<{ skipped: boolean }> {
  const res = await notifyTelegramPsCompleted(ticketId, systemSource);
  return { skipped: Boolean(res.skipped) };
}

/**
 * Format salinan cepat seluruh parameter aktivasi untuk copy-paste Helpdesk.
 */
export function formatActivationParamsCopyText(
  ticket: DispatchTicketRecord,
  act: ActivationSubmissionRecord,
  order?: OrderRecord | null,
): string {
  const lines = [
    `Nomor Tiket: ${ticket.ticket_no}`,
    `SC/ORDER: ${ticket.sc_normalized}${ticket.wo_number ? ` / ${ticket.wo_number}` : ''}`,
    `Pelanggan: ${order?.customer_name || '-'}`,
    `Service Area: ${ticket.service_area}${order?.workzone ? ` (${order.workzone})` : ''}`,
    `ID VALINS: ${act.id_valins}`,
    `JENIS ORDER: ${act.jenis_order || '-'}`,
    `ODP SISTEM: ${order?.odp_system || '-'}`,
    `ODP REAL LAPANGAN: ${act.odp_real}`,
    `PORT ODP: ${act.port_odp} (Sisa Idle: ${act.sisa_port_idle})`,
    `BC DC: ${act.bc_dc}`,
    ...(act.sn_ont_lama ? [`SN ONT LAMA: ${act.sn_ont_lama}`] : []),
    `SN ONT BARU: ${act.sn_ont_baru}`,
  ];
  if (act.stb_id) lines.push(`STB ID: ${act.stb_id}`);
  if (act.ip_cam) lines.push(`IP CAM: ${act.ip_cam}`);
  if (act.wifi_ext) lines.push(`WIFI EXT: ${act.wifi_ext}`);
  if (act.nomor_smooa.length > 0) lines.push(`NOMOR SMOOA: ${act.nomor_smooa.join(', ')}`);

  const materials = [
    act.dc ? `DC:${act.dc}` : null,
    act.soc ? `SOC:${act.soc}` : null,
    act.precon ? `PRECON:${act.precon}` : null,
    act.sclam ? `SCLAM:${act.sclam}` : null,
    act.breket ? `BREKET:${act.breket}` : null,
    act.otp ? `OTP:${act.otp}` : null,
    act.prekso ? `PREKSO:${act.prekso}` : null,
    act.t7 ? `T7:${act.t7}` : null,
    act.ass_tiang ? `ACC TIANG:${act.ass_tiang}` : null,
  ].filter(Boolean);
  if (materials.length > 0) lines.push(`MATERIAL: ${materials.join(' | ')}`);

  lines.push(
    `TIM / MITRA: ${act.nama_tim || ticket.tim_nama || '-'} (${act.mitra || ticket.mitra || '-'})`,
  );
  lines.push(
    `TEKNISI: ${[act.nama_teknisi_1 || ticket.teknisi_1_nama, act.nama_teknisi_2 || ticket.teknisi_2_nama].filter(Boolean).join(' / ') || '-'}`,
  );
  if (act.odp_lat != null && act.odp_lng != null) {
    lines.push(`LOKASI ODP: ${act.odp_lat.toFixed(6)},${act.odp_lng.toFixed(6)}`);
  }
  if (act.cust_lat != null && act.cust_lng != null) {
    lines.push(`LOKASI RUMAH: ${act.cust_lat.toFixed(6)},${act.cust_lng.toFixed(6)}`);
  }
  if (act.distance_meters != null) {
    lines.push(`JARAK ODP: ${act.distance_meters} meter`);
  }
  if (act.alamat) lines.push(`ALAMAT: ${act.alamat}`);

  return lines.join('\n');
}


// ============================================================================
// FASE 5: REVIEW KENDALA BERTINGKAT (SA -> OC3/TIF -> TSEL & CANCLWORK)
// ============================================================================

export type SaKendalaDecision = 'RETURN_TECH' | 'ESCALATE_OC3_TIF' | 'ESCALATE_TSEL_CUST_IZIN';

export async function saReviewKendalaWorkflow(params: {
  ticket: DispatchTicketRecord;
  decision: SaKendalaDecision;
  note: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}): Promise<DispatchTicketRecord> {
  const nowIso = new Date().toISOString();
  const cleanNote = params.note.trim();

  let nextStage: DispatchTicketRecord['workflow_stage'];
  let unreadRoles: string[];
  let actionType: string;

  if (params.decision === 'RETURN_TECH') {
    nextStage = 'RETURNED_TO_TECH';
    unreadRoles = ['teknisi'];
    actionType = 'SA_RETURN_TECH';
  } else if (params.decision === 'ESCALATE_TSEL_CUST_IZIN') {
    nextStage = 'ESCALATED_TSEL_CUST_IZIN';
    unreadRoles = ['tsel', 'admin'];
    actionType = 'SA_ESCALATE_TSEL';
  } else {
    nextStage = 'ESCALATED_OC3_TIF';
    unreadRoles = ['oc3', 'tif', 'admin'];
    actionType = 'SA_APPROVE_OC3_TIF';
  }

  const { data, error } = await sbClient
    .from('dispatch_tickets')
    .update({
      workflow_stage: nextStage,
      sa_reviewed_by: params.actorUserId,
      sa_reviewed_by_name: params.actorName,
      sa_reviewed_at: nowIso,
      sa_review_note: cleanNote || null,
      unread_for_roles: unreadRoles,
      last_activity_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.ticket.id)
    .select()
    .single();

  if (error) throw new Error(error.message);

  await sbClient.from('ticket_logs').insert({
    ticket_id: params.ticket.id,
    sc_normalized: params.ticket.sc_normalized,
    action_type: actionType,
    from_stage: params.ticket.workflow_stage,
    to_stage: nextStage,
    actor_user_id: params.actorUserId,
    actor_name: params.actorName,
    actor_role: params.actorRole,
    source_channel: 'WEB',
    message: cleanNote || actionType,
  });

  return data as DispatchTicketRecord;
}

export type Oc3TifDecision = 'RETURN_SA' | 'ESCALATE_TSEL_JT' | 'ESCALATE_TSEL_CANCEL';

export async function oc3TifReviewWorkflow(params: {
  ticket: DispatchTicketRecord;
  decision: Oc3TifDecision;
  jtType?: 'PT2' | 'PT3' | 'PT4' | null;
  note: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}): Promise<DispatchTicketRecord> {
  const nowIso = new Date().toISOString();
  const cleanNote = params.note.trim();

  let nextStage: DispatchTicketRecord['workflow_stage'];
  let unreadRoles: string[];
  let actionType: string;

  if (params.decision === 'RETURN_SA') {
    nextStage = 'RETURNED_TO_SA';
    unreadRoles = ['service_area', 'admin'];
    actionType = 'OC3_TIF_RETURN_SA';
  } else if (params.decision === 'ESCALATE_TSEL_JT') {
    nextStage = 'ESCALATED_TSEL_JT';
    unreadRoles = ['tsel', 'admin'];
    actionType = `OC3_TIF_JT_${params.jtType || 'PT2'}`;
  } else {
    nextStage = 'ESCALATED_TSEL_CANCEL';
    unreadRoles = ['tsel', 'admin'];
    actionType = 'OC3_TIF_NO_SOLUTION';
  }

  const { data, error } = await sbClient
    .from('dispatch_tickets')
    .update({
      workflow_stage: nextStage,
      jt_type: params.decision === 'ESCALATE_TSEL_JT' ? (params.jtType || 'PT2') : null,
      oc3_tif_reviewed_by: params.actorUserId,
      oc3_tif_reviewed_by_name: params.actorName,
      oc3_tif_reviewed_role: params.actorRole,
      oc3_tif_reviewed_at: nowIso,
      oc3_tif_note: cleanNote || null,
      unread_for_roles: unreadRoles,
      last_activity_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.ticket.id)
    .select()
    .single();

  if (error) throw new Error(error.message);

  await sbClient.from('ticket_logs').insert({
    ticket_id: params.ticket.id,
    sc_normalized: params.ticket.sc_normalized,
    action_type: actionType,
    from_stage: params.ticket.workflow_stage,
    to_stage: nextStage,
    actor_user_id: params.actorUserId,
    actor_name: params.actorName,
    actor_role: params.actorRole,
    source_channel: 'WEB',
    message: cleanNote || actionType,
    metadata: params.jtType ? { jt_type: params.jtType } : {},
  });

  return data as DispatchTicketRecord;
}

export type TselDecision = 'RETURN_SA' | 'CANCLWORK';

export async function tselReviewWorkflow(params: {
  ticket: DispatchTicketRecord;
  decision: TselDecision;
  note: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}): Promise<DispatchTicketRecord> {
  const nowIso = new Date().toISOString();
  const cleanNote = params.note.trim();

  const nextStage: DispatchTicketRecord['workflow_stage'] =
    params.decision === 'RETURN_SA' ? 'RETURNED_TO_SA' : 'CANCLWORK_RECOMMENDED';
  const unreadRoles = params.decision === 'RETURN_SA' ? ['service_area', 'admin'] : ['service_area'];
  const actionType = params.decision === 'RETURN_SA' ? 'TSEL_RETURN_SA' : 'TSEL_CANCLWORK';

  const { data, error } = await sbClient
    .from('dispatch_tickets')
    .update({
      workflow_stage: nextStage,
      tsel_reviewed_by: params.actorUserId,
      tsel_reviewed_by_name: params.actorName,
      tsel_reviewed_at: nowIso,
      tsel_decision: params.decision,
      tsel_note: cleanNote || null,
      unread_for_roles: unreadRoles,
      last_activity_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.ticket.id)
    .select()
    .single();

  if (error) throw new Error(error.message);

  await sbClient.from('ticket_logs').insert({
    ticket_id: params.ticket.id,
    sc_normalized: params.ticket.sc_normalized,
    action_type: actionType,
    from_stage: params.ticket.workflow_stage,
    to_stage: nextStage,
    actor_user_id: params.actorUserId,
    actor_name: params.actorName,
    actor_role: params.actorRole,
    source_channel: 'WEB',
    message: cleanNote || actionType,
  });

  return data as DispatchTicketRecord;
}


// ============================================================================
// VALINS AKHIR: REQUEST OLEH HD & MANUAL BYPASS (HD / ADMIN)
// ============================================================================

export async function hdRequestValinsFinalWorkflow(params: {
  ticket: DispatchTicketRecord;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}): Promise<{ ticket: DispatchTicketRecord; telegramWarning: string | null }> {
  const nowIso = new Date().toISOString();
  const nextUnread = Array.from(
    new Set([...(params.ticket.unread_for_roles || []).filter((r) => r !== 'helpdesk'), 'teknisi']),
  );

  const { data, error } = await sbClient
    .from('dispatch_tickets')
    .update({
      valins_final_status: 'REQUESTED',
      valins_final_requested_at: nowIso,
      valins_final_requested_by: params.actorUserId,
      unread_for_roles: nextUnread,
      last_activity_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.ticket.id)
    .select()
    .single();
  if (error) throw new Error(error.message);

  const msg = `📸 [Valins Akhir] Mohon kirim screenshot eviden Valins Akhir untuk ${params.ticket.ticket_no} / ${params.ticket.sc_normalized} (bisa via Web KAWAL atau reply foto di pesan ini).`;
  let telegramWarning: string | null = null;
  if (params.ticket.telegram_chat_id) {
    try {
      await sendTelegramTicketReply({
        ticketId: params.ticket.id,
        message: msg,
        logActionType: 'VALINS_FINAL_REQUESTED',
        saveLog: true,
      });
    } catch (err) {
      telegramWarning = err instanceof Error ? err.message : 'Gagal kirim permintaan ke Telegram.';
      await sbClient.from('ticket_logs').insert({
        ticket_id: params.ticket.id,
        sc_normalized: params.ticket.sc_normalized,
        action_type: 'VALINS_FINAL_REQUESTED',
        actor_user_id: params.actorUserId,
        actor_name: params.actorName,
        actor_role: params.actorRole,
        source_channel: 'WEB',
        message: msg,
      });
    }
  } else {
    await sbClient.from('ticket_logs').insert({
      ticket_id: params.ticket.id,
      sc_normalized: params.ticket.sc_normalized,
      action_type: 'VALINS_FINAL_REQUESTED',
      actor_user_id: params.actorUserId,
      actor_name: params.actorName,
      actor_role: params.actorRole,
      source_channel: 'WEB',
      message: msg,
    });
  }

  return { ticket: data as DispatchTicketRecord, telegramWarning };
}

export async function hdBypassValinsFinalWorkflow(params: {
  ticket: DispatchTicketRecord;
  manualValinsId: string;
  reason: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}): Promise<{ ticket: DispatchTicketRecord; telegramWarning: string | null }> {
  const nowIso = new Date().toISOString();
  const cleanId = params.manualValinsId.trim();
  const cleanReason = params.reason.trim();
  if (!cleanId) throw new Error('ID VALINS manual wajib diisi.');

  const nextUnread = (params.ticket.unread_for_roles || []).filter((r) => r !== 'teknisi');
  const { data, error } = await sbClient
    .from('dispatch_tickets')
    .update({
      valins_final_status: 'BYPASSED',
      valins_final_manual_id: cleanId,
      valins_final_bypassed_by: params.actorUserId,
      valins_final_bypassed_by_name: params.actorName,
      valins_final_bypass_note: cleanReason || 'Bypass manual',
      valins_final_verified_at: nowIso,
      unread_for_roles: nextUnread,
      last_activity_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.ticket.id)
    .select()
    .single();
  if (error) throw new Error(error.message);

  const msg = `✅ [Bypass Valins Manual] ${params.ticket.ticket_no} dinyatakan CLEAR oleh ${params.actorName} (${params.actorRole.toUpperCase()}) — ID VALINS: ${cleanId}${cleanReason ? ` (${cleanReason})` : ''}.`;
  let telegramWarning: string | null = null;
  if (params.ticket.telegram_chat_id) {
    try {
      await sendTelegramTicketReply({
        ticketId: params.ticket.id,
        message: msg,
        logActionType: 'VALINS_FINAL_BYPASSED',
        saveLog: true,
      });
    } catch (err) {
      telegramWarning = err instanceof Error ? err.message : 'Gagal kirim info bypass ke Telegram.';
      await sbClient.from('ticket_logs').insert({
        ticket_id: params.ticket.id,
        sc_normalized: params.ticket.sc_normalized,
        action_type: 'VALINS_FINAL_BYPASSED',
        actor_user_id: params.actorUserId,
        actor_name: params.actorName,
        actor_role: params.actorRole,
        source_channel: 'WEB',
        message: msg,
      });
    }
  } else {
    await sbClient.from('ticket_logs').insert({
      ticket_id: params.ticket.id,
      sc_normalized: params.ticket.sc_normalized,
      action_type: 'VALINS_FINAL_BYPASSED',
      actor_user_id: params.actorUserId,
      actor_name: params.actorName,
      actor_role: params.actorRole,
      source_channel: 'WEB',
      message: msg,
    });
  }

  return { ticket: data as DispatchTicketRecord, telegramWarning };
}


export async function hdRejectValinsFinalWorkflow(params: {
  ticket: DispatchTicketRecord;
  reason: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}): Promise<{ ticket: DispatchTicketRecord; telegramWarning: string | null }> {
  const nowIso = new Date().toISOString();
  const cleanReason = params.reason.trim() || 'Eviden Valins Akhir tidak sesuai';
  const nextUnread = Array.from(
    new Set([...(params.ticket.unread_for_roles || []).filter((r) => r !== 'helpdesk'), 'teknisi']),
  );

  const { data, error } = await sbClient
    .from('dispatch_tickets')
    .update({
      valins_final_status: 'MISMATCH',
      valins_final_verified_at: null,
      unread_for_roles: nextUnread,
      last_activity_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.ticket.id)
    .select()
    .single();
  if (error) throw new Error(error.message);

  const msg = `❌ [Verifikasi HD/Admin] Eviden Valins Akhir DITOLAK oleh ${params.actorName} untuk ${params.ticket.ticket_no} / ${params.ticket.sc_normalized} (${cleanReason}). Mohon kirim ulang screenshot Valins Akhir yang sesuai.`;
  let telegramWarning: string | null = null;
  if (params.ticket.telegram_chat_id) {
    try {
      await sendTelegramTicketReply({
        ticketId: params.ticket.id,
        message: msg,
        logActionType: 'VALINS_FINAL_REJECTED',
        saveLog: true,
      });
    } catch (err) {
      telegramWarning = err instanceof Error ? err.message : 'Gagal kirim info penolakan ke Telegram.';
      await sbClient.from('ticket_logs').insert({
        ticket_id: params.ticket.id,
        sc_normalized: params.ticket.sc_normalized,
        action_type: 'VALINS_FINAL_REJECTED',
        actor_user_id: params.actorUserId,
        actor_name: params.actorName,
        actor_role: params.actorRole,
        source_channel: 'WEB',
        message: msg,
      });
    }
  } else {
    await sbClient.from('ticket_logs').insert({
      ticket_id: params.ticket.id,
      sc_normalized: params.ticket.sc_normalized,
      action_type: 'VALINS_FINAL_REJECTED',
      actor_user_id: params.actorUserId,
      actor_name: params.actorName,
      actor_role: params.actorRole,
      source_channel: 'WEB',
      message: msg,
    });
  }

  return { ticket: data as DispatchTicketRecord, telegramWarning };
}


// ============================================================================
// FASE 6: REVISI PARAMETER PARSIAL & BATAL ACT / REVOKE
// ============================================================================

export async function hdRequestRevisionWorkflow(params: {
  ticket: DispatchTicketRecord;
  fields: string[];
  note: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}): Promise<{ ticket: DispatchTicketRecord; telegramWarning: string | null }> {
  if (!params.fields.length) throw new Error('Pilih minimal 1 parameter yang perlu direvisi.');
  const nowIso = new Date().toISOString();
  const cleanNote = params.note.trim();
  const nextUnread = Array.from(
    new Set([...(params.ticket.unread_for_roles || []).filter((r) => r !== 'helpdesk'), 'teknisi']),
  );

  const { data, error } = await sbClient
    .from('dispatch_tickets')
    .update({
      revision_requested_fields: params.fields,
      revision_note: cleanNote || 'Mohon perbaiki parameter yang ditandai.',
      revision_requested_at: nowIso,
      unread_for_roles: nextUnread,
      last_activity_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.ticket.id)
    .select()
    .single();
  if (error) throw new Error(error.message);

  const fieldList = params.fields.map((f) => f.toUpperCase()).join(', ');
  const msg = `✏️ [Revisi Parameter] ${params.ticket.ticket_no} / ${params.ticket.sc_normalized}\nParameter: ${fieldList}${cleanNote ? `\nCatatan: ${cleanNote}` : ''}\nSilakan teknisi perbaiki di Web KAWAL (tanpa upload ulang foto).`;

  let telegramWarning: string | null = null;
  if (params.ticket.telegram_chat_id) {
    try {
      await sendTelegramTicketReply({
        ticketId: params.ticket.id,
        message: msg,
        logActionType: 'REVISION_REQUESTED',
        saveLog: true,
      });
    } catch (err) {
      telegramWarning = err instanceof Error ? err.message : 'Gagal kirim info revisi ke Telegram.';
      await sbClient.from('ticket_logs').insert({
        ticket_id: params.ticket.id,
        sc_normalized: params.ticket.sc_normalized,
        action_type: 'REVISION_REQUESTED',
        actor_user_id: params.actorUserId,
        actor_name: params.actorName,
        actor_role: params.actorRole,
        source_channel: 'WEB',
        message: msg,
      });
    }
  } else {
    await sbClient.from('ticket_logs').insert({
      ticket_id: params.ticket.id,
      sc_normalized: params.ticket.sc_normalized,
      action_type: 'REVISION_REQUESTED',
      actor_user_id: params.actorUserId,
      actor_name: params.actorName,
      actor_role: params.actorRole,
      source_channel: 'WEB',
      message: msg,
    });
  }

  return { ticket: data as DispatchTicketRecord, telegramWarning };
}

export async function techSubmitRevisionWorkflow(params: {
  ticket: DispatchTicketRecord;
  updates: Record<string, string>;
  actorUserId: string;
  actorName: string;
}): Promise<{ ticket: DispatchTicketRecord; telegramWarning: string | null }> {
  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { updated_at: nowIso };
  const changes: string[] = [];

  if (params.updates.bc_dc !== undefined) {
    const cleanBc = params.updates.bc_dc.trim().toUpperCase();
    if (!cleanBc) throw new Error('BC DC tidak boleh kosong.');
    const bcCheck = await checkBcDcAvailable(cleanBc, params.ticket.sc_normalized);
    if (!bcCheck.available) {
      throw new Error(bcCheck.reason || `BC DC ${cleanBc} sudah pernah digunakan.`);
    }
    patch.bc_dc = cleanBc;
    changes.push(`BC DC: ${cleanBc}`);
  }
  if (params.updates.id_valins !== undefined) {
    patch.id_valins = params.updates.id_valins.trim();
    changes.push(`ID VALINS: ${patch.id_valins}`);
  }
  if (params.updates.odp_real !== undefined) {
    patch.odp_real = params.updates.odp_real.trim();
    changes.push(`ODP REAL: ${patch.odp_real}`);
  }
  if (params.updates.port_odp !== undefined) {
    patch.port_odp = params.updates.port_odp.trim();
    changes.push(`PORT ODP: ${patch.port_odp}`);
  }
  if (params.updates.sn_ont_baru !== undefined) {
    patch.sn_ont_baru = params.updates.sn_ont_baru.trim().toUpperCase();
    changes.push(`SN ONT BARU: ${patch.sn_ont_baru}`);
  }
  if (params.updates.sn_ont_lama !== undefined) {
    patch.sn_ont_lama = params.updates.sn_ont_lama.trim() || null;
    changes.push(`SN ONT LAMA: ${patch.sn_ont_lama || '-'}`);
  }
  if (params.updates.stb_id !== undefined) {
    patch.stb_id = params.updates.stb_id.trim() || null;
    changes.push(`STB ID: ${patch.stb_id || '-'}`);
  }
  if (params.updates.alamat !== undefined) {
    patch.alamat = params.updates.alamat.trim() || null;
    changes.push(`ALAMAT: ${patch.alamat || '-'}`);
  }

  const { error: actErr } = await sbClient
    .from('activation_submissions')
    .update(patch)
    .eq('ticket_id', params.ticket.id);
  if (actErr) throw new Error(`Gagal menyimpan revisi: ${actErr.message}`);

  const nextUnread = Array.from(
    new Set([...(params.ticket.unread_for_roles || []).filter((r) => r !== 'teknisi'), 'helpdesk', 'admin']),
  );

  const { data, error } = await sbClient
    .from('dispatch_tickets')
    .update({
      revision_requested_fields: null,
      revision_note: null,
      revision_requested_at: null,
      unread_for_roles: nextUnread,
      last_activity_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.ticket.id)
    .select()
    .single();
  if (error) throw new Error(error.message);

  const msg = `✅ [Revisi Parameter Selesai] ${params.ticket.ticket_no} oleh ${params.actorName}\n${changes.join(' | ')}`;
  let telegramWarning: string | null = null;
  if (params.ticket.telegram_chat_id) {
    try {
      await sendTelegramTicketReply({
        ticketId: params.ticket.id,
        message: msg,
        logActionType: 'REVISION_SUBMITTED',
        saveLog: true,
      });
    } catch (err) {
      telegramWarning = err instanceof Error ? err.message : 'Gagal kirim info revisi ke Telegram.';
      await sbClient.from('ticket_logs').insert({
        ticket_id: params.ticket.id,
        sc_normalized: params.ticket.sc_normalized,
        action_type: 'REVISION_SUBMITTED',
        actor_user_id: params.actorUserId,
        actor_name: params.actorName,
        actor_role: 'teknisi',
        source_channel: 'WEB',
        message: msg,
      });
    }
  } else {
    await sbClient.from('ticket_logs').insert({
      ticket_id: params.ticket.id,
      sc_normalized: params.ticket.sc_normalized,
      action_type: 'REVISION_SUBMITTED',
      actor_user_id: params.actorUserId,
      actor_name: params.actorName,
      actor_role: 'teknisi',
      source_channel: 'WEB',
      message: msg,
    });
  }

  return { ticket: data as DispatchTicketRecord, telegramWarning };
}

export async function hdRevokeTicketWorkflow(params: {
  ticket: DispatchTicketRecord;
  reason: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}): Promise<{ ticket: DispatchTicketRecord; telegramWarning: string | null }> {
  const nowIso = new Date().toISOString();
  const cleanReason = params.reason.trim() || 'REVOKE ORDER';

  const { data, error } = await sbClient
    .from('dispatch_tickets')
    .update({
      workflow_stage: 'REVOKED',
      valins_final_status: 'NONE',
      revision_requested_fields: null,
      revision_note: null,
      revoked_at: nowIso,
      revoked_by: params.actorUserId,
      revoked_by_name: params.actorName,
      revoke_reason: cleanReason,
      unread_for_roles: ['service_area', 'teknisi'],
      last_activity_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', params.ticket.id)
    .select()
    .single();
  if (error) throw new Error(error.message);

  const msg = `🚫 [BATAL ACT / REVOKE] ${params.ticket.ticket_no} / ${params.ticket.sc_normalized}\nAlasan: ${cleanReason}\nOleh: ${params.actorName} (${params.actorRole.toUpperCase()}).`;
  let telegramWarning: string | null = null;
  if (params.ticket.telegram_chat_id) {
    try {
      await sendTelegramTicketReply({
        ticketId: params.ticket.id,
        message: msg,
        logActionType: 'TICKET_REVOKED',
        saveLog: true,
      });
    } catch (err) {
      telegramWarning = err instanceof Error ? err.message : 'Gagal kirim info revoke ke Telegram.';
      await sbClient.from('ticket_logs').insert({
        ticket_id: params.ticket.id,
        sc_normalized: params.ticket.sc_normalized,
        action_type: 'TICKET_REVOKED',
        from_stage: params.ticket.workflow_stage,
        to_stage: 'REVOKED',
        actor_user_id: params.actorUserId,
        actor_name: params.actorName,
        actor_role: params.actorRole,
        source_channel: 'WEB',
        message: msg,
      });
    }
  } else {
    await sbClient.from('ticket_logs').insert({
      ticket_id: params.ticket.id,
      sc_normalized: params.ticket.sc_normalized,
      action_type: 'TICKET_REVOKED',
      from_stage: params.ticket.workflow_stage,
      to_stage: 'REVOKED',
      actor_user_id: params.actorUserId,
      actor_name: params.actorName,
      actor_role: params.actorRole,
      source_channel: 'WEB',
      message: msg,
    });
  }

  return { ticket: data as DispatchTicketRecord, telegramWarning };
}
