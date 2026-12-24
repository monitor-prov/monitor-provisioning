import type { Session } from '@supabase/supabase-js';
import { sbClient } from './client';
import { fetchUserProfile } from './auth.service';
import { getTodayYMD, isValidOperationalDate, normalizeSAName, toLocalYMD } from 'src/lib/kawal-logic';
import type {
  DashboardBundle,
  KpiFfgncRow,
  KpiFfgRow,
  OrderRecord,
  OrderTimHistoryRecord,
  RosterRecord,
  SyncMetadataRecord,
  TeamMemberRecord,
  TeamRecord,
  TechnicianRecord,
  Workorder,
} from 'src/types/kawal';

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

export async function fetchDashboardBundle(session: Session | null): Promise<DashboardBundle> {
  const todayStr = getTodayYMD();
  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - 90);
  const sinceStr = toLocalYMD(sinceDate);

  const rosterSinceDate = new Date();
  rosterSinceDate.setDate(rosterSinceDate.getDate() - 180);
  const rosterSinceStr = toLocalYMD(rosterSinceDate);

  const [profile, ordersRaw, wosRaw, teknisiRaw, teamsRaw, teamMembers, rosterHistory, timHistory] =
    await Promise.all([
      fetchUserProfile(session),
      fetchAllPaginated<Omit<OrderRecord, 'workorders'>>('orders', '*', (q) =>
        q.order('date_created', { ascending: false, nullsFirst: false }),
      ),
      fetchAllPaginated<Workorder>(
        'order_workorders',
        'wo_number, sc_normalized, description, wo_status',
      ),
      fetchAllPaginated<TechnicianRecord>('master_teknisi', '*', (q) =>
        q.order('nama', { ascending: true }),
      ),
      fetchAllPaginated<TeamRecord>('master_tim', '*', (q) =>
        q.order('nama_tim', { ascending: true }),
      ),
      fetchAllPaginated<TeamMemberRecord>('tim_anggota', '*'),
      fetchAllPaginated<RosterRecord>('roster_harian', '*', (q) =>
        q.gte('tanggal', rosterSinceStr).order('tanggal', { ascending: true }),
      ),
      fetchAllPaginated<OrderTimHistoryRecord>('order_tim_history', '*', (q) =>
        q.gte('tanggal', sinceStr).order('tanggal', { ascending: true }),
      ).catch(() => [] as OrderTimHistoryRecord[]),
    ]);

  const woBySc = new Map<string, Workorder[]>();
  wosRaw.forEach((w) => {
    if (!w.sc_normalized) return;
    const list = woBySc.get(w.sc_normalized) || [];
    list.push(w);
    woBySc.set(w.sc_normalized, list);
  });

  const orders: OrderRecord[] = ordersRaw.map((o) => ({
    ...o,
    effective_crm_type: o.crm_order_type_manual || o.crm_order_type || '',
    odp_display: o.odp_manual || o.odp_system || '',
    tim_display: o.tim_nama || '',
    workorders: woBySc.get(o.sc_normalized) || [],
  }));

  const teknisi: TechnicianRecord[] = teknisiRaw.map((t) => ({
    ...t,
    service_area: t.service_area ? normalizeSAName(t.service_area) : null,
  }));

  const teams: TeamRecord[] = teamsRaw.map((t) => ({
    ...t,
    homebase_sa: normalizeSAName(t.homebase_sa),
  }));

  const todayRoster = rosterHistory.filter((r) => String(r.tanggal || '').slice(0, 10) === todayStr);

  return {
    user: profile,
    orders,
    teknisi,
    teams,
    teamMembers,
    todayRoster,
    rosterHistory,
    timHistory,
  };
}

export async function fetchAnalyticsExtras(): Promise<{
  syncMeta: Record<string, string | null>;
  ffgRows: KpiFfgRow[];
  ffgncRows: KpiFfgncRow[];
}> {
  const [metaRes, ffgRes, ncRes] = await Promise.all([
    sbClient.from('sync_metadata').select('*'),
    sbClient.from('kpi_ffg').select('*'),
    sbClient.from('kpi_ffgnc').select('*'),
  ]);

  const syncMeta: Record<string, string | null> = {};
  ((metaRes.data || []) as SyncMetadataRecord[]).forEach((m) => {
    syncMeta[m.source] = isValidOperationalDate(m.last_data_date) ? m.last_data_date : null;
  });

  return {
    syncMeta,
    ffgRows: (ffgRes.data || []) as KpiFfgRow[],
    ffgncRows: (ncRes.data || []) as KpiFfgncRow[],
  };
}
