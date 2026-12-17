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

const sbClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentSession = null;
let currentUserRole = 'viewer';
let realtimeChannel = null;

let allOrders = [];
let allTeknisi = [];
let selectedSAs = [];
let selectedDateRange = []; // [startDate, endDate]
let periodeInitialized = false;

let currentCategory = 'PSB';
let currentPage = 1;
const PAGE_SIZE = 50;
let activeEditSC = null;
let parsedUpload = null;
let isUploading = false;
let realtimeDebounceTimer = null;

let tsYear, tsMonth, tsWz, tsStatus, tsKendalaFilter, tsProduct, tsEditCrm, tsEditTeknisi, tsEditKendalaSub;
let fpDateRange = null;
let chartSaBar = null, chartStatusDonut = null, chartKendalaBar = null;

document.addEventListener('DOMContentLoaded', async () => {
  initSaMultiSelect();
  initTomSelects();
  initDateRangePicker();
  initKeyboardShortcuts();
  restoreSidebarState();

  document.addEventListener('click', (e) => {
    const wrap = document.getElementById('saDropdownWrap');
    if (wrap && !wrap.contains(e.target)) {
      document.getElementById('saDropdownMenu')?.classList.add('hidden');
      document.getElementById('saChevron')?.classList.remove('rotate-180');
    }
  });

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

// ==================== PERIODE FILTER (TAHUN, BULAN, FLATPICKR RANGE) ====================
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
        onScopeFilterChanged();
      }
    }
  });
}

function clearDateRange() {
  if (fpDateRange) fpDateRange.clear();
  selectedDateRange = [];
  document.getElementById('btnClearDateRange').classList.add('hidden');
  onScopeFilterChanged();
}

function resetPeriodeFilter() {
  if (tsYear) tsYear.clear(true);
  if (tsMonth) tsMonth.clear(true);
  if (fpDateRange) fpDateRange.clear();
  selectedDateRange = [];
  document.getElementById('btnClearDateRange').classList.add('hidden');
  onScopeFilterChanged();
}

function onScopeFilterChanged() {
  currentPage = 1;
  syncWorkzoneOptionsBySA();
  updateKPIsAndCounts();
  renderTable();
  if (!document.getElementById('viewOverview').classList.contains('hidden')) {
    renderCharts();
  }
}

function matchesPeriode(order) {
  const baseStr = order.date_created || order.booking_date;
  if (!baseStr) return true;
  const d = new Date(baseStr);
  if (isNaN(d)) return true;

  // Prioritas 1: Rentang Tanggal (Flatpickr)
  if (selectedDateRange.length === 2) {
    const start = new Date(selectedDateRange[0]);
    start.setHours(0, 0, 0, 0);
    const end = new Date(selectedDateRange[1]);
    end.setHours(23, 59, 59, 999);
    return d >= start && d <= end;
  }

  // Prioritas 2: Tahun & Bulan
  const yr = tsYear ? tsYear.getValue() : '';
  const mo = tsMonth ? tsMonth.getValue() : '';
  if (yr && String(d.getFullYear()) !== String(yr)) return false;
  if (mo !== '' && String(d.getMonth() + 1) !== String(mo)) return false;
  return true;
}

function getScopedOrders() {
  return allOrders.filter(o => {
    if (!matchesPeriode(o)) return false;
    if (selectedSAs.length > 0 && !selectedSAs.includes(getOrderSA(o))) return false;
    return true;
  });
}

function getActiveScopeDescription() {
  let periodeTxt = 'Semua Periode';
  if (selectedDateRange.length === 2) {
    const f = d => d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
    periodeTxt = `${f(selectedDateRange[0])} – ${f(selectedDateRange[1])}`;
  } else {
    const yr = tsYear ? tsYear.getValue() : '';
    const mo = tsMonth ? tsMonth.getValue() : '';
    if (mo && yr) periodeTxt = `${MONTH_NAMES[Number(mo) - 1]} ${yr}`;
    else if (yr) periodeTxt = `Tahun ${yr}`;
    else if (mo) periodeTxt = `Bulan ${MONTH_NAMES[Number(mo) - 1]}`;
  }
  const saTxt = selectedSAs.length > 0 ? selectedSAs.join(', ') : 'Semua SA';
  return `${periodeTxt} • ${saTxt}`;
}

