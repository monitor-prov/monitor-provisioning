import type {
  EffectiveStatus,
  OrderCategory,
  OrderRecord,
  PsBucket,
  RosterRecord,
  RosterStatus,
  StatusSource,
  TeamMemberRecord,
  TeamRecord,
  TeamRosterCode,
  TechnicianRecord,
  Workorder,
} from 'src/types/kawal';

export const KAWAL_LOGO_URL =
  'https://ohloibtkhmgwhuupexwc.supabase.co/storage/v1/object/public/favicon/Gemini_Generated_Image_7509c94bc80f0f7c.png';

export const CRM_TYPES = [
  'CREATE',
  'New Install',
  'MODIFY',
  'MIGRATE',
  'DISCONNECT',
  'Suspend',
  'Resume',
] as const;

export const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const CAT_LABELS: Record<string, string> = {
  PSB: 'Pasang Baru',
  MO: 'Modifikasi',
  PDA: 'Pindah Alamat',
  DO: 'Cabut / DO',
  ORBIT: 'Orbit',
  LAINNYA: 'Lainnya',
  ALL: 'Semua',
};

export const SA_LIST = [
  'SA BREBES',
  'SA TEGAL',
  'SA PEKALONGAN',
  'SA PEMALANG',
] as const;

export const SA_ANALYTICS_ORDER = [
  'SA PEKALONGAN',
  'SA PEMALANG',
  'SA TEGAL',
  'SA BREBES',
] as const;

export const SA_MAPPING: Record<string, string[]> = {
  'SA BREBES': ['BRB', 'BKA', 'BMU', 'KTM', 'TTL'],
  'SA TEGAL': ['ADW', 'BLU', 'SLW', 'TEG', 'MGN'],
  'SA PEKALONGAN': ['PKL', 'BTG', 'SBA', 'BDY'],
  'SA PEMALANG': ['KDW', 'KJE', 'PML', 'RDD', 'CMA'],
};

export const STO_TO_SA: Record<string, string> = {
  PKL: 'SA PEKALONGAN',
  BTG: 'SA PEKALONGAN',
  SBA: 'SA PEKALONGAN',
  BDY: 'SA PEKALONGAN',
  KDW: 'SA PEMALANG',
  KJE: 'SA PEMALANG',
  PML: 'SA PEMALANG',
  RDD: 'SA PEMALANG',
  CMA: 'SA PEMALANG',
  TEG: 'SA TEGAL',
  MGN: 'SA TEGAL',
  SLW: 'SA TEGAL',
  ADW: 'SA TEGAL',
  BLU: 'SA TEGAL',
  BRB: 'SA BREBES',
  BMU: 'SA BREBES',
  BKA: 'SA BREBES',
  KTM: 'SA BREBES',
  TTL: 'SA BREBES',
};

export const KENDALA_GROUPS = [
  { group: 'KENDALA PELANGGAN', items: ['BATAL', 'PENDING', 'GANTI PAKET', 'DOUBLE INPUT', 'RNA'] },
  { group: 'KENDALA TEKNIS', items: ['ODP LOS/UNSPEC', 'ODP FULL'] },
  { group: 'KENDALA HOMEPASS', items: ['SALAH TAGGING/HOMEPASS', 'ODP JAUH', 'TIDAK ADA ODP', 'JALUR/TARIKAN'] },
  { group: 'KENDALA LAINYA', items: ['UNHANDLE', 'KENDALA CUACA', 'KENDALA IZIN', 'ANTREAN TIANG'] },
] as const;

export const ROSTER_STATUSES: RosterStatus[] = ['HADIR', 'BACKUP', 'IZIN', 'SAKIT', 'CUTI', 'OFF'];
export const PRESENT_STATUSES = new Set<RosterStatus>(['HADIR', 'BACKUP']);
export const SLA_BUCKETS = ['LATE > 3 Hari', 'LATE > 2 Hari', 'LATE > 1 Hari', 'ORDER HI', 'ORDER H+'] as const;

const NORMALIZED_STATUS_SET = new Set(['OPEN', 'OGP', 'PS', 'KENDALA', 'BELUM PI', 'CANCELED']);

