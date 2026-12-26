import type { Session } from '@supabase/supabase-js';
import { sbClient } from './client';
import { fetchUserProfile } from './auth.service';
import { formatLoginDisplay } from 'src/lib/roles';
import {
  getTodayYMD,
  isValidOperationalDate,
  normalizeSAName,
  SA_MAPPING,
  toLocalYMD,
} from 'src/lib/kawal-logic';
import type {
  KpiFfgncRow,
  KpiFfgRow,
  OrderRecord,
  OrderTimHistoryRecord,
  RosterRecord,
  SyncMetadataRecord,
  TeamMemberRecord,
  TeamRecord,
  TechnicianRecord,
  UserProfile,
  Workorder,
} from 'src/types/kawal';

// Kolom inti tabel orders tanpa teks memo panjang (engineer_memo_full, xpro_memo, xpro_comment, sc_raw_bima)
// Menghemat ~35-45% ukuran JSON setiap fetch; memo penuh diambil on-demand saat Drawer Detail Order dibuka.
const ORDERS_SLIM_COLUMNS = [
  'sc_normalized',
  'secondary_ref',
  'service_no',
  'customer_name',
  'contact_number',
  'address',
  'latitude_ins',
  'longitude_ins',
  'updated_by_name',
  'updated_by_role',
  'workzone',
  'product_name',
  'package_name',
  'crm_order_type',
  'crm_order_type_manual',
  'odp_system',
  'odp_manual',
  'raw_status',
  'status_mapped',
  'status_kpro',
  'status_xpro',
  'xpro_kelompok_status',
  'status_manual',
  'date_created',
  'booking_date',
  'booking_date_xpro',
  'status_date',
  'status_date_kpro',
  'last_updated_xpro',
  'ps_date_kpro',
  'ps_date_xpro',
  'ps_date_manual',
  'fallout_date_kpro',
  'updated_at',
  'sla_elapsed_hours',
  'tim_id',
  'tim_nama',
  'teknisi_id',
  'teknisi_nama',
  'kendala_kategori',
  'kendala_sub',
  'keterangan_manual',
  'detail_kendala_manual',
  'kpro_error_code',
  'kpro_suberror_code',
  'xpro_suberror',
  'engineer_memo_short',
].join(',');

const TIM_HISTORY_SLIM_COLUMNS =
  'tanggal,sc_normalized,tim_id,tim_nama,teknisi_id,teknisi_nama,status_snapshot,kendala_sub,keterangan';

