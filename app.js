/**
 * KONFIGURASI — 4 SERVICE AREA (SA BREBES, SA TEGAL, SA PEKALONGAN, SA PEMALANG)
 */
const SUPABASE_URL = 'https://ohloibtkhmgwhuupexwc.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_AqA03XQByyFZA4d77C6sZg_zzIe04ZO';

const CRM_TYPES = ['CREATE', 'New Install', 'MODIFY', 'MIGRATE', 'DISCONNECT', 'Suspend', 'Resume'];

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const CAT_LABELS = {
  PSB: 'Pasang Baru',
  MO: 'Modifikasi',
  PDA: 'Pindah Alamat',
  DO: 'Cabut / DO',
  ORBIT: 'Orbit',
  LAINNYA: 'Lainnya',
  ALL: 'Semua'
};

// Mapping 4 Service Area (sesuai konfigurasi awal)
const SA_LIST = ['SA BREBES', 'SA TEGAL', 'SA PEKALONGAN', 'SA PEMALANG'];
const SA_MAPPING = {
  'SA BREBES': ['BRB', 'BKA', 'BMU', 'KTM', 'TTL'],
  'SA TEGAL': ['ADW', 'BLU', 'SLW', 'TEG', 'MGN'],
  'SA PEKALONGAN': ['PKL', 'BTG', 'SBA', 'BDY'],
  'SA PEMALANG': ['KDW', 'KJE', 'PML', 'RDD', 'CMA']
};

function normalizeSAName(rawSa) {
  const s = String(rawSa || '').trim().toUpperCase();
  if (s === 'BREBES' || s === 'SA BREBES') return 'SA BREBES';
  if (s === 'TEGAL' || s === 'SLAWI' || s === 'SA TEGAL') return 'SA TEGAL';
  if (s === 'PEKALONGAN' || s === 'SA PEKALONGAN') return 'SA PEKALONGAN';
  if (s === 'PEMALANG' || s === 'SA PEMALANG') return 'SA PEMALANG';
  return rawSa || 'LAINNYA';
}

function getOrderSA(order) {
  const wz = String(order.workzone || '').trim().toUpperCase();
  for (const [sa, stos] of Object.entries(SA_MAPPING)) {
    if (stos.includes(wz)) return sa;
  }
  return 'LAINNYA';
}

function deriveCategoryFromCrm(crmRaw) {
  const c = String(crmRaw || '').trim().toUpperCase();
  if (!c) return 'LAINNYA';
  if (c === 'CREATE' || c === 'NEW INSTALL' || c === 'NEW SALES' || c === 'PSB' || c === 'AO') return 'PSB';
  if (c === 'MODIFY' || c === 'MO' || c.includes('MODIF')) return 'MO';
  if (c === 'MIGRATE' || c === 'PDA' || c.includes('PINDAH')) return 'PDA';
  if (c === 'DISCONNECT' || c === 'DO' || c.includes('CABUT')) return 'DO';
  return 'LAINNYA';
}

function isOrbitOrder(order) {
  if (String(order?.product_name || '').toLowerCase().includes('orbit')) return true;
  const wos = Array.isArray(order?.workorders) ? order.workorders : [];
  return wos.some(w => String(w?.description || '').toLowerCase().includes('orbit'));
}

const NORMALIZED_STATUS_SET = new Set(['OPEN', 'OGP', 'PS', 'KENDALA', 'BELUM PI', 'CANCELED']);

function getOrderProductName(order) {
  if (isOrbitOrder(order)) return 'ORBIT';
  return String(order?.product_name || '').trim();
}

function getCleanWoDescription(desc) {
  const d = String(desc || '').trim();
  if (!d || d === '-' || /^kpro\s*order$/i.test(d) || /^xpro\s*order$/i.test(d)) return '';
  return d;
}

function getWoDisplayStatus(wo, order, totalWos) {
  const raw = String(wo?.wo_status || '').trim().toUpperCase();
  if (raw && raw !== '-' && !NORMALIZED_STATUS_SET.has(raw)) {
    return raw;
  }
  // Fallback khusus single-WO jika DB lama masih menyimpan status hasil normalisasi (OPEN/PS/dll.)
  if (totalWos === 1 && order) {
    const candidates = [order.status_kpro, order.status_xpro, order.raw_status];
    for (const c of candidates) {
      const cu = String(c || '').trim().toUpperCase();
      if (cu && cu !== '-' && !NORMALIZED_STATUS_SET.has(cu)) {
        return cu;
      }
    }
  }
  return (raw && raw !== '-') ? raw : '';
}

function getOrderCategory(order) {
  const hasManualCrm = order.crm_order_type_manual && String(order.crm_order_type_manual).trim() !== '';
  const crmCat = hasManualCrm
    ? deriveCategoryFromCrm(order.crm_order_type_manual)
    : deriveCategoryFromCrm(order.effective_crm_type || order.crm_order_type);

  // Transaksi non-PSB (MO, DO, PDA) tetap mengikuti jenis transaksinya meski produknya ORBIT
  // Contoh: WO Remove_Orbit dengan CRM Order Type MODIFY -> Produk ORBIT, Transaksi MO
  if (crmCat === 'MO' || crmCat === 'DO' || crmCat === 'PDA') return crmCat;

  // Order ORBIT bertipe CREATE / New Install / tanpa CRM type -> kategori ORBIT
  if (isOrbitOrder(order)) return 'ORBIT';

  if (hasManualCrm) return crmCat;
  if (order.order_category) {
    const oc = String(order.order_category).toUpperCase();
    if (oc !== 'ORBIT') return oc;
  }
  return crmCat;
}

// Bobot per jenis order untuk Analisa Tim:
// Pasang Baru (PSB) & PDA = 1; Modifikasi (MO), DO, Orbit = 0.25
function getOrderWeight(order) {
  const cat = getOrderCategory(order);
  if (cat === 'PSB' || cat === 'PDA') return 1;
  return 0.25;
}

// Klasifikasi PS Hari Berjalan per jenis order:
// - DO, MO, PDA dipisah tersendiri (termasuk Remove_Orbit / Modify Orbit -> MO)
// - Order Orbit bertipe CREATE/New Install -> ORBIT
// - VULA / BITSTREAM, METRONEXIA -> TIF (dicek SEBELUM DATIN agar METRONEXIA tidak tertangkap 'METRO')
// - ASTINET, VPN, Metro OLO -> DATIN
// - CREATE / New Install / NEW SALES: WIFI & HSI -> HSI, INDIHOME -> INDIHOME
// - Di luar aturan tersebut -> LAINNYA
function getPsBucket(order) {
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
    prod.includes('ASTINET') ||
    prod.includes('VPN') ||
    prod.includes('METRO') ||
    /\bOLO\b/.test(prod);
  if (isDatin) return 'DATIN';

  const isCreateOrNew =
    cat === 'PSB' ||
    crm === 'CREATE' ||
    crm === 'NEW INSTALL' ||
    crm === 'NEW SALES';

  if (isCreateOrNew) {
    if (prod.includes('WIFI') || prod.includes('HSI') || sc.startsWith('SC')) return 'HSI';
    if (prod.includes('INDIHOME') || /^(AO|DO)/.test(sc)) return 'INDIHOME';
    return 'LAINNYA';
  }

  return 'LAINNYA';
}

function getOrderKendalaLabel(order) {
  return order.kpro_suberror_code || order.xpro_suberror || order.kendala_sub || 'BELUM DIISI';
}

const KENDALA_GROUPS = [
  { group: 'KENDALA PELANGGAN', items: ['BATAL', 'PENDING', 'GANTI PAKET', 'DOUBLE INPUT', 'RNA', 'KENDALA IZIN'] },
  { group: 'KENDALA TEKNIS', items: ['ODP LOS/UNSPEC', 'ODP FULL'] },
  { group: 'KENDALA HOMEPASS', items: ['SALAH TAGGING/HOMEPASS', 'ODP JAUH', 'TIDAK ADA ODP', 'JALUR/TARIKAN'] },
  { group: 'KENDALA LAINYA', items: ['UNHANDLE', 'KENDALA CUACA'] }
];

const KENDALA_OPTGROUPS = KENDALA_GROUPS.map(g => ({ value: g.group, label: g.group }));
const KENDALA_OPTIONS = KENDALA_GROUPS.flatMap(g => g.items.map(item => ({ value: item, text: item, group: g.group })));

const ROSTER_STATUSES = ['HADIR', 'BACKUP', 'IZIN', 'SAKIT', 'CUTI', 'OFF'];
const PRESENT_STATUSES = new Set(['HADIR', 'BACKUP']);

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getKendalaCategory(sub) {
  if (!sub) return null;
  const found = KENDALA_GROUPS.find(g => g.items.includes(sub));
  return found ? found.group : null;
}

