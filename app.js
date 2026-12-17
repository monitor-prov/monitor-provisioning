/**
 * KONFIGURASI — Ganti dengan kredensial Anda sebelum upload ke GitHub Pages
 */
const GAS_API_URL = 'https://script.google.com/macros/s/AKfycbyVwDuLlfLSSlq705sNf5e7Q-zyQLxNogJaH4U3kyaJBPHoGyfNcgs8Z-Ejrcg_RIJq/exec';
const SUPABASE_URL = 'https://ohloibtkhmgwhuupexwc.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_AqA03XQByyFZA4d77C6sZg_zzIe04ZO';

const CRM_TYPES = ['CREATE', 'New Install', 'MODIFY', 'MIGRATE', 'DISCONNECT', 'Suspend'];

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const CAT_LABELS = {
  PSB: 'Pasang Baru',
  MO: 'Modifikasi',
  PDA: 'Pindah Alamat',
  DO: 'Cabut / DO',
  LAINNYA: 'Lainnya / Blank',
  ALL: 'Semua Jenis'
};

const SA_LIST = ['SA TEGAL', 'SA BREBES', 'SA PEMALANG', 'SA PEKALONGAN', 'LAINNYA'];
const SA_MAPPING = {
  'SA TEGAL': ['ADW', 'BLU', 'SLW', 'TEG', 'MGN'],
  'SA BREBES': ['BRB', 'BKA', 'BMU', 'KTM', 'TTL'],
  'SA PEMALANG': ['KDW', 'KJE', 'PML', 'RDD', 'CMA'],
  'SA PEKALONGAN': ['PKL', 'BTG', 'SBA', 'BDY']
};

function getOrderSA(order) {
  if (order.service_area) return order.service_area;
  const wz = String(order.workzone || '').trim().toUpperCase();
  for (const [sa, stos] of Object.entries(SA_MAPPING)) {
    if (stos.includes(wz)) return sa;
  }
  return 'LAINNYA';
}

const KENDALA_GROUPS = [
  { group: 'KENDALA PELANGGAN', items: ['BATAL', 'PENDING', 'GANTI PAKET', 'DOUBLE INPUT', 'RNA', 'KENDALA IZIN'] },
  { group: 'KENDALA TEKNIS', items: ['ODP LOS/UNSPEC', 'ODP FULL'] },
  { group: 'KENDALA HOMEPASS', items: ['SALAH TAGGING/HOMEPASS', 'ODP JAUH', 'TIDAK ADA ODP', 'JALUR/TARIKAN'] },
  { group: 'KENDALA LAINYA', items: ['UNHANDLE', 'KENDALA CUACA'] }
];

const KENDALA_OPTGROUPS = KENDALA_GROUPS.map(g => ({ value: g.group, label: g.group }));
const KENDALA_OPTIONS = KENDALA_GROUPS.flatMap(g => g.items.map(item => ({ value: item, text: item, group: g.group })));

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
  'VALSTART': 'OPEN',
  'CONTWORK': 'OPEN',
  'ACTCOMP': 'OPEN'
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

// Resolusi Status Efektif + Sumbernya: Manual > KPRO (STATUS) / XPRO (STATUS_BIMA atau KELOMPOK_STATUS) terbaru > BIMA
function getEffectiveStatusInfo(order) {
  if (order.status_manual) {
    return { status: String(order.status_manual).toUpperCase(), source: 'Manual' };
  }

  const bimaStatus = order.status_mapped || 'OPEN';
  const bimaMs = toTimeMs(order.status_date);

  const xproRaw = String(order.status_xpro || '').toUpperCase();
  const xproKelompok = String(order.xpro_kelompok_status || '').toUpperCase();
  const xproMapped = xproRaw
    ? (FE_STATUS_MAP[xproRaw] || xproRaw)
    : (xproKelompok ? (FE_XPRO_KELOMPOK_MAP[xproKelompok] || '') : '');
  const xproIsPs = xproMapped === 'PS' || xproKelompok === 'PS' || Boolean(order.ps_date_xpro);
  const xproMs = toTimeMs(order.last_updated_xpro || order.ps_date_xpro);

  const kproRaw = String(order.status_kpro || '').toUpperCase();
  const kproMapped = kproRaw ? (FE_STATUS_MAP[kproRaw] || kproRaw) : '';
  const kproIsPs = kproMapped === 'PS' || Boolean(order.ps_date_kpro);
  const kproMs = toTimeMs(order.status_date_kpro || order.ps_date_kpro);

  // Order baru sementara (status_date BIMA belum ada)
  if (!order.status_date) {
    if (kproMapped && kproMs >= xproMs) return { status: kproIsPs ? 'PS' : kproMapped, source: 'KPRO' };
    if (xproMapped) return { status: xproIsPs ? 'PS' : xproMapped, source: 'XPRO' };
  }

  // Jika BIMA sudah PS, pertahankan PS
  if (bimaStatus === 'PS') {
    return { status: 'PS', source: 'BIMA' };
  }

  // Jika KPRO atau XPRO sudah PS sementara BIMA belum PS
  if (kproIsPs && (!xproIsPs || kproMs >= xproMs)) {
    return { status: 'PS', source: 'KPRO' };
  }
  if (xproIsPs) {
    return { status: 'PS', source: 'XPRO' };
  }

  // Jika KPRO (STATUS) atau XPRO (STATUS_BIMA/KELOMPOK_STATUS) punya update lebih baru dari Status Date BIMA
  const xproNewer = xproMapped && xproMs > bimaMs;
  const kproNewer = kproMapped && kproMs > bimaMs;
  if (xproNewer && (!kproNewer || xproMs >= kproMs)) {
    return { status: xproMapped, source: 'XPRO' };
  }
  if (kproNewer) {
    return { status: kproMapped, source: 'KPRO' };
  }

  return { status: bimaStatus, source: 'BIMA' };
}

function getEffectiveStatus(order) {
  return getEffectiveStatusInfo(order).status;
}

// Prioritas Tanggal PS: 1) Manual PS, 2) KPRO COMP_DATE_TESTING_BROADBAND, 3) XPRO TGL_PS, 4) BIMA Status Date
function getEffectivePsDate(order) {
  if (order.ps_date_manual && order.status_manual === 'PS') return order.ps_date_manual;
  if (order.ps_date_kpro) return order.ps_date_kpro;
  if (order.ps_date_xpro) return order.ps_date_xpro;
  if (order.ps_date) return order.ps_date;
  if (getEffectiveStatus(order) === 'PS') {
    return order.status_date || order.last_updated_xpro || order.status_date_kpro || order.ps_date_manual || null;
  }
  return null;
}

function getEffectiveStatusDate(order) {
  const candidates = [order.status_date, order.last_updated_xpro, order.status_date_kpro].filter(Boolean);
  if (!candidates.length) return null;
  candidates.sort((a, b) => toTimeMs(b) - toTimeMs(a));
  return candidates[0];
}

// Klasifikasi Skala Prioritas SLA (5 Bucket: LATE > 3 Hari, LATE > 2 Hari, LATE > 1 Hari, ORDER HI, ORDER H+)
const SLA_BUCKETS = ['LATE > 3 Hari', 'LATE > 2 Hari', 'LATE > 1 Hari', 'ORDER HI', 'ORDER H+'];