const ROSTER_SLIM_COLUMNS = 'tanggal,teknisi_id,tim_id,status_hadir,catatan';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchAllPaginated<T>(
  table: string,
  selectCols = '*',
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildQueryFn?: (q: any) => any,
  pageSize = 1000,
): Promise<T[]> {
  const allRows: T[] = [];
  let from = 0;
  while (true) {
    let q = sbClient.from(table).select(selectCols).range(from, from + pageSize - 1);
    if (buildQueryFn) q = buildQueryFn(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    const batch = (data || []) as T[];
    for (let i = 0; i < batch.length; i++) allRows.push(batch[i]);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return allRows;
}

function hydrateOrderRecords(
  ordersRaw: Omit<OrderRecord, 'workorders'>[],
  wosRaw: Workorder[],
): OrderRecord[] {
  const woBySc = new Map<string, Workorder[]>();
  wosRaw.forEach((w) => {
    if (!w.sc_normalized) return;
    const list = woBySc.get(w.sc_normalized) || [];
    list.push(w);
    woBySc.set(w.sc_normalized, list);
  });

  return ordersRaw.map((o) => ({
    ...o,
    effective_crm_type: o.crm_order_type_manual || o.crm_order_type || '',
    odp_display: o.odp_manual || o.odp_system || '',
    tim_display: o.tim_nama || '',
    workorders: woBySc.get(o.sc_normalized) || [],
  }));
}

export function getWorkzonesForServiceArea(serviceArea?: string | null): string[] | null {
  if (!serviceArea) return null;
  const norm = normalizeSAName(serviceArea);
  const stos = SA_MAPPING[norm];
  return stos && stos.length > 0 ? stos : null;
}

export async function fetchOrdersRawSlim(options?: {
  workzones?: string[] | null;
  excludeWorkzones?: string[] | null;
  timId?: string | null;
  timNama?: string | null;
  teknisiId?: string | null;
  updatedSince?: string | null;
}): Promise<Omit<OrderRecord, 'workorders'>[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyFilters = (q: any) => {
    let next = q;
    if (options?.workzones && options.workzones.length > 0) {
      next = next.in('workzone', options.workzones);
    }
    if (options?.excludeWorkzones && options.excludeWorkzones.length > 0) {
      next = next.not('workzone', 'in', `(${options.excludeWorkzones.join(',')})`);
    }
    if (options?.timId) {
      const orParts: string[] = [`tim_id.eq.${options.timId}`];
      if (options.timNama) {
        const safeName = options.timNama.replace(/[(),]/g, '');
        if (safeName) orParts.push(`tim_nama.ilike.${safeName}`);
      }
      if (options.teknisiId) {
        orParts.push(`teknisi_id.eq.${options.teknisiId}`);
      }
      next = orParts.length > 1 ? next.or(orParts.join(',')) : next.eq('tim_id', options.timId);
    } else if (options?.teknisiId) {
      next = next.eq('teknisi_id', options.teknisiId);
    }
    if (options?.updatedSince) {
      next = next.gte('updated_at', options.updatedSince);
    }
    return next.order('date_created', { ascending: false, nullsFirst: false });
  };

  try {
    return await fetchAllPaginated<Omit<OrderRecord, 'workorders'>>(
      'orders',
      ORDERS_SLIM_COLUMNS,
      applyFilters,
    );
  } catch (err) {
    // Fallback aman bila ada 1 kolom opsional yang belum tersedia di skema DB
    const msg = err instanceof Error ? err.message : '';
    if (/column|does not exist|schema cache/i.test(msg)) {
      return fetchAllPaginated<Omit<OrderRecord, 'workorders'>>('orders', '*', applyFilters);
    }
    throw err;
  }
}

export async function fetchWorkordersForScs(scList: string[]): Promise<Workorder[]> {
  const uniqueScs = Array.from(new Set(scList.filter(Boolean)));
  if (uniqueScs.length === 0) return [];

  const CHUNK_SIZE = 200;
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueScs.length; i += CHUNK_SIZE) {
    chunks.push(uniqueScs.slice(i, i + CHUNK_SIZE));
  }

  const all: Workorder[] = [];
  const CONCURRENCY = 4;
  for (let i = 0; i < chunks.length; i += CONCURRENCY) {
    const batch = chunks.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (chunk) => {
        const { data, error } = await sbClient
          .from('order_workorders')
          .select('wo_number,sc_normalized,description,wo_status')
          .in('sc_normalized', chunk);
        if (error) throw new Error(`order_workorders: ${error.message}`);
        return (data || []) as Workorder[];
      }),
    );
    results.forEach((rows) => {
      for (let j = 0; j < rows.length; j++) all.push(rows[j]);
    });
  }
  return all;
}

export async function fetchSyncMetadataOnly(): Promise<Record<string, string | null>> {
  const { data } = await sbClient.from('sync_metadata').select('source,last_data_date');
  const syncMeta: Record<string, string | null> = {};
  ((data || []) as SyncMetadataRecord[]).forEach((m) => {
    syncMeta[m.source] = isValidOperationalDate(m.last_data_date) ? m.last_data_date : null;
  });
  return syncMeta;
}

export async function fetchMasterTeknisiOnly(): Promise<TechnicianRecord[]> {
  const raw = await fetchAllPaginated<TechnicianRecord>(
    'master_teknisi',
    'id,nik,nama,service_area,is_active',
    (q) => q.order('nama', { ascending: true }),
  );
  return raw.map((t) => ({
    ...t,
    service_area: t.service_area ? normalizeSAName(t.service_area) : null,
  }));
}