function toLocalYMD(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTodayYMD() { return toLocalYMD(new Date()); }

function isoToLocalYMD(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  return isNaN(d) ? '' : toLocalYMD(d);
}

const FE_STATUS_MAP = {
  'COMPWORK': 'PS',
  'COMPLETE': 'PS',
  'STARTWORK': 'OPEN',
  'CANCLWORK': 'CANCELED',
  'WAPPR': 'BELUM PI',
  'WORKFAIL': 'KENDALA',
  'VALSTART': 'OGP',
  'INSTCOMP': 'OGP',
  'ACTCOMP': 'OGP',
  'VALCOMP': 'OGP',
  'VALCOM': 'OGP',
  'CONTWORK': 'OPEN'
};

const FE_XPRO_KELOMPOK_MAP = {
  'PS': 'PS',
  'REJECT_FCC': 'CANCELED',
  'CANCEL': 'CANCELED',
  'REVOKE': 'CANCELED',
  'FO_WFM': 'KENDALA',
  'PI': 'OPEN',
  'PRE_PI': 'BELUM PI',
  'SURVEY_NEW_MANJA': 'BELUM PI',
  'UNSC': 'BELUM PI',
  'INPROGRESS_SC': 'BELUM PI'
};

function toTimeMs(isoStr) {
  if (!isoStr) return 0;
  const t = new Date(isoStr).getTime();
  return isNaN(t) ? 0 : t;
}

function normalizeWoStatus(rawSt) {
  const u = String(rawSt || '').trim().toUpperCase();
  if (!u || u === '-') return '';
  return FE_STATUS_MAP[u] || FE_XPRO_KELOMPOK_MAP[u] || u;
}

function extractWoNumeric(woNum) {
  const m = String(woNum || '').match(/\d+/g);
  if (!m) return -1;
  const n = Number(m.join(''));
  return isNaN(n) ? -1 : n;
}

function compareWoDesc(a, b) {
  const numA = extractWoNumeric(a?.wo_number);
  const numB = extractWoNumeric(b?.wo_number);
  if (numA !== numB) return numB - numA;
  return String(b?.wo_number || '').localeCompare(String(a?.wo_number || ''));
}

// Aturan Latest Non-Canceled WO (berlaku untuk single-WO maupun multi-WO):
// 1. Abaikan CANCLWORK (CANCELED) selama masih ada WO non-canceled.
// 2. Jika 100% WO adalah CANCELED -> Status Global = CANCELED.
// 3. Dari WO non-canceled, ambil WO dengan Nomor WO terbesar sebagai penentu Status Global.
function getLatestWoStatus(order) {
  const wos = Array.isArray(order?.workorders) ? order.workorders : [];
  if (wos.length === 0) return null;

  const parsed = wos
    .map(w => ({
      wo_number: w?.wo_number || '',
      description: getCleanWoDescription(w?.description),
      raw_status: String(w?.wo_status || '').trim().toUpperCase(),
      norm_status: normalizeWoStatus(w?.wo_status)
    }))
    .filter(w => w.norm_status);

  if (!parsed.length) return null;

  const nonCanceled = parsed.filter(w => w.norm_status !== 'CANCELED');
  const pool = nonCanceled.length > 0 ? nonCanceled : parsed;
  if (pool.length > 1) pool.sort(compareWoDesc);

  const winner = pool[0];
  return {
    status: winner.norm_status,
    wo_number: winner.wo_number,
    raw_status: winner.raw_status,
    description: winner.description,
    total: wos.length,
    ignoredCanceled: nonCanceled.length > 0 ? (parsed.length - nonCanceled.length) : 0
  };
}

// Resolusi Status dari File Resmi: BIMA (WO terakhir non-canceled) / KPRO / XPRO
function getSystemStatusInfo(order) {
  const woLatest = getLatestWoStatus(order);
  const bimaStatus = (woLatest && woLatest.total > 1)
    ? woLatest.status
    : (order.status_date && order.status_mapped ? order.status_mapped : (woLatest ? woLatest.status : (order.status_mapped || 'OPEN')));
  const bimaMs = toTimeMs(order.status_date);

  const xproRaw = String(order.status_xpro || '').toUpperCase();
  const xproKelompok = String(order.xpro_kelompok_status || '').toUpperCase();
  const xproMapped = xproRaw
    ? (FE_STATUS_MAP[xproRaw] || xproRaw)
    : (xproKelompok ? (FE_XPRO_KELOMPOK_MAP[xproKelompok] || '') : '');
  const xproIsPs = xproMapped === 'PS' || xproKelompok === 'PS' || Boolean(order.ps_date_xpro);
  const xproIsCanceled = xproMapped === 'CANCELED' || xproKelompok === 'CANCEL' || xproKelompok === 'REVOKE' || xproKelompok === 'REJECT_FCC';
  const xproMs = toTimeMs(order.last_updated_xpro || order.ps_date_xpro);

  const kproRaw = String(order.status_kpro || '').toUpperCase();
  const kproMapped = kproRaw ? (FE_STATUS_MAP[kproRaw] || kproRaw) : '';
  const kproIsPs = kproMapped === 'PS' || Boolean(order.ps_date_kpro);
  const kproIsCanceled = kproMapped === 'CANCELED';
  const kproMs = toTimeMs(order.status_date_kpro || order.ps_date_kpro);

  // Jika BIMA dan KPRO sama-sama OGP (mis. VALSTART), status global tetap OGP terlepas dari tanggal update
  const bimaIsOgp = bimaStatus === 'OGP';
  const kproIsOgp = kproMapped === 'OGP';
  if (bimaIsOgp && kproIsOgp && !xproIsPs && !xproIsCanceled) {
    return { status: 'OGP', source: 'KPRO' };
  }

  // Jika ada data KPRO/XPRO yang lebih baru dari BIMA (atau BIMA tidak punya status_date),
  // jangan biarkan ps_date_kpro / ps_date_xpro lama memaksa status menjadi PS jika status
  // KPRO/XPRO terbaru sudah kembali ke non-PS (mis. VALSTART / OGP).
  const hasKpro = Boolean(kproMapped || order.ps_date_kpro);
  const hasXpro = Boolean(xproMapped || order.ps_date_xpro);
  const kproFresh = hasKpro && (!order.status_date || kproMs >= bimaMs);
  const xproFresh = hasXpro && (!order.status_date || xproMs >= bimaMs);

  if (!order.status_date) {
    if (kproMapped && kproMs >= xproMs) return { status: kproMapped, source: 'KPRO' };
    if (xproMapped) return { status: xproMapped, source: 'XPRO' };
    if (order.ps_date_kpro) return { status: 'PS', source: 'KPRO' };
    if (order.ps_date_xpro) return { status: 'PS', source: 'XPRO' };
  }

  // 1. Prioritas tertinggi: PS dari file resmi (hanya jika tidak tertimpa update KPRO/XPRO yang lebih baru)
  if (bimaStatus === 'PS' && !kproFresh && !xproFresh) return { status: 'PS', source: 'BIMA' };
  if (kproIsPs && (!xproIsPs || kproMs >= xproMs) && (!xproFresh || xproIsPs)) return { status: 'PS', source: 'KPRO' };
  if (xproIsPs && (!kproFresh || kproIsPs)) return { status: 'PS', source: 'XPRO' };

  // 2. Prioritas terminal kedua: CANCELED / REVOKE (mengalahkan OPEN/KENDALA yang stale)
  if (bimaStatus === 'CANCELED') return { status: 'CANCELED', source: 'BIMA' };
  if (xproIsCanceled && (!kproIsCanceled || xproMs >= kproMs)) return { status: 'CANCELED', source: 'XPRO' };
  if (kproIsCanceled) return { status: 'CANCELED', source: 'KPRO' };

  // 3. Status non-terminal terbaru berdasarkan timestamp (mengalahkan BIMA/PS lama jika KPRO/XPRO lebih baru)
  const xproNewer = xproMapped && (xproMs > bimaMs || (bimaStatus === 'PS' && xproMs >= bimaMs));
  const kproNewer = kproMapped && (kproMs > bimaMs || (bimaStatus === 'PS' && kproMs >= bimaMs));
  if (xproNewer && (!kproNewer || xproMs >= kproMs)) return { status: xproMapped, source: 'XPRO' };
  if (kproNewer) return { status: kproMapped, source: 'KPRO' };

  return { status: bimaStatus, source: 'BIMA' };
}

function isManualStatusSuperseded(order, sysInfo = getSystemStatusInfo(order)) {
  const manualStatus = order.status_manual ? String(order.status_manual).trim().toUpperCase() : '';
  if (!manualStatus) return false;
  if (sysInfo.status === 'PS') return true;
  if (sysInfo.status === manualStatus) return true;
  if (manualStatus === 'OGP' && (sysInfo.status === 'KENDALA' || sysInfo.status === 'CANCELED')) return true;
  if (sysInfo.status === 'CANCELED' && manualStatus !== 'PS') return true;
  return false;
}

// Prioritas Status Efektif: File resmi (BIMA/KPRO/XPRO) lebih utama daripada Manual.
// Manual hanya dipakai sebagai fallback sementara sebelum file resmi PS / selaras.
function getEffectiveStatusInfo(order) {
  const sysInfo = getSystemStatusInfo(order);
  const manualStatus = order.status_manual ? String(order.status_manual).trim().toUpperCase() : '';

  if (!manualStatus || isManualStatusSuperseded(order, sysInfo)) {
    return sysInfo;
  }

  return { status: manualStatus, source: 'Manual' };
}

function getEffectiveStatus(order) {
  return getEffectiveStatusInfo(order).status;
}

function isHsiOrder(order) {
  if (isOrbitOrder(order)) return false;
  return getOrderProductName(order).toUpperCase() === 'HSI' ||
         String(order.sc_normalized || '').toUpperCase().startsWith('SC');
}

// Point 5: Booking Date HSI eksklusif memprioritaskan TANGGAL_MANJA (booking_date_xpro)
function getEffectiveBookingDate(order) {
  if (isHsiOrder(order)) {
    return order.booking_date_xpro || order.effective_booking_date || order.booking_date || null;
  }
  return order.booking_date || order.effective_booking_date || null;
}

function getEffectivePsDate(order) {
  // Prioritas Tanggal PS: file resmi (KPRO -> XPRO -> BIMA termasuk WO terakhir non-canceled), Manual hanya fallback
  const effStatus = getEffectiveStatus(order);
  if (effStatus !== 'PS') return null;
  const sysInfo = getSystemStatusInfo(order);
  if (order.ps_date_kpro) return order.ps_date_kpro;
  if (order.ps_date_xpro) return order.ps_date_xpro;
  if (sysInfo.status === 'PS' && order.status_date) return order.status_date;
  if (order.ps_date_manual && order.status_manual === 'PS') return order.ps_date_manual;
  if (order.ps_date) return order.ps_date;
  return order.last_updated_xpro || order.status_date_kpro || order.status_date || order.ps_date_manual || null;
}

function getEffectiveStatusDate(order) {
  const candidates = [order.status_date, order.last_updated_xpro, order.status_date_kpro].filter(Boolean);
  if (!candidates.length) return null;
  candidates.sort((a, b) => toTimeMs(b) - toTimeMs(a));
  return candidates[0];
}

const SLA_BUCKETS = ['LATE > 3 Hari', 'LATE > 2 Hari', 'LATE > 1 Hari', 'ORDER HI', 'ORDER H+'];

function getSlaPriority(order) {
  const baseStr = getEffectiveBookingDate(order) || order.date_created;
  if (!baseStr) return { bucket: '', diffDays: 0 };
  const baseDate = new Date(baseStr);
  if (isNaN(baseDate)) return { bucket: '', diffDays: 0 };

  const todayMid = new Date();
  todayMid.setHours(0, 0, 0, 0);
  const baseMid = new Date(baseDate);
  baseMid.setHours(0, 0, 0, 0);

  const diffDays = Math.round((todayMid - baseMid) / 86400000);
  if (diffDays < 0) return { bucket: 'ORDER H+', diffDays };
  if (diffDays === 0) return { bucket: 'ORDER HI', diffDays };
  if (diffDays === 1) return { bucket: 'LATE > 1 Hari', diffDays };
  if (diffDays === 2) return { bucket: 'LATE > 2 Hari', diffDays };
  return { bucket: 'LATE > 3 Hari', diffDays };
}

function needsWorkfailAttention(order) {
  const sysInfo = getSystemStatusInfo(order);
  const effStatus = getEffectiveStatus(order);
  const isClosed = effStatus === 'PS' || effStatus === 'CANCELED' || sysInfo.status === 'PS' || sysInfo.status === 'CANCELED';
  if (isClosed) return false;

  const hasKendalaSignal = Boolean(
    order.kendala_sub ||
    order.detail_kendala_manual ||
    order.kpro_error_code ||
    order.kpro_suberror_code ||
    order.xpro_suberror ||
    String(order.status_manual || '').trim().toUpperCase() === 'KENDALA'
  );
  if (!hasKendalaSignal) return false;

  const isSystemWorkfail =
    sysInfo.status === 'KENDALA' ||
    String(order.raw_status || '').toUpperCase() === 'WORKFAIL' ||
    String(order.status_xpro || '').toUpperCase() === 'WORKFAIL' ||
    String(order.status_kpro || '').toUpperCase() === 'WORKFAIL';

  return !isSystemWorkfail;
}

// Status efektif khusus Analisa Tim agar 100% sinkron dengan input manual (kendala, OGP, PS, batal):
// - PS / CANCELED tetap final
// - KENDALA resmi maupun kendala manual (kendala_sub / detail_kendala_manual) -> KENDALA
// - BELUM PI yang sudah tersend dianggap order matang -> OPEN
function getTeamAnalysisStatus(order) {
  const rawSt = getEffectiveStatus(order);
  if (rawSt === 'PS' || rawSt === 'CANCELED') return rawSt;
  if (rawSt === 'KENDALA' || needsWorkfailAttention(order)) return 'KENDALA';
  if (rawSt === 'BELUM PI') return 'OPEN';
  return rawSt; // 'OPEN' atau 'OGP'
}

// ==================== STATE ====================
const sbClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentSession = null;
let currentUserRole = 'viewer';
let realtimeChannel = null;

let allOrders = [];
let allTeknisi = [];
let allTeams = [];
let allTeamMembers = [];
let todayRoster = [];        // Roster untuk hari berjalan (dipakai Analisa Tim & badge Monitoring)
let allTimHistory = [];      // Histori penugasan tim per (tanggal, sc_normalized)
let rosterDraftMap = {};     // teknisi_id -> { tim_id, status_hadir, catatan } untuk tab Roster Harian
let currentRosterDate = getTodayYMD();

let selectedDateRange = [];
let taDateRange = [];
let periodeInitialized = false;
let ovPeriodeInitialized = false;

let currentCategory = 'PSB';
let currentPage = 1;
const PAGE_SIZE = 50;
let activeEditSC = null;
let suppressFilterEvents = false;
let realtimeDebounceTimer = null;
let suppressRealtimeUntil = 0;

// Fast O(1) Lookup Caches (di-rebuild saat data master/roster berubah)
let teamByIdMap = new Map();
let teamByNameMap = new Map();
let teamByTeknisiMap = new Map();
let teamMembersMap = new Map();
let todayRosterStatusMap = new Map();
let timHistoryByScMap = new Map();

function debounce(fn, waitMs = 180) {
  let t = null;
  return function (...args) {
    clearTimeout(t);
    t = setTimeout(() => fn.apply(this, args), waitMs);
  };
}

const debouncedOrderSearch = debounce(() => { currentPage = 1; renderTable(); }, 180);
const debouncedTaSearch = debounce(() => renderTeamAnalysis(), 180);
const debouncedRosterSearch = debounce(() => renderRosterTable(), 180);
const debouncedMapSearch = debounce(() => renderTeamMappingTable(), 180);

function onSearchInputChanged(inputId, btnId, kbdId = null) {
  const val = document.getElementById(inputId)?.value || '';
  const hasText = val.length > 0;
  document.getElementById(btnId)?.classList.toggle('hidden', !hasText);
  if (kbdId) {
    document.getElementById(kbdId)?.classList.toggle('sm:inline-block', !hasText);
  }
}

function syncAllSearchClearBtns() {
  onSearchInputChanged('searchInput', 'btnClearSearch', 'kbdSearchHint');
  onSearchInputChanged('taSearch', 'btnClearTaSearch');
  onSearchInputChanged('rosterSearch', 'btnClearRosterSearch');
  onSearchInputChanged('mapSearch', 'btnClearMapSearch');
}

function clearSearchField(inputId) {
  const el = document.getElementById(inputId);
  if (!el) return;
  el.value = '';
  el.focus();
  if (inputId === 'searchInput') {
    onSearchInputChanged('searchInput', 'btnClearSearch', 'kbdSearchHint');
    currentPage = 1;
    renderTable();
  } else if (inputId === 'taSearch') {
    onSearchInputChanged('taSearch', 'btnClearTaSearch');
    renderTeamAnalysis();
  } else if (inputId === 'rosterSearch') {
    onSearchInputChanged('rosterSearch', 'btnClearRosterSearch');
    renderRosterTable();
  } else if (inputId === 'mapSearch') {
    onSearchInputChanged('mapSearch', 'btnClearMapSearch');
    renderTeamMappingTable();
  }
}

function rebuildMasterCaches() {
  teamByIdMap = new Map();
  teamByNameMap = new Map();
  allTeams.forEach(t => {
    teamByIdMap.set(t.id, t);
    if (t.nama_tim) teamByNameMap.set(String(t.nama_tim).toUpperCase(), t);
  });

  const tekById = new Map();
  allTeknisi.forEach(t => tekById.set(t.id, t));

  teamByTeknisiMap = new Map();
  teamMembersMap = new Map();
  allTeamMembers.forEach(m => {
    const team = teamByIdMap.get(m.tim_id);
    if (team && !teamByTeknisiMap.has(m.teknisi_id)) {
      teamByTeknisiMap.set(m.teknisi_id, team);
    }
    const tek = tekById.get(m.teknisi_id);
    if (tek) {
      if (!teamMembersMap.has(m.tim_id)) teamMembersMap.set(m.tim_id, []);
      teamMembersMap.get(m.tim_id).push({ ...m, nama: tek.nama, nik: tek.nik, is_active: tek.is_active });
    }
  });
  teamMembersMap.forEach(list => {
    list.sort((a, b) => (a.peran === 'LEADER' ? -1 : 1) - (b.peran === 'LEADER' ? -1 : 1));
  });

  rebuildTodayRosterCache();
}

function rebuildTodayRosterCache() {
  todayRosterStatusMap = new Map();
  allTeams.forEach(t => {
    todayRosterStatusMap.set(t.id, computeTeamRosterStatus(t.id, todayRoster));
  });
}

function rebuildTimHistoryCache() {
  timHistoryByScMap = new Map();
  (allTimHistory || []).forEach(h => {
    if (!h || !h.sc_normalized) return;
    const sc = String(h.sc_normalized);
    if (!timHistoryByScMap.has(sc)) timHistoryByScMap.set(sc, []);
    timHistoryByScMap.get(sc).push(h);
  });
  timHistoryByScMap.forEach(list => {
    list.sort((a, b) => String(a.tanggal || '').localeCompare(String(b.tanggal || '')));
  });
}

function upsertLocalTimHistory(entry) {
  if (!entry || !entry.sc_normalized || !entry.tanggal) return;
  const sc = String(entry.sc_normalized);
  const tgl = String(entry.tanggal).slice(0, 10);
  const idx = allTimHistory.findIndex(x => String(x.sc_normalized) === sc && String(x.tanggal || '').slice(0, 10) === tgl);
  if (entry.unassign) {
    if (idx !== -1) allTimHistory.splice(idx, 1);
  } else {
    const cleanRow = {
      tanggal: tgl,
      sc_normalized: sc,
      tim_id: entry.tim_id || null,
      tim_nama: entry.tim_nama || null,
      teknisi_id: entry.teknisi_id || null,
      teknisi_nama: entry.teknisi_nama || null,
      status_snapshot: entry.status_snapshot || 'OPEN',
      kendala_sub: entry.kendala_sub || null,
      keterangan: entry.keterangan || null,
      updated_at: new Date().toISOString()
    };
    if (idx !== -1) allTimHistory[idx] = Object.assign({}, allTimHistory[idx], cleanRow);
    else allTimHistory.push(cleanRow);
  }
  rebuildTimHistoryCache();
}

function resolveHistoryTeam(h) {
  if (!h) return null;
  if (h.tim_id && teamByIdMap.has(h.tim_id)) return teamByIdMap.get(h.tim_id);
  if (h.tim_nama && teamByNameMap.has(String(h.tim_nama).toUpperCase())) return teamByNameMap.get(String(h.tim_nama).toUpperCase());
  if (h.teknisi_id && teamByTeknisiMap.has(h.teknisi_id)) return teamByTeknisiMap.get(h.teknisi_id);
  return null;
}

function resolveHistoryTeamName(h) {
  const t = resolveHistoryTeam(h);
  if (t) return t.nama_tim;
  return h?.tim_nama || '';
}

function buildTodayHistoryEntry(orderObj) {
  const team = getOrderTeam(orderObj);
  const timId = orderObj.tim_id || (team ? team.id : null);
  const timNama = orderObj.tim_nama || (team ? team.nama_tim : null);
  const tekId = orderObj.teknisi_id || null;
  const tekNama = orderObj.teknisi_nama || null;
  const hasAssignee = Boolean(timId || timNama || tekId || tekNama);
  const tanggal = getTodayYMD();

  if (!hasAssignee) {
    return { tanggal, sc_normalized: orderObj.sc_normalized, unassign: true };
  }
  return {
    tanggal,
    sc_normalized: orderObj.sc_normalized,
    tim_id: timId,
    tim_nama: timNama,
    teknisi_id: tekId,
    teknisi_nama: tekNama,
    status_snapshot: getTeamAnalysisStatus(orderObj),
    kendala_sub: orderObj.kendala_sub || null,
    keterangan: orderObj.keterangan_manual || orderObj.detail_kendala_manual || null
  };
}

let filterAtensiOnly = false;
let psCardMode = 'aktual'; // 'aktual' | 'prognosa'
const pendingOgpScs = new Set();
let lastPrognosaSnapshot = null;
let activeCardFilter = null; // null | { type: 'total_today'|'open_today'|'other_today'|'sisa_open'|'ps_today'|'ps_bucket'|'kendala_today'|'kendala_sub_today', value?: string }
let taCategory = 'ALL';
let taSortCol = 'bobot';
let taSortDir = 'desc';

// TomSelect & Flatpickr instances
let tsDateField, tsYear, tsMonth, tsSA, tsWz, tsTim, tsStatus, tsSlaPriority, tsKendalaFilter, tsProduct;
let tsOvYear, tsOvMonth;
let tsTaPeriod, tsTaSA, tsTaRoster;
let tsRosterSA, tsMapSA;
let tsEditStatusManual, tsEditCrm, tsEditTim, tsEditTeknisi, tsEditKendalaSub;
let tsTmArea = null, tsTmM1 = null, tsTmM2 = null;
let activeEditTeamId = null;
let fpDateRange = null, fpPsDateManual = null, fpRosterDate = null, fpTaDateRange = null;

// Charts
let chartSaBar = null, chartStatusDonut = null, chartErrorCodePareto = null, chartSubErrorPareto = null, chartTeamBar = null;

// ==================== TEAM & ROSTER HELPERS (O(1) CACHED) ====================
function getTeamMembersList(timId) {
  return teamMembersMap.get(timId) || [];
}

function getTeamByTeknisiId(tekId) {
  if (!tekId) return null;
  return teamByTeknisiMap.get(tekId) || null;
}

function getOrderTeam(order) {
  if (order.tim_id) {
    const t = teamByIdMap.get(order.tim_id);
    if (t) return t;
  }
  if (order.tim_nama) {
    const t = teamByNameMap.get(String(order.tim_nama).toUpperCase());
    if (t) return t;
  }
  if (order.teknisi_id) {
    return teamByTeknisiMap.get(order.teknisi_id) || null;
  }
  return null;
}

function getOrderTeamName(order) {
  const t = getOrderTeam(order);
  if (t) return t.nama_tim;
  if (order.tim_nama) return order.tim_nama;
  if (order.tim_display) return order.tim_display;
  return '';
}

function getTeamRosterStatus(timId, rosterSource = todayRoster) {
  if (rosterSource === todayRoster && todayRosterStatusMap.has(timId)) {
    return todayRosterStatusMap.get(timId);
  }
  return computeTeamRosterStatus(timId, rosterSource);
}

function computeTeamRosterStatus(timId, rosterSource = todayRoster) {
  const members = getTeamMembersList(timId).filter(m => m.is_active !== false);
  const rosterByTek = new Map();
  (rosterSource || []).forEach(r => rosterByTek.set(r.teknisi_id, r));

  // Hitung anggota mapping + backup eksternal yang hari ini ditempatkan ke timId
  const extraBackup = (rosterSource || []).filter(
    r => r.tim_id === timId && PRESENT_STATUSES.has(r.status_hadir) && !members.some(m => m.teknisi_id === r.teknisi_id)
  );

  let recordedCount = 0;
  let presentCount = 0;
  members.forEach(m => {
    const rec = rosterByTek.get(m.teknisi_id);
    if (rec) {
      recordedCount++;
      if (PRESENT_STATUSES.has(rec.status_hadir)) presentCount++;
    }
  });
  presentCount += extraBackup.length;

  const totalMapped = members.length;
  if (totalMapped === 0 && extraBackup.length === 0) {
    return { code: 'KOSONG', label: 'KOSONG', present: 0, total: 0 };
  }
  if (recordedCount === 0 && extraBackup.length === 0) {
    return { code: 'BELUM', label: 'BELUM', present: 0, total: totalMapped };
  }
  if (presentCount === 0) {
    return { code: 'ABSEN', label: 'ABSEN', present: 0, total: totalMapped };
  }
  if (presentCount >= 2) {
    return { code: 'FULL', label: `FULL (${presentCount})`, present: presentCount, total: Math.max(totalMapped, presentCount) };
  }
  if (totalMapped <= 1) {
    return { code: 'SOLO', label: 'SOLO (1)', present: 1, total: 1 };
  }
  return { code: 'SOLO', label: `SOLO (1/${totalMapped})`, present: 1, total: totalMapped };
}

function rosterBadgeHtml(st) {
  const map = {
    'FULL': 'bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30',
    'SOLO': 'bg-[#ffae1f]/15 text-[#d98a00] border-[#ffae1f]/30',
    'ABSEN': 'bg-[#fa896b]/15 text-[#fa896b] border-[#fa896b]/35',
    'BELUM': 'bg-slate-500/15 ta-text-muted border-slate-500/30',
    'KOSONG': 'bg-slate-500/10 ta-text-muted border-slate-500/20'
  };
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${map[st.code] || map.BELUM} whitespace-nowrap">${esc(st.label)}</span>`;
}

// ==================== INIT ====================
document.addEventListener('DOMContentLoaded', async () => {
  initTheme();

  const todayShort = new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
  const pill = document.querySelector('#todayDatePill span');
  if (pill) {
    pill.textContent = new Date().toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  }
  const psLbl = document.getElementById('sumPsDateLbl');
  const kdLbl = document.getElementById('sumKendalaDateLbl');
  if (psLbl) psLbl.textContent = todayShort;
  if (kdLbl) kdLbl.textContent = todayShort;

  initTomSelects();
  initDatePickers();
  initKeyboardShortcuts();
  restoreSidebarState();

  const { data: { session } } = await sbClient.auth.getSession();
  if (session) {
    await onAuthSuccess(session);
  } else {
    showLoginScreen();
  }

  sbClient.auth.onAuthStateChange((_event, session) => {
    currentSession = session;
    if (!session) showLoginScreen();
  });
});

// ==================== THEME ====================
function initTheme() {
  applyTheme(localStorage.getItem('orderadmin_theme') || 'light');
}
function toggleTheme() {
  const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  localStorage.setItem('orderadmin_theme', next);
  applyTheme(next);
  if (!document.getElementById('viewOverview').classList.contains('hidden')) renderOverviewAnalytics();
  if (!document.getElementById('viewTeamAnalysis').classList.contains('hidden')) renderTeamAnalysis();
}
function applyTheme(mode) {
  document.documentElement.classList.toggle('dark', mode === 'dark');
  document.documentElement.classList.toggle('light', mode === 'light');
  document.querySelectorAll('.theme-icon').forEach(ic => {
    ic.className = mode === 'dark' ? 'theme-icon fa-solid fa-sun text-xs text-[#ffae1f]' : 'theme-icon fa-solid fa-moon text-xs';
  });
}
function isDarkMode() { return document.documentElement.classList.contains('dark'); }

// ==================== SIDEBAR ====================
function toggleSidebarCollapse() {
  const isCollapsed = document.getElementById('sidebar').classList.toggle('sidebar-collapsed');
  localStorage.setItem('sidebar_collapsed', isCollapsed ? '1' : '0');
}
function restoreSidebarState() {
  if (localStorage.getItem('sidebar_collapsed') === '1') {
    document.getElementById('sidebar')?.classList.add('sidebar-collapsed');
  }
}
function toggleMobileSidebar(show) {
  document.getElementById('sidebar').classList.toggle('-translate-x-full', !show);
  document.getElementById('mobileSidebarBackdrop').classList.toggle('hidden', !show);
}

// ==================== SAFE DROPDOWN SYNC & FILTER SNAPSHOT ====================
function syncTomSelectOptionsSafe(ts, newOptions, keepSelected = true) {
  if (!ts) return;
  const prevSuppress = suppressFilterEvents;
  suppressFilterEvents = true;
  try {
    const rawVal = ts.getValue();
    const selectedArr = Array.isArray(rawVal) ? rawVal.map(String) : (rawVal ? [String(rawVal)] : []);
    const selectedSet = new Set(selectedArr);
    const nextMap = new Map(newOptions.map(o => [String(o.value), o]));

    let changed = false;
    Object.keys(ts.options).forEach(existingKey => {
      if (!nextMap.has(existingKey) && !(keepSelected && selectedSet.has(existingKey))) {
        ts.removeOption(existingKey);
        changed = true;
      }
    });
    nextMap.forEach((opt, key) => {
      if (!ts.options[key]) {
        ts.addOption(opt);
        changed = true;
      } else if (ts.options[key].text !== opt.text) {
        ts.updateOption(key, opt);
        changed = true;
      }
    });
    if (changed && !ts.isOpen) ts.refreshOptions(false);
  } finally {
    suppressFilterEvents = prevSuppress;
  }
}

function snapshotFilters() {
  return {
    dateField: tsDateField ? tsDateField.getValue() : 'any',
    years: tsYear ? [...(Array.isArray(tsYear.getValue()) ? tsYear.getValue() : [])] : [],
    months: tsMonth ? [...(Array.isArray(tsMonth.getValue()) ? tsMonth.getValue() : [])] : [],
    dateRange: selectedDateRange.map(d => new Date(d.getTime())),
    sas: tsSA ? [...(Array.isArray(tsSA.getValue()) ? tsSA.getValue() : [])] : [],
    wzs: tsWz ? [...(Array.isArray(tsWz.getValue()) ? tsWz.getValue() : [])] : [],
    tims: tsTim ? [...(Array.isArray(tsTim.getValue()) ? tsTim.getValue() : [])] : [],
    statuses: tsStatus ? [...(Array.isArray(tsStatus.getValue()) ? tsStatus.getValue() : [])] : [],
    slas: tsSlaPriority ? [...(Array.isArray(tsSlaPriority.getValue()) ? tsSlaPriority.getValue() : [])] : [],
    kendalas: tsKendalaFilter ? [...(Array.isArray(tsKendalaFilter.getValue()) ? tsKendalaFilter.getValue() : [])] : [],
    products: tsProduct ? [...(Array.isArray(tsProduct.getValue()) ? tsProduct.getValue() : [])] : [],
    search: document.getElementById('searchInput')?.value || '',
    atensi: filterAtensiOnly,
    cardFilter: activeCardFilter ? Object.assign({}, activeCardFilter) : null,
    category: currentCategory,
    page: currentPage
  };
}

function restoreFilters(snap) {
  if (!snap) return;
  const prevSuppress = suppressFilterEvents;
  suppressFilterEvents = true;
  try {
    if (tsDateField && snap.dateField) tsDateField.setValue(snap.dateField, true);
    if (tsYear) tsYear.setValue(snap.years, true);
    if (tsMonth) tsMonth.setValue(snap.months, true);
    if (tsSA) tsSA.setValue(snap.sas, true);
    syncWorkzoneOptionsBySA(true);
    if (tsWz) tsWz.setValue(snap.wzs, true);
    if (tsTim) tsTim.setValue(snap.tims, true);
    if (tsStatus) tsStatus.setValue(snap.statuses, true);
    if (tsSlaPriority) tsSlaPriority.setValue(snap.slas, true);
    if (tsKendalaFilter) tsKendalaFilter.setValue(snap.kendalas, true);
    if (tsProduct) tsProduct.setValue(snap.products, true);

    selectedDateRange = snap.dateRange;
    if (fpDateRange) { if (snap.dateRange.length > 0) fpDateRange.setDate(snap.dateRange, false); else fpDateRange.clear(); }
    document.getElementById('btnClearDateRange')?.classList.toggle('hidden', snap.dateRange.length === 0);

    const searchEl = document.getElementById('searchInput');
    if (searchEl) searchEl.value = snap.search;
    syncAllSearchClearBtns();

    filterAtensiOnly = snap.atensi;
    activeCardFilter = snap.cardFilter ? Object.assign({}, snap.cardFilter) : null;
    setTabUiOnly(snap.category);
    currentPage = snap.page;
  } finally {
    suppressFilterEvents = prevSuppress;
  }
}

// ==================== FLATPICKR ====================
function initDatePickers() {
  if (typeof flatpickr === 'undefined') return;
  fpDateRange = flatpickr('#filterDateRange', {
    mode: 'range',
    dateFormat: 'd M Y',
    allowInput: false,
    onChange: (selectedDates) => {
      if (suppressFilterEvents) return;
      selectedDateRange = selectedDates;
      document.getElementById('btnClearDateRange').classList.toggle('hidden', selectedDates.length === 0);
      onFilterChanged();
    }
  });
  fpPsDateManual = flatpickr('#editPsDateManual', {
    enableTime: true,
    time_24hr: true,
    dateFormat: 'd M Y H:i',
    allowInput: false,
    onChange: (selectedDates) => {
      document.getElementById('btnClearPsDateManual')?.classList.toggle('hidden', selectedDates.length === 0);
    }
  });
  fpRosterDate = flatpickr('#rosterDateInput', {
    dateFormat: 'd M Y',
    defaultDate: new Date(),
    allowInput: false,
    onChange: (selectedDates) => {
      if (selectedDates[0]) {
        currentRosterDate = toLocalYMD(selectedDates[0]);
        loadRosterForDate(currentRosterDate);
      }
    }
  });
  fpTaDateRange = flatpickr('#taDateRange', {
    mode: 'range',
    dateFormat: 'd M Y',
    allowInput: false,
    onChange: (selectedDates) => {
      taDateRange = selectedDates;
      renderTeamAnalysis();
    }
  });
}

function clearPsDateManual() {
  if (fpPsDateManual) fpPsDateManual.clear();
  document.getElementById('btnClearPsDateManual')?.classList.add('hidden');
}

function syncManualPsDateVisibility(statusVal, autoFillToday = false) {
  const wrap = document.getElementById('editPsDateManualWrap');
  const isPs = statusVal === 'PS';
  if (wrap) wrap.classList.toggle('hidden', !isPs);
  if (isPs && autoFillToday && fpPsDateManual && fpPsDateManual.selectedDates.length === 0) {
    fpPsDateManual.setDate(new Date(), true);
  } else if (!isPs && fpPsDateManual) {
    fpPsDateManual.clear();
    document.getElementById('btnClearPsDateManual')?.classList.add('hidden');
  }
  updateOgpTeamWarning();
}

function updateOgpTeamWarning() {
  const warn = document.getElementById('editOgpTeamWarn');
  if (!warn) return;
  const st = tsEditStatusManual ? tsEditStatusManual.getValue() : '';
  const hasExecutor = Boolean((tsEditTim && tsEditTim.getValue()) || (tsEditTeknisi && tsEditTeknisi.getValue()));
  warn.classList.toggle('hidden', !(st === 'OGP' && !hasExecutor));
}

function setPsCardMode(mode) {
  psCardMode = mode === 'prognosa' ? 'prognosa' : 'aktual';
  const bA = document.getElementById('btnPsModeAktual');
  const bP = document.getElementById('btnPsModePrognosa');
  if (bA && bP) {
    bA.className = psCardMode === 'aktual'
      ? 'px-2 py-1 rounded-md bg-[#13deb9] text-[#0b2e28] transition'
      : 'px-2 py-1 rounded-md ta-text-muted hover:text-[#0fa98c] transition';
    bP.className = psCardMode === 'prognosa'
      ? 'px-2 py-1 rounded-md bg-[#49beff] text-[#082436] transition'
      : 'px-2 py-1 rounded-md ta-text-muted hover:text-[#0e88c2] transition';
  }
  updateSummaryAndTabCounts();
}

async function copyPrognosaSummary() {
  const snap = lastPrognosaSnapshot;
  if (!snap) return;
  const saFilter = tsSA ? tsSA.getValue() : [];
  const areaLabel = saFilter.length > 0 ? saFilter.join(', ') : 'All SA';
  const lines = [
    `*Prognosa PS (${snap.label}) — ${areaLabel}*`,
    `Total Prognosa: *${snap.psTotal + snap.ogpTotal}* (PS: ${snap.psTotal} | OGP: +${snap.ogpTotal})`,
    ''
  ];
  const labels = [
    ['INDIHOME', 'IndiHome'], ['HSI', 'HSI'], ['DATIN', 'DATIN'], ['TIF', 'TIF'],
    ['ORBIT', 'Orbit'], ['PDA', 'PDA'], ['MO', 'Modif'], ['DO', 'DO'], ['LAINNYA', 'Lainnya']
  ];
  labels.forEach(([k, lbl]) => {
    const ps = snap.ps[k] || 0;
    const ogp = snap.ogp[k] || 0;
    if (ps > 0 || ogp > 0) {
      lines.push(`• ${lbl}: ${ps + ogp} (PS ${ps}${ogp > 0 ? ` + OGP ${ogp}` : ''})`);
    }
  });
  const text = lines.join('\n');
  try {
    await navigator.clipboard.writeText(text);
    Swal.fire({ icon: 'success', title: 'Ringkasan Disalin', timer: 950, showConfirmButton: false });
  } catch (_err) {
    Swal.fire({ title: 'Ringkasan Prognosa', html: `<textarea class="w-full h-40 p-2 text-xs font-mono ta-input rounded-lg" readonly>${esc(text)}</textarea>`, confirmButtonText: 'Tutup' });
  }
}

async function quickToggleOgp(sc) {
  if (currentUserRole !== 'admin') return;
  if (pendingOgpScs.has(sc)) return; // Cegah klik ganda saat sinkronisasi berjalan

  const idx = allOrders.findIndex(x => x.sc_normalized === sc);
  if (idx === -1) return;

  const prevOrder = Object.assign({}, allOrders[idx]);
  const curEff = getEffectiveStatus(prevOrder);
  const nextStatusManual = curEff === 'OGP' ? null : 'OGP';
  const payload = {
    status_manual: nextStatusManual,
    ps_date_manual: null
  };

  // Optimistic UI: ubah status & angka prognosa seketika, kunci tombol sampai server selesai
  pendingOgpScs.add(sc);
  markLocalWrite_();
  const nextOrder = Object.assign({}, prevOrder, payload, { updated_at: new Date().toISOString() });
  const histEntry = buildTodayHistoryEntry(nextOrder);
  const sendHist = !histEntry.unassign ? histEntry : null;

  allOrders[idx] = nextOrder;
  if (sendHist) upsertLocalTimHistory(sendHist);
  updateSummaryAndTabCounts();
  renderTable();
  if (!document.getElementById('viewTeamAnalysis').classList.contains('hidden')) renderTeamAnalysis();

  try {
    await gasPost({ action: 'update_manual', sc_normalized: sc, payload, history_entry: sendHist });
  } catch (err) {
    // Rollback otomatis jika request ke server gagal
    const rollbackIdx = allOrders.findIndex(x => x.sc_normalized === sc);
    if (rollbackIdx !== -1) allOrders[rollbackIdx] = prevOrder;
    const prevHist = buildTodayHistoryEntry(prevOrder);
    if (!prevHist.unassign) upsertLocalTimHistory(prevHist);
    Swal.fire('Gagal', err.message, 'error');
  } finally {
    pendingOgpScs.delete(sc);
    updateSummaryAndTabCounts();
    renderTable();
    if (!document.getElementById('viewTeamAnalysis').classList.contains('hidden')) renderTeamAnalysis();
  }
}

function clearDateRange() {
  if (fpDateRange) fpDateRange.clear();
  selectedDateRange = [];
  document.getElementById('btnClearDateRange').classList.add('hidden');
  onFilterChanged();
}

function clearActiveCardFilter() {
  activeCardFilter = null;
  updateSummaryAndTabCounts();
  renderTable();
}

function getCardFilterLabel(cf) {
  if (!cf) return '';
  if (cf.type === 'total_today') return 'Total Hari Ini';
  if (cf.type === 'open_today') return 'Open Hari Ini';
  if (cf.type === 'other_today') return 'PI / Batal Hari Ini';
  if (cf.type === 'sisa_open') return 'Sisa Open Bulan';
  if (cf.type === 'ps_today') return 'Semua PS';
  if (cf.type === 'ogp_today') return 'Semua OGP';
  if (cf.type === 'ps_bucket' || cf.type === 'ogp_bucket') {
    const lblMap = { INDIHOME: 'IndiHome', HSI: 'HSI', DATIN: 'DATIN', TIF: 'TIF', ORBIT: 'Orbit', PDA: 'PDA', MO: 'Modif', DO: 'DO', LAINNYA: 'Lainnya' };
    return `${cf.type === 'ogp_bucket' ? 'OGP' : 'PS'} • ${lblMap[cf.value] || cf.value}`;
  }
  if (cf.type === 'kendala_today') return 'Kendala';
  if (cf.type === 'kendala_sub_today') return `Kendala • ${cf.value}`;
  if (cf.type === 'ta_status') return `Analisa Tim${cf.value ? ' • ' + cf.value : ''}`;
  return '';
}

function setTabUiOnly(cat) {
  currentCategory = cat;
  document.querySelectorAll('.cat-tab').forEach(btn => {
    const active = btn.dataset.cat === cat;
    btn.className = active
      ? 'cat-tab px-3 py-1.5 rounded-md text-xs font-semibold bg-[#5d87ff] text-white transition'
      : 'cat-tab px-3 py-1.5 rounded-md text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition';
  });
}

function applyCardFilter(type, value = null) {
  const same = activeCardFilter && activeCardFilter.type === type && (activeCardFilter.value || null) === (value || null);
  if (same) {
    activeCardFilter = null;
    suppressFilterEvents = true;
    try {
      if (tsStatus) tsStatus.clear(true);
    } finally {
      suppressFilterEvents = false;
    }
    updateSummaryAndTabCounts();
    renderTable();
    return;
  }

  const bounds = getSummaryDateBounds();
  const sumRangeDates = [
    new Date(bounds.start.getFullYear(), bounds.start.getMonth(), bounds.start.getDate()),
    new Date(bounds.end.getFullYear(), bounds.end.getMonth(), bounds.end.getDate())
  ];
  const isSingleDay = bounds.startYMD === bounds.endYMD;

  filterAtensiOnly = false;
  const btnAt = document.getElementById('btnToggleAtensi');
  if (btnAt) {
    btnAt.className = 'px-3 py-1.5 rounded-lg border border-[#fa896b]/40 bg-[#fa896b]/10 text-[#fa896b] hover:bg-[#fa896b] hover:text-white font-semibold text-[11px] flex items-center gap-1.5 transition';
  }

  suppressFilterEvents = true;
  try {
    // Clear unrelated detail filters so table matches card count identically, keep Area/WZ/Produk
    [tsTim, tsSlaPriority, tsKendalaFilter].forEach(ts => ts && ts.clear(true));
    document.getElementById('searchInput').value = '';
    syncAllSearchClearBtns();
    if (tsDateField) tsDateField.setValue('auto', true);

    if (type === 'sisa_open') {
      const m = getSummaryMonthBounds();
      if (fpDateRange) fpDateRange.clear();
      selectedDateRange = [];
      document.getElementById('btnClearDateRange')?.classList.add('hidden');
      if (tsYear) tsYear.setValue([String(m.year)], true);
      if (tsMonth) tsMonth.setValue([String(m.month + 1)], true);
      if (tsStatus) tsStatus.setValue(['OPEN'], true);
    } else {
      // Align date picker to the summary card's active day/range
      selectedDateRange = isSingleDay ? [sumRangeDates[0]] : sumRangeDates;
      if (fpDateRange) fpDateRange.setDate(selectedDateRange, false);
      document.getElementById('btnClearDateRange')?.classList.remove('hidden');

      if (type === 'ps_today') {
        setTabUiOnly('ALL');
        if (tsStatus) tsStatus.setValue(['PS'], true);
      } else if (type === 'ogp_today') {
        setTabUiOnly('ALL');
        if (tsStatus) tsStatus.setValue(['OGP'], true);
      } else if (type === 'ps_bucket' || type === 'ogp_bucket') {
        const tabMap = { INDIHOME: 'PSB', HSI: 'PSB', DATIN: 'ALL', TIF: 'ALL', ORBIT: 'ORBIT', PDA: 'PDA', MO: 'MO', DO: 'DO', LAINNYA: 'ALL' };
        setTabUiOnly(tabMap[value] || 'ALL');
        if (tsStatus) tsStatus.setValue([type === 'ogp_bucket' ? 'OGP' : 'PS'], true);
      } else if (type === 'total_today') {
        if (tsStatus) tsStatus.clear(true);
      } else if (type === 'open_today') {
        if (tsStatus) tsStatus.setValue(['OPEN'], true);
      } else if (type === 'other_today') {
        if (tsStatus) tsStatus.setValue(['BELUM PI', 'CANCELED'], true);
      } else if (type === 'kendala_today' || type === 'kendala_sub_today') {
        if (tsStatus) tsStatus.clear(true);
      }
    }

    activeCardFilter = { type, value: value || null };
    currentPage = 1;
  } finally {
    suppressFilterEvents = false;
  }

  updateSummaryAndTabCounts();
  renderTable();
}

function syncCardFilterUI() {
  const pill = document.getElementById('activeCardPill');
  const pillText = document.getElementById('activeCardPillText');
  if (pill && pillText) {
    if (activeCardFilter) {
      pillText.textContent = getCardFilterLabel(activeCardFilter);
      pill.classList.remove('hidden');
    } else {
      pill.classList.add('hidden');
    }
  }

  const cf = activeCardFilter;
  const setRing = (id, on, cls) => {
    const el = document.getElementById(id);
    if (!el) return;
    ['sum-active', 'sum-active-green', 'sum-active-amber', 'sum-active-cyan'].forEach(c => el.classList.remove(c));
    if (on) el.classList.add(cls);
  };

  setRing('cardTotalToday', cf?.type === 'total_today', 'sum-active-cyan');
  setRing('chipOpenToday', cf?.type === 'open_today', 'sum-active');
  setRing('chipOtherToday', cf?.type === 'other_today', 'sum-active');
  setRing('cardSisaOpen', cf?.type === 'sisa_open', 'sum-active');
  setRing('cardPsToday', cf?.type === 'ps_today', 'sum-active-green');
  setRing('chipOgpToday', cf?.type === 'ogp_today', 'sum-active-cyan');
  setRing('cardKendalaToday', cf?.type === 'kendala_today', 'sum-active-amber');

  ['INDIHOME', 'HSI', 'DATIN', 'TIF', 'ORBIT', 'PDA', 'MO', 'DO', 'LAINNYA'].forEach(b => {
    const box = document.getElementById('psBox' + b);
    if (!box) return;
    box.classList.toggle('sum-active-green', cf?.type === 'ps_bucket' && cf?.value === b);
    box.classList.toggle('sum-active-cyan', cf?.type === 'ogp_bucket' && cf?.value === b);
    const matchTab =
      (currentCategory === 'PSB' && (b === 'INDIHOME' || b === 'HSI')) ||
      (currentCategory === b);
    const isAct = (cf?.type === 'ps_bucket' || cf?.type === 'ogp_bucket') && cf?.value === b;
    box.classList.toggle('ps-box-match', matchTab && !isAct);
  });
}

function toggleAtensiFilter() {
  activeCardFilter = null;
  filterAtensiOnly = !filterAtensiOnly;
  const btn = document.getElementById('btnToggleAtensi');
  if (btn) {
    btn.className = filterAtensiOnly
      ? 'px-3 py-1.5 rounded-lg border border-[#fa896b] bg-[#fa896b] text-white font-semibold text-[11px] flex items-center gap-1.5 transition shadow-sm'
      : 'px-3 py-1.5 rounded-lg border border-[#fa896b]/40 bg-[#fa896b]/10 text-[#fa896b] hover:bg-[#fa896b] hover:text-white font-semibold text-[11px] flex items-center gap-1.5 transition';
  }
  currentPage = 1;
  renderTable();
}

function resetAllFilters() {
  filterAtensiOnly = false;
  activeCardFilter = null;
  const btn = document.getElementById('btnToggleAtensi');
  if (btn) {
    btn.className = 'px-3 py-1.5 rounded-lg border border-[#fa896b]/40 bg-[#fa896b]/10 text-[#fa896b] hover:bg-[#fa896b] hover:text-white font-semibold text-[11px] flex items-center gap-1.5 transition';
  }
  suppressFilterEvents = true;
  try {
    if (tsDateField) tsDateField.setValue('auto', true);
    [tsYear, tsMonth, tsSA, tsWz, tsTim, tsStatus, tsSlaPriority, tsKendalaFilter, tsProduct].forEach(ts => ts && ts.clear(true));
    if (fpDateRange) fpDateRange.clear();
    selectedDateRange = [];
    document.getElementById('btnClearDateRange').classList.add('hidden');
    document.getElementById('searchInput').value = '';
    syncAllSearchClearBtns();
  } finally {
    suppressFilterEvents = false;
  }
  onFilterChanged();
}

function onFilterChanged() {
  if (suppressFilterEvents) return;
  activeCardFilter = null;
  currentPage = 1;
  syncWorkzoneOptionsBySA();
  updateSummaryAndTabCounts();
  renderTable();
}

function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      document.getElementById('searchInput')?.focus();
    } else if (e.key === 'Escape') {
      closeEditDrawer();
      closeTeamModal();
      toggleMobileSidebar(false);
    }
  });
}