function getSlaPriority(order) {
  const baseStr = order.booking_date || order.date_created;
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

// Atensi Khusus: Ada update kendala manual tetapi status BIMA belum WORKFAIL (belum lurus di sistem)
function needsWorkfailAttention(order) {
  const effStatus = getEffectiveStatus(order);
  const hasManualKendala = Boolean(order.kendala_sub || order.detail_kendala_manual);
  const isSystemWorkfail =
    String(order.raw_status || '').toUpperCase() === 'WORKFAIL' ||
    String(order.status_xpro || '').toUpperCase() === 'WORKFAIL' ||
    String(order.status_kpro || '').toUpperCase() === 'WORKFAIL' ||
    effStatus === 'KENDALA';
  const isClosed = effStatus === 'PS' || effStatus === 'CANCELED';
  return hasManualKendala && !isSystemWorkfail && !isClosed;
}

const sbClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentSession = null;
let currentUserRole = 'viewer';
let realtimeChannel = null;

let allOrders = [];
let allTeknisi = [];
let selectedDateRange = [];
let periodeInitialized = false;
let ovPeriodeInitialized = false;

let currentCategory = 'PSB';
let currentPage = 1;
const PAGE_SIZE = 50;
let activeEditSC = null;
let parsedUpload = null;
let isUploading = false;
let suppressFilterEvents = false;
let realtimeDebounceTimer = null;

// Main Filters (All Multi-Select) + Overview Independent Filters + Drawer Selects
let filterAtensiOnly = false;
let tsDateField, tsYear, tsMonth, tsSA, tsWz, tsStatus, tsSlaPriority, tsKendalaFilter, tsProduct;
let tsOvYear, tsOvMonth;
let tsEditStatusManual, tsEditCrm, tsEditTeknisi, tsEditKendalaSub;
let fpDateRange = null, fpPsDateManual = null;
let chartSaBar = null, chartStatusDonut = null, chartErrorCodePareto = null, chartSubErrorPareto = null;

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
  initDateRangePicker();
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

// ==================== LIGHT / DARK THEME TOGGLE ====================
function initTheme() {
  const saved = localStorage.getItem('orderadmin_theme') || 'light';
  applyTheme(saved);
}

function toggleTheme() {
  const isDark = document.documentElement.classList.contains('dark');
  const next = isDark ? 'light' : 'dark';
  localStorage.setItem('orderadmin_theme', next);
  applyTheme(next);
  if (!document.getElementById('viewOverview').classList.contains('hidden')) {
    renderOverviewAnalytics();
  }
}

function applyTheme(mode) {
  const html = document.documentElement;
  html.classList.toggle('dark', mode === 'dark');
  html.classList.toggle('light', mode === 'light');
  document.querySelectorAll('.theme-icon').forEach(ic => {
    ic.className = mode === 'dark' ? 'theme-icon fa-solid fa-sun text-xs text-[#ffae1f]' : 'theme-icon fa-solid fa-moon text-xs';
  });
}

function isDarkMode() {
  return document.documentElement.classList.contains('dark');
}

// ==================== SIDEBAR EXPAND / COLLAPSE ====================
function toggleSidebarCollapse() {
  const sb = document.getElementById('sidebar');
  const isCollapsed = sb.classList.toggle('sidebar-collapsed');
  localStorage.setItem('sidebar_collapsed', isCollapsed ? '1' : '0');
}

function restoreSidebarState() {
  if (localStorage.getItem('sidebar_collapsed') === '1') {
    document.getElementById('sidebar')?.classList.add('sidebar-collapsed');
  }
}

function toggleMobileSidebar(show) {
  const sb = document.getElementById('sidebar');
  const bd = document.getElementById('mobileSidebarBackdrop');
  sb.classList.toggle('-translate-x-full', !show);
  bd.classList.toggle('hidden', !show);
}


// ==================== SAFE DROPDOWN SYNC & FILTER PRESERVATION ====================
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

    if (changed && !ts.isOpen) {
      ts.refreshOptions(false);
    }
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
    statuses: tsStatus ? [...(Array.isArray(tsStatus.getValue()) ? tsStatus.getValue() : [])] : [],
    slas: tsSlaPriority ? [...(Array.isArray(tsSlaPriority.getValue()) ? tsSlaPriority.getValue() : [])] : [],
    kendalas: tsKendalaFilter ? [...(Array.isArray(tsKendalaFilter.getValue()) ? tsKendalaFilter.getValue() : [])] : [],
    products: tsProduct ? [...(Array.isArray(tsProduct.getValue()) ? tsProduct.getValue() : [])] : [],
    search: document.getElementById('searchInput')?.value || '',
    atensi: filterAtensiOnly,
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
    if (tsStatus) tsStatus.setValue(snap.statuses, true);
    if (tsSlaPriority) tsSlaPriority.setValue(snap.slas, true);
    if (tsKendalaFilter) tsKendalaFilter.setValue(snap.kendalas, true);
    if (tsProduct) tsProduct.setValue(snap.products, true);

    selectedDateRange = snap.dateRange;
    if (fpDateRange && snap.dateRange.length > 0) {
      fpDateRange.setDate(snap.dateRange, false);
    }
    const clearBtn = document.getElementById('btnClearDateRange');
    if (clearBtn) clearBtn.classList.toggle('hidden', snap.dateRange.length === 0);

    const searchEl = document.getElementById('searchInput');
    if (searchEl) searchEl.value = snap.search;

    filterAtensiOnly = snap.atensi;
    currentCategory = snap.category;
    currentPage = snap.page;
  } finally {
    suppressFilterEvents = prevSuppress;
  }
}

// ==================== MULTI-SELECT FILTERS & FLATPICKR ====================
function initDateRangePicker() {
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
}

function clearDateRange() {
  if (fpDateRange) fpDateRange.clear();
  selectedDateRange = [];
  document.getElementById('btnClearDateRange').classList.add('hidden');
  onFilterChanged();
}

function toggleAtensiFilter() {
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
  const btn = document.getElementById('btnToggleAtensi');
  if (btn) {
    btn.className = 'px-3 py-1.5 rounded-lg border border-[#fa896b]/40 bg-[#fa896b]/10 text-[#fa896b] hover:bg-[#fa896b] hover:text-white font-semibold text-[11px] flex items-center gap-1.5 transition';
  }
  if (tsDateField) tsDateField.setValue('any', true);
  [tsYear, tsMonth, tsSA, tsWz, tsStatus, tsSlaPriority, tsKendalaFilter, tsProduct].forEach(ts => ts && ts.clear(true));
  if (fpDateRange) fpDateRange.clear();
  selectedDateRange = [];
  document.getElementById('btnClearDateRange').classList.add('hidden');
  document.getElementById('searchInput').value = '';
  onFilterChanged();
}

function onFilterChanged() {
  if (suppressFilterEvents) return;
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
      closeUploadModal();
      toggleMobileSidebar(false);
    }
  });
}