const FE_STATUS_MAP: Record<string, EffectiveStatus> = {
  COMPWORK: 'PS',
  COMPLETE: 'PS',
  STARTWORK: 'OPEN',
  START_WORK: 'OPEN',
  'PI ULANG': 'OPEN',
  PIULANG: 'OPEN',
  REPI: 'OPEN',
  CANCLWORK: 'CANCELED',
  WAPPR: 'BELUM PI',
  WORKFAIL: 'KENDALA',
  VALSTART: 'OGP',
  INSTCOMP: 'OGP',
  ACTCOMP: 'OGP',
  VALCOMP: 'OGP',
  VALCOM: 'OGP',
  CONTWORK: 'OPEN',
};

const FE_XPRO_KELOMPOK_MAP: Record<string, EffectiveStatus> = {
  PS: 'PS',
  ACT_COM: 'OGP',
  REJECT_FCC: 'CANCELED',
  CANCEL: 'CANCELED',
  REVOKE: 'CANCELED',
  FO_WFM: 'KENDALA',
  FO_ASAP: 'KENDALA',
  PI: 'OPEN',
  FCC: 'BELUM PI',
  PRE_PI: 'BELUM PI',
  SURVEY_NEW_MANJA: 'BELUM PI',
  UNSC: 'BELUM PI',
  INPROGRESS_SC: 'BELUM PI',
};

const XPRO_TERMINAL_KELOMPOK = new Set(['PS', 'CANCEL', 'REVOKE', 'REJECT_FCC']);
const PRE_ACTIVATION_WO_DESCS = new Set([
  'ODP VALIDATION',
  'APPROVAL_ODP_VALIDATION',
  'FIELD VALIDATION',
]);

export function normalizeSAName(rawSa?: string | null): string {
  const s = String(rawSa || '').trim().toUpperCase();
  if (s === 'BREBES' || s === 'SA BREBES') return 'SA BREBES';
  if (s === 'TEGAL' || s === 'SLAWI' || s === 'SA TEGAL') return 'SA TEGAL';
  if (s === 'PEKALONGAN' || s === 'SA PEKALONGAN') return 'SA PEKALONGAN';
  if (s === 'PEMALANG' || s === 'SA PEMALANG') return 'SA PEMALANG';
  return rawSa || 'LAINNYA';
}

export function getOrderSA(order: Pick<OrderRecord, 'workzone'>): string {
  const wz = String(order.workzone || '').trim().toUpperCase();
  for (const [sa, stos] of Object.entries(SA_MAPPING)) {
    if (stos.includes(wz)) return sa;
  }
  return 'LAINNYA';
}

export function getOrderSaUnified(
  o: Partial<Pick<OrderRecord, 'workzone' | 'sto' | 'service_area' | 'sa' | 'org_3'>>,
): string {
  const saFromWz = getOrderSA({ workzone: o.workzone });
  if ((SA_ANALYTICS_ORDER as readonly string[]).includes(saFromWz)) return saFromWz;
  const raw = String(o.service_area || o.sa || o.org_3 || '').toUpperCase().trim();
  if (raw.includes('PEKALONGAN')) return 'SA PEKALONGAN';
  if (raw.includes('PEMALANG')) return 'SA PEMALANG';
  if (raw.includes('BREBES')) return 'SA BREBES';
  if (raw.includes('TEGAL') || raw.includes('SLAWI')) return 'SA TEGAL';
  const sto = String(o.sto || o.workzone || '').toUpperCase().trim();
  return STO_TO_SA[sto] || normalizeSAName(o.org_3 || o.service_area || o.sa || 'LAINNYA');
}