// ==================== TOMSELECT INIT ====================
function initTomSelects() {
  const multiCfg = { plugins: ['remove_button'] };

  tsDateField = new TomSelect('#filterDateField', {
    options: [
      { value: 'auto', text: 'Tgl: Otomatis' },
      { value: 'ps_date', text: 'Tanggal PS' },
      { value: 'status_date', text: 'Status Date' },
      { value: 'date_created', text: 'Date Created' },
      { value: 'booking_date', text: 'Booking / Manja' },
      { value: 'any', text: 'Semua Tanggal' }
    ],
    items: ['auto'], allowEmptyOption: false,
    onChange: () => onFilterChanged()
  });

  tsYear = new TomSelect('#filterYear', { ...multiCfg, options: [], placeholder: 'Tahun', onChange: () => onFilterChanged() });
  tsMonth = new TomSelect('#filterMonth', {
    ...multiCfg, options: MONTH_NAMES.map((m, i) => ({ value: String(i + 1), text: m })),
    placeholder: 'Bulan', onChange: () => onFilterChanged()
  });
  tsSA = new TomSelect('#filterSA', {
    ...multiCfg, options: SA_LIST.map(sa => ({ value: sa, text: sa })),
    placeholder: 'Service Area', onChange: () => { if (suppressFilterEvents) return; currentPage = 1; syncWorkzoneOptionsBySA(); updateSummaryAndTabCounts(); renderTable(); }
  });
  tsWz = new TomSelect('#filterWz', {
    ...multiCfg, options: [], placeholder: 'Workzone',
    onChange: () => { if (suppressFilterEvents) return; currentPage = 1; updateSummaryAndTabCounts(); renderTable(); }
  });
  tsTim = new TomSelect('#filterTim', {
    ...multiCfg, options: [], placeholder: 'Tim',
    onChange: () => { if (suppressFilterEvents) return; activeCardFilter = null; currentPage = 1; updateSummaryAndTabCounts(); renderTable(); }
  });
  tsStatus = new TomSelect('#filterStatus', {
    ...multiCfg, options: ['OPEN', 'OGP', 'PS', 'KENDALA', 'BELUM PI', 'CANCELED'].map(v => ({ value: v, text: v })),
    placeholder: 'Status', onChange: () => { if (suppressFilterEvents) return; activeCardFilter = null; currentPage = 1; updateSummaryAndTabCounts(); renderTable(); }
  });
  tsSlaPriority = new TomSelect('#filterSlaPriority', {
    ...multiCfg, options: SLA_BUCKETS.map(v => ({ value: v, text: v })),
    placeholder: 'SLA', onChange: () => { if (suppressFilterEvents) return; activeCardFilter = null; currentPage = 1; updateSummaryAndTabCounts(); renderTable(); }
  });
  tsKendalaFilter = new TomSelect('#filterKendala', {
    ...multiCfg, options: KENDALA_OPTIONS, optgroups: KENDALA_OPTGROUPS, optgroupField: 'group',
    placeholder: 'Sub-Kendala', onChange: () => { if (suppressFilterEvents) return; activeCardFilter = null; currentPage = 1; updateSummaryAndTabCounts(); renderTable(); }
  });
  tsProduct = new TomSelect('#filterProduct', {
    ...multiCfg, options: [], placeholder: 'Produk',
    onChange: () => { if (suppressFilterEvents) return; currentPage = 1; updateSummaryAndTabCounts(); renderTable(); }
  });

  // Analisa Tim Filters
  tsTaPeriod = new TomSelect('#taPeriodMode', {
    options: [
      { value: 'today', text: 'Hari Ini' },
      { value: 'mtd_h1', text: 'MTD H-1' },
      { value: 'month', text: 'Bulan Ini' },
      { value: 'range', text: 'Rentang Tanggal' },
      { value: 'all', text: 'Semua' }
    ],
    items: ['month'], allowEmptyOption: false,
    onChange: (val) => {
      document.getElementById('taDateRangeWrap')?.classList.toggle('hidden', val !== 'range');
      renderTeamAnalysis();
    }
  });
  tsTaSA = new TomSelect('#taFilterSA', {
    ...multiCfg, options: SA_LIST.map(sa => ({ value: sa, text: sa })),
    placeholder: 'Service Area', onChange: () => renderTeamAnalysis()
  });

  tsTaRoster = new TomSelect('#taFilterRoster', {
    ...multiCfg,
    options: [
      { value: 'FULL', text: 'FULL' },
      { value: 'SOLO', text: 'SOLO' },
      { value: 'ABSEN', text: 'ABSEN' },
      { value: 'BELUM', text: 'BELUM' }
    ],
    placeholder: 'Roster', onChange: () => renderTeamAnalysis()
  });

  // Tim & Roster Filters
  tsRosterSA = new TomSelect('#rosterFilterSA', {
    ...multiCfg, options: SA_LIST.map(sa => ({ value: sa, text: sa })),
    placeholder: 'Service Area', onChange: () => renderRosterTable()
  });
  tsMapSA = new TomSelect('#mapFilterSA', {
    ...multiCfg, options: SA_LIST.map(sa => ({ value: sa, text: sa })),
    placeholder: 'Service Area', onChange: () => renderTeamMappingTable()
  });

  // Overview Independent Period Filters
  tsOvYear = new TomSelect('#ovFilterYear', { options: [], placeholder: 'Tahun', onChange: () => renderOverviewAnalytics() });
  tsOvMonth = new TomSelect('#ovFilterMonth', {
    options: MONTH_NAMES.map((m, i) => ({ value: String(i + 1), text: m })),
    placeholder: 'Bulan', onChange: () => renderOverviewAnalytics()
  });

  // Edit Drawer Selects
  tsEditStatusManual = new TomSelect('#editStatusManual', {
    options: [
      { value: '', text: 'Ikuti Sistem' },
      { value: 'OGP', text: 'OGP (Proses Create)' },
      { value: 'PS', text: 'PS' },
      { value: 'OPEN', text: 'OPEN' },
      { value: 'KENDALA', text: 'KENDALA' },
      { value: 'CANCELED', text: 'CANCELED' }
    ],
    items: [''], allowEmptyOption: true,
    onChange: (val) => syncManualPsDateVisibility(val, true)
  });
  tsEditCrm = new TomSelect('#editCrmType', {
    options: CRM_TYPES.map(v => ({ value: v, text: v })),
    allowEmptyOption: true, placeholder: 'Pilih Order Type'
  });
  tsEditTim = new TomSelect('#editTim', {
    options: [], allowEmptyOption: true, placeholder: 'Pilih Tim',
    onChange: (timId) => onDrawerTimChanged(timId)
  });
  tsEditTeknisi = new TomSelect('#editTeknisi', {
    options: [], allowEmptyOption: true, placeholder: 'Pilih Teknisi',
    onChange: (tekId) => onDrawerTeknisiChanged(tekId)
  });
  tsEditKendalaSub = new TomSelect('#editKendalaSub', {
    options: KENDALA_OPTIONS, optgroups: KENDALA_OPTGROUPS, optgroupField: 'group',
    allowEmptyOption: true, placeholder: 'Pilih Kendala',
    onChange: (val) => updateKendalaCatBadge(val)
  });
}

let drawerSyncGuard = false;
function onDrawerTimChanged(timId) {
  updateDrawerTeamWarning(timId);
  updateOgpTeamWarning();
  if (drawerSyncGuard || !timId) return;
  const members = getTeamMembersList(timId);
  if (members.length > 0) {
    const curTek = tsEditTeknisi.getValue();
    if (!curTek || !members.some(m => m.teknisi_id === curTek)) {
      drawerSyncGuard = true;
      tsEditTeknisi.setValue(members[0].teknisi_id, true);
      drawerSyncGuard = false;
    }
  }
}

function onDrawerTeknisiChanged(tekId) {
  updateOgpTeamWarning();
  if (drawerSyncGuard || !tekId) return;
  const mappedTeam = getTeamByTeknisiId(tekId);
  if (mappedTeam && tsEditTim.getValue() !== mappedTeam.id) {
    drawerSyncGuard = true;
    tsEditTim.setValue(mappedTeam.id, true);
    updateDrawerTeamWarning(mappedTeam.id);
    drawerSyncGuard = false;
  }
}

function updateDrawerTeamWarning(timId) {
  const box = document.getElementById('editTeamRosterWarn');
  if (!box) return;
  if (!timId) {
    box.classList.add('hidden');
    return;
  }
  const st = getTeamRosterStatus(timId, todayRoster);
  if (st.code === 'ABSEN') {
    box.querySelector('span').textContent = 'Tim ini tercatat ABSEN pada roster hari ini.';
    box.classList.remove('hidden');
  } else if (st.code === 'SOLO' && st.total >= 2) {
    box.querySelector('span').textContent = `Tim ini hanya hadir 1 dari ${st.total} teknisi (SOLO).`;
    box.classList.remove('hidden');
  } else {
    box.classList.add('hidden');
  }
}

