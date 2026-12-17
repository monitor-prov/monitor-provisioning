/**
 * KONFIGURASI — Wajib diisi sebelum deploy ke GitHub Pages
 */
const GAS_API_URL = 'https://script.google.com/macros/s/AKfycbyVwDuLlfLSSlq705sNf5e7Q-zyQLxNogJaH4U3kyaJBPHoGyfNcgs8Z-Ejrcg_RIJq/exec';
const SUPABASE_URL = 'https://ohloibtkhmgwhuupexwc.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_AqA03XQByyFZA4d77C6sZg_zzIe04ZO'; // Gunakan Publishable key (sb_publishable_...) atau anon key

const CRM_TYPES = ['CREATE', 'New Install', 'MODIFY', 'MIGRATE', 'DISCONNECT', 'Suspend'];
const sbClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentSession = null;
let currentUserRole = 'viewer';
let realtimeChannel = null;

let allOrders = [];
let allTeknisi = [];
let currentCategory = 'PSB';
let currentPage = 1;
const PAGE_SIZE = 50;
let activeEditSC = null;
let parsedUpload = null;

let tsWz, tsStatus, tsProduct, tsEditCrm, tsEditTeknisi;

document.addEventListener('DOMContentLoaded', async () => {
  initTomSelects();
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

function initTomSelects() {
  tsWz = new TomSelect('#filterWz', { options: [], allowEmptyOption: true, placeholder: 'Semua Workzone', onChange: () => { currentPage = 1; renderTable(); } });
  tsStatus = new TomSelect('#filterStatus', {
    options: ['OPEN', 'PS', 'KENDALA', 'BELUM PI', 'CANCELED'].map(v => ({ value: v, text: v })),
    allowEmptyOption: true, placeholder: 'Semua Status', onChange: () => { currentPage = 1; renderTable(); }
  });
  tsProduct = new TomSelect('#filterProduct', { options: [], allowEmptyOption: true, placeholder: 'Semua Produk', onChange: () => { currentPage = 1; renderTable(); } });
  tsEditCrm = new TomSelect('#editCrmType', {
    options: CRM_TYPES.map(v => ({ value: v, text: v })),
    allowEmptyOption: true, placeholder: 'Pilih CRM Order Type...'
  });
  tsEditTeknisi = new TomSelect('#editTeknisi', { options: [], allowEmptyOption: true, placeholder: 'Pilih Teknisi / Tim...' });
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
  btn.disabled = false; btn.textContent = 'Masuk ke Dashboard';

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
async function gasGet(action) {
  const token = currentSession?.access_token || '';
  const res = await fetch(`${GAS_API_URL}?action=${encodeURIComponent(action)}&token=${encodeURIComponent(token)}`);
  const data = await res.json();
  if (data.status !== 'ok') {
    if (String(data.message).includes('UNAUTHORIZED')) handleLogout();
    throw new Error(data.message);
  }
  return data;
}

async function gasPost(payloadObj) {
  const token = currentSession?.access_token || '';
  const res = await fetch(GAS_API_URL, {
    method: 'POST',
    body: JSON.stringify(Object.assign({}, payloadObj, { token }))
  });
  const data = await res.json();
  if (data.status !== 'ok') {
    if (String(data.message).includes('UNAUTHORIZED')) handleLogout();
    throw new Error(data.message);
  }
  return data;
}

async function loadInitialData() {
  try {
    const data = await gasGet('dashboard');
    currentUserRole = data.user?.role || 'viewer';
    document.getElementById('userBadge').textContent = `${data.user.full_name} (${currentUserRole.toUpperCase()})`;
    document.querySelectorAll('.admin-only').forEach(el => {
      el.classList.toggle('hidden', currentUserRole !== 'admin');
    });

    allOrders = data.orders || [];
    allTeknisi = data.teknisi || [];
    refreshDropdownOptions();
    updateKPIsAndCounts();
    renderTable();
    renderTeknisiTable();
  } catch (err) {
    Swal.fire('Gagal Memuat Data', err.message, 'error');
  }
}

function initSupabaseRealtime() {
  if (realtimeChannel) return;
  realtimeChannel = sbClient.channel('sa-tegal-auth-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => loadInitialData())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'master_teknisi' }, () => loadInitialData())
    .subscribe();
}

// ==================== DROPDOWN, KPI & FORMATTERS ====================
function refreshDropdownOptions() {
  const wzs = [...new Set(allOrders.map(o => o.workzone).filter(Boolean))].sort();
  tsWz.clearOptions();
  wzs.forEach(w => tsWz.addOption({ value: w, text: w }));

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

  if (isDone) return `<div class="text-slate-500 font-medium">${Math.floor(elapsed)}j <span class="text-[10px]">(${labelTarget})</span></div>`;
  if (remaining < 0) {
    return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
      <i class="fa-solid fa-fire text-[10px]"></i> OVER +${absH}j
    </span><div class="text-[10px] text-rose-500 mt-0.5">${labelTarget}</div>`;
  }
  if (remaining <= (target === 24 ? 6 : 18)) {
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">Sisa ${absH}j</span>
    <div class="text-[10px] text-slate-400 mt-0.5">${labelTarget}</div>`;
  }
  return `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700">Sisa ${absH}j</span>
  <div class="text-[10px] text-slate-400 mt-0.5">${labelTarget}</div>`;
}

function statusBadge(st) {
  const map = {
    'PS': 'bg-emerald-100 text-emerald-800 border-emerald-200',
    'OPEN': 'bg-sky-100 text-sky-800 border-sky-200',
    'KENDALA': 'bg-amber-100 text-amber-800 border-amber-200',
    'BELUM PI': 'bg-violet-100 text-violet-800 border-violet-200',
    'CANCELED': 'bg-slate-200 text-slate-600 border-slate-300'
  };
  return `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold border ${map[st] || 'bg-slate-100 text-slate-700'}">${st}</span>`;
}

function fmtDate(iso) {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function updateKPIsAndCounts() {
  const counts = { PSB: 0, MO: 0, PDA: 0, DO: 0, LAINNYA: 0 };
  let ps = 0, open = 0, kendala = 0, belumPi = 0, overSla = 0;

  allOrders.forEach(o => {
    counts[o.order_category] = (counts[o.order_category] || 0) + 1;
    if (o.status_mapped === 'PS') ps++;
    else if (o.status_mapped === 'OPEN') open++;
    else if (o.status_mapped === 'KENDALA') kendala++;
    else if (o.status_mapped === 'BELUM PI') belumPi++;

    const target = o.sla_target_hours || 72;
    if (o.status_mapped !== 'PS' && o.status_mapped !== 'CANCELED' && (o.sla_elapsed_hours || 0) > target) overSla++;
  });

  document.getElementById('kpiTotal').textContent = allOrders.length;
  document.getElementById('kpiPs').textContent = ps;
  document.getElementById('kpiOpen').textContent = open;
  document.getElementById('kpiKendala').textContent = kendala;
  document.getElementById('kpiBelumPi').textContent = belumPi;
  document.getElementById('kpiOverSla').textContent = overSla;

  Object.keys(counts).forEach(k => {
    const el = document.getElementById('cnt' + k);
    if (el) el.textContent = counts[k];
  });
}

// ==================== RENDER TABEL ORDERS ====================
function setCategory(cat) {
  currentCategory = cat;
  currentPage = 1;
  document.querySelectorAll('.cat-tab').forEach(btn => {
    const active = btn.dataset.cat === cat;
    btn.classList.toggle('bg-white', active);
    btn.classList.toggle('text-slate-900', active);
    btn.classList.toggle('shadow-sm', active);
    btn.classList.toggle('text-slate-600', !active);
  });
  renderTable();
}

function getFilteredOrders() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const wz = tsWz.getValue();
  const st = tsStatus.getValue();
  const pr = tsProduct.getValue();

  return allOrders.filter(o => {
    if (currentCategory !== 'ALL' && o.order_category !== currentCategory) return false;
    if (wz && o.workzone !== wz) return false;
    if (st && o.status_mapped !== st) return false;
    if (pr && o.product_name !== pr) return false;
    if (q) {
      const hay = [o.sc_normalized, o.secondary_ref, o.service_no, o.customer_name, o.odp_display, o.teknisi_nama,
        ...(o.workorders || []).map(w => w.wo_number + ' ' + w.description)].join(' ').toLowerCase();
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
    tbody.innerHTML = `<tr><td colspan="12" class="py-10 text-center text-slate-400">Tidak ada order sesuai filter.</td></tr>`;
  } else {
    tbody.innerHTML = slice.map((o, idx) => {
      const wos = o.workorders || [];
      const woSummary = wos.length > 1
        ? `<button onclick="toggleWoList('${o.sc_normalized}')" class="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 hover:underline">
             <i class="fa-solid fa-chevron-down text-[9px]"></i> ${wos.length} Workorders
           </button>
           <div id="wo-${o.sc_normalized}" class="hidden mt-1.5 space-y-1 pl-2 border-l-2 border-sky-200">
             ${wos.map(w => `<div class="text-[11px]"><span class="font-mono font-semibold text-slate-700">${w.wo_number}</span>: <span class="text-slate-600">${w.description}</span></div>`).join('')}
           </div>`
        : (wos[0] ? `<div class="text-[11px] text-slate-500 mt-0.5"><span class="font-mono">${wos[0].wo_number}</span> • ${wos[0].description}</div>` : '');

      const secondaryTag = o.secondary_ref
        ? `<div class="text-[10px] font-mono text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded inline-block mt-0.5">Ref: ${o.secondary_ref}</div>`
        : '';

      const memoPreview = o.engineer_memo_short || o.xpro_comment
        ? `<div class="text-[10px] text-slate-500 mt-1 truncate max-w-[180px]" title="${(o.engineer_memo_short || o.xpro_comment).replace(/"/g, '&quot;')}">
             <i class="fa-regular fa-comment-dots text-sky-500"></i> ${o.engineer_memo_short || o.xpro_comment}
           </div>` : '';

      return `<tr class="hover:bg-slate-50/80 align-top">
        <td class="py-3 px-3 text-center text-slate-400 font-mono">${start + idx + 1}</td>
        <td class="py-3 px-3">
          <div class="font-mono font-bold text-slate-800">${o.sc_normalized}</div>
          ${secondaryTag}
          ${woSummary}
        </td>
        <td class="py-3 px-3 font-semibold text-slate-700">${o.workzone || '-'}</td>
        <td class="py-3 px-3 font-mono text-[11px] text-slate-700">${o.odp_display || '<span class="text-slate-300">Belum ada</span>'}</td>
        <td class="py-3 px-3 font-mono text-[11px] text-slate-600">${o.service_no || '-'}</td>
        <td class="py-3 px-3">${statusBadge(o.status_mapped)}</td>
        <td class="py-3 px-3">
          <div class="font-semibold text-slate-800">${o.product_name || '-'}</div>
          <div class="text-[11px] text-slate-500 truncate max-w-[160px]" title="${o.package_name || ''}">${o.package_name || '-'}</div>
        </td>
        <td class="py-3 px-3 text-[11px]">
          <div class="text-slate-600"><span class="text-slate-400">Cr:</span> ${fmtDate(o.date_created)}</div>
          <div class="text-sky-700 font-medium"><span class="text-slate-400">Bk:</span> ${fmtDate(o.booking_date)}</div>
        </td>
        <td class="py-3 px-3">${formatSLA(o)}</td>
        <td class="py-3 px-3 font-medium text-slate-800">${o.teknisi_nama || '<span class="text-slate-300 italic">Belum di-assign</span>'}</td>
        <td class="py-3 px-3">
          <div class="font-medium text-slate-700">${o.keterangan_manual || '-'}</div>
          <div class="text-[11px] text-rose-600">${o.detail_kendala_manual || ''}</div>
          ${memoPreview}
        </td>
        <td class="py-3 px-3 text-center">
          <button onclick="openEditDrawer('${o.sc_normalized}')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-sky-100 hover:text-sky-700 text-slate-600 transition" title="Detail / Edit Manual">
            <i class="fa-solid ${currentUserRole === 'admin' ? 'fa-pen-to-square' : 'fa-eye'}"></i>
          </button>
        </td>
      </tr>`;
    }).join('');
  }

  document.getElementById('tableInfo').textContent = `Menampilkan ${slice.length} dari ${filtered.length} order`;
  document.getElementById('pageIndicator').textContent = `${currentPage} / ${totalPages}`;
}

function toggleWoList(sc) {
  const el = document.getElementById('wo-' + sc);
  if (el) el.classList.toggle('hidden');
}

function changePage(delta) {
  currentPage = Math.max(1, currentPage + delta);
  renderTable();
}

// ==================== EDIT MANUAL DRAWER ====================
function openEditDrawer(sc) {
  const o = allOrders.find(x => x.sc_normalized === sc);
  if (!o) return;
  activeEditSC = sc;
  document.getElementById('drawerScTitle').textContent = `${o.sc_normalized} (${o.workzone || '-'})`;
  document.getElementById('drawerSubTitle').textContent = o.customer_name || 'Customer';

  const notesBox = document.getElementById('drawerSystemNotes');
  const notes = [];
  if (o.kpro_error_code) notes.push(`<div><strong>KPRO Error:</strong> ${o.kpro_error_code} / ${o.kpro_suberror_code || '-'}</div>`);
  if (o.engineer_memo_full) notes.push(`<div><strong>Engineer Memo (KPRO):</strong> <span class="text-slate-600">${o.engineer_memo_full}</span></div>`);
  if (o.xpro_comment) notes.push(`<div><strong>Comment (XPRO):</strong> <span class="text-slate-600">${o.xpro_comment}</span></div>`);
  notesBox.innerHTML = notes.join('');
  notesBox.classList.toggle('hidden', notes.length === 0);

  tsEditCrm.setValue(o.effective_crm_type || '');
  document.getElementById('editOdp').value = o.odp_manual || o.odp_system || '';
  tsEditTeknisi.setValue(o.teknisi_id || '');
  document.getElementById('editKeterangan').value = o.keterangan_manual || '';
  document.getElementById('editKendala').value = o.detail_kendala_manual || '';

  // Disable input jika role = viewer
  const readOnly = currentUserRole !== 'admin';
  ['editOdp', 'editKeterangan', 'editKendala'].forEach(id => document.getElementById(id).disabled = readOnly);
  readOnly ? tsEditCrm.disable() : tsEditCrm.enable();
  readOnly ? tsEditTeknisi.disable() : tsEditTeknisi.enable();

  document.getElementById('editDrawer').classList.remove('hidden');
}

function closeEditDrawer() { document.getElementById('editDrawer').classList.add('hidden'); }

async function saveManualUpdate() {
  const tekId = tsEditTeknisi.getValue() || null;
  const tekObj = allTeknisi.find(t => t.id === tekId);
  const payload = {
    crm_order_type_manual: tsEditCrm.getValue() || null,
    odp_manual: document.getElementById('editOdp').value.trim() || null,
    teknisi_id: tekId,
    teknisi_nama: tekObj ? tekObj.nama : null,
    keterangan_manual: document.getElementById('editKeterangan').value.trim() || null,
    detail_kendala_manual: document.getElementById('editKendala').value.trim() || null
  };

  Swal.fire({ title: 'Menyimpan...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
  try {
    await gasPost({ action: 'update_manual', sc_normalized: activeEditSC, payload });
    closeEditDrawer();
    await loadInitialData();
    Swal.fire({ icon: 'success', title: 'Tersimpan', timer: 1100, showConfirmButton: false });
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
      box.innerHTML = `<strong>Terdeteksi: DATA BIMA</strong><br/>${parsed.orders.length} SC unik & ${parsed.workorders.length} Workorder siap di-upsert ke Supabase.`;
    } else if (source === 'KPRO') {
      const parsed = parseKproRows(rows);
      parsedUpload = { source, data: parsed };
      box.innerHTML = `<strong>Terdeteksi: DATA KPRO</strong><br/>${parsed.length} SC siap melengkapi ODP, Package, Errorcode & Memo.`;
    } else if (source === 'XPRO') {
      const parsed = parseXproRows(rows);
      parsedUpload = { source, data: parsed };
      box.innerHTML = `<strong>Terdeteksi: DATA XPRO</strong><br/>${parsed.length} SC (dinormalisasi ke SC*) siap melengkapi LOC_ID, Package & Comment.`;
    } else {
      parsedUpload = null;
      box.innerHTML = `<span class="text-rose-600 font-semibold">Format header tidak dikenali sebagai BIMA, KPRO, atau XPRO.</span>`;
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
  Swal.fire({ title: `Mengunggah ${parsedUpload.source}...`, text: 'Sedang sinkronisasi ke Supabase', allowOutsideClick: false, didOpen: () => Swal.showLoading() });

  try {
    const body = parsedUpload.source === 'BIMA'
      ? { action: 'upsert_bima', orders: parsedUpload.data.orders, workorders: parsedUpload.data.workorders }
      : { action: 'enrich_orders', rows: parsedUpload.data };

    const out = await gasPost(body);
    closeUploadModal();
    await loadInitialData();
    const msg = parsedUpload.source === 'BIMA'
      ? `${out.orders_processed} SC & ${out.wo_processed} WO berhasil disinkronkan.`
      : `${out.matched} SC berhasil diperkaya (${out.skipped} SC luar BIMA dilewati).`;
    Swal.fire('Sinkronisasi Berhasil', msg, 'success');
  } catch (err) {
    Swal.fire('Gagal Upload', err.message, 'error');
  }
}

// ==================== VIEW & CRUD MASTER TEKNISI ====================
function switchView(view) {
  const isOrders = view === 'orders';
  document.getElementById('viewOrders').classList.toggle('hidden', !isOrders);
  document.getElementById('viewTeknisi').classList.toggle('hidden', isOrders);
  document.getElementById('btnViewOrders').className = isOrders
    ? 'px-3 py-2 rounded-lg text-xs font-semibold bg-sky-600 text-white flex items-center gap-1.5'
    : 'px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1.5';
  document.getElementById('btnViewTeknisi').className = !isOrders
    ? 'px-3 py-2 rounded-lg text-xs font-semibold bg-sky-600 text-white flex items-center gap-1.5'
    : 'px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1.5';
}

function renderTeknisiTable() {
  const isAdmin = currentUserRole === 'admin';
  const tbody = document.getElementById('teknisiTableBody');
  tbody.innerHTML = allTeknisi.map((t, i) => `
    <tr class="hover:bg-slate-50">
      <td class="py-2.5 px-3 text-center text-slate-400 font-mono">${i + 1}</td>
      <td class="py-2.5 px-3 font-mono text-slate-600">${t.nik || '<span class="text-slate-300">NULL</span>'}</td>
      <td class="py-2.5 px-3 font-semibold text-slate-800">${t.nama}</td>
      <td class="py-2.5 px-3">
        <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${t.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'}">
          ${t.is_active ? 'AKTIF' : 'NONAKTIF'}
        </span>
      </td>
      ${isAdmin ? `<td class="py-2.5 px-3 text-right space-x-1">
        <button onclick="openTeknisiModal('${t.id}')" class="px-2 py-1 rounded bg-slate-100 hover:bg-sky-100 text-sky-700"><i class="fa-solid fa-pen"></i></button>
        <button onclick="deleteTeknisi('${t.id}', '${t.nama}')" class="px-2 py-1 rounded bg-slate-100 hover:bg-rose-100 text-rose-700"><i class="fa-solid fa-trash"></i></button>
      </td>` : ''}
    </tr>
  `).join('');
}

async function openTeknisiModal(editId = null) {
  const existing = editId ? allTeknisi.find(t => t.id === editId) : null;
  const { value: formValues } = await Swal.fire({
    title: existing ? 'Edit Teknisi' : 'Tambah Teknisi Baru',
    html: `
      <input id="swalNik" class="swal2-input text-sm" placeholder="NIK (kosongkan jika NULL)" value="${existing?.nik || ''}">
      <input id="swalNama" class="swal2-input text-sm" placeholder="Nama Lengkap Teknisi" value="${existing?.nama || ''}">
    `,
    focusConfirm: false,
    showCancelButton: true,
    confirmButtonText: 'Simpan',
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
    confirmButtonColor: '#e11d48',
    confirmButtonText: 'Ya, Hapus'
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
