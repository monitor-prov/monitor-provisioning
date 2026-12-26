import { getOrderCategory } from './kawal-logic';
import type { OrderRecord, WorkflowStage } from 'src/types/kawal';

export interface ActivationPhotoSlot {
  key: string;
  label: string;
}

// 10 slot foto aktivasi sesuai urutan & penamaan operasional KAWAL
export const ACTIVATION_PHOTO_SLOTS: ActivationPhotoSlot[] = [
  { key: 'odp_terbuka', label: 'Foto ODP TERBUKA' },
  { key: 'odp_tertutup', label: 'Foto ODP TERTUTUP' },
  { key: 'bc_dc', label: 'Foto BC DC' },
  { key: 'rumah_pelanggan', label: 'Foto RUMAH PELANGGAN' },
  { key: 's_clamp', label: 'Foto S-CLAMP' },
  { key: 'otp', label: 'Foto OTP' },
  { key: 'valins_awal', label: 'Foto VALINS Awal' },
  { key: 'hasil_ukur_opm', label: 'Foto Hasil Ukur OPM' },
  { key: 'lokasi_ont', label: 'Foto LOKASI ONT' },
  { key: 'sn_ont', label: 'Foto SN ONT' },
];

export interface WorkflowStageMeta {
  label: string;
  shortLabel: string;
  badgeVariant:
    | 'lightPrimary'
    | 'lightSuccess'
    | 'lightInfo'
    | 'lightWarning'
    | 'lightSecondary'
    | 'lightError'
    | 'gray';
}

export const WORKFLOW_STAGE_META: Record<WorkflowStage, WorkflowStageMeta> = {
  ASSIGNED_TO_TECH: {
    label: 'Ditugaskan ke Teknisi',
    shortLabel: 'ASSIGNED',
    badgeVariant: 'lightPrimary',
  },
  KENDALA_REVIEW_SA: {
    label: 'Kendala — Menunggu Review SA',
    shortLabel: 'REVIEW SA',
    badgeVariant: 'lightWarning',
  },
  RETURNED_TO_TECH: {
    label: 'Dikembalikan ke Teknisi',
    shortLabel: 'RETURN TEKNISI',
    badgeVariant: 'lightError',
  },
  ESCALATED_OC3_TIF: {
    label: 'Eskalasi OC3 / TIF',
    shortLabel: 'OC3 / TIF',
    badgeVariant: 'lightWarning',
  },
  ESCALATED_TSEL_CUST_IZIN: {
    label: 'Eskalasi TSEL (Pelanggan / Izin)',
    shortLabel: 'TSEL (PLG/IZIN)',
    badgeVariant: 'lightError',
  },
  ESCALATED_TSEL_JT: {
    label: 'Eskalasi TSEL (Perlu JT)',
    shortLabel: 'TSEL (JT)',
    badgeVariant: 'lightError',
  },
  ESCALATED_TSEL_CANCEL: {
    label: 'Eskalasi TSEL (Kandidat Cancel)',
    shortLabel: 'TSEL (CANCEL)',
    badgeVariant: 'lightError',
  },
  RETURNED_TO_SA: {
    label: 'Dikembalikan ke Service Area',
    shortLabel: 'RETURN SA',
    badgeVariant: 'lightInfo',
  },
  CANCLWORK_RECOMMENDED: {
    label: 'Rekomendasi CANCLWORK (Menunggu Sistem)',
    shortLabel: 'CANCLWORK',
    badgeVariant: 'gray',
  },
  REQ_AKTIVASI: {
    label: 'Permintaan Aktivasi (Menunggu HD)',
    shortLabel: 'REQ AKTIVASI',
    badgeVariant: 'lightSecondary',
  },
  HD_IN_PROGRESS: {
    label: 'Diproses Helpdesk',
    shortLabel: 'PROSES HD',
    badgeVariant: 'lightInfo',
  },
  PS_COMPLETED: {
    label: 'Aktivasi Selesai (PS)',
    shortLabel: 'PS SELESAI',
    badgeVariant: 'lightSuccess',
  },
  REVOKED: {
    label: 'Batal ACT / Revoke',
    shortLabel: 'REVOKED',
    badgeVariant: 'gray',
  },
};

export const REVISION_FIELD_OPTIONS: { key: string; label: string }[] = [
  { key: 'id_valins', label: 'ID VALINS' },
  { key: 'odp_real', label: 'ODP REAL' },
  { key: 'port_odp', label: 'PORT ODP' },
  { key: 'bc_dc', label: 'BC DC' },
  { key: 'sn_ont_baru', label: 'SN ONT BARU' },
  { key: 'sn_ont_lama', label: 'SN ONT LAMA' },
  { key: 'stb_id', label: 'STB ID' },
  { key: 'alamat', label: 'ALAMAT' },
];

export function getWorkflowStageMeta(stage?: WorkflowStage | null): WorkflowStageMeta {
  if (!stage || !(stage in WORKFLOW_STAGE_META)) {
    return { label: 'Menunggu', shortLabel: '-', badgeVariant: 'gray' };
  }
  return WORKFLOW_STAGE_META[stage];
}