function updateKendalaCatBadge(subVal) {
  const badge = document.getElementById('drawerKendalaCatBadge');
  const cat = getKendalaCategory(subVal);
  if (cat) {
    badge.textContent = cat;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

// ==================== SUPABASE AUTH ====================
function showLoginScreen() {
  document.getElementById('loginScreen').classList.remove('hidden');
  document.getElementById('appShell').classList.add('hidden');
  if (realtimeChannel) { sbClient.removeChannel(realtimeChannel); realtimeChannel = null; }
}

async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const btn = document.getElementById('btnLoginSubmit');
  btn.disabled = true; btn.textContent = 'Memverifikasi...';

  const { data, error } = await sbClient.auth.signInWithPassword({ email, password });
  btn.disabled = false; btn.textContent = 'Masuk';

  if (error) return Swal.fire('Login Gagal', error.message, 'error');
  await onAuthSuccess(data.session);
}

async function handleLogout() {
  await sbClient.auth.signOut();
  showLoginScreen();
}

async function onAuthSuccess(session) {
  currentSession = session;
  document.getElementById('loginScreen').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  await loadInitialData();
  initSupabaseRealtime();
}

// ==================== SUPABASE DIRECT API (TANPA GAS) ====================
let isLoadingDashboard = false;

async function sbFetchAll_(table, selectCols = '*', buildQueryFn = null, pageSize = 1000) {
  const allRows = [];
  let from = 0;
  while (true) {
    let q = sbClient.from(table).select(selectCols).range(from, from + pageSize - 1);
    if (typeof buildQueryFn === 'function') q = buildQueryFn(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    const batch = data || [];
    for (let i = 0; i < batch.length; i++) allRows.push(batch[i]);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return allRows;
}

async function sbFetchUserProfile_() {
  const user = currentSession?.user;
  const fallbackName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User';
  const fallbackRole = String(user?.app_metadata?.role || user?.user_metadata?.role || 'viewer').toLowerCase();
  if (!user?.id) return { full_name: fallbackName, role: fallbackRole };

  for (const tbl of ['user_profiles', 'profiles']) {
    try {
      const { data, error } = await sbClient.from(tbl).select('full_name, role').eq('id', user.id).maybeSingle();
      if (!error && data) {
        return {
          full_name: data.full_name || fallbackName,
          role: String(data.role || fallbackRole).trim().toLowerCase()
        };
      }
    } catch (_e) {}
  }
  return { full_name: fallbackName, role: fallbackRole };
}

async function sbSyncTimHistory_(scNormalized, histEntry) {
  if (!scNormalized || !histEntry) return;
  const tanggal = histEntry.tanggal || getTodayYMD();
  if (histEntry.unassign) {
    const { error } = await sbClient
      .from('order_tim_history')
      .delete()
      .eq('tanggal', tanggal)
      .eq('sc_normalized', scNormalized);
    if (error) console.warn('order_tim_history delete:', error.message);
    return;
  }
  const row = {
    tanggal,
    sc_normalized: scNormalized,
    tim_id: histEntry.tim_id || null,
    tim_nama: histEntry.tim_nama || null,
    teknisi_id: histEntry.teknisi_id || null,
    teknisi_nama: histEntry.teknisi_nama || null,
    status_snapshot: histEntry.status_snapshot || 'OPEN',
    kendala_sub: histEntry.kendala_sub || null,
    keterangan: histEntry.keterangan || null,
    updated_at: new Date().toISOString()
  };
  const { error } = await sbClient
    .from('order_tim_history')
    .upsert(row, { onConflict: 'tanggal,sc_normalized' });
  if (error) console.warn('order_tim_history upsert:', error.message);
}

// Adapter kompatibel agar seluruh pemanggil lama langsung terhubung ke Supabase (tanpa GAS)
async function gasGet(pathQuery) {
  const clean = String(pathQuery || '').replace(/^\?+/, '');
  const [action, qs] = clean.split('&');
  const params = new URLSearchParams(qs || '');

  if (action === 'roster') {
    const dateStr = params.get('date') || getTodayYMD();
    const { data, error } = await sbClient.from('roster_harian').select('*').eq('tanggal', dateStr);
    if (error) throw new Error(error.message);
    return { status: 'ok', roster: data || [] };
  }

  if (action === 'dashboard') {
    const todayStr = params.get('date') || getTodayYMD();
    const sinceDate = new Date();
    sinceDate.setDate(sinceDate.getDate() - 60);
    const sinceStr = toLocalYMD(sinceDate);

    const [profile, ordersRaw, wosRaw, teknisi, teams, teamMembers, roster, timHistory] = await Promise.all([
      sbFetchUserProfile_(),
      sbFetchAll_('orders', '*', q => q.order('date_created', { ascending: false, nullsFirst: false })),
      sbFetchAll_('order_workorders', 'wo_number, sc_normalized, description, wo_status'),
      sbFetchAll_('master_teknisi', '*', q => q.order('nama', { ascending: true })),
      sbFetchAll_('master_tim', '*', q => q.order('nama_tim', { ascending: true })),
      sbFetchAll_('tim_anggota', '*'),
      sbFetchAll_('roster_harian', '*', q => q.eq('tanggal', todayStr)),
      sbFetchAll_('order_tim_history', '*', q => q.gte('tanggal', sinceStr).order('tanggal', { ascending: true })).catch(() => [])
    ]);

    const woBySc = new Map();
    wosRaw.forEach(w => {
      if (!w.sc_normalized) return;
      if (!woBySc.has(w.sc_normalized)) woBySc.set(w.sc_normalized, []);
      woBySc.get(w.sc_normalized).push(w);
    });

    const orders = ordersRaw.map(o => ({
      ...o,
      effective_crm_type: o.crm_order_type_manual || o.crm_order_type || '',
      odp_display: o.odp_manual || o.odp_system || '',
      tim_display: o.tim_nama || '',
      workorders: woBySc.get(o.sc_normalized) || []
    }));

    return {
      status: 'ok',
      user: profile,
      orders,
      teknisi,
      teams,
      team_members: teamMembers,
      roster,
      tim_history: timHistory
    };
  }

  throw new Error('Action GET tidak dikenal: ' + action);
}

async function gasPost(payloadObj) {
  const { action } = payloadObj || {};

  if (action === 'update_manual') {
    const updateBody = Object.assign({}, payloadObj.payload, { updated_at: new Date().toISOString() });
    const { error } = await sbClient
      .from('orders')
      .update(updateBody)
      .eq('sc_normalized', payloadObj.sc_normalized);
    if (error) throw new Error(error.message);
    if (payloadObj.history_entry) {
      await sbSyncTimHistory_(payloadObj.sc_normalized, payloadObj.history_entry);
    }
    return { status: 'ok' };
  }

  if (action === 'upsert_roster') {
    const tanggal = payloadObj.tanggal || getTodayYMD();
    const rows = (payloadObj.rows || []).map(r => ({
      tanggal,
      teknisi_id: r.teknisi_id,
      tim_id: r.tim_id || null,
      status_hadir: r.status_hadir || 'HADIR',
      catatan: r.catatan || null
    }));
    const { error } = await sbClient
      .from('roster_harian')
      .upsert(rows, { onConflict: 'tanggal,teknisi_id' });
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }

  if (action === 'copy_roster_prev') {
    const targetDate = payloadObj.target_date || getTodayYMD();
    const { data: latestRow, error: e1 } = await sbClient
      .from('roster_harian')
      .select('tanggal')
      .lt('tanggal', targetDate)
      .order('tanggal', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (e1) throw new Error(e1.message);
    if (!latestRow?.tanggal) return { status: 'ok', source_date: null, copied: 0 };

    const { data: prevRows, error: e2 } = await sbClient
      .from('roster_harian')
      .select('teknisi_id, tim_id, status_hadir, catatan')
      .eq('tanggal', latestRow.tanggal);
    if (e2) throw new Error(e2.message);

    const toCopy = (prevRows || []).map(r => ({
      tanggal: targetDate,
      teknisi_id: r.teknisi_id,
      tim_id: r.tim_id || null,
      status_hadir: r.status_hadir || 'HADIR',
      catatan: r.catatan || null
    }));
    if (toCopy.length > 0) {
      const { error: e3 } = await sbClient
        .from('roster_harian')
        .upsert(toCopy, { onConflict: 'tanggal,teknisi_id' });
      if (e3) throw new Error(e3.message);
    }
    return { status: 'ok', source_date: latestRow.tanggal, copied: toCopy.length };
  }

  if (action === 'add_tim') {
    const { data, error } = await sbClient.from('master_tim').insert(payloadObj.payload).select().single();
    if (error) throw new Error(error.message);
    return { status: 'ok', tim: data };
  }

  if (action === 'update_tim') {
    const { error } = await sbClient.from('master_tim').update(payloadObj.payload).eq('id', payloadObj.id);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }

  if (action === 'delete_tim') {
    const { error } = await sbClient.from('master_tim').delete().eq('id', payloadObj.id);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }

  if (action === 'save_tim_members') {
    const timId = payloadObj.tim_id;
    const memberIds = (payloadObj.member_ids || []).filter(Boolean);
    const { error: d1 } = await sbClient.from('tim_anggota').delete().eq('tim_id', timId);
    if (d1) throw new Error(d1.message);
    if (memberIds.length > 0) {
      const { error: d2 } = await sbClient.from('tim_anggota').delete().in('teknisi_id', memberIds);
      if (d2) throw new Error(d2.message);
      const rows = memberIds.map((tekId, idx) => ({
        tim_id: timId,
        teknisi_id: tekId,
        peran: idx === 0 ? 'LEADER' : 'ANGGOTA'
      }));
      const { error: insErr } = await sbClient.from('tim_anggota').insert(rows);
      if (insErr) throw new Error(insErr.message);
    }
    return { status: 'ok' };
  }

  if (action === 'add_teknisi') {
    const { error } = await sbClient.from('master_teknisi').insert(payloadObj.payload);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }

  if (action === 'update_teknisi') {
    const { error } = await sbClient.from('master_teknisi').update(payloadObj.payload).eq('id', payloadObj.id);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }

  if (action === 'delete_teknisi') {
    const { error } = await sbClient.from('master_teknisi').delete().eq('id', payloadObj.id);
    if (error) throw new Error(error.message);
    return { status: 'ok' };
  }

  throw new Error('Action POST tidak dikenal: ' + action);
}

async function loadInitialData(options = {}) {
  if (isLoadingDashboard) return;
  isLoadingDashboard = true;
  const preserveView = options.preserveView !== false && periodeInitialized;
  const silent = Boolean(options.silent);
  const snap = preserveView ? snapshotFilters() : null;
  try {
    const data = await gasGet(`dashboard&date=${encodeURIComponent(getTodayYMD())}`);
    currentUserRole = data.user?.role || 'viewer';
    const fullName = data.user?.full_name || 'User';
    document.getElementById('userBadgeName').textContent = fullName;
    document.getElementById('userBadgeRole').textContent = currentUserRole;
    document.getElementById('userAvatar').textContent = fullName.charAt(0).toUpperCase();

    document.querySelectorAll('.admin-only').forEach(el => {
      el.classList.toggle('hidden', currentUserRole !== 'admin');
    });

    allOrders = data.orders || [];
    allTeknisi = data.teknisi || [];
    allTeams = (data.teams || []).map(t => ({ ...t, homebase_sa: normalizeSAName(t.homebase_sa) }));
    allTeamMembers = data.team_members || [];
    todayRoster = data.roster || [];
    allTimHistory = data.tim_history || [];

    rebuildMasterCaches();
    rebuildTimHistoryCache();
    if (currentRosterDate === getTodayYMD()) {
      seedRosterDraft(todayRoster);
    }

    refreshDropdownOptions();
    if (snap) restoreFilters(snap);

    const isVisible = id => !document.getElementById(id)?.classList.contains('hidden');
    if (isVisible('viewOrders')) {
      updateSummaryAndTabCounts();
      renderTable();
    }
    if (isVisible('viewTeknisi')) renderTeknisiTable();
    if (isVisible('viewTeamRoster')) { renderRosterTable(); renderTeamMappingTable(); }
    if (isVisible('viewOverview')) renderOverviewAnalytics();
    if (isVisible('viewTeamAnalysis')) renderTeamAnalysis();
  } catch (err) {
    if (!silent) Swal.fire('Gagal Memuat Data', err.message, 'error');
    else console.warn('Background refresh error:', err.message);
  } finally {
    isLoadingDashboard = false;
  }
}

function markLocalWrite_() {
  suppressRealtimeUntil = Date.now() + 4500;
}

function scheduleRealtimeRefresh() {
  if (Date.now() < suppressRealtimeUntil) return;
  clearTimeout(realtimeDebounceTimer);
  realtimeDebounceTimer = setTimeout(() => {
    if (Date.now() < suppressRealtimeUntil) return;
    loadInitialData({ preserveView: true, silent: true });
  }, 1500);
}

function initSupabaseRealtime() {
  if (realtimeChannel) return;
  realtimeChannel = sbClient.channel('orderadmin-sa-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleRealtimeRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'master_teknisi' }, scheduleRealtimeRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'master_tim' }, scheduleRealtimeRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tim_anggota' }, scheduleRealtimeRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'roster_harian' }, scheduleRealtimeRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_tim_history' }, scheduleRealtimeRefresh)
    .subscribe();
}

// ==================== DROPDOWN OPTIONS ====================
function syncWorkzoneOptionsBySA(keepSelectedEvenIfFiltered = false) {
  const selectedSAs = tsSA ? tsSA.getValue() : [];
  let wzList = [...new Set(allOrders.map(o => o.workzone).filter(Boolean))];
  if (selectedSAs.length > 0) {
    wzList = wzList.filter(wz => selectedSAs.includes(getOrderSA({ workzone: wz })));
  }
  wzList.sort();
  syncTomSelectOptionsSafe(tsWz, wzList.map(w => ({ value: w, text: w })), keepSelectedEvenIfFiltered);
}

function refreshDropdownOptions() {
  const now = new Date();
  const years = [...new Set([
    now.getFullYear(),
    ...allOrders.map(o => {
      const d = new Date(o.date_created || getEffectiveBookingDate(o));
      return isNaN(d) ? null : d.getFullYear();
    }).filter(Boolean)
  ])].sort((a, b) => b - a);
  const yearOpts = years.map(y => ({ value: String(y), text: String(y) }));

  syncTomSelectOptionsSafe(tsYear, yearOpts, true);
  if (!periodeInitialized && allOrders.length > 0) {
    periodeInitialized = true;
    suppressFilterEvents = true;
    try {
      tsYear.setValue([String(now.getFullYear())], true);
      tsMonth.setValue([String(now.getMonth() + 1)], true);
    } finally {
      suppressFilterEvents = false;
    }
  }

  syncTomSelectOptionsSafe(tsOvYear, yearOpts, true);
  if (!ovPeriodeInitialized) {
    ovPeriodeInitialized = true;
    suppressFilterEvents = true;
    try {
      tsOvYear.setValue(String(now.getFullYear()), true);
      tsOvMonth.setValue(String(now.getMonth() + 1), true);
    } finally {
      suppressFilterEvents = false;
    }
  }

  syncWorkzoneOptionsBySA(true);

  const prods = [...new Set(allOrders.map(o => getOrderProductName(o)).filter(Boolean))].sort();
  syncTomSelectOptionsSafe(tsProduct, prods.map(p => ({ value: p, text: p })), true);

  const timFilterOpts = [
    { value: '__UNASSIGNED__', text: 'Tanpa Tim' },
    ...allTeams.filter(t => t.is_active !== false).map(t => ({ value: t.nama_tim, text: `${t.nama_tim} (${t.homebase_sa})` }))
  ];
  syncTomSelectOptionsSafe(tsTim, timFilterOpts, true);

  const timDrawerOpts = allTeams.filter(t => t.is_active !== false).map(t => {
    const st = getTeamRosterStatus(t.id, todayRoster);
    const members = getTeamMembersList(t.id).map(m => m.nama).join(' / ');
    return {
      value: t.id,
      text: `${t.nama_tim} • ${st.label}${members ? ' — ' + members : ''}`
    };
  });
  syncTomSelectOptionsSafe(tsEditTim, timDrawerOpts, true);

  const tekOpts = allTeknisi.filter(t => t.is_active).map(t => ({
    value: t.id,
    text: `${t.nama}${t.nik ? ' (' + t.nik + ')' : ''}`
  }));
  syncTomSelectOptionsSafe(tsEditTeknisi, tekOpts, true);
}

// ==================== PERIOD & SUMMARY ====================
function getSummaryDateBounds() {
  if (selectedDateRange.length >= 1) {
    const s = new Date(selectedDateRange[0]); s.setHours(0, 0, 0, 0);
    const e = new Date(selectedDateRange[selectedDateRange.length === 2 ? 1 : 0]); e.setHours(23, 59, 59, 999);
    const f = d => d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
    const startYMD = toLocalYMD(s);
    const endYMD = toLocalYMD(e);
    const label = startYMD === endYMD ? f(s) : `${f(s)}–${f(e)}`;
    return { start: s, end: e, startYMD, endYMD, label, isCustom: true };
  }
  const now = new Date();
  const s = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const e = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const ymd = toLocalYMD(s);
  return {
    start: s, end: e, startYMD: ymd, endYMD: ymd,
    label: s.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }),
    isCustom: false
  };
}

function getSummaryMonthBounds() {
  const now = new Date();
  const yrs = tsYear ? tsYear.getValue() : [];
  const mos = tsMonth ? tsMonth.getValue() : [];
  const year = yrs.length === 1 ? Number(yrs[0]) : now.getFullYear();
  const month = mos.length === 1 ? (Number(mos[0]) - 1) : now.getMonth();
  return { year, month };
}

function dateInBounds(isoStr, start, end) {
  if (!isoStr) return false;
  const d = new Date(isoStr);
  return !isNaN(d) && d >= start && d <= end;
}

// Klasifikasi bucket harian mutually-exclusive agar Total = Open(HI) + PS(HI) + Kendala(HI) + PI/Batal(HI)
function classifyDayBucket(order, start, end) {
  const effStatus = getEffectiveStatus(order);
  const psDate = getEffectivePsDate(order);
  const stDate = getEffectiveStatusDate(order);
  const bkDate = getEffectiveBookingDate(order);

  if (effStatus === 'PS' && dateInBounds(psDate, start, end)) {
    return 'PS';
  }
  if (effStatus === 'OGP') {
    const effInfo = getEffectiveStatusInfo(order);
    const ogpRefDate = effInfo.source === 'Manual'
      ? (order.updated_at || stDate || order.date_created)
      : (stDate || order.date_created || bkDate);
    if (dateInBounds(ogpRefDate, start, end)) return 'OGP';
  }
  if (effStatus === 'KENDALA' && dateInBounds(stDate, start, end)) {
    return 'KENDALA';
  }
  if (needsWorkfailAttention(order) && (dateInBounds(order.updated_at, start, end) || dateInBounds(stDate, start, end))) {
    return 'KENDALA';
  }
  if (effStatus === 'OPEN' && (dateInBounds(order.date_created, start, end) || dateInBounds(bkDate, start, end))) {
    return 'OPEN';
  }
  if ((effStatus === 'BELUM PI' || effStatus === 'CANCELED') && dateInBounds(stDate || order.date_created, start, end)) {
    return 'OTHER';
  }
  return null;
}

function getOrderCandidateDates(order) {
  const mode = tsDateField ? (tsDateField.getValue() || 'auto') : 'auto';
  const effStDate = getEffectiveStatusDate(order);
  const effBkDate = getEffectiveBookingDate(order);
  const effPsDate = getEffectivePsDate(order);
  const rawList = [];

  if (mode === 'auto') {
    const effStatus = getEffectiveStatus(order);
    if (effStatus === 'PS') {
      if (effPsDate) rawList.push(effPsDate);
    } else if (effStatus === 'KENDALA') {
      if (effStDate) rawList.push(effStDate);
    } else if (effStatus === 'OGP') {
      if (order.updated_at) rawList.push(order.updated_at);
      if (order.date_created) rawList.push(order.date_created);
      if (effBkDate) rawList.push(effBkDate);
    } else if (effStatus === 'OPEN') {
      if (order.date_created) rawList.push(order.date_created);
      if (effBkDate) rawList.push(effBkDate);
      if (needsWorkfailAttention(order)) {
        if (order.updated_at) rawList.push(order.updated_at);
        if (effStDate) rawList.push(effStDate);
      }
    } else {
      // BELUM PI / CANCELED
      if (effStDate) rawList.push(effStDate);
      else if (order.date_created) rawList.push(order.date_created);
    }
  } else if (mode === 'status_date') {
    if (effStDate) rawList.push(effStDate);
  } else if (mode === 'date_created') {
    if (order.date_created) rawList.push(order.date_created);
  } else if (mode === 'ps_date') {
    if (effPsDate) rawList.push(effPsDate);
  } else if (mode === 'booking_date') {
    if (effBkDate) rawList.push(effBkDate);
  } else {
    if (effStDate) rawList.push(effStDate);
    if (order.date_created) rawList.push(order.date_created);
    if (effPsDate) rawList.push(effPsDate);
    if (effBkDate) rawList.push(effBkDate);
  }
  return rawList.map(s => new Date(s)).filter(d => !isNaN(d));
}

function matchesPeriode(order) {
  const hasRange = selectedDateRange.length >= 1;
  const yrs = tsYear ? tsYear.getValue() : [];
  const mos = tsMonth ? tsMonth.getValue() : [];
  if (!hasRange && yrs.length === 0 && mos.length === 0) return true;

  const dates = getOrderCandidateDates(order);
  if (dates.length === 0) return false;

  if (hasRange) {
    const start = new Date(selectedDateRange[0]); start.setHours(0, 0, 0, 0);
    const end = new Date(selectedDateRange[selectedDateRange.length === 2 ? 1 : 0]); end.setHours(23, 59, 59, 999);
    return dates.some(d => d >= start && d <= end);
  }

  return dates.some(d => {
    const okY = yrs.length === 0 || yrs.includes(String(d.getFullYear()));
    const okM = mos.length === 0 || mos.includes(String(d.getMonth() + 1));
    return okY && okM;
  });
}

function updateSmartAxisBadge() {
  const el = document.getElementById('smartAxisBadge');
  if (!el) return;
  const mode = tsDateField ? (tsDateField.getValue() || 'auto') : 'auto';
  const hasDateFilter = selectedDateRange.length >= 1 || (tsYear && tsYear.getValue().length > 0) || (tsMonth && tsMonth.getValue().length > 0);
  if (!hasDateFilter || mode !== 'auto') {
    el.classList.add('hidden');
    return;
  }
  const sts = tsStatus ? tsStatus.getValue() : [];
  let axisTxt = 'Otomatis';
  if (sts.length === 1 && sts[0] === 'PS') axisTxt = 'Acuan: Tgl PS';
  else if (sts.length === 1 && sts[0] === 'OGP') axisTxt = 'Acuan: Tgl OGP';
  else if (sts.length === 1 && sts[0] === 'KENDALA') axisTxt = 'Acuan: Status Date';
  else if (sts.length === 1 && sts[0] === 'OPEN') axisTxt = 'Acuan: Created / Manja';
  else if (sts.length === 1 && (sts[0] === 'CANCELED' || sts[0] === 'BELUM PI')) axisTxt = 'Acuan: Status Date';
  else axisTxt = 'Acuan: Otomatis';
  el.textContent = axisTxt;
  el.classList.remove('hidden');
}

function updateSummaryAndTabCounts() {
  const selectedSAs = tsSA ? tsSA.getValue() : [];
  const selectedWzs = tsWz ? tsWz.getValue() : [];
  const selectedProds = tsProduct ? tsProduct.getValue() : [];

  // 1. Tab Counters (mengikuti periode + Area/WZ/Produk)
  const counts = { PSB: 0, MO: 0, PDA: 0, DO: 0, ORBIT: 0, LAINNYA: 0 };
  let tabTotal = 0;

  allOrders.forEach(o => {
    if (!matchesPeriode(o)) return;
    if (selectedSAs.length > 0 && !selectedSAs.includes(getOrderSA(o))) return;
    if (selectedWzs.length > 0 && !selectedWzs.includes(o.workzone)) return;
    if (selectedProds.length > 0 && !selectedProds.includes(getOrderProductName(o))) return;
    const cat = getOrderCategory(o);
    counts[cat] = (counts[cat] || 0) + 1;
    tabTotal++;
  });

  Object.keys(counts).forEach(k => {
    const el = document.getElementById('cnt' + k);
    if (el) el.textContent = counts[k];
  });
  const elAll = document.getElementById('cntALL');
  if (elAll) elAll.textContent = tabTotal;

  // 2. Summary Date Anchor (Tanggal yang dipilih jika ada, atau hari ini)
  const bounds = getSummaryDateBounds();
  const { year: curYear, month: curMonth } = getSummaryMonthBounds();

  let totalToday = 0, openToday = 0, otherToday = 0;
  let totalMonthOrders = 0;
  let sisaOpenMonth = 0, sisaOpenHI = 0, sisaOpenLate = 0;
  const psBuckets = { INDIHOME: 0, HSI: 0, DATIN: 0, TIF: 0, ORBIT: 0, PDA: 0, MO: 0, DO: 0, LAINNYA: 0 };
  const ogpBuckets = { INDIHOME: 0, HSI: 0, DATIN: 0, TIF: 0, ORBIT: 0, PDA: 0, MO: 0, DO: 0, LAINNYA: 0 };
  let kendalaHariIni = 0;
  let atensiCount = 0;
  let cLate3 = 0, cLate2 = 0, cLate1 = 0, cHI = 0, cHPlus = 0;
  const subKendalaTodayMap = {};

  allOrders.forEach(o => {
    if (selectedSAs.length > 0 && !selectedSAs.includes(getOrderSA(o))) return;
    if (selectedWzs.length > 0 && !selectedWzs.includes(o.workzone)) return;
    if (selectedProds.length > 0 && !selectedProds.includes(getOrderProductName(o))) return;

    const effStatus = getEffectiveStatus(o);
    const cat = getOrderCategory(o);
    const dayBucket = classifyDayBucket(o, bounds.start, bounds.end);

    // PS & OGP card breakdown (9 kategori: IndiHome, HSI, DATIN, TIF, Orbit, PDA, Modif, DO, Lainnya)
    if (dayBucket === 'PS') {
      const pb = getPsBucket(o);
      psBuckets[pb] = (psBuckets[pb] || 0) + 1;
    } else if (dayBucket === 'OGP') {
      const pb = getPsBucket(o);
      ogpBuckets[pb] = (ogpBuckets[pb] || 0) + 1;
    }

    // Card Total, Sisa Open, Kendala, Atensi & SLA Counters mengikuti tab aktif
    if (currentCategory !== 'ALL' && cat !== currentCategory) return;

    if (dayBucket !== null) {
      totalToday++;
      if (dayBucket === 'OPEN') openToday++;
      else if (dayBucket === 'OTHER') otherToday++;
      else if (dayBucket === 'KENDALA') {
        kendalaHariIni++;
        const subLabel = getOrderKendalaLabel(o);
        subKendalaTodayMap[subLabel] = (subKendalaTodayMap[subLabel] || 0) + 1;
      }
    }

    const refDate = new Date(o.date_created || getEffectiveBookingDate(o));
    const isRefMonth = !isNaN(refDate) && refDate.getFullYear() === curYear && refDate.getMonth() === curMonth;
    if (isRefMonth) {
      totalMonthOrders++;
      if (effStatus === 'OPEN') {
        sisaOpenMonth++;
        const { diffDays } = getSlaPriority(o);
        if (diffDays > 0) sisaOpenLate++;
        else if (diffDays === 0) sisaOpenHI++;
      }
    }

    if (needsWorkfailAttention(o)) atensiCount++;

    if (effStatus !== 'PS' && effStatus !== 'CANCELED') {
      const { bucket } = getSlaPriority(o);
      if (bucket === 'LATE > 3 Hari') cLate3++;
      else if (bucket === 'LATE > 2 Hari') cLate2++;
      else if (bucket === 'LATE > 1 Hari') cLate1++;
      else if (bucket === 'ORDER HI') cHI++;
      else if (bucket === 'ORDER H+') cHPlus++;
    }
  });

  const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  setTxt('sumTotalDateLbl', bounds.label);
  setTxt('sumPsDateLbl', bounds.label);
  setTxt('sumKendalaDateLbl', bounds.label);

  setTxt('sumTotalToday', totalToday);
  setTxt('sumOpenToday', openToday);
  setTxt('sumOtherToday', otherToday);
  const activeCatName = CAT_LABELS[currentCategory] || currentCategory;
  setTxt('sumTotalMonthMeta', `Bln ini: ${totalMonthOrders} (${activeCatName})`);

  setTxt('sumOpenMonth', sisaOpenMonth);
  setTxt('sumSisaOpenHI', sisaOpenHI);
  setTxt('sumSisaOpenLate', sisaOpenLate);
  setTxt('sumOpenMeta', `${activeCatName} • ${MONTH_NAMES[curMonth]} ${curYear}`);

  const psTotalAll = Object.values(psBuckets).reduce((a, b) => a + b, 0);
  const ogpTotalAll = Object.values(ogpBuckets).reduce((a, b) => a + b, 0);
  const prognosaAll = psTotalAll + ogpTotalAll;

  lastPrognosaSnapshot = { label: bounds.label, psTotal: psTotalAll, ogpTotal: ogpTotalAll, ps: { ...psBuckets }, ogp: { ...ogpBuckets } };

  setTxt('sumPsTodayTotal', psTotalAll);
  setTxt('sumOgpTodayTotal', ogpTotalAll);
  setTxt('sumPrognosaTotal', prognosaAll);

  const psPct = prognosaAll > 0 ? (psTotalAll / prognosaAll) * 100 : 0;
  const ogpPct = prognosaAll > 0 ? (ogpTotalAll / prognosaAll) * 100 : 0;
  const barPs = document.getElementById('psProgressBarPs');
  const barOgp = document.getElementById('psProgressBarOgp');
  if (barPs) barPs.style.width = psPct.toFixed(1) + '%';
  if (barOgp) barOgp.style.width = ogpPct.toFixed(1) + '%';

  const bucketIdMap = [
    ['INDIHOME', 'Indihome'], ['HSI', 'Hsi'], ['DATIN', 'Datin'], ['TIF', 'Tif'],
    ['ORBIT', 'Orbit'], ['PDA', 'Pda'], ['MO', 'Mo'], ['DO', 'Do'], ['LAINNYA', 'Lainnya']
  ];
  bucketIdMap.forEach(([code, camel]) => {
    const psVal = psBuckets[code] || 0;
    const ogpVal = ogpBuckets[code] || 0;
    const numEl = document.getElementById(`ps${camel}Today`);
    const chipEl = document.getElementById(`ogp${camel}Chip`);
    if (numEl) {
      numEl.textContent = psCardMode === 'prognosa' ? (psVal + ogpVal) : psVal;
      numEl.classList.toggle('text-[#0e88c2]', psCardMode === 'prognosa' && ogpVal > 0);
      numEl.classList.toggle('ta-text-strong', !(psCardMode === 'prognosa' && ogpVal > 0));
    }
    if (chipEl) {
      chipEl.textContent = `+${ogpVal}`;
      chipEl.classList.toggle('hidden', ogpVal === 0);
    }
  });

  setTxt('sumKendalaToday', kendalaHariIni);
  setTxt('sumKendalaMeta', activeCatName);

  setTxt('atensiCountBadge', atensiCount);
  setTxt('cntLate3', cLate3);
  setTxt('cntLate2', cLate2);
  setTxt('cntLate1', cLate1);
  setTxt('cntHI', cHI);
  setTxt('cntHPlus', cHPlus);

  const subContainer = document.getElementById('sumSubKendalaList');
  const sortedSubs = Object.entries(subKendalaTodayMap).sort((a, b) => b[1] - a[1]);
  subContainer.innerHTML = sortedSubs.length === 0
    ? `<span class="text-[11px] ta-text-muted">—</span>`
    : sortedSubs.map(([sub, cnt]) => {
        const isActive = activeCardFilter?.type === 'kendala_sub_today' && activeCardFilter?.value === sub;
        return `<button type="button" data-sub="${esc(sub)}" onclick="event.stopPropagation(); applyCardFilter('kendala_sub_today', this.dataset.sub)"
          class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold ta-card text-[#d98a00] border ${isActive ? 'sum-active-amber' : 'ta-border hover:border-[#ffae1f]'} transition cursor-pointer">
          <span class="truncate max-w-[130px]">${esc(sub)}</span>
          <span class="px-1 rounded bg-[#ffae1f]/20 font-mono text-[10px] ta-text-strong">${cnt}</span>
        </button>`;
      }).join('');

  syncCardFilterUI();
  updateSmartAxisBadge();
}

// ==================== ANALISA TIM (PER JENIS ORDER + BOBOT PS + SEMANTIK WARNA) ====================
function setTaCategory(cat) {
  taCategory = cat || 'ALL';
  document.querySelectorAll('.ta-cat-tab').forEach(btn => {
    const active = btn.dataset.tacat === taCategory;
    btn.className = active
      ? 'ta-cat-tab px-3 py-1.5 rounded-md text-xs font-semibold bg-[#5d87ff] text-white transition'
      : 'ta-cat-tab px-3 py-1.5 rounded-md text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition';
  });
  renderTeamAnalysis();
}

function getTaPeriodBounds() {
  const mode = tsTaPeriod ? tsTaPeriod.getValue() : 'month';
  const now = new Date();
  if (mode === 'today') {
    const s = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const e = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { start: s, end: e, label: s.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) };
  }
  if (mode === 'mtd_h1') {
    const endDay = Math.max(1, now.getDate() - 1);
    const s = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const e = new Date(now.getFullYear(), now.getMonth(), endDay, 23, 59, 59, 999);
    return { start: s, end: e, label: `1–${endDay} ${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()} (H-1)` };
  }
  if (mode === 'month') {
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const s = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const e = new Date(now.getFullYear(), now.getMonth(), lastDay, 23, 59, 59, 999);
    return { start: s, end: e, label: `${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()}` };
  }
  if (mode === 'range' && taDateRange.length >= 1) {
    const s = new Date(taDateRange[0]); s.setHours(0, 0, 0, 0);
    const e = new Date(taDateRange[taDateRange.length === 2 ? 1 : 0]); e.setHours(23, 59, 59, 999);
    const f = d => d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
    return { start: s, end: e, label: taDateRange.length === 2 ? `${f(s)} – ${f(e)}` : f(s) };
  }
  return { start: null, end: null, label: 'Semua Periode' };
}

function sortTeamAnalysis(col) {
  if (taSortCol === col) {
    taSortDir = taSortDir === 'desc' ? 'asc' : 'desc';
  } else {
    taSortCol = col;
    taSortDir = col === 'nama' ? 'asc' : 'desc';
  }
  renderTeamAnalysis();
}

function formatBobot(val) {
  if (val === null || val === undefined || isNaN(val)) return '—';
  return Number(val).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
}

function renderCatChipsHtml(byCat) {
  const meta = [
    ['PSB', 'PSB', 'tile-blue text-[#5d87ff]'],
    ['PDA', 'PDA', 'bg-indigo-500/15 text-indigo-500 border border-indigo-500/30'],
    ['MO', 'MO', 'tile-amber text-[#d98a00]'],
    ['DO', 'DO', 'bg-slate-500/15 ta-text-muted border border-slate-500/30'],
    ['ORBIT', 'Orbit', 'tile-cyan text-[#0e88c2]'],
    ['LAINNYA', 'Lain', 'ta-subtle border ta-text-muted']
  ];
  const parts = [];
  meta.forEach(([k, lbl, cls]) => {
    const cnt = byCat[k] || 0;
    if (cnt > 0) {
      parts.push(`<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${cls} tabular-nums">${lbl} ${cnt}</span>`);
    }
  });
  return parts.length > 0 ? `<div class="flex flex-wrap gap-1">${parts.join('')}</div>` : '<span class="ta-text-muted opacity-40">—</span>';
}

// Helper badge semantik: nilai 0 tampil polos redup agar tidak membingungkan;
// nilai > 0 memakai warna status yang tegas (Kritis/Follow-up/OGP/PS/Batal)
function renderTaCountCell(val, teamArg, statusVal, variant, titleText = '') {
  if (!val || val <= 0) {
    return `<span class="ta-text-muted opacity-35 font-mono text-[11px] tabular-nums">0</span>`;
  }
  const styles = {
    critical: 'bg-rose-500/15 text-rose-500 border border-rose-500/35 hover:bg-rose-500 hover:text-white',
    open:     'tile-blue text-[#5d87ff] hover:bg-[#5d87ff] hover:text-white',
    ogp:      'tile-cyan text-[#0e88c2] hover:bg-[#49beff] hover:text-white',
    ps:       'tile-green text-[#0fa98c] hover:bg-[#13deb9] hover:text-white',
    kendala:  'tile-amber text-[#d98a00] hover:bg-[#ffae1f] hover:text-white',
    batal:    'bg-slate-500/15 text-slate-600 dark:text-slate-300 border border-slate-500/30 hover:bg-slate-500 hover:text-white'
  };
  const cls = styles[variant] || styles.open;
  const dot = variant === 'critical'
    ? '<span class="w-1.5 h-1.5 rounded-full bg-rose-500 inline-block"></span>'
    : (variant === 'ogp' ? '<span class="w-1.5 h-1.5 rounded-full bg-[#0e88c2] animate-pulse inline-block"></span>' : '');
  return `<button type="button" onclick="drilldownTeam('${teamArg}', '${statusVal}')" ${titleText ? `title="${esc(titleText)}"` : ''}
    class="inline-flex items-center justify-center gap-1 min-w-[28px] px-2 py-0.5 rounded-md font-bold tabular-nums transition ${cls}">${dot}${val}</button>`;
}

function renderTeamStateBadge(r) {
  if (r.total === 0) return '';
  if (r.openLate > 0) {
    return `<span class="ml-1.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-500/15 text-rose-500 border border-rose-500/30">KRITIS</span>`;
  }
  if (r.open > 0 || r.kendala > 0) {
    return `<span class="ml-1.5 px-1.5 py-0.2 rounded text-[9px] font-bold tile-amber text-[#d98a00]">FOLLOW-UP</span>`;
  }
  if (r.ogp > 0) {
    return `<span class="ml-1.5 px-1.5 py-0.2 rounded text-[9px] font-bold tile-cyan text-[#0e88c2]">OGP</span>`;
  }
  if (r.ps > 0) {
    return `<span class="ml-1.5 px-1.5 py-0.2 rounded text-[9px] font-bold tile-green text-[#0fa98c]">CLEAR</span>`;
  }
  return '';
}