// ==================== CUSTOM MULTI-SELECT SERVICE AREA ====================
function initSaMultiSelect() {
  const container = document.getElementById('saCheckboxList');
  if (!container) return;
  container.innerHTML = SA_LIST.map(sa => {
    const stoHint = SA_MAPPING[sa] ? SA_MAPPING[sa].join(', ') : 'Lainnya';
    return `
      <button type="button" onclick="toggleSaItem('${sa}')" data-sa-opt="${sa}"
        class="w-full px-2.5 py-2 rounded-md hover:bg-slate-50 flex items-center justify-between gap-2 text-left transition">
        <div class="flex items-center gap-2 min-w-0">
          <span class="sa-check-box w-4 h-4 rounded border border-slate-300 flex items-center justify-center text-[10px] text-white shrink-0"></span>
          <div class="min-w-0">
            <div class="text-xs font-semibold text-slate-800 leading-none">${sa}</div>
            <div class="text-[10px] text-slate-400 truncate mt-0.5">${stoHint}</div>
          </div>
        </div>
      </button>`;
  }).join('');
  updateSaDropdownUI();
}

function toggleSaDropdown() {
  const menu = document.getElementById('saDropdownMenu');
  const chev = document.getElementById('saChevron');
  const isHidden = menu.classList.toggle('hidden');
  chev.classList.toggle('rotate-180', !isHidden);
}

function toggleSaItem(sa) {
  selectedSAs = selectedSAs.includes(sa) ? selectedSAs.filter(x => x !== sa) : [...selectedSAs, sa];
  updateSaDropdownUI();
  onScopeFilterChanged();
}

function clearSaSelection() {
  selectedSAs = [];
  updateSaDropdownUI();
  onScopeFilterChanged();
}

function updateSaDropdownUI() {
  const label = document.getElementById('saDropdownLabel');
  if (!label) return;
  if (selectedSAs.length === 0) {
    label.textContent = 'Service Area: Semua';
    label.className = 'truncate text-slate-500';
  } else if (selectedSAs.length <= 2) {
    label.textContent = selectedSAs.join(', ');
    label.className = 'truncate text-slate-900 font-semibold';
  } else {
    label.textContent = `${selectedSAs.length} Service Area dipilih`;
    label.className = 'truncate text-red-600 font-semibold';
  }

  document.querySelectorAll('[data-sa-opt]').forEach(btn => {
    const active = selectedSAs.includes(btn.dataset.saOpt);
    const box = btn.querySelector('.sa-check-box');
    if (active) {
      box.className = 'sa-check-box w-4 h-4 rounded border border-red-600 bg-red-600 flex items-center justify-center text-[10px] text-white shrink-0';
      box.innerHTML = '<i class="fa-solid fa-check"></i>';
    } else {
      box.className = 'sa-check-box w-4 h-4 rounded border border-slate-300 bg-white flex items-center justify-center text-[10px] text-white shrink-0';
      box.innerHTML = '';
    }
  });
}

// ==================== KEYBOARD & TOMSELECT ====================
function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      document.getElementById('searchInput')?.focus();
    } else if (e.key === 'Escape') {
      closeEditDrawer();
      closeUploadModal();
      toggleMobileSidebar(false);
      document.getElementById('saDropdownMenu')?.classList.add('hidden');
    }
  });
}