/**
 * 10 foto aktivasi & koordinat GPS WAJIB hanya untuk Pasang Baru (PSB) dan Pindah Alamat (PDA).
 * Untuk MO, Orbit, DO, Lainnya tetap tersedia namun bersifat OPSIONAL.
 */
export function isStrictActivationEvidenceRequired(order: OrderRecord): boolean {
  const cat = getOrderCategory(order);
  return cat === 'PSB' || cat === 'PDA';
}

export function generateTicketNo(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const arr = new Uint8Array(10);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
    for (let i = 0; i < 10; i++) {
      out += chars[arr[i] % chars.length];
    }
  } else {
    for (let i = 0; i < 10; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
  }
  return `PROV-${out}`;
}

export function buildActivationTelegramCaption(params: {
  ticketNo: string;
  scNormalized: string;
  woNumber?: string | null;
  snOntBaru: string;
  serviceNo?: string | null;
  odpLat?: number | null;
  odpLng?: number | null;
  custLat?: number | null;
  custLng?: number | null;
  distanceMeters?: number | null;
  alamat?: string | null;
  uploadedKeys: Set<string>;
  updatedByName: string;
  teamName?: string | null;
}): string {
  const odpCoord =
    params.odpLat != null && params.odpLng != null
      ? `${params.odpLat.toFixed(6)},${params.odpLng.toFixed(6)}`
      : '-';
  const custCoord =
    params.custLat != null && params.custLng != null
      ? `${params.custLat.toFixed(6)},${params.custLng.toFixed(6)}`
      : '-';
  const mapsLink =
    params.custLat != null && params.custLng != null
      ? `https://www.google.com/maps?q=${params.custLat.toFixed(6)},${params.custLng.toFixed(6)}`
      : params.odpLat != null && params.odpLng != null
        ? `https://www.google.com/maps?q=${params.odpLat.toFixed(6)},${params.odpLng.toFixed(6)}`
        : '-';
  const distTxt = params.distanceMeters != null ? `${params.distanceMeters} meter` : '-';
  const scLine = params.woNumber
    ? `${params.scNormalized} (${params.woNumber})`
    : params.scNormalized;

  const evidenceLines = ACTIVATION_PHOTO_SLOTS.map(
    (slot) => `${slot.label} ${params.uploadedKeys.has(slot.key) ? '✅' : '⬜'}`,
  ).join('\n');

  const updater = params.teamName
    ? `${params.updatedByName} (${params.teamName})`
    : params.updatedByName;

  return [
    'REQ AKTIVASI',
    `Nomor Tiket: ${params.ticketNo}`,
    `SC/ORDER: ${scLine}`,
    `SN ONT: ${params.snOntBaru}`,
    `No Layanan: ${params.serviceNo || ''}`,
    '',
    `Lokasi ODP: ${odpCoord}`,
    `Lokasi Rumah Pelanggan: ${custCoord}`,
    `Jarak ODP dengan Pelanggan: ${distTxt}`,
    '',
    `Alamat: ${params.alamat || '-'}`,
    `Link Maps: ${mapsLink}`,
    '',
    'Eviden foto:',
    evidenceLines,
    '',
    `Diupdate oleh: ${updater}`,
  ].join('\n');
}

export function buildKendalaTelegramCaption(params: {
  ticketNo: string;
  scNormalized: string;
  woNumber?: string | null;
  customerName?: string | null;
  serviceArea: string;
  workzone?: string | null;
  odpDisplay?: string | null;
  kendalaKategori?: string | null;
  kendalaSub: string;
  keterangan: string;
  catatan?: string | null;
  evidenceCount: number;
  updatedByName: string;
  teamName?: string | null;
}): string {
  const updater = params.teamName
    ? `${params.updatedByName} (${params.teamName})`
    : params.updatedByName;
  const scLine = params.woNumber
    ? `${params.scNormalized} (${params.woNumber})`
    : params.scNormalized;

  const lines = [
    'LAPORAN KENDALA',
    `Nomor Tiket: ${params.ticketNo}`,
    `SC/ORDER: ${scLine}`,
    `Pelanggan: ${params.customerName || '-'}`,
    `SA / STO: ${params.serviceArea} / ${params.workzone || '-'}`,
    `ODP: ${params.odpDisplay || '-'}`,
    '',
    `Jenis Kendala: ${params.kendalaSub}${params.kendalaKategori ? ` (${params.kendalaKategori})` : ''}`,
    `Keterangan: ${params.keterangan}`,
  ];
  if (params.catatan && params.catatan.trim()) {
    lines.push(`Catatan: ${params.catatan.trim()}`);
  }
  lines.push('');
  lines.push(`Eviden terlampir: ${params.evidenceCount} file`);
  lines.push(`Diupdate oleh: ${updater}`);
  return lines.join('\n');
}