export function toLocalYMD(dateObj: Date): string {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayYMD(): string {
  return toLocalYMD(new Date());
}

export function isoToLocalYMD(isoStr?: string | null): string {
  if (!isoStr) return '';
  const s = String(isoStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return isNaN(d.getTime()) ? '' : toLocalYMD(d);
}

export function isValidOperationalDate(isoStr?: string | null): boolean {
  if (!isoStr) return false;
  const d = new Date(isoStr);
  return !isNaN(d.getTime()) && d.getFullYear() >= 2000;
}

export function toTimeMs(isoStr?: string | null): number {
  if (!isValidOperationalDate(isoStr)) return 0;
  return new Date(isoStr as string).getTime();
}

export function fmtShortDate(val?: string | null): string {
  if (!val) return '-';
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val).slice(0, 16);
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function deriveCategoryFromCrm(crmRaw?: string | null): OrderCategory {
  const c = String(crmRaw || '').trim().toUpperCase();
  if (!c) return 'LAINNYA';
  if (c === 'CREATE' || c === 'NEW INSTALL' || c === 'NEW SALES' || c === 'PSB' || c === 'AO') return 'PSB';
  if (c === 'MODIFY' || c === 'MO' || c.includes('MODIF')) return 'MO';
  if (c === 'MIGRATE' || c === 'PDA' || c.includes('PINDAH')) return 'PDA';
  if (c === 'DISCONNECT' || c === 'DO' || c.includes('CABUT')) return 'DO';
  return 'LAINNYA';
}

export function isOrbitOrder(order: OrderRecord): boolean {
  if (String(order?.product_name || '').toLowerCase().includes('orbit')) return true;
  const wos = Array.isArray(order?.workorders) ? order.workorders : [];
  return wos.some((w) => String(w?.description || '').toLowerCase().includes('orbit'));
}

export function getOrderProductName(order: OrderRecord): string {
  if (isOrbitOrder(order)) return 'ORBIT';
  return String(order?.product_name || '').trim();
}

export function getCleanWoDescription(desc?: string | null): string {
  const d = String(desc || '').trim();
  if (!d || d === '-' || /^kpro\s*order$/i.test(d) || /^xpro\s*order$/i.test(d)) return '';
  return d;
}

export function getWoDisplayStatus(wo: Workorder, order: OrderRecord | null, totalWos: number): string {
  const raw = String(wo?.wo_status || '').trim().toUpperCase();
  if (raw && raw !== '-' && !NORMALIZED_STATUS_SET.has(raw)) return raw;
  if (totalWos === 1 && order) {
    const candidates = [order.status_kpro, order.status_xpro, order.raw_status];
    for (const c of candidates) {
      const cu = String(c || '').trim().toUpperCase();
      if (cu && cu !== '-' && !NORMALIZED_STATUS_SET.has(cu)) return cu;
    }
  }
  return raw && raw !== '-' ? raw : '';
}

export function getOrderCategory(order: OrderRecord): OrderCategory {
  const scKey = String(order.sc_normalized || order.sc || order.order_id || '').trim().toUpperCase();
  if (scKey.includes('PDA')) return 'PDA';
  if (/^MO/.test(scKey)) return 'MO';
  if (/^DO/.test(scKey)) return 'DO';

  const hasManualCrm = Boolean(order.crm_order_type_manual && String(order.crm_order_type_manual).trim() !== '');
  const crmCat = hasManualCrm
    ? deriveCategoryFromCrm(order.crm_order_type_manual)
    : deriveCategoryFromCrm(order.effective_crm_type || order.crm_order_type);

  if (crmCat === 'MO' || crmCat === 'DO' || crmCat === 'PDA') return crmCat;
  if (isOrbitOrder(order)) return 'ORBIT';
  if (hasManualCrm) return crmCat;
  if (order.order_category) {
    const oc = String(order.order_category).toUpperCase() as OrderCategory;
    if (oc !== 'ORBIT') return oc;
  }
  return crmCat;
}

export function getOrderWeight(order: OrderRecord): number {
  const cat = getOrderCategory(order);
  return cat === 'PSB' || cat === 'PDA' ? 1 : 0.25;
}

export function getPsBucket(order: OrderRecord): PsBucket {
  const cat = getOrderCategory(order);
  if (cat === 'DO') return 'DO';
  if (cat === 'MO') return 'MO';
  if (cat === 'PDA') return 'PDA';
  if (cat === 'ORBIT' || isOrbitOrder(order)) return 'ORBIT';

  const crm = String(order.effective_crm_type || order.crm_order_type || '').trim().toUpperCase();
  const prod = getOrderProductName(order).toUpperCase();
  const sc = String(order.sc_normalized || '').trim().toUpperCase();

  const isTif =
    prod.includes('VULA') ||
    prod.includes('BITSTREAM') ||
    prod.includes('METRONEXIA') ||
    prod.includes('METRO NEXIA') ||
    sc.startsWith('TIF');
  if (isTif) return 'TIF';

  const isDatin =
    prod.includes('ASTINET') || prod.includes('VPN') || prod.includes('METRO') || /\bOLO\b/.test(prod);
  if (isDatin) return 'DATIN';

  const isCreateOrNew = cat === 'PSB' || crm === 'CREATE' || crm === 'NEW INSTALL' || crm === 'NEW SALES';
  if (isCreateOrNew) {
    if (prod.includes('WIFI') || prod.includes('HSI') || sc.startsWith('SC')) return 'HSI';
    if (prod.includes('INDIHOME') || /^(AO|DO)/.test(sc)) return 'INDIHOME';
    return 'LAINNYA';
  }
  return 'LAINNYA';
}

export function getKendalaCategory(sub?: string | null): string | null {
  if (!sub) return null;
  const found = KENDALA_GROUPS.find((g) => (g.items as readonly string[]).includes(sub));
  return found ? found.group : null;
}

export function normalizeWoStatus(rawSt?: string | null): string {
  const u = String(rawSt || '').trim().toUpperCase();
  if (!u || u === '-') return '';
  if (['VALSTART', 'INPROGRESS', 'IN_PROGRESS'].includes(u)) return 'OGP';
  return FE_STATUS_MAP[u] || FE_XPRO_KELOMPOK_MAP[u] || u;
}

function extractWoNumeric(woNum?: string | null): number {
  const m = String(woNum || '').match(/\d+/g);
  if (!m) return -1;
  const n = Number(m.join(''));
  return isNaN(n) ? -1 : n;
}

export function compareWoDesc(a: Pick<Workorder, 'wo_number'>, b: Pick<Workorder, 'wo_number'>): number {
  const numA = extractWoNumeric(a?.wo_number);
  const numB = extractWoNumeric(b?.wo_number);
  if (numA !== numB) return numB - numA;
  return String(b?.wo_number || '').localeCompare(String(a?.wo_number || ''));
}

export interface LatestWoInfo {
  status: EffectiveStatus;
  wo_number: string;
  raw_status: string;
  description: string;
  total: number;
  ignoredCanceled: number;
  ignoredPreAct: number;
  ignoredPlaceholder: number;
  hasPreAct: boolean;
  hasPlaceholderWappr: boolean;
}

export function getLatestWoStatus(order: OrderRecord): LatestWoInfo | null {
  const wos = Array.isArray(order?.workorders) ? order.workorders : [];
  if (wos.length === 0) return null;

  const parsed = wos
    .map((w) => {
      const desc = getCleanWoDescription(w?.description);
      const rawStatus = String(w?.wo_status || '').trim().toUpperCase();
      return {
        wo_number: w?.wo_number || '',
        description: desc,
        raw_status: rawStatus,
        norm_status: normalizeWoStatus(w?.wo_status) as EffectiveStatus,
        isPreAct: Boolean(desc && PRE_ACTIVATION_WO_DESCS.has(desc.toUpperCase())),
        isPlaceholderWappr: rawStatus === 'WAPPR' && !desc,
      };
    })
    .filter((w) => Boolean(w.norm_status));

  if (!parsed.length) return null;

  const nonCanceled = parsed.filter((w) => w.norm_status !== 'CANCELED');
  let pool = nonCanceled.length > 0 ? nonCanceled : parsed;

  let ignoredPreAct = 0;
  const nonPreAct = pool.filter((w) => !w.isPreAct);
  if (nonPreAct.length > 0) {
    ignoredPreAct = pool.length - nonPreAct.length;
    pool = nonPreAct;
  }

  let ignoredPlaceholder = 0;
  const nonPlaceholder = pool.filter((w) => !w.isPlaceholderWappr);
  if (nonPlaceholder.length > 0) {
    ignoredPlaceholder = pool.length - nonPlaceholder.length;
    pool = nonPlaceholder;
  }

  const nonComplete = pool.filter((w) => w.raw_status !== 'COMPLETE');
  if (nonComplete.length > 0) pool = nonComplete;
  if (pool.length > 1) pool.sort(compareWoDesc);

  const winner = pool[0];
  return {
    status: winner.norm_status,
    wo_number: winner.wo_number,
    raw_status: winner.raw_status,
    description: winner.description,
    total: wos.length,
    ignoredCanceled: nonCanceled.length > 0 ? parsed.length - nonCanceled.length : 0,
    ignoredPreAct,
    ignoredPlaceholder,
    hasPreAct: parsed.some((w) => w.isPreAct),
    hasPlaceholderWappr: parsed.some((w) => w.isPlaceholderWappr),
  };
}

export interface StatusInfo {
  status: EffectiveStatus;
  source: StatusSource;
}

export function getSystemStatusInfo(order: OrderRecord): StatusInfo {
  const woLatest = getLatestWoStatus(order);
  const bimaStatus = (
    woLatest && woLatest.total > 1
      ? woLatest.status
      : order.status_date && order.status_mapped
        ? order.status_mapped
        : woLatest
          ? woLatest.status
          : order.status_mapped || 'OPEN'
  ) as EffectiveStatus;
  const bimaMs = toTimeMs(order.status_date);

  const xproRaw = String(order.status_xpro || '').trim().toUpperCase();
  const xproKelompok = String(order.xpro_kelompok_status || '').trim().toUpperCase();
  const xproKelompokMapped = xproKelompok ? FE_XPRO_KELOMPOK_MAP[xproKelompok] || '' : '';
  const xproRawMapped = xproRaw ? FE_STATUS_MAP[xproRaw] || xproRaw : '';
  const xproMapped = (
    XPRO_TERMINAL_KELOMPOK.has(xproKelompok) ? xproKelompokMapped : xproRawMapped || xproKelompokMapped
  ) as EffectiveStatus | '';
  const xproIsPs =
    xproMapped === 'PS' ||
    xproKelompok === 'PS' ||
    (!xproMapped && !xproKelompok && isValidOperationalDate(order.ps_date_xpro));
  const xproIsCanceled =
    xproMapped === 'CANCELED' ||
    xproKelompok === 'CANCEL' ||
    xproKelompok === 'REVOKE' ||
    xproKelompok === 'REJECT_FCC';
  const xproMs = toTimeMs(order.last_updated_xpro || order.ps_date_xpro);

  const kproRaw = String(order.status_kpro || '').trim().toUpperCase();
  const kproMapped = (
    kproRaw
      ? ['VALSTART', 'INPROGRESS', 'IN_PROGRESS'].includes(kproRaw)
        ? 'OGP'
        : FE_STATUS_MAP[kproRaw] || kproRaw
      : ''
  ) as EffectiveStatus | '';
  const kproIsPs = kproMapped === 'PS' || (!kproMapped && isValidOperationalDate(order.ps_date_kpro));
  const kproIsCanceled = kproMapped === 'CANCELED';
  const kproMs = toTimeMs(order.status_date_kpro || order.ps_date_kpro);

  const kproStrictlyNewer = Boolean(kproMapped && (!bimaMs || kproMs > bimaMs));
  const xproStrictlyNewer = Boolean(xproMapped && (!bimaMs || xproMs > bimaMs));

  if (!isValidOperationalDate(order.status_date)) {
    if (bimaStatus === 'PS') return { status: 'PS', source: 'BIMA' };
    if (kproIsPs && (!xproIsPs || kproMs >= xproMs)) return { status: 'PS', source: 'KPRO' };
    if (xproIsPs) return { status: 'PS', source: 'XPRO' };
    if (kproMapped && kproMs >= xproMs) return { status: kproMapped, source: 'KPRO' };
    if (xproMapped) return { status: xproMapped, source: 'XPRO' };
    return { status: bimaStatus, source: 'BIMA' };
  }

  if (bimaStatus === 'PS') {
    const kproReopened = kproStrictlyNewer && !kproIsPs;
    const xproReopened = xproStrictlyNewer && !xproIsPs;
    if (kproReopened && kproMapped && (!xproReopened || kproMs >= xproMs)) {
      return { status: kproMapped, source: 'KPRO' };
    }
    if (xproReopened && xproMapped) return { status: xproMapped, source: 'XPRO' };
    return { status: 'PS', source: 'BIMA' };
  }

  const kproSupportPs = kproIsPs && (!kproMs || kproMs >= bimaMs);
  const xproSupportPs = xproIsPs && (!xproMs || xproMs >= bimaMs);
  if (kproSupportPs && (!xproSupportPs || kproMs >= xproMs)) return { status: 'PS', source: 'KPRO' };
  if (xproSupportPs) return { status: 'PS', source: 'XPRO' };

  if (bimaStatus === 'CANCELED') {
    if (kproStrictlyNewer && !kproIsCanceled && kproMapped && (!xproStrictlyNewer || kproMs >= xproMs)) {
      return { status: kproMapped, source: 'KPRO' };
    }
    if (xproStrictlyNewer && !xproIsCanceled && xproMapped) {
      return { status: xproMapped, source: 'XPRO' };
    }
    return { status: 'CANCELED', source: 'BIMA' };
  }

  if (xproIsCanceled && (!xproMs || xproMs >= bimaMs) && (!kproIsCanceled || xproMs >= kproMs)) {
    return { status: 'CANCELED', source: 'XPRO' };
  }
  if (kproIsCanceled && (!kproMs || kproMs >= bimaMs)) {
    return { status: 'CANCELED', source: 'KPRO' };
  }

  if (kproStrictlyNewer && kproMapped && (!xproStrictlyNewer || kproMs >= xproMs)) {
    return { status: kproMapped, source: 'KPRO' };
  }
  if (xproStrictlyNewer && xproMapped) return { status: xproMapped, source: 'XPRO' };
  return { status: bimaStatus, source: 'BIMA' };
}

export function isManualStatusSuperseded(
  order: OrderRecord,
  sysInfo: StatusInfo = getSystemStatusInfo(order),
): boolean {
  const manualStatus = order.status_manual ? String(order.status_manual).trim().toUpperCase() : '';
  if (!manualStatus) return false;
  if (sysInfo.status === 'PS') return true;
  if (sysInfo.status === manualStatus) return true;
  if (manualStatus === 'OGP' && (sysInfo.status === 'KENDALA' || sysInfo.status === 'CANCELED')) return true;
  if (sysInfo.status === 'CANCELED' && manualStatus !== 'PS') return true;
  return false;
}

export function getEffectiveStatusInfo(order: OrderRecord): StatusInfo {
  const sysInfo = getSystemStatusInfo(order);
  const manualStatus = order.status_manual ? (String(order.status_manual).trim().toUpperCase() as EffectiveStatus) : '';
  if (!manualStatus || isManualStatusSuperseded(order, sysInfo)) return sysInfo;
  return { status: manualStatus, source: 'Manual' };
}

export function getEffectiveStatus(order: OrderRecord): EffectiveStatus {
  return getEffectiveStatusInfo(order).status;
}

export function isHsiOrder(order: OrderRecord): boolean {
  if (isOrbitOrder(order)) return false;
  return (
    getOrderProductName(order).toUpperCase() === 'HSI' ||
    String(order.sc_normalized || '').toUpperCase().startsWith('SC')
  );
}

export function getEffectiveBookingDate(order: OrderRecord): string | null {
  if (isHsiOrder(order)) {
    const candidates = [order.booking_date_xpro, order.effective_booking_date, order.booking_date];
    return candidates.find(isValidOperationalDate) || null;
  }
  const candidates = [order.booking_date, order.effective_booking_date];
  return candidates.find(isValidOperationalDate) || null;
}

export function getEffectivePsDate(order: OrderRecord): string | null {
  const effInfo = getEffectiveStatusInfo(order);
  if (effInfo.status !== 'PS') return null;
  if (effInfo.source === 'Manual') {
    return (
      [order.ps_date_manual, order.updated_at, order.status_date, order.ps_date].find(isValidOperationalDate) ||
      null
    );
  }
  const kproSt = String(order.status_kpro || '').trim().toUpperCase();
  const kproPsDate =
    kproSt === 'COMPWORK'
      ? [order.status_date_kpro, order.ps_date_kpro].find(isValidOperationalDate) || null
      : [order.ps_date_kpro, order.status_date_kpro].find(isValidOperationalDate) || null;
  if (kproSt === 'COMPWORK' && kproPsDate) return kproPsDate;

  if (effInfo.source === 'BIMA') {
    const bimaDate = [order.status_date, order.ps_date].find(isValidOperationalDate) || null;
    const xproKlmpk = String(order.xpro_kelompok_status || '').trim().toUpperCase();
    const xproPsDate =
      xproKlmpk === 'PS'
        ? [order.ps_date_xpro, order.last_updated_xpro].find(isValidOperationalDate) || null
        : null;
    if (xproPsDate && bimaDate) {
      const woLatest = getLatestWoStatus(order);
      const rawSt = String(order.raw_status || '').trim().toUpperCase();
      if ((woLatest?.hasPlaceholderWappr || rawSt === 'WAPPR') && toTimeMs(xproPsDate) > toTimeMs(bimaDate)) {
        return xproPsDate;
      }
    }
    return (
      bimaDate ||
      kproPsDate ||
      xproPsDate ||
      [order.ps_date_xpro, order.last_updated_xpro].find(isValidOperationalDate) ||
      null
    );
  }
  if (effInfo.source === 'KPRO') {
    return kproPsDate || [order.status_date, order.ps_date].find(isValidOperationalDate) || null;
  }
  if (effInfo.source === 'XPRO') {
    return (
      [order.ps_date_xpro, order.last_updated_xpro, order.status_date, order.ps_date].find(
        isValidOperationalDate,
      ) || null
    );
  }
  return (
    [
      order.status_date,
      order.ps_date,
      order.status_date_kpro,
      order.ps_date_kpro,
      order.ps_date_xpro,
      order.ps_date_manual,
    ].find(isValidOperationalDate) || null
  );
}

export function getEffectiveStatusDate(order: OrderRecord): string | null {
  const candidates = [order.status_date, order.last_updated_xpro, order.status_date_kpro].filter(
    isValidOperationalDate,
  ) as string[];
  if (!candidates.length) return null;
  candidates.sort((a, b) => toTimeMs(b) - toTimeMs(a));
  return candidates[0];
}

export function shouldSuppressBelumWorkfail(order: OrderRecord): boolean {
  const statuses = [order.status_kpro, order.status_xpro, order.raw_status].map((v) =>
    String(v || '').toUpperCase().trim(),
  );
  return statuses.some((st) =>
    ['VALSTART', 'ACTIVATE', 'COMPWORK', 'COMPLETE', 'OGP', 'PROGRESS', 'INSTCOMP', 'ACTCOMP', 'VALCOMP', 'PI ULANG', 'PIULANG', 'REPI'].some(
      (k) => st.includes(k),
    ),
  );
}

export function needsWorkfailAttention(order: OrderRecord): boolean {
  if (shouldSuppressBelumWorkfail(order)) return false;
  const sysInfo = getSystemStatusInfo(order);
  const effStatus = getEffectiveStatus(order);
  const isClosed =
    effStatus === 'PS' || effStatus === 'CANCELED' || sysInfo.status === 'PS' || sysInfo.status === 'CANCELED';
  if (isClosed) return false;

  const hasKendalaSignal = Boolean(
    order.kendala_sub ||
      order.detail_kendala_manual ||
      order.kpro_error_code ||
      order.kpro_suberror_code ||
      order.xpro_suberror ||
      String(order.status_manual || '').trim().toUpperCase() === 'KENDALA',
  );
  if (!hasKendalaSignal) return false;

  const isSystemWorkfail =
    sysInfo.status === 'KENDALA' ||
    String(order.raw_status || '').toUpperCase() === 'WORKFAIL' ||
    String(order.status_xpro || '').toUpperCase() === 'WORKFAIL' ||
    String(order.status_kpro || '').toUpperCase() === 'WORKFAIL';

  return !isSystemWorkfail;
}

export function getSlaPriority(order: OrderRecord): { bucket: string; diffDays: number } {
  const baseStr = getEffectiveBookingDate(order) || order.date_created;
  if (!baseStr) return { bucket: '', diffDays: 0 };
  const baseDate = new Date(baseStr);
  if (isNaN(baseDate.getTime())) return { bucket: '', diffDays: 0 };

  const todayMid = new Date();
  todayMid.setHours(0, 0, 0, 0);
  const baseMid = new Date(baseDate);
  baseMid.setHours(0, 0, 0, 0);

  const diffDays = Math.round((todayMid.getTime() - baseMid.getTime()) / 86400000);
  if (diffDays < 0) return { bucket: 'ORDER H+', diffDays };
  if (diffDays === 0) return { bucket: 'ORDER HI', diffDays };
  if (diffDays === 1) return { bucket: 'LATE > 1 Hari', diffDays };
  if (diffDays === 2) return { bucket: 'LATE > 2 Hari', diffDays };
  return { bucket: 'LATE > 3 Hari', diffDays };
}

export function normalizeRosterStatus(value?: string | null): RosterStatus {
  const status = String(value || 'HADIR').trim().toUpperCase() as RosterStatus;
  return ROSTER_STATUSES.includes(status) ? status : 'HADIR';
}

export function computeTeamRosterStatus(
  timId: string,
  rosterSource: RosterRecord[],
  allTeknisi: TechnicianRecord[],
  allTeamMembers: TeamMemberRecord[],
  teamsById: Map<string, TeamRecord>,
): { code: TeamRosterCode; label: string; present: number; total: number } {
  const rosterByTek = new Map<string, RosterRecord>();
  rosterSource.forEach((r) => rosterByTek.set(r.teknisi_id, r));

  const homeByTek = new Map<string, string>();
  allTeamMembers.forEach((m) => {
    if (teamsById.has(m.tim_id) && !homeByTek.has(m.teknisi_id)) {
      homeByTek.set(m.teknisi_id, m.tim_id);
    }
  });

  const members = allTeknisi
    .filter((t) => t.is_active !== false)
    .filter((t) => {
      const rec = rosterByTek.get(t.id);
      const effectiveTeamId = rec?.tim_id || homeByTek.get(t.id) || null;
      return effectiveTeamId === timId;
    });

  let recordedCount = 0;
  let presentCount = 0;
  members.forEach((m) => {
    const rec = rosterByTek.get(m.id);
    if (rec) {
      recordedCount++;
      if (PRESENT_STATUSES.has(normalizeRosterStatus(rec.status_hadir))) presentCount++;
    }
  });

  const totalMapped = members.length;
  if (totalMapped === 0) return { code: 'KOSONG', label: 'KOSONG', present: 0, total: 0 };
  if (recordedCount === 0) return { code: 'BELUM', label: 'BELUM', present: 0, total: totalMapped };
  if (presentCount === 0) return { code: 'ABSEN', label: 'ABSEN', present: 0, total: totalMapped };
  if (presentCount >= 2) {
    return {
      code: 'FULL',
      label: `FULL (${presentCount})`,
      present: presentCount,
      total: Math.max(totalMapped, presentCount),
    };
  }
  if (totalMapped <= 1) return { code: 'SOLO', label: 'SINGLE (1)', present: 1, total: 1 };
  return { code: 'SOLO', label: `SINGLE (1/${totalMapped})`, present: 1, total: totalMapped };
}

export interface PasswordStrengthResult {
  length: boolean;
  upper: boolean;
  lower: boolean;
  number: boolean;
  symbol: boolean;
  metCount: number;
  isValid: boolean;
  level: 0 | 1 | 2 | 3 | 4;
  label: string;
}

export function evaluatePasswordStrength(pwd: string): PasswordStrengthResult {
  const s = String(pwd || '');
  const length = s.length >= 8;
  const upper = /[A-Z]/.test(s);
  const lower = /[a-z]/.test(s);
  const number = /[0-9]/.test(s);
  const symbol = /[^A-Za-z0-9\s]/.test(s);
  const metCount = [length, upper, lower, number, symbol].filter(Boolean).length;
  const isValid = length && upper && lower && number && symbol;

  let level: 0 | 1 | 2 | 3 | 4 = 0;
  let label = 'Belum diisi';
  if (s.length > 0) {
    if (metCount <= 2) {
      level = 1;
      label = 'Lemah';
    } else if (metCount <= 4) {
      level = 2;
      label = 'Cukup';
    } else if (s.length < 12) {
      level = 3;
      label = 'Kuat';
    } else {
      level = 4;
      label = 'Sangat Kuat';
    }
  }
  return { length, upper, lower, number, symbol, metCount, isValid, level, label };
}

export function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*_-+=?';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function getAvatarInitials(
  fullName?: string | null,
  role?: string | null,
  sa?: string | null,
  email?: string | null,
): string {
  if (role === 'service_area' && sa) {
    const s = normalizeSAName(sa);
    if (s === 'SA PEKALONGAN') return 'PK';
    if (s === 'SA PEMALANG') return 'PM';
    if (s === 'SA TEGAL') return 'TG';
    if (s === 'SA BREBES') return 'BR';
  }
  const clean = String(fullName || '').trim();
  if (clean) {
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }
  return String(email || 'U').slice(0, 2).toUpperCase();
}

export function getOnlineAvatarColors(role?: string | null, serviceArea?: string | null): { bg: string; fg: string } {
  if (role === 'admin') return { bg: '#5d87ff', fg: '#ffffff' };
  if (role === 'service_area') {
    const sa = normalizeSAName(serviceArea);
    if (sa === 'SA PEKALONGAN') return { bg: '#13deb9', fg: '#0b2e28' };
    if (sa === 'SA PEMALANG') return { bg: '#49beff', fg: '#082436' };
    if (sa === 'SA TEGAL') return { bg: '#ffae1f', fg: '#2b1d00' };
    if (sa === 'SA BREBES') return { bg: '#fa896b', fg: '#ffffff' };
    return { bg: '#0fa98c', fg: '#ffffff' };
  }
  return { bg: '#6366f1', fg: '#ffffff' };
}