function initTomSelects() {
  tsYear = new TomSelect('#filterYear', {
    options: [], allowEmptyOption: true, placeholder: 'Tahun: Semua',
    onChange: () => onScopeFilterChanged()
  });
  tsMonth = new TomSelect('#filterMonth', {
    options: MONTH_NAMES.map((m, i) => ({ value: String(i + 1), text: m })),
    allowEmptyOption: true, placeholder: 'Bulan: Semua',
    onChange: () => onScopeFilterChanged()
  });
  tsWz = new TomSelect('#filterWz', {
    options: [], allowEmptyOption: true, placeholder: 'Workzone: Semua',
    onChange: () => { currentPage = 1; renderTable(); }
  });
  tsStatus = new TomSelect('#filterStatus', {
    options: ['OPEN', 'PS', 'KENDALA', 'BELUM PI', 'CANCELED'].map(v => ({ value: v, text: v })),
    allowEmptyOption: true, placeholder: 'Status: Semua',
    onChange: () => { currentPage = 1; renderTable(); }
  });
  tsKendalaFilter = new TomSelect('#filterKendala', {
    options: KENDALA_OPTIONS, optgroups: KENDALA_OPTGROUPS, optgroupField: 'group',
    allowEmptyOption: true, placeholder: 'Sub-Kendala: Semua',
    onChange: () => { currentPage = 1; renderTable(); }
  });
  tsProduct = new TomSelect('#filterProduct', {
    options: [], allowEmptyOption: true, placeholder: 'Produk: Semua',
    onChange: () => { currentPage = 1; renderTable(); }
  });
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

// ==================== API HELPERS (JWT PROTECTED) ====================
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
    if (err.name === 'AbortError') {
      throw new Error('Timeout memuat data (>30 detik). Klik tombol Refresh.');
    }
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
    if (err.name === 'AbortError') {
      throw new Error('Request timeout (>45 detik). Coba ulangi upload.');
    }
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
    updateKPIsAndCounts();
    renderTable();
    renderTeknisiTable();
    if (!document.getElementById('viewOverview').classList.contains('hidden')) {
      renderCharts();
    }
  } catch (err) {
    Swal.fire('Gagal Memuat Data', err.message, 'error');
  }
}

function scheduleRealtimeRefresh() {
  if (isUploading) return; // Abaikan banjir event Realtime saat bulk upload berlangsung
  clearTimeout(realtimeDebounceTimer);
  realtimeDebounceTimer = setTimeout(() => {
    loadInitialData();
  }, 1500);
}