export async function fetchMasterTeamsOnly(): Promise<{
  teams: TeamRecord[];
  teamMembers: TeamMemberRecord[];
}> {
  const [teamsRaw, teamMembers] = await Promise.all([
    fetchAllPaginated<TeamRecord>(
      'master_tim',
      'id,nama_tim,homebase_sa,sto,mitra,is_active',
      (q) => q.order('nama_tim', { ascending: true }),
    ),
    fetchAllPaginated<TeamMemberRecord>('tim_anggota', 'tim_id,teknisi_id,peran'),
  ]);
  return {
    teams: teamsRaw.map((t) => ({ ...t, homebase_sa: normalizeSAName(t.homebase_sa) })),
    teamMembers,
  };
}

export interface InitialDashboardResult {
  user: UserProfile;
  orders: OrderRecord[];
  teknisi: TechnicianRecord[];
  teams: TeamRecord[];
  teamMembers: TeamMemberRecord[];
  todayRoster: RosterRecord[];
  syncMeta: Record<string, string | null>;
  isScopedOrders: boolean;
  scopedWorkzones: string[] | null;
  scopedTimId: string | null;
  scopedTimNama: string | null;
  scopedTeknisiId: string | null;
  syncedAt: string;
}

/**
 * Initial load super hemat Egress:
 * - Hanya mengambil kolom slim tabel orders (tanpa memo 600 karakter)
 * - Role service_area: hanya menarik order & WO untuk STO SA miliknya (hemat ~75%)
 * - Role teknisi: hanya menarik order & WO untuk tim aktifnya hari ini (hemat ~98%)
 * - Roster hanya menarik HARI INI saja (180 hari lazy-load saat buka Analisa Tim / Tim & Roster)
 * - order_tim_history & kpi_ffg/kpi_ffgnc TIDAK ditarik saat login (lazy-load sesuai halaman)
 */