function initTomSelects() {
  const multiCfg = { plugins: ['remove_button'] };

  // Acuan Tanggal Periode
  tsDateField = new TomSelect('#filterDateField', {
    options: [
      { value: 'any', text: 'Semua Tanggal' },
      { value: 'status_date', text: 'Status Date' },
      { value: 'date_created', text: 'Date Created' },
      { value: 'ps_date', text: 'Tanggal PS' }
    ],
    items: ['any'],
    allowEmptyOption: false,
    onChange: () => onFilterChanged()
  });

  // Main Monitoring Filters (All Multi-Select)
  tsYear = new TomSelect('#filterYear', { ...multiCfg, options: [], placeholder: 'Tahun', onChange: () => onFilterChanged() });
  tsMonth = new TomSelect('#filterMonth', {
    ...multiCfg, options: MONTH_NAMES.map((m, i) => ({ value: String(i + 1), text: m })),
    placeholder: 'Bulan', onChange: () => onFilterChanged()
  });
  tsSA = new TomSelect('#filterSA', {
    ...multiCfg, options: SA_LIST.map(sa => ({ value: sa, text: sa })),
    placeholder: 'Service Area', onChange: () => onFilterChanged()
  });
  tsWz = new TomSelect('#filterWz', {
    ...multiCfg, options: [], placeholder: 'Workzone',
    onChange: () => { if (suppressFilterEvents) return; currentPage = 1; updateSummaryAndTabCounts(); renderTable(); }
  });
  tsStatus = new TomSelect('#filterStatus', {
    ...multiCfg, options: ['OPEN', 'PS', 'KENDALA', 'BELUM PI', 'CANCELED'].map(v => ({ value: v, text: v })),
    placeholder: 'Status', onChange: () => { if (suppressFilterEvents) return; currentPage = 1; renderTable(); }
  });
  tsSlaPriority = new TomSelect('#filterSlaPriority', {
    ...multiCfg, options: SLA_BUCKETS.map(v => ({ value: v, text: v })),
    placeholder: 'SLA', onChange: () => { if (suppressFilterEvents) return; currentPage = 1; renderTable(); }
  });
  tsKendalaFilter = new TomSelect('#filterKendala', {
    ...multiCfg, options: KENDALA_OPTIONS, optgroups: KENDALA_OPTGROUPS, optgroupField: 'group',
    placeholder: 'Sub-Kendala', onChange: () => { if (suppressFilterEvents) return; currentPage = 1; renderTable(); }
  });
  tsProduct = new TomSelect('#filterProduct', {
    ...multiCfg, options: [], placeholder: 'Produk',
    onChange: () => { if (suppressFilterEvents) return; currentPage = 1; updateSummaryAndTabCounts(); renderTable(); }
  });

  // Independent Overview Period Filters
  tsOvYear = new TomSelect('#ovFilterYear', {
    options: [], placeholder: 'Tahun',
    onChange: () => renderOverviewAnalytics()
  });
  tsOvMonth = new TomSelect('#ovFilterMonth', {
    options: MONTH_NAMES.map((m, i) => ({ value: String(i + 1), text: m })),
    placeholder: 'Bulan',
    onChange: () => renderOverviewAnalytics()
  });

  // Edit Drawer Selects
  tsEditStatusManual = new TomSelect('#editStatusManual', {
    options: [
      { value: '', text: 'Ikuti Sistem' },
      { value: 'PS', text: 'PS' },
      { value: 'OPEN', text: 'OPEN' },
      { value: 'KENDALA', text: 'KENDALA' },
      { value: 'CANCELED', text: 'CANCELED' }
    ],
    items: [''],
    allowEmptyOption: true,
    onChange: (val) => syncManualPsDateVisibility(val, true)
  });
  tsEditCrm = new TomSelect('#editCrmType', {
    options: CRM_TYPES.map(v => ({ value: v, text: v })),
    allowEmptyOption: true, placeholder: 'Pilih Order Type'
  });
  tsEditTeknisi = new TomSelect('#editTeknisi', { options: [], allowEmptyOption: true, placeholder: 'Pilih Teknisi' });
  tsEditKendalaSub = new TomSelect('#editKendalaSub', {
    options: KENDALA_OPTIONS, optgroups: KENDALA_OPTGROUPS, optgroupField: 'group',
    allowEmptyOption: true, placeholder: 'Pilih Kendala',
    onChange: (val) => updateKendalaCatBadge(val)
  });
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

// ==================== API HELPERS (JWT PROTECTED + TIMEOUT) ====================
async function gasGet(action, timeoutMs = 30000) {
  const token = currentSession?.access_token || '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(
      `${GAS_API_URL}?action=${encodeURIComponent(action)}&token=${encodeURIComponent(token)}`,
      { signal: controller.signal }
    );
    const data = await res.json();
    if (data.status !== 'ok') {
      if (String(data.message).includes('UNAUTHORIZED')) handleLogout();
      throw new Error(data.message);
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('Timeout memuat data (>30 detik). Klik tombol Refresh.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function gasPost(payloadObj, timeoutMs = 45000) {
  const token = currentSession?.access_token || '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(GAS_API_URL, {
      method: 'POST',
      signal: controller.signal,
      body: JSON.stringify(Object.assign({}, payloadObj, { token }))
    });
    const data = await res.json();
    if (data.status !== 'ok') {
      if (String(data.message).includes('UNAUTHORIZED')) handleLogout();
      throw new Error(data.message);
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('Request timeout (>45 detik). Coba ulangi upload.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function loadInitialData(options = {}) {
  const preserveView = options.preserveView !== false && periodeInitialized;
  const snap = preserveView ? snapshotFilters() : null;
  try {
    const data = await gasGet('dashboard');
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
    refreshDropdownOptions();
    if (snap) restoreFilters(snap);
    updateSummaryAndTabCounts();
    renderTable();
    renderTeknisiTable();
    if (!document.getElementById('viewOverview').classList.contains('hidden')) {
      renderOverviewAnalytics();
    }
  } catch (err) {
    Swal.fire('Gagal Memuat Data', err.message, 'error');
  }
}

function scheduleRealtimeRefresh() {
  if (isUploading) return;
  clearTimeout(realtimeDebounceTimer);
  realtimeDebounceTimer = setTimeout(() => loadInitialData({ preserveView: true }), 1500);
}

function initSupabaseRealtime() {
  if (realtimeChannel) return;
  realtimeChannel = sbClient.channel('sa-tegal-auth-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleRealtimeRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'master_teknisi' }, scheduleRealtimeRefresh)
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
      const d = new Date(o.date_created || o.booking_date);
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

  const prods = [...new Set(allOrders.map(o => o.product_name).filter(Boolean))].sort();
  syncTomSelectOptionsSafe(tsProduct, prods.map(p => ({ value: p, text: p })), true);

  const tekOpts = allTeknisi.filter(t => t.is_active).map(t => ({
    value: t.id,
    text: `${t.nama}${t.nik ? ' (' + t.nik + ')' : ''}`
  }));
  syncTomSelectOptionsSafe(tsEditTeknisi, tekOpts, true);
}

// ==================== SUMMARY BARU (STRICT HARI INI + PS 4 ITEM) ====================
function getOrderCandidateDates(order) {
  const mode = tsDateField ? (tsDateField.getValue() || 'any') : 'any';
  const effStDate = getEffectiveStatusDate(order);
  const rawList = [];
  if (mode === 'status_date') {
    if (effStDate) rawList.push(effStDate);
  } else if (mode === 'date_created') {
    if (order.date_created) rawList.push(order.date_created);
  } else if (mode === 'ps_date') {
    const ps = getEffectivePsDate(order);
    if (ps) rawList.push(ps);
  } else {
    if (effStDate) rawList.push(effStDate);
    if (order.date_created) rawList.push(order.date_created);
    const ps = getEffectivePsDate(order);
    if (ps) rawList.push(ps);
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

  // Prioritas 1: Pilihan Tanggal / Rentang Tanggal Flatpickr (mendukung 1 tanggal maupun 2 tanggal)
  if (hasRange) {
    const start = new Date(selectedDateRange[0]);
    start.setHours(0, 0, 0, 0);
    const end = new Date(selectedDateRange[selectedDateRange.length === 2 ? 1 : 0]);
    end.setHours(23, 59, 59, 999);
    return dates.some(d => d >= start && d <= end);
  }

  // Prioritas 2: Filter Multi-Select Tahun & Bulan
  return dates.some(d => {
    const okY = yrs.length === 0 || yrs.includes(String(d.getFullYear()));
    const okM = mos.length === 0 || mos.includes(String(d.getMonth() + 1));
    return okY && okM;
  });
}

function updateSummaryAndTabCounts() {
  const selectedSAs = tsSA ? tsSA.getValue() : [];
  const selectedWzs = tsWz ? tsWz.getValue() : [];
  const selectedProds = tsProduct ? tsProduct.getValue() : [];

  // 1. Tab Counter
  const counts = { PSB: 0, MO: 0, PDA: 0, DO: 0, LAINNYA: 0 };
  let tabTotal = 0;

  allOrders.forEach(o => {
    if (!matchesPeriode(o)) return;
    if (selectedSAs.length > 0 && !selectedSAs.includes(getOrderSA(o))) return;
    if (selectedWzs.length > 0 && !selectedWzs.includes(o.workzone)) return;
    if (selectedProds.length > 0 && !selectedProds.includes(o.product_name)) return;
    counts[o.order_category] = (counts[o.order_category] || 0) + 1;
    tabTotal++;
  });

  Object.keys(counts).forEach(k => {
    const el = document.getElementById('cnt' + k);
    if (el) el.textContent = counts[k];
  });
  const elAll = document.getElementById('cntALL');
  if (elAll) elAll.textContent = tabTotal;

  // 2. Summary Baru:
  //    - OPEN: Bulan berjalan & mengikuti Tab Jenis Pekerjaan aktif
  //    - PS: STRICT HARI INI SAJA (misal tgl 17 saja), breakdown 4 item: INDIHOME, HSI, PDA, MODIFIKASI
  //    - KENDALA: STRICT HARI INI SAJA & mengikuti Tab Jenis Pekerjaan aktif + sub-kendala
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();
  const todayYMD = getTodayYMD();

  let openBulanBerjalan = 0;
  let psIndihome = 0, psHsi = 0, psPda = 0, psMo = 0;
  let kendalaHariIni = 0;
  let atensiCount = 0;
  let cLate3 = 0, cLate2 = 0, cLate1 = 0, cHI = 0, cHPlus = 0;
  const subKendalaTodayMap = {};

  allOrders.forEach(o => {
    if (selectedSAs.length > 0 && !selectedSAs.includes(getOrderSA(o))) return;
    if (selectedWzs.length > 0 && !selectedWzs.includes(o.workzone)) return;
    if (selectedProds.length > 0 && !selectedProds.includes(o.product_name)) return;

    const effStatus = getEffectiveStatus(o);
    const psYMD = isoToLocalYMD(getEffectivePsDate(o));
    const statusYMD = isoToLocalYMD(getEffectiveStatusDate(o));

    // PS Hari Berjalan (Strict Hari Ini — Manual PS / KPRO COMP_DATE_TESTING_BROADBAND / XPRO TGL_PS / BIMA Status Date)
    if (effStatus === 'PS' && psYMD === todayYMD) {
      const prod = String(o.product_name || '').toUpperCase();
      const sc = String(o.sc_normalized || '').toUpperCase();
      if (o.order_category === 'PDA') {
        psPda++;
      } else if (o.order_category === 'MO') {
        psMo++;
      } else if (prod === 'HSI' || sc.startsWith('SC')) {
        psHsi++;
      } else if (prod === 'INDIHOME' || /^(AO|DO)/.test(sc)) {
        psIndihome++;
      }
    }

    // OPEN & KENDALA mengikuti Tab Jenis Pekerjaan aktif
    if (currentCategory !== 'ALL' && o.order_category !== currentCategory) return;

    const createdDate = new Date(o.date_created || o.booking_date);
    const isCurrentMonth = !isNaN(createdDate) && createdDate.getFullYear() === curYear && createdDate.getMonth() === curMonth;

    if (effStatus === 'OPEN' && isCurrentMonth) {
      openBulanBerjalan++;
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

    const updYMD = isoToLocalYMD(o.updated_at);
    const isKendalaToday = (statusYMD === todayYMD) || (needsWorkfailAttention(o) && updYMD === todayYMD);
    if ((effStatus === 'KENDALA' || (o.kendala_sub && effStatus !== 'PS' && effStatus !== 'CANCELED')) && isKendalaToday) {
      kendalaHariIni++;
      const subLabel = o.kpro_suberror_code || o.xpro_suberror || o.kendala_sub || 'BELUM DIISI';
      subKendalaTodayMap[subLabel] = (subKendalaTodayMap[subLabel] || 0) + 1;
    }
  });

  const elAtensi = document.getElementById('atensiCountBadge');
  if (elAtensi) elAtensi.textContent = atensiCount;
  const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  setTxt('cntLate3', cLate3);
  setTxt('cntLate2', cLate2);
  setTxt('cntLate1', cLate1);
  setTxt('cntHI', cHI);
  setTxt('cntHPlus', cHPlus);

  const activeCatName = CAT_LABELS[currentCategory] || currentCategory;
  document.getElementById('sumOpenMonth').textContent = openBulanBerjalan;
  document.getElementById('sumOpenMeta').textContent = `${activeCatName} • ${MONTH_NAMES[curMonth]} ${curYear}`;

  document.getElementById('psIndihomeToday').textContent = psIndihome;
  document.getElementById('psHsiToday').textContent = psHsi;
  document.getElementById('psPdaToday').textContent = psPda;
  document.getElementById('psMoToday').textContent = psMo;
  document.getElementById('sumPsTodayTotal').textContent = psIndihome + psHsi + psPda + psMo;

  document.getElementById('sumKendalaToday').textContent = kendalaHariIni;
  document.getElementById('sumKendalaMeta').textContent = activeCatName;

  const subContainer = document.getElementById('sumSubKendalaList');
  const sortedSubs = Object.entries(subKendalaTodayMap).sort((a, b) => b[1] - a[1]);
  if (sortedSubs.length === 0) {
    subContainer.innerHTML = `<span class="text-[11px] ta-text-muted">—</span>`;
  } else {
    subContainer.innerHTML = sortedSubs.map(([sub, cnt]) => `
      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold ta-card text-[#d98a00]">
        <span>${sub}</span>
        <span class="px-1.5 rounded bg-[#ffae1f]/20 font-mono text-[10px] ta-text-strong">${cnt}</span>
      </span>
    `).join('');
  }
}

// ==================== ANALYTICS OVERVIEW (INDEPENDENT PERIOD + MTD 1..H-1 KPRO INDIHOME) ====================
function isKproIndihome(order) {
  const prod = String(order.product_name || '').toUpperCase();
  const sc = String(order.sc_normalized || '').toUpperCase();
  return prod === 'INDIHOME' || /^(AO|MO|DO|PDA)/.test(sc);
}

function renderOverviewAnalytics() {
  if (typeof ApexCharts === 'undefined') return;

  const now = new Date();
  const selYear = Number(tsOvYear?.getValue() || now.getFullYear());
  const selMonth = Number(tsOvMonth?.getValue() || (now.getMonth() + 1)); // 1..12

  const isCurrentMonthYear = (selYear === now.getFullYear() && selMonth === (now.getMonth() + 1));
  const lastDayOfSelMonth = new Date(selYear, selMonth, 0).getDate();
  // Jika bulan berjalan: ambil tanggal 1 s/d H-1 (kemarin). Jika tgl 1, fallback ke tgl 1.
  const endDay = isCurrentMonthYear ? Math.max(1, now.getDate() - 1) : lastDayOfSelMonth;

  const startDate = new Date(selYear, selMonth - 1, 1, 0, 0, 0, 0);
  const endDate = new Date(selYear, selMonth - 1, endDay, 23, 59, 59, 999);

  const lbl = document.getElementById('analyticsPeriodLabel');
  if (lbl) {
    lbl.textContent = `1 – ${endDay} ${MONTH_NAMES[selMonth - 1]} ${selYear}` + (isCurrentMonthYear ? ' (MTD H-1)' : ' (Full Bulan)');
  }

  const ovOrders = allOrders.filter(o => {
    if (!isKproIndihome(o)) return false;
    const baseStr = (getEffectiveStatus(o) === 'PS' && getEffectivePsDate(o))
      ? getEffectivePsDate(o)
      : (o.date_created || getEffectiveStatusDate(o) || o.updated_at);
    if (!baseStr) return false;
    const d = new Date(baseStr);
    return !isNaN(d) && d >= startDate && d <= endDate;
  });

  const psTotal = ovOrders.filter(o => getEffectiveStatus(o) === 'PS').length;
  const kendalaTotal = ovOrders.filter(o => getEffectiveStatus(o) === 'KENDALA' || o.kpro_error_code).length;

  document.getElementById('ovTotalBadge').textContent = ovOrders.length;
  document.getElementById('ovPsBadge').textContent = psTotal;
  document.getElementById('ovKendalaBadge').textContent = kendalaTotal;

  const dark = isDarkMode();
  const gridColor = dark ? '#2d384e' : '#e5eaef';
  const foreColor = dark ? '#94a3b8' : '#5a6a85';
  const donutStroke = dark ? '#1f2737' : '#ffffff';

  const baseChart = {
    fontFamily: 'Plus Jakarta Sans, sans-serif',
    foreColor: foreColor,
    toolbar: { show: false }
  };

  try {
    // 1. Per Service Area Bar Chart
    const saNames = ['SA TEGAL', 'SA BREBES', 'SA PEMALANG', 'SA PEKALONGAN'];
    const psData = saNames.map(sa => ovOrders.filter(o => getOrderSA(o) === sa && getEffectiveStatus(o) === 'PS').length);
    const openData = saNames.map(sa => ovOrders.filter(o => getOrderSA(o) === sa && getEffectiveStatus(o) === 'OPEN').length);
    const kendalaData = saNames.map(sa => ovOrders.filter(o => getOrderSA(o) === sa && getEffectiveStatus(o) === 'KENDALA').length);

    if (chartSaBar) { chartSaBar.destroy(); chartSaBar = null; }
    chartSaBar = new ApexCharts(document.querySelector('#chartSaBar'), {
      chart: { ...baseChart, type: 'bar', height: 310 },
      theme: { mode: dark ? 'dark' : 'light' },
      series: [
        { name: 'PS', data: psData },
        { name: 'Open', data: openData },
        { name: 'Kendala', data: kendalaData }
      ],
      colors: ['#13deb9', '#5d87ff', '#ffae1f'],
      plotOptions: { bar: { borderRadius: 5, columnWidth: '48%' } },
      dataLabels: { enabled: false },
      xaxis: { categories: saNames, axisBorder: { color: gridColor }, axisTicks: { color: gridColor } },
      grid: { borderColor: gridColor, strokeDashArray: 4 },
      legend: { position: 'top', horizontalAlign: 'right' },
      noData: { text: 'Tidak ada data KPRO INDIHOME pada periode ini', style: { color: foreColor } }
    });
    chartSaBar.render();

    // 2. Status Breakup Donut
    const statusLabels = ['PS', 'OPEN', 'KENDALA', 'BELUM PI', 'CANCELED'];
    const statusSeries = statusLabels.map(st => ovOrders.filter(o => getEffectiveStatus(o) === st).length);

    if (chartStatusDonut) { chartStatusDonut.destroy(); chartStatusDonut = null; }
    chartStatusDonut = new ApexCharts(document.querySelector('#chartStatusDonut'), {
      chart: { ...baseChart, type: 'donut', height: 300 },
      theme: { mode: dark ? 'dark' : 'light' },
      series: statusSeries,
      labels: statusLabels,
      colors: ['#13deb9', '#5d87ff', '#ffae1f', '#a855f7', '#94a3b8'],
      stroke: { colors: [donutStroke] },
      plotOptions: { pie: { donut: { size: '70%' } } },
      dataLabels: { enabled: false },
      legend: { position: 'bottom', fontSize: '11px' },
      noData: { text: 'Tidak ada data pada periode ini', style: { color: foreColor } }
    });
    chartStatusDonut.render();

    // 3. Pareto ERRORCODE_AKHIR & SUBERRORCODE_AKHIR (Tanpa Engineer Memo)
    const errCounts = {};
    const subErrCounts = {};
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
      noData: { text: 'Belum ada ERRORCODE_AKHIR pada periode ini', style: { color: foreColor } }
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
      noData: { text: 'Belum ada SUBERRORCODE_AKHIR pada periode ini', style: { color: foreColor } }
    });
    chartSubErrorPareto.render();
  } catch (err) {
    console.error('Chart render error:', err);
  }
}

// ==================== FORMATTERS & RENDER TABEL ====================
function formatSLA(order) {
  const effSt = getEffectiveStatus(order); const isDone = effSt === 'PS' || effSt === 'CANCELED';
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
  const subTxt = diffDays > 0
    ? `Telat ${diffDays} hari`
    : (diffDays === 0 ? 'Target Hari Ini' : `Jadwal H+${Math.abs(diffDays)}`);

  return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] border ${styles[bucket]} whitespace-nowrap">${bucket}</span>
          <div class="text-[10px] ta-text-muted mt-0.5 tabular-nums">${subTxt}</div>`;
}

function statusBadge(st) {
  const map = {
    'PS': { bg: 'bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30', dot: 'bg-[#13deb9]' },
    'OPEN': { bg: 'bg-[#5d87ff]/15 text-[#5d87ff] border-[#5d87ff]/30', dot: 'bg-[#5d87ff]' },
    'KENDALA': { bg: 'bg-[#ffae1f]/15 text-[#d98a00] border-[#ffae1f]/30', dot: 'bg-[#ffae1f]' },
    'BELUM PI': { bg: 'bg-purple-500/15 text-purple-500 border-purple-500/30', dot: 'bg-purple-500' },
    'CANCELED': { bg: 'bg-slate-500/15 text-slate-500 border-slate-500/30', dot: 'bg-slate-400' }
  };
  const style = map[st] || { bg: 'bg-slate-500/15 text-slate-500 border-slate-500/30', dot: 'bg-slate-400' };
  return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${style.bg}">
    <span class="w-1.5 h-1.5 rounded-full ${style.dot}"></span>${st}
  </span>`;
}

function fmtDate(iso) {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function setCategory(cat) {
  currentCategory = cat;
  currentPage = 1;
  document.querySelectorAll('.cat-tab').forEach(btn => {
    const active = btn.dataset.cat === cat;
    btn.className = active
      ? 'cat-tab px-3 py-1.5 rounded-md text-xs font-semibold bg-[#5d87ff] text-white transition'
      : 'cat-tab px-3 py-1.5 rounded-md text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition';
  });
  updateSummaryAndTabCounts();
  renderTable();
}

function getFilteredOrders() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const sas = tsSA ? tsSA.getValue() : [];
  const wzs = tsWz ? tsWz.getValue() : [];
  const sts = tsStatus ? tsStatus.getValue() : [];
  const slas = tsSlaPriority ? tsSlaPriority.getValue() : [];
  const kds = tsKendalaFilter ? tsKendalaFilter.getValue() : [];
  const prs = tsProduct ? tsProduct.getValue() : [];

  return allOrders.filter(o => {
    const sa = getOrderSA(o);
    if (filterAtensiOnly && !needsWorkfailAttention(o)) return false;
    if (!matchesPeriode(o)) return false;
    if (currentCategory !== 'ALL' && o.order_category !== currentCategory) return false;
    if (sas.length > 0 && !sas.includes(sa)) return false;
    if (wzs.length > 0 && !wzs.includes(o.workzone)) return false;
    if (sts.length > 0 && !sts.includes(getEffectiveStatus(o))) return false;
    if (slas.length > 0) {
      const { bucket } = getSlaPriority(o);
      if (!slas.includes(bucket)) return false;
    }
    if (kds.length > 0 && !kds.includes(o.kendala_sub)) return false;
    if (prs.length > 0 && !prs.includes(o.product_name)) return false;
    if (q) {
      const hay = [
        o.sc_normalized, o.secondary_ref, o.service_no, o.customer_name,
        o.odp_display, o.teknisi_nama, o.kendala_sub, o.kendala_kategori, sa,
        ...(o.workorders || []).map(w => w.wo_number + ' ' + w.description)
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
      const woSummary = wos.length > 1
        ? `<button type="button" onclick="toggleWoList('${o.sc_normalized}')" class="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded tile-blue text-[10px] font-semibold text-[#5d87ff] transition">
             <i class="fa-solid fa-chevron-down text-[8px]"></i> ${wos.length} Workorders
           </button>
           <div id="wo-${o.sc_normalized}" class="hidden mt-1.5 space-y-1 pl-2 border-l-2 ta-border">
             ${wos.map(w => `<div class="text-[11px]"><span class="font-mono font-medium ta-text-strong">${w.wo_number}</span> <span class="ta-text-muted">• ${w.description}</span></div>`).join('')}
           </div>`
        : (wos[0] ? `<div class="text-[11px] ta-text-muted mt-0.5"><span class="font-mono ta-text-strong">${wos[0].wo_number}</span> • ${wos[0].description}</div>` : '');

      const secondaryTag = o.secondary_ref
        ? `<div class="text-[10px] font-mono text-[#d98a00] tile-amber px-1.5 py-0.5 rounded inline-block mt-1">Ref: ${o.secondary_ref}</div>`
        : '';

      const isAtensi = needsWorkfailAttention(o);
      const atensiBadge = isAtensi
        ? `<div class="mb-1">
             <span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fa896b]/15 text-[#fa896b] border border-[#fa896b]/40">
               <i class="fa-solid fa-triangle-exclamation text-[9px]"></i> Belum WORKFAIL
             </span>
           </div>` : '';

      const stInfo = getEffectiveStatusInfo(o);
      const effStDate = getEffectiveStatusDate(o);
      const srcPill = stInfo.source !== 'BIMA'
        ? `<span class="ml-1 px-1.5 py-0.2 rounded text-[9px] font-semibold ta-subtle border ta-text-muted">${stInfo.source}</span>`
        : '';

      const kproErrChip = o.kpro_suberror_code
        ? `<div class="mb-1">
             <span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold tile-blue text-[#5d87ff]">KPRO: ${o.kpro_suberror_code}</span>
             <span class="text-[9px] ta-text-muted ml-1">${o.kpro_error_code || ''}</span>
           </div>` : '';

      const xproErrChip = !o.kpro_suberror_code && o.xpro_suberror
        ? `<div class="mb-1">
             <span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold tile-cyan text-[#0e88c2]">XPRO: ${o.xpro_suberror}</span>
           </div>` : '';

      const kendalaChip = atensiBadge + kproErrChip + xproErrChip + (o.kendala_sub
        ? `<div class="mb-1">
             <span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold tile-amber text-[#d98a00]">${o.kendala_sub}</span>
             <span class="text-[9px] ta-text-muted ml-1">${o.kendala_kategori || ''}</span>
           </div>` : '');

      const previewTxt = o.engineer_memo_short || o.xpro_memo || o.xpro_comment || '';
      const memoPreview = previewTxt
        ? `<div class="text-[10px] ta-text-muted mt-1 truncate max-w-[195px]" title="${previewTxt.replace(/"/g, '&quot;')}">
             <i class="fa-regular fa-note-sticky mr-0.5 text-[#5d87ff]"></i> ${previewTxt}
           </div>` : '';

      return `<tr class="ta-row align-top transition-colors">
        <td class="py-3 px-3 text-center ta-text-muted font-mono tabular-nums">${start + idx + 1}</td>
        <td class="py-3 px-3">
          <div class="font-mono font-semibold ta-text-strong">${o.sc_normalized}</div>
          ${secondaryTag}
          ${woSummary}
        </td>
        <td class="py-3 px-3">
          <div class="font-semibold ta-text-strong">${o.workzone || '-'}</div>
          <div class="text-[10px] font-medium ta-text-muted mt-0.5">${getOrderSA(o)}</div>
        </td>
        <td class="py-3 px-3 font-mono text-[11px] ta-text-strong">${o.odp_display || '<span class="ta-text-muted opacity-50">-</span>'}</td>
        <td class="py-3 px-3 font-mono text-[11px] ta-text-muted tabular-nums">${o.service_no || '-'}</td>
        <td class="py-3 px-3">
          <div class="flex items-center flex-wrap gap-y-1">${statusBadge(stInfo.status)}${srcPill}</div>
          ${stInfo.status === 'PS' && getEffectivePsDate(o)
            ? `<div class="text-[10px] ta-text-muted font-mono mt-1 tabular-nums">PS: ${fmtDate(getEffectivePsDate(o))}</div>`
            : (effStDate ? `<div class="text-[10px] ta-text-muted font-mono mt-1 tabular-nums">St: ${fmtDate(effStDate)}</div>` : '')}
        </td>
        <td class="py-3 px-3">
          <div class="font-semibold ta-text-strong">${o.product_name || '-'}</div>
          <div class="text-[11px] ta-text-muted truncate max-w-[160px]" title="${o.package_name || ''}">${o.package_name || '-'}</div>
        </td>
        <td class="py-3 px-3 text-[11px] tabular-nums">
          <div class="ta-text-muted">Cr: <span class="ta-text-strong">${fmtDate(o.date_created)}</span></div>
          <div class="ta-text-muted">Bk: <span class="text-[#5d87ff] font-medium">${fmtDate(o.booking_date)}</span></div>
        </td>
        <td class="py-3 px-3">${formatSLA(o)}</td>
        <td class="py-3 px-3 font-medium ta-text-strong">${o.teknisi_nama || '<span class="ta-text-muted opacity-60 font-normal">Unassigned</span>'}</td>
        <td class="py-3 px-3">
          ${kendalaChip}
          ${o.keterangan_manual ? `<div class="ta-text-strong font-medium">${o.keterangan_manual}</div>` : ''}
          ${o.detail_kendala_manual ? `<div class="text-[11px] text-[#fa896b] mt-0.5">${o.detail_kendala_manual}</div>` : ''}
          ${!kendalaChip && !o.keterangan_manual && !o.detail_kendala_manual ? '<span class="ta-text-muted opacity-50">-</span>' : ''}
          ${memoPreview}
        </td>
        <td class="py-3 px-3 text-center">
          <button type="button" onclick="openEditDrawer('${o.sc_normalized}')" class="w-7 h-7 rounded-md border ta-border ta-subtle hover:bg-[#5d87ff] hover:border-[#5d87ff] ta-text-muted hover:text-white inline-flex items-center justify-center transition" title="Detail / Edit Manual">
            <i class="fa-solid ${currentUserRole === 'admin' ? 'fa-pen text-[10px]' : 'fa-eye text-[10px]'}"></i>
          </button>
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
  if (o.kpro_error_code) notes.push(`<div><span class="font-semibold ta-text-strong">KPRO Error:</span> ${o.kpro_error_code} / ${o.kpro_suberror_code || '-'}</div>`);
  if (o.engineer_memo_full) notes.push(`<div><span class="font-semibold ta-text-strong">Engineer Memo:</span> ${o.engineer_memo_full}</div>`);
  if (o.xpro_kelompok_status || o.status_xpro) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Status:</span> ${o.xpro_kelompok_status || '-'} / ${o.status_xpro || '-'}</div>`);
  if (o.xpro_suberror) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Sub-Error:</span> ${o.xpro_suberror}</div>`);
  if (o.xpro_memo) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Memo:</span> ${o.xpro_memo}</div>`);
  if (o.xpro_comment) notes.push(`<div><span class="font-semibold ta-text-strong">XPRO Comment:</span> ${o.xpro_comment}</div>`);
  notesBox.innerHTML = notes.join('');
  notesBox.classList.toggle('hidden', notes.length === 0);

  const curManualSt = o.status_manual || '';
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
  tsEditTeknisi.setValue(o.teknisi_id || '');
  tsEditKendalaSub.setValue(o.kendala_sub || '');
  updateKendalaCatBadge(o.kendala_sub || '');
  document.getElementById('editKeterangan').value = o.keterangan_manual || '';
  document.getElementById('editKendala').value = o.detail_kendala_manual || '';

  const readOnly = currentUserRole !== 'admin';
  ['editOdp', 'editKeterangan', 'editKendala', 'editPsDateManual'].forEach(id => document.getElementById(id).disabled = readOnly);
  readOnly ? tsEditStatusManual.disable() : tsEditStatusManual.enable();
  readOnly ? tsEditCrm.disable() : tsEditCrm.enable();
  readOnly ? tsEditTeknisi.disable() : tsEditTeknisi.enable();
  readOnly ? tsEditKendalaSub.disable() : tsEditKendalaSub.enable();

  document.getElementById('editDrawer').classList.remove('hidden');
}

function closeEditDrawer() { document.getElementById('editDrawer').classList.add('hidden'); }

async function saveManualUpdate() {
  const tekId = tsEditTeknisi.getValue() || null;
  const tekObj = allTeknisi.find(t => t.id === tekId);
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
    teknisi_id: tekId,
    teknisi_nama: tekObj ? tekObj.nama : null,
    kendala_kategori: kendalaKat,
    kendala_sub: kendalaSub,
    keterangan_manual: document.getElementById('editKeterangan').value.trim() || null,
    detail_kendala_manual: document.getElementById('editKendala').value.trim() || null
  };

  const snap = snapshotFilters();
  Swal.fire({ title: 'Menyimpan...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    await gasPost({ action: 'update_manual', sc_normalized: activeEditSC, payload });

    // Merge lokal langsung agar tidak ada reset filter / reset halaman / flicker
    const idx = allOrders.findIndex(x => x.sc_normalized === activeEditSC);
    if (idx !== -1) {
      allOrders[idx] = Object.assign({}, allOrders[idx], payload, {
        effective_crm_type: payload.crm_order_type_manual || allOrders[idx].crm_order_type || '',
        odp_display: payload.odp_manual || allOrders[idx].odp_system || '',
        updated_at: new Date().toISOString()
      });
    }

    closeEditDrawer();
    restoreFilters(snap);
    updateSummaryAndTabCounts();
    renderTable();
    if (!document.getElementById('viewOverview').classList.contains('hidden')) {
      renderOverviewAnalytics();
    }
    Swal.fire({ icon: 'success', title: 'Tersimpan', timer: 950, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Error', err.message, 'error');
  }
}

// ==================== UPLOAD MULTI-SOURCE EXCEL ====================
function openUploadModal() {
  parsedUpload = null;
  document.getElementById('excelFileInput').value = '';
  document.getElementById('uploadPreviewBox').classList.add('hidden');
  document.getElementById('btnExecuteUpload').disabled = true;
  document.getElementById('uploadModal').classList.remove('hidden');
  toggleMobileSidebar(false);
}
function closeUploadModal() { document.getElementById('uploadModal').classList.add('hidden'); }

function handleFileSelected(evt) {
  const file = evt.target.files[0];
  if (!file) return;
  document.getElementById('uploadFileName').textContent = file.name;

  const reader = new FileReader();
  reader.onload = (e) => {
    const wb = XLSX.read(e.target.result, { type: 'array', cellDates: true });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    if (!rows.length) return Swal.fire('File Kosong', 'Tidak ditemukan baris data.', 'warning');

    const source = detectSourceType(Object.keys(rows[0]));
    const box = document.getElementById('uploadPreviewBox');

    if (source === 'BIMA') {
      const parsed = parseBimaRows(rows);
      parsedUpload = { source, data: parsed };
      box.innerHTML = `<div class="font-semibold">BIMA</div><div class="ta-text-muted mt-0.5">${parsed.orders.length} SC • ${parsed.workorders.length} WO</div>`;
    } else if (source === 'KPRO' || source === 'XPRO') {
      const parsed = source === 'KPRO' ? parseKproRows(rows) : parseXproRows(rows);
      const existingScSet = new Set(allOrders.map(o => o.sc_normalized));
      const matchedCnt = parsed.enrich.filter(r => existingScSet.has(r.sc_normalized)).length;
      const newCnt = parsed.enrich.length - matchedCnt;
      parsedUpload = { source, data: parsed };
      box.innerHTML = `<div class="font-semibold">${source}</div><div class="ta-text-muted mt-0.5">${parsed.enrich.length} SC • ${matchedCnt} update • ${newCnt} baru</div>`;
    } else {
      parsedUpload = null;
      box.innerHTML = `<span class="text-[#fa896b] font-semibold">Format file tidak dikenali.</span>`;
      box.classList.remove('hidden');
      document.getElementById('btnExecuteUpload').disabled = true;
      return;
    }
    box.classList.remove('hidden');
    document.getElementById('btnExecuteUpload').disabled = false;
  };
  reader.readAsArrayBuffer(file);
}

async function executeUpload() {
  if (!parsedUpload) return;

  const CHUNK_SIZE = 150;
  const chunkList = (arr, size) => {
    const res = [];
    for (let i = 0; i < arr.length; i += size) res.push(arr.slice(i, i + size));
    return res;
  };

  Swal.fire({
    title: `Mengunggah ${parsedUpload.source}...`,
    html: '<div id="uploadProgressText" class="text-xs mt-1">Menyiapkan data...</div>',
    allowOutsideClick: false,
    didOpen: () => Swal.showLoading()
  });

  const setProgress = (msg) => {
    const el = document.getElementById('uploadProgressText');
    if (el) el.textContent = msg;
  };

  try {
    isUploading = true;
    if (parsedUpload.source === 'BIMA') {
      const orderChunks = chunkList(parsedUpload.data.orders, CHUNK_SIZE);
      const woChunks = chunkList(parsedUpload.data.workorders, 250);
      const totalSteps = orderChunks.length + woChunks.length;
      let step = 0;

      for (const chunk of orderChunks) {
        step++;
        setProgress(`Sinkronisasi Orders BIMA: Batch ${step} / ${totalSteps}...`);
        await gasPost({ action: 'upsert_bima', orders: chunk, workorders: [] });
      }
      for (const chunk of woChunks) {
        step++;
        setProgress(`Sinkronisasi Workorders BIMA: Batch ${step} / ${totalSteps}...`);
        await gasPost({ action: 'upsert_bima', orders: [], workorders: chunk });
      }

      closeUploadModal();
      setProgress('Memuat ulang dashboard...');
      await loadInitialData({ preserveView: true });
      Swal.fire('Sinkronisasi Berhasil', `${parsedUpload.data.orders.length} SC & ${parsedUpload.data.workorders.length} WO berhasil disinkronkan.`, 'success');
    } else {
      const { enrich, inserts, workorders } = parsedUpload.data;
      const total = enrich.length;
      if (total === 0) {
        closeUploadModal();
        return Swal.fire('File Kosong', `Tidak ada baris valid pada file ${parsedUpload.source}.`, 'info');
      }

      // Petakan workorder per SC agar hanya dikirim untuk batch yang relevan
      const woBySc = new Map();
      (workorders || []).forEach(w => {
        if (!woBySc.has(w.sc_normalized)) woBySc.set(w.sc_normalized, []);
        woBySc.get(w.sc_normalized).push(w);
      });

      const BATCH = 100;
      const enrichChunks = chunkList(enrich, BATCH);
      const insertChunks = chunkList(inserts, BATCH);
      let totalMatched = 0;
      let totalInserted = 0;

      for (let i = 0; i < enrichChunks.length; i++) {
        const eChunk = enrichChunks[i];
        const iChunk = insertChunks[i];
        const wChunk = [];
        eChunk.forEach(r => {
          const list = woBySc.get(r.sc_normalized);
          if (list) list.forEach(w => wChunk.push(w));
        });

        setProgress(`Sinkronisasi ${parsedUpload.source}: Batch ${i + 1} / ${enrichChunks.length}...`);
        const out = await gasPost({
          action: 'enrich_orders',
          insert_new: true,
          rows: eChunk,
          inserts: iChunk,
          workorders: wChunk
        });
        totalMatched += (out.matched || 0);
        totalInserted += (out.inserted || 0);
      }

      closeUploadModal();
      setProgress('Memuat ulang dashboard...');
      await loadInitialData({ preserveView: true });
      Swal.fire(
        'Sinkronisasi Berhasil',
        `${totalMatched} SC diperkaya • ${totalInserted} order baru sementara ditambahkan dari ${parsedUpload.source}.`,
        'success'
      );
    }
  } catch (err) {
    Swal.fire('Gagal Upload', err.message, 'error');
  } finally {
    isUploading = false;
  }
}

// ==================== NAVIGATION & MASTER TEKNISI ====================
function switchView(view) {
  const views = { orders: 'viewOrders', overview: 'viewOverview', teknisi: 'viewTeknisi' };
  const navs = { orders: 'navOrders', overview: 'navOverview', teknisi: 'navTeknisi' };
  const titles = {
    orders: ['Monitoring Order', ''],
    overview: ['Analytics', ''],
    teknisi: ['Teknisi', '']
  };

  Object.entries(views).forEach(([k, id]) => {
    document.getElementById(id)?.classList.toggle('hidden', k !== view);
  });
  Object.entries(navs).forEach(([k, id]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.className = k === view
      ? 'nav-btn w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-semibold bg-[#5d87ff] text-white shadow-md shadow-[#5d87ff]/25 transition cursor-pointer'
      : 'nav-btn w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium ta-text-muted hover:text-[#5d87ff] transition cursor-pointer';
  });

  document.getElementById('pageTitle').textContent = titles[view][0];
  
  toggleMobileSidebar(false);

  if (view === 'overview') {
    setTimeout(() => renderOverviewAnalytics(), 60);
  }
}

function renderTeknisiTable() {
  const isAdmin = currentUserRole === 'admin';
  const tbody = document.getElementById('teknisiTableBody');
  tbody.innerHTML = allTeknisi.map((t, i) => `
    <tr class="ta-row transition-colors">
      <td class="py-2.5 px-4 text-center ta-text-muted font-mono tabular-nums">${i + 1}</td>
      <td class="py-2.5 px-4 font-mono ta-text-muted">${t.nik || '<span class="opacity-40">NULL</span>'}</td>
      <td class="py-2.5 px-4 font-semibold ta-text-strong">${t.nama}</td>
      <td class="py-2.5 px-4">
        <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${t.is_active ? 'bg-[#13deb9]/15 text-[#0fa98c] border-[#13deb9]/30' : 'bg-slate-500/15 text-slate-500 border-slate-500/30'}">
          <span class="w-1.5 h-1.5 rounded-full ${t.is_active ? 'bg-[#13deb9]' : 'bg-slate-400'}"></span>
          ${t.is_active ? 'AKTIF' : 'NONAKTIF'}
        </span>
      </td>
      ${isAdmin ? `<td class="py-2.5 px-4 text-right space-x-1">
        <button type="button" onclick="openTeknisiModal('${t.id}')" class="w-7 h-7 rounded-md border ta-border ta-subtle hover:bg-[#5d87ff] ta-text-muted hover:text-white inline-flex items-center justify-center transition"><i class="fa-solid fa-pen text-[10px]"></i></button>
        <button type="button" onclick="deleteTeknisi('${t.id}', '${t.nama}')" class="w-7 h-7 rounded-md border ta-border ta-subtle hover:bg-[#fa896b] ta-text-muted hover:text-white inline-flex items-center justify-center transition"><i class="fa-solid fa-trash text-[10px]"></i></button>
      </td>` : ''}
    </tr>
  `).join('');
}

async function openTeknisiModal(editId = null) {
  const existing = editId ? allTeknisi.find(t => t.id === editId) : null;
  const { value: formValues } = await Swal.fire({
    title: existing ? 'Edit Teknisi' : 'Tambah Teknisi Baru',
    html: `
      <div class="text-left space-y-3 mt-2">
        <div>
          <label class="block text-xs font-medium mb-1">NIK (kosongkan jika NULL)</label>
          <input id="swalNik" class="w-full px-3 py-2 text-sm ta-input rounded-lg" placeholder="Contoh: 16001983" value="${existing?.nik || ''}">
        </div>
        <div>
          <label class="block text-xs font-medium mb-1">Nama Lengkap Teknisi</label>
          <input id="swalNama" class="w-full px-3 py-2 text-sm ta-input rounded-lg" placeholder="NAMA LENGKAP" value="${existing?.nama || ''}">
        </div>
      </div>
    `,
    focusConfirm: false,
    showCancelButton: true,
    confirmButtonText: 'Simpan',
    cancelButtonText: 'Batal',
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
    await gasPost(body);
    await loadInitialData({ preserveView: true });
    Swal.fire({ icon: 'success', title: 'Data Teknisi Diperbarui', timer: 1100, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Gagal', err.message, 'error');
  }
}

async function deleteTeknisi(id, nama) {
  const c = await Swal.fire({
    title: `Hapus ${nama}?`,
    text: 'Order yang sudah pernah ditangani teknisi ini tetap tersimpan.',
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: 'Ya, Hapus',
    cancelButtonText: 'Batal'
  });
  if (!c.isConfirmed) return;

  try {
    await gasPost({ action: 'delete_teknisi', id });
    await loadInitialData({ preserveView: true });
    Swal.fire({ icon: 'success', title: 'Terhapus', timer: 1000, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Gagal', err.message, 'error');
  }
}