function initSupabaseRealtime() {
  if (realtimeChannel) return;
  realtimeChannel = sbClient.channel('sa-tegal-auth-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleRealtimeRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'master_teknisi' }, scheduleRealtimeRefresh)
    .subscribe();
}

// ==================== DROPDOWN, KPI & FORMATTERS ====================
function syncWorkzoneOptionsBySA() {
  const currentWz = tsWz.getValue();
  let wzList = [...new Set(allOrders.map(o => o.workzone).filter(Boolean))];
  if (selectedSAs.length > 0) {
    wzList = wzList.filter(wz => selectedSAs.includes(getOrderSA({ workzone: wz })));
  }
  wzList.sort();

  tsWz.clearOptions();
  wzList.forEach(w => tsWz.addOption({ value: w, text: w }));
  if (currentWz && !wzList.includes(currentWz)) tsWz.clear(true);
}

function refreshDropdownOptions() {
  // Populate Year options from data
  const years = [...new Set(allOrders.map(o => {
    const d = new Date(o.date_created || o.booking_date);
    return isNaN(d) ? null : d.getFullYear();
  }).filter(Boolean))].sort((a, b) => b - a);

  const prevYear = tsYear.getValue();
  tsYear.clearOptions();
  years.forEach(y => tsYear.addOption({ value: String(y), text: String(y) }));

  // Default pertama kali buka: pilih bulan & tahun terbaru yang ada di data agar tabel ringkas
  if (!periodeInitialized && allOrders.length > 0) {
    periodeInitialized = true;
    const validDates = allOrders.map(o => new Date(o.date_created || o.booking_date)).filter(d => !isNaN(d));
    if (validDates.length > 0) {
      const latest = new Date(Math.max(...validDates));
      tsYear.setValue(String(latest.getFullYear()), true);
      tsMonth.setValue(String(latest.getMonth() + 1), true);
    }
  } else if (prevYear) {
    tsYear.setValue(prevYear, true);
  }

  syncWorkzoneOptionsBySA();

  const prods = [...new Set(allOrders.map(o => o.product_name).filter(Boolean))].sort();
  tsProduct.clearOptions();
  prods.forEach(p => tsProduct.addOption({ value: p, text: p }));

  tsEditTeknisi.clearOptions();
  allTeknisi.filter(t => t.is_active).forEach(t => {
    tsEditTeknisi.addOption({ value: t.id, text: `${t.nama}${t.nik ? ' (' + t.nik + ')' : ''}` });
  });
}

function formatSLA(order) {
  const target = order.sla_target_hours || 72;
  const elapsed = parseFloat(order.sla_elapsed_hours || 0);
  if (isNaN(elapsed) || !order.sla_base_time) return `<span class="text-slate-400">-</span>`;

  const remaining = target - elapsed;
  const isDone = order.status_mapped === 'PS' || order.status_mapped === 'CANCELED';
  const absH = Math.abs(Math.floor(remaining));
  const labelTarget = target === 24 ? 'HSI 24J' : 'SLA 72J';

  if (isDone) {
    return `<div class="text-slate-500 font-medium tabular-nums">${Math.floor(elapsed)}j</div>
            <div class="text-[10px] text-slate-400">${labelTarget}</div>`;
  }
  if (remaining < 0) {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200 tabular-nums">
      OVER +${absH}j
    </span><div class="text-[10px] text-red-500 mt-0.5">${labelTarget}</div>`;
  }
  if (remaining <= (target === 24 ? 6 : 18)) {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 tabular-nums">
      Sisa ${absH}j
    </span><div class="text-[10px] text-slate-400 mt-0.5">${labelTarget}</div>`;
  }
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 tabular-nums">
    Sisa ${absH}j
  </span><div class="text-[10px] text-slate-400 mt-0.5">${labelTarget}</div>`;
}

function statusBadge(st) {
  const map = {
    'PS': { bg: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' },
    'OPEN': { bg: 'bg-blue-50 text-blue-700 border-blue-200', dot: 'bg-blue-500' },
    'KENDALA': { bg: 'bg-amber-50 text-amber-800 border-amber-200', dot: 'bg-amber-500' },
    'BELUM PI': { bg: 'bg-violet-50 text-violet-700 border-violet-200', dot: 'bg-violet-500' },
    'CANCELED': { bg: 'bg-slate-100 text-slate-500 border-slate-200', dot: 'bg-slate-400' }
  };
  const style = map[st] || { bg: 'bg-slate-100 text-slate-700 border-slate-200', dot: 'bg-slate-400' };
  return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium border ${style.bg}">
    <span class="w-1.5 h-1.5 rounded-full ${style.dot}"></span>${st}
  </span>`;
}

function fmtDate(iso) {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function updateKPIsAndCounts() {
  const scopedOrders = getScopedOrders();

  const counts = { PSB: 0, MO: 0, PDA: 0, DO: 0, LAINNYA: 0 };
  let ps = 0, open = 0, kendala = 0, belumPi = 0, overSla = 0;

  scopedOrders.forEach(o => {
    counts[o.order_category] = (counts[o.order_category] || 0) + 1;
    if (o.status_mapped === 'PS') ps++;
    else if (o.status_mapped === 'OPEN') open++;
    else if (o.status_mapped === 'KENDALA') kendala++;
    else if (o.status_mapped === 'BELUM PI') belumPi++;

    const target = o.sla_target_hours || 72;
    if (o.status_mapped !== 'PS' && o.status_mapped !== 'CANCELED' && (o.sla_elapsed_hours || 0) > target) overSla++;
  });

  document.getElementById('kpiTotal').textContent = scopedOrders.length;
  document.getElementById('kpiPs').textContent = ps;
  document.getElementById('kpiOpen').textContent = open;
  document.getElementById('kpiKendala').textContent = kendala;
  document.getElementById('kpiBelumPi').textContent = belumPi;
  document.getElementById('kpiOverSla').textContent = overSla;

  Object.keys(counts).forEach(k => {
    const el = document.getElementById('cnt' + k);
    if (el) el.textContent = counts[k];
  });
  const elAll = document.getElementById('cntALL');
  if (elAll) elAll.textContent = scopedOrders.length;
}

// ==================== APEXCHARTS (ANALYTICS OVERVIEW) ====================
function renderCharts() {
  const scopeLabel = document.getElementById('analyticsScopeLabel');
  if (scopeLabel) scopeLabel.textContent = getActiveScopeDescription();

  if (typeof ApexCharts === 'undefined') {
    console.warn('ApexCharts library tidak termuat.');
    return;
  }

  try {
    const scoped = getScopedOrders();
    const saNames = ['SA TEGAL', 'SA BREBES', 'SA PEMALANG', 'SA PEKALONGAN'];
    const psData = saNames.map(sa => scoped.filter(o => getOrderSA(o) === sa && o.status_mapped === 'PS').length);
    const openData = saNames.map(sa => scoped.filter(o => getOrderSA(o) === sa && o.status_mapped !== 'PS' && o.status_mapped !== 'CANCELED').length);

    if (chartSaBar) { chartSaBar.destroy(); chartSaBar = null; }
    chartSaBar = new ApexCharts(document.querySelector('#chartSaBar'), {
      chart: { type: 'bar', height: 300, toolbar: { show: false }, fontFamily: 'Plus Jakarta Sans, sans-serif' },
      series: [
        { name: 'PS (Complete)', data: psData },
        { name: 'Open / Kendala', data: openData }
      ],
      colors: ['#10b981', '#dc2626'],
      plotOptions: { bar: { borderRadius: 5, columnWidth: '42%' } },
      dataLabels: { enabled: false },
      xaxis: { categories: saNames, labels: { style: { colors: '#64748b', fontSize: '11px' } } },
      yaxis: { labels: { style: { colors: '#64748b', fontSize: '11px' } } },
      grid: { borderColor: '#f1f5f9', strokeDashArray: 4 },
      legend: { position: 'top', horizontalAlign: 'right', fontSize: '12px' }
    });
    chartSaBar.render();

    const statusLabels = ['PS', 'OPEN', 'KENDALA', 'BELUM PI', 'CANCELED'];
    const statusSeries = statusLabels.map(st => scoped.filter(o => o.status_mapped === st).length);

    if (chartStatusDonut) { chartStatusDonut.destroy(); chartStatusDonut = null; }
    chartStatusDonut = new ApexCharts(document.querySelector('#chartStatusDonut'), {
      chart: { type: 'donut', height: 290, fontFamily: 'Plus Jakarta Sans, sans-serif' },
      series: statusSeries,
      labels: statusLabels,
      colors: ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#94a3b8'],
      plotOptions: { pie: { donut: { size: '68%' } } },
      dataLabels: { enabled: false },
      legend: { position: 'bottom', fontSize: '11px' },
      noData: { text: 'Belum ada data pada periode ini' }
    });
    chartStatusDonut.render();

    const kendalaCounts = {};
    scoped.forEach(o => {
      if (o.kendala_sub) kendalaCounts[o.kendala_sub] = (kendalaCounts[o.kendala_sub] || 0) + 1;
    });
    const sortedKendala = Object.entries(kendalaCounts).sort((a, b) => b[1] - a[1]).slice(0, 8);

    if (chartKendalaBar) { chartKendalaBar.destroy(); chartKendalaBar = null; }
    chartKendalaBar = new ApexCharts(document.querySelector('#chartKendalaBar'), {
      chart: { type: 'bar', height: 260, toolbar: { show: false }, fontFamily: 'Plus Jakarta Sans, sans-serif' },
      series: [{ name: 'Jumlah Order', data: sortedKendala.map(x => x[1]) }],
      colors: ['#f59e0b'],
      plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: '55%' } },
      dataLabels: { enabled: true, style: { fontSize: '11px' } },
      xaxis: { categories: sortedKendala.map(x => x[0]), labels: { style: { colors: '#64748b', fontSize: '11px' } } },
      grid: { borderColor: '#f1f5f9', strokeDashArray: 4 },
      noData: { text: 'Belum ada data sub-kendala tercatat pada periode ini' }
    });
    chartKendalaBar.render();
  } catch (err) {
    console.error('Chart render error:', err);
  }
}