export async function fetchInitialDashboardBundle(
  session: Session | null,
  knownProfile?: UserProfile | null,
): Promise<InitialDashboardResult> {
  const todayStr = getTodayYMD();
  const syncedAt = new Date().toISOString();

  // Langkah 1: Profile + tabel master ringan + roster hari ini + sync_metadata
  const [profile, teknisi, teamsBundle, todayRoster, syncMeta] = await Promise.all([
    knownProfile ? Promise.resolve(knownProfile) : fetchUserProfile(session),
    fetchMasterTeknisiOnly(),
    fetchMasterTeamsOnly(),
    fetchAllPaginated<RosterRecord>('roster_harian', ROSTER_SLIM_COLUMNS, (q) =>
      q.eq('tanggal', todayStr),
    ),
    fetchSyncMetadataOnly(),
  ]);

  const { teams, teamMembers } = teamsBundle;

  // Tentukan scope query server berdasarkan role
  let scopedWorkzones: string[] | null = null;
  let scopedTimId: string | null = null;
  let scopedTimNama: string | null = null;
  let scopedTeknisiId: string | null = null;
  let isScopedOrders = false;

  if (profile.role === 'service_area' && profile.service_area) {
    scopedWorkzones = getWorkzonesForServiceArea(profile.service_area);
    isScopedOrders = Boolean(scopedWorkzones && scopedWorkzones.length > 0);
  } else if (profile.role === 'teknisi') {
    isScopedOrders = true;
    const loginLocal = formatLoginDisplay(profile.email).trim().toLowerCase();
    const normFullName = String(profile.full_name || '').trim().toUpperCase();

    const matchedTek =
      (profile.teknisi_id
        ? teknisi.find((t) => String(t.id) === String(profile.teknisi_id))
        : null) ||
      (loginLocal
        ? teknisi.find((t) => String(t.nik || '').trim().toLowerCase() === loginLocal)
        : null) ||
      (normFullName
        ? teknisi.find((t) => String(t.nama || '').trim().toUpperCase() === normFullName)
        : null) ||
      null;

    const tekId = matchedTek ? String(matchedTek.id) : profile.teknisi_id ? String(profile.teknisi_id) : null;
    scopedTeknisiId = tekId;

    if (tekId) {
      const todayRec = todayRoster.find((r) => String(r.teknisi_id) === tekId);
      if (todayRec?.tim_id) {
        scopedTimId = String(todayRec.tim_id);
      } else {
        const mem = teamMembers.find((m) => String(m.teknisi_id) === tekId);
        scopedTimId = mem?.tim_id ? String(mem.tim_id) : null;
      }
      if (scopedTimId) {
        const matchedTeam = teams.find((t) => String(t.id) === scopedTimId);
        scopedTimNama = matchedTeam?.nama_tim || null;
      }
    }
    if (!scopedTimId && profile.service_area) {
      scopedWorkzones = getWorkzonesForServiceArea(profile.service_area);
    }
  }

  // Langkah 2: Ambil orders + workorders sesuai scope
  let ordersRaw: Omit<OrderRecord, 'workorders'>[] = [];
  let wosRaw: Workorder[] = [];

  if (profile.role === 'teknisi' && !scopedTimId && !scopedTeknisiId && !scopedWorkzones) {
    ordersRaw = [];
    wosRaw = [];
  } else if (isScopedOrders) {
    ordersRaw = await fetchOrdersRawSlim({
      workzones: scopedTimId ? null : scopedWorkzones,
      timId: scopedTimId,
      timNama: scopedTimNama,
      teknisiId: scopedTeknisiId,
    });
    wosRaw = await fetchWorkordersForScs(ordersRaw.map((o) => o.sc_normalized));
  } else {
    [ordersRaw, wosRaw] = await Promise.all([
      fetchOrdersRawSlim(),
      fetchAllPaginated<Workorder>(
        'order_workorders',
        'wo_number,sc_normalized,description,wo_status',
      ),
    ]);
  }

  const orders = hydrateOrderRecords(ordersRaw, wosRaw);

  return {
    user: profile,
    orders,
    teknisi,
    teams,
    teamMembers,
    todayRoster,
    syncMeta,
    isScopedOrders,
    scopedWorkzones,
    scopedTimId,
    scopedTimNama,
    scopedTeknisiId,
    syncedAt,
  };
}

/**
 * Memperluas orders dari 1 SA menjadi seluruh 4 SA (khusus saat user service_area membuka Analytics).
 * Hanya mengunduh 3 SA sisanya agar tidak mendownload ulang SA miliknya.
 */
export async function fetchRemainingOrdersOutsideWorkzones(
  alreadyLoadedWorkzones: string[],
): Promise<OrderRecord[]> {
  const ordersRaw = await fetchOrdersRawSlim({ excludeWorkzones: alreadyLoadedWorkzones });
  const wosRaw = await fetchWorkordersForScs(ordersRaw.map((o) => o.sc_normalized));
  return hydrateOrderRecords(ordersRaw, wosRaw);
}

/**
 * Delta Sync pasca upload Python (sync_metadata berubah):
 * Hanya menarik baris orders yang updated_at >= sinceIso beserta workorders-nya.
 */
export async function fetchDeltaOrdersSince(options: {
  sinceIso: string;
  workzones?: string[] | null;
  timId?: string | null;
  timNama?: string | null;
  teknisiId?: string | null;
}): Promise<{ changedOrders: OrderRecord[]; syncMeta: Record<string, string | null>; syncedAt: string }> {
  const syncedAt = new Date().toISOString();
  // Beri overlap aman 5 detik untuk clock skew antar server
  const sinceDate = new Date(new Date(options.sinceIso).getTime() - 5_000);
  const safeSince = isNaN(sinceDate.getTime()) ? options.sinceIso : sinceDate.toISOString();

  const [ordersRaw, syncMeta] = await Promise.all([
    fetchOrdersRawSlim({
      workzones: options.timId ? null : options.workzones,
      timId: options.timId,
      timNama: options.timNama,
      teknisiId: options.teknisiId,
      updatedSince: safeSince,
    }),
    fetchSyncMetadataOnly(),
  ]);

  const wosRaw =
    ordersRaw.length > 0
      ? await fetchWorkordersForScs(ordersRaw.map((o) => o.sc_normalized))
      : [];

  return {
    changedOrders: hydrateOrderRecords(ordersRaw, wosRaw),
    syncMeta,
    syncedAt,
  };
}