function renderTeamAnalysis() {
  const { start, end, label } = getTaPeriodBounds();
  const lblEl = document.getElementById('taPeriodLabel');
  if (lblEl) lblEl.textContent = label;

  const selSAs = tsTaSA ? tsTaSA.getValue() : [];
  const selCat = taCategory || 'ALL';
  const selRoster = tsTaRoster ? tsTaRoster.getValue() : [];
  const q = (document.getElementById('taSearch')?.value || '').trim().toLowerCase();

  const inRange = (isoStr) => {
    if (!start || !end) return true;
    if (!isoStr) return false;
    const d = new Date(isoStr);
    return !isNaN(d) && d >= start && d <= end;
  };

  const makeEmptyCats = () => ({ PSB: 0, PDA: 0, MO: 0, DO: 0, ORBIT: 0, LAINNYA: 0 });

  // Siapkan bucket untuk seluruh tim aktif + order unassigned
  const statsMap = new Map();
  allTeams.filter(t => t.is_active !== false).forEach(t => {
    const members = getTeamMembersList(t.id);
    const roster = getTeamRosterStatus(t.id, todayRoster);
    statsMap.set(t.id, {
      id: t.id,
      nama: t.nama_tim,
      area: t.homebase_sa,
      sto: t.sto || '',
      mitra: t.mitra || '',
      members: members.map(m => m.nama),
      roster: roster,
      byCat: makeEmptyCats(),
      total: 0, open: 0, openLate: 0, ogp: 0, ps: 0, kendala: 0, canceled: 0,
      cr: 0, bobot: 0, load: 0
    });
  });

  const unassigned = {
    byCat: makeEmptyCats(),
    open: 0, openLate: 0, ogp: 0, ps: 0, kendala: 0, canceled: 0,
    total: 0, bobot: 0
  };

  const tabCounts = { ALL: 0, PSB: 0, PDA: 0, MO: 0, DO: 0, ORBIT: 0, LAINNYA: 0 };

  const startYMD = start ? toLocalYMD(start) : '';
  const endYMD = end ? toLocalYMD(end) : '';
  const ymdInRange = (ymdStr) => {
    if (!startYMD || !endYMD) return true;
    const s = String(ymdStr || '').slice(0, 10);
    return Boolean(s) && s >= startYMD && s <= endYMD;
  };

  const getOrCreateTeamBucket = (team) => {
    if (!team) return unassigned;
    if (statsMap.has(team.id)) return statsMap.get(team.id);
    const members = getTeamMembersList(team.id);
    const created = {
      id: team.id, nama: team.nama_tim, area: team.homebase_sa, sto: team.sto || '', mitra: team.mitra || '',
      members: members.map(m => m.nama), roster: getTeamRosterStatus(team.id, todayRoster),
      byCat: makeEmptyCats(),
      total: 0, open: 0, openLate: 0, ogp: 0, ps: 0, kendala: 0, canceled: 0,
      cr: 0, bobot: 0, load: 0
    };
    statsMap.set(team.id, created);
    return created;
  };

  const applyToBucket = (bucketObj, o, cat, st, allowPsWeight) => {
    bucketObj.total++;
    bucketObj.byCat[cat] = (bucketObj.byCat[cat] || 0) + 1;
    if (st === 'OPEN') {
      bucketObj.open++;
      if (getSlaPriority(o).diffDays > 0) bucketObj.openLate++;
    } else if (st === 'OGP') {
      bucketObj.ogp++;
    } else if (st === 'PS') {
      bucketObj.ps++;
      if (allowPsWeight) bucketObj.bobot += getOrderWeight(o);
    } else if (st === 'KENDALA') {
      bucketObj.kendala++;
    } else if (st === 'CANCELED') {
      bucketObj.canceled++;
    }
  };

  allOrders.forEach(o => {
    if (selSAs.length > 0 && !selSAs.includes(getOrderSA(o))) return;

    const curSt = getTeamAnalysisStatus(o);
    const curTeam = getOrderTeam(o);
    const cat = getOrderCategory(o);

    const histAll = timHistoryByScMap.get(o.sc_normalized) || [];
    const histInPeriod = histAll.filter(h => ymdInRange(h.tanggal));

    // Apakah order saat ini (current owner) masuk dalam periode yang dipilih?
    let includeCurrent = false;
    if (curSt === 'OPEN' || curSt === 'OGP') {
      includeCurrent = true;
    } else if (curSt === 'PS') {
      includeCurrent = inRange(getEffectivePsDate(o) || o.date_created);
    } else if (curSt === 'KENDALA') {
      includeCurrent = inRange(o.updated_at) || inRange(getEffectiveStatusDate(o) || o.date_created);
    } else {
      includeCurrent = inRange(o.updated_at) || inRange(getEffectiveStatusDate(o) || o.date_created);
    }

    if (!includeCurrent && histInPeriod.length === 0) return;

    tabCounts[cat] = (tabCounts[cat] || 0) + 1;
    tabCounts.ALL++;

    if (selCat !== 'ALL' && cat !== selCat) return;

    // Jika ada histori di periode ini: hitung per-tim unik (deduplikasi tim yang sama lintas hari,
    // namun pertahankan histori tim lama saat terjadi carry-over beda hari!)
    if (histInPeriod.length > 0) {
      const latestByTeam = new Map(); // teamId -> { team, hist }
      histInPeriod.forEach(h => {
        const t = resolveHistoryTeam(h);
        if (!t) return;
        latestByTeam.set(t.id, { team: t, hist: h });
      });

      // Pastikan pemilik aktif saat ini tetap masuk jika includeCurrent = true
      if (includeCurrent && curTeam && !latestByTeam.has(curTeam.id)) {
        latestByTeam.set(curTeam.id, { team: curTeam, hist: null });
      }

      if (latestByTeam.size > 0) {
        latestByTeam.forEach(({ team, hist }) => {
          const isCurrentOwner = Boolean(curTeam && team.id === curTeam.id);
          let entrySt;
          if (isCurrentOwner) {
            // Pemilik saat ini selalu mengikuti status final/terkini order
            entrySt = curSt;
          } else {
            // Tim sebelumnya (carry-over): pakai status snapshot di hari ia memegang order
            const rawSnap = String(hist?.status_snapshot || 'KENDALA').trim().toUpperCase();
            entrySt = rawSnap === 'BELUM PI' ? 'OPEN' : (rawSnap === 'PS' ? 'KENDALA' : rawSnap);
          }
          // Bobot PS HANYA diberikan kepada pemilik akhir yang menuntaskan PS (anti double-count)
          applyToBucket(getOrCreateTeamBucket(team), o, cat, entrySt, isCurrentOwner && entrySt === 'PS');
        });
        return;
      }
    }

    // Fallback normal (order tanpa histori / unassigned)
    if (includeCurrent) {
      applyToBucket(getOrCreateTeamBucket(curTeam), o, cat, curSt, curSt === 'PS');
    }
  });

  // Update tab counters
  Object.entries(tabCounts).forEach(([k, v]) => {
    const el = document.getElementById('taCnt' + k);
    if (el) el.textContent = v;
  });

  // Pada mode 'today' (Hari Ini), sembunyikan tim yang libur/ABSEN kecuali dipilih eksplisit di filter Roster
  const taMode = tsTaPeriod ? tsTaPeriod.getValue() : 'month';
  const hideOffToday = taMode === 'today' && !selRoster.includes('ABSEN');
  let hiddenAbsenCnt = 0;

  // Filter & hitung CR% + Bobot PS per Orang Hadir
  let rows = Array.from(statsMap.values()).filter(r => {
    if (selSAs.length > 0 && !selSAs.includes(r.area)) return false;
    if (hideOffToday && r.roster.code === 'ABSEN') {
      hiddenAbsenCnt++;
      return false;
    }
    if (selRoster.length > 0 && !selRoster.includes(r.roster.code)) return false;
    if (q) {
      const hay = `${r.nama} ${r.area} ${r.sto} ${r.mitra} ${r.members.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).map(r => {
    const denom = r.ps + r.open + r.ogp + r.kendala;
    r.denom = denom;
    r.cr = denom > 0 ? Math.round((r.ps / denom) * 100) : -1;
    r.bobot = Math.round(r.bobot * 100) / 100;
    r.load = r.roster.present > 0 ? Math.round((r.bobot / r.roster.present) * 100) / 100 : -1;
    return r;
  });

  rows.sort((a, b) => {
    const dir = taSortDir === 'asc' ? 1 : -1;
    if (taSortCol === 'nama') return a.nama.localeCompare(b.nama) * dir;
    return ((a[taSortCol] ?? -1) - (b[taSortCol] ?? -1)) * dir;
  });

  // Hitung KPI Header & Footer Totals
  const fullCnt = rows.filter(r => r.roster.code === 'FULL').length;
  const soloCnt = rows.filter(r => r.roster.code === 'SOLO').length;
  const absenCnt = rows.filter(r => r.roster.code === 'ABSEN').length;
  const totPresentPeople = rows.reduce((s, r) => s + (r.roster.present || 0), 0);
  const totAssigned = rows.reduce((s, r) => s + r.total, 0);
  const totOpen = rows.reduce((s, r) => s + r.open, 0);
  const totOgp = rows.reduce((s, r) => s + r.ogp, 0);
  const totPs = rows.reduce((s, r) => s + r.ps, 0);
  const totKendala = rows.reduce((s, r) => s + r.kendala, 0);
  const totBatal = rows.reduce((s, r) => s + r.canceled, 0);
  const totBobot = Math.round(rows.reduce((s, r) => s + r.bobot, 0) * 100) / 100;
  const totBobotPerOrg = totPresentPeople > 0 ? (totBobot / totPresentPeople) : null;
  const totCr = (totPs + totOpen + totOgp + totKendala) > 0 ? Math.round((totPs / (totPs + totOpen + totOgp + totKendala)) * 100) : 0;

  const totByCat = makeEmptyCats();
  rows.forEach(r => {
    Object.keys(totByCat).forEach(k => { totByCat[k] += (r.byCat[k] || 0); });
  });

  const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  setTxt('taKpiTeams', rows.length);
  const offMeta = hideOffToday
    ? (hiddenAbsenCnt > 0 ? ` • Libur ${hiddenAbsenCnt}` : '')
    : ` • ABSEN ${absenCnt}`;
  setTxt('taKpiTeamsMeta', `FULL ${fullCnt} • SOLO ${soloCnt}${offMeta} (${totPresentPeople} org)`);
  setTxt('taKpiAssigned', totAssigned);
  setTxt('taKpiUnassignedMeta', `Unassigned: ${unassigned.total}`);
  setTxt('taKpiOpen', totOpen);
  setTxt('taKpiActiveMeta', `OGP: ${totOgp} • Kendala: ${totKendala}`);
  setTxt('taKpiPs', totPs);
  setTxt('taKpiBobotMeta', `${formatBobot(totBobot)} bbt`);
  setTxt('taKpiCrMeta', `CR: ${totCr}% • Kendala: ${totKendala}`);

  const tbody = document.getElementById('teamAnalysisBody');
  const tfoot = document.getElementById('teamAnalysisFoot');

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="14" class="py-10 text-center ta-text-muted">${allTeams.length === 0 ? 'Belum ada tim. Buat di menu Tim & Roster.' : 'Tidak ada data.'}</td></tr>`;
  } else {
    tbody.innerHTML = rows.map((r, i) => {
      const membersStr = r.members.length > 0 ? r.members.map(esc).join(' • ') : '<span class="opacity-50">—</span>';
      const teamArg = encodeURIComponent(r.nama);
      const bobotPerOrgHtml = r.roster.present > 0
        ? (r.bobot > 0
            ? `<div class="font-mono font-bold ta-text-strong tabular-nums">${formatBobot(r.load)}</div><div class="text-[9px] ta-text-muted">/${r.roster.present} org</div>`
            : `<span class="ta-text-muted opacity-40 font-mono text-[11px]">0</span>`)
        : '<span class="ta-text-muted opacity-40">—</span>';

      const crHtml = r.denom > 0
        ? (() => {
            const barColor = r.cr >= 70 ? '#13deb9' : (r.cr >= 40 ? '#ffae1f' : '#fa896b');
            return `<div class="flex items-center gap-2">
              <div class="flex-1 h-2 rounded-full ta-subtle overflow-hidden">
                <div class="h-full rounded-full" style="width:${r.cr}%; background:${barColor}"></div>
              </div>
              <span class="font-mono font-bold text-[11px] tabular-nums w-9 text-right">${r.cr}%</span>
            </div>`;
          })()
        : '<span class="ta-text-muted opacity-40 text-[11px]">—</span>';

      const openVariant = r.openLate > 0 ? 'critical' : 'open';
      const openTitle = r.openLate > 0 ? `${r.openLate} order Open terlambat (prioritas follow-up)` : 'Order Open aktif';

      return `<tr class="ta-row transition-colors">
        <td class="py-3 px-3 text-center ta-text-muted font-mono tabular-nums">${i + 1}</td>
        <td class="py-3 px-3">
          <div class="font-bold ta-text-strong flex items-center flex-wrap gap-y-0.5">
            <span>${esc(r.nama)}</span>${r.mitra ? `<span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-semibold ta-subtle border ta-text-muted">${esc(r.mitra)}</span>` : ''}${renderTeamStateBadge(r)}
          </div>
          <div class="text-[11px] ta-text-muted mt-0.5">${membersStr}</div>
        </td>
        <td class="py-3 px-3">
          <div class="font-semibold ta-text-strong">${esc(r.area)}</div>
        </td>
        <td class="py-3 px-3">${rosterBadgeHtml(r.roster)}</td>
        <td class="py-3 px-3">${renderCatChipsHtml(r.byCat)}</td>
        <td class="py-3 px-3 text-center font-bold tabular-nums">
          ${r.total > 0 ? `<button type="button" onclick="drilldownTeam('${teamArg}', '')" class="ta-text-strong hover:text-[#5d87ff] hover:underline">${r.total}</button>` : '<span class="ta-text-muted opacity-35 font-mono text-[11px]">0</span>'}
        </td>
        <td class="py-3 px-3 text-center">${renderTaCountCell(r.open, teamArg, 'OPEN', openVariant, openTitle)}</td>
        <td class="py-3 px-3 text-center">${renderTaCountCell(r.ogp, teamArg, 'OGP', 'ogp', 'Proses create (OGP)')}</td>
        <td class="py-3 px-3 text-center">${renderTaCountCell(r.ps, teamArg, 'PS', 'ps', 'Sudah PS')}</td>
        <td class="py-3 px-3 text-center">${renderTaCountCell(r.kendala, teamArg, 'KENDALA', 'kendala', 'Order kendala (resmi / manual)')}</td>
        <td class="py-3 px-3 text-center">${renderTaCountCell(r.canceled, teamArg, 'CANCELED', 'batal', 'Order batal / cancel')}</td>
        <td class="py-3 px-3">${crHtml}</td>
        <td class="py-3 px-3 text-center font-mono font-bold tabular-nums ${r.bobot > 0 ? 'text-[#0fa98c]' : 'ta-text-muted opacity-35'}">${formatBobot(r.bobot)}</td>
        <td class="py-3 px-3 text-center">${bobotPerOrgHtml}</td>
      </tr>`;
    }).join('');
  }

  tfoot.innerHTML = `
    <tr>
      <td colspan="4" class="py-3 px-3 text-right uppercase text-[11px] tracking-wider">Total Assigned</td>
      <td class="py-3 px-3">${renderCatChipsHtml(totByCat)}</td>
      <td class="py-3 px-3 text-center tabular-nums">${totAssigned}</td>
      <td class="py-3 px-3 text-center text-[#5d87ff] tabular-nums">${totOpen}</td>
      <td class="py-3 px-3 text-center text-[#0e88c2] tabular-nums">${totOgp}</td>
      <td class="py-3 px-3 text-center text-[#0fa98c] tabular-nums">${totPs}</td>
      <td class="py-3 px-3 text-center text-[#d98a00] tabular-nums">${totKendala}</td>
      <td class="py-3 px-3 text-center ta-text-muted tabular-nums">${totBatal}</td>
      <td class="py-3 px-3 font-mono text-[11px] text-right">${totCr}%</td>
      <td class="py-3 px-3 text-center font-mono text-[#0fa98c] tabular-nums">${formatBobot(totBobot)}</td>
      <td class="py-3 px-3 text-center font-mono tabular-nums">${totBobotPerOrg !== null ? formatBobot(totBobotPerOrg) : '—'}</td>
    </tr>
    <tr class="tile-red text-[#fa896b]">
      <td colspan="4" class="py-2.5 px-3 text-right text-[11px] uppercase tracking-wider">Unassigned (Tanpa Tim)</td>
      <td class="py-2.5 px-3">${renderCatChipsHtml(unassigned.byCat)}</td>
      <td class="py-2.5 px-3 text-center tabular-nums"><button type="button" onclick="drilldownTeam('__UNASSIGNED__', '')" class="hover:underline">${unassigned.total}</button></td>
      <td class="py-2.5 px-3 text-center tabular-nums"><button type="button" onclick="drilldownTeam('__UNASSIGNED__', 'OPEN')" class="hover:underline">${unassigned.open}</button></td>
      <td class="py-2.5 px-3 text-center tabular-nums"><button type="button" onclick="drilldownTeam('__UNASSIGNED__', 'OGP')" class="hover:underline">${unassigned.ogp}</button></td>
      <td class="py-2.5 px-3 text-center tabular-nums"><button type="button" onclick="drilldownTeam('__UNASSIGNED__', 'PS')" class="hover:underline">${unassigned.ps}</button></td>
      <td class="py-2.5 px-3 text-center tabular-nums"><button type="button" onclick="drilldownTeam('__UNASSIGNED__', 'KENDALA')" class="hover:underline">${unassigned.kendala}</button></td>
      <td class="py-2.5 px-3 text-center tabular-nums"><button type="button" onclick="drilldownTeam('__UNASSIGNED__', 'CANCELED')" class="hover:underline">${unassigned.canceled}</button></td>
      <td class="py-2.5 px-3 text-right text-[11px] font-medium">—</td>
      <td class="py-2.5 px-3 text-center font-mono tabular-nums">${formatBobot(unassigned.bobot)}</td>
      <td class="py-2.5 px-3 text-center">—</td>
    </tr>`;

  renderTeamChart(rows.slice(0, 15));
}

function drilldownTeam(encodedTeam, statusVal) {
  const teamKey = decodeURIComponent(encodedTeam);
  suppressFilterEvents = true;
  try {
    [tsYear, tsMonth, tsSA, tsWz, tsStatus, tsSlaPriority, tsKendalaFilter, tsProduct].forEach(ts => ts && ts.clear(true));
    if (fpDateRange) fpDateRange.clear();
    selectedDateRange = [];
    document.getElementById('btnClearDateRange')?.classList.add('hidden');
    document.getElementById('searchInput').value = '';
    syncAllSearchClearBtns();
    if (tsTim) tsTim.setValue([teamKey], true);

    activeCardFilter = { type: 'ta_status', value: statusVal || '', teamKey: teamKey };

    const cat = taCategory || 'ALL';
    currentCategory = cat;
    document.querySelectorAll('.cat-tab').forEach(btn => {
      const active = btn.dataset.cat === cat;
      btn.className = active
        ? 'cat-tab px-3 py-1.5 rounded-md text-xs font-semibold bg-[#5d87ff] text-white transition'
        : 'cat-tab px-3 py-1.5 rounded-md text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition';
    });
    currentPage = 1;
  } finally {
    suppressFilterEvents = false;
  }
  switchView('orders');
  updateSummaryAndTabCounts();
  renderTable();
}

function renderTeamChart(topRows) {
  if (typeof ApexCharts === 'undefined') return;
  const dark = isDarkMode();
  const gridColor = dark ? '#2d384e' : '#e5eaef';
  const foreColor = dark ? '#94a3b8' : '#5a6a85';

  if (chartTeamBar) { chartTeamBar.destroy(); chartTeamBar = null; }
  const h = Math.max(280, topRows.length * 34 + 60);
  chartTeamBar = new ApexCharts(document.querySelector('#chartTeamBar'), {
    chart: { type: 'bar', stacked: true, height: h, toolbar: { show: false }, fontFamily: 'Plus Jakarta Sans, sans-serif', foreColor },
    theme: { mode: dark ? 'dark' : 'light' },
    series: [
      { name: 'PS', data: topRows.map(r => r.ps) },
      { name: 'OGP', data: topRows.map(r => r.ogp) },
      { name: 'Open', data: topRows.map(r => r.open) },
      { name: 'Kendala', data: topRows.map(r => r.kendala) }
    ],
    colors: ['#13deb9', '#49beff', '#5d87ff', '#ffae1f'],
    plotOptions: { bar: { horizontal: true, borderRadius: 3, barHeight: '60%' } },
    dataLabels: { enabled: false },
    xaxis: { categories: topRows.map(r => r.nama), axisBorder: { color: gridColor } },
    grid: { borderColor: gridColor, strokeDashArray: 4 },
    legend: { position: 'top', horizontalAlign: 'right' },
    noData: { text: 'Belum ada data', style: { color: foreColor } }
  });
  chartTeamBar.render();
}

// ==================== TIM & ROSTER VIEW (POINT 3) ====================
function switchTeamTab(tab) {
  const isRoster = tab === 'roster';
  document.getElementById('panelRosterDaily').classList.toggle('hidden', !isRoster);
  document.getElementById('panelTeamMapping').classList.toggle('hidden', isRoster);
  document.getElementById('rosterSummaryChips').classList.toggle('hidden', !isRoster);

  document.getElementById('tabRosterDaily').className = isRoster
    ? 'px-4 py-1.5 rounded-md text-xs font-semibold bg-[#5d87ff] text-white transition'
    : 'px-4 py-1.5 rounded-md text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition';
  document.getElementById('tabTeamMapping').className = !isRoster
    ? 'px-4 py-1.5 rounded-md text-xs font-semibold bg-[#5d87ff] text-white transition'
    : 'px-4 py-1.5 rounded-md text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition';

  if (isRoster) renderRosterTable();
  else renderTeamMappingTable();
}

function seedRosterDraft(rosterRows) {
  rosterDraftMap = {};
  (rosterRows || []).forEach(r => {
    rosterDraftMap[r.teknisi_id] = {
      tim_id: r.tim_id || null,
      status_hadir: r.status_hadir || 'HADIR',
      catatan: r.catatan || ''
    };
  });
}

async function loadRosterForDate(dateStr) {
  try {
    const out = await gasGet(`roster&date=${encodeURIComponent(dateStr)}`);
    if (dateStr === getTodayYMD()) todayRoster = out.roster || [];
    seedRosterDraft(out.roster || []);
    renderRosterTable();
  } catch (err) {
    Swal.fire('Gagal Memuat Roster', err.message, 'error');
  }
}

function setRosterStatus(tekId, timId, statusVal) {
  if (currentUserRole !== 'admin') return;
  const cur = rosterDraftMap[tekId] || { tim_id: timId || null, status_hadir: statusVal, catatan: '' };
  cur.tim_id = timId || cur.tim_id || null;
  cur.status_hadir = statusVal;
  rosterDraftMap[tekId] = cur;
  renderRosterTable();
}

function setRosterNote(tekId, timId, noteVal) {
  const cur = rosterDraftMap[tekId] || { tim_id: timId || null, status_hadir: 'HADIR', catatan: '' };
  cur.tim_id = timId || cur.tim_id || null;
  cur.catatan = noteVal;
  rosterDraftMap[tekId] = cur;
}

function markAllRosterPresent() {
  allTeknisi.filter(t => t.is_active).forEach(t => {
    const mappedTeam = getTeamByTeknisiId(t.id);
    rosterDraftMap[t.id] = {
      tim_id: mappedTeam ? mappedTeam.id : null,
      status_hadir: 'HADIR',
      catatan: (rosterDraftMap[t.id]?.catatan) || ''
    };
  });
  renderRosterTable();
}

async function copyRosterFromPrevDay() {
  Swal.fire({ title: 'Menyalin H-1...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    const out = await gasPost({ action: 'copy_roster_prev', target_date: currentRosterDate });
    if (!out.source_date) {
      return Swal.fire('Info', 'Belum ada roster tanggal sebelumnya.', 'info');
    }
    await loadRosterForDate(currentRosterDate);
    Swal.fire({ icon: 'success', title: `Salin ${out.source_date}`, text: `${out.copied} data teknisi disalin.`, timer: 1300, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Gagal', err.message, 'error');
  }
}

async function saveRosterChanges() {
  const rows = [];
  allTeknisi.filter(t => t.is_active).forEach(t => {
    const draft = rosterDraftMap[t.id];
    if (!draft) return;
    const mappedTeam = getTeamByTeknisiId(t.id);
    rows.push({
      teknisi_id: t.id,
      tim_id: draft.tim_id || (mappedTeam ? mappedTeam.id : null),
      status_hadir: draft.status_hadir || 'HADIR',
      catatan: draft.catatan || null
    });
  });

  if (rows.length === 0) {
    return Swal.fire('Info', 'Pilih status kehadiran minimal 1 teknisi terlebih dahulu.', 'info');
  }

  Swal.fire({ title: 'Menyimpan Roster...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    markLocalWrite_();
    await gasPost({ action: 'upsert_roster', tanggal: currentRosterDate, rows });
    if (currentRosterDate === getTodayYMD()) {
      todayRoster = rows.map(r => ({ ...r, tanggal: currentRosterDate }));
      rebuildTodayRosterCache();
      seedRosterDraft(todayRoster);
    }
    refreshDropdownOptions();
    renderRosterTable();
    Swal.fire({ icon: 'success', title: 'Roster Tersimpan', timer: 1000, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Gagal', err.message, 'error');
  }
}

function getDraftRosterArray() {
  return Object.entries(rosterDraftMap).map(([teknisi_id, v]) => ({
    teknisi_id, tim_id: v.tim_id, status_hadir: v.status_hadir, catatan: v.catatan
  }));
}

function renderRosterTable() {
  const tbody = document.getElementById('rosterTableBody');
  const chips = document.getElementById('rosterSummaryChips');
  if (!tbody) return;

  const isAdmin = currentUserRole === 'admin';
  const selSAs = tsRosterSA ? tsRosterSA.getValue() : [];
  const q = (document.getElementById('rosterSearch')?.value || '').trim().toLowerCase();
  const draftArr = getDraftRosterArray();

  // Summary chips
  const activeTeks = allTeknisi.filter(t => t.is_active);
  let cHadir = 0, cBackup = 0, cOff = 0;
  activeTeks.forEach(t => {
    const d = rosterDraftMap[t.id];
    if (!d) return;
    if (d.status_hadir === 'HADIR') cHadir++;
    else if (d.status_hadir === 'BACKUP') cBackup++;
    else cOff++;
  });
  let cFull = 0, cSolo = 0, cAbsen = 0;
  allTeams.filter(t => t.is_active !== false).forEach(t => {
    const st = getTeamRosterStatus(t.id, draftArr);
    if (st.code === 'FULL') cFull++;
    else if (st.code === 'SOLO') cSolo++;
    else if (st.code === 'ABSEN') cAbsen++;
  });

  if (chips) {
    chips.innerHTML = `
      <span class="px-2 py-0.5 rounded tile-green text-[#0fa98c]">Hadir: ${cHadir}</span>
      <span class="px-2 py-0.5 rounded tile-blue text-[#5d87ff]">Backup: ${cBackup}</span>
      <span class="px-2 py-0.5 rounded tile-red text-[#fa896b]">Absen/Off: ${cOff}</span>
      <span class="px-2 py-0.5 rounded ta-subtle border ta-text-strong">FULL ${cFull} • SOLO ${cSolo} • ABSEN ${cAbsen}</span>`;
  }

  const rowsHtml = [];

  // 1) Baris per tim
  allTeams.filter(t => t.is_active !== false).forEach(tim => {
    if (selSAs.length > 0 && !selSAs.includes(tim.homebase_sa)) return;
    const members = getTeamMembersList(tim.id).filter(m => m.is_active !== false);
    const matchesQuery = !q || tim.nama_tim.toLowerCase().includes(q) ||
      members.some(m => m.nama.toLowerCase().includes(q) || String(m.nik || '').includes(q));
    if (!matchesQuery) return;

    const st = getTeamRosterStatus(tim.id, draftArr);
    if (members.length === 0) {
      rowsHtml.push(`<tr class="ta-row opacity-70">
        <td class="py-3 px-3"><div class="font-bold ta-text-strong">${esc(tim.nama_tim)}</div><div class="mt-1">${rosterBadgeHtml(st)}</div></td>
        <td class="py-3 px-3"><div class="font-semibold ta-text-strong">${esc(tim.homebase_sa)}</div></td>
        <td colspan="3" class="py-3 px-3 ta-text-muted text-[11px]">Belum ada teknisi. Atur di tab Mapping Tim.</td>
      </tr>`);
      return;
    }

    members.forEach((m, idx) => {
      const d = rosterDraftMap[m.teknisi_id] || { status_hadir: '', catatan: '' };
      const btns = ROSTER_STATUSES.map(sv => `
        <button type="button" ${isAdmin ? '' : 'disabled'} onclick="setRosterStatus('${m.teknisi_id}', '${tim.id}', '${sv}')"
          class="att-btn ${d.status_hadir === sv ? 'active-' + sv : ''}">${sv}</button>`).join('');
      rowsHtml.push(`<tr class="ta-row transition-colors ${idx === 0 ? 'border-t-2 ta-border' : ''}">
        <td class="py-2.5 px-3 align-middle">
          ${idx === 0 ? `<div class="font-bold ta-text-strong">${esc(tim.nama_tim)}</div><div class="mt-1">${rosterBadgeHtml(st)}</div>` : `<span class="text-[10px] ta-text-muted pl-2">↳ ${esc(tim.nama_tim)}</span>`}
        </td>
        <td class="py-2.5 px-3 align-middle">
          ${idx === 0 ? `<div class="font-semibold ta-text-strong">${esc(tim.homebase_sa)}</div>` : ''}
        </td>
        <td class="py-2.5 px-3 align-middle">
          <div class="font-semibold ta-text-strong">${esc(m.nama)}</div>
          <div class="text-[10px] ta-text-muted font-mono">${esc(m.nik || '-')} • ${m.peran}</div>
        </td>
        <td class="py-2.5 px-3 align-middle"><div class="flex flex-wrap gap-1">${btns}</div></td>
        <td class="py-2.5 px-3 align-middle">
          <input type="text" ${isAdmin ? '' : 'disabled'} value="${esc(d.catatan || '')}"
            oninput="setRosterNote('${m.teknisi_id}', '${tim.id}', this.value)"
            placeholder="Catatan..." class="w-full px-2.5 py-1.5 text-[11px] ta-input rounded-md" />
        </td>
      </tr>`);
    });
  });

  // 2) Teknisi yang belum masuk tim mana pun
  const mappedIds = new Set(allTeamMembers.map(m => m.teknisi_id));
  const unmapped = activeTeks.filter(t => !mappedIds.has(t.id)).filter(t =>
    !q || t.nama.toLowerCase().includes(q) || String(t.nik || '').includes(q)
  );
  if (selSAs.length === 0 && unmapped.length > 0) {
    unmapped.forEach((t, idx) => {
      const d = rosterDraftMap[t.id] || { status_hadir: '', catatan: '' };
      const btns = ROSTER_STATUSES.map(sv => `
        <button type="button" ${isAdmin ? '' : 'disabled'} onclick="setRosterStatus('${t.id}', '', '${sv}')"
          class="att-btn ${d.status_hadir === sv ? 'active-' + sv : ''}">${sv}</button>`).join('');
      rowsHtml.push(`<tr class="ta-row transition-colors ${idx === 0 ? 'border-t-2 ta-border' : ''}">
        <td class="py-2.5 px-3 align-middle">${idx === 0 ? '<span class="px-2 py-0.5 rounded ta-subtle border text-[10px] font-bold ta-text-muted">TANPA TIM</span>' : ''}</td>
        <td class="py-2.5 px-3 align-middle ta-text-muted">—</td>
        <td class="py-2.5 px-3 align-middle"><div class="font-semibold ta-text-strong">${esc(t.nama)}</div><div class="text-[10px] ta-text-muted font-mono">${esc(t.nik || '-')}</div></td>
        <td class="py-2.5 px-3 align-middle"><div class="flex flex-wrap gap-1">${btns}</div></td>
        <td class="py-2.5 px-3 align-middle">
          <input type="text" ${isAdmin ? '' : 'disabled'} value="${esc(d.catatan || '')}"
            oninput="setRosterNote('${t.id}', '', this.value)"
            placeholder="Catatan..." class="w-full px-2.5 py-1.5 text-[11px] ta-input rounded-md" />
        </td>
      </tr>`);
    });
  }

  tbody.innerHTML = rowsHtml.length > 0
    ? rowsHtml.join('')
    : `<tr><td colspan="5" class="py-10 text-center ta-text-muted">Belum ada data teknisi / tim.</td></tr>`;
}

function renderTeamMappingTable() {
  const tbody = document.getElementById('teamMappingBody');
  if (!tbody) return;
  const isAdmin = currentUserRole === 'admin';
  const selSAs = tsMapSA ? tsMapSA.getValue() : [];
  const q = (document.getElementById('mapSearch')?.value || '').trim().toLowerCase();

  const filtered = allTeams.filter(t => {
    if (selSAs.length > 0 && !selSAs.includes(t.homebase_sa)) return false;
    if (q) {
      const members = getTeamMembersList(t.id).map(m => m.nama).join(' ');
      if (!`${t.nama_tim} ${t.homebase_sa} ${t.mitra || ''} ${members}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="py-10 text-center ta-text-muted">Belum ada tim.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((t, i) => {
    const members = getTeamMembersList(t.id);
    const m1 = members[0] || null;
    const m2 = members[1] || null;
    const tipeBadge = members.length === 2
      ? '<span class="px-2 py-0.5 rounded tile-blue text-[#5d87ff] text-[10px] font-bold">PAIR</span>'
      : (members.length === 1
          ? '<span class="px-2 py-0.5 rounded tile-amber text-[#d98a00] text-[10px] font-bold">SOLO</span>'
          : '<span class="px-2 py-0.5 rounded ta-subtle border ta-text-muted text-[10px] font-bold">KOSONG</span>');

    return `<tr class="ta-row transition-colors">
      <td class="py-3 px-3 text-center ta-text-muted font-mono">${i + 1}</td>
      <td class="py-3 px-3 font-bold ta-text-strong">${esc(t.nama_tim)}</td>
      <td class="py-3 px-3"><div class="font-semibold ta-text-strong">${esc(t.homebase_sa)}</div></td>
      <td class="py-3 px-3 ta-text-muted">${esc(t.mitra || '—')}</td>
      <td class="py-3 px-3 text-center">${tipeBadge}</td>
      <td class="py-3 px-3">${m1 ? `<div class="font-semibold ta-text-strong">${esc(m1.nama)}</div><div class="text-[10px] ta-text-muted font-mono">${esc(m1.nik || '-')}</div>` : '<span class="ta-text-muted">—</span>'}</td>
      <td class="py-3 px-3">${m2 ? `<div class="font-semibold ta-text-strong">${esc(m2.nama)}</div><div class="text-[10px] ta-text-muted font-mono">${esc(m2.nik || '-')}</div>` : '<span class="ta-text-muted">—</span>'}</td>
      <td class="py-3 px-3">
        <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${t.is_active ? 'bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30' : 'bg-slate-500/15 text-slate-500 border-slate-500/30'}">
          ${t.is_active ? 'AKTIF' : 'OFF'}
        </span>
      </td>
      ${isAdmin ? `<td class="py-3 px-3 text-right space-x-1">
        <button type="button" onclick="openTeamModal('${t.id}')" class="w-7 h-7 rounded-md border ta-border ta-subtle hover:bg-[#5d87ff] ta-text-muted hover:text-white inline-flex items-center justify-center transition"><i class="fa-solid fa-pen text-[10px]"></i></button>
        <button type="button" onclick="deleteTeam('${t.id}')" class="w-7 h-7 rounded-md border ta-border ta-subtle hover:bg-[#fa896b] ta-text-muted hover:text-white inline-flex items-center justify-center transition"><i class="fa-solid fa-trash text-[10px]"></i></button>
      </td>` : ''}
    </tr>`;
  }).join('');
}

function positionModalDropdown(tsInstance) {
  const dd = tsInstance && tsInstance.dropdown;
  const ctrl = tsInstance && tsInstance.control;
  if (!dd || !ctrl) return;
  dd.classList.add('ts-team-dd');

  requestAnimationFrame(() => {
    const ctrlRect = ctrl.getBoundingClientRect();
    dd.style.position = 'fixed';
    dd.style.width = ctrlRect.width + 'px';
    dd.style.left = ctrlRect.left + 'px';

    const content = dd.querySelector('.ts-dropdown-content');
    if (content) {
      content.style.maxHeight = '165px';
      content.style.overflowY = 'auto';
    }

    const footer = document.getElementById('teamModalFooter');
    const footerLimit = footer ? (footer.getBoundingClientRect().top - 8) : (window.innerHeight - 12);
    const ddHeight = Math.min(dd.offsetHeight || 170, 210);
    const spaceBelow = footerLimit - ctrlRect.bottom;
    const spaceAbove = ctrlRect.top - 12;

    if (spaceBelow < ddHeight && spaceAbove > spaceBelow) {
      // Flip ke atas agar tombol Batal / Simpan tidak pernah tertimpa
      const usableH = Math.min(ddHeight, Math.max(96, spaceAbove - 6));
      if (content) content.style.maxHeight = Math.max(72, usableH - 12) + 'px';
      const finalH = dd.offsetHeight || usableH;
      dd.style.top = Math.max(8, ctrlRect.top - finalH - 4) + 'px';
    } else {
      dd.style.top = (ctrlRect.bottom + 4) + 'px';
    }
  });
}

function ensureTeamModalSelects() {
  const formScroll = document.querySelector('#teamForm > div');
  if (formScroll && !formScroll.dataset.ddBound) {
    formScroll.dataset.ddBound = '1';
    formScroll.addEventListener('scroll', () => {
      [tsTmArea, tsTmM1, tsTmM2].forEach(ts => ts && ts.isOpen && positionModalDropdown(ts));
    });
  }
  if (!tsTmArea) {
    tsTmArea = new TomSelect('#tmArea', {
      options: SA_LIST.map(s => ({ value: s, text: s })),
      items: ['SA TEGAL'],
      allowEmptyOption: false,
      dropdownParent: 'body',
      onDropdownOpen: function () { positionModalDropdown(this); }
    });
  }
  if (!tsTmM1) {
    tsTmM1 = new TomSelect('#tmM1', {
      options: [],
      allowEmptyOption: true,
      placeholder: 'Pilih Teknisi 1',
      dropdownParent: 'body',
      onDropdownOpen: function () { positionModalDropdown(this); }
    });
  }
  if (!tsTmM2) {
    tsTmM2 = new TomSelect('#tmM2', {
      options: [],
      allowEmptyOption: true,
      placeholder: 'Kosongkan jika Solo',
      dropdownParent: 'body',
      onDropdownOpen: function () { positionModalDropdown(this); }
    });
  }
}

function openTeamModal(editId = null) {
  ensureTeamModalSelects();
  activeEditTeamId = editId;
  const existing = editId ? allTeams.find(t => t.id === editId) : null;
  const members = editId ? getTeamMembersList(editId) : [];

  document.getElementById('teamModalTitle').textContent = existing ? 'Edit Tim' : 'Tambah Tim';
  document.getElementById('tmNama').value = existing?.nama_tim || '';
  document.getElementById('tmMitra').value = existing?.mitra || '';
  tsTmArea.setValue(existing?.homebase_sa ? normalizeSAName(existing.homebase_sa) : 'SA TEGAL', true);

  const tekOptions = allTeknisi.filter(t => t.is_active).map(t => {
    const owner = getTeamByTeknisiId(t.id);
    const note = owner && owner.id !== editId ? ` (${owner.nama_tim})` : '';
    return { value: t.id, text: `${t.nama}${t.nik ? ' - ' + t.nik : ''}${note}` };
  });

  syncTomSelectOptionsSafe(tsTmM1, tekOptions, false);
  syncTomSelectOptionsSafe(tsTmM2, tekOptions, false);
  tsTmM1.setValue(members[0]?.teknisi_id || '', true);
  tsTmM2.setValue(members[1]?.teknisi_id || '', true);

  const btn = document.getElementById('btnSaveTeam');
  if (btn) { btn.disabled = false; btn.textContent = 'Simpan'; }

  document.getElementById('teamModal').classList.remove('hidden');
  setTimeout(() => document.getElementById('tmNama')?.focus(), 50);
}

function closeTeamModal() {
  [tsTmArea, tsTmM1, tsTmM2].forEach(ts => ts && ts.close());
  document.getElementById('teamModal')?.classList.add('hidden');
}

async function saveTeamModal() {
  const nama_tim = document.getElementById('tmNama').value.trim().toUpperCase();
  if (!nama_tim) {
    return Swal.fire('Validasi', 'Nama tim wajib diisi.', 'warning');
  }
  const m1 = tsTmM1 ? tsTmM1.getValue() : '';
  const m2 = tsTmM2 ? tsTmM2.getValue() : '';
  if (m1 && m2 && m1 === m2) {
    return Swal.fire('Validasi', 'Teknisi 1 dan Teknisi 2 tidak boleh sama.', 'warning');
  }

  const payload = {
    nama_tim,
    homebase_sa: (tsTmArea ? tsTmArea.getValue() : 'SA TEGAL') || 'SA TEGAL',
    mitra: document.getElementById('tmMitra').value.trim() || null,
    is_active: true
  };
  const member_ids = [m1, m2].filter(Boolean);

  const btn = document.getElementById('btnSaveTeam');
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }

  try {
    let timId = activeEditTeamId;
    markLocalWrite_();
    if (activeEditTeamId) {
      await gasPost({ action: 'update_tim', id: activeEditTeamId, payload });
    } else {
      const created = await gasPost({ action: 'add_tim', payload });
      timId = created.tim?.id;
    }
    if (timId) {
      await gasPost({ action: 'save_tim_members', tim_id: timId, member_ids });
    }
    closeTeamModal();
    await loadInitialData({ preserveView: true });
    Swal.fire({ icon: 'success', title: 'Tim Tersimpan', timer: 1000, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Gagal', err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Simpan'; }
  }
}

async function deleteTeam(id) {
  const t = allTeams.find(x => x.id === id);
  if (!t) return;
  const c = await Swal.fire({
    title: `Hapus ${t.nama_tim}?`,
    text: 'Order historis tetap tersimpan.',
    icon: 'warning', showCancelButton: true,
    confirmButtonText: 'Ya, Hapus', cancelButtonText: 'Batal'
  });
  if (!c.isConfirmed) return;
  try {
    markLocalWrite_();
    await gasPost({ action: 'delete_tim', id });
    await loadInitialData({ preserveView: true });
    Swal.fire({ icon: 'success', title: 'Terhapus', timer: 1000, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Gagal', err.message, 'error');
  }
}

// ==================== ANALYTICS OVERVIEW (KPRO INDIHOME MTD H-1 — 4 SERVICE AREA) ====================
function isKproIndihome(order) {
  if (isOrbitOrder(order)) return false;
  const prod = getOrderProductName(order).toUpperCase();
  const sc = String(order.sc_normalized || '').toUpperCase();
  return prod === 'INDIHOME' || /^(AO|MO|DO|PDA)/.test(sc);
}

function renderOverviewAnalytics() {
  if (typeof ApexCharts === 'undefined') return;
  const now = new Date();
  const selYear = Number(tsOvYear?.getValue() || now.getFullYear());
  const selMonth = Number(tsOvMonth?.getValue() || (now.getMonth() + 1));

  const isCurrentMonthYear = (selYear === now.getFullYear() && selMonth === (now.getMonth() + 1));
  const lastDayOfSelMonth = new Date(selYear, selMonth, 0).getDate();
  const endDay = isCurrentMonthYear ? Math.max(1, now.getDate() - 1) : lastDayOfSelMonth;

  const startDate = new Date(selYear, selMonth - 1, 1, 0, 0, 0, 0);
  const endDate = new Date(selYear, selMonth - 1, endDay, 23, 59, 59, 999);

  const lbl = document.getElementById('analyticsPeriodLabel');
  if (lbl) lbl.textContent = `1 – ${endDay} ${MONTH_NAMES[selMonth - 1]} ${selYear}` + (isCurrentMonthYear ? ' (MTD H-1)' : '');

  const ovOrders = allOrders.filter(o => {
    if (!SA_LIST.includes(getOrderSA(o))) return false;
    if (!isKproIndihome(o)) return false;
    const baseStr = (getEffectiveStatus(o) === 'PS' && getEffectivePsDate(o))
      ? getEffectivePsDate(o)
      : (o.date_created || getEffectiveStatusDate(o) || o.updated_at);
    if (!baseStr) return false;
    const d = new Date(baseStr);
    return !isNaN(d) && d >= startDate && d <= endDate;
  });

  document.getElementById('ovTotalBadge').textContent = ovOrders.length;
  document.getElementById('ovPsBadge').textContent = ovOrders.filter(o => getEffectiveStatus(o) === 'PS').length;
  document.getElementById('ovKendalaBadge').textContent = ovOrders.filter(o => getEffectiveStatus(o) === 'KENDALA' || o.kpro_error_code).length;

  const dark = isDarkMode();
  const gridColor = dark ? '#2d384e' : '#e5eaef';
  const foreColor = dark ? '#94a3b8' : '#5a6a85';
  const donutStroke = dark ? '#1f2737' : '#ffffff';
  const baseChart = { fontFamily: 'Plus Jakarta Sans, sans-serif', foreColor, toolbar: { show: false } };

  try {
    const saNames = ['SA BREBES', 'SA TEGAL', 'SA PEKALONGAN', 'SA PEMALANG'];
    const psData = saNames.map(sa => ovOrders.filter(o => getOrderSA(o) === sa && getEffectiveStatus(o) === 'PS').length);
    const openData = saNames.map(sa => ovOrders.filter(o => getOrderSA(o) === sa && getEffectiveStatus(o) === 'OPEN').length);
    const kendalaData = saNames.map(sa => ovOrders.filter(o => getOrderSA(o) === sa && getEffectiveStatus(o) === 'KENDALA').length);

    if (chartSaBar) { chartSaBar.destroy(); chartSaBar = null; }
    chartSaBar = new ApexCharts(document.querySelector('#chartSaBar'), {
      chart: { ...baseChart, type: 'bar', height: 310 },
      theme: { mode: dark ? 'dark' : 'light' },
      series: [{ name: 'PS', data: psData }, { name: 'Open', data: openData }, { name: 'Kendala', data: kendalaData }],
      colors: ['#13deb9', '#5d87ff', '#ffae1f'],
      plotOptions: { bar: { borderRadius: 5, columnWidth: '42%' } },
      dataLabels: { enabled: false },
      xaxis: { categories: saNames, axisBorder: { color: gridColor }, axisTicks: { color: gridColor } },
      grid: { borderColor: gridColor, strokeDashArray: 4 },
      legend: { position: 'top', horizontalAlign: 'right' },
      noData: { text: 'Tidak ada data', style: { color: foreColor } }
    });
    chartSaBar.render();

    const statusLabels = ['PS', 'OPEN', 'KENDALA', 'BELUM PI', 'CANCELED'];
    const statusSeries = statusLabels.map(st => ovOrders.filter(o => getEffectiveStatus(o) === st).length);

    if (chartStatusDonut) { chartStatusDonut.destroy(); chartStatusDonut = null; }
    chartStatusDonut = new ApexCharts(document.querySelector('#chartStatusDonut'), {
      chart: { ...baseChart, type: 'donut', height: 300 },
      theme: { mode: dark ? 'dark' : 'light' },
      series: statusSeries, labels: statusLabels,
      colors: ['#13deb9', '#5d87ff', '#ffae1f', '#a855f7', '#94a3b8'],
      stroke: { colors: [donutStroke] },
      plotOptions: { pie: { donut: { size: '70%' } } },
      dataLabels: { enabled: false },
      legend: { position: 'bottom', fontSize: '11px' },
      noData: { text: 'Tidak ada data', style: { color: foreColor } }
    });
    chartStatusDonut.render();

    const errCounts = {}, subErrCounts = {};
    ovOrders.forEach(o => {
      if (o.kpro_error_code) errCounts[o.kpro_error_code] = (errCounts[o.kpro_error_code] || 0) + 1;
      if (o.kpro_suberror_code) subErrCounts[o.kpro_suberror_code] = (subErrCounts[o.kpro_suberror_code] || 0) + 1;
    });

    const sortedErr = Object.entries(errCounts).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (chartErrorCodePareto) { chartErrorCodePareto.destroy(); chartErrorCodePareto = null; }
    chartErrorCodePareto = new ApexCharts(document.querySelector('#chartErrorCodePareto'), {
      chart: { ...baseChart, type: 'bar', height: 280 },
      theme: { mode: dark ? 'dark' : 'light' },
      series: [{ name: 'Jumlah', data: sortedErr.map(x => x[1]) }],
      colors: ['#fa896b'],
      plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: '55%' } },
      dataLabels: { enabled: true, style: { fontSize: '11px', colors: ['#fff'] } },
      xaxis: { categories: sortedErr.map(x => x[0]), axisBorder: { color: gridColor } },
      grid: { borderColor: gridColor, strokeDashArray: 4 },
      noData: { text: 'Tidak ada data', style: { color: foreColor } }
    });
    chartErrorCodePareto.render();

    const sortedSubErr = Object.entries(subErrCounts).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (chartSubErrorPareto) { chartSubErrorPareto.destroy(); chartSubErrorPareto = null; }
    chartSubErrorPareto = new ApexCharts(document.querySelector('#chartSubErrorPareto'), {
      chart: { ...baseChart, type: 'bar', height: 280 },
      theme: { mode: dark ? 'dark' : 'light' },
      series: [{ name: 'Jumlah', data: sortedSubErr.map(x => x[1]) }],
      colors: ['#ffae1f'],
      plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: '55%' } },
      dataLabels: { enabled: true, style: { fontSize: '11px', colors: ['#171c28'] } },
      xaxis: { categories: sortedSubErr.map(x => x[0]), axisBorder: { color: gridColor } },
      grid: { borderColor: gridColor, strokeDashArray: 4 },
      noData: { text: 'Tidak ada data', style: { color: foreColor } }
    });
    chartSubErrorPareto.render();
  } catch (err) {
    console.error('Chart render error:', err);
  }
}

// ==================== FORMATTERS & RENDER TABEL MONITORING ====================
function formatSLA(order) {
  const effSt = getEffectiveStatus(order);
  const isDone = effSt === 'PS' || effSt === 'CANCELED';
  const { bucket, diffDays } = getSlaPriority(order);
  if (!bucket) return `<span class="ta-text-muted">-</span>`;

  if (isDone) {
    const elapsed = Math.max(0, Math.floor(parseFloat(order.sla_elapsed_hours || 0)));
    return `<div class="ta-text-muted font-medium tabular-nums">${elapsed}j</div>
            <div class="text-[10px] ta-text-muted opacity-75">Selesai</div>`;
  }
  const styles = {
    'LATE > 3 Hari': 'bg-rose-600/15 text-rose-500 border-rose-500/35 font-bold',
    'LATE > 2 Hari': 'bg-[#fa896b]/15 text-[#fa896b] border-[#fa896b]/35 font-bold',
    'LATE > 1 Hari': 'bg-[#ffae1f]/15 text-[#d98a00] border-[#ffae1f]/35 font-semibold',
    'ORDER HI':      'bg-[#5d87ff]/15 text-[#5d87ff] border-[#5d87ff]/35 font-semibold',
    'ORDER H+':      'bg-purple-500/15 text-purple-500 border-purple-500/35 font-semibold'
  };
  const subTxt = diffDays > 0 ? `Telat ${diffDays} hari` : (diffDays === 0 ? 'Target Hari Ini' : `Jadwal H+${Math.abs(diffDays)}`);
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] border ${styles[bucket]} whitespace-nowrap">${bucket}</span>
          <div class="text-[10px] ta-text-muted mt-0.5 tabular-nums">${subTxt}</div>`;
}

function statusBadge(st) {
  const map = {
    'PS': { bg: 'bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30', dot: 'bg-[#13deb9]' },
    'OPEN': { bg: 'bg-[#5d87ff]/15 text-[#5d87ff] border-[#5d87ff]/30', dot: 'bg-[#5d87ff]' },
    'OGP': { bg: 'bg-[#49beff]/20 text-[#0e88c2] border-[#49beff]/40', dot: 'bg-[#0e88c2] animate-pulse' },
    'KENDALA': { bg: 'bg-[#ffae1f]/15 text-[#d98a00] border-[#ffae1f]/30', dot: 'bg-[#ffae1f]' },
    'BELUM PI': { bg: 'bg-purple-500/15 text-purple-500 border-purple-500/30', dot: 'bg-purple-500' },
    'CANCELED': { bg: 'bg-slate-500/15 text-slate-500 border-slate-500/30', dot: 'bg-slate-400' }
  };
  const style = map[st] || { bg: 'bg-slate-500/15 text-slate-500 border-slate-500/30', dot: 'bg-slate-400' };
  return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${style.bg}">
    <span class="w-1.5 h-1.5 rounded-full ${style.dot}"></span>${esc(st)}
  </span>`;
}

function woStatusBadge(rawStatus) {
  const st = String(rawStatus || '').trim().toUpperCase();
  if (!st || st === '-') return '';
  let cls = 'bg-slate-500/10 ta-text-muted border-slate-500/25';
  if (['COMPWORK', 'COMPLETE', 'PS'].includes(st)) {
    cls = 'bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30';
  } else if (['VALSTART', 'INSTCOMP', 'ACTCOMP', 'VALCOMP', 'VALCOM', 'OGP'].includes(st)) {
    cls = 'bg-[#49beff]/20 text-[#0e88c2] border-[#49beff]/40';
  } else if (['STARTWORK', 'CONTWORK', 'OPEN', 'PI'].includes(st)) {
    cls = 'bg-[#5d87ff]/15 text-[#5d87ff] border-[#5d87ff]/30';
  } else if (['WORKFAIL', 'KENDALA', 'FO_WFM'].includes(st)) {
    cls = 'bg-[#ffae1f]/15 text-[#d98a00] border-[#ffae1f]/30';
  } else if (['WAPPR', 'BELUM PI', 'PRE_PI', 'SURVEY_NEW_MANJA', 'UNSC', 'INPROGRESS_SC'].includes(st)) {
    cls = 'bg-purple-500/15 text-purple-500 border-purple-500/30';
  } else if (['CANCLWORK', 'CANCELED', 'CANCEL', 'REJECT_FCC', 'REVOKE'].includes(st)) {
    cls = 'bg-slate-500/15 text-slate-500 border-slate-500/30';
  }
  return `<span class="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold border whitespace-nowrap ${cls}">${esc(st)}</span>`;
}

function renderWoItemHtml(w, order, totalWos) {
  const desc = getCleanWoDescription(w?.description);
  const rawSt = getWoDisplayStatus(w, order, totalWos);
  const descHtml = desc ? `<span class="ta-text-muted">• ${esc(desc)}</span>` : '';
  const badgeHtml = woStatusBadge(rawSt);
  return `<div class="text-[11px] flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><span class="font-mono font-medium ta-text-strong">${esc(w.wo_number)}</span>${descHtml}${badgeHtml}</div>`;
}

function fmtDate(iso) {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function setCategory(cat) {
  activeCardFilter = null;
  currentPage = 1;
  setTabUiOnly(cat);
  updateSummaryAndTabCounts();
  renderTable();
}

function getFilteredOrders() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const sas = tsSA ? tsSA.getValue() : [];
  const wzs = tsWz ? tsWz.getValue() : [];
  const tims = tsTim ? tsTim.getValue() : [];
  const sts = tsStatus ? tsStatus.getValue() : [];
  const slas = tsSlaPriority ? tsSlaPriority.getValue() : [];
  const kds = tsKendalaFilter ? tsKendalaFilter.getValue() : [];
  const prs = tsProduct ? tsProduct.getValue() : [];

  const sumBounds = activeCardFilter ? getSummaryDateBounds() : null;
  const sumMonth = activeCardFilter?.type === 'sisa_open' ? getSummaryMonthBounds() : null;

  return allOrders.filter(o => {
    const sa = getOrderSA(o);
    const timName = getOrderTeamName(o);
    if (filterAtensiOnly && !needsWorkfailAttention(o)) return false;

    if (activeCardFilter) {
      const cf = activeCardFilter;
      if (cf.type === 'ta_status') {
        if (currentCategory !== 'ALL' && getOrderCategory(o) !== currentCategory) return false;
        const tk = cf.teamKey || '';
        const curMatch = tk === '__UNASSIGNED__' ? !timName : (!tk || timName === tk);
        if (curMatch) {
          if (cf.value && getTeamAnalysisStatus(o) !== cf.value) return false;
        } else {
          // Cek apakah SC ini pernah dipegang tim tersebut di histori carry-over
          const histMatch = (timHistoryByScMap.get(o.sc_normalized) || []).some(h => {
            if (resolveHistoryTeamName(h) !== tk) return false;
            if (!cf.value) return true;
            const rs = String(h.status_snapshot || 'OPEN').toUpperCase();
            return (rs === 'BELUM PI' ? 'OPEN' : rs) === cf.value;
          });
          if (!histMatch) return false;
        }
      } else if (cf.type === 'sisa_open') {
        if (currentCategory !== 'ALL' && getOrderCategory(o) !== currentCategory) return false;
        const refD = new Date(o.date_created || getEffectiveBookingDate(o));
        if (isNaN(refD) || refD.getFullYear() !== sumMonth.year || refD.getMonth() !== sumMonth.month) return false;
        if (getEffectiveStatus(o) !== 'OPEN') return false;
      } else {
        const db = classifyDayBucket(o, sumBounds.start, sumBounds.end);
        if (cf.type === 'ps_today') {
          if (db !== 'PS') return false;
        } else if (cf.type === 'ogp_today') {
          if (db !== 'OGP') return false;
        } else if (cf.type === 'ps_bucket') {
          if (db !== 'PS' || getPsBucket(o) !== cf.value) return false;
        } else if (cf.type === 'ogp_bucket') {
          if (db !== 'OGP' || getPsBucket(o) !== cf.value) return false;
        } else {
          if (currentCategory !== 'ALL' && getOrderCategory(o) !== currentCategory) return false;
          if (cf.type === 'total_today' && db === null) return false;
          if (cf.type === 'open_today' && db !== 'OPEN') return false;
          if (cf.type === 'other_today' && db !== 'OTHER') return false;
          if (cf.type === 'kendala_today' && db !== 'KENDALA') return false;
          if (cf.type === 'kendala_sub_today' && (db !== 'KENDALA' || getOrderKendalaLabel(o) !== cf.value)) return false;
        }
      }
    } else {
      if (!matchesPeriode(o)) return false;
      if (currentCategory !== 'ALL' && getOrderCategory(o) !== currentCategory) return false;
    }
    if (sas.length > 0 && !sas.includes(sa)) return false;
    if (wzs.length > 0 && !wzs.includes(o.workzone)) return false;
    if (tims.length > 0 && activeCardFilter?.type !== 'ta_status') {
      const matchUnassigned = tims.includes('__UNASSIGNED__') && !timName;
      if (!matchUnassigned && !tims.includes(timName)) return false;
    }
    if (sts.length > 0 && !sts.includes(getEffectiveStatus(o))) return false;
    if (slas.length > 0 && !slas.includes(getSlaPriority(o).bucket)) return false;
    if (kds.length > 0 && !kds.includes(o.kendala_sub)) return false;
    if (prs.length > 0 && !prs.includes(getOrderProductName(o))) return false;
    if (q) {
      const hay = [
        o.sc_normalized, o.secondary_ref, o.service_no, o.customer_name,
        o.odp_display, getOrderProductName(o), o.teknisi_nama, timName, o.kendala_sub, o.kendala_kategori, sa,
        ...(o.workorders || []).map(w => `${w.wo_number} ${getCleanWoDescription(w.description)} ${getWoDisplayStatus(w, o, (o.workorders || []).length)}`)
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderTable() {
  const filtered = getFilteredOrders();
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;
  const start = (currentPage - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  const tbody = document.getElementById('orderTableBody');
  if (slice.length === 0) {
    tbody.innerHTML = `<tr><td colspan="12" class="py-12 text-center ta-text-muted">Tidak ada data.</td></tr>`;
  } else {
    tbody.innerHTML = slice.map((o, idx) => {
      const wos = o.workorders || [];
      const scSafe = esc(o.sc_normalized);
      const woSummary = wos.length > 1
        ? `<button type="button" onclick="toggleWoList('${scSafe}')" class="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded tile-blue text-[10px] font-semibold text-[#5d87ff] transition">
             <i class="fa-solid fa-chevron-down text-[8px]"></i> ${wos.length} Workorders
           </button>
           <div id="wo-${scSafe}" class="hidden mt-1.5 space-y-1 pl-2 border-l-2 ta-border">
             ${wos.map(w => renderWoItemHtml(w, o, wos.length)).join('')}
           </div>`
        : (wos[0] ? `<div class="mt-0.5">${renderWoItemHtml(wos[0], o, 1)}</div>` : '');

      const secondaryTag = o.secondary_ref
        ? `<div class="text-[10px] font-mono text-[#d98a00] tile-amber px-1.5 py-0.5 rounded inline-block mt-1">Ref: ${esc(o.secondary_ref)}</div>` : '';

      const atensiBadge = needsWorkfailAttention(o)
        ? `<div class="mb-1"><span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fa896b]/15 text-[#fa896b] border border-[#fa896b]/40"><i class="fa-solid fa-triangle-exclamation text-[9px]"></i> Belum WORKFAIL</span></div>` : '';

      const stInfo = getEffectiveStatusInfo(o);
      const effStDate = getEffectiveStatusDate(o);
      const effBkDate = getEffectiveBookingDate(o);
      const bkFromManja = isHsiOrder(o) && Boolean(o.booking_date_xpro);

      const srcPill = stInfo.source !== 'BIMA'
        ? `<span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-semibold ta-subtle border ta-text-muted">${stInfo.source}</span>` : '';

      const kproErrChip = o.kpro_suberror_code
        ? `<div class="mb-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold tile-blue text-[#5d87ff]">KPRO: ${esc(o.kpro_suberror_code)}</span> <span class="text-[9px] ta-text-muted">${esc(o.kpro_error_code || '')}</span></div>` : '';
      const xproErrChip = !o.kpro_suberror_code && o.xpro_suberror
        ? `<div class="mb-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold tile-cyan text-[#0e88c2]">XPRO: ${esc(o.xpro_suberror)}</span></div>` : '';
      const kendalaChip = atensiBadge + kproErrChip + xproErrChip + (o.kendala_sub
        ? `<div class="mb-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold tile-amber text-[#d98a00]">${esc(o.kendala_sub)}</span> <span class="text-[9px] ta-text-muted">${esc(o.kendala_kategori || '')}</span></div>` : '');

      const previewTxt = o.engineer_memo_short || o.xpro_memo || o.xpro_comment || '';
      const memoPreview = previewTxt
        ? `<div class="text-[10px] ta-text-muted mt-1 truncate max-w-[195px]" title="${esc(previewTxt)}"><i class="fa-regular fa-note-sticky mr-0.5 text-[#5d87ff]"></i> ${esc(previewTxt)}</div>` : '';

      const teamObj = getOrderTeam(o);
      const teamName = getOrderTeamName(o);
      const teamRosterDot = teamObj ? (() => {
        const rs = getTeamRosterStatus(teamObj.id, todayRoster);
        const col = rs.code === 'FULL' ? '#13deb9' : (rs.code === 'SOLO' ? '#ffae1f' : (rs.code === 'ABSEN' ? '#fa896b' : '#94a3b8'));
        return `<span class="inline-block w-1.5 h-1.5 rounded-full mr-1" style="background:${col}" title="${esc(rs.label)}"></span>`;
      })() : '';

      const teamCellHtml = teamName
        ? `<div class="font-bold ta-text-strong flex items-center">${teamRosterDot}${esc(teamName)}</div>
           <div class="text-[10px] ta-text-muted mt-0.5">${esc(o.teknisi_nama || getTeamMembersList(teamObj?.id).map(m => m.nama).join(' / ') || '')}</div>`
        : (o.teknisi_nama
            ? `<div class="font-medium ta-text-strong">${esc(o.teknisi_nama)}</div>`
            : `<span class="ta-text-muted opacity-60 font-normal">Unassigned</span>`);

      return `<tr class="ta-row align-top transition-colors">
        <td class="sticky-col sticky-col-1 py-3 px-2 text-center ta-text-muted font-mono tabular-nums">${start + idx + 1}</td>
        <td class="sticky-col sticky-col-2 py-3 px-3 break-words">
          <div class="font-mono font-semibold ta-text-strong">${scSafe}</div>
          ${secondaryTag}
          ${woSummary}
        </td>
        <td class="sticky-col sticky-col-3 py-3 px-3">
          <div class="font-semibold ta-text-strong">${esc(getOrderSA(o))}</div>
          <div class="text-[10px] font-medium font-mono ta-text-muted mt-0.5">${esc(o.workzone || '-')}</div>
        </td>
        <td class="sticky-col sticky-col-4 py-3 px-3 font-mono text-[11px] ta-text-strong break-all">${o.odp_display ? esc(o.odp_display) : '<span class="ta-text-muted opacity-50">-</span>'}</td>
        <td class="py-3 px-3 font-mono text-[11px] ta-text-muted tabular-nums">${esc(o.service_no || '-')}</td>
        <td class="py-3 px-3">
          <div class="flex items-center flex-wrap gap-y-1">${statusBadge(stInfo.status)}${srcPill}</div>
          ${stInfo.status === 'PS' && getEffectivePsDate(o)
            ? `<div class="text-[10px] ta-text-muted font-mono mt-1 tabular-nums">PS: ${fmtDate(getEffectivePsDate(o))}</div>`
            : (effStDate ? `<div class="text-[10px] ta-text-muted font-mono mt-1 tabular-nums">St: ${fmtDate(effStDate)}</div>` : '')}
        </td>
        <td class="py-3 px-3">
          ${(() => {
            const pName = getOrderProductName(o);
            if (!pName) return '<div class="font-semibold ta-text-muted">-</div>';
            if (pName.toUpperCase() === 'ORBIT') {
              return `<div class="mb-0.5"><span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-500/15 text-indigo-500 border border-indigo-500/30">ORBIT</span></div>`;
            }
            return `<div class="font-semibold ta-text-strong">${esc(pName)}</div>`;
          })()}
          <div class="text-[11px] ta-text-muted truncate max-w-[160px]" title="${esc(o.package_name || '')}">${esc(o.package_name || '-')}</div>
        </td>
        <td class="py-3 px-3 text-[11px] tabular-nums">
          <div class="ta-text-muted">Cr: <span class="ta-text-strong">${fmtDate(o.date_created)}</span></div>
          <div class="ta-text-muted">Bk: <span class="text-[#5d87ff] font-medium">${fmtDate(effBkDate)}</span>${bkFromManja ? '<span class="ml-1 px-1 rounded tile-cyan text-[#0e88c2] text-[8px] font-bold">MANJA</span>' : ''}</div>
        </td>
        <td class="py-3 px-3">${formatSLA(o)}</td>
        <td class="py-3 px-3">${teamCellHtml}</td>
        <td class="py-3 px-3">
          ${kendalaChip}
          ${o.keterangan_manual ? `<div class="ta-text-strong font-medium">${esc(o.keterangan_manual)}</div>` : ''}
          ${o.detail_kendala_manual ? `<div class="text-[11px] text-[#fa896b] mt-0.5">${esc(o.detail_kendala_manual)}</div>` : ''}
          ${!kendalaChip && !o.keterangan_manual && !o.detail_kendala_manual ? '<span class="ta-text-muted opacity-50">-</span>' : ''}
          ${memoPreview}
        </td>
        <td class="py-3 px-3 text-center">
          <div class="inline-flex items-center gap-1">
            ${currentUserRole === 'admin' && (stInfo.status === 'OPEN' || stInfo.status === 'OGP') ? (() => {
              const isBusy = pendingOgpScs.has(o.sc_normalized);
              const isOgp = stInfo.status === 'OGP';
              const cls = isBusy
                ? 'border-[#49beff]/60 bg-[#49beff]/20 text-[#0e88c2] opacity-70 cursor-not-allowed'
                : (isOgp ? 'border-[#49beff] bg-[#49beff] text-white' : 'ta-border ta-subtle ta-text-muted hover:bg-[#49beff] hover:border-[#49beff] hover:text-white');
              const icon = isBusy ? 'fa-spinner fa-spin' : 'fa-bolt';
              const tip = isBusy ? 'Menyimpan...' : (isOgp ? 'Batalkan OGP' : 'Tandai OGP (Proses Create)');
              return `<button type="button" ${isBusy ? 'disabled' : ''} data-sc="${scSafe}" onclick="quickToggleOgp(this.dataset.sc)" class="w-7 h-7 rounded-md border ${cls} inline-flex items-center justify-center transition" title="${tip}">
                <i class="fa-solid ${icon} text-[10px]"></i>
              </button>`;
            })() : ''}
            <button type="button" data-sc="${scSafe}" onclick="openEditDrawer(this.dataset.sc)" class="w-7 h-7 rounded-md border ta-border ta-subtle hover:bg-[#5d87ff] hover:border-[#5d87ff] ta-text-muted hover:text-white inline-flex items-center justify-center transition" title="Detail">
              <i class="fa-solid ${currentUserRole === 'admin' ? 'fa-pen text-[10px]' : 'fa-eye text-[10px]'}"></i>
            </button>
          </div>
        </td>
      </tr>`;
    }).join('');
  }

  document.getElementById('tableInfo').textContent = `Menampilkan ${slice.length} dari ${filtered.length} order`;
  document.getElementById('pageIndicator').textContent = `${currentPage} / ${totalPages}`;
}

function toggleWoList(sc) { document.getElementById('wo-' + sc)?.classList.toggle('hidden'); }
function changePage(delta) { currentPage = Math.max(1, currentPage + delta); renderTable(); }

// ==================== EDIT MANUAL DRAWER ====================
function openEditDrawer(sc) {
  const o = allOrders.find(x => x.sc_normalized === sc);
  if (!o) return;
  activeEditSC = sc;
  document.getElementById('drawerScTitle').textContent = `${o.sc_normalized} • ${o.workzone || '-'}`;
  document.getElementById('drawerSubTitle').textContent = `${o.customer_name || 'Customer'} (${getOrderSA(o)})`;

  const notesBox = document.getElementById('drawerSystemNotes');
  const notes = [];
  if (o.kpro_error_code) notes.push(`<div><span class="font-semibold ta-text-strong">KPRO Error:</span> ${esc(o.kpro_error_code)} / ${esc(o.kpro_suberror_code || '-')}</div>`);
  if (o.engineer_memo_full) notes.push(`<div><span class="font-semibold ta-text-strong">Engineer Memo:</span> ${esc(o.engineer_memo_full)}</div>`);
  if (o.xpro_kelompok_status || o.status_xpro) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Status:</span> ${esc(o.xpro_kelompok_status || '-')} / ${esc(o.status_xpro || '-')}</div>`);
  if (isHsiOrder(o) && o.booking_date_xpro) notes.push(`<div><span class="font-semibold ta-text-strong">TANGGAL_MANJA:</span> ${fmtDate(o.booking_date_xpro)}</div>`);
  if (o.xpro_suberror) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Sub-Error:</span> ${esc(o.xpro_suberror)}</div>`);
  if (o.xpro_memo) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Memo:</span> ${esc(o.xpro_memo)}</div>`);
  if (o.xpro_comment) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Comment:</span> ${esc(o.xpro_comment)}</div>`);
  const sysInfo = getSystemStatusInfo(o);
  const manualSuperseded = isManualStatusSuperseded(o, sysInfo);
  const woList = Array.isArray(o.workorders) ? o.workorders : [];
  const woLatest = getLatestWoStatus(o);
  if (woList.length > 0) {
    notes.push(`<div class="pt-1.5 border-t ta-border"><div class="font-semibold ta-text-strong mb-1">Workorders (${woList.length}):</div><div class="space-y-1">${woList.map(w => renderWoItemHtml(w, o, woList.length)).join('')}</div></div>`);
  }
  const histList = timHistoryByScMap.get(sc) || [];
  if (histList.length > 0) {
    const timelineHtml = histList.map((h, i) => {
      const prev = i > 0 ? histList[i - 1] : null;
      const tName = resolveHistoryTeamName(h) || 'Tanpa Tim';
      const prevName = prev ? (resolveHistoryTeamName(prev) || 'Tanpa Tim') : '';
      const isCarryOver = Boolean(prev && prevName !== tName);
      const tglLabel = (() => {
        const d = new Date(String(h.tanggal).slice(0, 10) + 'T00:00:00');
        return isNaN(d) ? esc(h.tanggal) : d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
      })();
      const isLast = i === histList.length - 1;
      const stSnap = (isLast && resolveHistoryTeamName(h) === getOrderTeamName(o))
        ? getTeamAnalysisStatus(o)
        : (String(h.status_snapshot || 'OPEN').toUpperCase() === 'BELUM PI' ? 'OPEN' : String(h.status_snapshot || 'OPEN').toUpperCase());
      const dotColor = stSnap === 'PS' ? 'bg-[#13deb9]' : (stSnap === 'KENDALA' ? 'bg-[#ffae1f]' : (stSnap === 'OGP' ? 'bg-[#49beff]' : (stSnap === 'CANCELED' ? 'bg-slate-400' : 'bg-[#5d87ff]')));
      const metaParts = [];
      if (h.teknisi_nama) metaParts.push(esc(h.teknisi_nama));
      if (h.kendala_sub) metaParts.push(`<span class="text-[#d98a00] font-semibold">${esc(h.kendala_sub)}</span>`);
      if (h.keterangan) metaParts.push(`<span class="italic">"${esc(h.keterangan)}"</span>`);
      return `<div class="relative pl-4 pb-2 last:pb-0">
        ${!isLast ? '<span class="absolute left-[4.5px] top-2.5 bottom-0 w-px bg-slate-300 dark:bg-slate-600"></span>' : ''}
        <span class="absolute left-0 top-1.5 w-2.5 h-2.5 rounded-full ${dotColor} ring-2 ring-white dark:ring-[#1f2737]"></span>
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-mono text-[10px] font-bold ta-text-muted">${tglLabel}</span>
          <span class="font-bold ta-text-strong">${esc(tName)}</span>
          ${statusBadge(stSnap)}
          ${isCarryOver ? '<span class="px-1.5 py-0.2 rounded text-[9px] font-bold tile-amber text-[#d98a00]">Carry-Over</span>' : ''}
        </div>
        ${metaParts.length > 0 ? `<div class="text-[10px] ta-text-muted mt-0.5">${metaParts.join(' • ')}</div>` : ''}
      </div>`;
    }).join('');
    notes.push(`<div class="pt-1.5 border-t ta-border"><div class="font-semibold ta-text-strong mb-1.5 flex items-center gap-1.5"><i class="fa-solid fa-clock-rotate-left text-[#5d87ff] text-[10px]"></i>Riwayat Tim (${histList.length})</div><div>${timelineHtml}</div></div>`);
  }
  if (woLatest && woLatest.total > 1) {
    const cancelNote = woLatest.ignoredCanceled > 0 ? ` • ${woLatest.ignoredCanceled} CANCELED diabaikan` : '';
    notes.unshift(`<div><span class="font-semibold ta-text-strong">WO Acuan:</span> <span class="font-mono">${esc(woLatest.wo_number)}</span> → ${esc(woLatest.status)}${cancelNote}</div>`);
  }
  notes.unshift(`<div><span class="font-semibold ta-text-strong">Status File:</span> ${esc(sysInfo.status)} (${esc(sysInfo.source)})</div>`);
  if (manualSuperseded) {
    notes.push(`<div class="text-[#0fa98c]"><i class="fa-solid fa-circle-check mr-1"></i>Sudah terkonfirmasi oleh file ${esc(sysInfo.source)} (input manual lama digantikan).</div>`);
  }
  notesBox.innerHTML = notes.join('');
  notesBox.classList.toggle('hidden', notes.length === 0);

  drawerSyncGuard = true;
  try {
    const curManualSt = manualSuperseded ? '' : (o.status_manual || '');
    tsEditStatusManual.setValue(curManualSt, true);
    if (fpPsDateManual) {
      if (curManualSt === 'PS' && o.ps_date_manual) {
        fpPsDateManual.setDate(new Date(o.ps_date_manual), false);
        document.getElementById('btnClearPsDateManual')?.classList.remove('hidden');
      } else if (curManualSt === 'PS') {
        fpPsDateManual.setDate(new Date(), false);
        document.getElementById('btnClearPsDateManual')?.classList.remove('hidden');
      } else {
        fpPsDateManual.clear();
        document.getElementById('btnClearPsDateManual')?.classList.add('hidden');
      }
    }
    syncManualPsDateVisibility(curManualSt, false);

    tsEditCrm.setValue(o.effective_crm_type || '');
    document.getElementById('editOdp').value = o.odp_manual || o.odp_system || '';

    const mappedTeam = getOrderTeam(o);
    tsEditTim.setValue(mappedTeam ? mappedTeam.id : '', true);
    updateDrawerTeamWarning(mappedTeam ? mappedTeam.id : '');
    tsEditTeknisi.setValue(o.teknisi_id || '', true);

    tsEditKendalaSub.setValue(o.kendala_sub || '');
    updateKendalaCatBadge(o.kendala_sub || '');
    document.getElementById('editKeterangan').value = o.keterangan_manual || '';
    document.getElementById('editKendala').value = o.detail_kendala_manual || '';
  } finally {
    drawerSyncGuard = false;
  }

  const readOnly = currentUserRole !== 'admin';
  ['editOdp', 'editKeterangan', 'editKendala', 'editPsDateManual'].forEach(id => document.getElementById(id).disabled = readOnly);
  readOnly ? tsEditStatusManual.disable() : tsEditStatusManual.enable();
  readOnly ? tsEditCrm.disable() : tsEditCrm.enable();
  readOnly ? tsEditTim.disable() : tsEditTim.enable();
  readOnly ? tsEditTeknisi.disable() : tsEditTeknisi.enable();
  readOnly ? tsEditKendalaSub.disable() : tsEditKendalaSub.enable();

  document.getElementById('editDrawer').classList.remove('hidden');
}

function closeEditDrawer() { document.getElementById('editDrawer').classList.add('hidden'); }

async function saveManualUpdate() {
  const tekId = tsEditTeknisi.getValue() || null;
  const tekObj = allTeknisi.find(t => t.id === tekId);
  const timId = tsEditTim.getValue() || null;
  const timObj = allTeams.find(t => t.id === timId);
  const kendalaSub = tsEditKendalaSub.getValue() || null;
  const kendalaKat = getKendalaCategory(kendalaSub);
  const statusManual = tsEditStatusManual.getValue() || null;
  let psDateManual = null;
  if (statusManual === 'PS') {
    const picked = fpPsDateManual && fpPsDateManual.selectedDates[0];
    psDateManual = picked ? picked.toISOString() : new Date().toISOString();
  }

  const payload = {
    status_manual: statusManual,
    ps_date_manual: psDateManual,
    crm_order_type_manual: tsEditCrm.getValue() || null,
    odp_manual: document.getElementById('editOdp').value.trim() || null,
    tim_id: timId,
    tim_nama: timObj ? timObj.nama_tim : null,
    teknisi_id: tekId,
    teknisi_nama: tekObj ? tekObj.nama : null,
    kendala_kategori: kendalaKat,
    kendala_sub: kendalaSub,
    keterangan_manual: document.getElementById('editKeterangan').value.trim() || null,
    detail_kendala_manual: document.getElementById('editKendala').value.trim() || null
  };

  const idx = allOrders.findIndex(x => x.sc_normalized === activeEditSC);
  const baseOrder = idx !== -1 ? allOrders[idx] : { sc_normalized: activeEditSC };
  const nextEffCrm = payload.crm_order_type_manual || baseOrder.crm_order_type || '';
  const mergedOrder = Object.assign({}, baseOrder, payload, {
    effective_crm_type: nextEffCrm,
    product_name: isOrbitOrder(baseOrder) ? 'ORBIT' : baseOrder.product_name,
    odp_display: payload.odp_manual || baseOrder.odp_system || '',
    tim_display: payload.tim_nama || '',
    updated_at: new Date().toISOString()
  });
  mergedOrder.order_category = getOrderCategory(mergedOrder);
  const histEntry = buildTodayHistoryEntry(mergedOrder);

  const snap = snapshotFilters();
  Swal.fire({ title: 'Menyimpan...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    markLocalWrite_();
    await gasPost({ action: 'update_manual', sc_normalized: activeEditSC, payload, history_entry: histEntry });

    if (idx !== -1) {
      allOrders[idx] = mergedOrder;
    }
    upsertLocalTimHistory(histEntry);

    closeEditDrawer();
    restoreFilters(snap);
    updateSummaryAndTabCounts();
    renderTable();
    if (!document.getElementById('viewOverview').classList.contains('hidden')) renderOverviewAnalytics();
    if (!document.getElementById('viewTeamAnalysis').classList.contains('hidden')) renderTeamAnalysis();
    Swal.fire({ icon: 'success', title: 'Tersimpan', timer: 950, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Error', err.message, 'error');
  }
}

// ==================== NAVIGATION ====================
function switchView(view) {
  const views = {
    orders: 'viewOrders',
    teamAnalysis: 'viewTeamAnalysis',
    overview: 'viewOverview',
    teamRoster: 'viewTeamRoster',
    teknisi: 'viewTeknisi'
  };
  const navs = {
    orders: 'navOrders',
    teamAnalysis: 'navTeamAnalysis',
    overview: 'navOverview',
    teamRoster: 'navTeamRoster',
    teknisi: 'navTeknisi'
  };
  const titles = {
    orders: 'Monitoring Order',
    teamAnalysis: 'Analisa Tim',
    overview: 'Analytics',
    teamRoster: 'Tim & Roster',
    teknisi: 'Teknisi'
  };

  Object.entries(views).forEach(([k, id]) => document.getElementById(id)?.classList.toggle('hidden', k !== view));
  Object.entries(navs).forEach(([k, id]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.className = k === view
      ? 'nav-btn w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-semibold bg-[#5d87ff] text-white shadow-md shadow-[#5d87ff]/25 transition cursor-pointer'
      : 'nav-btn w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition cursor-pointer';
  });

  document.getElementById('pageTitle').textContent = titles[view] || 'KAWAL';
  toggleMobileSidebar(false);

  if (view === 'orders') { updateSummaryAndTabCounts(); renderTable(); }
  if (view === 'overview') setTimeout(() => renderOverviewAnalytics(), 60);
  if (view === 'teamAnalysis') setTimeout(() => renderTeamAnalysis(), 60);
  if (view === 'teamRoster') { renderRosterTable(); renderTeamMappingTable(); }
  if (view === 'teknisi') renderTeknisiTable();
}

// ==================== MASTER TEKNISI ====================
function renderTeknisiTable() {
  const isAdmin = currentUserRole === 'admin';
  const tbody = document.getElementById('teknisiTableBody');
  tbody.innerHTML = allTeknisi.map((t, i) => {
    const tim = getTeamByTeknisiId(t.id);
    const rel = allTeamMembers.find(m => m.teknisi_id === t.id);
    const timHtml = tim
      ? `<span class="px-2 py-0.5 rounded tile-blue text-[#5d87ff] text-[10px] font-bold">${esc(tim.nama_tim)}</span> <span class="text-[10px] ta-text-muted">${esc(rel?.peran || '')}</span>`
      : '<span class="ta-text-muted">—</span>';
    return `<tr class="ta-row transition-colors">
      <td class="py-2.5 px-4 text-center ta-text-muted font-mono tabular-nums">${i + 1}</td>
      <td class="py-2.5 px-4 font-mono ta-text-muted">${esc(t.nik || 'NULL')}</td>
      <td class="py-2.5 px-4 font-semibold ta-text-strong">${esc(t.nama)}</td>
      <td class="py-2.5 px-4">${timHtml}</td>
      <td class="py-2.5 px-4">
        <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${t.is_active ? 'bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30' : 'bg-slate-500/15 text-slate-500 border-slate-500/30'}">
          ${t.is_active ? 'AKTIF' : 'NONAKTIF'}
        </span>
      </td>
      ${isAdmin ? `<td class="py-2.5 px-4 text-right space-x-1">
        <button type="button" onclick="openTeknisiModal('${t.id}')" class="w-7 h-7 rounded-md border ta-border ta-subtle hover:bg-[#5d87ff] ta-text-muted hover:text-white inline-flex items-center justify-center transition"><i class="fa-solid fa-pen text-[10px]"></i></button>
        <button type="button" data-id="${t.id}" data-nama="${esc(t.nama)}" onclick="deleteTeknisi(this.dataset.id, this.dataset.nama)" class="w-7 h-7 rounded-md border ta-border ta-subtle hover:bg-[#fa896b] ta-text-muted hover:text-white inline-flex items-center justify-center transition"><i class="fa-solid fa-trash text-[10px]"></i></button>
      </td>` : ''}
    </tr>`;
  }).join('');
}

async function openTeknisiModal(editId = null) {
  const existing = editId ? allTeknisi.find(t => t.id === editId) : null;
  const { value: formValues } = await Swal.fire({
    title: existing ? 'Edit Teknisi' : 'Tambah Teknisi',
    html: `
      <div class="text-left space-y-3 mt-2">
        <div>
          <label class="block text-xs font-medium mb-1">NIK</label>
          <input id="swalNik" class="w-full px-3 py-2 text-sm ta-input rounded-lg" placeholder="16001983" value="${esc(existing?.nik || '')}">
        </div>
        <div>
          <label class="block text-xs font-medium mb-1">Nama Teknisi</label>
          <input id="swalNama" class="w-full px-3 py-2 text-sm ta-input rounded-lg" placeholder="NAMA LENGKAP" value="${esc(existing?.nama || '')}">
        </div>
      </div>
    `,
    focusConfirm: false, showCancelButton: true,
    confirmButtonText: 'Simpan', cancelButtonText: 'Batal',
    preConfirm: () => {
      const nama = document.getElementById('swalNama').value.trim().toUpperCase();
      if (!nama) return Swal.showValidationMessage('Nama teknisi wajib diisi');
      const nik = document.getElementById('swalNik').value.trim() || null;
      return { nik, nama, is_active: true };
    }
  });
  if (!formValues) return;
  try {
    const body = existing
      ? { action: 'update_teknisi', id: editId, payload: formValues }
      : { action: 'add_teknisi', payload: formValues };
    markLocalWrite_();
    await gasPost(body);
    await loadInitialData({ preserveView: true });
    Swal.fire({ icon: 'success', title: 'Tersimpan', timer: 1000, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Gagal', err.message, 'error');
  }
}

async function deleteTeknisi(id, nama) {
  const c = await Swal.fire({
    title: `Hapus ${nama}?`,
    text: 'Order historis tetap tersimpan.',
    icon: 'warning', showCancelButton: true,
    confirmButtonText: 'Ya, Hapus', cancelButtonText: 'Batal'
  });
  if (!c.isConfirmed) return;
  try {
    markLocalWrite_();
    await gasPost({ action: 'delete_teknisi', id });
    await loadInitialData({ preserveView: true });
    Swal.fire({ icon: 'success', title: 'Terhapus', timer: 1000, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Gagal', err.message, 'error');
  }
}


// =====================================================================
// KAWAL v40 — ENHANCEMENTS MODULE
// 1. Last Data Date (BIMA, KPRO, XPRO, FFG)
// 2. Pelurusan Jenis Transaksi (PDA, MO, DO sebelum CREATE)
// 3. VALSTART / STARTWORK -> OGP (tanpa notif Belum WORKFAIL)
// 4. Semua nama teknisi tampil di kolom Tim/Teknisi (support pairing harian)
// 5. Ringkasan Order & PS per Service Area (IndiHome, HSI, DATIN, TIF, Orbit, PDA, MO, DO, Lainnya) + Badge OGP
// 6. Pareto per Service Area (PSB IndiHome: CREATE non-PDA) dengan Jumlah + %
// 7. Tabel KPI Provisioning per SA (Dropdown STO/Workzone): TTI 3x24J, FFG, TTR FFG, PS/RE
// 8. Manual Upload FFG / TTR FFG via frontend (SheetJS) langsung ke Supabase
// =====================================================================

const KAWAL_SA_STO_MAP_V40 = {
  'SA PEKALONGAN': ['PKL', 'BTG', 'SBA', 'BDY'],
  'SA PEMALANG':   ['PML', 'RDD', 'CMA', 'KDW', 'KJE'],
  'SA TEGAL':      ['TEG', 'MGN', 'SLW', 'ADW', 'BLU'],
  'SA BREBES':     ['BRB', 'BMU', 'BKA', 'KTM', 'TTL'],
};

const KAWAL_SA_LIST_V40 = ['SA PEKALONGAN', 'SA PEMALANG', 'SA TEGAL', 'SA BREBES'];

const KAWAL_BUCKETS_V40 = ['INDIHOME', 'HSI', 'DATIN', 'TIF', 'ORBIT', 'PDA', 'MO', 'DO', 'LAINNYA'];

const KPI_TARGETS_V40 = {
  tti:    { target: 93.31, weight: 30.00 },
  ffg:    { target: 98.29, weight: 20.35 },
  ttrFfg: { target: 80.81, weight: 12.37 },
  psRe:   { target: 86.24, weight: 37.28 },
};

window.__kawalKpiFfg = window.__kawalKpiFfg || [];
window.__kawalKpiFfgnc = window.__kawalKpiFfgnc || [];
window.__kawalExpandedSa = window.__kawalExpandedSa || {};
window.__kawalSaParetoCharts = window.__kawalSaParetoCharts || {};

function resolveServiceAreaV40_(stoOrWz) {
  const s = String(stoOrWz || '').toUpperCase().trim();
  for (const [sa, stos] of Object.entries(KAWAL_SA_STO_MAP_V40)) {
    if (stos.includes(s)) return sa;
  }
  if (s.includes('PEKALONGAN')) return 'SA PEKALONGAN';
  if (s.includes('PEMALANG')) return 'SA PEMALANG';
  if (s.includes('TEGAL') || s.includes('SLAWI')) return 'SA TEGAL';
  if (s.includes('BREBES') || s.includes('WILSUS')) return 'SA BREBES';
  return 'LAINNYA';
}

function resolveJenisTransaksiV40_(sc, crmOrderType) {
  const scUp = String(sc || '').toUpperCase().trim();
  const crmUp = String(crmOrderType || '').toUpperCase().trim();
  if (/^PDA/i.test(scUp) || scUp.includes('PDA')) return 'Pindah Alamat';
  if (/^MO/i.test(scUp)) return 'Modifikasi';
  if (/^DO/i.test(scUp)) return 'Cabut/DO';
  if (crmUp === 'CREATE' || crmUp === 'NEW INSTALL') return 'Pasang Baru';
  return crmUp || 'Lainnya';
}

function getBucketV40_(order) {
  const sc = String(order.sc_normalized || order.sc_order_no || order.sc || '').toUpperCase().trim();
  const crm = String(order.crm_order_type || order.order_type || '').toUpperCase().trim();
  const prod = String(order.produk || order.product_name || order.paket || order.layanan || order.desc_wo || '').toUpperCase();

  if (/^PDA/.test(sc) || sc.includes('PDA') || crm.includes('MIGRATE') || crm === 'PDA') return 'PDA';
  if (/^MO/.test(sc) || crm === 'MODIFY' || crm === 'MO') return 'MO';
  if (/^DO/.test(sc) || crm === 'DISCONNECT' || crm === 'DO') return 'DO';
  if (prod.includes('ORBIT') || sc.includes('ORBIT')) return 'ORBIT';
  if (prod.includes('VULA') || prod.includes('BITSTREAM') || prod.includes('METRONEXIA') || /^TIF/.test(sc)) return 'TIF';
  if (prod.includes('ASTINET') || prod.includes('VPN') || prod.includes('METRO') || prod.includes('OLO') || prod.includes('DATIN')) return 'DATIN';
  if (prod.includes('HSI') || prod.includes('WIFI')) return 'HSI';
  if (crm === 'CREATE' || crm === 'NEW INSTALL' || /^AO/.test(sc)) return 'INDIHOME';
  return 'LAINNYA';
}

function isOrderPsV40_(order) {
  const st = String(order.status_kpro || order.status_wo || order.status || '').toUpperCase();
  return st.includes('COMPWORK') || st === 'PS' || st === 'COMPLETE' || st === 'COMPLETED';
}

function isOrderOgpV40_(order) {
  const st = String(order.status_kpro || order.status_wo || order.status || '').toUpperCase();
  return st.includes('VALSTART') || st.includes('STARTWORK') || st.includes('ACTIVATE') || st.includes('OGP');
}

function shouldSuppressBelumWorkfailV40_(order) {
  const st = String(order.status_kpro || order.status_wo || order.status || '').toUpperCase();
  return ['VALSTART', 'STARTWORK', 'ACTIVATE', 'COMPWORK', 'COMPLETE', 'COMPLETED'].some(k => st.includes(k));
}

function formatAllTeknisiV40_(order) {
  const tim = order.tim_nama || order.tim_id || '-';
  const rawNames = order.teknisi_nama_all || order.teknisi_nama || order.nama_teknisi || '';
  if (!rawNames) return tim;
  return `${tim} — ${rawNames}`;
}

function fmtDateShortV40_(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso).slice(0, 16);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function calcKpiMetric_(comply, total, target, weight) {
  const real = total > 0 ? (comply / total) * 100 : (target === 80.81 ? 100 : 0);
  const ach = target > 0 ? (real / target) * 100 : 0;
  const score = Math.min(weight, (real / target) * weight);
  return { comply, total, real, ach, score };
}

function getAllOrdersV40_() {
  return (typeof state !== 'undefined' && Array.isArray(state.orders)) ? state.orders :
         (typeof allOrders !== 'undefined' && Array.isArray(allOrders)) ? allOrders : [];
}

function updateLastDataDatesV40_(orders) {
  const list = orders || getAllOrdersV40_();
  let maxBima = null, maxKpro = null, maxXpro = null, maxFfg = null;
  for (const o of list) {
    const db = o.bima_date || o.date_created || o.status_date;
    const dk = o.kpro_date || o.updated_at || o.status_date;
    const dx = o.xpro_date || o.tgl_xpro;
    if (db && (!maxBima || db > maxBima)) maxBima = db;
    if (dk && (!maxKpro || dk > maxKpro)) maxKpro = dk;
    if (dx && (!maxXpro || dx > maxXpro)) maxXpro = dx;
  }
  for (const r of (window.__kawalKpiFfg || [])) {
    if (r.last_update && (!maxFfg || r.last_update > maxFfg)) maxFfg = r.last_update;
  }
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = fmtDateShortV40_(v); };
  setTxt('lastDateBima', maxBima);
  setTxt('lastDateKpro', maxKpro);
  setTxt('lastDateXpro', maxXpro);
  setTxt('lastDateFfg', maxFfg);
}

function renderSaSummaryMatrix_() {
  const tbody = document.getElementById('saSummaryMatrixBody');
  if (!tbody) return;
  const orders = getAllOrdersV40_();
  updateLastDataDatesV40_(orders);

  const matrix = {};
  for (const sa of KAWAL_SA_LIST_V40) {
    matrix[sa] = {};
    for (const b of KAWAL_BUCKETS_V40) matrix[sa][b] = { ord: 0, ps: 0, ogp: 0 };
  }

  for (const o of orders) {
    const sa = resolveServiceAreaV40_(o.sto || o.workzone || o.service_area);
    if (!matrix[sa]) continue;
    const b = getBucketV40_(o);
    matrix[sa][b].ord += 1;
    if (isOrderPsV40_(o)) matrix[sa][b].ps += 1;
    else if (isOrderOgpV40_(o)) matrix[sa][b].ogp += 1;
  }

  const grand = {};
  for (const b of KAWAL_BUCKETS_V40) grand[b] = { ord: 0, ps: 0, ogp: 0 };

  const rowsHtml = KAWAL_SA_LIST_V40.map(sa => {
    let rowOrd = 0, rowPs = 0, rowOgp = 0;
    const cells = KAWAL_BUCKETS_V40.map(b => {
      const c = matrix[sa][b];
      rowOrd += c.ord; rowPs += c.ps; rowOgp += c.ogp;
      grand[b].ord += c.ord; grand[b].ps += c.ps; grand[b].ogp += c.ogp;
      const ogpBadge = c.ogp > 0
        ? ` <span class="ml-0.5 px-1 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-semibold">OGP ${c.ogp}</span>`
        : '';
      return `
        <td class="px-2 py-1.5 text-center border-b border-r ta-border tabular-nums">${c.ord || '-'}</td>
        <td class="px-2 py-1.5 text-center border-b border-r ta-border tabular-nums whitespace-nowrap">${c.ps || 0}${ogpBadge}</td>
      `;
    }).join('');
    const totalOgpBadge = rowOgp > 0
      ? ` <span class="ml-0.5 px-1 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-semibold">OGP ${rowOgp}</span>`
      : '';
    return `
      <tr class="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
        <td class="sticky left-0 z-10 bg-white dark:bg-slate-900 px-3 py-1.5 font-semibold ta-text-strong border-b border-r ta-border whitespace-nowrap">${sa}</td>
        ${cells}
        <td class="px-2 py-1.5 text-center font-bold border-b border-r ta-border bg-blue-50/40 dark:bg-blue-900/10 tabular-nums">${rowOrd}</td>
        <td class="px-2 py-1.5 text-center font-bold border-b ta-border bg-blue-50/40 dark:bg-blue-900/10 tabular-nums whitespace-nowrap">${rowPs}${totalOgpBadge}</td>
      </tr>
    `;
  }).join('');

  let gOrd = 0, gPs = 0, gOgp = 0;
  const gCells = KAWAL_BUCKETS_V40.map(b => {
    const c = grand[b];
    gOrd += c.ord; gPs += c.ps; gOgp += c.ogp;
    const ogpBadge = c.ogp > 0
      ? ` <span class="ml-0.5 px-1 py-0.5 rounded bg-amber-200 text-amber-900 text-[9px] font-semibold">OGP ${c.ogp}</span>`
      : '';
    return `
      <td class="px-2 py-2 text-center font-bold border-r ta-border tabular-nums">${c.ord}</td>
      <td class="px-2 py-2 text-center font-bold border-r ta-border tabular-nums whitespace-nowrap">${c.ps}${ogpBadge}</td>
    `;
  }).join('');
  const gTotalOgp = gOgp > 0
    ? ` <span class="ml-0.5 px-1 py-0.5 rounded bg-amber-200 text-amber-900 text-[9px] font-semibold">OGP ${gOgp}</span>`
    : '';

  tbody.innerHTML = rowsHtml + `
    <tr class="bg-slate-100/80 dark:bg-slate-800/80 ta-text-strong">
      <td class="sticky left-0 z-10 bg-slate-100 dark:bg-slate-800 px-3 py-2 font-bold border-r ta-border whitespace-nowrap">TOTAL</td>
      ${gCells}
      <td class="px-2 py-2 text-center font-bold border-r ta-border bg-blue-100/60 dark:bg-blue-900/30 tabular-nums">${gOrd}</td>
      <td class="px-2 py-2 text-center font-bold bg-blue-100/60 dark:bg-blue-900/30 tabular-nums whitespace-nowrap">${gPs}${gTotalOgp}</td>
    </tr>
  `;
}

// =====================================================================
// UPLOAD MANUAL FFG / TTR FFG VIA FRONTEND (SheetJS -> Supabase)
// =====================================================================
function triggerFfgUpload_() {
  const input = document.getElementById('ffgExcelInput');
  if (input) { input.value = ''; input.click(); }
}

function getSupabaseClientV40_() {
  if (typeof sb !== 'undefined' && sb) return sb;
  if (typeof supabaseClient !== 'undefined' && supabaseClient) return supabaseClient;
  if (window.sb) return window.sb;
  return null;
}

function toIsoOrNullV40_(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    // Excel serial date
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

async function handleFfgExcelUpload(evt) {
  const file = evt.target && evt.target.files ? evt.target.files[0] : null;
  if (!file) return;
  if (typeof XLSX === 'undefined') {
    Swal.fire('Library belum siap', 'SheetJS (xlsx) gagal dimuat. Muat ulang halaman.', 'error');
    return;
  }

  Swal.fire({
    title: 'Membaca file Excel...',
    text: file.name,
    allowOutsideClick: false,
    didOpen: () => Swal.showLoading()
  });

  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });

    const ffgSheet = wb.SheetNames.find(n => n.toUpperCase().includes('TSEL-FFG') && !n.toUpperCase().includes('FFGNC'));
    const ffgncSheet = wb.SheetNames.find(n => n.toUpperCase().includes('TSEL-FFGNC'));

    if (!ffgSheet && !ffgncSheet) {
      throw new Error('Sheet TSEL-FFG atau TSEL-FFGNC tidak ditemukan di file ini.');
    }

    const ffgRows = ffgSheet
      ? XLSX.utils.sheet_to_json(wb.Sheets[ffgSheet], { defval: null })
          .filter(r => r.order_id)
          .map(r => ({
            order_id: String(r.order_id).trim(),
            org_1: r.org_1 || null,
            org_2: r.org_2 || null,
            org_3: r.org_3 || null,
            org_4: r.org_4 || null,
            sto: r.sto ? String(r.sto).toUpperCase().trim() : null,
            transaksi: r.transaksi || null,
            tgl_reg: toIsoOrNullV40_(r.tgl_reg),
            tgl_pi: toIsoOrNullV40_(r.tgl_pi),
            tgl_manja_awal: toIsoOrNullV40_(r.tgl_manja_awal),
            tgl_pc: toIsoOrNullV40_(r.tgl_pc),
            tgl_ps: toIsoOrNullV40_(r.tgl_ps),
            no_inet: r.no_inet ? String(r.no_inet) : null,
            kpi_durasi: r.kpi_durasi !== null && r.kpi_durasi !== '' ? Number(r.kpi_durasi) : null,
            kpi_start_tti: toIsoOrNullV40_(r.kpi_start_tti),
            kpi_start_tti_reff: r.kpi_start_tti_reff || null,
            periode_tti: r.periode_tti ? String(r.periode_tti) : null,
            last_update: toIsoOrNullV40_(r.last_update),
            f_tti: r.f_tti || null
          }))
      : [];

    const ffgncRows = ffgncSheet
      ? XLSX.utils.sheet_to_json(wb.Sheets[ffgncSheet], { defval: null })
          .filter(r => r.trouble_no)
          .map(r => ({
            trouble_no: String(r.trouble_no).trim(),
            order_id: r.order_id ? String(r.order_id).trim() : null,
            org_1: r.org_1 || null,
            org_2: r.org_2 || null,
            org_3: r.org_3 || null,
            org_4: r.org_4 || null,
            sto: r.sto ? String(r.sto).toUpperCase().trim() : null,
            umur_psb_ggn: r.umur_psb_ggn !== null && r.umur_psb_ggn !== '' ? Number(r.umur_psb_ggn) : null,
            trouble_opentime: toIsoOrNullV40_(r.trouble_opentime),
            date_close: toIsoOrNullV40_(r.date_close),
            ttr_open_tclose: r.ttr_open_tclose !== null && r.ttr_open_tclose !== '' ? Number(r.ttr_open_tclose) : null,
            ttr_first_assign_freeze: r.ttr_first_assign_freeze !== null && r.ttr_first_assign_freeze !== '' ? Number(r.ttr_first_assign_freeze) : null,
            trouble_headline: r.trouble_headline ? String(r.trouble_headline).slice(0, 1000) : null,
            jenis_ggn_baru: r.jenis_ggn_baru || null,
            actual_solution_code: r.actual_solution_code || null,
            actual_solution: r.actual_solution || null,
            is_gamas: Number(r.is_gamas || 0),
            flag_exclude: Number(r.flag_exclude || 0),
            ket_exclude: r.ket_exclude || null,
            flag_exclude_all: Number(r.flag_exclude_all || 0),
            f_ttr: r.f_ttr ? String(r.f_ttr).toUpperCase().trim() : null,
            periode_ttr: r.periode_ttr ? String(r.periode_ttr) : null,
            periode_tti: r.periode_tti ? String(r.periode_tti) : null,
            odc: r.odc || null,
            last_update: toIsoOrNullV40_(r.last_update)
          }))
      : [];

    const client = getSupabaseClientV40_();
    if (client) {
      // Upload bertahap per 250 baris
      for (let i = 0; i < ffgRows.length; i += 250) {
        const { error } = await client.from('kpi_ffg').upsert(ffgRows.slice(i, i + 250), { onConflict: 'order_id' });
        if (error) throw error;
      }
      for (let i = 0; i < ffgncRows.length; i += 250) {
        const { error } = await client.from('kpi_ffgnc').upsert(ffgncRows.slice(i, i + 250), { onConflict: 'trouble_no' });
        if (error) throw error;
      }
    }

    window.__kawalKpiFfg = ffgRows;
    window.__kawalKpiFfgnc = ffgncRows;
    renderKpiProvTableV40_();
    updateLastDataDatesV40_();

    Swal.fire({
      icon: 'success',
      title: 'Upload FFG & TTR FFG Berhasil',
      html: `TSEL-FFG: <b>${ffgRows.length}</b> baris<br>TSEL-FFGNC: <b>${ffgncRows.length}</b> baris`
    });
  } catch (err) {
    Swal.fire('Gagal Upload FFG', err.message || String(err), 'error');
  }
}

async function loadKpiFfgData_() {
  const client = getSupabaseClientV40_();
  if (client) {
    try {
      const [{ data: ffgData }, { data: ffgncData }] = await Promise.all([
        client.from('kpi_ffg').select('*').limit(5000),
        client.from('kpi_ffgnc').select('*').limit(2000)
      ]);
      if (Array.isArray(ffgData) && ffgData.length) window.__kawalKpiFfg = ffgData;
      if (Array.isArray(ffgncData) && ffgncData.length) window.__kawalKpiFfgnc = ffgncData;
    } catch (e) {
      console.warn('loadKpiFfgData_ fallback to memory:', e);
    }
  }
  renderKpiProvTableV40_();
  updateLastDataDatesV40_();
}

function toggleKpiSaV40_(sa) {
  window.__kawalExpandedSa[sa] = !window.__kawalExpandedSa[sa];
  renderKpiProvTableV40_();
}

function renderKpiProvTableV40_() {
  const tbody = document.getElementById('kpiProvTableBody');
  if (!tbody) return;
  const orders = getAllOrdersV40_();
  const ffg = window.__kawalKpiFfg || [];
  const ffgnc = window.__kawalKpiFfgnc || [];

  const rowsHtml = [];

  for (const sa of KAWAL_SA_LIST_V40) {
    const stos = KAWAL_SA_STO_MAP_V40[sa];
    const calcFor = (filterFn) => {
      const saOrders = orders.filter(filterFn);
      const createNonPda = saOrders.filter(o => {
        const sc = String(o.sc_normalized || o.sc || '').toUpperCase();
        const crm = String(o.crm_order_type || o.order_type || '').toUpperCase();
        return (crm === 'CREATE' || crm === 'NEW INSTALL') && !sc.includes('PDA');
      });
      const psOrders = createNonPda.filter(isOrderPsV40_);
      const ttiComply = psOrders.filter(o => Number(o.durasi_tti || o.kpi_durasi || 999) <= 72).length;

      const ffgSet = ffg.filter(filterFn);
      const ffgncSet = ffgnc.filter(r => filterFn(r) && Number(r.flag_exclude_all || 0) === 0);
      const ffgBadIds = new Set(ffgncSet.map(r => r.order_id).filter(Boolean));
      const ffgComply = Math.max(0, ffgSet.length - ffgBadIds.size);
      const ttrComply = ffgncSet.filter(r => String(r.f_ttr || '').toUpperCase() === 'TTR-COMP').length;

      const tti = calcKpiMetric_(ttiComply, psOrders.length, KPI_TARGETS_V40.tti.target, KPI_TARGETS_V40.tti.weight);
      const ffgM = calcKpiMetric_(ffgComply, ffgSet.length, KPI_TARGETS_V40.ffg.target, KPI_TARGETS_V40.ffg.weight);
      const ttrM = calcKpiMetric_(ttrComply, ffgncSet.length, KPI_TARGETS_V40.ttrFfg.target, KPI_TARGETS_V40.ttrFfg.weight);
      const psRe = calcKpiMetric_(psOrders.length, createNonPda.length, KPI_TARGETS_V40.psRe.target, KPI_TARGETS_V40.psRe.weight);
      const total = tti.score + ffgM.score + ttrM.score + psRe.score;
      return { tti, ffgM, ttrM, psRe, total };
    };

    const saStats = calcFor(r => resolveServiceAreaV40_(r.sto || r.workzone || r.org_3) === sa);
    const expanded = !!window.__kawalExpandedSa[sa];

    const cellGroup = (m) => `
      <td class="px-1.5 py-1.5 text-center border-b border-r ta-border tabular-nums">${m.comply}/${m.total}</td>
      <td class="px-1.5 py-1.5 text-center border-b border-r ta-border tabular-nums">${m.real.toFixed(2)}%</td>
      <td class="px-1.5 py-1.5 text-center border-b border-r ta-border tabular-nums">${m.ach.toFixed(1)}%</td>
      <td class="px-1.5 py-1.5 text-center border-b border-r ta-border font-semibold tabular-nums">${m.score.toFixed(2)}</td>
    `;

    rowsHtml.push(`
      <tr onclick="toggleKpiSaV40_('${sa}')" class="cursor-pointer bg-slate-50/70 dark:bg-slate-800/50 hover:bg-blue-50/50 dark:hover:bg-blue-900/20 font-semibold">
        <td class="px-3 py-2 border-b border-r ta-border whitespace-nowrap">
          <i class="fa-solid fa-chevron-${expanded ? 'down' : 'right'} text-[10px] mr-1.5 text-[#5d87ff]"></i>${sa}
        </td>
        ${cellGroup(saStats.tti)}
        ${cellGroup(saStats.ffgM)}
        ${cellGroup(saStats.ttrM)}
        ${cellGroup(saStats.psRe)}
        <td class="px-3 py-2 text-center border-b ta-border font-bold bg-blue-50/60 dark:bg-blue-900/20 text-[#5d87ff] tabular-nums">${saStats.total.toFixed(2)}</td>
      </tr>
    `);

    if (expanded) {
      for (const sto of stos) {
        const st = calcFor(r => String(r.sto || r.workzone || '').toUpperCase().trim() === sto);
        rowsHtml.push(`
          <tr class="text-[10.5px] ta-text-muted hover:bg-slate-50/40 dark:hover:bg-slate-800/20">
            <td class="pl-8 pr-3 py-1.5 border-b border-r ta-border whitespace-nowrap">${sto}</td>
            ${cellGroup(st.tti)}
            ${cellGroup(st.ffgM)}
            ${cellGroup(st.ttrM)}
            ${cellGroup(st.psRe)}
            <td class="px-3 py-1.5 text-center border-b ta-border font-semibold tabular-nums">${st.total.toFixed(2)}</td>
          </tr>
        `);
      }
    }
  }

  tbody.innerHTML = rowsHtml.join('');
}

// =====================================================================
// PARETO PER SERVICE AREA (PSB INDIHOME: CREATE non-PDA) — JUMLAH + %
// =====================================================================
function renderSaParetoSection_() {
  const grid = document.getElementById('saParetoGrid');
  if (!grid || typeof ApexCharts === 'undefined') return;
  const filterSa = (document.getElementById('paretoSaFilter') || {}).value || 'ALL';
  const targetSas = filterSa === 'ALL' ? KAWAL_SA_LIST_V40 : [filterSa];
  const orders = getAllOrdersV40_();

  grid.innerHTML = targetSas.map(sa => `
    <div class="rounded-lg border ta-border p-3 bg-white dark:bg-slate-900/40">
      <div class="text-xs font-bold ta-text-strong mb-2">${sa}</div>
      <div id="paretoChart_${sa.replace(/\s+/g, '_')}" class="w-full h-56"></div>
    </div>
  `).join('');

  for (const sa of targetSas) {
    const cid = `paretoChart_${sa.replace(/\s+/g, '_')}`;
    const el = document.getElementById(cid);
    if (!el) continue;

    const psbOrders = orders.filter(o => {
      if (resolveServiceAreaV40_(o.sto || o.workzone || o.service_area) !== sa) return false;
      const sc = String(o.sc_normalized || o.sc || '').toUpperCase();
      const crm = String(o.crm_order_type || o.order_type || '').toUpperCase();
      return (crm === 'CREATE' || crm === 'NEW INSTALL') && !sc.includes('PDA');
    });

    const total = psbOrders.length || 1;
    const counts = {};
    for (const o of psbOrders) {
      const k = (o.kendala_sub || o.error_code || o.status_kpro || o.status || 'LAINNYA').toString().trim();
      counts[k] = (counts[k] || 0) + 1;
    }
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const cats = sorted.map(x => x[0]);
    const vals = sorted.map(x => x[1]);

    if (window.__kawalSaParetoCharts[cid]) {
      try { window.__kawalSaParetoCharts[cid].destroy(); } catch (e) {}
    }

    const chart = new ApexCharts(el, {
      chart: { type: 'bar', height: 220, toolbar: { show: false } },
      series: [{ name: 'Order', data: vals }],
      xaxis: { categories: cats, labels: { style: { fontSize: '10px' } } },
      plotOptions: { bar: { borderRadius: 4, horizontal: false, dataLabels: { position: 'top' } } },
      dataLabels: {
        enabled: true,
        offsetY: -16,
        style: { fontSize: '10px', colors: ['#334155'] },
        formatter: (val) => `${val} (${((val / total) * 100).toFixed(1)}%)`
      },
      colors: ['#5d87ff']
    });
    chart.render();
    window.__kawalSaParetoCharts[cid] = chart;
  }
}

// Auto-init saat DOM siap
document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    try { renderSaSummaryMatrix_(); } catch (e) {}
    try { renderKpiProvTableV40_(); } catch (e) {}
    try { renderSaParetoSection_(); } catch (e) {}
  }, 1200);
});
