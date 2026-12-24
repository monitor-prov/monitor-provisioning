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
  const scKey = String(order.sc_normalized || order.sc || order.order_id || '').trim().toUpperCase();
  // Prefix SC adalah identitas transaksi yang lebih spesifik daripada CRM CREATE.
  if (scKey.includes('PDA')) return 'PDA';
  if (/^MO/.test(scKey)) return 'MO';
  if (/^DO/.test(scKey)) return 'DO';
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
  { group: 'KENDALA PELANGGAN', items: ['BATAL', 'PENDING', 'GANTI PAKET', 'DOUBLE INPUT', 'RNA'] },
  { group: 'KENDALA TEKNIS', items: ['ODP LOS/UNSPEC', 'ODP FULL'] },
  { group: 'KENDALA HOMEPASS', items: ['SALAH TAGGING/HOMEPASS', 'ODP JAUH', 'TIDAK ADA ODP', 'JALUR/TARIKAN'] },
  { group: 'KENDALA LAINYA', items: ['UNHANDLE', 'KENDALA CUACA', 'KENDALA IZIN', 'ANTREAN TIANG'] }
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

function renderTableSkeletonHtml(colCount, rowCount = 5) {
  const widths = ['w-3/4', 'w-5/6', 'w-2/3', 'w-4/5', 'w-1/2'];
  let rows = '';
  for (let r = 0; r < rowCount; r++) {
    let cells = '';
    for (let c = 0; c < colCount; c++) {
      const w = c === 0 ? 'w-5 mx-auto' : widths[(r + c) % widths.length];
      cells += `<td class="py-3.5 px-3"><span class="ta-skel ${w}"></span></td>`;
    }
    rows += `<tr>${cells}</tr>`;
  }
  return rows;
}

function renderTableEmptyHtml(colCount, title = 'Tidak ada data', subtitle = 'Ubah filter atau kata kunci pencarian untuk melihat hasil lainnya.', icon = 'fa-inbox') {
  return `<tr><td colspan="${colCount}" class="py-12 px-4 text-center">
    <div class="w-11 h-11 mx-auto rounded-2xl ta-subtle border ta-border flex items-center justify-center ta-text-muted mb-3">
      <i class="fa-solid ${icon} text-sm"></i>
    </div>
    <div class="text-xs font-bold ta-text-strong">${esc(title)}</div>
    ${subtitle ? `<div class="text-[11px] ta-text-muted mt-1 max-w-sm mx-auto">${esc(subtitle)}</div>` : ''}
  </td></tr>`;
}

function renderTableErrorHtml(colCount, message, retryExpr = '') {
  const retryBtn = retryExpr
    ? `<button type="button" onclick="${retryExpr}" class="mt-3 px-3.5 py-1.5 btn-secondary text-xs inline-flex items-center gap-1.5"><i class="fa-solid fa-rotate-right text-[10px]"></i><span>Coba Lagi</span></button>`
    : '';
  return `<tr><td colspan="${colCount}" class="py-12 px-4 text-center">
    <div class="w-11 h-11 mx-auto rounded-2xl tile-red text-[#fa896b] flex items-center justify-center mb-3">
      <i class="fa-solid fa-circle-exclamation text-sm"></i>
    </div>
    <div class="text-xs font-bold ta-text-strong">Gagal Memuat Data</div>
    <div class="text-[11px] text-rose-500 mt-1 max-w-md mx-auto">${esc(message || 'Terjadi kesalahan.')}</div>
    ${retryBtn}
  </td></tr>`;
}

function getChartThemeTokens() {
  const dark = isDarkMode();
  return {
    dark,
    gridColor: dark ? '#2a3950' : '#e5eaf2',
    foreColor: dark ? '#8494ac' : '#596579',
    textStrong: dark ? '#edf2fa' : '#172033',
    surface: dark ? '#172235' : '#ffffff'
  };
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
  const s = String(isoStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return isNaN(d) ? '' : toLocalYMD(d);
}

const FE_STATUS_MAP = {
  'COMPWORK': 'PS',
  'COMPLETE': 'PS',
  'STARTWORK': 'OPEN',
  'START_WORK': 'OPEN',
  'PI ULANG': 'OPEN',
  'PIULANG': 'OPEN',
  'REPI': 'OPEN',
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
  'ACT_COM': 'OGP',
  'REJECT_FCC': 'CANCELED',
  'CANCEL': 'CANCELED',
  'REVOKE': 'CANCELED',
  'FO_WFM': 'KENDALA',
  'FO_ASAP': 'KENDALA',
  'PI': 'OPEN',
  'FCC': 'BELUM PI',
  'PRE_PI': 'BELUM PI',
  'SURVEY_NEW_MANJA': 'BELUM PI',
  'UNSC': 'BELUM PI',
  'INPROGRESS_SC': 'BELUM PI'
};

const XPRO_TERMINAL_KELOMPOK = new Set(['PS', 'CANCEL', 'REVOKE', 'REJECT_FCC']);
const PRE_ACTIVATION_WO_DESCS = new Set([
  'ODP VALIDATION',
  'APPROVAL_ODP_VALIDATION',
  'FIELD VALIDATION'
]);

function isPreActivationWo(wo) {
  const desc = getCleanWoDescription(wo?.description).toUpperCase();
  return Boolean(desc && PRE_ACTIVATION_WO_DESCS.has(desc));
}

function isPlaceholderWapprWo(wo) {
  const rawSt = String(wo?.wo_status || wo?.raw_status || '').trim().toUpperCase();
  const desc = getCleanWoDescription(wo?.description);
  return rawSt === 'WAPPR' && !desc;
}

function isValidOperationalDate(isoStr) {
  if (!isoStr) return false;
  const d = new Date(isoStr);
  return !isNaN(d.getTime()) && d.getFullYear() >= 2000;
}

function toTimeMs(isoStr) {
  if (!isValidOperationalDate(isoStr)) return 0;
  return new Date(isoStr).getTime();
}

function normalizeWoStatus(rawSt) {
  const u = String(rawSt || '').trim().toUpperCase();
  if (!u || u === '-') return '';
  if (['VALSTART', 'INPROGRESS', 'IN_PROGRESS'].includes(u)) return 'OGP';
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

function compareWoAsc(a, b) {
  return compareWoDesc(b, a);
}

// Aturan Terpadu Multi-WO BIMA (selaras BIMA x KPRO x XPRO x Enterprise):
// 1. Abaikan CANCLWORK (CANCELED) selama masih ada WO non-canceled.
// 2. Abaikan WO pra-aktivasi (ODP Validation / Approval_ODP_Validation / Field Validation) selama ada WO lain.
// 3. Abaikan WO induk placeholder WAPPR (tanpa deskripsi) selama ada WO eksekusi lain (mis. WMS COMPLETE + WAPPR).
// 4. Abaikan COMPLETE bila masih ada task aktif non-COMPLETE (mis. ASTINET Review Order COMPLETE + STARTWORK).
// 5. Dari kandidat tersisa, pilih Nomor WO terbesar sebagai penentu WO Acuan.
function getLatestWoStatus(order) {
  const wos = Array.isArray(order?.workorders) ? order.workorders : [];
  if (wos.length === 0) return null;

  const parsed = wos
    .map(w => ({
      wo_number: w?.wo_number || '',
      description: getCleanWoDescription(w?.description),
      raw_status: String(w?.wo_status || '').trim().toUpperCase(),
      norm_status: normalizeWoStatus(w?.wo_status),
      isPreAct: isPreActivationWo(w),
      isPlaceholderWappr: isPlaceholderWapprWo(w)
    }))
    .filter(w => w.norm_status);

  if (!parsed.length) return null;

  const nonCanceled = parsed.filter(w => w.norm_status !== 'CANCELED');
  let pool = nonCanceled.length > 0 ? nonCanceled : parsed;

  let ignoredPreAct = 0;
  const nonPreAct = pool.filter(w => !w.isPreAct);
  if (nonPreAct.length > 0) {
    ignoredPreAct = pool.length - nonPreAct.length;
    pool = nonPreAct;
  }

  let ignoredPlaceholder = 0;
  const nonPlaceholder = pool.filter(w => !w.isPlaceholderWappr);
  if (nonPlaceholder.length > 0) {
    ignoredPlaceholder = pool.length - nonPlaceholder.length;
    pool = nonPlaceholder;
  }

  const nonComplete = pool.filter(w => w.raw_status !== 'COMPLETE');
  if (nonComplete.length > 0) {
    pool = nonComplete;
  }

  if (pool.length > 1) pool.sort(compareWoDesc);

  const winner = pool[0];
  return {
    status: winner.norm_status,
    wo_number: winner.wo_number,
    raw_status: winner.raw_status,
    description: winner.description,
    total: wos.length,
    ignoredCanceled: nonCanceled.length > 0 ? (parsed.length - nonCanceled.length) : 0,
    ignoredPreAct,
    ignoredPlaceholder,
    hasPreAct: parsed.some(w => w.isPreAct),
    hasPlaceholderWappr: parsed.some(w => w.isPlaceholderWappr)
  };
}

// Resolusi Status Sistem: BIMA sebagai sumber utama; KPRO & XPRO sebagai pendukung & penentu status terminal.
function getSystemStatusInfo(order) {
  const woLatest = getLatestWoStatus(order);
  const bimaStatus = (woLatest && woLatest.total > 1)
    ? woLatest.status
    : (order.status_date && order.status_mapped ? order.status_mapped : (woLatest ? woLatest.status : (order.status_mapped || 'OPEN')));
  const bimaMs = toTimeMs(order.status_date);

  const xproRaw = String(order.status_xpro || '').trim().toUpperCase();
  const xproKelompok = String(order.xpro_kelompok_status || '').trim().toUpperCase();
  const xproKelompokMapped = xproKelompok ? (FE_XPRO_KELOMPOK_MAP[xproKelompok] || '') : '';
  const xproRawMapped = xproRaw ? (FE_STATUS_MAP[xproRaw] || xproRaw) : '';
  // Prioritaskan KELOMPOK_STATUS XPRO jika sudah terminal (PS / CANCEL / REVOKE / REJECT_FCC)
  // agar tidak tertimpa STATUS_BIMA XPRO yang sering tertinggal di WORKFAIL/STARTWORK.
  const xproMapped = XPRO_TERMINAL_KELOMPOK.has(xproKelompok)
    ? xproKelompokMapped
    : (xproRawMapped || xproKelompokMapped);
  const xproIsPs = xproMapped === 'PS' || xproKelompok === 'PS' || (!xproMapped && !xproKelompok && isValidOperationalDate(order.ps_date_xpro));
  const xproIsCanceled = xproMapped === 'CANCELED' || xproKelompok === 'CANCEL' || xproKelompok === 'REVOKE' || xproKelompok === 'REJECT_FCC';
  const xproMs = toTimeMs(order.last_updated_xpro || order.ps_date_xpro);

  const kproRaw = String(order.status_kpro || '').trim().toUpperCase();
  const kproMapped = kproRaw ? (['VALSTART', 'INPROGRESS', 'IN_PROGRESS'].includes(kproRaw) ? 'OGP' : (FE_STATUS_MAP[kproRaw] || kproRaw)) : '';
  const kproIsPs = kproMapped === 'PS' || (!kproMapped && isValidOperationalDate(order.ps_date_kpro));
  const kproIsCanceled = kproMapped === 'CANCELED';
  const kproMs = toTimeMs(order.status_date_kpro || order.ps_date_kpro);

  const kproStrictlyNewer = Boolean(kproMapped && (!bimaMs || kproMs > bimaMs));
  const xproStrictlyNewer = Boolean(xproMapped && (!bimaMs || xproMs > bimaMs));

  // 1. Jika BIMA belum memiliki status_date, gunakan BIMA bila sudah PS lalu pendukung KPRO/XPRO
  if (!isValidOperationalDate(order.status_date)) {
    if (bimaStatus === 'PS') return { status: 'PS', source: 'BIMA' };
    if (kproIsPs && (!xproIsPs || kproMs >= xproMs)) return { status: 'PS', source: 'KPRO' };
    if (xproIsPs) return { status: 'PS', source: 'XPRO' };
    if (kproMapped && kproMs >= xproMs) return { status: kproMapped, source: 'KPRO' };
    if (xproMapped) return { status: xproMapped, source: 'XPRO' };
    return { status: bimaStatus, source: 'BIMA' };
  }

  // 2. BIMA utama untuk PS (KPRO/XPRO hanya menimpa jika punya update non-PS yang secara ketat lebih baru)
  if (bimaStatus === 'PS') {
    const kproReopened = kproStrictlyNewer && !kproIsPs;
    const xproReopened = xproStrictlyNewer && !xproIsPs;
    if (kproReopened && (!xproReopened || kproMs >= xproMs)) return { status: kproMapped, source: 'KPRO' };
    if (xproReopened) return { status: xproMapped, source: 'XPRO' };
    return { status: 'PS', source: 'BIMA' };
  }

  // 3. Pendukung KPRO/XPRO sudah PS saat upload BIMA tertunda (kecuali BIMA punya update non-PS lebih baru)
  const kproSupportPs = kproIsPs && (!kproMs || kproMs >= bimaMs);
  const xproSupportPs = xproIsPs && (!xproMs || xproMs >= bimaMs);
  if (kproSupportPs && (!xproSupportPs || kproMs >= xproMs)) return { status: 'PS', source: 'KPRO' };
  if (xproSupportPs) return { status: 'PS', source: 'XPRO' };

  // 4. BIMA utama untuk CANCELED, lalu pendukung KPRO/XPRO
  if (bimaStatus === 'CANCELED') {
    if (kproStrictlyNewer && !kproIsCanceled && (!xproStrictlyNewer || kproMs >= xproMs)) return { status: kproMapped, source: 'KPRO' };
    if (xproStrictlyNewer && !xproIsCanceled) return { status: xproMapped, source: 'XPRO' };
    return { status: 'CANCELED', source: 'BIMA' };
  }
  if (xproIsCanceled && (!xproMs || xproMs >= bimaMs) && (!kproIsCanceled || xproMs >= kproMs)) return { status: 'CANCELED', source: 'XPRO' };
  if (kproIsCanceled && (!kproMs || kproMs >= bimaMs)) return { status: 'CANCELED', source: 'KPRO' };

  // 5. Status non-terminal: BIMA tetap utama; KPRO/XPRO hanya menggantikan jika timestamp-nya lebih baru
  if (kproStrictlyNewer && (!xproStrictlyNewer || kproMs >= xproMs)) return { status: kproMapped, source: 'KPRO' };
  if (xproStrictlyNewer) return { status: xproMapped, source: 'XPRO' };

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

// Point 5: Booking Date HSI eksklusif memprioritaskan TANGGAL_MANJA (booking_date_xpro) yang valid (>= tahun 2000)
function getEffectiveBookingDate(order) {
  if (isHsiOrder(order)) {
    const candidates = [order.booking_date_xpro, order.effective_booking_date, order.booking_date];
    return candidates.find(isValidOperationalDate) || null;
  }
  const candidates = [order.booking_date, order.effective_booking_date];
  return candidates.find(isValidOperationalDate) || null;
}

function getEffectivePsDate(order) {
  // Prioritas Tanggal PS:
  // - Jika KPRO resmi sudah COMPWORK, utamakan tanggal PS KPRO (mencegah polusi tanggal ODP Validation COMPLETE di orders.status_date)
  // - Jika XPRO resmi PS dan BIMA masih menyimpan tanggal placeholder WAPPR yang lebih lama, utamakan tanggal PS XPRO
  const effInfo = getEffectiveStatusInfo(order);
  if (effInfo.status !== 'PS') return null;

  if (effInfo.source === 'Manual') {
    return [order.ps_date_manual, order.updated_at, order.status_date, order.ps_date].find(isValidOperationalDate) || null;
  }

  const kproSt = String(order.status_kpro || '').trim().toUpperCase();
  const kproPsDate = (kproSt === 'COMPWORK')
    ? ([order.status_date_kpro, order.ps_date_kpro].find(isValidOperationalDate) || null)
    : ([order.ps_date_kpro, order.status_date_kpro].find(isValidOperationalDate) || null);

  if (kproSt === 'COMPWORK' && kproPsDate) {
    return kproPsDate;
  }

  if (effInfo.source === 'BIMA') {
    const bimaDate = [order.status_date, order.ps_date].find(isValidOperationalDate) || null;
    const xproKlmpk = String(order.xpro_kelompok_status || '').trim().toUpperCase();
    const xproPsDate = (xproKlmpk === 'PS')
      ? ([order.ps_date_xpro, order.last_updated_xpro].find(isValidOperationalDate) || null)
      : null;
    if (xproPsDate && bimaDate) {
      const woLatest = getLatestWoStatus(order);
      const rawSt = String(order.raw_status || '').trim().toUpperCase();
      if ((woLatest?.hasPlaceholderWappr || rawSt === 'WAPPR') && toTimeMs(xproPsDate) > toTimeMs(bimaDate)) {
        return xproPsDate;
      }
    }
    return bimaDate || kproPsDate || xproPsDate || [order.ps_date_xpro, order.last_updated_xpro].find(isValidOperationalDate) || null;
  }
  if (effInfo.source === 'KPRO') {
    return kproPsDate || [order.status_date, order.ps_date].find(isValidOperationalDate) || null;
  }
  if (effInfo.source === 'XPRO') {
    return [order.ps_date_xpro, order.last_updated_xpro, order.status_date, order.ps_date].find(isValidOperationalDate) || null;
  }
  return [order.status_date, order.ps_date, order.status_date_kpro, order.ps_date_kpro, order.ps_date_xpro, order.ps_date_manual].find(isValidOperationalDate) || null;
}

function getEffectiveStatusDate(order) {
  const candidates = [order.status_date, order.last_updated_xpro, order.status_date_kpro].filter(isValidOperationalDate);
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
  if (typeof shouldSuppressBelumWorkfailV40 === 'function' && shouldSuppressBelumWorkfailV40(order)) return false;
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
let currentUserSA = null;
let currentUserProfile = null;
let lastLoginPasswordAttempt = '';
let allManagedUsers = [];
let activeEditUserId = null;
let realtimeChannel = null;
let presenceChannel = null;
let onlineUsersList = [];

function isAdminUser() { return currentUserRole === 'admin'; }
function isServiceAreaUser() { return currentUserRole === 'service_area' && Boolean(currentUserSA); }
function isViewerUser() { return currentUserRole === 'viewer'; }
function canManageData() { return isAdminUser() || isServiceAreaUser(); }
function canDownloadData() { return !isViewerUser(); }
function canManageOrder(order) {
  if (!order) return false;
  if (isAdminUser()) return true;
  if (isServiceAreaUser()) return getOrderSA(order) === currentUserSA;
  return false;
}
function getTeknisiSA(tek) {
  if (!tek) return '';
  if (tek.service_area) return normalizeSAName(tek.service_area);
  const home = getTeamByTeknisiId(tek.id);
  return home ? normalizeSAName(home.homebase_sa) : '';
}
function getScopedOrders() {
  return isServiceAreaUser() ? allOrders.filter(o => getOrderSA(o) === currentUserSA) : allOrders;
}
function getScopedTeams() {
  return isServiceAreaUser() ? allTeams.filter(t => normalizeSAName(t.homebase_sa) === currentUserSA) : allTeams;
}
function getScopedTeknisi() {
  return isServiceAreaUser() ? allTeknisi.filter(t => getTeknisiSA(t) === currentUserSA) : allTeknisi;
}

function applyRoleAccessUI() {
  document.querySelectorAll('.admin-only, .admin-strict-only').forEach(el => {
    el.classList.toggle('hidden', !isAdminUser());
  });
  document.querySelectorAll('.can-manage').forEach(el => {
    el.classList.toggle('hidden', !canManageData());
  });
  document.querySelectorAll('.can-download').forEach(el => {
    el.classList.toggle('hidden', !canDownloadData());
  });

  const scopePill = document.getElementById('userScopePill');
  if (scopePill) {
    if (isServiceAreaUser()) {
      scopePill.textContent = currentUserSA;
      scopePill.classList.remove('hidden');
    } else if (isViewerUser()) {
      scopePill.textContent = 'VIEWER • READ-ONLY';
      scopePill.classList.remove('hidden');
    } else {
      scopePill.classList.add('hidden');
    }
  }

  const prevSup = suppressFilterEvents;
  suppressFilterEvents = true;
  try {
    [tsSA, tsTaSA, tsRosterSA, tsMapSA].forEach(ts => {
      if (!ts) return;
      if (isServiceAreaUser()) {
        ts.setValue([currentUserSA], true);
        ts.disable();
      } else {
        ts.enable();
      }
    });
  } finally {
    suppressFilterEvents = prevSup;
  }
}

let allOrders = [];
let allTeknisi = [];
let allTeams = [];
let allTeamMembers = [];
let todayRoster = [];        // Roster untuk hari berjalan (dipakai Analisa Tim & badge Monitoring)
let allRosterHistory = [];   // Histori roster_harian (180 hari terakhir) untuk evaluasi lintas tanggal
let allTimHistory = [];      // Histori penugasan tim per (tanggal, sc_normalized)
let rosterDraftMap = {};     // teknisi_id -> { tim_id, status_hadir, catatan } untuk tab Roster Harian
let rosterTeamChangeDrafts = {}; // perubahan tim operasional per tanggal, dicatat setelah roster berhasil disimpan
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
let rosterHistoryByDateMap = new Map();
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
  onSearchInputChanged('tekSearch', 'btnClearTekSearch');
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
  } else if (inputId === 'tekSearch') {
    onSearchInputChanged('tekSearch', 'btnClearTekSearch');
    renderTeknisiTable();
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

function rebuildRosterHistoryCache() {
  rosterHistoryByDateMap = new Map();
  (allRosterHistory || []).forEach(r => {
    if (!r || !r.tanggal || !r.teknisi_id) return;
    const tgl = String(r.tanggal).slice(0, 10);
    if (!rosterHistoryByDateMap.has(tgl)) rosterHistoryByDateMap.set(tgl, []);
    rosterHistoryByDateMap.get(tgl).push({ ...r, tanggal: tgl });
  });
  const todayKey = getTodayYMD();
  if (rosterHistoryByDateMap.has(todayKey)) {
    todayRoster = rosterHistoryByDateMap.get(todayKey);
  }
  rebuildTodayRosterCache();
}

function upsertLocalRosterForDate(dateStr, rows) {
  if (!dateStr) return;
  const tgl = String(dateStr).slice(0, 10);
  allRosterHistory = (allRosterHistory || []).filter(r => String(r.tanggal || '').slice(0, 10) !== tgl);
  (rows || []).forEach(r => {
    if (!r || !r.teknisi_id) return;
    allRosterHistory.push({ ...r, tanggal: tgl });
  });
  if (tgl === getTodayYMD()) {
    todayRoster = (rows || []).map(r => ({ ...r, tanggal: tgl }));
  }
  rebuildRosterHistoryCache();
}

function getTeamManDaysInRange(timId, startYMD, endYMD) {
  let manDays = 0;
  let activeDays = 0;
  let recordedDates = 0;
  rosterHistoryByDateMap.forEach((dateRows, tgl) => {
    if (startYMD && tgl < startYMD) return;
    if (endYMD && tgl > endYMD) return;
    recordedDates++;
    const st = computeTeamRosterStatus(timId, dateRows);
    if (st.present > 0) {
      manDays += st.present;
      activeDays++;
    }
  });
  return { manDays, activeDays, recordedDates };
}

function getPresentTechniciansForTeamOnDate(timId, dateYMD, fallbackTekId = null) {
  const activeTeks = allTeknisi.filter(t => t.is_active !== false);
  const tekById = new Map(activeTeks.map(t => [t.id, t]));
  const dateRows = rosterHistoryByDateMap.get(dateYMD) || [];
  const rosterByTek = new Map(dateRows.map(r => [r.teknisi_id, r]));

  if (!timId) {
    if (fallbackTekId && tekById.has(fallbackTekId)) return [tekById.get(fallbackTekId)];
    return [];
  }

  const effectiveMembers = activeTeks.filter(t => {
    const rec = rosterByTek.get(t.id);
    const home = getTeamByTeknisiId(t.id);
    const effTeamId = rec?.tim_id || home?.id || null;
    return effTeamId === timId;
  });

  if (dateRows.length > 0) {
    let recordedOnTeam = 0;
    const present = [];
    effectiveMembers.forEach(t => {
      const rec = rosterByTek.get(t.id);
      if (rec) {
        recordedOnTeam++;
        if (PRESENT_STATUSES.has(normalizeRosterStatus(rec.status_hadir))) {
          present.push(t);
        }
      }
    });
    if (present.length > 0) return present;
    if (recordedOnTeam > 0) {
      if (fallbackTekId && tekById.has(fallbackTekId)) return [tekById.get(fallbackTekId)];
      return effectiveMembers;
    }
  }

  if (effectiveMembers.length > 0) return effectiveMembers;
  if (fallbackTekId && tekById.has(fallbackTekId)) return [tekById.get(fallbackTekId)];
  return [];
}

// Ringkasan kehadiran & perbantuan anggota home team pada rentang tanggal [startYMD, endYMD]
function getTeamPeriodRosterInfo(timId, startYMD, endYMD) {
  const md = getTeamManDaysInRange(timId, startYMD, endYMD);
  const homeMembers = getTeamMembersList(timId).filter(m => m.is_active !== false);
  const homeIds = new Set(homeMembers.map(m => m.teknisi_id));
  const bantuOut = new Map(); // targetTeamName -> days

  rosterHistoryByDateMap.forEach((dateRows, tgl) => {
    if (startYMD && tgl < startYMD) return;
    if (endYMD && tgl > endYMD) return;
    dateRows.forEach(rec => {
      if (!homeIds.has(rec.teknisi_id)) return;
      if (!PRESENT_STATUSES.has(normalizeRosterStatus(rec.status_hadir))) return;
      if (rec.tim_id && rec.tim_id !== timId) {
        const target = teamByIdMap.get(rec.tim_id);
        const tName = target ? target.nama_tim : 'Tim Lain';
        bantuOut.set(tName, (bantuOut.get(tName) || 0) + 1);
      }
    });
  });

  return {
    manDays: md.manDays,
    activeDays: md.activeDays,
    recordedDates: md.recordedDates,
    homeCount: homeMembers.length,
    bantuOut
  };
}

// Hitung porsi bobot PS yang diperoleh anggota home team saat membantu tim lain pada periode terpilih
function computeTeamAssistBobotMap(orders, start, end, selSAs, selCat) {
  const assistMap = new Map(); // homeTeamId -> { bobot, psCount, byTarget: Map<targetTeamName, { bobot, ps }> }
  const todayKey = getTodayYMD();
  const inRange = (isoStr) => {
    if (!start || !end) return true;
    if (!isoStr) return false;
    const d = new Date(isoStr);
    return !isNaN(d) && d >= start && d <= end;
  };

  (orders || []).forEach(o => {
    if (selSAs.length > 0 && !selSAs.includes(getOrderSA(o))) return;
    const curSt = getTeamAnalysisStatus(o);
    if (curSt !== 'PS') return;
    if (!inRange(getEffectivePsDate(o) || o.date_created)) return;
    const cat = getOrderCategory(o);
    if (selCat !== 'ALL' && cat !== selCat) return;

    const curTeam = getOrderTeam(o);
    if (!curTeam) return;
    const psIso = getEffectivePsDate(o) || o.date_created || o.updated_at;
    const psYMD = isoToLocalYMD(psIso) || todayKey;
    const execTechs = getPresentTechniciansForTeamOnDate(curTeam.id, psYMD, o.teknisi_id);
    if (!execTechs.length) return;

    const share = getOrderWeight(o) / execTechs.length;
    execTechs.forEach(tek => {
      const home = getTeamByTeknisiId(tek.id);
      if (!home || home.id === curTeam.id) return;
      if (!assistMap.has(home.id)) {
        assistMap.set(home.id, { bobot: 0, psCount: 0, byTarget: new Map() });
      }
      const entry = assistMap.get(home.id);
      entry.bobot += share;
      entry.psCount += 1;
      const tName = curTeam.nama_tim || 'Tim Lain';
      if (!entry.byTarget.has(tName)) entry.byTarget.set(tName, { bobot: 0, ps: 0 });
      const tgt = entry.byTarget.get(tName);
      tgt.bobot += share;
      tgt.ps += 1;
    });
  });

  assistMap.forEach(v => {
    v.bobot = Math.round(v.bobot * 100) / 100;
    v.byTarget.forEach(t => { t.bobot = Math.round(t.bobot * 100) / 100; });
  });
  return assistMap;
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
  const effInfo = getEffectiveStatusInfo(orderObj);
  let tanggal = getTodayYMD();
  if (effInfo.status === 'PS' && effInfo.source !== 'Manual') {
    tanggal = isoToLocalYMD(getEffectivePsDate(orderObj)) || tanggal;
  } else if ((effInfo.status === 'KENDALA' || effInfo.status === 'CANCELED') && effInfo.source !== 'Manual') {
    tanggal = isoToLocalYMD(getEffectiveStatusDate(orderObj)) || tanggal;
  }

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
let taViewMode = 'team'; // 'team' | 'teknisi'
let taCategory = 'ALL';
let taSortCol = 'bobot';
let taSortDir = 'desc';
let taTekSortCol = 'bobot';
let taTekSortDir = 'desc';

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
let chartSaBar = null, chartStatusDonut = null, chartErrorCodePareto = null, chartSubErrorPareto = null, chartTeamBar = null, chartPsReDaily = null;

// ==================== TEAM & ROSTER HELPERS (O(1) CACHED) ====================
function getTeamMembersList(timId) {
  return teamMembersMap.get(timId) || [];
}

function getEffectiveTeamMembersList(timId, rosterSource = todayRoster) {
  const rosterByTek = new Map((rosterSource || []).map(r => [r.teknisi_id, r]));
  return allTeknisi.filter(t => t.is_active !== false).filter(t => {
    const rec = rosterByTek.get(t.id);
    const home = getTeamByTeknisiId(t.id);
    const teamId = rec?.tim_id || home?.id || null;
    return teamId === timId;
  }).map(t => ({ ...t, peran: getTeamMembersList(getTeamByTeknisiId(t.id)?.id).find(m => m.teknisi_id === t.id)?.peran || 'ANGGOTA' }));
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
    const daily = (todayRoster || []).find(r => r.teknisi_id === order.teknisi_id);
    if (daily?.tim_id && teamByIdMap.has(daily.tim_id)) return teamByIdMap.get(daily.tim_id);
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
  const rosterByTek = new Map();
  (rosterSource || []).forEach(r => rosterByTek.set(r.teknisi_id, r));
  // Roster tanggal terpilih menentukan tim operasional. Jika tidak ada override,
  // teknisi tetap berada pada home team dari master_tim/tim_anggota.
  const members = allTeknisi.filter(t => t.is_active !== false).filter(t => {
    const rec = rosterByTek.get(t.id);
    const home = getTeamByTeknisiId(t.id);
    const effectiveTeamId = rec?.tim_id || home?.id || null;
    return effectiveTeamId === timId;
  });
  let recordedCount = 0;
  let presentCount = 0;
  members.forEach(m => {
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
  if (presentCount >= 2) return { code: 'FULL', label: `FULL (${presentCount})`, present: presentCount, total: Math.max(totalMapped, presentCount) };
  if (totalMapped <= 1) return { code: 'SOLO', label: 'SOLO (1)', present: 1, total: 1 };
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
  setTimeout(() => window.dispatchEvent(new Event('resize')), 240);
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
  if (!canManageData()) return;
  if (pendingOgpScs.has(sc)) return;

  const idx = allOrders.findIndex(x => x.sc_normalized === sc);
  if (idx === -1) return;

  const prevOrder = Object.assign({}, allOrders[idx]);
  if (!canManageOrder(prevOrder)) return;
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
  if (cf.type === 'ta_status') return `Analisa Tim${cf.periodLabel ? ' (' + cf.periodLabel + ')' : ''}${cf.value ? ' • ' + cf.value : ''}`;
  return '';
}

function setTabUiOnly(cat) {
  currentCategory = cat;
  document.querySelectorAll('.cat-tab').forEach(btn => {
    const active = btn.dataset.cat === cat;
    btn.className = active
      ? 'cat-tab px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#5d87ff] text-white shadow-sm transition'
      : 'cat-tab px-3 py-1.5 rounded-lg text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition';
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
    [tsYear, tsMonth, tsWz, tsTim, tsStatus, tsSlaPriority, tsKendalaFilter, tsProduct].forEach(ts => ts && ts.clear(true));
    if (tsSA) {
      if (isServiceAreaUser()) tsSA.setValue([currentUserSA], true);
      else tsSA.clear(true);
    }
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
      closeUserModal();
      closeSaSummaryModal();
      closeParetoDetailModal();
      closePsReDailyModal();
      closeKpiDetailModal();
      closeOnlineUsersDropdown();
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
      { value: 'OGP', text: 'OGP' },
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
    box.querySelector('span').textContent = 'Tim tercatat absen hari ini.';
    box.classList.remove('hidden');
  } else if (st.code === 'SOLO' && st.total >= 2) {
    box.querySelector('span').textContent = `Hadir 1 dari ${st.total} teknisi (Solo).`;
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
function showLoginError(message) {
  const box = document.getElementById('loginErrorAlert');
  const txt = document.getElementById('loginErrorText');
  if (txt) txt.textContent = message || 'Email atau password tidak sesuai.';
  if (box) box.classList.remove('hidden');
}

function clearLoginError() {
  document.getElementById('loginErrorAlert')?.classList.add('hidden');
}

function checkLoginCapsLock(e) {
  const warn = document.getElementById('loginCapsLockWarn');
  if (!warn || !e || typeof e.getModifierState !== 'function') return;
  warn.classList.toggle('hidden', !e.getModifierState('CapsLock'));
}

function showLoginScreen() {
  document.getElementById('forcePasswordModal')?.classList.add('hidden');
  document.getElementById('loginScreen').classList.remove('hidden');
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('loginCapsLockWarn')?.classList.add('hidden');
  try {
    const savedEmail = localStorage.getItem('kawal_remember_email') || '';
    const emailEl = document.getElementById('loginEmail');
    const remEl = document.getElementById('loginRememberEmail');
    if (emailEl && !emailEl.value && savedEmail) emailEl.value = savedEmail;
    if (remEl) remEl.checked = Boolean(savedEmail);
  } catch (_e) {}
  currentUserRole = 'viewer';
  currentUserSA = null;
  currentUserProfile = null;
  lastLoginPasswordAttempt = '';
  if (realtimeChannel) { sbClient.removeChannel(realtimeChannel); realtimeChannel = null; }
  stopPresenceTracking();
}

async function handleLogin(e) {
  e.preventDefault();
  clearLoginError();
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const remChecked = Boolean(document.getElementById('loginRememberEmail')?.checked);
  const btn = document.getElementById('btnLoginSubmit');
  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin text-xs"></i><span>Memverifikasi...</span>';

  try {
    if (remChecked && email) localStorage.setItem('kawal_remember_email', email);
    else localStorage.removeItem('kawal_remember_email');
  } catch (_e) {}

  lastLoginPasswordAttempt = password;
  const { data, error } = await sbClient.auth.signInWithPassword({ email, password });
  btn.disabled = false;
  btn.innerHTML = '<span>Masuk ke Dashboard</span><i class="fa-solid fa-arrow-right text-[11px]"></i>';

  if (error) {
    lastLoginPasswordAttempt = '';
    const msg = /banned|disabled/i.test(error.message)
      ? 'Akun Anda sedang dinonaktifkan oleh Administrator.'
      : (/invalid login credentials/i.test(error.message)
          ? 'Email atau password yang Anda masukkan tidak sesuai.'
          : error.message);
    showLoginError(msg);
    return;
  }
  await onAuthSuccess(data.session);
}

async function handleLogout() {
  lastLoginPasswordAttempt = '';
  await stopPresenceTracking();
  await sbClient.auth.signOut();
  showLoginScreen();
}

async function onAuthSuccess(session) {
  currentSession = session;
  const profile = await sbFetchUserProfile_();
  if (profile.is_active === false) {
    lastLoginPasswordAttempt = '';
    await sbClient.auth.signOut();
    showLoginScreen();
    showLoginError('Akun Anda sedang dinonaktifkan. Hubungi Administrator.');
    return;
  }

  currentUserProfile = profile;
  currentUserRole = profile.role || 'viewer';
  currentUserSA = currentUserRole === 'service_area' ? (profile.service_area || null) : null;

  document.getElementById('loginScreen').classList.add('hidden');

  if (profile.must_change_password) {
    document.getElementById('appShell').classList.add('hidden');
    openForcePasswordModal(session.user?.email || '');
    return;
  }

  lastLoginPasswordAttempt = '';
  document.getElementById('forcePasswordModal')?.classList.add('hidden');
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
  const fallbackSa = user?.app_metadata?.service_area || user?.user_metadata?.service_area || null;
  if (!user?.id) {
    return { full_name: fallbackName, role: fallbackRole, service_area: fallbackSa ? normalizeSAName(fallbackSa) : null, is_active: true, must_change_password: false };
  }

  try {
    const { data, error } = await sbClient
      .from('user_profiles')
      .select('full_name, role, service_area, is_active, must_change_password')
      .eq('id', user.id)
      .maybeSingle();
    if (!error && data) {
      const r = String(data.role || fallbackRole).trim().toLowerCase();
      return {
        full_name: data.full_name || fallbackName,
        role: r,
        service_area: r === 'service_area' && (data.service_area || fallbackSa) ? normalizeSAName(data.service_area || fallbackSa) : null,
        is_active: data.is_active !== false,
        must_change_password: Boolean(data.must_change_password)
      };
    }
  } catch (_e) {}

  try {
    const { data, error } = await sbClient.from('profiles').select('full_name, role').eq('id', user.id).maybeSingle();
    if (!error && data) {
      const r = String(data.role || fallbackRole).trim().toLowerCase();
      return {
        full_name: data.full_name || fallbackName,
        role: r,
        service_area: r === 'service_area' && fallbackSa ? normalizeSAName(fallbackSa) : null,
        is_active: true,
        must_change_password: false
      };
    }
  } catch (_e) {}

  return {
    full_name: fallbackName,
    role: fallbackRole,
    service_area: fallbackRole === 'service_area' && fallbackSa ? normalizeSAName(fallbackSa) : null,
    is_active: true,
    must_change_password: false
  };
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
    sinceDate.setDate(sinceDate.getDate() - 90);
    const sinceStr = toLocalYMD(sinceDate);
    const rosterSinceDate = new Date();
    rosterSinceDate.setDate(rosterSinceDate.getDate() - 180);
    const rosterSinceStr = toLocalYMD(rosterSinceDate);

    const [profile, ordersRaw, wosRaw, teknisi, teams, teamMembers, rosterHistory, timHistory] = await Promise.all([
      sbFetchUserProfile_(),
      sbFetchAll_('orders', '*', q => q.order('date_created', { ascending: false, nullsFirst: false })),
      sbFetchAll_('order_workorders', 'wo_number, sc_normalized, description, wo_status'),
      sbFetchAll_('master_teknisi', '*', q => q.order('nama', { ascending: true })),
      sbFetchAll_('master_tim', '*', q => q.order('nama_tim', { ascending: true })),
      sbFetchAll_('tim_anggota', '*'),
      sbFetchAll_('roster_harian', '*', q => q.gte('tanggal', rosterSinceStr).order('tanggal', { ascending: true })),
      sbFetchAll_('order_tim_history', '*', q => q.gte('tanggal', sinceStr).order('tanggal', { ascending: true })).catch(() => [])
    ]);
    const roster = (rosterHistory || []).filter(r => String(r.tanggal || '').slice(0, 10) === todayStr);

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
      roster_history: rosterHistory || [],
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
    const timId = payloadObj.id;
    if (!timId) throw new Error('ID tim tidak ditemukan.');

    // Hapus relasi anggota terlebih dahulu agar tidak meninggalkan mapping yatim
    // atau bergantung pada konfigurasi ON DELETE CASCADE di database.
    const { error: memberDeleteError } = await sbClient
      .from('tim_anggota')
      .delete()
      .eq('tim_id', timId);
    if (memberDeleteError) throw new Error(`Gagal menghapus anggota mapping tim: ${memberDeleteError.message}`);

    // Record roster historis tidak dihapus. Jika FK roster_harian membatasi
    // penghapusan tim, Supabase akan mengembalikan error yang terlihat oleh admin.
    const { error: teamDeleteError } = await sbClient
      .from('master_tim')
      .delete()
      .eq('id', timId);
    if (teamDeleteError) throw new Error(`Mapping anggota sudah dibersihkan, tetapi tim gagal dihapus: ${teamDeleteError.message}`);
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
  if (!silent && allOrders.length === 0) {
    const ob = document.getElementById('orderTableBody');
    if (ob) ob.innerHTML = renderTableSkeletonHtml(12, 6);
  }
  try {
    const data = await gasGet(`dashboard&date=${encodeURIComponent(getTodayYMD())}`);
    currentUserProfile = data.user || currentUserProfile;
    currentUserRole = data.user?.role || 'viewer';
    currentUserSA = currentUserRole === 'service_area' && data.user?.service_area ? normalizeSAName(data.user.service_area) : null;
    const fullName = data.user?.full_name || 'User';
    document.getElementById('userBadgeName').textContent = fullName;
    document.getElementById('userBadgeRole').textContent = isServiceAreaUser() ? currentUserSA : currentUserRole;
    document.getElementById('userAvatar').textContent = getAvatarInitials_(fullName, currentUserRole, currentUserSA, currentSession?.user?.email);
    syncSelfPresence_();

    allOrders = data.orders || [];
    allTeknisi = (data.teknisi || []).map(t => ({
      ...t,
      service_area: t.service_area ? normalizeSAName(t.service_area) : null
    }));
    allTeams = (data.teams || []).map(t => ({ ...t, homebase_sa: normalizeSAName(t.homebase_sa) }));
    allTeamMembers = data.team_members || [];
    todayRoster = data.roster || [];
    allRosterHistory = data.roster_history || todayRoster;
    allTimHistory = data.tim_history || [];

    rebuildMasterCaches();
    rebuildRosterHistoryCache();
    rebuildTimHistoryCache();
    await loadKawalV40Extras(allOrders);
    if (currentRosterDate === getTodayYMD()) {
      seedRosterDraft(todayRoster);
    }

    refreshDropdownOptions();
    if (snap) restoreFilters(snap);
    applyRoleAccessUI();

    const isVisible = id => !document.getElementById(id)?.classList.contains('hidden');
    if (isVisible('viewOrders')) {
      updateSummaryAndTabCounts();
      renderTable();
    }
    if (isVisible('viewTeknisi')) renderTeknisiTable();
    if (isVisible('viewTeamRoster')) { renderRosterTable(); renderTeamMappingTable(); }
    if (isVisible('viewOverview')) renderOverviewAnalytics();
    if (isVisible('viewTeamAnalysis')) renderTeamAnalysis();
    if (isVisible('viewUsers') && isAdminUser()) loadManagedUsers();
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
  initPresenceTracking();
}

// ==================== DROPDOWN OPTIONS ====================
function syncWorkzoneOptionsBySA(keepSelectedEvenIfFiltered = false) {
  const selectedSAs = isServiceAreaUser() ? [currentUserSA] : (tsSA ? tsSA.getValue() : []);
  let wzList = [...new Set(getScopedOrders().map(o => o.workzone).filter(Boolean))];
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

  const scopedOrders = getScopedOrders();
  const scopedTeams = getScopedTeams();
  const scopedTeks = getScopedTeknisi();

  const prods = [...new Set(scopedOrders.map(o => getOrderProductName(o)).filter(Boolean))].sort();
  syncTomSelectOptionsSafe(tsProduct, prods.map(p => ({ value: p, text: p })), true);

  const timFilterOpts = [
    { value: '__UNASSIGNED__', text: 'Tanpa Tim' },
    ...scopedTeams.filter(t => t.is_active !== false).map(t => ({ value: t.nama_tim, text: `${t.nama_tim} (${t.homebase_sa})` }))
  ];
  syncTomSelectOptionsSafe(tsTim, timFilterOpts, true);

  const timDrawerOpts = scopedTeams.filter(t => t.is_active !== false).map(t => {
    const st = getTeamRosterStatus(t.id, todayRoster);
    const members = getTeamMembersList(t.id).map(m => m.nama).join(' / ');
    return {
      value: t.id,
      text: `${t.nama_tim} • ${st.label}${members ? ' — ' + members : ''}`
    };
  });
  syncTomSelectOptionsSafe(tsEditTim, timDrawerOpts, true);

  const tekOpts = scopedTeks.filter(t => t.is_active).map(t => ({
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

function hasOrderKendalaReason(order) {
  return Boolean(
    String(order.kpro_error_code || '').trim() ||
    String(order.kpro_suberror_code || '').trim() ||
    String(order.xpro_suberror || '').trim() ||
    String(order.kendala_sub || '').trim() ||
    String(order.detail_kendala_manual || '').trim()
  );
}

function getOrderFalloutDate(order) {
  return isValidOperationalDate(order?.fallout_date_kpro) ? order.fallout_date_kpro : null;
}

// Klasifikasi bucket harian mutually-exclusive agar Total = Open(HI) + PS(HI) + Kendala(HI) + PI/Batal(HI)
// Aturan operasional:
// - Order berhenti pada hari WORKFAIL/KENDALA, kecuali di-reassign kembali ke teknisi (status menjadi OPEN/OGP).
// - Order CANCELED yang di-cancel di hari berikutnya tidak masuk order harian hari cancel:
//   * KPRO (punya fallout_date_kpro = max(TGL_FALLOUT_AWAL, TGL_FALLOUT_AKHIR)): pakai tanggal fallout aslinya.
//   * Non-KPRO / tanpa fallout_date_kpro: hanya dihitung jika dibuat & dibatalkan pada periode berjalan (date_created).
function classifyDayBucket(order, start, end) {
  const effStatus = getEffectiveStatus(order);
  const psDate = getEffectivePsDate(order);
  const stDate = getEffectiveStatusDate(order);
  const bkDate = getEffectiveBookingDate(order);
  const falloutDate = getOrderFalloutDate(order);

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
  if (effStatus === 'CANCELED') {
    if (hasOrderKendalaReason(order)) {
      if (falloutDate) {
        if (dateInBounds(falloutDate, start, end)) return 'KENDALA';
        return null;
      }
      // Fallback non-KPRO / belum ada fallout_date_kpro: hanya masuk jika dibuat pada hari berjalan
      if (dateInBounds(order.date_created, start, end)) return 'KENDALA';
      return null;
    }
    // Cancel tanpa alasan kendala: hanya masuk OTHER jika dibuat pada hari berjalan (cancel lintas hari diabaikan)
    if (dateInBounds(order.date_created, start, end)) return 'OTHER';
    return null;
  }
  if (needsWorkfailAttention(order)) {
    const hasManualKendala = Boolean(
      order.kendala_sub ||
      order.detail_kendala_manual ||
      String(order.status_manual || '').trim().toUpperCase() === 'KENDALA'
    );
    const reassignedAfterFallout = Boolean(
      effStatus === 'OPEN' &&
      !hasManualKendala &&
      falloutDate &&
      stDate &&
      toTimeMs(stDate) > toTimeMs(falloutDate)
    );
    if (!reassignedAfterFallout) {
      if (hasManualKendala && dateInBounds(order.updated_at, start, end)) {
        return 'KENDALA';
      }
      if (!falloutDate && dateInBounds(stDate, start, end)) {
        return 'KENDALA';
      }
      if (falloutDate && dateInBounds(falloutDate, start, end)) {
        return 'KENDALA';
      }
    }
  }
  if (effStatus === 'OPEN' && (dateInBounds(order.date_created, start, end) || dateInBounds(bkDate, start, end) || dateInBounds(stDate, start, end))) {
    return 'OPEN';
  }
  if (effStatus === 'BELUM PI' && dateInBounds(stDate || order.date_created, start, end)) {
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
  const scopedOrders = getScopedOrders();
  const selectedSAs = isServiceAreaUser() ? [currentUserSA] : (tsSA ? tsSA.getValue() : []);
  const selectedWzs = tsWz ? tsWz.getValue() : [];
  const selectedProds = tsProduct ? tsProduct.getValue() : [];

  const counts = { PSB: 0, MO: 0, PDA: 0, DO: 0, ORBIT: 0, LAINNYA: 0 };
  let tabTotal = 0;

  scopedOrders.forEach(o => {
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

  scopedOrders.forEach(o => {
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
      ? 'ta-cat-tab px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#5d87ff] text-white shadow-sm transition'
      : 'ta-cat-tab px-3 py-1.5 rounded-lg text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition';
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

function setTaViewMode(mode) {
  taViewMode = mode === 'teknisi' ? 'teknisi' : 'team';
  const isTeam = taViewMode === 'team';

  const bTeam = document.getElementById('tabTaTeam');
  const bTek = document.getElementById('tabTaTeknisi');
  if (bTeam) {
    bTeam.className = isTeam
      ? 'px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#5d87ff] text-white shadow-sm transition cursor-pointer'
      : 'px-4 py-1.5 rounded-lg text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition cursor-pointer';
  }
  if (bTek) {
    bTek.className = !isTeam
      ? 'px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#5d87ff] text-white shadow-sm transition cursor-pointer'
      : 'px-4 py-1.5 rounded-lg text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition cursor-pointer';
  }

  document.getElementById('taTeamTableWrap')?.classList.toggle('hidden', !isTeam);
  document.getElementById('taTekTableWrap')?.classList.toggle('hidden', isTeam);
  document.getElementById('taFilterRosterWrap')?.classList.toggle('hidden', !isTeam);
  document.getElementById('taStatusLegend')?.classList.toggle('hidden', !isTeam);

  const tblTitle = document.getElementById('taTableTitle');
  if (tblTitle) tblTitle.textContent = isTeam ? 'Performa Tim' : 'Performa Teknisi';
  const kpiTitle = document.getElementById('taKpiTeamsTitle');
  if (kpiTitle) kpiTitle.textContent = isTeam ? 'Tim Aktif' : 'Teknisi Aktif';
  const chartTitle = document.getElementById('taChartTitle');
  if (chartTitle) chartTitle.textContent = isTeam ? 'Distribusi Order per Tim' : 'Distribusi Bobot PS per Teknisi';

  renderTeamAnalysis();
}

function openTeknisiTabFor(encodedKeyword) {
  const kw = decodeURIComponent(encodedKeyword || '');
  const searchEl = document.getElementById('taSearch');
  if (searchEl) {
    searchEl.value = kw;
    onSearchInputChanged('taSearch', 'btnClearTaSearch');
  }
  setTaViewMode('teknisi');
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

function sortTekAnalysis(col) {
  if (taTekSortCol === col) {
    taTekSortDir = taTekSortDir === 'desc' ? 'asc' : 'desc';
  } else {
    taTekSortCol = col;
    taTekSortDir = col === 'nama' ? 'asc' : 'desc';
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

function isOfficialSystemDatedStatus_(order, curSt) {
  if (curSt === 'PS') return true;
  const effInfo = getEffectiveStatusInfo(order);
  if (curSt === 'KENDALA') {
    return effInfo.status === 'KENDALA' && effInfo.source !== 'Manual';
  }
  if (curSt === 'CANCELED') {
    return effInfo.status === 'CANCELED' && effInfo.source !== 'Manual';
  }
  return false;
}

function isOrderCurrentInTaPeriod_(order, curSt, start, end) {
  if (!start || !end) return true;
  const inRange = (isoStr) => {
    if (!isoStr) return false;
    const d = new Date(isoStr);
    return !isNaN(d) && d >= start && d <= end;
  };

  if (curSt === 'OPEN' || curSt === 'OGP') return true;
  if (curSt === 'PS') {
    return inRange(getEffectivePsDate(order) || order.date_created);
  }
  // Untuk KENDALA dan CANCELED gunakan Status Date resmi (bukan orders.updated_at dari sinkronisasi ETL)
  return inRange(getEffectiveStatusDate(order) || order.date_created);
}

function getOrderTeamAnalysisEntries_(o, start, end) {
  const curSt = getTeamAnalysisStatus(o);
  const curTeam = getOrderTeam(o);
  const curTeamName = getOrderTeamName(o);
  const includeCurrent = isOrderCurrentInTaPeriod_(o, curSt, start, end);
  const isOfficialDated = isOfficialSystemDatedStatus_(o, curSt);

  const startYMD = start ? toLocalYMD(start) : '';
  const endYMD = end ? toLocalYMD(end) : '';
  const ymdInRange = (ymdStr) => {
    if (!startYMD || !endYMD) return true;
    const s = String(ymdStr || '').slice(0, 10);
    return Boolean(s) && s >= startYMD && s <= endYMD;
  };

  const histAll = timHistoryByScMap.get(o.sc_normalized) || [];
  const histInPeriod = histAll.filter(h => ymdInRange(h.tanggal));

  if (!includeCurrent && histInPeriod.length === 0) return [];

  if (histInPeriod.length > 0) {
    const latestByTeam = new Map();
    histInPeriod.forEach(h => {
      const t = resolveHistoryTeam(h);
      const tName = t ? t.nama_tim : resolveHistoryTeamName(h);
      if (!t && !tName) return;
      const key = t ? t.id : `NAME:${tName.toUpperCase()}`;
      latestByTeam.set(key, { team: t, teamName: tName, hist: h });
    });

    const curKey = curTeam ? curTeam.id : (curTeamName ? `NAME:${curTeamName.toUpperCase()}` : null);
    if (includeCurrent && curKey && !latestByTeam.has(curKey)) {
      latestByTeam.set(curKey, { team: curTeam, teamName: curTeamName, hist: null });
    }

    const entries = [];
    latestByTeam.forEach(({ team, teamName, hist }) => {
      const isCurrentOwner = Boolean(
        (curTeam && team && team.id === curTeam.id) ||
        (!curTeam && !team && curTeamName && teamName && curTeamName.toUpperCase() === teamName.toUpperCase())
      );
      if (isCurrentOwner) {
        if (isOfficialDated && !includeCurrent) return;
        entries.push({ team, teamName, status: curSt, allowPsWeight: curSt === 'PS' });
      } else {
        const rawSnap = String(hist?.status_snapshot || 'KENDALA').trim().toUpperCase();
        const entrySt = rawSnap === 'BELUM PI' ? 'OPEN' : (rawSnap === 'PS' ? 'KENDALA' : rawSnap);
        entries.push({ team, teamName, status: entrySt, allowPsWeight: false });
      }
    });

    if (entries.length > 0) return entries;
    if (!includeCurrent) return [];
  }

  if (includeCurrent) {
    return [{ team: curTeam, teamName: curTeamName, status: curSt, allowPsWeight: curSt === 'PS' }];
  }
  return [];
}

function renderTeamAnalysis() {
  const { start, end, label } = getTaPeriodBounds();
  const lblEl = document.getElementById('taPeriodLabel');
  if (lblEl) lblEl.textContent = label;

  if (taViewMode === 'teknisi') {
    renderTeknisiAnalysis(start, end);
    return;
  }

  const taMode = tsTaPeriod ? tsTaPeriod.getValue() : 'month';
  const loadColHead = document.getElementById('taLoadColHead');
  if (loadColHead) {
    loadColHead.textContent = taMode === 'today' ? 'Bobot / Org' : 'Bobot / Hr-Org';
    loadColHead.title = taMode === 'today'
      ? 'Total bobot PS dibagi jumlah orang hadir hari ini'
      : 'Total bobot PS dibagi akumulasi orang-hari hadir pada periode terpilih';
  }
  const selSAs = isServiceAreaUser() ? [currentUserSA] : (tsTaSA ? tsTaSA.getValue() : []);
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

  const todayRosterByTek = new Map((todayRoster || []).map(r => [r.teknisi_id, r]));
  const getTaMemberLabels = (teamId) => {
    if (taMode !== 'today') {
      return getTeamMembersList(teamId).map(m => m.nama);
    }
    const eff = getEffectiveTeamMembersList(teamId, todayRoster);
    const scored = eff.map(m => {
      const rec = todayRosterByTek.get(m.id);
      const st = rec?.status_hadir ? normalizeRosterStatus(rec.status_hadir) : '';
      const isPresent = !st || PRESENT_STATUSES.has(st);
      const home = getTeamByTeknisiId(m.id);
      const tags = [];
      if (home && home.id !== teamId) tags.push(`dari ${home.nama_tim}`);
      if (st && !PRESENT_STATUSES.has(st)) tags.push(st);
      const label = tags.length > 0 ? `${m.nama} (${tags.join(', ')})` : m.nama;
      return { label, sortOrder: isPresent ? 0 : 1 };
    });
    scored.sort((a, b) => a.sortOrder - b.sortOrder);
    return scored.map(x => x.label);
  };

  const statsMap = new Map();
  getScopedTeams().filter(t => t.is_active !== false).forEach(t => {
    const roster = getTeamRosterStatus(t.id, todayRoster);
    statsMap.set(t.id, {
      id: t.id,
      nama: t.nama_tim,
      area: t.homebase_sa,
      sto: t.sto || '',
      mitra: t.mitra || '',
      members: getTaMemberLabels(t.id),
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
    const created = {
      id: team.id, nama: team.nama_tim, area: team.homebase_sa, sto: team.sto || '', mitra: team.mitra || '',
      members: getTaMemberLabels(team.id), roster: getTeamRosterStatus(team.id, todayRoster),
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

  getScopedOrders().forEach(o => {
    if (selSAs.length > 0 && !selSAs.includes(getOrderSA(o))) return;

    const entries = getOrderTeamAnalysisEntries_(o, start, end);
    if (entries.length === 0) return;

    const cat = getOrderCategory(o);
    tabCounts[cat] = (tabCounts[cat] || 0) + 1;
    tabCounts.ALL++;

    if (selCat !== 'ALL' && cat !== selCat) return;

    entries.forEach(entry => {
      applyToBucket(getOrCreateTeamBucket(entry.team), o, cat, entry.status, entry.allowPsWeight);
    });
  });

  // Update tab counters
  Object.entries(tabCounts).forEach(([k, v]) => {
    const el = document.getElementById('taCnt' + k);
    if (el) el.textContent = v;
  });

  // Pada mode 'today' (Hari Ini), sembunyikan tim yang libur/ABSEN atau KOSONG tanpa order (mis. teknisi dipindah ke tim lain)
  const hideOffToday = taMode === 'today' && !selRoster.includes('ABSEN');
  let hiddenAbsenCnt = 0;

  const assistBobotMap = computeTeamAssistBobotMap(allOrders, start, end, selSAs, selCat);

  // Filter & hitung CR% + Bobot PS per Orang Hadir
  let rows = Array.from(statsMap.values()).filter(r => {
    if (selSAs.length > 0 && !selSAs.includes(r.area)) return false;
    if (hideOffToday && (r.roster.code === 'ABSEN' || (r.roster.code === 'KOSONG' && r.total === 0))) {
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
    r.periodRoster = getTeamPeriodRosterInfo(r.id, startYMD, endYMD);
    r.assist = assistBobotMap.get(r.id) || { bobot: 0, psCount: 0, byTarget: new Map() };
    if (taMode === 'today') {
      r.loadDenom = r.roster.present || 0;
      r.loadUnit = 'org';
    } else {
      if (r.periodRoster.manDays > 0) {
        r.loadDenom = r.periodRoster.manDays;
        r.loadUnit = 'hr-org';
      } else {
        r.loadDenom = r.roster.present || 0;
        r.loadUnit = 'org';
      }
    }
    r.load = r.loadDenom > 0 ? Math.round((r.bobot / r.loadDenom) * 100) / 100 : -1;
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
  const totLoadDenom = rows.reduce((s, r) => s + (r.loadDenom || 0), 0);
  const totBobotPerOrg = totLoadDenom > 0 ? (totBobot / totLoadDenom) : null;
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
    tbody.innerHTML = renderTableEmptyHtml(14, allTeams.length === 0 ? 'Belum ada tim terdaftar' : 'Tidak ada data performa tim', allTeams.length === 0 ? 'Buat komposisi tim di menu Tim & Roster terlebih dahulu.' : 'Ubah periode atau filter untuk menampilkan data.', 'fa-people-group');
  } else {
    tbody.innerHTML = rows.map((r, i) => {
      const membersStr = r.members.length > 0 ? r.members.map(esc).join(' • ') : '<span class="opacity-50">—</span>';
      const teamArg = encodeURIComponent(r.nama);
      const pr = r.periodRoster || { manDays: 0, activeDays: 0, homeCount: 0, bantuOut: new Map() };
      const bantuEntries = Array.from(pr.bantuOut.entries());
      const assistTargets = Array.from((r.assist?.byTarget || new Map()).entries());

      const assistNoteParts = [];
      const mergedTargets = new Set([...bantuEntries.map(x => x[0]), ...assistTargets.map(x => x[0])]);
      mergedTargets.forEach(tName => {
        const dCnt = pr.bantuOut.get(tName) || 0;
        const aInfo = r.assist?.byTarget?.get(tName);
        const subParts = [];
        if (dCnt > 0) subParts.push(`${dCnt} hr`);
        if (aInfo && aInfo.bobot > 0) subParts.push(`+${formatBobot(aInfo.bobot)} bbt`);
        assistNoteParts.push(`${esc(tName)}${subParts.length ? ` (${subParts.join(', ')})` : ''}`);
      });
      const assistLineHtml = assistNoteParts.length > 0
        ? `<div class="text-[10px] text-[#5d87ff] font-semibold mt-0.5">Bantu: ${assistNoteParts.join(' • ')}</div>`
        : '';

      let rosterCellHtml = '';
      if (taMode === 'today') {
        if (r.roster.code === 'KOSONG' && pr.homeCount > 0 && bantuEntries.length > 0) {
          rosterCellHtml = `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-[#5d87ff]/15 text-[#5d87ff] border-[#5d87ff]/30 whitespace-nowrap">BANTU ${esc(bantuEntries[0][0])}</span>`;
        } else {
          rosterCellHtml = rosterBadgeHtml(r.roster);
        }
      } else {
        if (pr.manDays > 0) {
          rosterCellHtml = `<div class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border bg-[#13deb9]/12 text-[#0fa98c] border-[#13deb9]/25 whitespace-nowrap tabular-nums">${pr.activeDays} hr • ${pr.manDays} hr-org</div>`;
          if (bantuEntries.length > 0) {
            const bDays = bantuEntries.reduce((s, x) => s + x[1], 0);
            rosterCellHtml += `<div class="text-[9.5px] text-[#5d87ff] font-semibold mt-0.5">+${bDays} hr bantu</div>`;
          }
        } else if (bantuEntries.length > 0) {
          const bDays = bantuEntries.reduce((s, x) => s + x[1], 0);
          rosterCellHtml = `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-[#5d87ff]/15 text-[#5d87ff] border-[#5d87ff]/30 whitespace-nowrap">BANTU (${bDays} hr)</span>`;
        } else if (pr.homeCount > 0) {
          rosterCellHtml = `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-slate-500/15 ta-text-muted border-slate-500/30 whitespace-nowrap">0 hr</span>`;
        } else {
          rosterCellHtml = rosterBadgeHtml({ code: 'KOSONG', label: 'KOSONG' });
        }
      }

      const bobotPerOrgHtml = r.loadDenom > 0
        ? (r.bobot > 0
            ? `<div class="font-mono font-bold ta-text-strong tabular-nums">${formatBobot(r.load)}</div><div class="text-[9px] ta-text-muted">/${r.loadDenom} ${r.loadUnit}</div>`
            : `<div class="ta-text-muted opacity-45 font-mono text-[11px] tabular-nums">0</div><div class="text-[9px] ta-text-muted opacity-60">/${r.loadDenom} ${r.loadUnit}</div>`)
        : '<span class="ta-text-muted opacity-40">—</span>';

      const assistBobotBtnHtml = (r.assist && r.assist.bobot > 0)
        ? `<div class="mt-0.5"><button type="button" onclick="openTeknisiTabFor('${teamArg}')" title="Lihat rincian bobot individu di tab Per Teknisi" class="px-1.5 py-0.5 rounded bg-[#5d87ff]/12 text-[#5d87ff] hover:bg-[#5d87ff] hover:text-white text-[9.5px] font-bold transition cursor-pointer whitespace-nowrap tabular-nums">+${formatBobot(r.assist.bobot)} bantu</button></div>`
        : '';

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
          ${assistLineHtml}
        </td>
        <td class="py-3 px-3">
          <div class="font-semibold ta-text-strong">${esc(r.area)}</div>
        </td>
        <td class="py-3 px-3">${rosterCellHtml}</td>
        <td class="py-3 px-3">${renderCatChipsHtml(r.byCat)}</td>
        <td class="py-3 px-3 text-center font-bold tabular-nums">
          ${r.total > 0 ? `<button type="button" onclick="drilldownTeam('${teamArg}', '')" class="ta-text-strong hover:text-[#5d87ff] hover:underline">${r.total}</button>` : '<span class="ta-text-muted opacity-35 font-mono text-[11px]">0</span>'}
        </td>
        <td class="py-3 px-3 text-center">${renderTaCountCell(r.open, teamArg, 'OPEN', openVariant, openTitle)}</td>
        <td class="py-3 px-3 text-center">${renderTaCountCell(r.ogp, teamArg, 'OGP', 'ogp', 'OGP')}</td>
        <td class="py-3 px-3 text-center">${renderTaCountCell(r.ps, teamArg, 'PS', 'ps', 'Sudah PS')}</td>
        <td class="py-3 px-3 text-center">${renderTaCountCell(r.kendala, teamArg, 'KENDALA', 'kendala', 'Kendala')}</td>
        <td class="py-3 px-3 text-center">${renderTaCountCell(r.canceled, teamArg, 'CANCELED', 'batal', 'Batal')}</td>
        <td class="py-3 px-3">${crHtml}</td>
        <td class="py-3 px-3 text-center">
          <div class="font-mono font-bold tabular-nums ${r.bobot > 0 ? 'text-[#0fa98c]' : 'ta-text-muted opacity-35'}">${formatBobot(r.bobot)}</div>
          ${assistBobotBtnHtml}
        </td>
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
      <td colspan="4" class="py-2.5 px-3 text-right text-[11px] uppercase tracking-wider">Unassigned</td>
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
  const { start, end, label } = getTaPeriodBounds();
  const selTaSAs = tsTaSA ? tsTaSA.getValue() : [];
  suppressFilterEvents = true;
  try {
    [tsYear, tsMonth, tsSA, tsWz, tsStatus, tsSlaPriority, tsKendalaFilter, tsProduct].forEach(ts => ts && ts.clear(true));
    if (fpDateRange) fpDateRange.clear();
    selectedDateRange = [];
    document.getElementById('btnClearDateRange')?.classList.add('hidden');
    document.getElementById('searchInput').value = '';
    syncAllSearchClearBtns();
    if (tsSA && selTaSAs.length > 0) tsSA.setValue(selTaSAs, true);
    if (tsTim) tsTim.setValue([teamKey], true);

    activeCardFilter = {
      type: 'ta_status',
      value: statusVal || '',
      teamKey: teamKey,
      start: start ? start.getTime() : null,
      end: end ? end.getTime() : null,
      periodLabel: label || ''
    };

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
  const { dark, gridColor, foreColor } = getChartThemeTokens();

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

function renderTeknisiAnalysis(start, end) {
  const taMode = tsTaPeriod ? tsTaPeriod.getValue() : 'month';
  const selSAs = isServiceAreaUser() ? [currentUserSA] : (tsTaSA ? tsTaSA.getValue() : []);
  const selCat = taCategory || 'ALL';
  const q = (document.getElementById('taSearch')?.value || '').trim().toLowerCase();

  const inRange = (isoStr) => {
    if (!start || !end) return true;
    if (!isoStr) return false;
    const d = new Date(isoStr);
    return !isNaN(d) && d >= start && d <= end;
  };
  const startYMD = start ? toLocalYMD(start) : '';
  const endYMD = end ? toLocalYMD(end) : '';
  const makeEmptyCats = () => ({ PSB: 0, PDA: 0, MO: 0, DO: 0, ORBIT: 0, LAINNYA: 0 });

  const activeTeks = getScopedTeknisi().filter(t => t.is_active !== false);
  const tekStats = new Map();
  activeTeks.forEach(t => {
    const home = getTeamByTeknisiId(t.id);
    tekStats.set(t.id, {
      id: t.id,
      nama: t.nama,
      nik: t.nik || '',
      homeTeamId: home ? home.id : null,
      homeTeamName: home ? home.nama_tim : '',
      area: getTeknisiSA(t) || (home ? home.homebase_sa : 'LAINNYA'),
      days: 0,
      absenDays: 0,
      bantuDays: 0,
      bantuTeams: new Map(),
      todayStatus: '',
      byCat: makeEmptyCats(),
      ps: 0,
      bobot: 0,
      avg: -1
    });
  });

  const todayKey = getTodayYMD();
  rosterHistoryByDateMap.forEach((dateRows, tgl) => {
    if (startYMD && tgl < startYMD) return;
    if (endYMD && tgl > endYMD) return;
    dateRows.forEach(rec => {
      const st = tekStats.get(rec.teknisi_id);
      if (!st) return;
      const normStatus = normalizeRosterStatus(rec.status_hadir);
      if (tgl === todayKey) st.todayStatus = normStatus;
      if (PRESENT_STATUSES.has(normStatus)) {
        st.days += 1;
        if (rec.tim_id && st.homeTeamId && rec.tim_id !== st.homeTeamId) {
          st.bantuDays += 1;
          const targetTeam = teamByIdMap.get(rec.tim_id);
          const tName = targetTeam ? targetTeam.nama_tim : 'Tim Lain';
          if (!st.bantuTeams.has(tName)) st.bantuTeams.set(tName, { days: 0, bobot: 0 });
          st.bantuTeams.get(tName).days += 1;
        }
      } else {
        st.absenDays += 1;
      }
    });
  });

  const tabCounts = { ALL: 0, PSB: 0, PDA: 0, MO: 0, DO: 0, ORBIT: 0, LAINNYA: 0 };
  let kpiAssigned = 0, kpiUnassigned = 0, kpiOpen = 0, kpiOgp = 0, kpiPs = 0, kpiKendala = 0;

  getScopedOrders().forEach(o => {
    if (selSAs.length > 0 && !selSAs.includes(getOrderSA(o))) return;

    const curSt = getTeamAnalysisStatus(o);
    const curTeam = getOrderTeam(o);
    const cat = getOrderCategory(o);

    const includeOrder = isOrderCurrentInTaPeriod_(o, curSt, start, end) || (
      !isOfficialSystemDatedStatus_(o, curSt) &&
      (timHistoryByScMap.get(o.sc_normalized) || []).some(h => {
        const s = String(h.tanggal || '').slice(0, 10);
        return Boolean(s) && (!startYMD || s >= startYMD) && (!endYMD || s <= endYMD);
      })
    );
    if (!includeOrder) return;

    tabCounts[cat] = (tabCounts[cat] || 0) + 1;
    tabCounts.ALL++;
    if (selCat !== 'ALL' && cat !== selCat) return;

    if (curTeam || o.teknisi_id) kpiAssigned++;
    else kpiUnassigned++;

    if (curSt === 'OPEN') kpiOpen++;
    else if (curSt === 'OGP') kpiOgp++;
    else if (curSt === 'KENDALA') kpiKendala++;
    else if (curSt === 'PS') {
      kpiPs++;
      const psIso = getEffectivePsDate(o) || o.date_created || o.updated_at;
      const psYMD = isoToLocalYMD(psIso) || todayKey;
      const execTechs = getPresentTechniciansForTeamOnDate(curTeam ? curTeam.id : null, psYMD, o.teknisi_id);
      if (execTechs.length > 0) {
        const weight = getOrderWeight(o);
        const share = weight / execTechs.length;
        execTechs.forEach(tek => {
          const st = tekStats.get(tek.id);
          if (!st) return;
          st.ps += 1;
          st.bobot += share;
          st.byCat[cat] = (st.byCat[cat] || 0) + 1;
          if (curTeam && st.homeTeamId && curTeam.id !== st.homeTeamId) {
            const tName = curTeam.nama_tim;
            if (!st.bantuTeams.has(tName)) st.bantuTeams.set(tName, { days: 0, bobot: 0 });
            st.bantuTeams.get(tName).bobot += share;
          }
        });
      }
    }
  });

  Object.entries(tabCounts).forEach(([k, v]) => {
    const el = document.getElementById('taCnt' + k);
    if (el) el.textContent = v;
  });

  let rows = Array.from(tekStats.values()).filter(r => {
    if (selSAs.length > 0 && !selSAs.includes(r.area)) return false;
    if (taMode === 'today' && r.days === 0 && r.ps === 0 && r.absenDays > 0) return false;
    if (q) {
      const bantuStr = Array.from(r.bantuTeams.keys()).join(' ');
      const hay = `${r.nama} ${r.nik} ${r.homeTeamName} ${r.area} ${bantuStr}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).map(r => {
    r.bobot = Math.round(r.bobot * 100) / 100;
    r.avg = r.days > 0 ? Math.round((r.bobot / r.days) * 100) / 100 : -1;
    return r;
  });

  rows.sort((a, b) => {
    const dir = taTekSortDir === 'asc' ? 1 : -1;
    if (taTekSortCol === 'nama') return a.nama.localeCompare(b.nama) * dir;
    return ((a[taTekSortCol] ?? -1) - (b[taTekSortCol] ?? -1)) * dir;
  });

  const hadirTechs = rows.filter(r => r.days > 0).length;
  const bantuTechs = rows.filter(r => r.bantuDays > 0 || r.bantuTeams.size > 0).length;
  const totDays = rows.reduce((s, r) => s + r.days, 0);
  const totBobot = Math.round(rows.reduce((s, r) => s + r.bobot, 0) * 100) / 100;
  const totAvg = totDays > 0 ? Math.round((totBobot / totDays) * 100) / 100 : null;
  const totCr = (kpiPs + kpiOpen + kpiOgp + kpiKendala) > 0
    ? Math.round((kpiPs / (kpiPs + kpiOpen + kpiOgp + kpiKendala)) * 100)
    : 0;

  const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  setTxt('taKpiTeams', rows.length);
  setTxt('taKpiTeamsMeta', `Hadir ${hadirTechs} • Bantu tim lain ${bantuTechs}`);
  setTxt('taKpiAssigned', kpiAssigned);
  setTxt('taKpiUnassignedMeta', `Unassigned: ${kpiUnassigned}`);
  setTxt('taKpiOpen', kpiOpen);
  setTxt('taKpiActiveMeta', `OGP: ${kpiOgp} • Kendala: ${kpiKendala}`);
  setTxt('taKpiPs', kpiPs);
  setTxt('taKpiBobotMeta', `${formatBobot(totBobot)} bbt`);
  setTxt('taKpiCrMeta', `CR: ${totCr}% • Kendala: ${kpiKendala}`);

  const tbody = document.getElementById('taTekBody');
  const tfoot = document.getElementById('taTekFoot');
  if (!tbody) return;

  if (rows.length === 0) {
    tbody.innerHTML = renderTableEmptyHtml(8, 'Tidak ada data teknisi', 'Ubah periode atau kata kunci pencarian.', 'fa-user-gear');
  } else {
    tbody.innerHTML = rows.map((r, i) => {
      const bantuNotes = Array.from(r.bantuTeams.entries()).map(([tName, info]) => {
        const parts = [];
        if (info.days > 0) parts.push(`${info.days} hr`);
        if (info.bobot > 0) parts.push(`${formatBobot(info.bobot)} bbt`);
        return `${esc(tName)}${parts.length ? ` (${parts.join(', ')})` : ''}`;
      });
      const bantuBadge = bantuNotes.length > 0
        ? `<div class="mt-0.5 text-[10px] text-[#5d87ff] font-semibold">Bantu: ${bantuNotes.join(' • ')}</div>`
        : '';

      let attHtml = '';
      if (taMode === 'today') {
        const st = r.todayStatus || (r.days > 0 ? 'HADIR' : 'BELUM');
        const clsMap = {
          HADIR: 'bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30',
          BACKUP: 'bg-[#5d87ff]/15 text-[#5d87ff] border-[#5d87ff]/30',
          IZIN: 'bg-[#ffae1f]/15 text-[#d98a00] border-[#ffae1f]/30',
          SAKIT: 'bg-[#fa896b]/15 text-[#fa896b] border-[#fa896b]/35',
          CUTI: 'bg-purple-500/15 text-purple-500 border-purple-500/30',
          OFF: 'bg-slate-500/15 ta-text-muted border-slate-500/30',
          BELUM: 'bg-slate-500/10 ta-text-muted border-slate-500/20'
        };
        attHtml = `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${clsMap[st] || clsMap.BELUM}">${esc(st)}</span>`;
      } else {
        attHtml = r.days > 0
          ? `<div class="font-mono font-bold ta-text-strong tabular-nums">${r.days} hr</div>${r.absenDays > 0 ? `<div class="text-[9.5px] ta-text-muted">Absen: ${r.absenDays} hr</div>` : ''}`
          : (r.absenDays > 0
              ? `<span class="text-[10px] text-[#fa896b] font-semibold">Absen ${r.absenDays} hr</span>`
              : `<span class="ta-text-muted opacity-40">—</span>`);
      }

      const avgHtml = r.days > 0
        ? (r.bobot > 0
            ? `<div class="font-mono font-bold ta-text-strong tabular-nums">${formatBobot(r.avg)}</div><div class="text-[9px] ta-text-muted">/${r.days} hr</div>`
            : `<span class="ta-text-muted opacity-40 font-mono text-[11px]">0</span>`)
        : '<span class="ta-text-muted opacity-40">—</span>';

      return `<tr class="ta-row transition-colors">
        <td class="py-3 px-3 text-center ta-text-muted font-mono tabular-nums">${i + 1}</td>
        <td class="py-3 px-3">
          <div class="font-bold ta-text-strong">${esc(r.nama)}</div>
          <div class="text-[10px] ta-text-muted font-mono">${esc(r.nik || '-')}</div>
        </td>
        <td class="py-3 px-3">
          <div class="font-semibold ta-text-strong">${esc(r.homeTeamName || 'Tanpa Tim')}</div>
          <div class="text-[10px] ta-text-muted">${esc(r.area)}</div>
          ${bantuBadge}
        </td>
        <td class="py-3 px-3">${attHtml}</td>
        <td class="py-3 px-3">${renderCatChipsHtml(r.byCat)}</td>
        <td class="py-3 px-3 text-center font-mono font-semibold tabular-nums ${r.ps > 0 ? 'ta-text-strong' : 'ta-text-muted opacity-35'}">${r.ps}</td>
        <td class="py-3 px-3 text-center font-mono font-bold tabular-nums ${r.bobot > 0 ? 'text-[#0fa98c]' : 'ta-text-muted opacity-35'}">${formatBobot(r.bobot)}</td>
        <td class="py-3 px-3 text-center">${avgHtml}</td>
      </tr>`;
    }).join('');
  }

  if (tfoot) {
    tfoot.innerHTML = `
      <tr>
        <td colspan="3" class="py-3 px-3 text-right uppercase text-[11px] tracking-wider">Total (${rows.length} Teknisi)</td>
        <td class="py-3 px-3 font-mono text-[11px] tabular-nums">${totDays} hr</td>
        <td class="py-3 px-3"></td>
        <td class="py-3 px-3 text-center font-mono tabular-nums">${kpiPs}</td>
        <td class="py-3 px-3 text-center font-mono text-[#0fa98c] tabular-nums">${formatBobot(totBobot)}</td>
        <td class="py-3 px-3 text-center font-mono tabular-nums">${totAvg !== null ? formatBobot(totAvg) : '—'}</td>
      </tr>`;
  }

  renderTeknisiChart(rows.filter(r => r.bobot > 0).slice(0, 15));
}

function renderTeknisiChart(topRows) {
  if (typeof ApexCharts === 'undefined') return;
  const { dark, gridColor, foreColor } = getChartThemeTokens();

  if (chartTeamBar) { chartTeamBar.destroy(); chartTeamBar = null; }
  const h = Math.max(280, topRows.length * 32 + 60);
  chartTeamBar = new ApexCharts(document.querySelector('#chartTeamBar'), {
    chart: { type: 'bar', height: h, toolbar: { show: false }, fontFamily: 'Plus Jakarta Sans, sans-serif', foreColor },
    theme: { mode: dark ? 'dark' : 'light' },
    series: [{ name: 'Bobot PS', data: topRows.map(r => r.bobot) }],
    colors: ['#13deb9'],
    plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: '58%' } },
    dataLabels: {
      enabled: true,
      textAnchor: 'start',
      offsetX: 6,
      formatter: (v) => formatBobot(v),
      style: { fontSize: '10px', fontWeight: 600, colors: [dark ? '#eaeff4' : '#2a3547'] }
    },
    xaxis: { categories: topRows.map(r => r.nama), axisBorder: { color: gridColor } },
    grid: { borderColor: gridColor, strokeDashArray: 4 },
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
    ? 'px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#5d87ff] text-white shadow-sm transition'
    : 'px-4 py-1.5 rounded-lg text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition';
  document.getElementById('tabTeamMapping').className = !isRoster
    ? 'px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#5d87ff] text-white shadow-sm transition'
    : 'px-4 py-1.5 rounded-lg text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition';

  if (isRoster) renderRosterTable();
  else renderTeamMappingTable();
}

function normalizeRosterStatus(value) {
  const status = String(value || 'HADIR').trim().toUpperCase();
  return ROSTER_STATUSES.includes(status) ? status : 'HADIR';
}

function seedRosterDraft(rosterRows) {
  rosterDraftMap = {};
  (rosterRows || []).forEach(r => {
    rosterDraftMap[r.teknisi_id] = {
      tim_id: r.tim_id || null,
      status_hadir: normalizeRosterStatus(r.status_hadir),
      catatan: r.catatan || ''
    };
  });
}

async function loadRosterForDate(dateStr) {
  try {
    const out = await gasGet(`roster&date=${encodeURIComponent(dateStr)}`);
    upsertLocalRosterForDate(dateStr, out.roster || []);
    rosterTeamChangeDrafts = {};
    seedRosterDraft(out.roster || []);
    renderRosterTable();
  } catch (err) {
    Swal.fire('Gagal Memuat Roster', err.message, 'error');
  }
}

function setRosterStatus(tekId, timId, statusVal) {
  if (!canManageData()) return;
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

// Penugasan operasional bersifat harian. Mapping master tetap menjadi home team;
// perubahan di roster hanya berlaku untuk tanggal yang sedang dibuka.
function setRosterTeam(tekId, newTimId) {
  if (!canManageData()) return;
  const home = getTeamByTeknisiId(tekId);
  const existingRoster = (rosterHistoryByDateMap.get(currentRosterDate) || todayRoster).find(r => r.teknisi_id === tekId);
  const cur = rosterDraftMap[tekId] || { tim_id: existingRoster?.tim_id ?? home?.id ?? null, status_hadir: existingRoster?.status_hadir || 'HADIR', catatan: existingRoster?.catatan || '' };
  const previousTeamId = cur.tim_id || home?.id || null;
  const nextTeamId = newTimId || null;
  if (previousTeamId !== nextTeamId) {
    const prior = rosterTeamChangeDrafts[tekId];
    rosterTeamChangeDrafts[tekId] = {
      teknisi_id: tekId,
      home_team_id: home?.id || null,
      old_team_id: prior ? prior.old_team_id : previousTeamId,
      new_team_id: nextTeamId
    };
  } else {
    delete rosterTeamChangeDrafts[tekId];
  }
  cur.tim_id = nextTeamId;
  rosterDraftMap[tekId] = cur;
  renderRosterTable();
}

function markAllRosterPresent() {
  if (!canManageData()) return;
  getScopedTeknisi().filter(t => t.is_active).forEach(t => {
    const mappedTeam = getTeamByTeknisiId(t.id);
    rosterDraftMap[t.id] = {
      tim_id: rosterDraftMap[t.id]?.tim_id || (mappedTeam ? mappedTeam.id : null),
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
  if (!canManageData()) return;
  const rows = [];
  getScopedTeknisi().filter(t => t.is_active).forEach(t => {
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
    const changeRows = Object.values(rosterTeamChangeDrafts).filter(x => x.old_team_id !== x.new_team_id).map(x => ({
      tanggal: currentRosterDate,
      teknisi_id: String(x.teknisi_id),
      home_team_id: x.home_team_id ? String(x.home_team_id) : null,
      old_team_id: x.old_team_id ? String(x.old_team_id) : null,
      new_team_id: x.new_team_id ? String(x.new_team_id) : null,
      changed_by: currentSession?.user?.id ? String(currentSession.user.id) : null
    }));
    if (changeRows.length) {
      const { error: historyError } = await sbClient.from('roster_penugasan_history').insert(changeRows);
      if (historyError) throw new Error(`Roster tersimpan, tetapi histori penugasan gagal dicatat: ${historyError.message}`);
    }
    rosterTeamChangeDrafts = {};
    upsertLocalRosterForDate(currentRosterDate, rows);
    if (currentRosterDate === getTodayYMD()) {
      seedRosterDraft(todayRoster);
    }
    refreshDropdownOptions();
    renderRosterTable();
    if (!document.getElementById('viewTeamAnalysis')?.classList.contains('hidden')) renderTeamAnalysis();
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

  const isAdmin = canManageData();
  const selSAs = isServiceAreaUser() ? [currentUserSA] : (tsRosterSA ? tsRosterSA.getValue() : []);
  const q = (document.getElementById('rosterSearch')?.value || '').trim().toLowerCase();
  const draftArr = getDraftRosterArray();
  const scopedTeams = getScopedTeams();

  const activeTeks = getScopedTeknisi().filter(t => t.is_active);
  let cHadir = 0, cBackup = 0, cOff = 0;
  activeTeks.forEach(t => {
    const d = rosterDraftMap[t.id];
    if (!d || !d.status_hadir) return;
    if (normalizeRosterStatus(d.status_hadir) === 'HADIR') cHadir++;
    else if (normalizeRosterStatus(d.status_hadir) === 'BACKUP') cBackup++;
    else cOff++;
  });
  let cFull = 0, cSolo = 0, cAbsen = 0;
  scopedTeams.filter(t => t.is_active !== false).forEach(t => {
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

  scopedTeams.filter(t => t.is_active !== false).forEach(tim => {
    if (selSAs.length > 0 && !selSAs.includes(tim.homebase_sa)) return;
    const members = activeTeks.filter(t => {
      const draft = rosterDraftMap[t.id];
      const effectiveTeamId = draft?.tim_id || getTeamByTeknisiId(t.id)?.id || null;
      return effectiveTeamId === tim.id;
    }).map(t => {
      const home = getTeamByTeknisiId(t.id);
      const homeMember = home ? getTeamMembersList(home.id).find(m => m.teknisi_id === t.id) : null;
      return { ...t, peran: homeMember?.peran || 'ANGGOTA', homeTeamName: home?.nama_tim || 'Tanpa Tim' };
    });
    const matchesQuery = !q || tim.nama_tim.toLowerCase().includes(q) ||
      members.some(m => m.nama.toLowerCase().includes(q) || String(m.nik || '').includes(q));
    if (!matchesQuery) return;

    const st = getTeamRosterStatus(tim.id, draftArr);
    if (members.length === 0) {
      const homeMembers = getTeamMembersList(tim.id).filter(m => m.is_active !== false);
      let emptyMsg = 'Belum ada teknisi.';
      let badgeHtml = rosterBadgeHtml(st);

      if (homeMembers.length > 0) {
        const movedInfo = homeMembers.map(hm => {
          const targetId = rosterDraftMap[hm.teknisi_id]?.tim_id;
          const targetTeam = targetId ? teamByIdMap.get(targetId)?.nama_tim : null;
          return targetTeam ? `${esc(hm.nama)} &rarr; ${esc(targetTeam)}` : esc(hm.nama);
        }).join(', ');
        emptyMsg = `Dipindahkan: <b class="ta-text-strong">${movedInfo}</b>`;
        badgeHtml = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border bg-[#5d87ff]/15 text-[#5d87ff] border-[#5d87ff]/30 whitespace-nowrap">DIPINDAH</span>`;
      }

      rowsHtml.push(`<tr class="ta-row opacity-80">
        <td class="py-3 px-3"><div class="font-bold ta-text-strong">${esc(tim.nama_tim)}</div><div class="mt-1">${badgeHtml}</div></td>
        <td class="py-3 px-3"><div class="font-semibold ta-text-strong">${esc(tim.homebase_sa)}</div></td>
        <td colspan="3" class="py-3 px-3 ta-text-muted text-[11px]">${emptyMsg}</td>
      </tr>`);
      return;
    }

    members.forEach((m, idx) => {
      const d = rosterDraftMap[m.id] || { status_hadir: '', catatan: '' };
      const curSt = d.status_hadir ? normalizeRosterStatus(d.status_hadir) : '';
      const btns = ROSTER_STATUSES.map(sv => `
        <button type="button" ${isAdmin ? '' : 'disabled'} onclick="setRosterStatus('${m.id}', '${tim.id}', '${sv}')"
          class="att-btn ${curSt === sv ? 'active-' + sv : ''}">${sv}</button>`).join('');
      rowsHtml.push(`<tr class="ta-row transition-colors ${idx === 0 ? 'border-t-2 ta-border' : ''}">
        <td class="py-2.5 px-3 align-middle">
          ${idx === 0 ? `<div class="font-bold ta-text-strong">${esc(tim.nama_tim)}</div><div class="mt-1">${rosterBadgeHtml(st)}</div>` : `<span class="text-[10px] ta-text-muted pl-2">↳ ${esc(tim.nama_tim)}</span>`}
        </td>
        <td class="py-2.5 px-3 align-middle">
          ${idx === 0 ? `<div class="font-semibold ta-text-strong">${esc(tim.homebase_sa)}</div>` : ''}
        </td>
        <td class="py-2.5 px-3 align-middle">
          <div class="font-semibold ta-text-strong">${esc(m.nama)}</div>
          <div class="text-[10px] ta-text-muted font-mono">${esc(m.nik || '-')} • ${esc(m.peran)}${m.homeTeamName !== tim.nama_tim ? ` • Home: ${esc(m.homeTeamName)}` : ''}</div>
          <select ${isAdmin ? '' : 'disabled'} onchange="setRosterTeam('${m.id}', this.value)" class="mt-1 w-full max-w-[190px] px-2 py-1 text-[10px] ta-input rounded-md">
            <option value="">Ikuti Mapping Tim</option>
            ${scopedTeams.filter(x => x.is_active !== false).map(x => `<option value="${esc(x.id)}" ${x.id === (d.tim_id || getTeamByTeknisiId(m.id)?.id) ? 'selected' : ''}>${esc(x.nama_tim)}</option>`).join('')}
          </select>
        </td>
        <td class="py-2.5 px-3 align-middle"><div class="flex flex-wrap gap-1">${btns}</div></td>
        <td class="py-2.5 px-3 align-middle">
          <input type="text" ${isAdmin ? '' : 'disabled'} value="${esc(d.catatan || '')}"
            oninput="setRosterNote('${m.id}', '${tim.id}', this.value)"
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
  if ((selSAs.length === 0 || isServiceAreaUser()) && unmapped.length > 0) {
    unmapped.forEach((t, idx) => {
      const d = rosterDraftMap[t.id] || { status_hadir: '', catatan: '' };
      const curSt = d.status_hadir ? normalizeRosterStatus(d.status_hadir) : '';
      const btns = ROSTER_STATUSES.map(sv => `
        <button type="button" ${isAdmin ? '' : 'disabled'} onclick="setRosterStatus('${t.id}', '', '${sv}')"
          class="att-btn ${curSt === sv ? 'active-' + sv : ''}">${sv}</button>`).join('');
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
    : renderTableEmptyHtml(5, 'Belum ada data roster', 'Tambahkan tim dan teknisi atau ubah filter pencarian.', 'fa-clipboard-user');
}

function renderTeamMappingTable() {
  const tbody = document.getElementById('teamMappingBody');
  if (!tbody) return;
  const isAdmin = canManageData();
  const selSAs = isServiceAreaUser() ? [currentUserSA] : (tsMapSA ? tsMapSA.getValue() : []);
  const q = (document.getElementById('mapSearch')?.value || '').trim().toLowerCase();

  const filtered = getScopedTeams().filter(t => {
    if (selSAs.length > 0 && !selSAs.includes(t.homebase_sa)) return false;
    if (q) {
      const members = getTeamMembersList(t.id).map(m => m.nama).join(' ');
      if (!`${t.nama_tim} ${t.homebase_sa} ${t.mitra || ''} ${members}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = renderTableEmptyHtml(9, 'Belum ada mapping tim', 'Buat tim baru melalui tombol Tambah Tim atau ubah filter.', 'fa-diagram-project');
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
  if (isServiceAreaUser()) {
    tsTmArea.setValue(currentUserSA, true);
    tsTmArea.disable();
  } else {
    tsTmArea.enable();
    tsTmArea.setValue(existing?.homebase_sa ? normalizeSAName(existing.homebase_sa) : 'SA TEGAL', true);
  }

  const tekOptions = getScopedTeknisi().filter(t => t.is_active).map(t => {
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
    homebase_sa: isServiceAreaUser() ? currentUserSA : ((tsTmArea ? tsTmArea.getValue() : 'SA TEGAL') || 'SA TEGAL'),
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

// ==================== ANALYTICS OVERVIEW (KPRO INDIHOME — 4 SERVICE AREA) ====================
function isKproIndihome(order) {
  if (isOrbitOrder(order)) return false;
  const prod = getOrderProductName(order).toUpperCase();
  const sc = String(order.sc_normalized || '').toUpperCase();
  return prod === 'INDIHOME' || /^(AO|MO|DO|PDA)/.test(sc);
}

// Parameter Pasang Baru IndiHome (non-PDA, non-Orbit), selaras antara Monitoring, Ringkasan SA, KPI, dan PS/RE Harian
function isKproPsbIndihome(order) {
  const sc = String(order.sc_normalized || order.sc || '').toUpperCase();
  if (sc.includes('PDA')) return false;
  return getPsBucket(order) === 'INDIHOME';
}

// Status PS & tanggal PS terpadu: BIMA utama, KPRO/XPRO pendukung saat BIMA tertunda, Manual tetap diakui
function isKproOfficialPs(order) {
  return getEffectiveStatus(order) === 'PS';
}

function getKproOfficialPsDate(order) {
  return getEffectivePsDate(order);
}

function getKproAnalyticsStatus(order) {
  return getEffectiveStatus(order);
}

function renderOverviewAnalytics() {
  if (typeof ApexCharts === 'undefined') return;
  const now = new Date();
  const selYear = Number(tsOvYear?.getValue() || now.getFullYear());
  const selMonth = Number(tsOvMonth?.getValue() || (now.getMonth() + 1));

  const isCurrentMonthYear = (selYear === now.getFullYear() && selMonth === (now.getMonth() + 1));
  const lastDayOfSelMonth = new Date(selYear, selMonth, 0).getDate();
  const endDay = isCurrentMonthYear ? now.getDate() : lastDayOfSelMonth;

  const startDate = new Date(selYear, selMonth - 1, 1, 0, 0, 0, 0);
  const endDate = new Date(selYear, selMonth - 1, endDay, 23, 59, 59, 999);

  const lbl = document.getElementById('analyticsPeriodLabel');
  if (lbl) lbl.textContent = endDay === 1
    ? `1 ${MONTH_NAMES[selMonth - 1]} ${selYear}`
    : `1 – ${endDay} ${MONTH_NAMES[selMonth - 1]} ${selYear}`;

  const sourceOrders = allOrders || window.__kawalAllOrdersV40 || [];
  const inPeriod = (val) => {
    if (!val) return false;
    const d = new Date(val);
    return !isNaN(d) && d >= startDate && d <= endDate;
  };

  const eligibleBase = sourceOrders.filter(o => KAWAL_V40.saList.includes(getOrderSaV40(o)) && isKproPsbIndihome(o));
  // RE: basis date_created pada periode berjalan (selaras dengan kolom RE KPI Provisioning)
  const reOrders = eligibleBase.filter(o => inPeriod(o.date_created));
  // PS: status resmi COMPWORK/COMPLETE dengan tanggal PS pada periode berjalan (selaras dengan kolom PS KPI Provisioning)
  const psOrders = eligibleBase.filter(o => isKproOfficialPs(o) && inPeriod(getKproOfficialPsDate(o)));

  const globalPareto = buildGroupedParetoDataV40(reOrders);

  document.getElementById('ovTotalBadge').textContent = reOrders.length;
  document.getElementById('ovPsBadge').textContent = psOrders.length;
  document.getElementById('ovKendalaBadge').textContent = globalPareto.totalKendalaOrders;

  const { dark, gridColor, foreColor, surface: donutStroke } = getChartThemeTokens();
  const baseChart = { fontFamily: 'Plus Jakarta Sans, sans-serif', foreColor, toolbar: { show: false } };

  try {
    const saNames = ['SA PEKALONGAN', 'SA PEMALANG', 'SA TEGAL', 'SA BREBES'];
    const psData = saNames.map(sa => psOrders.filter(o => getOrderSaV40(o) === sa).length);
    const openData = saNames.map(sa => reOrders.filter(o => getOrderSaV40(o) === sa && ['OPEN', 'OGP'].includes(getKproAnalyticsStatus(o))).length);
    const kendalaData = saNames.map(sa => reOrders.filter(o => getOrderSaV40(o) === sa && getKproAnalyticsStatus(o) === 'KENDALA').length);
    const canceledData = saNames.map(sa => reOrders.filter(o => getOrderSaV40(o) === sa && getKproAnalyticsStatus(o) === 'CANCELED').length);

    if (chartSaBar) { chartSaBar.destroy(); chartSaBar = null; }
    chartSaBar = new ApexCharts(document.querySelector('#chartSaBar'), {
      chart: { ...baseChart, type: 'bar', height: 310 },
      theme: { mode: dark ? 'dark' : 'light' },
      series: [
        { name: 'PS', data: psData },
        { name: 'Open', data: openData },
        { name: 'Kendala', data: kendalaData },
        { name: 'CANCELED', data: canceledData }
      ],
      colors: ['#13deb9', '#5d87ff', '#ffae1f', '#94a3b8'],
      plotOptions: { bar: { borderRadius: 6, borderRadiusApplication: 'end', columnWidth: '46%' } },
      dataLabels: { enabled: false },
      xaxis: { categories: saNames, axisBorder: { color: gridColor }, axisTicks: { color: gridColor } },
      grid: { borderColor: gridColor, strokeDashArray: 4 },
      legend: { position: 'top', horizontalAlign: 'right' },
      noData: { text: 'Tidak ada data', style: { color: foreColor } }
    });
    chartSaBar.render();

    const statusLabels = ['PS', 'OPEN', 'KENDALA', 'BELUM PI', 'CANCELED'];
    const statusSeries = [
      psOrders.length,
      reOrders.filter(o => ['OPEN', 'OGP'].includes(getKproAnalyticsStatus(o))).length,
      reOrders.filter(o => getKproAnalyticsStatus(o) === 'KENDALA').length,
      reOrders.filter(o => getKproAnalyticsStatus(o) === 'BELUM PI').length,
      reOrders.filter(o => getKproAnalyticsStatus(o) === 'CANCELED').length
    ];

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

    if (chartSubErrorPareto) { chartSubErrorPareto.destroy(); chartSubErrorPareto = null; }
    if (chartErrorCodePareto) { chartErrorCodePareto.destroy(); chartErrorCodePareto = null; }
    renderGlobalParetoV40(reOrders);
  } catch (err) {
    console.error('Chart render error:', err);
  }
  renderSaSummaryMatrixV40(sourceOrders);
  renderKpiProvTableV40(sourceOrders);
  renderPsReDailyTableV40(sourceOrders);
  renderSaParetoV40(reOrders);
}

// Klik bucket SLA: filter tetap mengikuti tab jenis transaksi yang sedang aktif.
function applySlaBucketFilter(bucket) {
  activeCardFilter = null;
  filterAtensiOnly = false;
  suppressFilterEvents = true;
  try {
    if (tsSlaPriority) {
      const current = tsSlaPriority.getValue();
      if (current.length === 1 && current[0] === bucket) tsSlaPriority.clear(true);
      else tsSlaPriority.setValue([bucket], true);
    }
    if (tsStatus) tsStatus.clear(true);
    if (document.getElementById('searchInput')) document.getElementById('searchInput').value = '';
  } finally { suppressFilterEvents = false; }
  currentPage = 1;
  syncAllSearchClearBtns();
  updateSummaryAndTabCounts();
  renderTable();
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
  const sas = isServiceAreaUser() ? [currentUserSA] : (tsSA ? tsSA.getValue() : []);
  const wzs = tsWz ? tsWz.getValue() : [];
  const tims = tsTim ? tsTim.getValue() : [];
  const sts = tsStatus ? tsStatus.getValue() : [];
  const slas = tsSlaPriority ? tsSlaPriority.getValue() : [];
  const kds = tsKendalaFilter ? tsKendalaFilter.getValue() : [];
  const prs = tsProduct ? tsProduct.getValue() : [];

  const sumBounds = activeCardFilter ? getSummaryDateBounds() : null;
  const sumMonth = activeCardFilter?.type === 'sisa_open' ? getSummaryMonthBounds() : null;

  return getScopedOrders().filter(o => {
    const sa = getOrderSA(o);
    const timName = getOrderTeamName(o);
    if (filterAtensiOnly && !needsWorkfailAttention(o)) return false;

    if (activeCardFilter) {
      const cf = activeCardFilter;
      if (cf.type === 'ta_status') {
        if (currentCategory !== 'ALL' && getOrderCategory(o) !== currentCategory) return false;
        const taStart = cf.start ? new Date(cf.start) : null;
        const taEnd = cf.end ? new Date(cf.end) : null;
        const tk = cf.teamKey || '';
        const entries = getOrderTeamAnalysisEntries_(o, taStart, taEnd);
        if (entries.length === 0) return false;

        const matched = entries.some(entry => {
          const teamOk = tk === '__UNASSIGNED__'
            ? !entry.team && !entry.teamName
            : (!tk || entry.teamName === tk);
          if (!teamOk) return false;
          if (cf.value && entry.status !== cf.value) return false;
          return true;
        });
        if (!matched) return false;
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
    if (slas.length > 0) {
      const effStForSla = getEffectiveStatus(o);
      if (sts.length === 0 && (effStForSla === 'PS' || effStForSla === 'CANCELED')) return false;
      if (!slas.includes(getSlaPriority(o).bucket)) return false;
    }
    if (kds.length > 0 && !kds.includes(o.kendala_sub)) return false;
    if (prs.length > 0 && !prs.includes(getOrderProductName(o))) return false;
    if (q) {
      const hay = [
        o.sc_normalized, o.secondary_ref, o.service_no, o.customer_name,
        o.odp_display, getOrderProductName(o), o.teknisi_nama, timName, o.kendala_sub, getKendalaCategory(o.kendala_sub) || o.kendala_kategori, sa,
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
    tbody.innerHTML = renderTableEmptyHtml(12, 'Tidak ada order yang sesuai', 'Ubah periode, kategori transaksi, atau reset filter untuk melihat seluruh order.', 'fa-table-list');
  } else {
    tbody.innerHTML = slice.map((o, idx) => {
      const wos = Array.isArray(o.workorders) ? [...o.workorders].sort(compareWoAsc) : [];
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

      const kproErrChip = (o.kpro_error_code || o.kpro_suberror_code)
        ? `<div class="mb-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold tile-blue text-[#5d87ff]">KPRO: ${esc(o.kpro_error_code || '-')} / ${esc(o.kpro_suberror_code || '-')}</span></div>` : '';
      const xproErrChip = !o.kpro_suberror_code && o.xpro_suberror
        ? `<div class="mb-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold tile-cyan text-[#0e88c2]">XPRO: ${esc(o.xpro_suberror)}</span></div>` : '';
      const kendalaChip = atensiBadge + kproErrChip + xproErrChip + (o.kendala_sub
        ? `<div class="mb-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold tile-amber text-[#d98a00]">${esc(o.kendala_sub)}</span> <span class="text-[9px] ta-text-muted">${esc(getKendalaCategory(o.kendala_sub) || o.kendala_kategori || '')}</span></div>` : '');

      const previewTxt = o.catatan_teknisi || o.engineer_memo_short || o.engineer_memo_full || o.kpro_engineer_memo || o.xpro_memo || o.xpro_comment || '';
      const memoPreview = previewTxt
        ? `<div class="text-[10px] ta-text-muted mt-1 truncate max-w-[195px]" title="${esc(previewTxt)}"><i class="fa-regular fa-note-sticky mr-0.5 text-[#5d87ff]"></i> ${esc(previewTxt)}</div>` : '';

      const teamObj = getOrderTeam(o);
      const teamName = getOrderTeamName(o);
      const teamRosterDot = teamObj ? (() => {
        const rs = getTeamRosterStatus(teamObj.id, todayRoster);
        const col = rs.code === 'FULL' ? '#13deb9' : (rs.code === 'SOLO' ? '#ffae1f' : (rs.code === 'ABSEN' ? '#fa896b' : '#94a3b8'));
        return `<span class="inline-block w-1.5 h-1.5 rounded-full mr-1" style="background:${col}" title="${esc(rs.label)}"></span>`;
      })() : '';

      const allTeamTechNames = teamObj ? getEffectiveTeamMembersList(teamObj.id).map(m => m.nama) : [];
      const displayedTechNames = [...new Set([...(o.teknisi_nama ? String(o.teknisi_nama).split(/[,/|]+/).map(x => x.trim()).filter(Boolean) : []), ...allTeamTechNames])];
      const teamCellHtml = teamName
        ? `<div class="font-bold ta-text-strong flex items-center">${teamRosterDot}${esc(teamName)}</div>
           <div class="text-[10px] ta-text-muted mt-0.5 whitespace-normal">${esc(displayedTechNames.join(' / '))}</div>`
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
            ${canManageOrder(o) && (stInfo.status === 'OPEN' || stInfo.status === 'OGP') ? (() => {
              const isBusy = pendingOgpScs.has(o.sc_normalized);
              const isOgp = stInfo.status === 'OGP';
              const cls = isBusy
                ? 'border-[#49beff]/60 bg-[#49beff]/20 text-[#0e88c2] opacity-70 cursor-not-allowed'
                : (isOgp ? 'border-[#49beff] bg-[#49beff] text-white' : 'ta-border ta-subtle ta-text-muted hover:bg-[#49beff] hover:border-[#49beff] hover:text-white');
              const icon = isBusy ? 'fa-spinner fa-spin' : 'fa-bolt';
              const tip = isBusy ? 'Menyimpan...' : (isOgp ? 'Batalkan OGP' : 'Tandai OGP');
              return `<button type="button" ${isBusy ? 'disabled' : ''} data-sc="${scSafe}" onclick="quickToggleOgp(this.dataset.sc)" class="w-7 h-7 rounded-md border ${cls} inline-flex items-center justify-center transition" title="${tip}">
                <i class="fa-solid ${icon} text-[10px]"></i>
              </button>`;
            })() : ''}
            <button type="button" data-sc="${scSafe}" onclick="openEditDrawer(this.dataset.sc)" class="w-7 h-7 rounded-md border ta-border ta-subtle hover:bg-[#5d87ff] hover:border-[#5d87ff] ta-text-muted hover:text-white inline-flex items-center justify-center transition" title="Detail">
              <i class="fa-solid ${canManageOrder(o) ? 'fa-pen text-[10px]' : 'fa-eye text-[10px]'}"></i>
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
  if (o.catatan_teknisi || o.engineer_memo_full) notes.push(`<div><span class="font-semibold ta-text-strong">Catatan Teknisi / Memo:</span> ${esc(o.catatan_teknisi || o.engineer_memo_full)}</div>`);
  if (o.xpro_kelompok_status || o.status_xpro) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Status:</span> ${esc(o.xpro_kelompok_status || '-')} / ${esc(o.status_xpro || '-')}</div>`);
  if (isHsiOrder(o) && o.booking_date_xpro) notes.push(`<div><span class="font-semibold ta-text-strong">TANGGAL_MANJA:</span> ${fmtDate(o.booking_date_xpro)}</div>`);
  if (o.xpro_suberror) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Sub-Error:</span> ${esc(o.xpro_suberror)}</div>`);
  if (o.xpro_memo) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Memo:</span> ${esc(o.xpro_memo)}</div>`);
  if (o.xpro_comment) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Comment:</span> ${esc(o.xpro_comment)}</div>`);
  const sysInfo = getSystemStatusInfo(o);
  const manualSuperseded = isManualStatusSuperseded(o, sysInfo);
  const woList = Array.isArray(o.workorders) ? [...o.workorders].sort(compareWoAsc) : [];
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
        <span class="absolute left-0 top-1.5 w-2.5 h-2.5 rounded-full ${dotColor} ring-2 ring-[var(--surface)]"></span>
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
    const extraNotes = [];
    if (woLatest.ignoredCanceled > 0) extraNotes.push(`${woLatest.ignoredCanceled} CANCELED`);
    if (woLatest.ignoredPreAct > 0) extraNotes.push(`${woLatest.ignoredPreAct} Validasi ODP`);
    if (woLatest.ignoredPlaceholder > 0) extraNotes.push(`${woLatest.ignoredPlaceholder} WAPPR induk`);
    const skipStr = extraNotes.length ? ` • ${extraNotes.join(', ')} diabaikan` : '';
    notes.unshift(`<div><span class="font-semibold ta-text-strong">WO Acuan:</span> <span class="font-mono">${esc(woLatest.wo_number)}</span> → ${esc(woLatest.status)}${skipStr}</div>`);
  }
  notes.unshift(`<div><span class="font-semibold ta-text-strong">Status File:</span> ${esc(sysInfo.status)} (${esc(sysInfo.source)})</div>`);
  if (manualSuperseded) {
    notes.push(`<div class="text-[#0fa98c]"><i class="fa-solid fa-circle-check mr-1"></i>Terkonfirmasi dari ${esc(sysInfo.source)}.</div>`);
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

  const readOnly = !canManageOrder(o);
  document.getElementById('btnSaveOrderManual')?.classList.toggle('hidden', readOnly);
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
  const targetOrder = allOrders.find(x => x.sc_normalized === activeEditSC);
  if (!canManageOrder(targetOrder)) {
    Swal.fire('Akses Ditolak', 'Anda tidak memiliki izin mengubah order ini.', 'warning');
    return;
  }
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
  if (view === 'users' && !isAdminUser()) {
    view = 'orders';
  }
  const views = {
    orders: 'viewOrders',
    teamAnalysis: 'viewTeamAnalysis',
    overview: 'viewOverview',
    teamRoster: 'viewTeamRoster',
    teknisi: 'viewTeknisi',
    users: 'viewUsers'
  };
  const navs = {
    orders: 'navOrders',
    teamAnalysis: 'navTeamAnalysis',
    overview: 'navOverview',
    teamRoster: 'navTeamRoster',
    teknisi: 'navTeknisi',
    users: 'navUsers'
  };
  const titles = {
    orders: 'Monitoring Order',
    teamAnalysis: 'Analisa Tim',
    overview: 'Analytics',
    teamRoster: 'Tim & Roster',
    teknisi: 'Teknisi',
    users: 'Manajemen User'
  };
  const descs = {
    orders: 'Pantau status aktivasi, prioritas SLA, kendala lapangan, dan prognosa PS harian.',
    teamAnalysis: 'Evaluasi produktivitas, conversion rate, dan pembobotan PS per tim maupun teknisi.',
    overview: 'Ringkasan Service Area, KPI Provisioning, tren PS/RE harian, dan pareto kendala.',
    teamRoster: 'Kelola daftar kehadiran harian dan pemetaan komposisi tim lapangan.',
    teknisi: 'Kelola master data teknisi, NIK, Service Area, dan status keaktifan.',
    users: 'Kelola akun pengguna, role akses, batas Service Area, dan keamanan password.'
  };

  Object.entries(views).forEach(([k, id]) => document.getElementById(id)?.classList.toggle('hidden', k !== view));
  Object.entries(navs).forEach(([k, id]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    const isAdminNav = k === 'users';
    const hiddenCls = isAdminNav && !isAdminUser() ? ' hidden' : '';
    const extraPrefix = isAdminNav ? 'admin-strict-only ' : '';
    btn.className = k === view
      ? `${extraPrefix}nav-btn nav-btn-active w-full flex items-center gap-3 px-3.5 py-2.5 text-[13px] cursor-pointer${hiddenCls}`
      : `${extraPrefix}nav-btn nav-btn-idle w-full flex items-center gap-3 px-3.5 py-2.5 text-[13px] cursor-pointer${hiddenCls}`;
  });

  const viewTitle = titles[view] || 'KAWAL';
  document.getElementById('pageTitle').textContent = viewTitle;
  const bTitle = document.getElementById('pageBannerTitle');
  if (bTitle) bTitle.textContent = viewTitle;
  const bCrumb = document.getElementById('pageBreadcrumb');
  if (bCrumb) bCrumb.textContent = viewTitle;
  const bDesc = document.getElementById('pageBannerDesc');
  if (bDesc) bDesc.textContent = descs[view] || '';
  toggleMobileSidebar(false);

  if (view === 'orders') { updateSummaryAndTabCounts(); renderTable(); }
  if (view === 'overview') setTimeout(() => renderOverviewAnalytics(), 60);
  if (view === 'teamAnalysis') setTimeout(() => renderTeamAnalysis(), 60);
  if (view === 'teamRoster') { renderRosterTable(); renderTeamMappingTable(); }
  if (view === 'teknisi') renderTeknisiTable();
  if (view === 'users' && isAdminUser()) loadManagedUsers();
}

// ==================== MASTER TEKNISI ====================
function renderTeknisiTable() {
  const canEdit = canManageData();
  const tbody = document.getElementById('teknisiTableBody');
  const baseList = getScopedTeknisi();
  const q = (document.getElementById('tekSearch')?.value || '').trim().toLowerCase();
  const list = q ? baseList.filter(t => {
    const tim = getTeamByTeknisiId(t.id);
    const hay = `${t.nik || ''} ${t.nama || ''} ${getTeknisiSA(t)} ${tim?.nama_tim || ''}`.toLowerCase();
    return hay.includes(q);
  }) : baseList;

  const badge = document.getElementById('tekCountBadge');
  if (badge) badge.textContent = String(list.length);

  if (!list.length) {
    tbody.innerHTML = renderTableEmptyHtml(
      canEdit ? 7 : 6,
      q ? 'Teknisi tidak ditemukan' : 'Belum ada data teknisi',
      q ? 'Coba kata kunci NIK, nama, atau tim yang berbeda.' : 'Tambahkan teknisi baru melalui tombol Tambah Teknisi.',
      'fa-users-gear'
    );
    return;
  }
  tbody.innerHTML = list.map((t, i) => {
    const tim = getTeamByTeknisiId(t.id);
    const rel = allTeamMembers.find(m => m.teknisi_id === t.id);
    const saName = getTeknisiSA(t);
    const timHtml = tim
      ? `<span class="px-2.5 py-0.5 rounded-md tile-blue text-[#5d87ff] text-[10px] font-bold">${esc(tim.nama_tim)}</span> <span class="text-[10px] ta-text-muted">${esc(rel?.peran || '')}</span>`
      : '<span class="ta-text-muted">—</span>';
    return `<tr class="ta-row transition-colors">
      <td class="py-2.5 px-4 text-center ta-text-muted font-mono tabular-nums">${i + 1}</td>
      <td class="py-2.5 px-4 font-mono ta-text-muted">${esc(t.nik || '-')}</td>
      <td class="py-2.5 px-4 font-semibold ta-text-strong">${esc(t.nama)}</td>
      <td class="py-2.5 px-4 font-medium ta-text-strong">${esc(saName || '—')}</td>
      <td class="py-2.5 px-4">${timHtml}</td>
      <td class="py-2.5 px-4">
        <span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border ${t.is_active ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25' : 'ta-subtle ta-text-muted ta-border'}">
          ${t.is_active ? 'AKTIF' : 'NONAKTIF'}
        </span>
      </td>
      ${canEdit ? `<td class="py-2.5 px-4 text-right space-x-1">
        <button type="button" onclick="openTeknisiModal('${t.id}')" class="w-7 h-7 rounded-md border ta-border ta-surface hover:border-[#5d87ff] ta-text-muted hover:text-[#5d87ff] inline-flex items-center justify-center transition"><i class="fa-solid fa-pen text-[10px]"></i></button>
        <button type="button" data-id="${t.id}" data-nama="${esc(t.nama)}" onclick="deleteTeknisi(this.dataset.id, this.dataset.nama)" class="w-7 h-7 rounded-md border ta-border ta-surface hover:border-rose-600 ta-text-muted hover:text-rose-600 inline-flex items-center justify-center transition"><i class="fa-solid fa-trash text-[10px]"></i></button>
      </td>` : ''}
    </tr>`;
  }).join('');
}

async function openTeknisiModal(editId = null) {
  if (!canManageData()) return;
  const existing = editId ? allTeknisi.find(t => t.id === editId) : null;
  const defaultSa = isServiceAreaUser()
    ? currentUserSA
    : (existing ? (getTeknisiSA(existing) || 'SA TEGAL') : 'SA TEGAL');
  const saDisabled = isServiceAreaUser() ? 'disabled' : '';
  const saOptionsHtml = SA_LIST.map(sa =>
    `<option value="${sa}" ${sa === defaultSa ? 'selected' : ''}>${sa}</option>`
  ).join('');

  const { value: formValues } = await Swal.fire({
    title: existing ? 'Edit Teknisi' : 'Tambah Teknisi',
    html: `
      <div class="text-left space-y-3 mt-2">
        <div>
          <label class="block text-xs font-medium mb-1">NIK</label>
          <input id="swalNik" class="w-full px-3 py-2 text-sm ta-input" placeholder="16001983" value="${esc(existing?.nik || '')}">
        </div>
        <div>
          <label class="block text-xs font-medium mb-1">Nama Teknisi</label>
          <input id="swalNama" class="w-full px-3 py-2 text-sm ta-input" placeholder="NAMA LENGKAP" value="${esc(existing?.nama || '')}">
        </div>
        <div>
          <label class="block text-xs font-medium mb-1">Service Area</label>
          <select id="swalSa" ${saDisabled} class="w-full px-3 py-2 text-sm ta-input">${saOptionsHtml}</select>
        </div>
      </div>
    `,
    focusConfirm: false, showCancelButton: true,
    confirmButtonText: 'Simpan', cancelButtonText: 'Batal',
    preConfirm: () => {
      const nama = document.getElementById('swalNama').value.trim().toUpperCase();
      if (!nama) return Swal.showValidationMessage('Nama teknisi wajib diisi');
      const nik = document.getElementById('swalNik').value.trim() || null;
      const service_area = isServiceAreaUser()
        ? currentUserSA
        : (document.getElementById('swalSa')?.value || 'SA TEGAL');
      return { nik, nama, service_area, is_active: true };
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
// KAWAL v40 ADDON — Last Data Date, SA Summary Matrix (IndiHome, HSI,
// DATIN, TIF, ORBIT, PDA, MO, DO, Lainnya + OGP), Jenis Transaksi Fix,
// VALSTART -> OGP (no Belum WORKFAIL), All Teknisi Names, Aging Filter,
// KPI Provisioning Table (TTI/FFG/TTR FFG/PS-RE) & Manual FFG Upload
// =====================================================================

const KAWAL_V40 = {
  saList: ['SA PEKALONGAN', 'SA PEMALANG', 'SA TEGAL', 'SA BREBES'],
  buckets: ['INDIHOME', 'HSI', 'DATIN', 'TIF', 'ORBIT', 'PDA', 'MO', 'DO', 'LAINNYA'],
  ffgRows: [],
  ffgncRows: [],
  syncMeta: {},
  expandedSa: {},
  stoToSa: {
    PKL: 'SA PEKALONGAN', BTG: 'SA PEKALONGAN', SBA: 'SA PEKALONGAN', BDY: 'SA PEKALONGAN',
    KDW: 'SA PEMALANG', KJE: 'SA PEMALANG', PML: 'SA PEMALANG', RDD: 'SA PEMALANG', CMA: 'SA PEMALANG',
    TEG: 'SA TEGAL', MGN: 'SA TEGAL', SLW: 'SA TEGAL', ADW: 'SA TEGAL', BLU: 'SA TEGAL',
    BRB: 'SA BREBES', BMU: 'SA BREBES', BKA: 'SA BREBES', KTM: 'SA BREBES', TTL: 'SA BREBES'
  }
};

function resolveJenisTransaksiV40(sc, crmOrderType) {
  const scUp = String(sc || '').toUpperCase().trim();
  const crmUp = String(crmOrderType || '').toUpperCase().trim();
  if (/^PDA/i.test(scUp) || scUp.includes('PDA')) return 'Pindah Alamat';
  if (/^MO/i.test(scUp)) return 'Modifikasi';
  if (/^DO/i.test(scUp)) return 'Cabut/DO';
  if (crmUp === 'CREATE') return 'Pasang Baru';
  return crmUp || 'Lainnya';
}

function getPsBucketV40(o) {
  const sc = String(o.sc_normalized || o.sc || o.order_id || '').toUpperCase().trim();
  const crm = String(o.crm_order_type || o.crmordertype || o.effective_crm_type || '').toUpperCase().trim();
  const prod = String(o.product_name || o.produk || o.package_name || '').toUpperCase();
  if (sc.includes('PDA') || crm === 'MIGRATE' || crm === 'PDA') return 'PDA';
  if (sc.startsWith('MO') || crm === 'MODIFY' || crm === 'MO') return 'MO';
  if (sc.startsWith('DO') || crm === 'DISCONNECT' || crm === 'DO') return 'DO';
  if (prod.includes('ORBIT')) return 'ORBIT';
  if (prod.includes('VULA') || prod.includes('BITSTREAM') || prod.includes('METRONEXIA') || sc.startsWith('TIF')) return 'TIF';
  if (prod.includes('ASTINET') || prod.includes('VPN') || prod.includes('METRO') || prod.includes('OLO')) return 'DATIN';
  if (prod.includes('WIFI') || prod.includes('HSI') || sc.startsWith('SC')) return 'HSI';
  if (prod.includes('INDIHOME') || sc.startsWith('AO') || crm === 'CREATE') return 'INDIHOME';
  return 'LAINNYA';
}

function isOgpStatusV40(o) {
  const statuses = [o.status_wo, o.status_kpro, o.status_xpro, o.raw_status, o.status].map(v => String(v || '').toUpperCase().trim());
  return statuses.some(st => ['VALSTART', 'ACTIVATE', 'OGP', 'PROGRESS', 'INSTCOMP', 'ACTCOMP', 'VALCOMP'].some(k => st.includes(k)));
}

function isPsStatusV40(o) {
  const statuses = [o.status_wo, o.status_kpro, o.raw_status, o.status].map(v => String(v || '').toUpperCase().trim());
  return statuses.some(st => st === 'COMPWORK' || st === 'COMPLETE' || st === 'PS' || st === 'COMPLETED');
}

function shouldSuppressBelumWorkfailV40(o) {
  const statuses = [o.status_wo, o.status_kpro, o.status_xpro, o.raw_status, o.status].map(v => String(v || '').toUpperCase().trim());
  return statuses.some(st => ['VALSTART', 'ACTIVATE', 'COMPWORK', 'COMPLETE', 'OGP', 'PROGRESS', 'INSTCOMP', 'ACTCOMP', 'VALCOMP', 'PI ULANG', 'PIULANG', 'REPI'].some(k => st.includes(k)));
}

function getOrderSaV40(o) {
  const saFromWz = getOrderSA(o);
  if (KAWAL_V40.saList.includes(saFromWz)) return saFromWz;
  const raw = String(o.service_area || o.sa || o.org_3 || '').toUpperCase().trim();
  if (raw.includes('PEKALONGAN')) return 'SA PEKALONGAN';
  if (raw.includes('PEMALANG')) return 'SA PEMALANG';
  if (raw.includes('BREBES')) return 'SA BREBES';
  if (raw.includes('TEGAL') || raw.includes('SLAWI')) return 'SA TEGAL';
  const sto = String(o.sto || o.workzone || '').toUpperCase().trim();
  return KAWAL_V40.stoToSa[sto] || normalizeSAName(o.org_3 || o.service_area || o.sa || 'LAINNYA');
}

function fmtShortDateV40(val) {
  if (!val) return '-';
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val).slice(0, 16);
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function renderLastDatesV40(orders) {
  const newest = (values) => {
    let best = null;
    let bestMs = 0;
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (!isValidOperationalDate(v)) continue;
      const ms = toTimeMs(v);
      if (ms > bestMs) {
        bestMs = ms;
        best = v;
      }
    }
    return best;
  };

  const rows = Array.isArray(orders) ? orders : [];
  // Prioritas 1: sync_metadata.last_data_date (max tanggal murni dari file terakhir yang diupload per sumber)
  // Prioritas 2 (fallback jika sync_metadata belum terisi): max kolom tanggal sumber di tabel orders
  const metaBima = isValidOperationalDate(KAWAL_V40.syncMeta.BIMA) ? KAWAL_V40.syncMeta.BIMA : null;
  const metaKpro = isValidOperationalDate(KAWAL_V40.syncMeta.KPRO) ? KAWAL_V40.syncMeta.KPRO : null;
  const metaXpro = isValidOperationalDate(KAWAL_V40.syncMeta.XPRO) ? KAWAL_V40.syncMeta.XPRO : null;

  const bimaVals = [];
  const kproVals = [];
  const xproVals = [];
  if (!metaBima || !metaKpro || !metaXpro) {
    for (let i = 0; i < rows.length; i++) {
      const o = rows[i];
      if (!o) continue;
      if (!metaBima && o.status_date) bimaVals.push(o.status_date);
      if (!metaKpro && o.status_date_kpro) kproVals.push(o.status_date_kpro);
      if (!metaXpro && o.last_updated_xpro) xproVals.push(o.last_updated_xpro);
    }
  }

  const bima = metaBima || newest(bimaVals);
  const kpro = metaKpro || newest(kproVals);
  const xpro = metaXpro || newest(xproVals);

  const setTxt = (id, label, val, tip) => {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = `${label}: ${fmtShortDateV40(val)}`;
      if (tip) el.title = tip;
    }
  };
  setTxt('lastDateBima', 'BIMA', bima, 'Max tanggal data file BIMA terakhir (Date Modified / Status Date / Date Created)');
  setTxt('lastDateKpro', 'KPRO', kpro, 'Max tanggal data file KPRO terakhir (STATUSDATE / DATECREATED)');
  setTxt('lastDateXpro', 'XPRO', xpro, 'Max tanggal data file XPRO terakhir (LAST_UPDATED_DATE / ORDER_DATE)');
}

KAWAL_V40.saMatrixOrders = [];
KAWAL_V40.saModalState = { sa: 'ALL', bucket: 'ALL', metric: 'ord', subFilter: 'ALL', rows: [] };
KAWAL_V40.saGroupFilter = 'ALL';
KAWAL_V40.saHideZeroCols = false;
KAWAL_V40.saLastOrders = [];

const SA_BUCKET_META = {
  INDIHOME: { label: 'IndiHome', accent: '#5d87ff', group: 'PSB_UTAMA' },
  HSI:      { label: 'HSI',      accent: '#0ea5e9', group: 'PSB_UTAMA' },
  DATIN:    { label: 'DATIN',    accent: '#6366f1', group: 'PSB_UTAMA' },
  TIF:      { label: 'TIF',      accent: '#8b5cf6', group: 'PSB_UTAMA' },
  ORBIT:    { label: 'Orbit',    accent: '#06b6d4', group: 'PSB_UTAMA' },
  PDA:      { label: 'PDA',      accent: '#f59e0b', group: 'NON_PSB' },
  MO:       { label: 'MO',       accent: '#ec4899', group: 'NON_PSB' },
  DO:       { label: 'DO',       accent: '#64748b', group: 'NON_PSB' },
  LAINNYA:  { label: 'Lainnya',  accent: '#94a3b8', group: 'NON_PSB' }
};

function setSaSummaryGroup(groupKey) {
  KAWAL_V40.saGroupFilter = ['ALL', 'PSB_UTAMA', 'NON_PSB'].includes(groupKey) ? groupKey : 'ALL';
  document.querySelectorAll('.sa-grp-btn').forEach(btn => {
    const isAct = btn.dataset.sagroup === KAWAL_V40.saGroupFilter;
    btn.className = isAct
      ? 'sa-grp-btn px-2.5 py-1 rounded-md bg-[#5d87ff] text-white transition cursor-pointer'
      : 'sa-grp-btn px-2.5 py-1 rounded-md ta-text-muted hover:text-[#5d87ff] transition cursor-pointer';
  });
  renderSaSummaryMatrixV40(KAWAL_V40.saLastOrders || allOrders || []);
}

function toggleSaSummaryHideZero() {
  KAWAL_V40.saHideZeroCols = !KAWAL_V40.saHideZeroCols;
  const btn = document.getElementById('btnSaToggleHideZero');
  const icon = document.getElementById('saHideZeroIcon');
  if (btn) {
    btn.className = KAWAL_V40.saHideZeroCols
      ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#5d87ff] bg-[#5d87ff]/15 text-[#5d87ff] text-[10.5px] font-semibold transition cursor-pointer'
      : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border ta-border ta-subtle ta-text-muted hover:border-[#5d87ff] hover:text-[#5d87ff] text-[10.5px] font-semibold transition cursor-pointer';
  }
  if (icon) {
    icon.className = KAWAL_V40.saHideZeroCols
      ? 'fa-solid fa-eye-slash text-[10px]'
      : 'fa-regular fa-eye-slash text-[10px]';
  }
  renderSaSummaryMatrixV40(KAWAL_V40.saLastOrders || allOrders || []);
}

function classifySaSummaryOrderV40(order, start, noon, end) {
  let dayBucket = classifyDayBucket(order, start, end);
  const effStatus = getEffectiveStatus(order);

  const crDate = order.date_created ? new Date(order.date_created) : null;
  const hasValidCr = Boolean(crDate && !isNaN(crDate.getTime()));

  const bkRaw = getEffectiveBookingDate(order);
  const bkDate = bkRaw ? new Date(bkRaw) : null;
  const hasValidBk = Boolean(bkDate && !isNaN(bkDate.getTime()));

  const stRaw = getEffectiveStatusDate(order);
  const stDate = stRaw ? new Date(stRaw) : null;
  const hasValidSt = Boolean(stDate && !isNaN(stDate.getTime()));

  // Sertakan order carryover aktif (OPEN / OGP) yang dibuat sebelum hari ini dan bukan jadwal masa depan (ORDER H+)
  if (dayBucket === null && (effStatus === 'OPEN' || effStatus === 'OGP')) {
    const createdBeforeToday = hasValidCr ? crDate < start : (hasValidBk ? bkDate < start : false);
    const isFutureBooking = hasValidBk && bkDate > end;
    if (createdBeforeToday && !isFutureBooking) {
      dayBucket = effStatus === 'OGP' ? 'OGP' : 'OPEN';
    }
  }

  if (dayBucket === null) return null;

  // Order Pagi: order carryover (< 00:00 hari ini) + order hari berjalan < 12:00
  // Order Siang: order hari berjalan >= 12:00
  const arrivalDate = hasValidCr ? crDate : (hasValidBk ? bkDate : (hasValidSt ? stDate : null));
  let isCarryover = false;
  let orderShift = 'PAGI';

  if (arrivalDate) {
    if (arrivalDate < start) {
      isCarryover = true;
      orderShift = 'PAGI';
    } else if (arrivalDate < noon) {
      isCarryover = false;
      orderShift = 'PAGI';
    } else {
      isCarryover = false;
      orderShift = 'SIANG';
    }
  }

  return { dayBucket, orderShift, isCarryover };
}

function renderSaSummaryMatrixV40(orders) {
  const tbody = document.getElementById('saSummaryMatrixBody');
  const thead = document.getElementById('saSummaryMatrixHead');
  const dateLbl = document.getElementById('saSummaryDateLbl');
  if (!tbody) return;

  KAWAL_V40.saLastOrders = orders || [];

  const makeEmptyCell = () => ({ ord: 0, pagi: 0, siang: 0, ps: 0, ogp: 0, kdl: 0 });
  const stats = {};
  const grand = {};
  KAWAL_V40.buckets.forEach(b => { grand[b] = makeEmptyCell(); });
  KAWAL_V40.saList.forEach(sa => {
    stats[sa] = {};
    KAWAL_V40.buckets.forEach(b => { stats[sa][b] = makeEmptyCell(); });
  });

  const now = new Date();
  if (dateLbl) {
    dateLbl.textContent = now.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const noon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const matrixRows = [];

  (orders || []).forEach(o => {
    const cls = classifySaSummaryOrderV40(o, start, noon, end);
    if (!cls) return;
    const { dayBucket, orderShift, isCarryover } = cls;

    const saPrimary = getOrderSA(o);
    const sa = stats[saPrimary] ? saPrimary : getOrderSaV40(o);
    const b = getPsBucket(o);
    if (!stats[sa] || !stats[sa][b]) return;

    matrixRows.push({ order: o, sa, bucket: b, dayBucket, orderShift, isCarryover });

    stats[sa][b].ord += 1;
    grand[b].ord += 1;
    if (orderShift === 'SIANG') {
      stats[sa][b].siang += 1;
      grand[b].siang += 1;
    } else {
      stats[sa][b].pagi += 1;
      grand[b].pagi += 1;
    }
    if (dayBucket === 'PS') { stats[sa][b].ps += 1; grand[b].ps += 1; }
    else if (dayBucket === 'OGP') { stats[sa][b].ogp += 1; grand[b].ogp += 1; }
    else if (dayBucket === 'KENDALA') { stats[sa][b].kdl += 1; grand[b].kdl += 1; }
  });

  KAWAL_V40.saMatrixOrders = matrixRows;

  // Filter kolom berdasarkan grup aktif + opsi Sembunyikan 0
  const groupKey = KAWAL_V40.saGroupFilter || 'ALL';
  const groupBuckets = KAWAL_V40.buckets.filter(b => {
    if (groupKey === 'ALL') return true;
    return SA_BUCKET_META[b]?.group === groupKey;
  });
  const visibleBuckets = KAWAL_V40.saHideZeroCols
    ? groupBuckets.filter(b => grand[b].ord > 0)
    : groupBuckets;

  const isFilteredGroup = groupKey !== 'ALL';
  const totalColLabel = isFilteredGroup
    ? (groupKey === 'PSB_UTAMA' ? 'TOTAL PSB' : 'TOTAL NON-PSB')
    : 'TOTAL';
  const totalBucketKey = isFilteredGroup ? `GROUP:${groupKey}` : 'ALL';

  // Render dynamic thead dengan garis aksen warna per grup & sticky kiri/kanan
  if (thead) {
    const groupHeadersHtml = visibleBuckets.length > 0
      ? visibleBuckets.map((b, idx) => {
          const meta = SA_BUCKET_META[b] || { label: b, accent: '#5d87ff' };
          const altCls = idx % 2 === 1 ? 'sa-grp-alt' : '';
          return `<th colspan="4" class="px-2 py-2 text-center border-r border-b ta-border whitespace-nowrap font-bold ${altCls}" style="border-top: 2px solid ${meta.accent}; color: ${meta.accent};">${esc(meta.label)}</th>`;
        }).join('')
      : `<th rowspan="2" class="px-4 py-2.5 text-center font-medium ta-text-muted border-r border-b ta-border normal-case">Semua kategori bernilai 0 hari ini</th>`;

    const subHeadersHtml = visibleBuckets.map((b, idx) => {
      const altCls = idx % 2 === 1 ? 'sa-grp-alt' : '';
      return `<th title="Order carryover + order hari ini sebelum 12.00" class="px-1.5 py-1.5 text-center font-semibold border-b ta-border min-w-[38px] ${altCls}">Pagi</th>` +
             `<th title="Order hari ini mulai 12.00 ke atas" class="px-1.5 py-1.5 text-center font-semibold border-b ta-border min-w-[38px] ${altCls}">Siang</th>` +
             `<th title="PS selesai (+N OGP)" class="px-1.5 py-1.5 text-center font-semibold border-b ta-border min-w-[44px] ${altCls}">PS</th>` +
             `<th title="Kendala hari ini" class="px-1.5 py-1.5 text-center font-semibold border-r border-b ta-border min-w-[38px] ${altCls}">Kdl</th>`;
    }).join('');

    thead.innerHTML = `
      <tr>
        <th rowspan="2" class="sa-sticky-left px-4 py-2.5 text-left font-bold border-b ta-border min-w-[148px] ta-text-strong">Service Area</th>
        ${groupHeadersHtml}
        <th colspan="4" class="sa-sticky-tot-head px-2 py-2 text-center font-bold ta-text-strong border-b ta-border border-t-2 border-t-slate-400 whitespace-nowrap">${totalColLabel}</th>
      </tr>
      <tr class="text-[9.5px]">
        ${subHeadersHtml}
        <th title="Order carryover + order hari ini sebelum 12.00" class="sa-sticky-tot-pagi px-1 py-1.5 text-center font-semibold border-b ta-border">Pagi</th>
        <th title="Order hari ini mulai 12.00 ke atas" class="sa-sticky-tot-siang px-1 py-1.5 text-center font-semibold border-b ta-border">Siang</th>
        <th title="PS selesai (+N OGP)" class="sa-sticky-tot-ps px-1 py-1.5 text-center font-semibold border-b ta-border">PS</th>
        <th title="Kendala hari ini" class="sa-sticky-tot-kdl px-1 py-1.5 text-center font-semibold border-b ta-border">Kdl</th>
      </tr>`;
  }

  const cellHtml = (c, saKey, bucketKey, opts = {}) => {
    const { isTotalCol = false, isGrandRow = false, isAlt = false } = opts;
    const saArg = esc(saKey);
    const bArg = esc(bucketKey);
    const saLbl = saKey === 'ALL' ? 'Semua SA' : saKey;
    const bLbl = bucketKey === 'ALL' ? 'Semua Kategori' : (bucketKey.startsWith('GROUP:') ? totalColLabel : (SA_BUCKET_META[bucketKey]?.label || bucketKey));

    const padY = isGrandRow ? 'py-2.5' : 'py-2';
    const topBorder = isGrandRow ? 'border-t-2' : '';
    const altCls = (!isTotalCol && isAlt) ? 'sa-grp-alt' : '';
    const pagiColCls = isTotalCol ? 'sa-sticky-tot-pagi' : '';
    const siangColCls = isTotalCol ? 'sa-sticky-tot-siang' : '';
    const psColCls = isTotalCol ? 'sa-sticky-tot-ps' : '';
    const kdlColCls = isTotalCol ? 'sa-sticky-tot-kdl' : 'border-r ta-border';
    const strongCls = (isTotalCol || isGrandRow) ? 'font-bold' : 'font-semibold';

    const pagiBtn = c.pagi > 0
      ? `<button type="button" onclick="openSaSummaryModal('${saArg}','${bArg}','pagi')" title="${esc(saLbl)} • ${esc(bLbl)}: ${c.pagi} order pagi (carryover + &lt;12.00)" class="inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 rounded ta-text-strong hover:bg-[#5d87ff]/12 hover:text-[#5d87ff] ${strongCls} text-[11px] transition cursor-pointer tabular-nums">${c.pagi}</button>`
      : `<span class="ta-text-muted opacity-30 text-[11px] tabular-nums">0</span>`;

    const siangBtn = c.siang > 0
      ? `<button type="button" onclick="openSaSummaryModal('${saArg}','${bArg}','siang')" title="${esc(saLbl)} • ${esc(bLbl)}: ${c.siang} order siang (&ge;12.00)" class="inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 rounded text-[#0e88c2] hover:bg-[#49beff]/15 ${strongCls} text-[11px] transition cursor-pointer tabular-nums">${c.siang}</button>`
      : `<span class="ta-text-muted opacity-30 text-[11px] tabular-nums">0</span>`;

    const psTotal = (c.ps || 0) + (c.ogp || 0);
    const psBtn = psTotal > 0
      ? (() => {
          const psTextCls = isTotalCol ? 'text-[#0fa98c]' : (c.ps > 0 ? 'ta-text-strong' : 'ta-text-muted opacity-60');
          const ogpTag = c.ogp > 0
            ? `<span class="px-1 py-[1px] rounded bg-[#49beff]/15 text-[#0e88c2] text-[9px] font-bold leading-tight">+${c.ogp}</span>`
            : '';
          return `<button type="button" onclick="openSaSummaryModal('${saArg}','${bArg}','ps')" title="${esc(saLbl)} • ${esc(bLbl)}: PS ${c.ps || 0}${c.ogp > 0 ? `, OGP ${c.ogp}` : ''}" class="inline-flex items-center justify-center gap-1 min-w-[24px] px-1.5 py-0.5 rounded ${psTextCls} hover:bg-[#13deb9]/12 hover:text-[#0fa98c] ${strongCls} text-[11px] transition cursor-pointer whitespace-nowrap tabular-nums"><span>${c.ps || 0}</span>${ogpTag}</button>`;
        })()
      : `<span class="ta-text-muted opacity-30 text-[11px] tabular-nums">0</span>`;

    const kdlBtn = c.kdl > 0
      ? `<button type="button" onclick="openSaSummaryModal('${saArg}','${bArg}','kdl')" title="${esc(saLbl)} • ${esc(bLbl)}: ${c.kdl} kendala" class="inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 rounded text-[#d98a00] hover:bg-[#ffae1f]/15 ${strongCls} text-[11px] transition cursor-pointer tabular-nums">${c.kdl}</button>`
      : `<span class="ta-text-muted opacity-30 text-[11px] tabular-nums">0</span>`;

    return `<td class="${pagiColCls} ${altCls} ${topBorder} px-1 ${padY} text-center border-b ta-border">${pagiBtn}</td>` +
           `<td class="${siangColCls} ${altCls} ${topBorder} px-1 ${padY} text-center border-b ta-border">${siangBtn}</td>` +
           `<td class="${psColCls} ${altCls} ${topBorder} px-1 ${padY} text-center whitespace-nowrap border-b ta-border">${psBtn}</td>` +
           `<td class="${kdlColCls} ${altCls} ${topBorder} px-1 ${padY} text-center border-b ta-border">${kdlBtn}</td>`;
  };

  let rowsHtml = KAWAL_V40.saList.map((sa, saIdx) => {
    const t = makeEmptyCell();
    groupBuckets.forEach(b => {
      const c = stats[sa][b];
      t.ord += c.ord; t.pagi += c.pagi; t.siang += c.siang; t.ps += c.ps; t.ogp += c.ogp; t.kdl += c.kdl;
    });
    const cols = visibleBuckets.length > 0
      ? visibleBuckets.map((b, idx) => cellHtml(stats[sa][b], sa, b, { isAlt: idx % 2 === 1 })).join('')
      : (saIdx === 0 ? `<td rowspan="${KAWAL_V40.saList.length}" class="px-4 py-4 text-center ta-text-muted text-[11px] border-r border-b ta-border">—</td>` : '');

    return `<tr class="ta-row transition-colors">
      <td class="sa-sticky-left px-4 py-2 font-semibold ta-text-strong whitespace-nowrap border-b ta-border">${sa}</td>
      ${cols}
      ${cellHtml(t, sa, totalBucketKey, { isTotalCol: true })}
    </tr>`;
  }).join('');

  const g = makeEmptyCell();
  groupBuckets.forEach(b => {
    const c = grand[b];
    g.ord += c.ord; g.pagi += c.pagi; g.siang += c.siang; g.ps += c.ps; g.ogp += c.ogp; g.kdl += c.kdl;
  });
  const gCols = visibleBuckets.length > 0
    ? visibleBuckets.map((b, idx) => cellHtml(grand[b], 'ALL', b, { isGrandRow: true, isAlt: idx % 2 === 1 })).join('')
    : `<td class="px-4 py-2.5 text-center ta-text-muted border-t-2 border-r border-b ta-border">—</td>`;

  rowsHtml += `<tr class="sa-total-row ta-subtle font-bold">
    <td class="sa-sticky-left px-4 py-2.5 border-t-2 border-b ta-border ta-text-strong whitespace-nowrap">${isFilteredGroup ? totalColLabel : 'TOTAL BRANCH'}</td>
    ${gCols}
    ${cellHtml(g, 'ALL', totalBucketKey, { isTotalCol: true, isGrandRow: true })}
  </tr>`;

  tbody.innerHTML = rowsHtml;
}

function openSaSummaryModal(saKey, bucketKey, metricType) {
  const modal = document.getElementById('modalSaSummaryDetail');
  if (!modal) return;

  const isGroupKey = String(bucketKey || '').startsWith('GROUP:');
  const groupTarget = isGroupKey ? String(bucketKey).slice(6) : null;

  const matched = (KAWAL_V40.saMatrixOrders || []).filter(item => {
    if (saKey !== 'ALL' && item.sa !== saKey) return false;
    if (isGroupKey) {
      if (SA_BUCKET_META[item.bucket]?.group !== groupTarget) return false;
    } else if (bucketKey !== 'ALL' && item.bucket !== bucketKey) {
      return false;
    }
    if (metricType === 'pagi') return item.orderShift === 'PAGI';
    if (metricType === 'siang') return item.orderShift === 'SIANG';
    if (metricType === 'ps') return item.dayBucket === 'PS' || item.dayBucket === 'OGP';
    if (metricType === 'kdl') return item.dayBucket === 'KENDALA';
    return true;
  });

  KAWAL_V40.saModalState = {
    sa: saKey,
    bucket: bucketKey,
    metric: metricType,
    subFilter: 'ALL',
    rows: matched
  };

  const titleEl = document.getElementById('saModalTitle');
  const subEl = document.getElementById('saModalSubtitle');
  const badgeEl = document.getElementById('saModalMetricBadge');
  const searchEl = document.getElementById('saModalSearch');
  if (searchEl) searchEl.value = '';

  const saLabel = saKey === 'ALL' ? 'Semua Service Area' : saKey;
  const bLabel = bucketKey === 'ALL'
    ? 'Semua Kategori'
    : (isGroupKey
        ? (groupTarget === 'PSB_UTAMA' ? 'PSB Utama' : 'Non-PSB')
        : (SA_BUCKET_META[bucketKey]?.label || bucketKey));
  if (titleEl) titleEl.textContent = `${saLabel} • ${bLabel}`;

  const todayStr = new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  if (subEl) {
    if (metricType === 'pagi') {
      const cCarry = matched.filter(r => r.isCarryover).length;
      const cHi = matched.length - cCarry;
      subEl.textContent = `Hari ini (${todayStr}) • ${matched.length} order (Carryover: ${cCarry} • HI <12.00: ${cHi})`;
    } else if (metricType === 'siang') {
      subEl.textContent = `Hari ini (${todayStr}) • ${matched.length} order (HI ≥12.00)`;
    } else {
      subEl.textContent = `Hari ini (${todayStr}) • ${matched.length} order`;
    }
  }

  if (badgeEl) {
    const badgeMap = {
      pagi:  { txt: 'Order Pagi', cls: 'tile-blue text-[#5d87ff]' },
      siang: { txt: 'Order Siang', cls: 'tile-cyan text-[#0e88c2]' },
      ord:   { txt: 'Order', cls: 'tile-blue text-[#5d87ff]' },
      ps:    { txt: 'PS & OGP', cls: 'tile-green text-[#0fa98c]' },
      kdl:   { txt: 'Kendala', cls: 'tile-amber text-[#d98a00]' }
    };
    const cfg = badgeMap[metricType] || badgeMap.ord;
    badgeEl.textContent = cfg.txt;
    badgeEl.className = `px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${cfg.cls}`;
  }

  renderSaSummaryModalChips();
  renderSaSummaryModalTable();
  modal.classList.remove('hidden');
}

function closeSaSummaryModal() {
  document.getElementById('modalSaSummaryDetail')?.classList.add('hidden');
}

function setSaModalSubFilter(subVal) {
  KAWAL_V40.saModalState.subFilter = subVal;
  renderSaSummaryModalChips();
  renderSaSummaryModalTable();
}

function renderSaSummaryModalChips() {
  const host = document.getElementById('saModalChips');
  if (!host) return;
  const { metric, subFilter, rows } = KAWAL_V40.saModalState;

  const chipBtn = (val, label, cnt, activeCls) => {
    const isAct = subFilter === val;
    const cls = isAct
      ? activeCls
      : 'ta-subtle border ta-text-muted hover:border-[#5d87ff]';
    return `<button type="button" onclick="setSaModalSubFilter('${val}')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer tabular-nums ${cls}">${label} (${cnt})</button>`;
  };

  if (metric === 'ps') {
    const cPs = rows.filter(r => r.dayBucket === 'PS').length;
    const cOgp = rows.filter(r => r.dayBucket === 'OGP').length;
    host.innerHTML = [
      chipBtn('ALL', 'Semua', rows.length, 'bg-[#5d87ff] text-white border border-[#5d87ff]'),
      chipBtn('PS', 'PS', cPs, 'bg-[#13deb9] text-[#0b2e28] border border-[#13deb9]'),
      chipBtn('OGP', 'OGP', cOgp, 'bg-[#49beff] text-[#082436] border border-[#49beff]')
    ].join('');
  } else if (metric === 'pagi' || metric === 'siang' || metric === 'ord') {
    const cCarry = rows.filter(r => r.isCarryover).length;
    const cHiPagi = rows.filter(r => !r.isCarryover && r.orderShift === 'PAGI').length;
    const cPs = rows.filter(r => r.dayBucket === 'PS').length;
    const cOgp = rows.filter(r => r.dayBucket === 'OGP').length;
    const cOpen = rows.filter(r => r.dayBucket === 'OPEN').length;
    const cKdl = rows.filter(r => r.dayBucket === 'KENDALA').length;
    const cOther = rows.filter(r => r.dayBucket === 'OTHER').length;
    host.innerHTML = [
      chipBtn('ALL', 'Semua', rows.length, 'bg-[#5d87ff] text-white border border-[#5d87ff]'),
      (metric === 'pagi' && cCarry > 0) ? chipBtn('CARRYOVER', 'Carryover', cCarry, 'bg-amber-500 text-white border border-amber-500') : '',
      (metric === 'pagi' && cHiPagi > 0) ? chipBtn('HI_PAGI', 'HI <12.00', cHiPagi, 'bg-[#5d87ff] text-white border border-[#5d87ff]') : '',
      cPs > 0 ? chipBtn('PS', 'PS', cPs, 'bg-[#13deb9] text-[#0b2e28] border border-[#13deb9]') : '',
      cOgp > 0 ? chipBtn('OGP', 'OGP', cOgp, 'bg-[#49beff] text-[#082436] border border-[#49beff]') : '',
      cOpen > 0 ? chipBtn('OPEN', 'Open', cOpen, 'bg-[#5d87ff]/20 text-[#5d87ff] border border-[#5d87ff]/40') : '',
      cKdl > 0 ? chipBtn('KENDALA', 'Kendala', cKdl, 'bg-[#ffae1f] text-[#2b1d00] border border-[#ffae1f]') : '',
      cOther > 0 ? chipBtn('OTHER', 'PI / CANCELED', cOther, 'bg-slate-500 text-white border border-slate-500') : ''
    ].join('');
  } else {
    const cPagi = rows.filter(r => r.orderShift === 'PAGI').length;
    const cSiang = rows.filter(r => r.orderShift === 'SIANG').length;
    host.innerHTML = [
      chipBtn('ALL', 'Semua', rows.length, 'bg-[#ffae1f] text-[#2b1d00] border border-[#ffae1f]'),
      cPagi > 0 ? chipBtn('SHIFT_PAGI', 'Pagi', cPagi, 'bg-[#5d87ff] text-white border border-[#5d87ff]') : '',
      cSiang > 0 ? chipBtn('SHIFT_SIANG', 'Siang', cSiang, 'bg-[#49beff] text-[#082436] border border-[#49beff]') : ''
    ].join('');
  }
}

function renderSaSummaryModalTable() {
  const tbody = document.getElementById('saModalTableBody');
  const footer = document.getElementById('saModalFooterInfo');
  if (!tbody) return;

  const { subFilter, rows } = KAWAL_V40.saModalState;
  const q = (document.getElementById('saModalSearch')?.value || '').trim().toLowerCase();

  const filtered = rows.filter(item => {
    if (subFilter === 'CARRYOVER') {
      if (!item.isCarryover) return false;
    } else if (subFilter === 'HI_PAGI') {
      if (item.isCarryover || item.orderShift !== 'PAGI') return false;
    } else if (subFilter === 'SHIFT_PAGI') {
      if (item.orderShift !== 'PAGI') return false;
    } else if (subFilter === 'SHIFT_SIANG') {
      if (item.orderShift !== 'SIANG') return false;
    } else if (subFilter !== 'ALL' && item.dayBucket !== subFilter) {
      return false;
    }
    if (!q) return true;
    const o = item.order;
    const hay = [
      o.sc_normalized, o.customer_name, o.workzone, item.sa, item.bucket,
      item.orderShift, item.isCarryover ? 'carryover' : 'hi',
      getOrderProductName(o), o.package_name, getOrderTeamName(o), o.teknisi_nama,
      o.kpro_error_code, o.kpro_suberror_code, o.kendala_sub, o.catatan_teknisi, o.engineer_memo_short,
      getSlaPriority(o).bucket
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });

  if (footer) footer.textContent = `Menampilkan ${filtered.length} dari ${rows.length} order`;

  if (filtered.length === 0) {
    tbody.innerHTML = renderTableEmptyHtml(8, 'Tidak ada data ditemukan', 'Coba hapus kata kunci pencarian atau pilih tab lain.');
    return;
  }

  tbody.innerHTML = filtered.map((item, idx) => {
    const o = item.order;
    const scSafe = esc(o.sc_normalized);
    const stInfo = getEffectiveStatusInfo(o);
    const teamName = getOrderTeamName(o);
    const memoTxt = o.catatan_teknisi || o.engineer_memo_short || o.engineer_memo_full || o.kpro_engineer_memo || o.xpro_memo || o.xpro_comment || o.detail_kendala_manual || o.keterangan_manual || '';
    const errLabel = o.kpro_suberror_code || o.kpro_error_code || o.xpro_suberror || o.kendala_sub || '';
    const shiftPill = item.isCarryover
      ? '<span class="px-1 py-[0.5px] rounded tile-amber text-[#d98a00] font-sans font-semibold text-[9px]">Carryover</span>'
      : (item.orderShift === 'SIANG'
          ? '<span class="px-1 py-[0.5px] rounded tile-cyan text-[#0e88c2] font-sans font-semibold text-[9px]">Siang</span>'
          : '<span class="px-1 py-[0.5px] rounded tile-blue text-[#5d87ff] font-sans font-semibold text-[9px]">Pagi</span>');

    return `<tr class="ta-row align-top transition-colors">
      <td class="py-2.5 px-3 text-center ta-text-muted font-mono tabular-nums">${idx + 1}</td>
      <td class="py-2.5 px-3">
        <div class="font-mono font-semibold ta-text-strong">${scSafe}</div>
        <div class="text-[10px] ta-text-muted truncate max-w-[190px]">${esc(o.customer_name || '-')}</div>
        <div class="text-[9.5px] ta-text-muted font-mono mt-0.5 flex items-center gap-1.5 flex-wrap tabular-nums">
          <span>Cr: ${fmtDate(o.date_created)}</span>${shiftPill}
        </div>
      </td>
      <td class="py-2.5 px-3">
        <div class="font-semibold ta-text-strong">${esc(o.workzone || '-')}</div>
        <div class="text-[10px] ta-text-muted">${esc(item.sa)}</div>
      </td>
      <td class="py-2.5 px-3">
        ${statusBadge(stInfo.status)}
        <div class="text-[10px] ta-text-muted font-mono mt-0.5 tabular-nums">${fmtDate(stInfo.status === 'PS' ? getEffectivePsDate(o) : (stInfo.status === 'CANCELED' && getOrderFalloutDate(o) ? getOrderFalloutDate(o) : getEffectiveStatusDate(o)))}</div>
      </td>
      <td class="py-2.5 px-3">
        ${stInfo.status !== 'PS' ? formatSLA(o) : '<span class="ta-text-muted opacity-40">-</span>'}
      </td>
      <td class="py-2.5 px-3">
        <div class="font-semibold ta-text-strong">${esc(getOrderProductName(o) || '-')}</div>
        <div class="text-[10px] ta-text-muted truncate max-w-[140px]" title="${esc(o.package_name || '')}">${esc(o.package_name || '-')}</div>
      </td>
      <td class="py-2.5 px-3">
        <div class="font-semibold ta-text-strong">${esc(teamName || 'Unassigned')}</div>
        ${o.teknisi_nama ? `<div class="text-[10px] ta-text-muted truncate max-w-[140px]">${esc(o.teknisi_nama)}</div>` : ''}
      </td>
      <td class="py-2.5 px-3">
        ${errLabel ? `<span class="inline-block px-1.5 py-0.5 rounded tile-amber text-[#d98a00] text-[10px] font-semibold mb-0.5">${esc(errLabel)}</span>` : ''}
        ${memoTxt ? `<div class="text-[10px] ta-text-muted truncate max-w-[220px]" title="${esc(memoTxt)}">${esc(memoTxt)}</div>` : (!errLabel ? '<span class="ta-text-muted opacity-40">-</span>' : '')}
      </td>
    </tr>`;
  }).join('');
}

KAWAL_V40.kpiShowH1 = true;
KAWAL_V40.kpiContext = null;
KAWAL_V40.kpiModalState = {
  scopeType: 'BRANCH',
  scopeKey: 'BRANCH',
  scopeLabel: 'BRANCH PEKALONGAN',
  metricGroup: 'TTI',
  tab: 'all',
  reportMonthKey: '',
  periodText: '',
  ffgMonthKey: '',
  kpi: null,
  rows: null,
  filteredRows: []
};

function formatKpiDeltaHtmlV40(curVal, prevVal, opts = {}) {
  const { showPrev = true, isPct = true, sizeCls = 'text-[9.5px]' } = opts;
  const curR = Number((Number(curVal) || 0).toFixed(2));
  const prevR = Number((Number(prevVal) || 0).toFixed(2));
  const diff = Number((curR - prevR).toFixed(2));
  const suf = isPct ? '%' : '';

  let deltaHtml = '<span class="ta-text-muted opacity-50 font-normal">—</span>';
  if (Math.abs(diff) >= 0.005) {
    if (diff > 0) {
      deltaHtml = `<span class="text-[#0fa98c] font-semibold"><span class="text-[7px] mr-[1px] align-middle">&#9650;</span>+${diff.toFixed(2)}</span>`;
    } else {
      deltaHtml = `<span class="text-rose-500 font-semibold"><span class="text-[7px] mr-[1px] align-middle">&#9660;</span>${diff.toFixed(2)}</span>`;
    }
  }

  if (!showPrev) {
    return `<span class="inline-flex items-center font-mono ${sizeCls} tabular-nums leading-none whitespace-nowrap">${deltaHtml}</span>`;
  }
  return `<span class="inline-flex items-center justify-center gap-1 font-mono ${sizeCls} tabular-nums leading-tight whitespace-nowrap"><span class="ta-text-muted font-normal">${prevR.toFixed(2)}${suf}</span>${deltaHtml}</span>`;
}

function buildKpiDeltaTipV40(hiLabel, h1Label, curVal, prevVal, isPct = true) {
  const curR = Number((Number(curVal) || 0).toFixed(2));
  const prevR = Number((Number(prevVal) || 0).toFixed(2));
  const diff = Number((curR - prevR).toFixed(2));
  const suf = isPct ? '%' : '';
  const sign = diff > 0 ? '+' : '';
  return `H-1 (${h1Label}): ${prevR.toFixed(2)}${suf} → HI (${hiLabel}): ${curR.toFixed(2)}${suf} (${sign}${diff.toFixed(2)}${suf})`;
}

function syncH1SwitchUi_(btnId, trackId, isOn) {
  const btn = document.getElementById(btnId);
  const track = document.getElementById(trackId);
  if (btn) btn.setAttribute('aria-checked', isOn ? 'true' : 'false');
  if (track) {
    track.className = isOn
      ? 'w-6 h-3.5 rounded-full bg-[#13deb9] p-0.5 flex items-center justify-end transition-colors'
      : 'w-6 h-3.5 rounded-full bg-slate-400/50 dark:bg-slate-600 p-0.5 flex items-center justify-start transition-colors';
  }
}

function toggleKpiH1Compare() {
  KAWAL_V40.kpiShowH1 = !KAWAL_V40.kpiShowH1;
  syncH1SwitchUi_('btnKpiToggleH1', 'kpiH1SwitchTrack', KAWAL_V40.kpiShowH1);
  renderKpiProvTableV40(window.__kawalAllOrdersV40 || allOrders || []);
}

function toggleKpiSaV40(sa) {
  KAWAL_V40.expandedSa[sa] = !KAWAL_V40.expandedSa[sa];
  renderKpiProvTableV40(window.__kawalAllOrdersV40 || []);
}

function calcKpiRowV40(orders, ffgRows, ffgncRows, reportingMonthKey, periodStart = null, periodEnd = null, includeRows = false) {
  const base = reportingMonthKey ? new Date(`${reportingMonthKey}-01T12:00:00`) : new Date();
  base.setMonth(base.getMonth() - 2);
  const monthKey = `${base.getFullYear()}-${String(base.getMonth()+1).padStart(2,'0')}`;

  const inPeriod = (val) => {
    if (!periodStart || !periodEnd) return true;
    if (!val) return false;
    const d = new Date(val);
    return !isNaN(d) && d >= periodStart && d <= periodEnd;
  };

  const eligibleBase = (orders || []).filter(o => isKproPsbIndihome(o));

  // RE: berpatokan pada DATECREATED di periode bulan berjalan (STATUS ALL)
  const eligibleCreate = eligibleBase.filter(o => inPeriod(o.date_created));

  // PS: berpatokan pada STATUSDATE di periode bulan berjalan, status COMPWORK atau COMPLETE
  const psOrders = eligibleBase.filter(o => isKproOfficialPs(o) && inPeriod(getKproOfficialPsDate(o)));

  const orderDuration = (o) => {
    const directRaw = o.durasi_tti ?? o.kpi_durasi ?? o.sla_elapsed_hours;
    const direct = Number(directRaw);
    if (directRaw !== null && directRaw !== undefined && directRaw !== '' && Number.isFinite(direct) && direct >= 0) return direct;
    const a = new Date(o.date_created || o.booking_date || o.effective_booking_date || '').getTime();
    const b = new Date(getEffectivePsDate(o) || o.status_date || o.status_date_kpro || o.ps_date_kpro || o.ps_date || '').getTime();
    return a > 0 && b >= a ? (b-a)/3600000 : null;
  };

  let ttiComply = 0;
  const ttiAllRows = includeRows ? [] : null;
  psOrders.forEach(o => {
    const d = orderDuration(o);
    const isComply = d !== null && d <= 72;
    if (isComply) ttiComply += 1;
    if (includeRows) ttiAllRows.push({ order: o, durasiJam: d, isComply });
  });
  const ttiPs = psOrders.length;
  const ttiReal = ttiPs ? (ttiComply / ttiPs) * 100 : 0;
  const ttiAch = 93.31 > 0 ? (ttiReal / 93.31) * 100 : 0;
  const ttiScore = (ttiAch / 100) * 30;

  // FFG universe: PS TSEL-FFG pada bulan dua bulan sebelum periode berjalan.
  const inMonth = (v) => {
    if (!v) return false;
    const d = new Date(v);
    return !isNaN(d) && `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` === monthKey;
  };
  const ffgUniverse = (ffgRows || []).filter(r => inMonth(r.tgl_ps));
  const ffgByOrderId = new Map();
  ffgUniverse.forEach(r => {
    const id = String(r.order_id || '').trim();
    if (id && !ffgByOrderId.has(id)) ffgByOrderId.set(id, r);
  });

  const ffgIncidents = [];
  const ttrAllRows = includeRows ? [] : null;
  const incidentsByOrderId = includeRows ? new Map() : null;
  (ffgncRows || []).forEach(g => {
    const id = String(g.order_id || '').trim();
    if (!id || !ffgByOrderId.has(id) || Number(g.flag_exclude_all || 0) !== 0) return;
    if (periodEnd && g.trouble_opentime) {
      const ot = new Date(g.trouble_opentime);
      if (!isNaN(ot.getTime()) && ot > periodEnd) return;
    }
    const psRec = ffgByOrderId.get(id);
    let age = Number(g.umur_psb_ggn);
    if (!Number.isFinite(age) || age <= 0) {
      const p = new Date(psRec?.tgl_ps || '').getTime();
      const t = new Date(g.trouble_opentime || '').getTime();
      age = p > 0 && t >= p ? (t-p)/86400000 : null;
    }
    if (age !== null && age >= 0 && age < 90) {
      ffgIncidents.push(g);
      if (includeRows) {
        const isComply = String(g.f_ttr || '').toUpperCase() === 'TTR-COMP';
        ttrAllRows.push({ row: g, tglPs: psRec?.tgl_ps || null, ageDays: age, isComply });
        if (!incidentsByOrderId.has(id)) incidentsByOrderId.set(id, []);
        incidentsByOrderId.get(id).push({ row: g, ageDays: age, isComply });
      }
    }
  });

  const incidentIds = new Set(ffgIncidents.map(g => String(g.order_id || '').trim()));
  const ffgPs = ffgUniverse.length;
  let ffgComply = 0;
  const ffgAllRows = includeRows ? [] : null;
  ffgUniverse.forEach(r => {
    const id = String(r.order_id || '').trim();
    const isComply = !incidentIds.has(id);
    if (isComply) ffgComply += 1;
    if (includeRows) {
      ffgAllRows.push({ row: r, isComply, incidents: incidentsByOrderId.get(id) || [] });
    }
  });
  const ffgReal = ffgPs ? (ffgComply / ffgPs) * 100 : 100;
  const ffgAch = ffgPs ? (ffgReal / 98.29) * 100 : 100;
  const ffgScore = (ffgAch / 100) * 20.35;

  const ttrGgn = ffgIncidents.length;
  const ttrComply = ffgIncidents.filter(g => String(g.f_ttr || '').toUpperCase() === 'TTR-COMP').length;
  const ttrReal = ttrGgn ? (ttrComply / ttrGgn) * 100 : 100;
  const ttrAch = ttrGgn ? (ttrReal / 80.81) * 100 : 100;
  const ttrScore = (ttrAch / 100) * 12.37;

  const psReJmlPs = psOrders.length;
  const psReJmlRe = eligibleCreate.length;
  const psReReal = psReJmlRe ? (psReJmlPs / psReJmlRe) * 100 : 0;
  const psReAch = 86.24 > 0 ? (psReReal / 86.24) * 100 : 0;
  const psReScore = (psReAch / 100) * 37.28;

  const totalKpi = ttiScore + ffgScore + ttrScore + psReScore;
  const result = {
    ttiComply, ttiPs, ttiReal, ttiAch, ttiScore,
    ffgComply, ffgPs, ffgReal, ffgAch, ffgScore,
    ttrComply, ttrGgn, ttrReal, ttrAch, ttrScore,
    psReJmlPs, psReJmlRe, psReReal, psReAch, psReScore,
    totalKpi
  };

  if (includeRows) {
    result.rows = {
      ffgMonthKey: monthKey,
      ttiAll: ttiAllRows,
      ttiComply: ttiAllRows.filter(x => x.isComply),
      ttiNonComply: ttiAllRows.filter(x => !x.isComply),
      ffgAll: ffgAllRows,
      ffgComply: ffgAllRows.filter(x => x.isComply),
      ffgNonComply: ffgAllRows.filter(x => !x.isComply),
      ttrAll: ttrAllRows,
      ttrComply: ttrAllRows.filter(x => x.isComply),
      ttrNonComply: ttrAllRows.filter(x => !x.isComply),
      psRePs: psOrders.map(o => {
        const dCr = o.date_created ? new Date(o.date_created) : null;
        const isCarryover = Boolean(periodStart && dCr && !isNaN(dCr.getTime()) && dCr < periodStart);
        return { order: o, isCarryover };
      }),
      psReRe: eligibleCreate.map(o => ({ order: o }))
    };
  }
  return result;
}

function renderKpiProvTableV40(orders) {
  const tbody = document.getElementById('kpiProvTableBody');
  if (!tbody) return;
  window.__kawalAllOrdersV40 = orders || [];

  const now = new Date();
  const selYear = Number(tsOvYear?.getValue() || now.getFullYear());
  const selMonth = Number(tsOvMonth?.getValue() || (now.getMonth() + 1));
  const isCurMonth = selYear === now.getFullYear() && selMonth === (now.getMonth() + 1);
  const lastDay = isCurMonth ? now.getDate() : new Date(selYear, selMonth, 0).getDate();
  const periodStart = new Date(selYear, selMonth - 1, 1, 0, 0, 0, 0);
  const periodEnd = new Date(selYear, selMonth - 1, lastDay, 23, 59, 59, 999);
  const hasH1 = lastDay > 1;
  const periodEndH1 = hasH1 ? new Date(selYear, selMonth - 1, lastDay - 1, 23, 59, 59, 999) : null;
  const reportMonthKey = `${selYear}-${String(selMonth).padStart(2,'0')}`;

  const monthName = MONTH_NAMES[selMonth - 1] || '';
  const monthShort = monthName.slice(0, 3);
  const hiLabel = `${String(lastDay).padStart(2, '0')} ${monthShort}`;
  const h1Label = hasH1 ? `${String(lastDay - 1).padStart(2, '0')} ${monthShort}` : '';
  const periodText = lastDay === 1 ? `1 ${monthName} ${selYear}` : `1 – ${lastDay} ${monthName} ${selYear}`;
  const periodTextH1 = hasH1
    ? ((lastDay - 1) === 1 ? `1 ${monthName} ${selYear}` : `1 – ${lastDay - 1} ${monthName} ${selYear}`)
    : '';
  const showH1 = Boolean(KAWAL_V40.kpiShowH1 !== false && hasH1);

  KAWAL_V40.kpiContext = {
    selYear, selMonth, lastDay, hasH1, periodStart, periodEnd, periodEndH1,
    reportMonthKey, periodText, periodTextH1, hiLabel, h1Label, showH1
  };

  syncH1SwitchUi_('btnKpiToggleH1', 'kpiH1SwitchTrack', KAWAL_V40.kpiShowH1 !== false);
  const h1Badge = document.getElementById('kpiH1Badge');
  if (h1Badge) {
    if (showH1) {
      h1Badge.textContent = `vs H-1 (${h1Label})`;
      h1Badge.classList.remove('hidden');
    } else {
      h1Badge.classList.add('hidden');
    }
  }
  document.querySelectorAll('#kpiProvCard .kpi-h1-colsub').forEach(el => {
    el.classList.toggle('hidden', !showH1);
  });

  const f = (n) => Number(n || 0).toFixed(2);

  const countCell = (val, scopeType, scopeKey, metricGroup, tabKey, padCls, isBranch = false) => {
    const n = Number(val || 0);
    const sArg = esc(scopeKey);
    const baseTxt = isBranch ? 'ta-text-strong font-bold' : 'ta-text-muted font-medium';
    if (n <= 0) {
      return `<td class="px-1.5 ${padCls} text-center ${baseTxt} opacity-45">0</td>`;
    }
    return `<td class="px-1 ${padCls} text-center whitespace-nowrap">
      <button type="button" onclick="event.stopPropagation(); openKpiDetailModal('${scopeType}','${sArg}','${metricGroup}','${tabKey}')"
        title="Lihat &amp; unduh data crosscheck (${n} data)"
        class="inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded hover:bg-[#5d87ff]/15 hover:text-[#5d87ff] ${baseTxt} transition cursor-pointer tabular-nums">${n}</button>
    </td>`;
  };

  const realCell = (val, prevVal, isBelow, padCls, opts = {}) => {
    const { isSub = false, scopeType = '', scopeKey = '', metricGroup = '', defaultTab = 'all', clickable = false } = opts;
    const cls = isBelow ? 'text-rose-500 font-semibold' : 'ta-text-strong font-semibold';
    const deltaTip = showH1 ? buildKpiDeltaTipV40(hiLabel, h1Label, val, prevVal, true) : '';
    const fullTip = clickable
      ? (deltaTip ? `${deltaTip} • Klik untuk crosscheck & unduh data` : 'Klik untuk crosscheck & unduh data')
      : deltaTip;
    const tipAttr = fullTip ? ` title="${esc(fullTip)}"` : '';
    const subHtml = showH1
      ? `<div class="mt-0.5">${formatKpiDeltaHtmlV40(val, prevVal, { showPrev: true, isPct: true, sizeCls: isSub ? 'text-[8.5px]' : 'text-[9px]' })}</div>`
      : '';
    if (clickable && scopeType && metricGroup) {
      const sArg = esc(scopeKey);
      return `<td class="px-1.5 ${padCls} text-center whitespace-nowrap leading-tight">
        <button type="button"${tipAttr} onclick="event.stopPropagation(); openKpiDetailModal('${scopeType}','${sArg}','${metricGroup}','${defaultTab}')"
          class="w-full px-1 py-0.5 rounded hover:bg-[#5d87ff]/10 transition cursor-pointer leading-tight">
          <div class="${cls}">${f(val)}%</div>${subHtml}
        </button>
      </td>`;
    }
    return `<td${tipAttr} class="px-2 ${padCls} text-center whitespace-nowrap leading-tight"><div class="${cls}">${f(val)}%</div>${subHtml}</td>`;
  };

  const achCell = (val, isBelow, padCls) => {
    const pillCls = isBelow
      ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25'
      : 'bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30';
    const icon = isBelow ? 'fa-arrow-trend-down' : 'fa-check';
    return `<td class="px-1.5 ${padCls} text-center whitespace-nowrap">
      <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${pillCls}">
        <i class="fa-solid ${icon} text-[8px]"></i>${f(val)}%
      </span>
    </td>`;
  };

  const totalKpiCell = (val, prevVal, padCls, isStrong, isSub = false) => {
    const isBelow = Number(val || 0) < 100;
    const pillCls = isBelow
      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
      : 'bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/35';
    const tip = showH1 ? ` title="${esc(buildKpiDeltaTipV40(hiLabel, h1Label, val, prevVal, false))}"` : '';
    const subHtml = showH1
      ? `<div class="mt-0.5">${formatKpiDeltaHtmlV40(val, prevVal, { showPrev: true, isPct: false, sizeCls: isSub ? 'text-[8.5px]' : 'text-[9px]' })}</div>`
      : '';
    return `<td${tip} class="px-2.5 ${padCls} text-center whitespace-nowrap">
      <span class="inline-flex items-center justify-center min-w-[58px] px-2 py-0.5 rounded-md border text-[11px] ${isStrong ? 'font-extrabold' : 'font-bold'} ${pillCls}">${f(val)}</span>
      ${subHtml}
    </td>`;
  };

  const buildMetricCells = (k, k1, scopeType, scopeKey, padCls, isSub, isBranch) => {
    const scoreCls = isBranch ? 'font-mono' : (isSub ? 'font-mono ta-text-muted' : 'font-mono ta-text-strong');
    return (
      countCell(k.ttiComply, scopeType, scopeKey, 'TTI', 'comply', padCls, isBranch) +
      countCell(k.ttiPs, scopeType, scopeKey, 'TTI', 'all', padCls, isBranch) +
      realCell(k.ttiReal, k1.ttiReal, k.ttiAch < 100, padCls, { isSub, scopeType, scopeKey, metricGroup: 'TTI', defaultTab: 'all', clickable: k.ttiPs > 0 }) +
      achCell(k.ttiAch, k.ttiAch < 100, padCls) +
      `<td class="px-1.5 ${padCls} text-center border-r ta-border ${scoreCls}">${f(k.ttiScore)}</td>` +

      countCell(k.ffgComply, scopeType, scopeKey, 'FFG', 'comply', padCls, isBranch) +
      countCell(k.ffgPs, scopeType, scopeKey, 'FFG', 'all', padCls, isBranch) +
      realCell(k.ffgReal, k1.ffgReal, k.ffgAch < 100, padCls, { isSub, scopeType, scopeKey, metricGroup: 'FFG', defaultTab: 'all', clickable: k.ffgPs > 0 }) +
      achCell(k.ffgAch, k.ffgAch < 100, padCls) +
      `<td class="px-1.5 ${padCls} text-center border-r ta-border ${scoreCls}">${f(k.ffgScore)}</td>` +

      countCell(k.ttrComply, scopeType, scopeKey, 'TTR_FFG', 'comply', padCls, isBranch) +
      countCell(k.ttrGgn, scopeType, scopeKey, 'TTR_FFG', 'all', padCls, isBranch) +
      realCell(k.ttrReal, k1.ttrReal, k.ttrAch < 100, padCls, { isSub, scopeType, scopeKey, metricGroup: 'TTR_FFG', defaultTab: 'all', clickable: k.ttrGgn > 0 }) +
      achCell(k.ttrAch, k.ttrAch < 100, padCls) +
      `<td class="px-1.5 ${padCls} text-center border-r ta-border ${scoreCls}">${f(k.ttrScore)}</td>` +

      countCell(k.psReJmlPs, scopeType, scopeKey, 'PS_RE', 'ps', padCls, isBranch) +
      countCell(k.psReJmlRe, scopeType, scopeKey, 'PS_RE', 're', padCls, isBranch) +
      realCell(k.psReReal, k1.psReReal, k.psReAch < 100, padCls, { isSub, scopeType, scopeKey, metricGroup: 'PS_RE', defaultTab: k.psReJmlPs > 0 ? 'ps' : 're', clickable: (k.psReJmlPs > 0 || k.psReJmlRe > 0) }) +
      achCell(k.psReAch, k.psReAch < 100, padCls) +
      `<td class="px-1.5 ${padCls} text-center border-r ta-border ${scoreCls}">${f(k.psReScore)}</td>`
    );
  };

  let html = '';

  KAWAL_V40.saList.forEach(sa => {
    const saOrders = (orders || []).filter(o => getOrderSaV40(o) === sa);
    const saFfg = KAWAL_V40.ffgRows.filter(r => getOrderSaV40(r) === sa);
    const saFfgnc = KAWAL_V40.ffgncRows.filter(r => getOrderSaV40(r) === sa);
    const k = calcKpiRowV40(saOrders, saFfg, saFfgnc, reportMonthKey, periodStart, periodEnd);
    const k1 = showH1 ? calcKpiRowV40(saOrders, saFfg, saFfgnc, reportMonthKey, periodStart, periodEndH1) : k;
    const open = !!KAWAL_V40.expandedSa[sa];

    html += `<tr onclick="toggleKpiSaV40('${sa}')" class="cursor-pointer ta-row transition-colors font-semibold">
      <td class="sticky left-0 z-10 ta-card px-4 py-2.5 border-r ta-border whitespace-nowrap ta-text-strong">
        <span class="inline-flex items-center gap-2">
          <span class="w-4 h-4 rounded ta-subtle border ta-border inline-flex items-center justify-center text-[9px] ta-text-muted">
            <i class="fa-solid ${open ? 'fa-chevron-down' : 'fa-chevron-right'}"></i>
          </span>
          <span>${sa}</span>
        </span>
      </td>
      ${buildMetricCells(k, k1, 'SA', sa, 'py-2.5', false, false)}
      ${totalKpiCell(k.totalKpi, k1.totalKpi, 'py-2.5', true)}
    </tr>`;

    if (open) {
      const stos = Object.keys(KAWAL_V40.stoToSa).filter(s => KAWAL_V40.stoToSa[s] === sa);
      stos.forEach(sto => {
        const sOrd = saOrders.filter(o => String(o.sto || o.workzone || '').toUpperCase().trim() === sto);
        const sFfg = saFfg.filter(r => String(r.sto || '').toUpperCase().trim() === sto);
        const sNc = saFfgnc.filter(r => String(r.sto || '').toUpperCase().trim() === sto);
        const sk = calcKpiRowV40(sOrd, sFfg, sNc, reportMonthKey, periodStart, periodEnd);
        const sk1 = showH1 ? calcKpiRowV40(sOrd, sFfg, sNc, reportMonthKey, periodStart, periodEndH1) : sk;
        html += `<tr class="text-[10.5px] ta-subtle/30 ta-row transition-colors">
          <td class="sticky left-0 z-10 ta-subtle px-4 py-1.5 pl-9 border-r ta-border ta-text-muted font-mono"><span class="opacity-50 mr-1.5">└</span>${sto}</td>
          ${buildMetricCells(sk, sk1, 'STO', sto, 'py-1.5', true, false)}
          ${totalKpiCell(sk.totalKpi, sk1.totalKpi, 'py-1.5', false, true)}
        </tr>`;
      });
    }
  });

  // Baris agregat BRANCH PEKALONGAN (gabungan seluruh 4 Service Area)
  const branchOrders = (orders || []).filter(o => KAWAL_V40.saList.includes(getOrderSaV40(o)));
  const branchFfg = KAWAL_V40.ffgRows.filter(r => KAWAL_V40.saList.includes(getOrderSaV40(r)));
  const branchFfgnc = KAWAL_V40.ffgncRows.filter(r => KAWAL_V40.saList.includes(getOrderSaV40(r)));
  const bk = calcKpiRowV40(branchOrders, branchFfg, branchFfgnc, reportMonthKey, periodStart, periodEnd);
  const bk1 = showH1 ? calcKpiRowV40(branchOrders, branchFfg, branchFfgnc, reportMonthKey, periodStart, periodEndH1) : bk;

  html += `<tr class="border-t-2 ta-border ta-subtle font-bold">
    <td class="sticky left-0 z-10 ta-subtle px-4 py-3 border-r ta-border whitespace-nowrap ta-text-strong">BRANCH PEKALONGAN</td>
    ${buildMetricCells(bk, bk1, 'BRANCH', 'BRANCH', 'py-3', false, true)}
    ${totalKpiCell(bk.totalKpi, bk1.totalKpi, 'py-3', true)}
  </tr>`;

  tbody.innerHTML = html;

  // Render 5-card SaaS Summary Strip untuk Branch Pekalongan
  const strip = document.getElementById('kpiBranchSummaryStrip');
  if (strip) {
    const cardItem = (title, realVal, prevVal, achVal, subTxt, barColor, metricGroup, defaultTab) => {
      const below = Number(achVal) < 100;
      const pctBar = Math.min(100, Math.max(0, Number(achVal) || 0));
      const badgeCls = below
        ? 'bg-rose-500/15 text-rose-500'
        : 'bg-[#13deb9]/15 text-[#0fa98c]';
      const inlineDelta = showH1
        ? formatKpiDeltaHtmlV40(realVal, prevVal, { showPrev: false, isPct: true, sizeCls: 'text-[10.5px]' })
        : '';
      const footerLine = showH1
        ? `<span class="font-mono">H-1: ${f(prevVal)}%</span> • ${subTxt}`
        : subTxt;
      const deltaTip = showH1 ? buildKpiDeltaTipV40(hiLabel, h1Label, realVal, prevVal, true) : '';
      const tip = deltaTip ? `${deltaTip} • Klik untuk crosscheck & unduh data` : 'Klik untuk crosscheck & unduh data';
      return `<div onclick="openKpiDetailModal('BRANCH','BRANCH','${metricGroup}','${defaultTab}')" role="button" tabindex="0" title="${esc(tip)}"
        class="rounded-xl border ta-border ta-card p-3.5 flex flex-col justify-between gap-2 cursor-pointer hover:border-[#5d87ff]/60 hover:-translate-y-0.5 transition">
        <div class="flex items-center justify-between gap-1">
          <span class="text-[10.5px] font-bold uppercase tracking-wider ta-text-muted truncate">${title}</span>
          <span class="px-2 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums ${badgeCls}">${f(achVal)}%</span>
        </div>
        <div class="flex items-baseline gap-1.5 flex-wrap">
          <span class="text-xl font-extrabold ta-text-strong tabular-nums leading-none">${f(realVal)}%</span>
          ${inlineDelta}
        </div>
        <div class="h-1.5 w-full rounded-full ta-subtle overflow-hidden">
          <div class="h-full rounded-full transition-all duration-300" style="width:${pctBar.toFixed(1)}%; background:${below ? '#fa896b' : barColor}"></div>
        </div>
        <div class="text-[10px] ta-text-muted tabular-nums truncate">${footerLine}</div>
      </div>`;
    };
    const totBelow = Number(bk.totalKpi) < 100;
    const totBarPct = Math.min(100, Math.max(0, Number(bk.totalKpi) || 0));
    const totInlineDelta = showH1
      ? formatKpiDeltaHtmlV40(bk.totalKpi, bk1.totalKpi, { showPrev: false, isPct: false, sizeCls: 'text-[10.5px]' })
      : '';
    const totFooter = showH1
      ? `<span class="font-mono">H-1: ${f(bk1.totalKpi)}</span> • Target 100`
      : 'Total KPI Score (Target 100)';
    const totTip = showH1 ? ` title="${esc(buildKpiDeltaTipV40(hiLabel, h1Label, bk.totalKpi, bk1.totalKpi, false))}"` : '';

    strip.innerHTML = [
      cardItem('TTI 3x24 Jam', bk.ttiReal, bk1.ttiReal, bk.ttiAch, `${bk.ttiComply}/${bk.ttiPs} PS • Score ${f(bk.ttiScore)}`, '#5d87ff', 'TTI', 'all'),
      cardItem('FFG', bk.ffgReal, bk1.ffgReal, bk.ffgAch, `${bk.ffgComply}/${bk.ffgPs} PS • Score ${f(bk.ffgScore)}`, '#6366f1', 'FFG', 'all'),
      cardItem('TTR FFG', bk.ttrReal, bk1.ttrReal, bk.ttrAch, `${bk.ttrComply}/${bk.ttrGgn} GGN • Score ${f(bk.ttrScore)}`, '#ffae1f', 'TTR_FFG', 'all'),
      cardItem('PS / RE', bk.psReReal, bk1.psReReal, bk.psReAch, `${bk.psReJmlPs}/${bk.psReJmlRe} RE • Score ${f(bk.psReScore)}`, '#13deb9', 'PS_RE', 'ps'),
      `<div${totTip} class="rounded-xl border ${totBelow ? 'stat-tile-coral' : 'stat-tile-green'} p-3.5 flex flex-col justify-between gap-2">
        <div class="flex items-center justify-between gap-1">
          <span class="text-[10px] font-bold uppercase tracking-wider ta-text-muted truncate">Branch Pekalongan</span>
          <span class="px-1.5 py-0.5 rounded text-[9.5px] font-bold whitespace-nowrap ${totBelow ? 'bg-rose-500/15 text-rose-500' : 'bg-[#13deb9]/20 text-[#0fa98c]'}">${totBelow ? 'BELOW' : 'ON TARGET'}</span>
        </div>
        <div class="flex items-baseline gap-1.5 flex-wrap">
          <span class="text-xl font-extrabold tabular-nums leading-none ${totBelow ? 'text-rose-500' : 'text-[#0fa98c]'}">${f(bk.totalKpi)}</span>
          ${totInlineDelta}
        </div>
        <div class="h-1.5 w-full rounded-full ta-subtle overflow-hidden">
          <div class="h-full rounded-full transition-all duration-300" style="width:${totBarPct.toFixed(1)}%; background:${totBelow ? '#f43f5e' : '#13deb9'}"></div>
        </div>
        <div class="text-[10px] ta-text-muted tabular-nums truncate">${totFooter}</div>
      </div>`
    ].join('');
  }
}

function fmtKpiMonthKeyLabel_(monthKey) {
  const parts = String(monthKey || '').split('-');
  if (parts.length !== 2) return monthKey || '-';
  const mIdx = Number(parts[1]) - 1;
  return `${MONTH_NAMES[mIdx] || parts[1]} ${parts[0]}`;
}

function openKpiDetailModal(scopeType, scopeKey, metricGroup, initialTab = 'all', initialPeriod = 'hi') {
  const modal = document.getElementById('modalKpiDetail');
  const ctx = KAWAL_V40.kpiContext;
  if (!modal || !ctx) return;

  const allSource = window.__kawalAllOrdersV40 || allOrders || [];
  let scopedOrders = [];
  let scopedFfg = [];
  let scopedNc = [];
  let scopeLabel = 'BRANCH PEKALONGAN';

  if (scopeType === 'SA') {
    scopeLabel = scopeKey;
    scopedOrders = allSource.filter(o => getOrderSaV40(o) === scopeKey);
    scopedFfg = KAWAL_V40.ffgRows.filter(r => getOrderSaV40(r) === scopeKey);
    scopedNc = KAWAL_V40.ffgncRows.filter(r => getOrderSaV40(r) === scopeKey);
  } else if (scopeType === 'STO') {
    const stoUp = String(scopeKey || '').toUpperCase().trim();
    const parentSa = KAWAL_V40.stoToSa[stoUp] || '';
    scopeLabel = parentSa ? `${parentSa} • ${stoUp}` : stoUp;
    scopedOrders = allSource.filter(o => String(o.sto || o.workzone || '').toUpperCase().trim() === stoUp);
    scopedFfg = KAWAL_V40.ffgRows.filter(r => String(r.sto || '').toUpperCase().trim() === stoUp);
    scopedNc = KAWAL_V40.ffgncRows.filter(r => String(r.sto || '').toUpperCase().trim() === stoUp);
  } else {
    scopedOrders = allSource.filter(o => KAWAL_V40.saList.includes(getOrderSaV40(o)));
    scopedFfg = KAWAL_V40.ffgRows.filter(r => KAWAL_V40.saList.includes(getOrderSaV40(r)));
    scopedNc = KAWAL_V40.ffgncRows.filter(r => KAWAL_V40.saList.includes(getOrderSaV40(r)));
  }

  let tab = initialTab || 'all';
  if (metricGroup === 'PS_RE') {
    tab = ['ps', 're'].includes(tab) ? tab : 'ps';
  } else {
    tab = ['all', 'comply', 'non_comply'].includes(tab) ? tab : 'all';
  }

  const periodMode = (initialPeriod === 'h1' && ctx.hasH1) ? 'h1' : 'hi';

  KAWAL_V40.kpiModalState = {
    scopeType,
    scopeKey,
    scopeLabel,
    metricGroup,
    tab,
    periodMode,
    reportMonthKey: ctx.reportMonthKey,
    periodText: ctx.periodText,
    activePeriodText: ctx.periodText,
    activeEndDay: ctx.lastDay,
    activeDateYMD: '',
    ffgMonthKey: '',
    scopedOrders,
    scopedFfg,
    scopedNc,
    kpi: null,
    rows: null,
    filteredRows: []
  };

  const searchEl = document.getElementById('kpiModalSearch');
  if (searchEl) searchEl.value = '';

  refreshKpiDetailModalData_();
  modal.classList.remove('hidden');
}

function setKpiDetailModalPeriod(mode) {
  const ctx = KAWAL_V40.kpiContext;
  if (!ctx) return;
  if (mode === 'h1' && !ctx.hasH1) return;
  KAWAL_V40.kpiModalState.periodMode = mode === 'h1' ? 'h1' : 'hi';
  refreshKpiDetailModalData_();
}

function refreshKpiDetailModalData_() {
  const ctx = KAWAL_V40.kpiContext;
  const st = KAWAL_V40.kpiModalState;
  if (!ctx || !st) return;

  const isH1 = st.periodMode === 'h1' && ctx.hasH1 && ctx.periodEndH1;
  const activeEnd = isH1 ? ctx.periodEndH1 : ctx.periodEnd;
  const activeEndDay = isH1 ? (ctx.lastDay - 1) : ctx.lastDay;
  const activePeriodText = isH1 ? `${ctx.periodTextH1} (MTD H-1)` : `${ctx.periodText} (HI)`;
  const activeDateYMD = `${ctx.selYear}-${String(ctx.selMonth).padStart(2, '0')}-${String(activeEndDay).padStart(2, '0')}`;

  const k = calcKpiRowV40(
    st.scopedOrders || [],
    st.scopedFfg || [],
    st.scopedNc || [],
    ctx.reportMonthKey,
    ctx.periodStart,
    activeEnd,
    true
  );
  const rows = k.rows || {};

  st.kpi = k;
  st.rows = rows;
  st.ffgMonthKey = rows.ffgMonthKey || '';
  st.activePeriodText = activePeriodText;
  st.activeEndDay = activeEndDay;
  st.activeDateYMD = activeDateYMD;

  // Sync segmented period toggle UI
  const btnHi = document.getElementById('btnKpiModalPeriodHi');
  const btnH1 = document.getElementById('btnKpiModalPeriodH1');
  if (btnHi) {
    btnHi.textContent = `s.d. HI (${ctx.hiLabel})`;
    btnHi.className = !isH1
      ? 'kpi-modal-period-btn px-2.5 py-1 rounded-md bg-[#5d87ff] text-white transition cursor-pointer whitespace-nowrap tabular-nums'
      : 'kpi-modal-period-btn px-2.5 py-1 rounded-md ta-text-muted hover:text-[#5d87ff] transition cursor-pointer whitespace-nowrap tabular-nums';
  }
  if (btnH1) {
    btnH1.disabled = !ctx.hasH1;
    btnH1.textContent = ctx.hasH1 ? `MTD H-1 (${ctx.h1Label})` : 'MTD H-1 (-)';
    btnH1.title = ctx.hasH1
      ? `Tampilkan & unduh data 1 – ${ctx.h1Label}`
      : 'Belum ada data H-1 pada tanggal 1';
    btnH1.className = !ctx.hasH1
      ? 'kpi-modal-period-btn px-2.5 py-1 rounded-md ta-text-muted opacity-40 cursor-not-allowed whitespace-nowrap tabular-nums'
      : (isH1
          ? 'kpi-modal-period-btn px-2.5 py-1 rounded-md bg-[#5d87ff] text-white transition cursor-pointer whitespace-nowrap tabular-nums'
          : 'kpi-modal-period-btn px-2.5 py-1 rounded-md ta-text-muted hover:text-[#5d87ff] transition cursor-pointer whitespace-nowrap tabular-nums');
  }

  const exportLbl = document.getElementById('kpiModalExportLabel');
  const exportBtn = document.getElementById('btnKpiModalExport');
  if (exportLbl) exportLbl.textContent = isH1 ? 'Unduh Excel (H-1)' : 'Unduh Excel (HI)';
  if (exportBtn) exportBtn.title = `Unduh Excel data crosscheck periode ${activePeriodText}`;

  const f = (n) => Number(n || 0).toFixed(2);
  const metaMap = {
    TTI: {
      title: 'TTI 3x24 Jam',
      real: k.ttiReal,
      ach: k.ttiAch,
      subtitle: `${activePeriodText} • Comply: ${k.ttiComply} / PS: ${k.ttiPs} • Target: 93.31% • Score: ${f(k.ttiScore)}`
    },
    FFG: {
      title: 'FFG',
      real: k.ffgReal,
      ach: k.ffgAch,
      subtitle: `PS ${fmtKpiMonthKeyLabel_(rows.ffgMonthKey)} • Cutoff ${activePeriodText} • Comply: ${k.ffgComply} / PS: ${k.ffgPs} • Target: 98.29% • Score: ${f(k.ffgScore)}`
    },
    TTR_FFG: {
      title: 'TTR FFG',
      real: k.ttrReal,
      ach: k.ttrAch,
      subtitle: `GGN PS ${fmtKpiMonthKeyLabel_(rows.ffgMonthKey)} • Cutoff ${activePeriodText} • Comply: ${k.ttrComply} / GGN: ${k.ttrGgn} • Target: 80.81% • Score: ${f(k.ttrScore)}`
    },
    PS_RE: {
      title: 'PS / RE',
      real: k.psReReal,
      ach: k.psReAch,
      subtitle: `${activePeriodText} • PS: ${k.psReJmlPs} / RE: ${k.psReJmlRe} • Target: 86.24% • Score: ${f(k.psReScore)}`
    }
  };
  const m = metaMap[st.metricGroup] || metaMap.TTI;

  const titleEl = document.getElementById('kpiModalTitle');
  const subEl = document.getElementById('kpiModalSubtitle');
  const badgeEl = document.getElementById('kpiModalBadge');
  if (titleEl) titleEl.textContent = `${m.title} • ${st.scopeLabel}`;
  if (subEl) subEl.textContent = m.subtitle;
  if (badgeEl) {
    const meets = Number(m.ach || 0) >= 100;
    badgeEl.textContent = `Real ${f(m.real)}% (ACH ${f(m.ach)}%)`;
    badgeEl.className = meets
      ? 'px-2 py-0.5 rounded-md text-[10px] font-bold border bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30 tabular-nums'
      : 'px-2 py-0.5 rounded-md text-[10px] font-bold border bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25 tabular-nums';
  }

  renderKpiDetailModalTabs();
  renderKpiDetailModalTable();
}

function closeKpiDetailModal() {
  document.getElementById('modalKpiDetail')?.classList.add('hidden');
}

function setKpiDetailModalTab(tab) {
  KAWAL_V40.kpiModalState.tab = tab;
  renderKpiDetailModalTabs();
  renderKpiDetailModalTable();
}

function renderKpiDetailModalTabs() {
  const host = document.getElementById('kpiModalTabs');
  if (!host) return;
  const { metricGroup, tab, rows } = KAWAL_V40.kpiModalState;
  const btn = (val, label, cnt, activeCls) => {
    const isAct = tab === val;
    const cls = isAct ? activeCls : 'ta-subtle border ta-text-muted hover:border-[#5d87ff]';
    return `<button type="button" onclick="setKpiDetailModalTab('${val}')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer tabular-nums ${cls}">${label} (${cnt})</button>`;
  };

  if (metricGroup === 'TTI') {
    host.innerHTML = [
      btn('all', 'Semua PS', (rows.ttiAll || []).length, 'bg-[#5d87ff] text-white border border-[#5d87ff]'),
      btn('comply', 'Comply ≤72j', (rows.ttiComply || []).length, 'bg-[#13deb9] text-[#0b2e28] border border-[#13deb9]'),
      btn('non_comply', 'Non-Comply', (rows.ttiNonComply || []).length, 'bg-rose-500 text-white border border-rose-500')
    ].join('');
  } else if (metricGroup === 'FFG') {
    host.innerHTML = [
      btn('all', 'Semua PS', (rows.ffgAll || []).length, 'bg-indigo-500 text-white border border-indigo-500'),
      btn('comply', 'Comply', (rows.ffgComply || []).length, 'bg-[#13deb9] text-[#0b2e28] border border-[#13deb9]'),
      btn('non_comply', 'Non-Comply (GGN)', (rows.ffgNonComply || []).length, 'bg-rose-500 text-white border border-rose-500')
    ].join('');
  } else if (metricGroup === 'TTR_FFG') {
    host.innerHTML = [
      btn('all', 'Semua GGN', (rows.ttrAll || []).length, 'bg-[#ffae1f] text-[#2b1d00] border border-[#ffae1f]'),
      btn('comply', 'Comply', (rows.ttrComply || []).length, 'bg-[#13deb9] text-[#0b2e28] border border-[#13deb9]'),
      btn('non_comply', 'Non-Comply', (rows.ttrNonComply || []).length, 'bg-rose-500 text-white border border-rose-500')
    ].join('');
  } else {
    host.innerHTML = [
      btn('ps', 'PS', (rows.psRePs || []).length, 'bg-[#13deb9] text-[#0b2e28] border border-[#13deb9]'),
      btn('re', 'RE', (rows.psReRe || []).length, 'bg-[#5d87ff] text-white border border-[#5d87ff]')
    ].join('');
  }
}

function getKpiModalActiveBaseRows_() {
  const { metricGroup, tab, rows } = KAWAL_V40.kpiModalState;
  if (!rows) return [];
  if (metricGroup === 'TTI') {
    if (tab === 'comply') return rows.ttiComply || [];
    if (tab === 'non_comply') return rows.ttiNonComply || [];
    return rows.ttiAll || [];
  }
  if (metricGroup === 'FFG') {
    if (tab === 'comply') return rows.ffgComply || [];
    if (tab === 'non_comply') return rows.ffgNonComply || [];
    return rows.ffgAll || [];
  }
  if (metricGroup === 'TTR_FFG') {
    if (tab === 'comply') return rows.ttrComply || [];
    if (tab === 'non_comply') return rows.ttrNonComply || [];
    return rows.ttrAll || [];
  }
  return tab === 're' ? (rows.psReRe || []) : (rows.psRePs || []);
}

function renderKpiDetailModalTable() {
  const thead = document.getElementById('kpiModalTableHead');
  const tbody = document.getElementById('kpiModalTableBody');
  const footer = document.getElementById('kpiModalFooterInfo');
  if (!thead || !tbody) return;

  const { metricGroup, tab, activePeriodText } = KAWAL_V40.kpiModalState;
  const q = (document.getElementById('kpiModalSearch')?.value || '').trim().toLowerCase();
  const baseRows = getKpiModalActiveBaseRows_();

  const fmtDateFull = (iso) => {
    if (!iso) return '-';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  };

  let filtered = baseRows;
  if (q) {
    filtered = baseRows.filter(item => {
      let hay = '';
      if (metricGroup === 'TTI' || metricGroup === 'PS_RE') {
        const o = item.order;
        hay = [
          o.sc_normalized, o.customer_name, o.service_no, o.workzone, getOrderSaV40(o),
          getOrderTeamName(o), o.teknisi_nama, o.kpro_error_code, o.kpro_suberror_code,
          o.kendala_sub, o.catatan_teknisi, o.engineer_memo_short,
          item.isComply === true ? 'comply' : (item.isComply === false ? 'non-comply' : ''),
          item.isCarryover ? 'carryover' : ''
        ].join(' ').toLowerCase();
      } else if (metricGroup === 'FFG') {
        const r = item.row;
        const incStr = (item.incidents || []).map(x => `${x.row.trouble_no} ${x.row.trouble_headline || ''} ${x.row.f_ttr || ''}`).join(' ');
        hay = [
          r.order_id, r.no_inet, r.sto, r.org_3, getOrderSaV40(r), r.transaksi, r.f_tti,
          item.isComply ? 'comply' : 'non-comply', incStr
        ].join(' ').toLowerCase();
      } else {
        const g = item.row;
        hay = [
          g.trouble_no, g.order_id, g.sto, g.org_3, getOrderSaV40(g), g.f_ttr,
          g.trouble_headline, g.jenis_ggn_baru, g.actual_solution, g.desc_solution, g.odc,
          item.isComply ? 'comply' : 'non-comply'
        ].join(' ').toLowerCase();
      }
      return hay.includes(q);
    });
  }

  KAWAL_V40.kpiModalState.filteredRows = filtered;
  if (footer) {
    footer.textContent = `Menampilkan ${filtered.length} dari ${baseRows.length} data • Periode: ${activePeriodText || '-'}`;
  }

  if (metricGroup === 'TTI') {
    thead.innerHTML = `<tr>
      <th class="py-2.5 px-3 w-10 text-center">No</th>
      <th class="py-2.5 px-3 min-w-[180px]">SC / Customer</th>
      <th class="py-2.5 px-3 min-w-[90px]">SA / STO</th>
      <th class="py-2.5 px-3 min-w-[120px]">Status</th>
      <th class="py-2.5 px-3 min-w-[140px]">Created / PS</th>
      <th class="py-2.5 px-3 text-center min-w-[95px]">Durasi TTI</th>
      <th class="py-2.5 px-3 text-center min-w-[100px]">Hasil TTI</th>
      <th class="py-2.5 px-3 min-w-[140px]">Tim / Teknisi</th>
    </tr>`;
    if (filtered.length === 0) {
      tbody.innerHTML = renderTableEmptyHtml(8, 'Tidak ada data ditemukan', 'Coba hapus kata kunci pencarian atau pilih tab lain.');
      return;
    }
    tbody.innerHTML = filtered.map((item, idx) => {
      const o = item.order;
      const stInfo = getEffectiveStatusInfo(o);
      const srcPill = stInfo.source !== 'BIMA'
        ? `<span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-semibold ta-subtle border ta-text-muted">${esc(stInfo.source)}</span>` : '';
      const durTxt = item.durasiJam !== null ? `${Number(item.durasiJam).toFixed(1)} jam` : '-';
      const resBadge = item.isComply
        ? '<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30">COMPLY</span>'
        : '<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-rose-500/12 text-rose-500 border-rose-500/30">NON-COMPLY</span>';
      return `<tr class="ta-row align-top transition-colors">
        <td class="py-2.5 px-3 text-center ta-text-muted font-mono tabular-nums">${idx + 1}</td>
        <td class="py-2.5 px-3">
          <div class="font-mono font-semibold ta-text-strong">${esc(o.sc_normalized)}</div>
          <div class="text-[10px] ta-text-muted truncate max-w-[190px]">${esc(o.customer_name || '-')}</div>
        </td>
        <td class="py-2.5 px-3">
          <div class="font-semibold ta-text-strong">${esc(o.workzone || '-')}</div>
          <div class="text-[10px] ta-text-muted">${esc(getOrderSaV40(o))}</div>
        </td>
        <td class="py-2.5 px-3"><div class="flex items-center flex-wrap gap-y-1">${statusBadge(stInfo.status)}${srcPill}</div></td>
        <td class="py-2.5 px-3 text-[10px] font-mono tabular-nums">
          <div class="ta-text-muted">Cr: <span class="ta-text-strong">${fmtDate(o.date_created)}</span></div>
          <div class="text-[#0fa98c]">PS: ${fmtDate(getKproOfficialPsDate(o))}</div>
        </td>
        <td class="py-2.5 px-3 text-center font-mono font-semibold tabular-nums ${item.isComply ? 'ta-text-strong' : 'text-rose-500'}">${durTxt}</td>
        <td class="py-2.5 px-3 text-center">${resBadge}</td>
        <td class="py-2.5 px-3">
          <div class="font-semibold ta-text-strong">${esc(getOrderTeamName(o) || 'Unassigned')}</div>
          ${o.teknisi_nama ? `<div class="text-[10px] ta-text-muted truncate max-w-[140px]">${esc(o.teknisi_nama)}</div>` : ''}
        </td>
      </tr>`;
    }).join('');
    return;
  }

  if (metricGroup === 'FFG') {
    thead.innerHTML = `<tr>
      <th class="py-2.5 px-3 w-10 text-center">No</th>
      <th class="py-2.5 px-3 min-w-[175px]">Order ID / No. Inet</th>
      <th class="py-2.5 px-3 min-w-[90px]">SA / STO</th>
      <th class="py-2.5 px-3 min-w-[155px]">Tgl Reg / Tgl PS</th>
      <th class="py-2.5 px-3 min-w-[115px]">Transaksi / Durasi</th>
      <th class="py-2.5 px-3 text-center min-w-[100px]">Status FFG</th>
      <th class="py-2.5 px-3 min-w-[200px]">Tiket GGN (&lt;90 Hari)</th>
    </tr>`;
    if (filtered.length === 0) {
      tbody.innerHTML = renderTableEmptyHtml(7, 'Tidak ada data ditemukan', 'Coba hapus kata kunci pencarian atau pilih tab lain.');
      return;
    }
    tbody.innerHTML = filtered.map((item, idx) => {
      const r = item.row;
      const resBadge = item.isComply
        ? '<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30">COMPLY</span>'
        : '<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-rose-500/12 text-rose-500 border-rose-500/30">NON-COMPLY</span>';
      const incHtml = item.incidents && item.incidents.length > 0
        ? item.incidents.map(inc => {
            const g = inc.row;
            const ageStr = Number.isFinite(inc.ageDays) ? `${Math.round(inc.ageDays)} hr` : '-';
            return `<div class="text-[10px] leading-snug mb-1 last:mb-0">
              <span class="font-mono font-semibold text-rose-500">${esc(g.trouble_no)}</span>
              <span class="ta-text-muted ml-1">(${ageStr} • ${esc(g.f_ttr || '-')})</span>
              ${g.trouble_headline ? `<div class="ta-text-muted truncate max-w-[230px]" title="${esc(g.trouble_headline)}">${esc(g.trouble_headline)}</div>` : ''}
            </div>`;
          }).join('')
        : '<span class="ta-text-muted opacity-40">-</span>';
      return `<tr class="ta-row align-top transition-colors">
        <td class="py-2.5 px-3 text-center ta-text-muted font-mono tabular-nums">${idx + 1}</td>
        <td class="py-2.5 px-3">
          <div class="font-mono font-semibold ta-text-strong">${esc(r.order_id || '-')}</div>
          <div class="text-[10px] ta-text-muted font-mono">${esc(r.no_inet || '-')}</div>
        </td>
        <td class="py-2.5 px-3">
          <div class="font-semibold ta-text-strong">${esc(r.sto || '-')}</div>
          <div class="text-[10px] ta-text-muted">${esc(getOrderSaV40(r))}</div>
        </td>
        <td class="py-2.5 px-3 text-[10px] font-mono tabular-nums">
          <div class="ta-text-muted">Reg: <span class="ta-text-strong">${fmtDateFull(r.tgl_reg)}</span></div>
          <div class="text-[#0fa98c]">PS: ${fmtDateFull(r.tgl_ps)}</div>
        </td>
        <td class="py-2.5 px-3">
          <div class="font-semibold ta-text-strong">${esc(r.transaksi || '-')}</div>
          <div class="text-[10px] ta-text-muted font-mono">${r.kpi_durasi != null ? `${Number(r.kpi_durasi).toFixed(1)} jam` : '-'} ${r.f_tti ? `• ${esc(r.f_tti)}` : ''}</div>
        </td>
        <td class="py-2.5 px-3 text-center">${resBadge}</td>
        <td class="py-2.5 px-3">${incHtml}</td>
      </tr>`;
    }).join('');
    return;
  }

  if (metricGroup === 'TTR_FFG') {
    thead.innerHTML = `<tr>
      <th class="py-2.5 px-3 w-10 text-center">No</th>
      <th class="py-2.5 px-3 min-w-[175px]">Trouble No / Order ID</th>
      <th class="py-2.5 px-3 min-w-[85px]">SA / STO</th>
      <th class="py-2.5 px-3 min-w-[155px]">Open / Close</th>
      <th class="py-2.5 px-3 text-center min-w-[95px]">Umur / TTR</th>
      <th class="py-2.5 px-3 text-center min-w-[100px]">Status TTR</th>
      <th class="py-2.5 px-3 min-w-[210px]">Headline / Solusi</th>
    </tr>`;
    if (filtered.length === 0) {
      tbody.innerHTML = renderTableEmptyHtml(7, 'Tidak ada data ditemukan', 'Coba hapus kata kunci pencarian atau pilih tab lain.');
      return;
    }
    tbody.innerHTML = filtered.map((item, idx) => {
      const g = item.row;
      const resBadge = item.isComply
        ? `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30">${esc(g.f_ttr || 'TTR-COMP')}</span>`
        : `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-rose-500/12 text-rose-500 border-rose-500/30">${esc(g.f_ttr || 'NON-COMP')}</span>`;
      const ageTxt = Number.isFinite(item.ageDays) ? `${Math.round(item.ageDays)} hr` : '-';
      const ttrTxt = g.ttr_open_tclose != null ? `${Number(g.ttr_open_tclose).toFixed(1)} jam` : '-';
      return `<tr class="ta-row align-top transition-colors">
        <td class="py-2.5 px-3 text-center ta-text-muted font-mono tabular-nums">${idx + 1}</td>
        <td class="py-2.5 px-3">
          <div class="font-mono font-semibold ta-text-strong">${esc(g.trouble_no || '-')}</div>
          <div class="text-[10px] ta-text-muted font-mono">${esc(g.order_id || '-')}</div>
        </td>
        <td class="py-2.5 px-3">
          <div class="font-semibold ta-text-strong">${esc(g.sto || '-')}</div>
          <div class="text-[10px] ta-text-muted">${esc(getOrderSaV40(g))}</div>
        </td>
        <td class="py-2.5 px-3 text-[10px] font-mono tabular-nums">
          <div class="ta-text-muted">Open: <span class="ta-text-strong">${fmtDateFull(g.trouble_opentime)}</span></div>
          <div class="ta-text-muted">Close: <span class="ta-text-strong">${fmtDateFull(g.date_close)}</span></div>
        </td>
        <td class="py-2.5 px-3 text-center text-[10px] font-mono tabular-nums">
          <div class="ta-text-strong font-semibold">${ageTxt}</div>
          <div class="ta-text-muted">${ttrTxt}</div>
        </td>
        <td class="py-2.5 px-3 text-center">${resBadge}</td>
        <td class="py-2.5 px-3">
          <div class="font-medium ta-text-strong truncate max-w-[230px]" title="${esc(g.trouble_headline || '')}">${esc(g.trouble_headline || '-')}</div>
          ${(g.actual_solution || g.desc_solution) ? `<div class="text-[10px] ta-text-muted truncate max-w-[230px]" title="${esc(g.actual_solution || g.desc_solution)}">${esc(g.actual_solution || g.desc_solution)}</div>` : ''}
        </td>
      </tr>`;
    }).join('');
    return;
  }

  // PS / RE
  thead.innerHTML = `<tr>
    <th class="py-2.5 px-3 w-10 text-center">No</th>
    <th class="py-2.5 px-3 min-w-[180px]">SC / Customer</th>
    <th class="py-2.5 px-3 min-w-[85px]">SA / STO</th>
    <th class="py-2.5 px-3 min-w-[125px]">Status</th>
    <th class="py-2.5 px-3 min-w-[135px]">Created / PS</th>
    <th class="py-2.5 px-3 min-w-[135px]">Tim / Teknisi</th>
    <th class="py-2.5 px-3 min-w-[185px]">Kendala / Catatan</th>
  </tr>`;
  if (filtered.length === 0) {
    tbody.innerHTML = renderTableEmptyHtml(7, 'Tidak ada data ditemukan', 'Coba hapus kata kunci pencarian atau pilih tab lain.');
    return;
  }
  tbody.innerHTML = filtered.map((item, idx) => {
    const o = item.order;
    const stInfo = getEffectiveStatusInfo(o);
    const srcPill = stInfo.source !== 'BIMA'
      ? `<span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-semibold ta-subtle border ta-text-muted">${esc(stInfo.source)}</span>` : '';
    const psDate = isKproOfficialPs(o) ? getKproOfficialPsDate(o) : null;
    const errText = [o.kpro_error_code, o.kpro_suberror_code].filter(Boolean).join(' / ');
    const memoTxt = o.catatan_teknisi || o.engineer_memo_short || o.kpro_engineer_memo || o.detail_kendala_manual || o.keterangan_manual || '';
    const carryPill = (tab === 'ps' && item.isCarryover)
      ? '<span class="ml-1.5 px-1.5 py-[0.5px] rounded tile-amber text-[#d98a00] text-[9px] font-semibold">Carryover</span>' : '';
    return `<tr class="ta-row align-top transition-colors">
      <td class="py-2.5 px-3 text-center ta-text-muted font-mono tabular-nums">${idx + 1}</td>
      <td class="py-2.5 px-3">
        <div class="font-mono font-semibold ta-text-strong flex items-center flex-wrap">${esc(o.sc_normalized)}${carryPill}</div>
        <div class="text-[10px] ta-text-muted truncate max-w-[190px]">${esc(o.customer_name || '-')}</div>
      </td>
      <td class="py-2.5 px-3">
        <div class="font-semibold ta-text-strong">${esc(o.workzone || '-')}</div>
        <div class="text-[10px] ta-text-muted">${esc(getOrderSaV40(o))}</div>
      </td>
      <td class="py-2.5 px-3"><div class="flex items-center flex-wrap gap-y-1">${statusBadge(stInfo.status)}${srcPill}</div></td>
      <td class="py-2.5 px-3 text-[10px] font-mono tabular-nums">
        <div class="ta-text-muted">Cr: <span class="ta-text-strong">${fmtDate(o.date_created)}</span></div>
        ${psDate ? `<div class="text-[#0fa98c]">PS: ${fmtDate(psDate)}</div>` : ''}
      </td>
      <td class="py-2.5 px-3">
        <div class="font-semibold ta-text-strong">${esc(getOrderTeamName(o) || 'Unassigned')}</div>
        ${o.teknisi_nama ? `<div class="text-[10px] ta-text-muted truncate max-w-[140px]">${esc(o.teknisi_nama)}</div>` : ''}
      </td>
      <td class="py-2.5 px-3">
        ${errText ? `<span class="inline-block px-1.5 py-0.5 rounded tile-amber text-[#d98a00] text-[10px] font-semibold mb-0.5">${esc(errText)}</span>` : ''}
        ${memoTxt ? `<div class="text-[10px] ta-text-muted truncate max-w-[220px]" title="${esc(memoTxt)}">${esc(memoTxt)}</div>` : (!errText ? '<span class="ta-text-muted opacity-40">-</span>' : '')}
      </td>
    </tr>`;
  }).join('');
}

function exportKpiDetailModalExcel() {
  if (!canDownloadData()) {
    Swal.fire('Akses Ditolak', 'Role viewer hanya memiliki akses lihat tanpa unduh data.', 'warning');
    return;
  }
  const st = KAWAL_V40.kpiModalState;
  const rowsData = st.filteredRows || [];
  if (!rowsData.length) {
    Swal.fire('Info', 'Tidak ada data untuk diunduh.', 'info');
    return;
  }

  const fmtIso = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  let exportRows = [];
  if (st.metricGroup === 'TTI') {
    exportRows = rowsData.map((item, idx) => {
      const o = item.order;
      const stInfo = getEffectiveStatusInfo(o);
      const wos = Array.isArray(o.workorders) ? o.workorders.map(w => w.wo_number).filter(Boolean).join(', ') : '';
      return {
        'No': idx + 1,
        'SC': o.sc_normalized || '',
        'Workorder': wos,
        'Service Area': getOrderSaV40(o),
        'STO': o.workzone || '',
        'Service No': o.service_no || '',
        'Customer': o.customer_name || '',
        'Produk': getOrderProductName(o),
        'Paket': o.package_name || '',
        'Status': stInfo.status,
        'Sumber Status': stInfo.source,
        'Date Created': fmtIso(o.date_created),
        'Booking / Manja': fmtIso(getEffectiveBookingDate(o)),
        'Tanggal PS': fmtIso(getKproOfficialPsDate(o)),
        'Durasi TTI (Jam)': item.durasiJam !== null ? Number(item.durasiJam.toFixed(2)) : '',
        'Status TTI': item.isComply ? 'COMPLY' : 'NON-COMPLY',
        'Tim': getOrderTeamName(o) || 'Unassigned',
        'Teknisi': o.teknisi_nama || '',
        'Catatan Teknisi / Memo': o.catatan_teknisi || o.engineer_memo_full || o.engineer_memo_short || o.kpro_engineer_memo || ''
      };
    });
  } else if (st.metricGroup === 'FFG') {
    exportRows = rowsData.map((item, idx) => {
      const r = item.row;
      const inc = (item.incidents && item.incidents[0]) ? item.incidents[0] : null;
      return {
        'No': idx + 1,
        'Order ID': r.order_id || '',
        'No. Inet': r.no_inet || '',
        'Service Area': getOrderSaV40(r),
        'STO': r.sto || '',
        'Transaksi': r.transaksi || '',
        'Tgl Reg': fmtIso(r.tgl_reg),
        'Tgl PI': fmtIso(r.tgl_pi),
        'Tgl PS': fmtIso(r.tgl_ps),
        'Durasi KPI (Jam)': r.kpi_durasi != null ? Number(r.kpi_durasi) : '',
        'F_TTI': r.f_tti || '',
        'Status FFG': item.isComply ? 'COMPLY' : 'NON-COMPLY',
        'Jumlah Tiket GGN': (item.incidents || []).length,
        'Trouble No': (item.incidents || []).map(x => x.row.trouble_no).filter(Boolean).join(', '),
        'Open GGN': inc ? fmtIso(inc.row.trouble_opentime) : '',
        'Umur PSB-GGN (Hari)': inc && Number.isFinite(inc.ageDays) ? Number(inc.ageDays.toFixed(1)) : '',
        'F_TTR': inc ? (inc.row.f_ttr || '') : '',
        'Headline GGN': inc ? (inc.row.trouble_headline || '') : '',
        'Last Update': fmtIso(r.last_update)
      };
    });
  } else if (st.metricGroup === 'TTR_FFG') {
    exportRows = rowsData.map((item, idx) => {
      const g = item.row;
      return {
        'No': idx + 1,
        'Trouble No': g.trouble_no || '',
        'Order ID': g.order_id || '',
        'Service Area': getOrderSaV40(g),
        'STO': g.sto || '',
        'Tgl PS': fmtIso(item.tglPs),
        'Umur PSB-GGN (Hari)': Number.isFinite(item.ageDays) ? Number(item.ageDays.toFixed(1)) : '',
        'Trouble Open': fmtIso(g.trouble_opentime),
        'Date Close': fmtIso(g.date_close),
        'TTR Open-Close (Jam)': g.ttr_open_tclose != null ? Number(g.ttr_open_tclose) : '',
        'TTR Freeze (Jam)': g.ttr_first_assign_freeze != null ? Number(g.ttr_first_assign_freeze) : '',
        'F_TTR': g.f_ttr || '',
        'Status TTR': item.isComply ? 'COMPLY' : 'NON-COMPLY',
        'Headline': g.trouble_headline || '',
        'Jenis GGN': g.jenis_ggn_baru || '',
        'Actual Solution': g.actual_solution || '',
        'Desc Solution': g.desc_solution || '',
        'ODC': g.odc || '',
        'Channel': g.channel || '',
        'Last Update': fmtIso(g.last_update)
      };
    });
  } else {
    exportRows = rowsData.map((item, idx) => {
      const o = item.order;
      const stInfo = getEffectiveStatusInfo(o);
      const wos = Array.isArray(o.workorders) ? o.workorders.map(w => w.wo_number).filter(Boolean).join(', ') : '';
      return {
        'No': idx + 1,
        'SC': o.sc_normalized || '',
        'Workorder': wos,
        'Service Area': getOrderSaV40(o),
        'STO': o.workzone || '',
        'ODP': o.odp_display || '',
        'Service No': o.service_no || '',
        'Customer': o.customer_name || '',
        'Produk': getOrderProductName(o),
        'Paket': o.package_name || '',
        'Status': stInfo.status,
        'Sumber Status': stInfo.source,
        'Date Created': fmtIso(o.date_created),
        'Booking / Manja': fmtIso(getEffectiveBookingDate(o)),
        'Status Date': fmtIso(getEffectiveStatusDate(o)),
        'Tanggal PS': isKproOfficialPs(o) ? fmtIso(getKproOfficialPsDate(o)) : '',
        'Carryover': st.tab === 'ps' ? (item.isCarryover ? 'Ya' : 'Tidak') : '',
        'Tim': getOrderTeamName(o) || 'Unassigned',
        'Teknisi': o.teknisi_nama || '',
        'KPRO Error': o.kpro_error_code || '',
        'KPRO Sub-Error': o.kpro_suberror_code || '',
        'Kendala Manual': o.kendala_sub || '',
        'Catatan Teknisi / Memo': o.catatan_teknisi || o.engineer_memo_full || o.engineer_memo_short || o.kpro_engineer_memo || ''
      };
    });
  }

  const slug = (s) => String(s || '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const tabLabelMap = { all: 'Semua', comply: 'Comply', non_comply: 'Non_Comply', ps: 'PS', re: 'RE' };
  const modeTag = st.periodMode === 'h1' ? 'MTD_H1' : 'HI';
  const dateTag = st.activeDateYMD || st.reportMonthKey;
  const periodSlug = (st.metricGroup === 'FFG' || st.metricGroup === 'TTR_FFG')
    ? `${st.ffgMonthKey || st.reportMonthKey}_${modeTag}_${dateTag}`
    : `${modeTag}_${dateTag}`;
  const filename = `KAWAL_KPI_${slug(st.metricGroup)}_${slug(st.scopeLabel)}_${tabLabelMap[st.tab] || slug(st.tab)}_${slug(periodSlug)}.xlsx`;

  const triggerDownload = (blob, dlName) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = dlName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
  };

  try {
    if (typeof XLSX !== 'undefined' && XLSX.utils && XLSX.write) {
      const ws = XLSX.utils.json_to_sheet(exportRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `${st.metricGroup}_${modeTag}_${tabLabelMap[st.tab] || st.tab}`.slice(0, 31));
      const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      triggerDownload(blob, filename);
      return;
    }
  } catch (xlsxErr) {
    console.warn('XLSX KPI export fallback ke CSV:', xlsxErr);
  }

  try {
    const headers = Object.keys(exportRows[0]);
    const csvLines = [
      headers.join(','),
      ...exportRows.map(r => headers.map(h => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(','))
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, filename.replace(/\.xlsx$/, '.csv'));
  } catch (err) {
    Swal.fire('Gagal Unduh', err.message || 'Terjadi kesalahan saat mengekspor data.', 'error');
  }
}

const PS_RE_DAILY_TARGET = 86.24;
const DAY_SHORT_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

KAWAL_V40.psReDailyMode = 'both'; // 'both' | 'pct' | 'count'
KAWAL_V40.psReDailyShowChart = true;
KAWAL_V40.psReDailyShowH1 = true;
KAWAL_V40.psReDailyExpandedSa = {};

function togglePsReDailyH1() {
  KAWAL_V40.psReDailyShowH1 = !KAWAL_V40.psReDailyShowH1;
  syncH1SwitchUi_('btnPsReToggleH1', 'psReH1SwitchTrack', KAWAL_V40.psReDailyShowH1);
  renderPsReDailyTableV40(window.__kawalAllOrdersV40 || allOrders || [], { skipChart: true });
}
KAWAL_V40.psReDailyCache = null;
KAWAL_V40.psReModalState = { title: '', pctText: '', meetsTarget: true, tab: 'ps', psRows: [], reRows: [] };

function togglePsReDailyChart() {
  KAWAL_V40.psReDailyShowChart = !KAWAL_V40.psReDailyShowChart;
  const wrap = document.getElementById('psReDailyChartWrap');
  const btn = document.getElementById('btnPsReToggleChart');
  if (wrap) wrap.classList.toggle('hidden', !KAWAL_V40.psReDailyShowChart);
  if (btn) {
    btn.className = KAWAL_V40.psReDailyShowChart
      ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#5d87ff] bg-[#5d87ff]/15 text-[#5d87ff] text-[10.5px] font-semibold transition cursor-pointer'
      : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border ta-border ta-subtle ta-text-muted hover:border-[#5d87ff] hover:text-[#5d87ff] text-[10.5px] font-semibold transition cursor-pointer';
  }
  if (KAWAL_V40.psReDailyShowChart) {
    renderPsReDailyChartV40();
  } else if (chartPsReDaily) {
    chartPsReDaily.destroy();
    chartPsReDaily = null;
  }
}

function setPsReDailyMode(mode) {
  KAWAL_V40.psReDailyMode = ['both', 'pct', 'count'].includes(mode) ? mode : 'both';
  document.querySelectorAll('.psre-mode-btn').forEach(btn => {
    const isAct = btn.dataset.psredmode === KAWAL_V40.psReDailyMode;
    btn.className = isAct
      ? 'psre-mode-btn px-2.5 py-1 rounded-md bg-[#5d87ff] text-white transition cursor-pointer'
      : 'psre-mode-btn px-2.5 py-1 rounded-md ta-text-muted hover:text-[#5d87ff] transition cursor-pointer';
  });
  renderPsReDailyTableV40(window.__kawalAllOrdersV40 || allOrders || [], { skipChart: true });
}

function togglePsReDailySa(sa) {
  KAWAL_V40.psReDailyExpandedSa[sa] = !KAWAL_V40.psReDailyExpandedSa[sa];
  renderPsReDailyTableV40(window.__kawalAllOrdersV40 || allOrders || [], { skipChart: true });
}

function renderPsReDailyChartV40() {
  if (typeof ApexCharts === 'undefined') return;
  const host = document.getElementById('chartPsReDaily');
  const wrap = document.getElementById('psReDailyChartWrap');
  const cache = KAWAL_V40.psReDailyCache;
  if (!host || !cache) return;
  if (!KAWAL_V40.psReDailyShowChart) {
    if (wrap) wrap.classList.add('hidden');
    return;
  }
  if (wrap) wrap.classList.remove('hidden');

  const { selYear, selMonth, endDay, monthName, saBuckets, branchBucket } = cache;
  const categories = [];
  for (let d = 1; d <= endDay; d++) {
    categories.push(String(d).padStart(2, '0'));
  }

  const seriesMeta = [
    { name: 'BRANCH PEKALONGAN', scopeType: 'BRANCH', scopeKey: 'BRANCH', bucket: branchBucket },
    { name: 'SA PEKALONGAN',     scopeType: 'SA',     scopeKey: 'SA PEKALONGAN', bucket: saBuckets['SA PEKALONGAN'] },
    { name: 'SA PEMALANG',       scopeType: 'SA',     scopeKey: 'SA PEMALANG',   bucket: saBuckets['SA PEMALANG'] },
    { name: 'SA TEGAL',          scopeType: 'SA',     scopeKey: 'SA TEGAL',      bucket: saBuckets['SA TEGAL'] },
    { name: 'SA BREBES',         scopeType: 'SA',     scopeKey: 'SA BREBES',     bucket: saBuckets['SA BREBES'] }
  ];

  const allNumeric = [];
  const series = seriesMeta.map(m => {
    const data = [];
    for (let d = 1; d <= endDay; d++) {
      const dayObj = m.bucket?.days[d];
      const psCnt = dayObj ? dayObj.ps.length : 0;
      const reCnt = dayObj ? dayObj.re.length : 0;
      if (reCnt > 0) {
        const val = Number(((psCnt / reCnt) * 100).toFixed(1));
        data.push(val);
        allNumeric.push(val);
      } else {
        data.push(null);
      }
    }
    return { name: m.name, data };
  });

  const minVal = allNumeric.length ? Math.min(...allNumeric, PS_RE_DAILY_TARGET) : 0;
  const maxVal = allNumeric.length ? Math.max(...allNumeric, PS_RE_DAILY_TARGET) : 100;
  const yMin = allNumeric.length ? Math.max(0, Math.floor((minVal - 10) / 10) * 10) : 0;
  const yMax = allNumeric.length ? Math.ceil((maxVal + 10) / 10) * 10 : 100;

  const { dark, gridColor, foreColor, textStrong: branchColor } = getChartThemeTokens();
  const colors = [branchColor, '#5d87ff', '#f59e0b', '#10b981', '#8b5cf6'];
  const monthShort = monthName.slice(0, 3);

  if (chartPsReDaily) {
    chartPsReDaily.destroy();
    chartPsReDaily = null;
  }

  chartPsReDaily = new ApexCharts(host, {
    chart: {
      type: 'line',
      height: 245,
      fontFamily: 'Plus Jakarta Sans, sans-serif',
      foreColor,
      toolbar: { show: false },
      zoom: { enabled: false },
      animations: { enabled: true, speed: 280 },
      events: {
        markerClick: (_event, _chartContext, cfg) => {
          if (cfg.dataPointIndex < 0 || cfg.seriesIndex < 0) return;
          const m = seriesMeta[cfg.seriesIndex];
          if (!m) return;
          openPsReDailyModal(m.scopeType, m.scopeKey, cfg.dataPointIndex + 1);
        }
      }
    },
    theme: { mode: dark ? 'dark' : 'light' },
    series,
    colors,
    stroke: {
      width: [3, 1.8, 1.8, 1.8, 1.8],
      curve: 'smooth'
    },
    markers: {
      size: [3.5, 0, 0, 0, 0],
      strokeWidth: 1.5,
      strokeColors: dark ? '#172235' : '#ffffff',
      hover: { size: 5 }
    },
    dataLabels: { enabled: false },
    xaxis: {
      categories,
      axisBorder: { color: gridColor },
      axisTicks: { color: gridColor },
      labels: { style: { fontSize: '10px' } },
      tooltip: { enabled: false }
    },
    yaxis: {
      min: yMin,
      max: yMax,
      tickAmount: 4,
      labels: {
        style: { fontSize: '10px' },
        formatter: (v) => `${Math.round(v)}%`
      }
    },
    annotations: {
      yaxis: [{
        y: PS_RE_DAILY_TARGET,
        borderColor: '#f43f5e',
        strokeDashArray: 4,
        borderWidth: 1.5,
        label: {
          borderColor: '#f43f5e',
          offsetX: -4,
          offsetY: -4,
          style: {
            color: '#ffffff',
            background: '#f43f5e',
            fontSize: '9.5px',
            fontWeight: 700,
            padding: { left: 6, right: 6, top: 2, bottom: 2 }
          },
          text: `Target ${PS_RE_DAILY_TARGET}%`
        }
      }]
    },
    grid: {
      borderColor: gridColor,
      strokeDashArray: 4,
      padding: { top: 4, right: 12, bottom: 0, left: 6 }
    },
    legend: {
      position: 'top',
      horizontalAlign: 'left',
      fontSize: '11px',
      fontWeight: 600,
      markers: { width: 10, height: 3, radius: 2 },
      itemMargin: { horizontal: 10, vertical: 2 }
    },
    tooltip: {
      shared: true,
      intersect: false,
      custom: ({ dataPointIndex, w }) => {
        const dayNum = dataPointIndex + 1;
        const collapsed = new Set(w?.globals?.collapsedSeriesIndices || []);
        const rowsHtml = seriesMeta.map((m, idx) => {
          if (collapsed.has(idx)) return '';
          const dayObj = m.bucket?.days[dayNum];
          const psCnt = dayObj ? dayObj.ps.length : 0;
          const reCnt = dayObj ? dayObj.re.length : 0;
          const pctStr = reCnt > 0
            ? `${((psCnt / reCnt) * 100).toFixed(1)}%`
            : (psCnt > 0 ? '>100%' : '—');
          const meets = reCnt > 0 ? ((psCnt / reCnt) * 100) >= PS_RE_DAILY_TARGET : psCnt > 0;
          const valColor = (psCnt === 0 && reCnt === 0)
            ? 'var(--text-muted)'
            : (meets ? '#0fa98c' : '#f43f5e');
          const isBranch = idx === 0;
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:2px 0;${isBranch ? 'font-weight:700;padding-bottom:4px;margin-bottom:3px;border-bottom:1px solid var(--border-color);' : 'font-weight:500;'}">
            <span style="display:inline-flex;align-items:center;gap:6px;color:var(--text-strong);">
              <span style="width:8px;height:8px;border-radius:99px;background:${colors[idx]};display:inline-block;flex-shrink:0;"></span>
              <span>${esc(m.name)}</span>
            </span>
            <span style="display:inline-flex;align-items:center;gap:8px;font-family:'JetBrains Mono',monospace;font-variant-numeric:tabular-nums;">
              <span style="color:${valColor};font-weight:700;">${pctStr}</span>
              <span style="color:var(--text-muted);font-size:10px;min-width:38px;text-align:right;">${psCnt}/${reCnt}</span>
            </span>
          </div>`;
        }).join('');

        return `<div style="background:var(--bg-card);border:1px solid var(--border-input);border-radius:8px;padding:8px 11px;font-size:11px;box-shadow:0 8px 20px rgba(0,0,0,0.16);min-width:225px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:6px;padding-bottom:4px;border-bottom:1px solid var(--border-color);">
            <span style="font-weight:700;color:var(--text-strong);">${String(dayNum).padStart(2, '0')} ${esc(monthShort)} ${selYear}</span>
            <span style="font-size:10px;color:#f43f5e;font-weight:600;">Target ${PS_RE_DAILY_TARGET}%</span>
          </div>
          ${rowsHtml}
        </div>`;
      }
    },
    noData: { text: 'Tidak ada data', style: { color: foreColor } }
  });

  chartPsReDaily.render();
}

function renderPsReDailyTableV40(orders, options = {}) {
  const thead = document.getElementById('psReDailyHead');
  const tbody = document.getElementById('psReDailyBody');
  const subEl = document.getElementById('psReDailySubtitle');
  if (!thead || !tbody) return;

  const sourceOrders = orders || window.__kawalAllOrdersV40 || [];
  const now = new Date();
  const selYear = Number(tsOvYear?.getValue() || now.getFullYear());
  const selMonth = Number(tsOvMonth?.getValue() || (now.getMonth() + 1));
  const isCurMonth = selYear === now.getFullYear() && selMonth === (now.getMonth() + 1);
  const endDay = isCurMonth ? now.getDate() : new Date(selYear, selMonth, 0).getDate();
  const periodStart = new Date(selYear, selMonth - 1, 1, 0, 0, 0, 0);
  const periodEnd = new Date(selYear, selMonth - 1, endDay, 23, 59, 59, 999);
  const monthName = MONTH_NAMES[selMonth - 1] || '';

  const hasH1 = endDay > 1;
  const showH1 = Boolean(KAWAL_V40.psReDailyShowH1 !== false && hasH1);
  const monthShort = monthName.slice(0, 3);
  const hiLabel = `${String(endDay).padStart(2, '0')} ${monthShort}`;
  const h1Label = hasH1 ? `${String(endDay - 1).padStart(2, '0')} ${monthShort}` : '';
  syncH1SwitchUi_('btnPsReToggleH1', 'psReH1SwitchTrack', KAWAL_V40.psReDailyShowH1 !== false);

  if (subEl) {
    const periodText = endDay === 1 ? `1 ${monthName} ${selYear}` : `1 – ${endDay} ${monthName} ${selYear}`;
    subEl.textContent = showH1
      ? `${periodText} • Target ${PS_RE_DAILY_TARGET}% • vs H-1 (${h1Label})`
      : `${periodText} • Target ${PS_RE_DAILY_TARGET}%`;
  }

  const makeRowBucket = () => {
    const days = {};
    for (let d = 1; d <= endDay; d++) {
      days[d] = { ps: [], re: [], carryover: 0 };
    }
    return { days, mtdPs: [], mtdRe: [], mtdCarryover: 0 };
  };

  const saBuckets = {};
  const stoBuckets = {};
  KAWAL_V40.saList.forEach(sa => { saBuckets[sa] = makeRowBucket(); });
  Object.keys(KAWAL_V40.stoToSa).forEach(sto => { stoBuckets[sto] = makeRowBucket(); });
  const branchBucket = makeRowBucket();

  const pushRe = (bucket, day, order) => {
    if (!bucket || !bucket.days[day]) return;
    bucket.days[day].re.push(order);
    bucket.mtdRe.push(order);
  };
  const pushPs = (bucket, day, order, isCarry) => {
    if (!bucket || !bucket.days[day]) return;
    bucket.days[day].ps.push({ order, isCarryover: isCarry });
    bucket.mtdPs.push({ order, isCarryover: isCarry });
    if (isCarry) {
      bucket.days[day].carryover += 1;
      bucket.mtdCarryover += 1;
    }
  };

  sourceOrders.forEach(o => {
    if (!isKproPsbIndihome(o)) return;
    const sa = getOrderSaV40(o);
    if (!saBuckets[sa]) return;
    const sto = String(o.sto || o.workzone || '').toUpperCase().trim();
    const stoB = stoBuckets[sto] || null;

    let dCr = null;
    if (o.date_created) {
      const parsed = new Date(o.date_created);
      if (!isNaN(parsed.getTime())) dCr = parsed;
    }

    // RE: inputan date_created pada tanggal tersebut
    if (dCr && dCr >= periodStart && dCr <= periodEnd) {
      const dayCr = dCr.getDate();
      pushRe(saBuckets[sa], dayCr, o);
      if (stoB) pushRe(stoB, dayCr, o);
      pushRe(branchBucket, dayCr, o);
    }

    // PS: status resmi COMPWORK / COMPLETE pada tanggal PS (termasuk carryover)
    if (isKproOfficialPs(o)) {
      const psRaw = getKproOfficialPsDate(o);
      if (psRaw) {
        const dPs = new Date(psRaw);
        if (!isNaN(dPs.getTime()) && dPs >= periodStart && dPs <= periodEnd) {
          const dayPs = dPs.getDate();
          const psDayStart = new Date(selYear, selMonth - 1, dayPs, 0, 0, 0, 0);
          const isCarry = Boolean(dCr && dCr < psDayStart);
          pushPs(saBuckets[sa], dayPs, o, isCarry);
          if (stoB) pushPs(stoB, dayPs, o, isCarry);
          pushPs(branchBucket, dayPs, o, isCarry);
        }
      }
    }
  });

  KAWAL_V40.psReDailyCache = {
    selYear, selMonth, endDay, monthName, saBuckets, stoBuckets, branchBucket
  };

  const mode = KAWAL_V40.psReDailyMode || 'both';
  const colMinW = mode === 'pct' ? 'min-w-[46px]' : 'min-w-[52px]';

  // Header tanggal dinamis 1..endDay + MTD
  const dayHeadersHtml = [];
  for (let d = 1; d <= endDay; d++) {
    const dt = new Date(selYear, selMonth - 1, d);
    const dayLbl = String(d).padStart(2, '0');
    const wkLbl = DAY_SHORT_NAMES[dt.getDay()];
    const isTodayCol = isCurMonth && d === endDay;
    const todayCls = isTodayCol ? 'psre-col-today border-t-2 border-t-[#5d87ff]' : '';
    const numCls = isTodayCol ? 'text-[#5d87ff] font-extrabold' : 'ta-text-strong font-bold';
    dayHeadersHtml.push(`
      <th class="px-1.5 py-2 text-center border-b ta-border ${colMinW} ${todayCls}">
        <div class="text-[10.5px] leading-none ${numCls}">${dayLbl}</div>
        <div class="text-[8.5px] font-medium ta-text-muted mt-0.5 leading-none">${wkLbl}</div>
      </th>`);
  }

  thead.innerHTML = `
    <tr>
      <th class="psre-sticky-left px-4 py-2.5 text-left font-bold border-b ta-border min-w-[175px] ta-text-strong">Service Area / STO</th>
      ${dayHeadersHtml.join('')}
      <th class="psre-sticky-right px-2.5 py-2 text-center font-bold border-b ta-border border-t-2 border-t-[#13deb9] text-[#0fa98c] whitespace-nowrap">
        <div>MTD</div>
        ${showH1 ? '<div class="text-[8px] font-medium ta-text-muted normal-case tracking-normal mt-0.5 leading-none">HI / H-1</div>' : ''}
      </th>
    </tr>`;

  const renderDayCell = (scopeType, scopeKey, scopeLabel, dayNum, dayObj, isSub, isBranch) => {
    const psCnt = dayObj.ps.length;
    const reCnt = dayObj.re.length;
    const carryCnt = dayObj.carryover;
    const isTodayCol = isCurMonth && dayNum === endDay;
    const todayCls = isTodayCol ? 'psre-col-today' : '';
    const padY = isSub ? 'py-1.5' : (isBranch ? 'py-2.5' : 'py-2');
    const topB = isBranch ? 'border-t-2' : '';

    if (psCnt === 0 && reCnt === 0) {
      return `<td class="px-1 ${padY} ${topB} text-center border-b ta-border ${todayCls}"><span class="ta-text-muted opacity-25 text-[10.5px]">—</span></td>`;
    }

    const hasPct = reCnt > 0;
    const pctVal = hasPct ? (psCnt / reCnt) * 100 : null;
    const meets = hasPct ? pctVal >= PS_RE_DAILY_TARGET : true;
    const pctText = hasPct ? `${pctVal.toFixed(1)}%` : '>100%';
    const pctColor = meets ? 'text-[#0fa98c]' : 'text-rose-500';
    const pctWeight = isSub ? 'font-semibold' : 'font-bold';
    const hiCnt = psCnt - carryCnt;
    const tip = `${scopeLabel} • ${String(dayNum).padStart(2, '0')} ${monthName.slice(0, 3)}: PS ${psCnt} (HI ${hiCnt}, Carryover ${carryCnt}) / RE ${reCnt} (${pctText})`;
    const sArg = esc(scopeKey);

    let innerHtml = '';
    if (mode === 'pct') {
      innerHtml = `<div class="text-[11px] ${pctWeight} ${pctColor} leading-tight">${pctText}</div>`;
    } else if (mode === 'count') {
      innerHtml = `<div class="text-[10.5px] font-mono ${pctWeight} ${pctColor} leading-tight">${psCnt}/${reCnt}</div>`;
    } else {
      innerHtml = `<div class="text-[10.5px] ${pctWeight} ${pctColor} leading-tight">${pctText}</div>
        <div class="text-[9px] font-mono ta-text-muted leading-tight mt-0.5">${psCnt}/${reCnt}</div>`;
    }

    return `<td class="px-1 ${padY} ${topB} text-center border-b ta-border ${todayCls}">
      <button type="button" onclick="openPsReDailyModal('${scopeType}','${sArg}',${dayNum})" title="${esc(tip)}"
        class="w-full px-1 py-0.5 rounded hover:bg-[#5d87ff]/10 transition cursor-pointer leading-none">
        ${innerHtml}
      </button>
    </td>`;
  };

  const renderMtdCell = (scopeType, scopeKey, scopeLabel, bucket, isSub, isBranch) => {
    const psCnt = bucket.mtdPs.length;
    const reCnt = bucket.mtdRe.length;
    const padY = isSub ? 'py-1.5' : (isBranch ? 'py-2.5' : 'py-2');
    const topB = isBranch ? 'border-t-2' : '';

    if (psCnt === 0 && reCnt === 0) {
      return `<td class="psre-sticky-right px-2 ${padY} ${topB} text-center border-b ta-border"><span class="ta-text-muted opacity-35">—</span></td>`;
    }

    const hasPct = reCnt > 0;
    const pctVal = hasPct ? (psCnt / reCnt) * 100 : null;
    const meets = hasPct ? pctVal >= PS_RE_DAILY_TARGET : true;
    const pctText = hasPct ? `${pctVal.toFixed(2)}%` : '>100%';
    const pillCls = meets
      ? 'bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30'
      : 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25';

    // Hitung MTD H-1 (tanggal 1 s.d. endDay - 1) agar selaras dengan KPI Provisioning
    const lastDayObj = bucket.days[endDay] || { ps: [], re: [] };
    const h1PsCnt = psCnt - lastDayObj.ps.length;
    const h1ReCnt = reCnt - lastDayObj.re.length;
    const h1PctVal = h1ReCnt > 0 ? (h1PsCnt / h1ReCnt) * 100 : 0;
    const h1SizeCls = isSub ? 'text-[8.5px]' : 'text-[9px]';

    let h1LineHtml = '';
    if (showH1) {
      if (hasPct) {
        h1LineHtml = `<div class="mt-0.5">${formatKpiDeltaHtmlV40(pctVal, h1PctVal, { showPrev: true, isPct: true, sizeCls: h1SizeCls })}</div>`;
      } else if (h1ReCnt > 0) {
        h1LineHtml = `<div class="mt-0.5 font-mono ${h1SizeCls} ta-text-muted whitespace-nowrap">${h1PctVal.toFixed(2)}% —</div>`;
      } else if (h1PsCnt > 0) {
        h1LineHtml = `<div class="mt-0.5 font-mono ${h1SizeCls} ta-text-muted whitespace-nowrap">&gt;100% —</div>`;
      }
    }

    const sArg = esc(scopeKey);
    const tip = (showH1 && hasPct)
      ? `${scopeLabel} • MTD (${hiLabel}): ${pctText} (${psCnt}/${reCnt}) | H-1 (${h1Label}): ${h1PctVal.toFixed(2)}% (${h1PsCnt}/${h1ReCnt})`
      : `${scopeLabel} • MTD: PS ${psCnt} / RE ${reCnt} (${pctText})`;

    let innerHtml = '';
    if (mode === 'pct') {
      innerHtml = `<span class="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${pillCls}">${pctText}</span>${h1LineHtml}`;
    } else if (mode === 'count') {
      const h1CountSub = showH1
        ? `<div class="mt-0.5 inline-flex items-center justify-center gap-1 font-mono ${h1SizeCls} whitespace-nowrap"><span class="ta-text-muted">H-1 ${h1PsCnt}/${h1ReCnt}</span>${hasPct ? formatKpiDeltaHtmlV40(pctVal, h1PctVal, { showPrev: false, isPct: true, sizeCls: h1SizeCls }) : ''}</div>`
        : '';
      innerHtml = `<div class="text-[11px] font-mono font-bold ${meets ? 'text-[#0fa98c]' : 'text-rose-500'} whitespace-nowrap">${psCnt} / ${reCnt}</div>${h1CountSub}`;
    } else {
      innerHtml = `<span class="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md border text-[10px] font-bold ${pillCls}">${pctText}</span>
        ${h1LineHtml}
        <div class="text-[9px] font-mono ta-text-muted mt-0.5 whitespace-nowrap opacity-80">${psCnt} / ${reCnt}</div>`;
    }

    return `<td class="psre-sticky-right px-2 ${padY} ${topB} text-center border-b ta-border">
      <button type="button" onclick="openPsReDailyModal('${scopeType}','${sArg}',0)" title="${esc(tip)}"
        class="w-full py-0.5 rounded hover:bg-[#5d87ff]/10 transition cursor-pointer leading-tight">
        ${innerHtml}
      </button>
    </td>`;
  };

  let bodyHtml = '';
  KAWAL_V40.saList.forEach(sa => {
    const sb = saBuckets[sa];
    const open = !!KAWAL_V40.psReDailyExpandedSa[sa];
    let dayCols = '';
    for (let d = 1; d <= endDay; d++) {
      dayCols += renderDayCell('SA', sa, sa, d, sb.days[d], false, false);
    }

    bodyHtml += `<tr class="ta-row transition-colors font-semibold">
      <td onclick="togglePsReDailySa('${sa}')" class="psre-sticky-left px-4 py-2 border-b ta-border whitespace-nowrap ta-text-strong cursor-pointer select-none">
        <span class="inline-flex items-center gap-2">
          <span class="w-4 h-4 rounded ta-subtle border ta-border inline-flex items-center justify-center text-[9px] ta-text-muted">
            <i class="fa-solid ${open ? 'fa-chevron-down' : 'fa-chevron-right'}"></i>
          </span>
          <span>${sa}</span>
        </span>
      </td>
      ${dayCols}
      ${renderMtdCell('SA', sa, sa, sb, false, false)}
    </tr>`;

    if (open) {
      const stos = Object.keys(KAWAL_V40.stoToSa).filter(s => KAWAL_V40.stoToSa[s] === sa);
      stos.forEach(sto => {
        const stb = stoBuckets[sto];
        let stoCols = '';
        for (let d = 1; d <= endDay; d++) {
          stoCols += renderDayCell('STO', sto, `${sa} / ${sto}`, d, stb.days[d], true, false);
        }
        bodyHtml += `<tr class="psre-sub-row text-[10.5px] ta-subtle/30 ta-row transition-colors">
          <td class="psre-sticky-left px-4 py-1.5 pl-9 border-b ta-border ta-text-muted font-mono whitespace-nowrap"><span class="opacity-50 mr-1.5">└</span>${sto}</td>
          ${stoCols}
          ${renderMtdCell('STO', sto, `${sa} / ${sto}`, stb, true, false)}
        </tr>`;
      });
    }
  });

  // Baris total BRANCH PEKALONGAN
  let brCols = '';
  for (let d = 1; d <= endDay; d++) {
    brCols += renderDayCell('BRANCH', 'BRANCH', 'BRANCH PEKALONGAN', d, branchBucket.days[d], false, true);
  }
  bodyHtml += `<tr class="psre-total-row ta-subtle font-bold">
    <td class="psre-sticky-left px-4 py-2.5 border-t-2 border-b ta-border whitespace-nowrap ta-text-strong">BRANCH PEKALONGAN</td>
    ${brCols}
    ${renderMtdCell('BRANCH', 'BRANCH', 'BRANCH PEKALONGAN', branchBucket, false, true)}
  </tr>`;

  tbody.innerHTML = bodyHtml;
  if (!options.skipChart) {
    renderPsReDailyChartV40();
  }
}

function openPsReDailyModal(scopeType, scopeKey, dayNum) {
  const modal = document.getElementById('modalPsReDailyDetail');
  const cache = KAWAL_V40.psReDailyCache;
  if (!modal || !cache) return;

  let bucket = null;
  let scopeLabel = 'BRANCH PEKALONGAN';
  if (scopeType === 'SA') {
    bucket = cache.saBuckets[scopeKey];
    scopeLabel = scopeKey;
  } else if (scopeType === 'STO') {
    bucket = cache.stoBuckets[scopeKey];
    scopeLabel = `${KAWAL_V40.stoToSa[scopeKey] || ''} • ${scopeKey}`;
  } else {
    bucket = cache.branchBucket;
  }
  if (!bucket) return;

  const isMtd = Number(dayNum) === 0;
  const psRows = isMtd ? bucket.mtdPs : (bucket.days[dayNum]?.ps || []);
  const reRows = isMtd ? bucket.mtdRe : (bucket.days[dayNum]?.re || []);
  const carryCnt = isMtd ? bucket.mtdCarryover : (bucket.days[dayNum]?.carryover || 0);

  const psCnt = psRows.length;
  const reCnt = reRows.length;
  const hasPct = reCnt > 0;
  const pctVal = hasPct ? (psCnt / reCnt) * 100 : null;
  const meets = hasPct ? pctVal >= PS_RE_DAILY_TARGET : true;
  const pctText = (psCnt === 0 && reCnt === 0) ? '0.00%' : (hasPct ? `${pctVal.toFixed(2)}%` : '>100%');

  const dateLabel = isMtd
    ? `MTD 1 – ${cache.endDay} ${cache.monthName} ${cache.selYear}`
    : `${String(dayNum).padStart(2, '0')} ${cache.monthName} ${cache.selYear}`;

  KAWAL_V40.psReModalState = {
    title: `${scopeLabel} • ${dateLabel}`,
    pctText,
    meetsTarget: meets,
    tab: psCnt > 0 ? 'ps' : 're',
    psRows,
    reRows,
    carryCnt
  };

  const titleEl = document.getElementById('psReModalTitle');
  const subEl = document.getElementById('psReModalSubtitle');
  const badgeEl = document.getElementById('psReModalPctBadge');
  const searchEl = document.getElementById('psReModalSearch');
  if (searchEl) searchEl.value = '';
  if (titleEl) titleEl.textContent = `${scopeLabel} • ${dateLabel}`;
  if (subEl) {
    let subText = `PS: ${psCnt} (HI: ${psCnt - carryCnt} • Carryover: ${carryCnt}) • RE: ${reCnt}`;
    if (isMtd && cache.endDay > 1 && hasPct) {
      const lastDayObj = bucket.days[cache.endDay] || { ps: [], re: [] };
      const h1Ps = psCnt - lastDayObj.ps.length;
      const h1Re = reCnt - lastDayObj.re.length;
      const h1Pct = h1Re > 0 ? (h1Ps / h1Re) * 100 : 0;
      const diff = Number((Number(pctVal.toFixed(2)) - Number(h1Pct.toFixed(2))).toFixed(2));
      const sign = diff > 0 ? '+' : '';
      const h1Lbl = `${String(cache.endDay - 1).padStart(2, '0')} ${cache.monthName.slice(0, 3)}`;
      subText += ` • H-1 (${h1Lbl}): ${h1Pct.toFixed(2)}% (${sign}${diff.toFixed(2)}%)`;
    }
    subEl.textContent = subText;
  }
  if (badgeEl) {
    badgeEl.textContent = pctText;
    badgeEl.className = meets
      ? 'px-2 py-0.5 rounded-md text-[10px] font-bold border bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30 tabular-nums'
      : 'px-2 py-0.5 rounded-md text-[10px] font-bold border bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25 tabular-nums';
  }

  renderPsReDailyModalTabs();
  renderPsReDailyModalTable();
  modal.classList.remove('hidden');
}

function closePsReDailyModal() {
  document.getElementById('modalPsReDailyDetail')?.classList.add('hidden');
}

function setPsReDailyModalTab(tab) {
  KAWAL_V40.psReModalState.tab = tab === 're' ? 're' : 'ps';
  renderPsReDailyModalTabs();
  renderPsReDailyModalTable();
}

function renderPsReDailyModalTabs() {
  const host = document.getElementById('psReModalTabs');
  if (!host) return;
  const { tab, psRows, reRows } = KAWAL_V40.psReModalState;
  const btn = (val, label, cnt, activeCls) => {
    const isAct = tab === val;
    const cls = isAct ? activeCls : 'ta-subtle border ta-text-muted hover:border-[#5d87ff]';
    return `<button type="button" onclick="setPsReDailyModalTab('${val}')" class="px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer tabular-nums ${cls}">${label} (${cnt})</button>`;
  };
  host.innerHTML = [
    btn('ps', 'PS', psRows.length, 'bg-[#13deb9] text-[#0b2e28] border border-[#13deb9]'),
    btn('re', 'RE', reRows.length, 'bg-[#5d87ff] text-white border border-[#5d87ff]')
  ].join('');
}

function renderPsReDailyModalTable() {
  const tbody = document.getElementById('psReModalTableBody');
  const footer = document.getElementById('psReModalFooterInfo');
  if (!tbody) return;

  const { tab, psRows, reRows } = KAWAL_V40.psReModalState;
  const q = (document.getElementById('psReModalSearch')?.value || '').trim().toLowerCase();
  const baseRows = tab === 'ps'
    ? psRows.map(x => ({ order: x.order, isCarryover: x.isCarryover }))
    : reRows.map(o => ({ order: o, isCarryover: false }));

  const filtered = baseRows.filter(item => {
    if (!q) return true;
    const o = item.order;
    const hay = [
      o.sc_normalized, o.customer_name, o.workzone, getOrderSaV40(o),
      getOrderTeamName(o), o.teknisi_nama, o.kpro_error_code, o.kpro_suberror_code,
      o.kendala_sub, o.catatan_teknisi, o.engineer_memo_short,
      item.isCarryover ? 'carryover' : 'hi'
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });

  if (footer) footer.textContent = `Menampilkan ${filtered.length} dari ${baseRows.length} order`;

  if (filtered.length === 0) {
    tbody.innerHTML = renderTableEmptyHtml(7, 'Tidak ada data ditemukan', 'Coba hapus kata kunci pencarian atau pilih tab lain.');
    return;
  }

  tbody.innerHTML = filtered.map((item, idx) => {
    const o = item.order;
    const scSafe = esc(o.sc_normalized);
    const stInfo = getEffectiveStatusInfo(o);
    const st = stInfo.status;
    const srcPill = stInfo.source !== 'BIMA'
      ? `<span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-semibold ta-subtle border ta-text-muted">${esc(stInfo.source)}</span>`
      : '';
    const saName = getOrderSaV40(o);
    const teamName = getOrderTeamName(o);
    const psDate = isKproOfficialPs(o) ? getKproOfficialPsDate(o) : null;
    const errText = [o.kpro_error_code, o.kpro_suberror_code].filter(Boolean).join(' / ');
    const memoTxt = o.catatan_teknisi || o.engineer_memo_short || o.kpro_engineer_memo || o.detail_kendala_manual || o.keterangan_manual || '';
    const carryPill = (tab === 'ps' && item.isCarryover)
      ? '<span class="ml-1.5 px-1.5 py-[0.5px] rounded tile-amber text-[#d98a00] text-[9px] font-semibold">Carryover</span>'
      : '';

    return `<tr class="ta-row align-top transition-colors">
      <td class="py-2.5 px-3 text-center ta-text-muted font-mono tabular-nums">${idx + 1}</td>
      <td class="py-2.5 px-3">
        <div class="font-mono font-semibold ta-text-strong flex items-center flex-wrap">${scSafe}${carryPill}</div>
        <div class="text-[10px] ta-text-muted truncate max-w-[190px]">${esc(o.customer_name || '-')}</div>
      </td>
      <td class="py-2.5 px-3">
        <div class="font-semibold ta-text-strong">${esc(o.workzone || '-')}</div>
        <div class="text-[10px] ta-text-muted">${esc(saName)}</div>
      </td>
      <td class="py-2.5 px-3"><div class="flex items-center flex-wrap gap-y-1">${statusBadge(st)}${srcPill}</div></td>
      <td class="py-2.5 px-3 text-[10px] font-mono tabular-nums">
        <div class="ta-text-muted">Cr: <span class="ta-text-strong">${fmtDate(o.date_created)}</span></div>
        ${psDate ? `<div class="text-[#0fa98c]">PS: ${fmtDate(psDate)}</div>` : ''}
      </td>
      <td class="py-2.5 px-3">
        <div class="font-semibold ta-text-strong">${esc(teamName || 'Unassigned')}</div>
        ${o.teknisi_nama ? `<div class="text-[10px] ta-text-muted truncate max-w-[140px]">${esc(o.teknisi_nama)}</div>` : ''}
      </td>
      <td class="py-2.5 px-3">
        ${errText ? `<span class="inline-block px-1.5 py-0.5 rounded tile-amber text-[#d98a00] text-[10px] font-semibold mb-0.5">${esc(errText)}</span>` : ''}
        ${memoTxt ? `<div class="text-[10px] ta-text-muted truncate max-w-[220px]" title="${esc(memoTxt)}">${esc(memoTxt)}</div>` : (!errText ? '<span class="ta-text-muted opacity-40">-</span>' : '')}
      </td>
    </tr>`;
  }).join('');
}

function payloadMaxDate_(rows, field) {
  const vals = (rows || []).map(r => r?.[field]).filter(Boolean).map(v => new Date(v)).filter(d => !isNaN(d));
  return vals.length ? new Date(Math.max(...vals.map(d => d.getTime()))).toISOString() : null;
}

// Manual Upload FFG & TTR FFG via Frontend (SheetJS -> Supabase)
function openFfgUploadModal() {
  const m = document.getElementById('modalUploadFfg');
  if (m) m.classList.remove('hidden');
}
function closeFfgUploadModal() {
  const m = document.getElementById('modalUploadFfg');
  if (m) m.classList.add('hidden');
}

async function processFfgExcelUpload() {
  if (currentUserRole !== 'admin') {
    Swal.fire('Akses Ditolak', 'Hanya administrator yang dapat mengunggah data FFG dan TTR FFG.', 'warning');
    return;
  }
  const input = document.getElementById('ffgFileInput');
  const status = document.getElementById('ffgUploadStatus');
  const btn = document.getElementById('btnProcessFfgUpload');
  if (!input || !input.files || !input.files[0]) {
    if (status) { status.classList.remove('hidden'); status.textContent = 'Pilih file Excel terlebih dahulu.'; }
    return;
  }
  if (typeof XLSX === 'undefined') {
    if (status) { status.classList.remove('hidden'); status.textContent = 'Library SheetJS (XLSX) belum termuat.'; }
    return;
  }
  if (btn) btn.disabled = true;
  if (status) { status.classList.remove('hidden'); status.textContent = 'Membaca file Excel...'; }

  try {
    const buf = await input.files[0].arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });
    const ffgSheet = wb.Sheets['TSEL-FFG'];
    const ncSheet = wb.Sheets['TSEL-FFGNC'];
    if (!ffgSheet || !ncSheet) throw new Error('File harus memiliki dua sheet: TSEL-FFG dan TSEL-FFGNC.');

    const toIso = (v) => {
      if (!v) return null;
      const d = v instanceof Date ? v : new Date(v);
      return isNaN(d.getTime()) ? null : d.toISOString();
    };

    const sb = (typeof sbClient !== 'undefined' ? sbClient : null) || window.supabaseClient || window.sb || null;
    let ffgCount = 0, ncCount = 0;

    if (ffgSheet) {
      const rows = XLSX.utils.sheet_to_json(ffgSheet, { defval: null });
      const payload = rows.filter(r => r.order_id).map(r => ({
        order_id: String(r.order_id).trim(),
        org_1: r.org_1, org_2: r.org_2, org_3: r.org_3, org_4: r.org_4,
        sto: r.sto, transaksi: r.transaksi,
        tgl_reg: toIso(r.tgl_reg), tgl_pi: toIso(r.tgl_pi), tgl_manja_awal: toIso(r.tgl_manja_awal),
        tgl_pc: toIso(r.tgl_pc), tgl_ps: toIso(r.tgl_ps),
        no_inet: r.no_inet ? String(r.no_inet) : null,
        kpi_durasi: r.kpi_durasi != null ? Number(r.kpi_durasi) : null,
        kpi_start_tti: toIso(r.kpi_start_tti),
        kpi_start_tti_reff: r.kpi_start_tti_reff,
        periode_tti: r.periode_tti ? String(r.periode_tti) : null,
        last_update: toIso(r.last_update),
        f_tti: r.f_tti
      }));
      if (sb && payload.length) {
        const { error } = await sb.from('kpi_ffg').upsert(payload, { onConflict: 'order_id' });
        if (error) throw error;
        await sb.from('sync_metadata').upsert({ source: 'FFG', last_data_date: payloadMaxDate_(payload, 'last_update') || new Date().toISOString(), row_count: payload.length }, { onConflict: 'source' });
      }
      KAWAL_V40.ffgRows = payload;
      ffgCount = payload.length;
    }

    if (ncSheet) {
      const rows = XLSX.utils.sheet_to_json(ncSheet, { defval: null });
      const payload = rows.filter(r => r.trouble_no).map(r => ({
        trouble_no: String(r.trouble_no).trim(),
        order_id: r.order_id ? String(r.order_id).trim() : null,
        org_1: r.org_1, org_2: r.org_2, org_3: r.org_3, org_4: r.org_4,
        sto: r.sto,
        umur_psb_ggn: r.umur_psb_ggn != null ? Number(r.umur_psb_ggn) : null,
        trouble_opentime: toIso(r.trouble_opentime),
        first_cust_assign: toIso(r.first_cust_assign),
        last_cust_assign: toIso(r.last_cust_assign),
        first_cust_assign_ref: r.first_cust_assign_ref,
        first_cust_assign_wib: toIso(r.first_cust_assign_wib),
        date_close: toIso(r.date_close),
        ttr_open_tclose: r.ttr_open_tclose != null ? Number(r.ttr_open_tclose) : null,
        ttr_first_assign_freeze: r.ttr_first_assign_freeze != null ? Number(r.ttr_first_assign_freeze) : null,
        trouble_headline: r.trouble_headline,
        jenis_ggn_baru: r.jenis_ggn_baru,
        desc_solution: r.desc_solution,
        actual_solution_code: r.actual_solution_code,
        actual_solution: r.actual_solution,
        is_gamas: Number(r.is_gamas || 0),
        flag_exclude: Number(r.flag_exclude || 0),
        ket_exclude: r.ket_exclude,
        flag_exclude_all: Number(r.flag_exclude_all || 0),
        f_ttr: r.f_ttr,
        periode_ttr: r.periode_ttr ? String(r.periode_ttr) : null,
        periode_tti: r.periode_tti ? String(r.periode_tti) : null,
        trouble_no_gamas: r.trouble_no_gamas,
        incident_domain: r.incident_domain,
        alpro_info: r.alpro_info,
        odc: r.odc,
        channel: r.channel,
        last_assign_by: r.last_assign_by,
        tgl_pc: toIso(r.tgl_pc),
        subsegmentasi_id: r.subsegmentasi_id,
        last_update: toIso(r.last_update),
        ba_rekon_periode: r.ba_rekon_periode ? String(r.ba_rekon_periode) : null,
        ba_rekon_approved_date: toIso(r.ba_rekon_approved_date)
      }));
      if (sb && payload.length) {
        const { error } = await sb.from('kpi_ffgnc').upsert(payload, { onConflict: 'trouble_no' });
        if (error) throw error;
        await sb.from('sync_metadata').upsert({ source: 'FFGNC', last_data_date: payloadMaxDate_(payload, 'last_update') || new Date().toISOString(), row_count: payload.length }, { onConflict: 'source' });
      }
      KAWAL_V40.ffgncRows = payload;
      ncCount = payload.length;
    }

    KAWAL_V40.syncMeta.FFG = payloadMaxDate_(KAWAL_V40.ffgRows, 'last_update') || new Date().toISOString();
    KAWAL_V40.syncMeta.FFGNC = payloadMaxDate_(KAWAL_V40.ffgncRows, 'last_update') || new Date().toISOString();
    renderLastDatesV40(window.__kawalAllOrdersV40 || []);
    renderKpiProvTableV40(window.__kawalAllOrdersV40 || []);
    if (status) status.textContent = `Impor selesai. FFG: ${ffgCount} baris, FFGNC: ${ncCount} baris.`;
  } catch (err) {
    if (status) status.textContent = `Gagal: ${err.message || err}`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

KAWAL_V40.paretoCollapsed = {};    // key: `${scopeKey}::${errName}` -> true
KAWAL_V40.paretoDatasets = {};     // key: `${scopeKey}::${errName}` or `${scopeKey}::${errName}::${subName}` -> { title, scopeLabel, isSub, totalOrders, pct, orders }
KAWAL_V40.paretoLastGlobalOrders = [];
KAWAL_V40.paretoLastSaOrders = [];
KAWAL_V40.paretoModalState = { rows: [], title: '', subtitle: '', isSub: false };

function toggleParetoGroup(encodedKey) {
  const key = decodeURIComponent(encodedKey);
  KAWAL_V40.paretoCollapsed[key] = !KAWAL_V40.paretoCollapsed[key];
  if (key.startsWith('GLOBAL::')) {
    renderGlobalParetoV40(KAWAL_V40.paretoLastGlobalOrders || []);
  } else {
    renderSaParetoV40(KAWAL_V40.paretoLastSaOrders || []);
  }
}

function buildGroupedParetoDataV40(pool) {
  const totalOrders = (pool || []).length;
  const errMap = new Map();
  let totalKendalaOrders = 0;

  (pool || []).forEach(o => {
    const effSt = getKproAnalyticsStatus(o);
    if (effSt !== 'KENDALA' && effSt !== 'CANCELED') return;
    const err = String(o.kpro_error_code || '').trim();
    const sub = String(o.kpro_suberror_code || '').trim();
    if (!err && !sub) return;
    totalKendalaOrders += 1;
    const errKey = err || 'TANPA ERROR CODE';
    if (!errMap.has(errKey)) errMap.set(errKey, { count: 0, orders: [], subs: new Map() });
    const entry = errMap.get(errKey);
    entry.count += 1;
    entry.orders.push(o);
    if (sub) {
      if (!entry.subs.has(sub)) entry.subs.set(sub, { count: 0, orders: [] });
      const subEntry = entry.subs.get(sub);
      subEntry.count += 1;
      subEntry.orders.push(o);
    }
  });

  const sortedErrors = Array.from(errMap.entries()).sort((a, b) => b[1].count - a[1].count);
  const groups = sortedErrors.map(([errName, info]) => {
    const errPct = totalOrders ? Number(((info.count / totalOrders) * 100).toFixed(2)) : 0;
    const subs = Array.from(info.subs.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .map(([subName, subInfo]) => ({
        name: subName,
        count: subInfo.count,
        pct: totalOrders ? Number(((subInfo.count / totalOrders) * 100).toFixed(2)) : 0,
        orders: subInfo.orders
      }));
    return { name: errName, count: info.count, pct: errPct, orders: info.orders, subs };
  });

  const maxCount = groups.reduce((m, g) => Math.max(m, g.count), 0);
  const maxPct = groups.reduce((m, g) => Math.max(m, g.pct), 0);
  const kendalaPct = totalOrders ? Number(((totalKendalaOrders / totalOrders) * 100).toFixed(1)) : 0;

  return { totalOrders, totalKendalaOrders, kendalaPct, maxCount, maxPct, groups };
}

function renderParetoTreeHtmlV40(grouped, scopeKey, scopeLabel, scaleMaxCount, scaleMaxPct) {
  if (!grouped || grouped.groups.length === 0) {
    const msg = grouped && grouped.totalOrders > 0 ? 'Tidak ada data kendala' : 'Tidak ada data';
    return `<div class="py-10 text-center text-xs ta-text-muted">${msg}</div>`;
  }

  const denom = Math.max(0.01, scaleMaxPct || grouped.maxPct || 1);
  const barWidthPct = (val) => {
    if (!val || val <= 0) return 0;
    return Math.min(100, Math.max(3, (val / denom) * 100));
  };

  const fmtPct = (v) => `${Number(v || 0).toFixed(2)}%`;

  const headerHtml = `
    <div class="pareto-grid-row px-4 py-2 ta-subtle border-b ta-border text-[9.5px] font-bold uppercase tracking-wider ta-text-muted">
      <div>Kendala / Sub-Kendala</div>
      <div></div>
      <div class="text-right">Jumlah</div>
      <div class="text-right">%</div>
    </div>`;

  const bodyHtml = grouped.groups.map(g => {
    const errKey = `${scopeKey}::${g.name}`;
    const errKeyEnc = encodeURIComponent(errKey);
    const isSingleIdenticalSub = g.subs.length === 1 && g.subs[0].count === g.count;
    const hasExpandableSubs = g.subs.length > 0 && !isSingleIdenticalSub;
    const isCollapsed = !!KAWAL_V40.paretoCollapsed[errKey];

    // Simpan dataset untuk click-to-drilldown
    KAWAL_V40.paretoDatasets[errKey] = {
      title: isSingleIdenticalSub ? `${g.name} — ${g.subs[0].name}` : g.name,
      scopeLabel,
      isSub: false,
      totalOrders: grouped.totalOrders,
      pct: g.pct,
      orders: g.orders
    };

    const parentVal = g.pct;
    const parentW = barWidthPct(parentVal);

    const toggleIconHtml = hasExpandableSubs
      ? `<button type="button" onclick="event.stopPropagation(); toggleParetoGroup('${errKeyEnc}')" title="${isCollapsed ? 'Buka' : 'Tutup'}"
           class="w-4 h-4 rounded hover:bg-[#5d87ff]/15 ta-text-muted hover:text-[#5d87ff] inline-flex items-center justify-center shrink-0 transition cursor-pointer">
           <i class="fa-solid ${isCollapsed ? 'fa-caret-right' : 'fa-caret-down'} text-[10px]"></i>
         </button>`
      : `<span class="w-4 h-4 inline-flex items-center justify-center shrink-0"><span class="w-1.5 h-1.5 rounded-full bg-[#fa896b]"></span></span>`;

    const compactSubHtml = isSingleIdenticalSub
      ? `<div class="text-[10px] ta-text-muted font-normal truncate pl-5 mt-0.5" title="${esc(g.subs[0].name)}">${esc(g.subs[0].name)}</div>`
      : '';

    const parentRowHtml = `
      <div onclick="openParetoDetailModal('${errKeyEnc}')" role="button" tabindex="0"
        title="${g.count} order (${fmtPct(g.pct)} dari ${grouped.totalOrders} order)"
        class="pareto-grid-row px-4 py-2 ta-row transition-colors cursor-pointer group">
        <div class="min-w-0">
          <div class="flex items-center gap-1 min-w-0">
            ${toggleIconHtml}
            <span class="text-[11px] font-bold ta-text-strong group-hover:text-[#5d87ff] truncate transition">${esc(g.name)}</span>
          </div>
          ${compactSubHtml}
        </div>
        <div class="h-2.5 w-full rounded-full pareto-track overflow-hidden">
          <div class="h-full rounded-full bg-[#fa896b] transition-all duration-300" style="width:${parentW.toFixed(1)}%"></div>
        </div>
        <div class="text-right font-mono text-[11px] font-bold ta-text-strong tabular-nums">${g.count}</div>
        <div class="text-right font-mono text-[11px] font-bold ta-text-strong tabular-nums">${fmtPct(g.pct)}</div>
      </div>`;

    let childrenHtml = '';
    if (hasExpandableSubs && !isCollapsed) {
      childrenHtml = `<div class="pb-1.5">${g.subs.map(s => {
        const subKey = `${scopeKey}::${g.name}::${s.name}`;
        const subKeyEnc = encodeURIComponent(subKey);
        KAWAL_V40.paretoDatasets[subKey] = {
          title: `${g.name} • ${s.name}`,
          scopeLabel,
          isSub: true,
          totalOrders: grouped.totalOrders,
          pct: s.pct,
          orders: s.orders
        };
        const subVal = s.pct;
        const subW = barWidthPct(subVal);
        return `
          <div onclick="openParetoDetailModal('${subKeyEnc}')" role="button" tabindex="0"
            title="${s.count} order (${fmtPct(s.pct)} dari ${grouped.totalOrders} order)"
            class="pareto-grid-row px-4 py-1.5 ta-row transition-colors cursor-pointer group">
            <div class="min-w-0 pl-2">
              <div class="pareto-tree-branch">
                <div class="pareto-tree-child text-[10.5px] font-medium ta-text-muted group-hover:text-[#5d87ff] truncate transition" title="${esc(s.name)}">${esc(s.name)}</div>
              </div>
            </div>
            <div class="h-2 w-full rounded-full pareto-track overflow-hidden">
              <div class="h-full rounded-full bg-[#ffae1f] transition-all duration-300" style="width:${subW.toFixed(1)}%"></div>
            </div>
            <div class="text-right font-mono text-[10.5px] font-medium ta-text-muted group-hover:ta-text-strong tabular-nums">${s.count}</div>
            <div class="text-right font-mono text-[10.5px] font-medium ta-text-muted tabular-nums">${fmtPct(s.pct)}</div>
          </div>`;
      }).join('')}</div>`;
    }

    return `<div class="border-b ta-border last:border-b-0">${parentRowHtml}${childrenHtml}</div>`;
  }).join('');

  return `${headerHtml}<div class="divide-y ta-border">${bodyHtml}</div>`;
}

function renderGlobalParetoV40(ovOrders) {
  const host = document.getElementById('chartErrorCodePareto');
  const badge = document.getElementById('globalParetoBadge');
  if (!host) return;

  KAWAL_V40.paretoLastGlobalOrders = ovOrders || [];
  const grouped = buildGroupedParetoDataV40(ovOrders || []);

  if (badge) {
    badge.textContent = `${grouped.totalKendalaOrders} kendala / ${grouped.totalOrders} order (${grouped.kendalaPct}%)`;
  }
  host.innerHTML = renderParetoTreeHtmlV40(grouped, 'GLOBAL', 'Semua Service Area', grouped.maxCount, grouped.maxPct);
}

const kawalSaParetoChartsV40 = {};
function renderSaParetoV40(orders) {
  const host = document.getElementById('saParetoContainer');
  if (!host) return;
  Object.values(kawalSaParetoChartsV40).forEach(c => { try { c.destroy(); } catch (_) {} });
  Object.keys(kawalSaParetoChartsV40).forEach(k => delete kawalSaParetoChartsV40[k]);

  KAWAL_V40.paretoLastSaOrders = orders || [];

  const eligible = (orders || []).filter(o => isKproPsbIndihome(o));

  // Hitung seluruh data 4 SA sekaligus agar skala antar SA benar-benar seragam
  const perSa = KAWAL_V40.saList.map(sa => {
    const pool = eligible.filter(o => getOrderSaV40(o) === sa);
    return { sa, grouped: buildGroupedParetoDataV40(pool) };
  });

  const unifiedMaxCount = perSa.reduce((m, x) => Math.max(m, x.grouped.maxCount), 0);
  const unifiedMaxPct = perSa.reduce((m, x) => Math.max(m, x.grouped.maxPct), 0);

  host.innerHTML = perSa.map(({ sa, grouped }) => `
    <div class="rounded-xl border ta-border ta-card shadow-sm overflow-hidden flex flex-col">
      <div class="px-4 py-3 border-b ta-border flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2 flex-wrap min-w-0">
          <div class="text-xs font-bold ta-text-strong truncate">Pareto Kendala — ${esc(sa)}</div>
          <span class="px-2 py-0.5 rounded-md ta-subtle border ta-border text-[10px] font-semibold ta-text-muted tabular-nums whitespace-nowrap">${grouped.totalKendalaOrders} kendala / ${grouped.totalOrders} order (${grouped.kendalaPct}%)</span>
        </div>
        <div class="flex items-center gap-2.5 text-[10px] font-semibold ta-text-muted shrink-0">
          <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-[#fa896b]"></span>Error</span>
          <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-[#ffae1f]"></span>Sub-Error</span>
        </div>
      </div>
      <div class="flex-1">
        ${renderParetoTreeHtmlV40(grouped, sa, sa, unifiedMaxCount, unifiedMaxPct)}
      </div>
    </div>`).join('');
}

function openParetoDetailModal(encodedKey) {
  const modal = document.getElementById('modalParetoDetail');
  if (!modal) return;
  const key = decodeURIComponent(encodedKey);
  const ds = KAWAL_V40.paretoDatasets[key];
  if (!ds) return;

  KAWAL_V40.paretoModalState = {
    rows: ds.orders || [],
    title: ds.title,
    scopeLabel: ds.scopeLabel,
    isSub: ds.isSub,
    totalOrders: ds.totalOrders,
    pct: ds.pct
  };

  const titleEl = document.getElementById('paretoModalTitle');
  const subEl = document.getElementById('paretoModalSubtitle');
  const badgeEl = document.getElementById('paretoModalBadge');
  const searchEl = document.getElementById('paretoModalSearch');
  if (searchEl) searchEl.value = '';

  if (titleEl) titleEl.textContent = ds.title;
  if (subEl) subEl.textContent = `${ds.scopeLabel} • ${ds.orders.length} order (${Number(ds.pct || 0).toFixed(2)}% dari ${ds.totalOrders} order)`;
  if (badgeEl) {
    badgeEl.textContent = ds.isSub ? 'Sub-Error' : 'Error';
    badgeEl.className = ds.isSub
      ? 'px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider tile-amber text-[#d98a00]'
      : 'px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider tile-red text-[#fa896b]';
  }

  renderParetoDetailModalTable();
  modal.classList.remove('hidden');
}

function closeParetoDetailModal() {
  document.getElementById('modalParetoDetail')?.classList.add('hidden');
}

function renderParetoDetailModalTable() {
  const tbody = document.getElementById('paretoModalTableBody');
  const info = document.getElementById('paretoModalCountInfo');
  if (!tbody) return;

  const { rows } = KAWAL_V40.paretoModalState;
  const q = (document.getElementById('paretoModalSearch')?.value || '').trim().toLowerCase();

  const filtered = (rows || []).filter(o => {
    if (!q) return true;
    const hay = [
      o.sc_normalized, o.customer_name, o.workzone, getOrderSA(o),
      getOrderProductName(o), o.package_name, getOrderTeamName(o), o.teknisi_nama,
      o.kpro_error_code, o.kpro_suberror_code, o.kendala_sub, o.catatan_teknisi,
      o.engineer_memo_short, getSlaPriority(o).bucket
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });

  if (info) info.textContent = `Menampilkan ${filtered.length} dari ${rows.length} order`;

  if (filtered.length === 0) {
    tbody.innerHTML = renderTableEmptyHtml(8, 'Tidak ada data ditemukan', 'Coba hapus kata kunci pencarian atau pilih tab lain.');
    return;
  }

  tbody.innerHTML = filtered.map((o, idx) => {
    const scSafe = esc(o.sc_normalized);
    const stInfo = getEffectiveStatusInfo(o);
    const teamName = getOrderTeamName(o);
    const saName = getOrderSA(o);
    const memoTxt = o.catatan_teknisi || o.engineer_memo_short || o.kpro_engineer_memo || o.detail_kendala_manual || o.keterangan_manual || '';
    const errText = [o.kpro_error_code, o.kpro_suberror_code].filter(Boolean).join(' / ');

    return `<tr class="ta-row align-top transition-colors">
      <td class="py-2.5 px-3 text-center ta-text-muted font-mono tabular-nums">${idx + 1}</td>
      <td class="py-2.5 px-3">
        <div class="font-mono font-semibold ta-text-strong">${scSafe}</div>
        <div class="text-[10px] ta-text-muted truncate max-w-[190px]">${esc(o.customer_name || '-')}</div>
      </td>
      <td class="py-2.5 px-3">
        <div class="font-semibold ta-text-strong">${esc(o.workzone || '-')}</div>
        <div class="text-[10px] ta-text-muted">${esc(saName)}</div>
      </td>
      <td class="py-2.5 px-3">
        ${statusBadge(stInfo.status)}
        <div class="text-[10px] ta-text-muted font-mono mt-0.5 tabular-nums">${fmtDate(stInfo.status === 'PS' ? getEffectivePsDate(o) : getEffectiveStatusDate(o))}</div>
      </td>
      <td class="py-2.5 px-3">
        ${stInfo.status !== 'PS' ? formatSLA(o) : '<span class="ta-text-muted opacity-40">-</span>'}
      </td>
      <td class="py-2.5 px-3">
        <div class="font-semibold ta-text-strong">${esc(getOrderProductName(o) || '-')}</div>
        <div class="text-[10px] ta-text-muted truncate max-w-[140px]" title="${esc(o.package_name || '')}">${esc(o.package_name || '-')}</div>
      </td>
      <td class="py-2.5 px-3">
        <div class="font-semibold ta-text-strong">${esc(teamName || 'Unassigned')}</div>
        ${o.teknisi_nama ? `<div class="text-[10px] ta-text-muted truncate max-w-[140px]">${esc(o.teknisi_nama)}</div>` : ''}
      </td>
      <td class="py-2.5 px-3">
        ${errText ? `<span class="inline-block px-1.5 py-0.5 rounded tile-amber text-[#d98a00] text-[10px] font-semibold mb-0.5">${esc(errText)}</span>` : ''}
        ${memoTxt ? `<div class="text-[10px] ta-text-muted truncate max-w-[220px]" title="${esc(memoTxt)}">${esc(memoTxt)}</div>` : (!errText ? '<span class="ta-text-muted opacity-40">-</span>' : '')}
      </td>
    </tr>`;
  }).join('');
}

function rowsForTodayV40(orders, todayKey) {
  const dateKeys = ['date_created','Date Created','DATE_CREATED','created_at','order_date','ORDERDATE','tgl_order','booking_date','effective_booking_date'];
  return (orders || []).filter(o => {
    let raw = null;
    for (const k of dateKeys) if (o && o[k]) { raw = o[k]; break; }
    if (!raw) return false;
    const d = new Date(raw);
    if (isNaN(d.getTime())) return String(raw).slice(0,10) === todayKey;
    return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) === todayKey;
  });
}

function getAnalyticsPeriodOrdersV45(orders) {
  const now = new Date();
  const year = Number(tsOvYear?.getValue() || now.getFullYear());
  const month = Number(tsOvMonth?.getValue() || (now.getMonth() + 1));
  const current = year === now.getFullYear() && month === now.getMonth() + 1;
  const lastDay = current ? now.getDate() : new Date(year, month, 0).getDate();
  const start = new Date(year, month - 1, 1, 0, 0, 0, 0);
  const end = new Date(year, month - 1, lastDay, 23, 59, 59, 999);
  return (orders || []).filter(o => {
    if (!KAWAL_V40.saList.includes(getOrderSaV40(o)) || !isKproPsbIndihome(o)) return false;
    if (!o.date_created) return false;
    const d = new Date(o.date_created);
    return !isNaN(d) && d >= start && d <= end;
  });
}

async function loadKawalV40Extras(orders) {
  try {
    const sb = (typeof sbClient !== 'undefined' ? sbClient : null) || window.supabaseClient || window.sb || null;
    if (sb) {
      const [metaRes, ffgRes, ncRes] = await Promise.all([
        sb.from('sync_metadata').select('*'),
        sb.from('kpi_ffg').select('*'),
        sb.from('kpi_ffgnc').select('*')
      ]);
      if (metaRes && metaRes.data) {
        metaRes.data.forEach(m => { KAWAL_V40.syncMeta[m.source] = isValidOperationalDate(m.last_data_date) ? m.last_data_date : null; });
      }
      if (ffgRes && ffgRes.data) KAWAL_V40.ffgRows = ffgRes.data;
      if (ncRes && ncRes.data) KAWAL_V40.ffgncRows = ncRes.data;
    }
  } catch (e) {
    console.warn('KAWAL v40 extras load:', e);
  }
  renderLastDatesV40(orders);
  renderSaSummaryMatrixV40(orders);
  const periodOrders = getAnalyticsPeriodOrdersV45(orders);
  renderKpiProvTableV40(orders);
  renderPsReDailyTableV40(orders);
  renderGlobalParetoV40(periodOrders);
  renderSaParetoV40(periodOrders);
}

function exportMonitoringOrders() {
  if (!canDownloadData()) {
    Swal.fire('Akses Ditolak', 'Role viewer hanya memiliki akses lihat tanpa unduh data.', 'warning');
    return;
  }
  const filtered = getFilteredOrders();
  if (!filtered || filtered.length === 0) {
    Swal.fire('Info', 'Tidak ada data order untuk diunduh.', 'info');
    return;
  }

  const fmtExportDate = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const rows = filtered.map((o, idx) => {
    const stInfo = getEffectiveStatusInfo(o);
    const wos = Array.isArray(o.workorders) ? o.workorders : [];
    const woNums = wos.map(w => w.wo_number).filter(Boolean).join(', ');
    const teamObj = getOrderTeam(o);
    const teamName = getOrderTeamName(o);
    const allTeamTechNames = teamObj ? getEffectiveTeamMembersList(teamObj.id).map(m => m.nama) : [];
    const tekNames = [...new Set([
      ...(o.teknisi_nama ? String(o.teknisi_nama).split(/[,/|]+/).map(x => x.trim()).filter(Boolean) : []),
      ...allTeamTechNames
    ])].join(' / ');
    const sla = getSlaPriority(o);
    const memoTxt = o.catatan_teknisi || o.engineer_memo_full || o.engineer_memo_short || o.kpro_engineer_memo || o.xpro_memo || o.xpro_comment || '';

    return {
      'No': idx + 1,
      'SC': o.sc_normalized || '',
      'Workorder': woNums,
      'Service Area': getOrderSA(o),
      'STO / Workzone': o.workzone || '',
      'ODP': o.odp_display || '',
      'Service No': o.service_no || '',
      'Customer': o.customer_name || '',
      'Kategori': CAT_LABELS[getOrderCategory(o)] || getOrderCategory(o),
      'Order Type': o.effective_crm_type || o.crm_order_type || '',
      'Produk': getOrderProductName(o),
      'Paket': o.package_name || '',
      'Status': stInfo.status,
      'Sumber Status': stInfo.source,
      'Date Created': fmtExportDate(o.date_created),
      'Booking / Manja': fmtExportDate(getEffectiveBookingDate(o)),
      'Status Date': fmtExportDate(getEffectiveStatusDate(o)),
      'Tanggal PS': stInfo.status === 'PS' ? fmtExportDate(getEffectivePsDate(o)) : '',
      'Prioritas SLA': sla.bucket || '',
      'Tim': teamName || 'Unassigned',
      'Teknisi': tekNames,
      'KPRO Error': o.kpro_error_code || '',
      'KPRO Sub-Error': o.kpro_suberror_code || '',
      'Kendala Manual': o.kendala_sub || '',
      'Keterangan Manual': o.keterangan_manual || '',
      'Catatan Kendala': o.detail_kendala_manual || '',
      'Catatan Teknisi / Memo': memoTxt
    };
  });

  const stamp = getTodayYMD();
  const catSlug = (currentCategory || 'ALL').toLowerCase();
  const filename = `KAWAL_Monitoring_Order_${catSlug}_${stamp}.xlsx`;

  const triggerBlobDownload = (blob, dlName) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = dlName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
  };

  try {
    if (typeof XLSX !== 'undefined' && XLSX.utils && XLSX.write) {
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Monitoring Order');
      const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      triggerBlobDownload(blob, filename);
      return;
    }
  } catch (xlsxErr) {
    console.warn('XLSX export fallback ke CSV:', xlsxErr);
  }

  try {
    const headers = Object.keys(rows[0]);
    const csvLines = [
      headers.join(','),
      ...rows.map(r => headers.map(h => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(','))
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, filename.replace(/\.xlsx$/, '.csv'));
  } catch (err) {
    Swal.fire('Gagal Unduh', err.message || 'Terjadi kesalahan saat mengekspor data.', 'error');
  }
}

window.exportMonitoringOrders = exportMonitoringOrders;

window.resolveJenisTransaksiV40 = resolveJenisTransaksiV40;
window.getPsBucketV40 = getPsBucketV40;
window.shouldSuppressBelumWorkfailV40 = shouldSuppressBelumWorkfailV40;
window.loadKawalV40Extras = loadKawalV40Extras;
window.renderSaSummaryMatrixV40 = renderSaSummaryMatrixV40;
window.setSaSummaryGroup = setSaSummaryGroup;
window.toggleSaSummaryHideZero = toggleSaSummaryHideZero;
window.openSaSummaryModal = openSaSummaryModal;
window.closeSaSummaryModal = closeSaSummaryModal;
window.setSaModalSubFilter = setSaModalSubFilter;
window.renderSaSummaryModalTable = renderSaSummaryModalTable;
window.renderKpiProvTableV40 = renderKpiProvTableV40;
window.renderGlobalParetoV40 = renderGlobalParetoV40;
window.renderSaParetoV40 = renderSaParetoV40;
window.setTaViewMode = setTaViewMode;
window.openTeknisiTabFor = openTeknisiTabFor;
window.sortTekAnalysis = sortTekAnalysis;
window.toggleParetoGroup = toggleParetoGroup;
window.openParetoDetailModal = openParetoDetailModal;
window.closeParetoDetailModal = closeParetoDetailModal;
window.renderParetoDetailModalTable = renderParetoDetailModalTable;
window.setRosterTeam = setRosterTeam;
window.getEffectiveTeamMembersList = getEffectiveTeamMembersList;
window.applySlaBucketFilter = applySlaBucketFilter;
window.toggleKpiSaV40 = toggleKpiSaV40;
window.toggleKpiH1Compare = toggleKpiH1Compare;
window.openKpiDetailModal = openKpiDetailModal;
window.closeKpiDetailModal = closeKpiDetailModal;
window.setKpiDetailModalTab = setKpiDetailModalTab;
window.setKpiDetailModalPeriod = setKpiDetailModalPeriod;
window.renderKpiDetailModalTable = renderKpiDetailModalTable;
window.exportKpiDetailModalExcel = exportKpiDetailModalExcel;
window.togglePsReDailyH1 = togglePsReDailyH1;
window.renderPsReDailyTableV40 = renderPsReDailyTableV40;
window.renderPsReDailyChartV40 = renderPsReDailyChartV40;
window.togglePsReDailyChart = togglePsReDailyChart;
window.setPsReDailyMode = setPsReDailyMode;
window.togglePsReDailySa = togglePsReDailySa;
window.openPsReDailyModal = openPsReDailyModal;
window.closePsReDailyModal = closePsReDailyModal;
window.setPsReDailyModalTab = setPsReDailyModalTab;
window.renderPsReDailyModalTable = renderPsReDailyModalTable;
window.openFfgUploadModal = openFfgUploadModal;
window.closeFfgUploadModal = closeFfgUploadModal;
window.processFfgExcelUpload = processFfgExcelUpload;


// =====================================================================
// SECURITY (STRONG PASSWORD + FORCE CHANGE) & USER MANAGEMENT (ADMIN)
// =====================================================================

function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const isHidden = input.type === 'password';
  input.type = isHidden ? 'text' : 'password';
  const icon = btn?.querySelector('i');
  if (icon) icon.className = isHidden ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye';
}

function evaluatePasswordStrength(pwd) {
  const s = String(pwd || '');
  const rules = {
    length: s.length >= 8,
    upper: /[A-Z]/.test(s),
    lower: /[a-z]/.test(s),
    number: /[0-9]/.test(s),
    symbol: /[^A-Za-z0-9\s]/.test(s)
  };
  const metCount = Object.values(rules).filter(Boolean).length;
  const isValid = rules.length && rules.upper && rules.lower && rules.number && rules.symbol;
  let level = 0;
  let label = 'Belum diisi';
  let color = 'ta-text-muted';
  let barColor = '';
  if (s.length > 0) {
    if (metCount <= 2) { level = 1; label = 'Lemah'; color = 'text-rose-600 dark:text-rose-400'; barColor = 'bg-rose-500'; }
    else if (metCount <= 4) { level = 2; label = 'Cukup'; color = 'text-amber-600 dark:text-amber-400'; barColor = 'bg-amber-500'; }
    else if (s.length < 12) { level = 3; label = 'Kuat'; color = 'text-[#5d87ff] dark:text-[#60a5fa]'; barColor = 'bg-[#5d87ff]'; }
    else { level = 4; label = 'Sangat Kuat'; color = 'text-emerald-600 dark:text-emerald-400'; barColor = 'bg-emerald-600'; }
  }
  return { ...rules, metCount, isValid, level, label, color, barColor };
}

function generateStrongPassword(length = 14) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*_-+=?';
  const all = upper + lower + digits + symbols;
  const pick = (pool) => {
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

function openForcePasswordModal(email) {
  const modal = document.getElementById('forcePasswordModal');
  if (!modal) return;
  const sub = document.getElementById('forcePwdSubtitle');
  if (sub) {
    sub.textContent = email
      ? `Akun ${email} wajib mengganti password awal sebelum mengakses aplikasi.`
      : 'Akun Anda wajib mengganti password awal sebelum mengakses aplikasi.';
  }
  const np = document.getElementById('fpNewPassword');
  const cp = document.getElementById('fpConfirmPassword');
  if (np) { np.value = ''; np.type = 'password'; }
  if (cp) { cp.value = ''; cp.type = 'password'; }
  updateForcePasswordStrengthUI();
  modal.classList.remove('hidden');
  setTimeout(() => np?.focus(), 60);
}

function updateForcePasswordStrengthUI() {
  const pwd = document.getElementById('fpNewPassword')?.value || '';
  const confirmPwd = document.getElementById('fpConfirmPassword')?.value || '';
  const res = evaluatePasswordStrength(pwd);

  const lbl = document.getElementById('fpStrengthLabel');
  if (lbl) {
    lbl.textContent = res.label;
    lbl.className = `font-semibold ${res.color}`;
  }

  for (let i = 1; i <= 4; i++) {
    const bar = document.getElementById(`fpBar${i}`);
    if (bar) {
      bar.className = i <= res.level ? `rounded-sm transition-colors ${res.barColor}` : 'rounded-sm ta-subtle transition-colors';
    }
  }

  const setRule = (id, ok) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = ok
      ? 'text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5'
      : 'ta-text-muted flex items-center gap-1.5';
    const ic = el.querySelector('i');
    if (ic) ic.className = ok ? 'fa-solid fa-check text-[9px]' : 'fa-regular fa-circle text-[9px]';
  };
  setRule('fpRuleLen', res.length);
  setRule('fpRuleUpper', res.upper);
  setRule('fpRuleLower', res.lower);
  setRule('fpRuleNum', res.number);
  setRule('fpRuleSym', res.symbol);

  const sameAsOld = Boolean(lastLoginPasswordAttempt && pwd && pwd === lastLoginPasswordAttempt);
  const confirmOk = Boolean(confirmPwd && pwd === confirmPwd);
  const msgEl = document.getElementById('fpConfirmMsg');
  if (msgEl) {
    if (sameAsOld) {
      msgEl.textContent = 'Password baru tidak boleh sama dengan password lama.';
      msgEl.className = 'mt-1 text-[11px] text-rose-600 dark:text-rose-400';
    } else if (confirmPwd && !confirmOk) {
      msgEl.textContent = 'Konfirmasi password belum cocok.';
      msgEl.className = 'mt-1 text-[11px] text-rose-600 dark:text-rose-400';
    } else if (confirmPwd && confirmOk) {
      msgEl.textContent = 'Konfirmasi password cocok.';
      msgEl.className = 'mt-1 text-[11px] text-emerald-600 dark:text-emerald-400';
    } else {
      msgEl.className = 'hidden mt-1 text-[11px]';
    }
  }

  const btn = document.getElementById('btnForcePwdSubmit');
  if (btn) btn.disabled = !(res.isValid && confirmOk && !sameAsOld);
}

async function handleForcePasswordSubmit(e) {
  e.preventDefault();
  const newPwd = document.getElementById('fpNewPassword')?.value || '';
  const confirmPwd = document.getElementById('fpConfirmPassword')?.value || '';
  const res = evaluatePasswordStrength(newPwd);
  if (!res.isValid) {
    return Swal.fire('Password Belum Kuat', 'Lengkapi semua kriteria password (min 8 karakter, huruf besar, huruf kecil, angka, simbol).', 'warning');
  }
  if (newPwd !== confirmPwd) {
    return Swal.fire('Validasi', 'Konfirmasi password tidak cocok.', 'warning');
  }
  if (lastLoginPasswordAttempt && newPwd === lastLoginPasswordAttempt) {
    return Swal.fire('Validasi', 'Password baru harus berbeda dari password lama.', 'warning');
  }

  const btn = document.getElementById('btnForcePwdSubmit');
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }

  try {
    const { error: authErr } = await sbClient.auth.updateUser({ password: newPwd });
    if (authErr) throw authErr;

    const { error: rpcErr } = await sbClient.rpc('complete_first_password_change');
    if (rpcErr) throw rpcErr;

    lastLoginPasswordAttempt = '';
    if (currentUserProfile) currentUserProfile.must_change_password = false;
    document.getElementById('forcePasswordModal')?.classList.add('hidden');
    document.getElementById('appShell')?.classList.remove('hidden');

    Swal.fire({ icon: 'success', title: 'Password Diperbarui', timer: 1100, showConfirmButton: false });
    await loadInitialData();
    initSupabaseRealtime();
  } catch (err) {
    Swal.fire('Gagal Mengganti Password', err.message || String(err), 'error');
  } finally {
    if (btn) { btn.textContent = 'Simpan Password Baru'; updateForcePasswordStrengthUI(); }
  }
}

async function loadManagedUsers() {
  if (!isAdminUser()) return;
  const tbody = document.getElementById('usersTableBody');
  if (tbody) tbody.innerHTML = renderTableSkeletonHtml(8, 5);
  try {
    const { data, error } = await sbClient.rpc('admin_list_users');
    if (error) throw error;
    allManagedUsers = Array.isArray(data) ? data : [];
    renderUsersTable();
  } catch (err) {
    if (tbody) tbody.innerHTML = renderTableErrorHtml(8, err.message, 'loadManagedUsers()');
  }
}

function renderUsersTable() {
  const tbody = document.getElementById('usersTableBody');
  if (!tbody) return;
  const q = (document.getElementById('usrSearch')?.value || '').trim().toLowerCase();
  const roleFilter = document.getElementById('usrRoleFilter')?.value || 'ALL';

  const total = allManagedUsers.length;
  const activeCnt = allManagedUsers.filter(u => u.is_active).length;
  const inactiveCnt = total - activeCnt;
  const mustChangeCnt = allManagedUsers.filter(u => u.must_change_password).length;

  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('usrKpiTotal', total);
  setTxt('usrKpiActive', activeCnt);
  setTxt('usrKpiInactive', inactiveCnt);
  setTxt('usrKpiMustChange', mustChangeCnt);

  const filtered = allManagedUsers.filter(u => {
    if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
    if (q) {
      const hay = `${u.email || ''} ${u.full_name || ''} ${u.role || ''} ${u.service_area || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = renderTableEmptyHtml(8, 'Tidak ada user ditemukan', 'Ubah filter role atau kata kunci pencarian.', 'fa-user-shield');
    return;
  }

  const selfId = currentSession?.user?.id || '';
  const roleBadge = (r) => {
    if (r === 'admin') return '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold tile-blue text-[#5d87ff] uppercase">Admin</span>';
    if (r === 'service_area') return '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold tile-green text-[#0fa98c] uppercase">Service Area</span>';
    return '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold ta-subtle ta-text-muted border ta-border uppercase">Viewer</span>';
  };

  tbody.innerHTML = filtered.map((u, i) => {
    const isSelf = u.id === selfId;
    const statusBadgeHtml = u.is_active
      ? '<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">AKTIF</span>'
      : '<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25">NONAKTIF</span>';
    const pwdBadgeHtml = u.must_change_password
      ? '<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/25">Wajib Ganti</span>'
      : '<span class="text-[11px] ta-text-muted">Sudah Ganti</span>';
    const lastSign = u.last_sign_in_at ? fmtDate(u.last_sign_in_at) : 'Belum pernah';

    return `<tr class="ta-row transition-colors">
      <td class="py-2.5 px-4 text-center ta-text-muted font-mono tabular-nums">${i + 1}</td>
      <td class="py-2.5 px-4">
        <div class="font-semibold ta-text-strong flex items-center gap-1.5">
          <span>${esc(u.email)}</span>
          ${isSelf ? '<span class="px-1.5 py-0.2 rounded ta-subtle border ta-border text-[9px] font-medium ta-text-muted">Anda</span>' : ''}
        </div>
        <div class="text-[11px] ta-text-muted">${esc(u.full_name || '-')}</div>
      </td>
      <td class="py-2.5 px-4">${roleBadge(u.role)}</td>
      <td class="py-2.5 px-4 font-medium ta-text-strong">${esc(u.service_area || '—')}</td>
      <td class="py-2.5 px-4">${statusBadgeHtml}</td>
      <td class="py-2.5 px-4">${pwdBadgeHtml}</td>
      <td class="py-2.5 px-4 font-mono text-[11px] ta-text-muted tabular-nums">${esc(lastSign)}</td>
      <td class="py-2.5 px-4 text-right whitespace-nowrap space-x-1">
        <button type="button" onclick="openUserModal('${u.id}')" title="Edit User"
          class="px-2 py-1 btn-secondary text-[11px]">Edit</button>
        <button type="button" onclick="resetUserPassword('${u.id}')" title="Reset Password ke Default"
          class="px-2 py-1 btn-secondary text-[11px]">Reset PW</button>
        ${!isSelf ? `<button type="button" onclick="toggleUserActive('${u.id}', ${u.is_active ? 'false' : 'true'})"
          class="px-2 py-1 btn-secondary text-[11px] ${u.is_active ? 'hover:text-amber-600' : 'hover:text-emerald-600'}">${u.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>
        <button type="button" onclick="deleteManagedUser('${u.id}')" title="Hapus User"
          class="px-2 py-1 btn-secondary text-[11px] text-rose-600 dark:text-rose-400 hover:border-rose-500">Hapus</button>` : ''}
      </td>
    </tr>`;
  }).join('');
}

function onUserModalRoleChange() {
  const role = document.getElementById('umRole')?.value || 'viewer';
  document.getElementById('umSaWrap')?.classList.toggle('hidden', role !== 'service_area');
}

function updateUserModalPwdStrength() {
  const pwd = document.getElementById('umPassword')?.value || '';
  const res = evaluatePasswordStrength(pwd);
  const lbl = document.getElementById('umStrengthLabel');
  if (lbl) {
    lbl.textContent = res.label;
    lbl.className = `font-semibold ${res.color}`;
  }
  for (let i = 1; i <= 4; i++) {
    const bar = document.getElementById(`umBar${i}`);
    if (bar) bar.className = i <= res.level ? `rounded-sm ${res.barColor}` : 'rounded-sm ta-subtle';
  }
}

function generateUserModalPassword() {
  const inp = document.getElementById('umPassword');
  if (inp) {
    inp.value = generateStrongPassword(14);
    updateUserModalPwdStrength();
  }
}

function openUserModal(editId = null) {
  if (!isAdminUser()) return;
  activeEditUserId = editId;
  const existing = editId ? allManagedUsers.find(u => u.id === editId) : null;

  document.getElementById('userModalTitle').textContent = existing ? 'Edit User' : 'Tambah User';
  const emailEl = document.getElementById('umEmail');
  emailEl.value = existing?.email || '';
  emailEl.disabled = Boolean(existing);

  document.getElementById('umFullName').value = existing?.full_name || '';
  document.getElementById('umRole').value = existing?.role || 'service_area';
  document.getElementById('umServiceArea').value = existing?.service_area || 'SA PEKALONGAN';
  onUserModalRoleChange();

  const pwdWrap = document.getElementById('umPasswordWrap');
  const pwdEl = document.getElementById('umPassword');
  if (existing) {
    pwdWrap?.classList.add('hidden');
    if (pwdEl) { pwdEl.value = ''; pwdEl.required = false; }
  } else {
    pwdWrap?.classList.remove('hidden');
    if (pwdEl) { pwdEl.value = generateStrongPassword(14); pwdEl.required = true; }
    updateUserModalPwdStrength();
  }

  document.getElementById('userModal')?.classList.remove('hidden');
  setTimeout(() => (existing ? document.getElementById('umFullName') : emailEl)?.focus(), 50);
}

function closeUserModal() {
  document.getElementById('userModal')?.classList.add('hidden');
}

async function handleSaveUserModal(e) {
  e.preventDefault();
  if (!isAdminUser()) return;

  const email = document.getElementById('umEmail').value.trim().toLowerCase();
  const full_name = document.getElementById('umFullName').value.trim();
  const role = document.getElementById('umRole').value;
  const service_area = role === 'service_area' ? document.getElementById('umServiceArea').value : null;
  const password = document.getElementById('umPassword')?.value || '';

  if (!activeEditUserId) {
    const chk = evaluatePasswordStrength(password);
    if (!chk.isValid) {
      return Swal.fire('Password Belum Kuat', 'Password default harus minimal 8 karakter dan memuat huruf besar, huruf kecil, angka, serta simbol.', 'warning');
    }
  }

  const btn = document.getElementById('btnSaveUser');
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }

  try {
    if (activeEditUserId) {
      const { error } = await sbClient.rpc('admin_update_user_profile', {
        p_user_id: activeEditUserId,
        p_full_name: full_name,
        p_role: role,
        p_service_area: service_area
      });
      if (error) throw error;
      closeUserModal();
      await loadManagedUsers();
      Swal.fire({ icon: 'success', title: 'User Diperbarui', timer: 1000, showConfirmButton: false });
    } else {
      const { error } = await sbClient.rpc('admin_create_user', {
        p_email: email,
        p_password: password,
        p_full_name: full_name,
        p_role: role,
        p_service_area: service_area
      });
      if (error) throw error;
      closeUserModal();
      await loadManagedUsers();
      Swal.fire({
        icon: 'success',
        title: 'User Dibuat',
        html: `<div class="text-left text-xs space-y-2 mt-2">
          <div>Email: <strong class="font-mono ta-text-strong">${esc(email)}</strong></div>
          <div>Password Default: <strong class="font-mono ta-text-strong">${esc(password)}</strong></div>
          <div class="ta-text-muted">User wajib mengganti password saat login pertama.</div>
        </div>`,
        confirmButtonText: 'Tutup'
      });
    }
  } catch (err) {
    Swal.fire('Gagal', err.message || String(err), 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Simpan'; }
  }
}

async function resetUserPassword(userId) {
  if (!isAdminUser()) return;
  const u = allManagedUsers.find(x => x.id === userId);
  if (!u) return;

  const { isConfirmed, value: customPwd } = await Swal.fire({
    title: `Reset Password ${u.email}?`,
    html: `<div class="text-left text-xs space-y-2 mt-2">
      <p>Kosongkan input di bawah untuk mereset ke password default akun, atau masukkan password kuat kustom.</p>
      <input id="swalResetPwd" type="text" placeholder="Kosongkan untuk password default" class="w-full px-3 py-2 text-xs font-mono ta-input" />
      <p class="text-[11px] ta-text-muted">Sesi login aktif user akan diputus dan user wajib mengganti password saat login berikutnya.</p>
    </div>`,
    showCancelButton: true,
    confirmButtonText: 'Reset Password',
    cancelButtonText: 'Batal',
    preConfirm: () => {
      const v = document.getElementById('swalResetPwd')?.value.trim() || '';
      if (v && !evaluatePasswordStrength(v).isValid) {
        return Swal.showValidationMessage('Password kustom harus minimal 8 karakter (huruf besar, huruf kecil, angka, simbol).');
      }
      return v || null;
    }
  });
  if (!isConfirmed) return;

  try {
    const { data, error } = await sbClient.rpc('admin_reset_user_password', {
      p_user_id: userId,
      p_new_password: customPwd
    });
    if (error) throw error;
    await loadManagedUsers();
    Swal.fire({
      icon: 'success',
      title: 'Password Direset',
      html: `<div class="text-left text-xs space-y-2 mt-2">
        <div>Email: <strong class="font-mono ta-text-strong">${esc(data?.email || u.email)}</strong></div>
        <div>Password Baru: <strong class="font-mono ta-text-strong">${esc(data?.default_password || '')}</strong></div>
        <div class="ta-text-muted">Status wajib ganti password diaktifkan.</div>
      </div>`,
      confirmButtonText: 'Tutup'
    });
  } catch (err) {
    Swal.fire('Gagal Reset', err.message || String(err), 'error');
  }
}

async function toggleUserActive(userId, nextActive) {
  if (!isAdminUser()) return;
  const u = allManagedUsers.find(x => x.id === userId);
  if (!u) return;

  const c = await Swal.fire({
    title: `${nextActive ? 'Aktifkan' : 'Nonaktifkan'} ${u.email}?`,
    text: nextActive ? 'User dapat login kembali.' : 'User tidak akan bisa login dan sesi aktifnya akan diputus.',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: nextActive ? 'Ya, Aktifkan' : 'Ya, Nonaktifkan',
    cancelButtonText: 'Batal'
  });
  if (!c.isConfirmed) return;

  try {
    const { error } = await sbClient.rpc('admin_set_user_active', {
      p_user_id: userId,
      p_is_active: Boolean(nextActive)
    });
    if (error) throw error;
    await loadManagedUsers();
    Swal.fire({ icon: 'success', title: nextActive ? 'User Diaktifkan' : 'User Dinonaktifkan', timer: 1000, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Gagal', err.message || String(err), 'error');
  }
}

async function deleteManagedUser(userId) {
  if (!isAdminUser()) return;
  const u = allManagedUsers.find(x => x.id === userId);
  if (!u) return;

  const c = await Swal.fire({
    title: `Hapus permanen ${u.email}?`,
    text: 'Akun akan dihapus dari sistem autentikasi dan tidak dapat dikembalikan.',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Ya, Hapus',
    cancelButtonText: 'Batal'
  });
  if (!c.isConfirmed) return;

  try {
    const { error } = await sbClient.rpc('admin_delete_user', { p_user_id: userId });
    if (error) throw error;
    await loadManagedUsers();
    Swal.fire({ icon: 'success', title: 'User Dihapus', timer: 1000, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Gagal Menghapus', err.message || String(err), 'error');
  }
}

window.togglePasswordVisibility = togglePasswordVisibility;
window.updateForcePasswordStrengthUI = updateForcePasswordStrengthUI;
window.handleForcePasswordSubmit = handleForcePasswordSubmit;
window.loadManagedUsers = loadManagedUsers;
window.renderUsersTable = renderUsersTable;
window.onUserModalRoleChange = onUserModalRoleChange;
window.updateUserModalPwdStrength = updateUserModalPwdStrength;
window.generateUserModalPassword = generateUserModalPassword;
window.openUserModal = openUserModal;
window.closeUserModal = closeUserModal;
window.handleSaveUserModal = handleSaveUserModal;
window.resetUserPassword = resetUserPassword;
window.toggleUserActive = toggleUserActive;
window.deleteManagedUser = deleteManagedUser;


// =====================================================================
// HEADER ONLINE USERS AVATARS (SUPABASE REALTIME PRESENCE)
// =====================================================================

function getAvatarInitials_(fullName, role, sa, email) {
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

function getOnlineAvatarStyle_(u) {
  if (u.role === 'admin') return { bg: '#5d87ff', fg: '#ffffff' };
  if (u.role === 'service_area') {
    const sa = normalizeSAName(u.service_area);
    if (sa === 'SA PEKALONGAN') return { bg: '#13deb9', fg: '#0b2e28' };
    if (sa === 'SA PEMALANG') return { bg: '#49beff', fg: '#082436' };
    if (sa === 'SA TEGAL') return { bg: '#ffae1f', fg: '#2b1d00' };
    if (sa === 'SA BREBES') return { bg: '#fa896b', fg: '#ffffff' };
    return { bg: '#0fa98c', fg: '#ffffff' };
  }
  return { bg: '#6366f1', fg: '#ffffff' };
}

function buildSelfPresencePayload_() {
  const user = currentSession?.user;
  if (!user?.id) return null;
  const fullName = currentUserProfile?.full_name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'User';
  return {
    id: user.id,
    email: user.email || '',
    full_name: fullName,
    role: currentUserRole || 'viewer',
    service_area: currentUserRole === 'service_area' ? (currentUserSA || null) : null,
    online_at: new Date().toISOString()
  };
}

function syncPresenceListFromChannel_() {
  const map = new Map();
  if (presenceChannel) {
    const state = presenceChannel.presenceState() || {};
    Object.entries(state).forEach(([key, entries]) => {
      if (!Array.isArray(entries) || entries.length === 0) return;
      const latest = entries[entries.length - 1];
      const uid = latest?.id || key;
      if (!uid) return;
      map.set(uid, {
        id: uid,
        email: latest?.email || '',
        full_name: latest?.full_name || latest?.email?.split('@')[0] || 'User',
        role: latest?.role || 'viewer',
        service_area: latest?.service_area || null,
        online_at: latest?.online_at || ''
      });
    });
  }
  const selfPayload = buildSelfPresencePayload_();
  if (selfPayload && !map.has(selfPayload.id)) {
    map.set(selfPayload.id, selfPayload);
  }

  const selfId = selfPayload?.id || '';
  const roleOrder = { admin: 1, service_area: 2, viewer: 3 };
  onlineUsersList = Array.from(map.values()).sort((a, b) => {
    if (a.id === selfId) return -1;
    if (b.id === selfId) return 1;
    const ra = roleOrder[a.role] || 9;
    const rb = roleOrder[b.role] || 9;
    if (ra !== rb) return ra - rb;
    return String(a.full_name || a.email).localeCompare(String(b.full_name || b.email));
  });
  renderOnlineUsersHeader();
}

function initPresenceTracking() {
  const selfPayload = buildSelfPresencePayload_();
  if (!selfPayload) return;

  onlineUsersList = [selfPayload];
  renderOnlineUsersHeader();

  if (presenceChannel) return;
  presenceChannel = sbClient.channel('kawal-online-users', {
    config: { presence: { key: selfPayload.id } }
  });

  presenceChannel
    .on('presence', { event: 'sync' }, () => syncPresenceListFromChannel_())
    .on('presence', { event: 'join' }, () => syncPresenceListFromChannel_())
    .on('presence', { event: 'leave' }, () => syncPresenceListFromChannel_())
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        const latestSelf = buildSelfPresencePayload_();
        if (latestSelf && presenceChannel) {
          try { await presenceChannel.track(latestSelf); } catch (_e) {}
        }
      }
    });
}

async function syncSelfPresence_() {
  const selfPayload = buildSelfPresencePayload_();
  if (!selfPayload) return;
  if (presenceChannel) {
    try { await presenceChannel.track(selfPayload); } catch (_e) {}
  }
  syncPresenceListFromChannel_();
}

async function stopPresenceTracking() {
  if (presenceChannel) {
    try { await presenceChannel.untrack(); } catch (_e) {}
    try { sbClient.removeChannel(presenceChannel); } catch (_e) {}
    presenceChannel = null;
  }
  onlineUsersList = [];
  closeOnlineUsersDropdown();
  renderOnlineUsersHeader();
}

function renderOnlineUsersHeader() {
  const stackEl = document.getElementById('onlineUsersAvatars');
  const countEl = document.getElementById('onlineUsersCount');
  const badgeEl = document.getElementById('onlineUsersDropdownBadge');
  const listEl = document.getElementById('onlineUsersListBody');
  if (!stackEl) return;

  const list = onlineUsersList || [];
  const selfId = currentSession?.user?.id || '';
  const maxVisible = 5;
  const visible = list.slice(0, maxVisible);
  const overflow = Math.max(0, list.length - maxVisible);

  if (countEl) countEl.textContent = String(list.length);
  if (badgeEl) badgeEl.textContent = `${list.length} Online`;

  const avatarItems = visible.map(u => {
    const initials = getAvatarInitials_(u.full_name, u.role, u.service_area, u.email);
    const st = getOnlineAvatarStyle_(u);
    const roleTxt = u.role === 'service_area' && u.service_area ? u.service_area : String(u.role || 'viewer').toUpperCase();
    const tip = `${u.full_name}${u.id === selfId ? ' (Anda)' : ''} • ${roleTxt}`;
    return `<span title="${esc(tip)}" style="background:${st.bg};color:${st.fg};"
      class="relative inline-flex items-center justify-center w-7 h-7 rounded-full text-[10px] font-bold ring-2 ring-[var(--surface)] select-none shrink-0">
      ${esc(initials)}
      <span class="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#13deb9] ring-[1.5px] ring-[var(--surface)]"></span>
    </span>`;
  });

  if (overflow > 0) {
    avatarItems.push(`<span class="inline-flex items-center justify-center w-7 h-7 rounded-full text-[10px] font-bold ta-subtle ta-text-strong ring-2 ring-[var(--surface)] shrink-0">+${overflow}</span>`);
  }
  stackEl.innerHTML = avatarItems.join('');

  if (listEl) {
    if (list.length === 0) {
      listEl.innerHTML = '<div class="px-4 py-6 text-center text-xs ta-text-muted">Belum ada user online</div>';
    } else {
      listEl.innerHTML = list.map(u => {
        const initials = getAvatarInitials_(u.full_name, u.role, u.service_area, u.email);
        const st = getOnlineAvatarStyle_(u);
        const isSelf = u.id === selfId;
        const roleTxt = u.role === 'service_area' && u.service_area ? u.service_area : String(u.role || 'viewer').toUpperCase();
        return `<div class="px-4 py-2.5 flex items-center gap-3 ta-row transition-colors">
          <span style="background:${st.bg};color:${st.fg};"
            class="relative inline-flex items-center justify-center w-8 h-8 rounded-full text-[11px] font-bold shrink-0">
            ${esc(initials)}
            <span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#13deb9] ring-2 ring-[var(--surface)]"></span>
          </span>
          <div class="min-w-0 flex-1">
            <div class="text-xs font-bold ta-text-strong truncate flex items-center gap-1.5">
              <span class="truncate">${esc(u.full_name)}</span>
              ${isSelf ? '<span class="px-1.5 py-0.2 rounded tile-blue text-[#5d87ff] text-[9px] font-bold shrink-0">Anda</span>' : ''}
            </div>
            <div class="text-[10.5px] ta-text-muted truncate">${esc(roleTxt)} • ${esc(u.email)}</div>
          </div>
        </div>`;
      }).join('');
    }
  }
}

function toggleOnlineUsersDropdown() {
  document.getElementById('onlineUsersDropdown')?.classList.toggle('hidden');
}

function closeOnlineUsersDropdown() {
  document.getElementById('onlineUsersDropdown')?.classList.add('hidden');
}

document.addEventListener('click', (e) => {
  const wrap = document.getElementById('onlineUsersWrap');
  const dd = document.getElementById('onlineUsersDropdown');
  if (wrap && dd && !dd.classList.contains('hidden') && !wrap.contains(e.target)) {
    dd.classList.add('hidden');
  }
});

window.toggleOnlineUsersDropdown = toggleOnlineUsersDropdown;
window.closeOnlineUsersDropdown = closeOnlineUsersDropdown;