/**
 * On-demand detail untuk 1 order saat OrderEditDrawer dibuka:
 * - Mengambil memo teks panjang (engineer_memo_full, xpro_memo, xpro_comment) untuk 1 SC saja
 * - Jika order_tim_history global belum dimuat, mengambil riwayat tim khusus 1 SC itu saja (< 1 KB)
 */
export async function fetchSingleOrderDetail(
  scNormalized: string,
  includeHistory: boolean,
): Promise<{
  memoPatch: Partial<OrderRecord> | null;
  historyRows: OrderTimHistoryRecord[] | null;
}> {
  const memoPromise = sbClient
    .from('orders')
    .select('engineer_memo_full,xpro_memo,xpro_comment')
    .eq('sc_normalized', scNormalized)
    .maybeSingle();

  const histPromise = includeHistory
    ? sbClient
        .from('order_tim_history')
        .select(TIM_HISTORY_SLIM_COLUMNS)
        .eq('sc_normalized', scNormalized)
        .order('tanggal', { ascending: true })
    : Promise.resolve({ data: null, error: null });

  const [memoRes, histRes] = await Promise.all([memoPromise, histPromise]);

  const memoPatch =
    !memoRes.error && memoRes.data ? (memoRes.data as Partial<OrderRecord>) : null;
  const historyRows =
    includeHistory && !histRes.error && Array.isArray(histRes.data)
      ? (histRes.data as OrderTimHistoryRecord[])
      : null;

  return { memoPatch, historyRows };
}

/**
 * Lazy-load order_tim_history (90 hari, slim columns) — hanya dipanggil 1x saat membuka Analisa Tim.
 */
export async function fetchTimHistoryAll(days = 90): Promise<OrderTimHistoryRecord[]> {
  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - days);
  const sinceStr = toLocalYMD(sinceDate);

  return fetchAllPaginated<OrderTimHistoryRecord>(
    'order_tim_history',
    TIM_HISTORY_SLIM_COLUMNS,
    (q) => q.gte('tanggal', sinceStr).order('tanggal', { ascending: true }),
  ).catch(() => [] as OrderTimHistoryRecord[]);
}

/**
 * Lazy-load roster_harian (180 hari, slim columns) — hanya dipanggil 1x saat membuka Analisa Tim / Tim & Roster.
 */
export async function fetchRosterHistoryAll(days = 180): Promise<RosterRecord[]> {
  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - days);
  const sinceStr = toLocalYMD(sinceDate);

  return fetchAllPaginated<RosterRecord>('roster_harian', ROSTER_SLIM_COLUMNS, (q) =>
    q.gte('tanggal', sinceStr).order('tanggal', { ascending: true }),
  );
}

/**
 * Lazy-load KPI FFG & FFGNC — hanya dipanggil saat membuka halaman Analytics.
 */
export async function fetchAnalyticsExtras(): Promise<{
  syncMeta: Record<string, string | null>;
  ffgRows: KpiFfgRow[];
  ffgncRows: KpiFfgncRow[];
}> {
  const [syncMeta, ffgRows, ffgncRows] = await Promise.all([
    fetchSyncMetadataOnly(),
    fetchAllPaginated<KpiFfgRow>('kpi_ffg', '*').catch(() => [] as KpiFfgRow[]),
    fetchAllPaginated<KpiFfgncRow>('kpi_ffgnc', '*').catch(() => [] as KpiFfgncRow[]),
  ]);

  return { syncMeta, ffgRows, ffgncRows };
}