// ==================== RENDER TABEL ORDERS ====================
function setCategory(cat) {
  currentCategory = cat;
  currentPage = 1;
  document.querySelectorAll('.cat-tab').forEach(btn => {
    const active = btn.dataset.cat === cat;
    btn.classList.toggle('bg-white', active);
    btn.classList.toggle('text-slate-900', active);
    btn.classList.toggle('font-semibold', active);
    btn.classList.toggle('shadow-xs', active);
    btn.classList.toggle('text-slate-600', !active);
    btn.classList.toggle('font-medium', !active);
  });
  renderTable();
}

function getFilteredOrders() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const wz = tsWz.getValue();
  const st = tsStatus.getValue();
  const kd = tsKendalaFilter.getValue();
  const pr = tsProduct.getValue();

  return getScopedOrders().filter(o => {
    const sa = getOrderSA(o);
    if (currentCategory !== 'ALL' && o.order_category !== currentCategory) return false;
    if (wz && o.workzone !== wz) return false;
    if (st && o.status_mapped !== st) return false;
    if (kd && o.kendala_sub !== kd) return false;
    if (pr && o.product_name !== pr) return false;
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
    tbody.innerHTML = `<tr><td colspan="12" class="py-12 text-center text-slate-400">Tidak ada order sesuai filter periode & kriteria aktif.</td></tr>`;
  } else {
    tbody.innerHTML = slice.map((o, idx) => {
      const wos = o.workorders || [];
      const woSummary = wos.length > 1
        ? `<button type="button" onclick="toggleWoList('${o.sc_normalized}')" class="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-semibold text-slate-700 transition">
             <i class="fa-solid fa-chevron-down text-[8px]"></i> ${wos.length} Workorders
           </button>
           <div id="wo-${o.sc_normalized}" class="hidden mt-1.5 space-y-1 pl-2 border-l-2 border-slate-200">
             ${wos.map(w => `<div class="text-[11px]"><span class="font-mono font-medium text-slate-700">${w.wo_number}</span> <span class="text-slate-500">• ${w.description}</span></div>`).join('')}
           </div>`
        : (wos[0] ? `<div class="text-[11px] text-slate-500 mt-0.5"><span class="font-mono">${wos[0].wo_number}</span> • ${wos[0].description}</div>` : '');

      const secondaryTag = o.secondary_ref
        ? `<div class="text-[10px] font-mono text-amber-800 bg-amber-50 border border-amber-200/70 px-1.5 py-0.5 rounded inline-block mt-1">Ref: ${o.secondary_ref}</div>`
        : '';

      const kendalaChip = o.kendala_sub
        ? `<div class="mb-1">
             <span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">${o.kendala_sub}</span>
             <span class="text-[9px] text-slate-400 ml-1">${o.kendala_kategori || ''}</span>
           </div>` : '';

      const memoPreview = o.engineer_memo_short || o.xpro_comment
        ? `<div class="text-[10px] text-slate-400 mt-1 truncate max-w-[195px]" title="${(o.engineer_memo_short || o.xpro_comment).replace(/"/g, '&quot;')}">
             <i class="fa-regular fa-note-sticky mr-0.5"></i> ${o.engineer_memo_short || o.xpro_comment}
           </div>` : '';

      return `<tr class="hover:bg-slate-50/80 align-top transition-colors">
        <td class="py-3 px-3 text-center text-slate-400 font-mono tabular-nums">${start + idx + 1}</td>
        <td class="py-3 px-3">
          <div class="font-mono font-semibold text-slate-900">${o.sc_normalized}</div>
          ${secondaryTag}
          ${woSummary}
        </td>
        <td class="py-3 px-3">
          <div class="font-semibold text-slate-900">${o.workzone || '-'}</div>
          <div class="text-[10px] font-medium text-slate-500 mt-0.5">${getOrderSA(o)}</div>
        </td>
        <td class="py-3 px-3 font-mono text-[11px] text-slate-700">${o.odp_display || '<span class="text-slate-300">-</span>'}</td>
        <td class="py-3 px-3 font-mono text-[11px] text-slate-600 tabular-nums">${o.service_no || '-'}</td>
        <td class="py-3 px-3">${statusBadge(o.status_mapped)}</td>
        <td class="py-3 px-3">
          <div class="font-semibold text-slate-800">${o.product_name || '-'}</div>
          <div class="text-[11px] text-slate-500 truncate max-w-[160px]" title="${o.package_name || ''}">${o.package_name || '-'}</div>
        </td>
        <td class="py-3 px-3 text-[11px] tabular-nums">
          <div class="text-slate-500"><span class="text-slate-400">Cr:</span> ${fmtDate(o.date_created)}</div>
          <div class="text-slate-800 font-medium"><span class="text-slate-400 font-normal">Bk:</span> ${fmtDate(o.booking_date)}</div>
        </td>
        <td class="py-3 px-3">${formatSLA(o)}</td>
        <td class="py-3 px-3 font-medium text-slate-800">${o.teknisi_nama || '<span class="text-slate-300 font-normal">Unassigned</span>'}</td>
        <td class="py-3 px-3">
          ${kendalaChip}
          ${o.keterangan_manual ? `<div class="text-slate-700 font-medium">${o.keterangan_manual}</div>` : ''}
          ${o.detail_kendala_manual ? `<div class="text-[11px] text-red-600 mt-0.5">${o.detail_kendala_manual}</div>` : ''}
          ${!kendalaChip && !o.keterangan_manual && !o.detail_kendala_manual ? '<span class="text-slate-300">-</span>' : ''}
          ${memoPreview}
        </td>
        <td class="py-3 px-3 text-center">
          <button type="button" onclick="openEditDrawer('${o.sc_normalized}')" class="w-7 h-7 rounded-md border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-600 text-slate-600 inline-flex items-center justify-center transition" title="Detail / Edit Manual">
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
  if (o.kpro_error_code) notes.push(`<div><span class="font-semibold text-slate-900">KPRO Error:</span> ${o.kpro_error_code} / ${o.kpro_suberror_code || '-'}</div>`);
  if (o.engineer_memo_full) notes.push(`<div><span class="font-semibold text-slate-900">Engineer Memo:</span> ${o.engineer_memo_full}</div>`);
  if (o.xpro_comment) notes.push(`<div><span class="font-semibold text-slate-900">XPRO Comment:</span> ${o.xpro_comment}</div>`);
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
      box.innerHTML = `<div class="font-semibold text-slate-900">Terdeteksi: DATA BIMA</div><div class="text-slate-600 mt-0.5">${parsed.orders.length} SC unik & ${parsed.workorders.length} Workorder siap di-upsert.</div>`;
    } else if (source === 'KPRO') {
      const parsed = parseKproRows(rows);
      parsedUpload = { source, data: parsed };
      box.innerHTML = `<div class="font-semibold text-slate-900">Terdeteksi: DATA KPRO</div><div class="text-slate-600 mt-0.5">${parsed.length} SC siap memperkaya ODP, Package, Errorcode & Memo.</div>`;
    } else if (source === 'XPRO') {
      const parsed = parseXproRows(rows);
      parsedUpload = { source, data: parsed };
      box.innerHTML = `<div class="font-semibold text-slate-900">Terdeteksi: DATA XPRO</div><div class="text-slate-600 mt-0.5">${parsed.length} SC siap memperkaya LOC_ID, Package & Comment.</div>`;
    } else {
      parsedUpload = null;
      box.innerHTML = `<span class="text-red-600 font-semibold">Format header tidak dikenali sebagai BIMA, KPRO, atau XPRO.</span>`;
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
    html: '<div id="uploadProgressText" class="text-xs text-slate-600 mt-1">Menyiapkan data...</div>',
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
      Swal.fire(
        'Sinkronisasi Berhasil',
        `${parsedUpload.data.orders.length} SC & ${parsedUpload.data.workorders.length} WO berhasil disinkronkan.`,
        'success'
      );
    } else {
      const existingScSet = new Set(allOrders.map(o => o.sc_normalized));
      const allRows = parsedUpload.data;
      const rowsToSend = existingScSet.size > 0
        ? allRows.filter(r => existingScSet.has(r.sc_normalized))
        : allRows;
      const skippedLocal = allRows.length - rowsToSend.length;

      if (rowsToSend.length === 0) {
        closeUploadModal();
        return Swal.fire(
          'Tidak Ada SC Cocok',
          `Dari ${allRows.length} baris ${parsedUpload.source}, tidak ada SC yang cocok dengan data BIMA saat ini.`,
          'info'
        );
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
      Swal.fire(
        'Sinkronisasi Berhasil',
        `${totalMatched} SC berhasil diperkaya (${skippedLocal} SC di luar BIMA dilewati).`,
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
    orders: ['Monitoring Order', 'BIMA • KPRO • XPRO Unified | SLA HSI 24 Jam & Reguler 72 Jam'],
    overview: ['Analytics Overview', 'Visualisasi performa order per Service Area, Status & Sub-Kendala'],
    teknisi: ['List Teknisi', 'Manajemen data teknisi lapangan SA Tegal']
  };

  Object.entries(views).forEach(([k, id]) => {
    document.getElementById(id)?.classList.toggle('hidden', k !== view);
  });
  Object.entries(navs).forEach(([k, id]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.className = k === view
      ? 'nav-btn w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold bg-red-50 text-red-600 transition cursor-pointer'
      : 'nav-btn w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer';
  });

  document.getElementById('pageTitle').textContent = titles[view][0];
  document.getElementById('pageSubtitle').textContent = titles[view][1];
  toggleMobileSidebar(false);

  if (view === 'overview') {
    // Tunggu 60ms agar lebar container terbaca akurat oleh ApexCharts setelah unhide
    setTimeout(() => renderCharts(), 60);
  }
}

function renderTeknisiTable() {
  const isAdmin = currentUserRole === 'admin';
  const tbody = document.getElementById('teknisiTableBody');
  tbody.innerHTML = allTeknisi.map((t, i) => `
    <tr class="hover:bg-slate-50 transition-colors">
      <td class="py-2.5 px-4 text-center text-slate-400 font-mono tabular-nums">${i + 1}</td>
      <td class="py-2.5 px-4 font-mono text-slate-600">${t.nik || '<span class="text-slate-300">NULL</span>'}</td>
      <td class="py-2.5 px-4 font-semibold text-slate-900">${t.nama}</td>
      <td class="py-2.5 px-4">
        <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-medium border ${t.is_active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}">
          <span class="w-1.5 h-1.5 rounded-full ${t.is_active ? 'bg-emerald-500' : 'bg-slate-400'}"></span>
          ${t.is_active ? 'AKTIF' : 'NONAKTIF'}
        </span>
      </td>
      ${isAdmin ? `<td class="py-2.5 px-4 text-right space-x-1">
        <button type="button" onclick="openTeknisiModal('${t.id}')" class="w-7 h-7 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 inline-flex items-center justify-center"><i class="fa-solid fa-pen text-[10px]"></i></button>
        <button type="button" onclick="deleteTeknisi('${t.id}', '${t.nama}')" class="w-7 h-7 rounded-md border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-slate-600 hover:text-red-600 inline-flex items-center justify-center"><i class="fa-solid fa-trash text-[10px]"></i></button>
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
          <label class="block text-xs font-medium text-slate-600 mb-1">NIK (kosongkan jika NULL)</label>
          <input id="swalNik" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-red-600" placeholder="Contoh: 16001983" value="${existing?.nik || ''}">
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">Nama Lengkap Teknisi</label>
          <input id="swalNama" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-red-600" placeholder="NAMA LENGKAP" value="${existing?.nama || ''}">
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
