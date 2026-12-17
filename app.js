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

function getTodayYMD() {
  return toLocalYMD(new Date());
}

function getYesterdayYMD() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return toLocalYMD(d);
}

function isoToLocalYMD(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  return isNaN(d) ? '' : toLocalYMD(d);
}

const sbClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentSession = null;
let currentUserRole = 'viewer';
let realtimeChannel = null;

let allOrders = [];
let allTeknisi = [];
let selectedDateRange = [];
let periodeInitialized = false;

let currentCategory = 'PSB';
let currentPage = 1;
const PAGE_SIZE = 50;
let activeEditSC = null;
let parsedUpload = null;
let isUploading = false;
let realtimeDebounceTimer = null;

// All Multi-Select TomSelect Filters + Drawer Selects
let tsYear, tsMonth, tsSA, tsWz, tsStatus, tsKendalaFilter, tsProduct;
let tsEditCrm, tsEditTeknisi, tsEditKendalaSub;
let fpDateRange = null;
let chartSaBar = null, chartStatusDonut = null, chartErrorCodePareto = null, chartSubErrorPareto = null;

document.addEventListener('DOMContentLoaded', async () => {
  const pill = document.querySelector('#todayDatePill span');
  if (pill) {
    pill.textContent = new Date().toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  }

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

// ==================== MULTI-SELECT FILTERS & FLATPICKR ====================
function initDateRangePicker() {
  if (typeof flatpickr === 'undefined') return;
  fpDateRange = flatpickr('#filterDateRange', {
    mode: 'range',
    dateFormat: 'd M Y',
    allowInput: false,
    onChange: (selectedDates) => {
      selectedDateRange = selectedDates;
      document.getElementById('btnClearDateRange').classList.toggle('hidden', selectedDates.length === 0);
      if (selectedDates.length === 2 || selectedDates.length === 0) {
        onFilterChanged();
      }
    }
  });
}

function clearDateRange() {
  if (fpDateRange) fpDateRange.clear();
  selectedDateRange = [];
  document.getElementById('btnClearDateRange').classList.add('hidden');
  onFilterChanged();
}

function resetAllFilters() {
  [tsYear, tsMonth, tsSA, tsWz, tsStatus, tsKendalaFilter, tsProduct].forEach(ts => ts && ts.clear(true));
  if (fpDateRange) fpDateRange.clear();
  selectedDateRange = [];
  document.getElementById('btnClearDateRange').classList.add('hidden');
  document.getElementById('searchInput').value = '';
  onFilterChanged();
}

function onFilterChanged() {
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

  tsYear = new TomSelect('#filterYear', {
    ...multiCfg, options: [], placeholder: 'Tahun: Semua (Multi)',
    onChange: () => onFilterChanged()
  });
  tsMonth = new TomSelect('#filterMonth', {
    ...multiCfg,
    options: MONTH_NAMES.map((m, i) => ({ value: String(i + 1), text: m })),
    placeholder: 'Bulan: Semua (Multi)',
    onChange: () => onFilterChanged()
  });
  tsSA = new TomSelect('#filterSA', {
    ...multiCfg,
    options: SA_LIST.map(sa => ({ value: sa, text: sa })),
    placeholder: 'Service Area: Semua',
    onChange: () => onFilterChanged()
  });
  tsWz = new TomSelect('#filterWz', {
    ...multiCfg, options: [], placeholder: 'Workzone: Semua',
    onChange: () => { currentPage = 1; updateSummaryAndTabCounts(); renderTable(); }
  });
  tsStatus = new TomSelect('#filterStatus', {
    ...multiCfg,
    options: ['OPEN', 'PS', 'KENDALA', 'BELUM PI', 'CANCELED'].map(v => ({ value: v, text: v })),
    placeholder: 'Status: Semua',
    onChange: () => { currentPage = 1; renderTable(); }
  });
  tsKendalaFilter = new TomSelect('#filterKendala', {
    ...multiCfg,
    options: KENDALA_OPTIONS, optgroups: KENDALA_OPTGROUPS, optgroupField: 'group',
    placeholder: 'Sub-Kendala: Semua',
    onChange: () => { currentPage = 1; renderTable(); }
  });
  tsProduct = new TomSelect('#filterProduct', {
    ...multiCfg, options: [], placeholder: 'Produk: Semua',
    onChange: () => { currentPage = 1; updateSummaryAndTabCounts(); renderTable(); }
  });

  // Single-select in Edit Drawer
  tsEditCrm = new TomSelect('#editCrmType', {
    options: CRM_TYPES.map(v => ({ value: v, text: v })),
    allowEmptyOption: true, placeholder: 'Pilih CRM Order Type...'
  });
  tsEditTeknisi = new TomSelect('#editTeknisi', {
    options: [], allowEmptyOption: true, placeholder: 'Pilih Teknisi / Tim...'
  });
  tsEditKendalaSub = new TomSelect('#editKendalaSub', {
    options: KENDALA_OPTIONS, optgroups: KENDALA_OPTGROUPS, optgroupField: 'group',
    allowEmptyOption: true, placeholder: 'Pilih Status Kendala...',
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
  btn.disabled = false; btn.textContent = 'Masuk ke Workspace';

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

async function loadInitialData() {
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
    updateSummaryAndTabCounts();
    renderTable();
    renderTeknisiTable();
    if (!document.getElementById('viewOverview').classList.contains('hidden')) {
      renderH1Analytics();
    }
  } catch (err) {
    Swal.fire('Gagal Memuat Data', err.message, 'error');
  }
}

function scheduleRealtimeRefresh() {
  if (isUploading) return;
  clearTimeout(realtimeDebounceTimer);
  realtimeDebounceTimer = setTimeout(() => loadInitialData(), 1500);
}

function initSupabaseRealtime() {
  if (realtimeChannel) return;
  realtimeChannel = sbClient.channel('sa-tegal-auth-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleRealtimeRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'master_teknisi' }, scheduleRealtimeRefresh)
    .subscribe();
}

// ==================== DROPDOWN OPTIONS ====================
function syncWorkzoneOptionsBySA() {
  const selectedSAs = tsSA ? tsSA.getValue() : [];
  const currentWzs = tsWz ? tsWz.getValue() : [];

  let wzList = [...new Set(allOrders.map(o => o.workzone).filter(Boolean))];
  if (selectedSAs.length > 0) {
    wzList = wzList.filter(wz => selectedSAs.includes(getOrderSA({ workzone: wz })));
  }
  wzList.sort();

  tsWz.clearOptions();
  wzList.forEach(w => tsWz.addOption({ value: w, text: w }));
  const validPrev = currentWzs.filter(w => wzList.includes(w));
  tsWz.setValue(validPrev, true);
}

function refreshDropdownOptions() {
  const years = [...new Set(allOrders.map(o => {
    const d = new Date(o.date_created || o.booking_date);
    return isNaN(d) ? null : d.getFullYear();
  }).filter(Boolean))].sort((a, b) => b - a);

  const prevYears = tsYear.getValue();
  tsYear.clearOptions();
  years.forEach(y => tsYear.addOption({ value: String(y), text: String(y) }));

  if (!periodeInitialized && allOrders.length > 0) {
    periodeInitialized = true;
    const now = new Date();
    const curY = String(now.getFullYear());
    const curM = String(now.getMonth() + 1);
    if (years.includes(now.getFullYear())) {
      tsYear.setValue([curY], true);
      tsMonth.setValue([curM], true);
    } else if (years.length > 0) {
      const validDates = allOrders.map(o => new Date(o.date_created || o.booking_date)).filter(d => !isNaN(d));
      const latest = new Date(Math.max(...validDates));
      tsYear.setValue([String(latest.getFullYear())], true);
      tsMonth.setValue([String(latest.getMonth() + 1)], true);
    }
  } else if (prevYears.length > 0) {
    tsYear.setValue(prevYears, true);
  }

  syncWorkzoneOptionsBySA();

  const prods = [...new Set(allOrders.map(o => o.product_name).filter(Boolean))].sort();
  const prevProds = tsProduct.getValue();
  tsProduct.clearOptions();
  prods.forEach(p => tsProduct.addOption({ value: p, text: p }));
  if (prevProds.length > 0) tsProduct.setValue(prevProds, true);

  tsEditTeknisi.clearOptions();
  allTeknisi.filter(t => t.is_active).forEach(t => {
    tsEditTeknisi.addOption({ value: t.id, text: `${t.nama}${t.nik ? ' (' + t.nik + ')' : ''}` });
  });
}

// ==================== SUMMARY BARU (MENGIKUTI TAB JENIS PEKERJAAN) ====================
function matchesPeriode(order) {
  const baseStr = order.date_created || order.booking_date;
  if (!baseStr) return true;
  const d = new Date(baseStr);
  if (isNaN(d)) return true;

  if (selectedDateRange.length === 2) {
    const start = new Date(selectedDateRange[0]); start.setHours(0, 0, 0, 0);
    const end = new Date(selectedDateRange[1]); end.setHours(23, 59, 59, 999);
    return d >= start && d <= end;
  }

  const yrs = tsYear ? tsYear.getValue() : [];
  const mos = tsMonth ? tsMonth.getValue() : [];
  if (yrs.length > 0 && !yrs.includes(String(d.getFullYear()))) return false;
  if (mos.length > 0 && !mos.includes(String(d.getMonth() + 1))) return false;
  return true;
}

function updateSummaryAndTabCounts() {
  const selectedSAs = tsSA ? tsSA.getValue() : [];
  const selectedWzs = tsWz ? tsWz.getValue() : [];
  const selectedProds = tsProduct ? tsProduct.getValue() : [];

  // 1. Hitung angka Tab Kategori berdasarkan filter SA, Workzone, Produk, & Periode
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

  // 2. Hitung Summary Baru mengikuti Tab Jenis Pekerjaan + Filter SA/WZ/Produk
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();
  const todayYMD = getTodayYMD();

  let openBulanBerjalan = 0;
  let psHariBerjalan = 0;
  let kendalaHariBerjalan = 0;
  const subKendalaTodayMap = {};

  allOrders.forEach(o => {
    if (currentCategory !== 'ALL' && o.order_category !== currentCategory) return;
    if (selectedSAs.length > 0 && !selectedSAs.includes(getOrderSA(o))) return;
    if (selectedWzs.length > 0 && !selectedWzs.includes(o.workzone)) return;
    if (selectedProds.length > 0 && !selectedProds.includes(o.product_name)) return;

    const createdDate = new Date(o.date_created || o.booking_date);
    const isCurrentMonth = !isNaN(createdDate) && createdDate.getFullYear() === curYear && createdDate.getMonth() === curMonth;

    // OPEN bulan berjalan
    if (o.status_mapped === 'OPEN' && isCurrentMonth) {
      openBulanBerjalan++;
    }

    // Tanggal update/aktivitas hari berjalan
    const updYMD = isoToLocalYMD(o.updated_at);
    const crYMD = isoToLocalYMD(o.date_created);
    const isTodayActivity = (updYMD === todayYMD) || (crYMD === todayYMD);

    // PS hari berjalan
    if (o.status_mapped === 'PS' && isTodayActivity) {
      psHariBerjalan++;
    }

    // KENDALA update hari berjalan + Sub-Kendala hari berjalan
    if ((o.status_mapped === 'KENDALA' || o.kendala_sub) && isTodayActivity) {
      kendalaHariBerjalan++;
      const subLabel = o.kendala_sub || o.kpro_suberror_code || 'LAINNYA / BELUM DIISI';
      subKendalaTodayMap[subLabel] = (subKendalaTodayMap[subLabel] || 0) + 1;
    }
  });

  const activeCatName = CAT_LABELS[currentCategory] || currentCategory;
  document.getElementById('sumOpenMonth').textContent = openBulanBerjalan;
  document.getElementById('sumOpenMeta').textContent = `${activeCatName} • ${MONTH_NAMES[curMonth]} ${curYear}`;
  document.getElementById('sumPsToday').textContent = psHariBerjalan;
  document.getElementById('sumPsMeta').textContent = `${activeCatName} • Hari Ini`;
  document.getElementById('sumKendalaToday').textContent = kendalaHariBerjalan;

  const subContainer = document.getElementById('sumSubKendalaList');
  const sortedSubs = Object.entries(subKendalaTodayMap).sort((a, b) => b[1] - a[1]);
  if (sortedSubs.length === 0) {
    subContainer.innerHTML = `<span class="text-[11px] text-[#b39562] italic">Belum ada update kendala hari ini pada tab ${activeCatName}</span>`;
  } else {
    subContainer.innerHTML = sortedSubs.map(([sub, cnt]) => `
      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#171c28]/70 text-[#ffae1f] border border-[#ffae1f]/30">
        <span>${sub}</span>
        <span class="px-1.5 py-0.2 rounded bg-[#ffae1f]/20 text-white font-mono text-[10px]">${cnt}</span>
      </span>
    `).join('');
  }
}

// ==================== ANALYTICS OVERVIEW (H-1 KPRO INDIHOME) ====================
function isKproIndihome(order) {
  const prod = String(order.product_name || '').toUpperCase();
  const sc = String(order.sc_normalized || '').toUpperCase();
  const hasKproSignal = Boolean(order.kpro_error_code || order.kpro_suberror_code || order.odp_system || order.package_name);
  const isIndihome = prod === 'INDIHOME' || /^(AO|MO|DO|PDA)/.test(sc);
  return isIndihome && (hasKproSignal || prod === 'INDIHOME');
}

function renderH1Analytics() {
  const h1YMD = getYesterdayYMD();
  const h1Display = new Date(h1YMD + 'T00:00:00').toLocaleDateString('id-ID', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric'
  });
  const elDate = document.getElementById('analyticsH1Date');
  if (elDate) elDate.textContent = h1Display;

  if (typeof ApexCharts === 'undefined') return;

  // Filter H-1 & KPRO INDIHOME
  const h1Orders = allOrders.filter(o => {
    if (!isKproIndihome(o)) return false;
    const cr = isoToLocalYMD(o.date_created);
    const upd = isoToLocalYMD(o.updated_at);
    return cr === h1YMD || upd === h1YMD;
  });

  const psTotal = h1Orders.filter(o => o.status_mapped === 'PS').length;
  const kendalaTotal = h1Orders.filter(o => o.status_mapped === 'KENDALA' || o.kpro_error_code).length;

  document.getElementById('h1TotalBadge').textContent = h1Orders.length;
  document.getElementById('h1PsBadge').textContent = psTotal;
  document.getElementById('h1KendalaBadge').textContent = kendalaTotal;

  const darkChartBase = {
    fontFamily: 'Plus Jakarta Sans, sans-serif',
    foreColor: '#94a3b8',
    toolbar: { show: false }
  };

  try {
    // 1. Per Service Area Bar Chart
    const saNames = ['SA TEGAL', 'SA BREBES', 'SA PEMALANG', 'SA PEKALONGAN'];
    const psData = saNames.map(sa => h1Orders.filter(o => getOrderSA(o) === sa && o.status_mapped === 'PS').length);
    const openData = saNames.map(sa => h1Orders.filter(o => getOrderSA(o) === sa && o.status_mapped === 'OPEN').length);
    const kendalaData = saNames.map(sa => h1Orders.filter(o => getOrderSA(o) === sa && o.status_mapped === 'KENDALA').length);

    if (chartSaBar) { chartSaBar.destroy(); chartSaBar = null; }
    chartSaBar = new ApexCharts(document.querySelector('#chartSaBar'), {
      chart: { ...darkChartBase, type: 'bar', height: 310 },
      theme: { mode: 'dark' },
      series: [
        { name: 'PS', data: psData },
        { name: 'Open', data: openData },
        { name: 'Kendala', data: kendalaData }
      ],
      colors: ['#13deb9', '#5d87ff', '#ffae1f'],
      plotOptions: { bar: { borderRadius: 5, columnWidth: '48%' } },
      dataLabels: { enabled: false },
      xaxis: { categories: saNames, axisBorder: { color: '#2d384e' }, axisTicks: { color: '#2d384e' } },
      grid: { borderColor: '#2d384e', strokeDashArray: 4 },
      legend: { position: 'top', horizontalAlign: 'right' },
      noData: { text: 'Tidak ada data KPRO INDIHOME pada H-1', style: { color: '#7c8fac' } }
    });
    chartSaBar.render();

    // 2. Status Breakup Donut
    const statusLabels = ['PS', 'OPEN', 'KENDALA', 'BELUM PI', 'CANCELED'];
    const statusSeries = statusLabels.map(st => h1Orders.filter(o => o.status_mapped === st).length);

    if (chartStatusDonut) { chartStatusDonut.destroy(); chartStatusDonut = null; }
    chartStatusDonut = new ApexCharts(document.querySelector('#chartStatusDonut'), {
      chart: { ...darkChartBase, type: 'donut', height: 300 },
      theme: { mode: 'dark' },
      series: statusSeries,
      labels: statusLabels,
      colors: ['#13deb9', '#5d87ff', '#ffae1f', '#a855f7', '#64748b'],
      stroke: { colors: ['#1f2737'] },
      plotOptions: { pie: { donut: { size: '70%' } } },
      dataLabels: { enabled: false },
      legend: { position: 'bottom', fontSize: '11px' },
      noData: { text: 'Tidak ada data H-1', style: { color: '#7c8fac' } }
    });
    chartStatusDonut.render();

    // 3. Pareto ERRORCODE_AKHIR (H-1 KPRO INDIHOME)
    const errCounts = {};
    const subErrCounts = {};
    h1Orders.forEach(o => {
      if (o.kpro_error_code) errCounts[o.kpro_error_code] = (errCounts[o.kpro_error_code] || 0) + 1;
      if (o.kpro_suberror_code) subErrCounts[o.kpro_suberror_code] = (subErrCounts[o.kpro_suberror_code] || 0) + 1;
    });

    const sortedErr = Object.entries(errCounts).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (chartErrorCodePareto) { chartErrorCodePareto.destroy(); chartErrorCodePareto = null; }
    chartErrorCodePareto = new ApexCharts(document.querySelector('#chartErrorCodePareto'), {
      chart: { ...darkChartBase, type: 'bar', height: 280 },
      theme: { mode: 'dark' },
      series: [{ name: 'Jumlah', data: sortedErr.map(x => x[1]) }],
      colors: ['#fa896b'],
      plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: '55%' } },
      dataLabels: { enabled: true, style: { fontSize: '11px', colors: ['#fff'] } },
      xaxis: { categories: sortedErr.map(x => x[0]), axisBorder: { color: '#2d384e' } },
      grid: { borderColor: '#2d384e', strokeDashArray: 4 },
      noData: { text: 'Belum ada ERRORCODE_AKHIR pada H-1', style: { color: '#7c8fac' } }
    });
    chartErrorCodePareto.render();

    // 4. Pareto SUBERRORCODE_AKHIR (H-1 KPRO INDIHOME)
    const sortedSubErr = Object.entries(subErrCounts).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (chartSubErrorPareto) { chartSubErrorPareto.destroy(); chartSubErrorPareto = null; }
    chartSubErrorPareto = new ApexCharts(document.querySelector('#chartSubErrorPareto'), {
      chart: { ...darkChartBase, type: 'bar', height: 280 },
      theme: { mode: 'dark' },
      series: [{ name: 'Jumlah', data: sortedSubErr.map(x => x[1]) }],
      colors: ['#ffae1f'],
      plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: '55%' } },
      dataLabels: { enabled: true, style: { fontSize: '11px', colors: ['#171c28'] } },
      xaxis: { categories: sortedSubErr.map(x => x[0]), axisBorder: { color: '#2d384e' } },
      grid: { borderColor: '#2d384e', strokeDashArray: 4 },
      noData: { text: 'Belum ada SUBERRORCODE_AKHIR pada H-1', style: { color: '#7c8fac' } }
    });
    chartSubErrorPareto.render();
  } catch (err) {
    console.error('Chart render error:', err);
  }
}

// ==================== FORMATTERS & RENDER TABEL ====================
function formatSLA(order) {
  const target = order.sla_target_hours || 72;
  const elapsed = parseFloat(order.sla_elapsed_hours || 0);
  if (isNaN(elapsed) || !order.sla_base_time) return `<span class="text-[#7c8fac]">-</span>`;

  const remaining = target - elapsed;
  const isDone = order.status_mapped === 'PS' || order.status_mapped === 'CANCELED';
  const absH = Math.abs(Math.floor(remaining));
  const labelTarget = target === 24 ? 'HSI 24J' : 'SLA 72J';

  if (isDone) {
    return `<div class="text-slate-400 font-medium tabular-nums">${Math.floor(elapsed)}j</div>
            <div class="text-[10px] text-[#7c8fac]">${labelTarget}</div>`;
  }
  if (remaining < 0) {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#fa896b]/15 text-[#fa896b] border border-[#fa896b]/30 tabular-nums">
      OVER +${absH}j
    </span><div class="text-[10px] text-[#fa896b] mt-0.5">${labelTarget}</div>`;
  }
  if (remaining <= (target === 24 ? 6 : 18)) {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#ffae1f]/15 text-[#ffae1f] border border-[#ffae1f]/30 tabular-nums">
      Sisa ${absH}j
    </span><div class="text-[10px] text-[#7c8fac] mt-0.5">${labelTarget}</div>`;
  }
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#13deb9]/15 text-[#13deb9] border border-[#13deb9]/30 tabular-nums">
    Sisa ${absH}j
  </span><div class="text-[10px] text-[#7c8fac] mt-0.5">${labelTarget}</div>`;
}

function statusBadge(st) {
  const map = {
    'PS': { bg: 'bg-[#13deb9]/15 text-[#13deb9] border-[#13deb9]/30', dot: 'bg-[#13deb9]' },
    'OPEN': { bg: 'bg-[#5d87ff]/15 text-[#93b4ff] border-[#5d87ff]/30', dot: 'bg-[#5d87ff]' },
    'KENDALA': { bg: 'bg-[#ffae1f]/15 text-[#ffae1f] border-[#ffae1f]/30', dot: 'bg-[#ffae1f]' },
    'BELUM PI': { bg: 'bg-purple-500/15 text-purple-300 border-purple-500/30', dot: 'bg-purple-400' },
    'CANCELED': { bg: 'bg-slate-600/20 text-slate-400 border-slate-600/40', dot: 'bg-slate-400' }
  };
  const style = map[st] || { bg: 'bg-slate-600/20 text-slate-300 border-slate-600/40', dot: 'bg-slate-400' };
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
      : 'cat-tab px-3 py-1.5 rounded-md text-xs font-medium text-[#94a3b8] hover:text-white transition';
  });
  updateSummaryAndTabCounts();
  renderTable();
}

function getFilteredOrders() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const sas = tsSA ? tsSA.getValue() : [];
  const wzs = tsWz ? tsWz.getValue() : [];
  const sts = tsStatus ? tsStatus.getValue() : [];
  const kds = tsKendalaFilter ? tsKendalaFilter.getValue() : [];
  const prs = tsProduct ? tsProduct.getValue() : [];

  return allOrders.filter(o => {
    const sa = getOrderSA(o);
    if (!matchesPeriode(o)) return false;
    if (currentCategory !== 'ALL' && o.order_category !== currentCategory) return false;
    if (sas.length > 0 && !sas.includes(sa)) return false;
    if (wzs.length > 0 && !wzs.includes(o.workzone)) return false;
    if (sts.length > 0 && !sts.includes(o.status_mapped)) return false;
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
    tbody.innerHTML = `<tr><td colspan="12" class="py-12 text-center text-[#7c8fac]">Tidak ada order sesuai filter periode & kriteria aktif.</td></tr>`;
  } else {
    tbody.innerHTML = slice.map((o, idx) => {
      const wos = o.workorders || [];
      const woSummary = wos.length > 1
        ? `<button type="button" onclick="toggleWoList('${o.sc_normalized}')" class="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#263044] hover:bg-[#313e57] text-[10px] font-semibold text-[#93b4ff] transition">
             <i class="fa-solid fa-chevron-down text-[8px]"></i> ${wos.length} Workorders
           </button>
           <div id="wo-${o.sc_normalized}" class="hidden mt-1.5 space-y-1 pl-2 border-l-2 border-[#33415a]">
             ${wos.map(w => `<div class="text-[11px]"><span class="font-mono font-medium text-slate-200">${w.wo_number}</span> <span class="text-[#7c8fac]">• ${w.description}</span></div>`).join('')}
           </div>`
        : (wos[0] ? `<div class="text-[11px] text-[#7c8fac] mt-0.5"><span class="font-mono text-slate-300">${wos[0].wo_number}</span> • ${wos[0].description}</div>` : '');

      const secondaryTag = o.secondary_ref
        ? `<div class="text-[10px] font-mono text-[#ffae1f] bg-[#ffae1f]/15 border border-[#ffae1f]/30 px-1.5 py-0.5 rounded inline-block mt-1">Ref: ${o.secondary_ref}</div>`
        : '';

      const kendalaChip = o.kendala_sub
        ? `<div class="mb-1">
             <span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#ffae1f]/15 text-[#ffae1f] border border-[#ffae1f]/30">${o.kendala_sub}</span>
             <span class="text-[9px] text-[#7c8fac] ml-1">${o.kendala_kategori || ''}</span>
           </div>` : '';

      const memoPreview = o.engineer_memo_short || o.xpro_comment
        ? `<div class="text-[10px] text-[#7c8fac] mt-1 truncate max-w-[195px]" title="${(o.engineer_memo_short || o.xpro_comment).replace(/"/g, '&quot;')}">
             <i class="fa-regular fa-note-sticky mr-0.5 text-[#49beff]"></i> ${o.engineer_memo_short || o.xpro_comment}
           </div>` : '';

      return `<tr class="hover:bg-[#263044]/60 align-top transition-colors">
        <td class="py-3 px-3 text-center text-[#7c8fac] font-mono tabular-nums">${start + idx + 1}</td>
        <td class="py-3 px-3">
          <div class="font-mono font-semibold text-white">${o.sc_normalized}</div>
          ${secondaryTag}
          ${woSummary}
        </td>
        <td class="py-3 px-3">
          <div class="font-semibold text-white">${o.workzone || '-'}</div>
          <div class="text-[10px] font-medium text-[#7c8fac] mt-0.5">${getOrderSA(o)}</div>
        </td>
        <td class="py-3 px-3 font-mono text-[11px] text-slate-200">${o.odp_display || '<span class="text-[#4a5d80]">-</span>'}</td>
        <td class="py-3 px-3 font-mono text-[11px] text-slate-300 tabular-nums">${o.service_no || '-'}</td>
        <td class="py-3 px-3">${statusBadge(o.status_mapped)}</td>
        <td class="py-3 px-3">
          <div class="font-semibold text-white">${o.product_name || '-'}</div>
          <div class="text-[11px] text-[#7c8fac] truncate max-w-[160px]" title="${o.package_name || ''}">${o.package_name || '-'}</div>
        </td>
        <td class="py-3 px-3 text-[11px] tabular-nums">
          <div class="text-[#7c8fac]">Cr: <span class="text-slate-300">${fmtDate(o.date_created)}</span></div>
          <div class="text-[#7c8fac]">Bk: <span class="text-[#49beff] font-medium">${fmtDate(o.booking_date)}</span></div>
        </td>
        <td class="py-3 px-3">${formatSLA(o)}</td>
        <td class="py-3 px-3 font-medium text-slate-200">${o.teknisi_nama || '<span class="text-[#4a5d80] font-normal">Unassigned</span>'}</td>
        <td class="py-3 px-3">
          ${kendalaChip}
          ${o.keterangan_manual ? `<div class="text-slate-200 font-medium">${o.keterangan_manual}</div>` : ''}
          ${o.detail_kendala_manual ? `<div class="text-[11px] text-[#fa896b] mt-0.5">${o.detail_kendala_manual}</div>` : ''}
          ${!kendalaChip && !o.keterangan_manual && !o.detail_kendala_manual ? '<span class="text-[#4a5d80]">-</span>' : ''}
          ${memoPreview}
        </td>
        <td class="py-3 px-3 text-center">
          <button type="button" onclick="openEditDrawer('${o.sc_normalized}')" class="w-7 h-7 rounded-md border border-[#33415a] bg-[#263044] hover:bg-[#5d87ff] hover:border-[#5d87ff] text-slate-300 hover:text-white inline-flex items-center justify-center transition" title="Detail / Edit Manual">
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
  if (o.kpro_error_code) notes.push(`<div><span class="font-semibold text-white">KPRO Error:</span> ${o.kpro_error_code} / ${o.kpro_suberror_code || '-'}</div>`);
  if (o.engineer_memo_full) notes.push(`<div><span class="font-semibold text-white">Engineer Memo:</span> ${o.engineer_memo_full}</div>`);
  if (o.xpro_comment) notes.push(`<div><span class="font-semibold text-white">XPRO Comment:</span> ${o.xpro_comment}</div>`);
  notesBox.innerHTML = notes.join('');
  notesBox.classList.toggle('hidden', notes.length === 0);

  tsEditCrm.setValue(o.effective_crm_type || '');
  document.getElementById('editOdp').value = o.odp_manual || o.odp_system || '';
  tsEditTeknisi.setValue(o.teknisi_id || '');
  tsEditKendalaSub.setValue(o.kendala_sub || '');
  updateKendalaCatBadge(o.kendala_sub || '');
  document.getElementById('editKeterangan').value = o.keterangan_manual || '';
  document.getElementById('editKendala').value = o.detail_kendala_manual || '';

  const readOnly = currentUserRole !== 'admin';
  ['editOdp', 'editKeterangan', 'editKendala'].forEach(id => document.getElementById(id).disabled = readOnly);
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

  const payload = {
    crm_order_type_manual: tsEditCrm.getValue() || null,
    odp_manual: document.getElementById('editOdp').value.trim() || null,
    teknisi_id: tekId,
    teknisi_nama: tekObj ? tekObj.nama : null,
    kendala_kategori: kendalaKat,
    kendala_sub: kendalaSub,
    keterangan_manual: document.getElementById('editKeterangan').value.trim() || null,
    detail_kendala_manual: document.getElementById('editKendala').value.trim() || null
  };

  Swal.fire({ title: 'Menyimpan...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    await gasPost({ action: 'update_manual', sc_normalized: activeEditSC, payload });
    closeEditDrawer();
    await loadInitialData();
    Swal.fire({ icon: 'success', title: 'Perubahan Tersimpan', timer: 1100, showConfirmButton: false });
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
      box.innerHTML = `<div class="font-semibold text-white">Terdeteksi: DATA BIMA</div><div class="text-[#7c8fac] mt-0.5">${parsed.orders.length} SC unik & ${parsed.workorders.length} Workorder siap di-upsert.</div>`;
    } else if (source === 'KPRO') {
      const parsed = parseKproRows(rows);
      parsedUpload = { source, data: parsed };
      box.innerHTML = `<div class="font-semibold text-white">Terdeteksi: DATA KPRO</div><div class="text-[#7c8fac] mt-0.5">${parsed.length} SC siap memperkaya ODP, Package, Errorcode & Memo.</div>`;
    } else if (source === 'XPRO') {
      const parsed = parseXproRows(rows);
      parsedUpload = { source, data: parsed };
      box.innerHTML = `<div class="font-semibold text-white">Terdeteksi: DATA XPRO</div><div class="text-[#7c8fac] mt-0.5">${parsed.length} SC siap memperkaya LOC_ID, Package & Comment.</div>`;
    } else {
      parsedUpload = null;
      box.innerHTML = `<span class="text-[#fa896b] font-semibold">Format header tidak dikenali sebagai BIMA, KPRO, atau XPRO.</span>`;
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
    html: '<div id="uploadProgressText" class="text-xs text-slate-300 mt-1">Menyiapkan data...</div>',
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
      await loadInitialData();
      Swal.fire('Sinkronisasi Berhasil', `${parsedUpload.data.orders.length} SC & ${parsedUpload.data.workorders.length} WO berhasil disinkronkan.`, 'success');
    } else {
      const existingScSet = new Set(allOrders.map(o => o.sc_normalized));
      const allRows = parsedUpload.data;
      const rowsToSend = existingScSet.size > 0
        ? allRows.filter(r => existingScSet.has(r.sc_normalized))
        : allRows;
      const skippedLocal = allRows.length - rowsToSend.length;

      if (rowsToSend.length === 0) {
        closeUploadModal();
        return Swal.fire('Tidak Ada SC Cocok', `Dari ${allRows.length} baris ${parsedUpload.source}, tidak ada SC yang cocok dengan data BIMA saat ini.`, 'info');
      }

      const chunks = chunkList(rowsToSend, CHUNK_SIZE);
      let totalMatched = 0;

      for (let i = 0; i < chunks.length; i++) {
        setProgress(`Sinkronisasi ${parsedUpload.source}: Batch ${i + 1} / ${chunks.length} (${rowsToSend.length} SC cocok)...`);
        const out = await gasPost({ action: 'enrich_orders', rows: chunks[i] });
        totalMatched += (out.matched || 0);
      }

      closeUploadModal();
      setProgress('Memuat ulang dashboard...');
      await loadInitialData();
      Swal.fire('Sinkronisasi Berhasil', `${totalMatched} SC berhasil diperkaya (${skippedLocal} SC di luar BIMA dilewati).`, 'success');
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
    orders: ['Monitoring Order', 'BIMA • KPRO • XPRO Unified | SLA HSI 24 Jam & Reguler 72 Jam'],
    overview: ['Analytics H-1 (KPRO INDIHOME)', 'Performa H-1 per Service Area & Pareto ERRORCODE / SUBERRORCODE'],
    teknisi: ['List Teknisi', 'Manajemen data teknisi lapangan SA Tegal']
  };

  Object.entries(views).forEach(([k, id]) => {
    document.getElementById(id)?.classList.toggle('hidden', k !== view);
  });
  Object.entries(navs).forEach(([k, id]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.className = k === view
      ? 'nav-btn w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-semibold bg-[#5d87ff] text-white shadow-md shadow-[#5d87ff]/25 transition cursor-pointer'
      : 'nav-btn w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium text-[#94a3b8] hover:bg-[#263044] hover:text-white transition cursor-pointer';
  });

  document.getElementById('pageTitle').textContent = titles[view][0];
  document.getElementById('pageSubtitle').textContent = titles[view][1];
  toggleMobileSidebar(false);

  if (view === 'overview') {
    setTimeout(() => renderH1Analytics(), 60);
  }
}

function renderTeknisiTable() {
  const isAdmin = currentUserRole === 'admin';
  const tbody = document.getElementById('teknisiTableBody');
  tbody.innerHTML = allTeknisi.map((t, i) => `
    <tr class="hover:bg-[#263044]/60 transition-colors">
      <td class="py-2.5 px-4 text-center text-[#7c8fac] font-mono tabular-nums">${i + 1}</td>
      <td class="py-2.5 px-4 font-mono text-slate-300">${t.nik || '<span class="text-[#4a5d80]">NULL</span>'}</td>
      <td class="py-2.5 px-4 font-semibold text-white">${t.nama}</td>
      <td class="py-2.5 px-4">
        <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${t.is_active ? 'bg-[#13deb9]/15 text-[#13deb9] border-[#13deb9]/30' : 'bg-slate-600/20 text-slate-400 border-slate-600/40'}">
          <span class="w-1.5 h-1.5 rounded-full ${t.is_active ? 'bg-[#13deb9]' : 'bg-slate-400'}"></span>
          ${t.is_active ? 'AKTIF' : 'NONAKTIF'}
        </span>
      </td>
      ${isAdmin ? `<td class="py-2.5 px-4 text-right space-x-1">
        <button type="button" onclick="openTeknisiModal('${t.id}')" class="w-7 h-7 rounded-md border border-[#33415a] bg-[#263044] hover:bg-[#5d87ff] text-slate-300 hover:text-white inline-flex items-center justify-center transition"><i class="fa-solid fa-pen text-[10px]"></i></button>
        <button type="button" onclick="deleteTeknisi('${t.id}', '${t.nama}')" class="w-7 h-7 rounded-md border border-[#33415a] bg-[#263044] hover:bg-[#fa896b] text-slate-300 hover:text-white inline-flex items-center justify-center transition"><i class="fa-solid fa-trash text-[10px]"></i></button>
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
          <label class="block text-xs font-medium text-slate-300 mb-1">NIK (kosongkan jika NULL)</label>
          <input id="swalNik" class="w-full px-3 py-2 text-sm bg-[#171c28] text-white border border-[#33415a] rounded-lg focus:outline-none focus:border-[#5d87ff]" placeholder="Contoh: 16001983" value="${existing?.nik || ''}">
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-300 mb-1">Nama Lengkap Teknisi</label>
          <input id="swalNama" class="w-full px-3 py-2 text-sm bg-[#171c28] text-white border border-[#33415a] rounded-lg focus:outline-none focus:border-[#5d87ff]" placeholder="NAMA LENGKAP" value="${existing?.nama || ''}">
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
    await loadInitialData();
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
    await loadInitialData();
    Swal.fire({ icon: 'success', title: 'Terhapus', timer: 1000, showConfirmButton: false });
  } catch (err) {
    Swal.fire('Gagal', err.message, 'error');
  }
}
