import type {
  KpiFfgncRow,
  KpiFfgRow,
  OrderRecord,
  PsBucket,
} from 'src/types/kawal';
import {
  getEffectiveBookingDate,
  getEffectivePsDate,
  getEffectiveStatus,
  getEffectiveStatusDate,
  getEffectiveStatusInfo,
  getOrderSA,
  getOrderSaUnified,
  getPsBucket,
  isValidOperationalDate,
  MONTH_NAMES,
  needsWorkfailAttention,
  SA_ANALYTICS_ORDER,
  STO_TO_SA,
  toTimeMs,
} from './kawal-logic';
import { isKproOfficialPs, isKproPsbIndihome } from './kpi-logic';

export const PS_RE_DAILY_TARGET = 86.24;
export const DAY_SHORT_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] as const;

export const SA_BUCKETS_ORDER: PsBucket[] = [
  'INDIHOME',
  'HSI',
  'DATIN',
  'TIF',
  'ORBIT',
  'PDA',
  'MO',
  'DO',
  'LAINNYA',
];

export const SA_BUCKET_META: Record<
  PsBucket,
  { label: string; accent: string; group: 'PSB_UTAMA' | 'NON_PSB' }
> = {
  INDIHOME: { label: 'IndiHome', accent: '#5d87ff', group: 'PSB_UTAMA' },
  HSI: { label: 'HSI', accent: '#0ea5e9', group: 'PSB_UTAMA' },
  DATIN: { label: 'DATIN', accent: '#6366f1', group: 'PSB_UTAMA' },
  TIF: { label: 'TIF', accent: '#8b5cf6', group: 'PSB_UTAMA' },
  ORBIT: { label: 'Orbit', accent: '#06b6d4', group: 'PSB_UTAMA' },
  PDA: { label: 'PDA', accent: '#f59e0b', group: 'NON_PSB' },
  MO: { label: 'MO', accent: '#ec4899', group: 'NON_PSB' },
  DO: { label: 'DO', accent: '#64748b', group: 'NON_PSB' },
  LAINNYA: { label: 'Lainnya', accent: '#94a3b8', group: 'NON_PSB' },
};

export type DayBucket = 'PS' | 'OGP' | 'KENDALA' | 'OPEN' | 'OTHER' | null;

function dateInBounds(isoStr: string | null | undefined, start: Date, end: Date): boolean {
  if (!isoStr) return false;
  const d = new Date(isoStr);
  return !isNaN(d.getTime()) && d >= start && d <= end;
}

function hasOrderKendalaReason(order: OrderRecord): boolean {
  return Boolean(
    String(order.kpro_error_code || '').trim() ||
      String(order.kpro_suberror_code || '').trim() ||
      String(order.xpro_suberror || '').trim() ||
      String(order.kendala_sub || '').trim() ||
      String(order.detail_kendala_manual || '').trim(),
  );
}

export function getOrderFalloutDate(order: OrderRecord): string | null {
  return isValidOperationalDate(order?.fallout_date_kpro) ? (order.fallout_date_kpro as string) : null;
}

export function classifyDayBucket(order: OrderRecord, start: Date, end: Date): DayBucket {
  const effStatus = getEffectiveStatus(order);
  const psDate = getEffectivePsDate(order);
  const stDate = getEffectiveStatusDate(order);
  const bkDate = getEffectiveBookingDate(order);
  const falloutDate = getOrderFalloutDate(order);

  if (effStatus === 'PS' && dateInBounds(psDate, start, end)) return 'PS';

  if (effStatus === 'OGP') {
    const effInfo = getEffectiveStatusInfo(order);
    const ogpRefDate =
      effInfo.source === 'Manual'
        ? order.updated_at || stDate || order.date_created
        : stDate || order.date_created || bkDate;
    if (dateInBounds(ogpRefDate, start, end)) return 'OGP';
  }

  if (effStatus === 'KENDALA' && dateInBounds(stDate, start, end)) return 'KENDALA';

  if (effStatus === 'CANCELED') {
    if (hasOrderKendalaReason(order)) {
      if (falloutDate) return dateInBounds(falloutDate, start, end) ? 'KENDALA' : null;
      return dateInBounds(order.date_created, start, end) ? 'KENDALA' : null;
    }
    return dateInBounds(order.date_created, start, end) ? 'OTHER' : null;
  }

  if (needsWorkfailAttention(order)) {
    const hasManualKendala = Boolean(
      order.kendala_sub ||
        order.detail_kendala_manual ||
        String(order.status_manual || '').trim().toUpperCase() === 'KENDALA',
    );
    const reassignedAfterFallout = Boolean(
      effStatus === 'OPEN' &&
        !hasManualKendala &&
        falloutDate &&
        stDate &&
        toTimeMs(stDate) > toTimeMs(falloutDate),
    );
    if (!reassignedAfterFallout) {
      if (hasManualKendala && dateInBounds(order.updated_at, start, end)) return 'KENDALA';
      if (!falloutDate && dateInBounds(stDate, start, end)) return 'KENDALA';
      if (falloutDate && dateInBounds(falloutDate, start, end)) return 'KENDALA';
    }
  }

  if (
    effStatus === 'OPEN' &&
    (dateInBounds(order.date_created, start, end) ||
      dateInBounds(bkDate, start, end) ||
      dateInBounds(stDate, start, end))
  ) {
    return 'OPEN';
  }

  if (effStatus === 'BELUM PI' && dateInBounds(stDate || order.date_created, start, end)) {
    return 'OTHER';
  }

  return null;
}

export interface SaMatrixOrderItem {
  order: OrderRecord;
  sa: string;
  bucket: PsBucket;
  dayBucket: Exclude<DayBucket, null>;
  orderShift: 'PAGI' | 'SIANG';
  isCarryover: boolean;
}

export interface SaCellCount {
  ord: number;
  pagi: number;
  siang: number;
  ps: number;
  ogp: number;
  kdl: number;
}

export function buildSaSummaryMatrix(orders: OrderRecord[]) {
  const makeCell = (): SaCellCount => ({ ord: 0, pagi: 0, siang: 0, ps: 0, ogp: 0, kdl: 0 });
  const stats: Record<string, Record<PsBucket, SaCellCount>> = {};
  const grand = {} as Record<PsBucket, SaCellCount>;

  SA_BUCKETS_ORDER.forEach((b) => {
    grand[b] = makeCell();
  });
  SA_ANALYTICS_ORDER.forEach((sa) => {
    stats[sa] = {} as Record<PsBucket, SaCellCount>;
    SA_BUCKETS_ORDER.forEach((b) => {
      stats[sa][b] = makeCell();
    });
  });

  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const noon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const items: SaMatrixOrderItem[] = [];

  orders.forEach((o) => {
    let dayBucket = classifyDayBucket(o, start, end);
    const effStatus = getEffectiveStatus(o);

    const crDate = o.date_created ? new Date(o.date_created) : null;
    const hasValidCr = Boolean(crDate && !isNaN(crDate.getTime()));
    const bkRaw = getEffectiveBookingDate(o);
    const bkDate = bkRaw ? new Date(bkRaw) : null;
    const hasValidBk = Boolean(bkDate && !isNaN(bkDate.getTime()));
    const stRaw = getEffectiveStatusDate(o);
    const stDate = stRaw ? new Date(stRaw) : null;
    const hasValidSt = Boolean(stDate && !isNaN(stDate.getTime()));

    if (dayBucket === null && (effStatus === 'OPEN' || effStatus === 'OGP')) {
      const createdBeforeToday = hasValidCr
        ? (crDate as Date) < start
        : hasValidBk
          ? (bkDate as Date) < start
          : false;
      const isFutureBooking = hasValidBk && (bkDate as Date) > end;
      if (createdBeforeToday && !isFutureBooking) {
        dayBucket = effStatus === 'OGP' ? 'OGP' : 'OPEN';
      }
    }

    if (dayBucket === null) return;

    const arrivalDate = hasValidCr
      ? crDate
      : hasValidBk
        ? bkDate
        : hasValidSt
          ? stDate
          : null;
    let isCarryover = false;
    let orderShift: 'PAGI' | 'SIANG' = 'PAGI';
    if (arrivalDate) {
      if (arrivalDate < start) {
        isCarryover = true;
        orderShift = 'PAGI';
      } else if (arrivalDate < noon) {
        orderShift = 'PAGI';
      } else {
        orderShift = 'SIANG';
      }
    }

    const saPrimary = getOrderSA(o);
    const sa = stats[saPrimary] ? saPrimary : getOrderSaUnified(o);
    const bucket = getPsBucket(o);
    if (!stats[sa] || !stats[sa][bucket]) return;

    items.push({ order: o, sa, bucket, dayBucket, orderShift, isCarryover });

    stats[sa][bucket].ord += 1;
    grand[bucket].ord += 1;
    if (orderShift === 'SIANG') {
      stats[sa][bucket].siang += 1;
      grand[bucket].siang += 1;
    } else {
      stats[sa][bucket].pagi += 1;
      grand[bucket].pagi += 1;
    }
    if (dayBucket === 'PS') {
      stats[sa][bucket].ps += 1;
      grand[bucket].ps += 1;
    } else if (dayBucket === 'OGP') {
      stats[sa][bucket].ogp += 1;
      grand[bucket].ogp += 1;
    } else if (dayBucket === 'KENDALA') {
      stats[sa][bucket].kdl += 1;
      grand[bucket].kdl += 1;
    }
  });

  return { stats, grand, items, todayDate: now };
}

// ==================== KPI DETAILED CALCULATION (WITH CROSSTABLE ROWS) ====================
export interface TtiDetailRow {
  order: OrderRecord;
  durasiJam: number | null;
  isComply: boolean;
}

export interface TtrDetailRow {
  row: KpiFfgncRow;
  tglPs: string | null;
  ageDays: number;
  isComply: boolean;
}

export interface FfgDetailRow {
  row: KpiFfgRow;
  isComply: boolean;
  incidents: { row: KpiFfgncRow; ageDays: number; isComply: boolean }[];
}

export interface PsReDetailRow {
  order: OrderRecord;
  isCarryover: boolean;
}

export interface KpiDetailedResult {
  ttiComply: number;
  ttiPs: number;
  ttiReal: number;
  ttiAch: number;
  ttiScore: number;
  ffgComply: number;
  ffgPs: number;
  ffgReal: number;
  ffgAch: number;
  ffgScore: number;
  ttrComply: number;
  ttrGgn: number;
  ttrReal: number;
  ttrAch: number;
  ttrScore: number;
  psReJmlPs: number;
  psReJmlRe: number;
  psReReal: number;
  psReAch: number;
  psReScore: number;
  totalKpi: number;
  rows: {
    ffgMonthKey: string;
    ttiAll: TtiDetailRow[];
    ttiComply: TtiDetailRow[];
    ttiNonComply: TtiDetailRow[];
    ffgAll: FfgDetailRow[];
    ffgComply: FfgDetailRow[];
    ffgNonComply: FfgDetailRow[];
    ttrAll: TtrDetailRow[];
    ttrComply: TtrDetailRow[];
    ttrNonComply: TtrDetailRow[];
    psRePs: PsReDetailRow[];
    psReRe: PsReDetailRow[];
  };
}

export function calcKpiRowDetailed(
  orders: OrderRecord[],
  ffgRows: KpiFfgRow[],
  ffgncRows: KpiFfgncRow[],
  reportingMonthKey: string,
  periodStart: Date,
  periodEnd: Date,
): KpiDetailedResult {
  const base = reportingMonthKey ? new Date(`${reportingMonthKey}-01T12:00:00`) : new Date();
  base.setMonth(base.getMonth() - 2);
  const monthKey = `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}`;

  const inPeriod = (val?: string | null) => {
    if (!val) return false;
    const d = new Date(val);
    return !isNaN(d.getTime()) && d >= periodStart && d <= periodEnd;
  };

  const eligibleBase = orders.filter((o) => isKproPsbIndihome(o));
  const eligibleCreate = eligibleBase.filter((o) => inPeriod(o.date_created));
  const psOrders = eligibleBase.filter((o) => isKproOfficialPs(o) && inPeriod(getEffectivePsDate(o)));

  const orderDuration = (o: OrderRecord): number | null => {
    const directRaw = o.durasi_tti ?? o.kpi_durasi ?? o.sla_elapsed_hours;
    const direct = Number(directRaw);
    if (
      directRaw !== null &&
      directRaw !== undefined &&
      directRaw !== '' &&
      Number.isFinite(direct) &&
      direct >= 0
    ) {
      return direct;
    }
    const a = new Date(o.date_created || o.booking_date || o.effective_booking_date || '').getTime();
    const b = new Date(
      getEffectivePsDate(o) || o.status_date || o.status_date_kpro || o.ps_date_kpro || o.ps_date || '',
    ).getTime();
    return a > 0 && b >= a ? (b - a) / 3600000 : null;
  };

  let ttiComply = 0;
  const ttiAll: TtiDetailRow[] = [];
  psOrders.forEach((o) => {
    const d = orderDuration(o);
    const isComply = d !== null && d <= 72;
    if (isComply) ttiComply += 1;
    ttiAll.push({ order: o, durasiJam: d, isComply });
  });
  const ttiPs = psOrders.length;
  const ttiReal = ttiPs ? (ttiComply / ttiPs) * 100 : 0;
  const ttiAch = (ttiReal / 93.31) * 100;
  const ttiScore = (ttiAch / 100) * 30;

  const inMonth = (v?: string | null) => {
    if (!v) return false;
    const d = new Date(v);
    return !isNaN(d.getTime()) && `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` === monthKey;
  };

  const ffgUniverse = ffgRows.filter((r) => inMonth(r.tgl_ps));
  const ffgByOrderId = new Map<string, KpiFfgRow>();
  ffgUniverse.forEach((r) => {
    const id = String(r.order_id || '').trim();
    if (id && !ffgByOrderId.has(id)) ffgByOrderId.set(id, r);
  });

  const ttrAll: TtrDetailRow[] = [];
  const incidentsByOrderId = new Map<string, { row: KpiFfgncRow; ageDays: number; isComply: boolean }[]>();
  const incidentIds = new Set<string>();

  ffgncRows.forEach((g) => {
    const id = String(g.order_id || '').trim();
    if (!id || !ffgByOrderId.has(id) || Number(g.flag_exclude_all || 0) !== 0) return;
    if (g.trouble_opentime) {
      const ot = new Date(g.trouble_opentime);
      if (!isNaN(ot.getTime()) && ot > periodEnd) return;
    }
    const psRec = ffgByOrderId.get(id);
    let age = Number(g.umur_psb_ggn);
    if (!Number.isFinite(age) || age <= 0) {
      const p = new Date(psRec?.tgl_ps || '').getTime();
      const t = new Date(g.trouble_opentime || '').getTime();
      age = p > 0 && t >= p ? (t - p) / 86400000 : NaN;
    }
    if (Number.isFinite(age) && age >= 0 && age < 90) {
      const isComply = String(g.f_ttr || '').toUpperCase() === 'TTR-COMP';
      incidentIds.add(id);
      ttrAll.push({ row: g, tglPs: psRec?.tgl_ps || null, ageDays: age, isComply });
      const arr = incidentsByOrderId.get(id) || [];
      arr.push({ row: g, ageDays: age, isComply });
      incidentsByOrderId.set(id, arr);
    }
  });

  const ffgAll: FfgDetailRow[] = ffgUniverse.map((r) => {
    const id = String(r.order_id || '').trim();
    const isComply = !incidentIds.has(id);
    return { row: r, isComply, incidents: incidentsByOrderId.get(id) || [] };
  });

  const ffgPs = ffgUniverse.length;
  const ffgComply = ffgAll.filter((x) => x.isComply).length;
  const ffgReal = ffgPs ? (ffgComply / ffgPs) * 100 : 100;
  const ffgAch = ffgPs ? (ffgReal / 98.29) * 100 : 100;
  const ffgScore = (ffgAch / 100) * 20.35;

  const ttrGgn = ttrAll.length;
  const ttrComply = ttrAll.filter((x) => x.isComply).length;
  const ttrReal = ttrGgn ? (ttrComply / ttrGgn) * 100 : 100;
  const ttrAch = ttrGgn ? (ttrReal / 80.81) * 100 : 100;
  const ttrScore = (ttrAch / 100) * 12.37;

  const psRePs: PsReDetailRow[] = psOrders.map((o) => {
    const dCr = o.date_created ? new Date(o.date_created) : null;
    const isCarryover = Boolean(dCr && !isNaN(dCr.getTime()) && dCr < periodStart);
    return { order: o, isCarryover };
  });
  const psReRe: PsReDetailRow[] = eligibleCreate.map((o) => ({ order: o, isCarryover: false }));

  const psReJmlPs = psOrders.length;
  const psReJmlRe = eligibleCreate.length;
  const psReReal = psReJmlRe ? (psReJmlPs / psReJmlRe) * 100 : 0;
  const psReAch = (psReReal / 86.24) * 100;
  const psReScore = (psReAch / 100) * 37.28;

  return {
    ttiComply,
    ttiPs,
    ttiReal,
    ttiAch,
    ttiScore,
    ffgComply,
    ffgPs,
    ffgReal,
    ffgAch,
    ffgScore,
    ttrComply,
    ttrGgn,
    ttrReal,
    ttrAch,
    ttrScore,
    psReJmlPs,
    psReJmlRe,
    psReReal,
    psReAch,
    psReScore,
    totalKpi: ttiScore + ffgScore + ttrScore + psReScore,
    rows: {
      ffgMonthKey: monthKey,
      ttiAll,
      ttiComply: ttiAll.filter((x) => x.isComply),
      ttiNonComply: ttiAll.filter((x) => !x.isComply),
      ffgAll,
      ffgComply: ffgAll.filter((x) => x.isComply),
      ffgNonComply: ffgAll.filter((x) => !x.isComply),
      ttrAll,
      ttrComply: ttrAll.filter((x) => x.isComply),
      ttrNonComply: ttrAll.filter((x) => !x.isComply),
      psRePs,
      psReRe,
    },
  };
}

// ==================== PS / RE HARIAN ====================
export interface PsReDayBucket {
  ps: { order: OrderRecord; isCarryover: boolean }[];
  re: OrderRecord[];
  carryover: number;
}

export interface PsReScopeBucket {
  days: Record<number, PsReDayBucket>;
  mtdPs: { order: OrderRecord; isCarryover: boolean }[];
  mtdRe: OrderRecord[];
  mtdCarryover: number;
}

export function buildPsReDailyData(orders: OrderRecord[], selYear: number, selMonth: number) {
  const now = new Date();
  const isCurMonth = selYear === now.getFullYear() && selMonth === now.getMonth() + 1;
  const endDay = isCurMonth ? now.getDate() : new Date(selYear, selMonth, 0).getDate();
  const periodStart = new Date(selYear, selMonth - 1, 1, 0, 0, 0, 0);
  const periodEnd = new Date(selYear, selMonth - 1, endDay, 23, 59, 59, 999);
  const monthName = MONTH_NAMES[selMonth - 1] || '';

  const makeRowBucket = (): PsReScopeBucket => {
    const days: Record<number, PsReDayBucket> = {};
    for (let d = 1; d <= endDay; d++) {
      days[d] = { ps: [], re: [], carryover: 0 };
    }
    return { days, mtdPs: [], mtdRe: [], mtdCarryover: 0 };
  };

  const saBuckets: Record<string, PsReScopeBucket> = {};
  const stoBuckets: Record<string, PsReScopeBucket> = {};
  SA_ANALYTICS_ORDER.forEach((sa) => {
    saBuckets[sa] = makeRowBucket();
  });
  Object.keys(STO_TO_SA).forEach((sto) => {
    stoBuckets[sto] = makeRowBucket();
  });
  const branchBucket = makeRowBucket();

  const pushRe = (b: PsReScopeBucket | undefined, day: number, o: OrderRecord) => {
    if (!b || !b.days[day]) return;
    b.days[day].re.push(o);
    b.mtdRe.push(o);
  };
  const pushPs = (b: PsReScopeBucket | undefined, day: number, o: OrderRecord, isCarry: boolean) => {
    if (!b || !b.days[day]) return;
    b.days[day].ps.push({ order: o, isCarryover: isCarry });
    b.mtdPs.push({ order: o, isCarryover: isCarry });
    if (isCarry) {
      b.days[day].carryover += 1;
      b.mtdCarryover += 1;
    }
  };

  orders.forEach((o) => {
    if (!isKproPsbIndihome(o)) return;
    const sa = getOrderSaUnified(o);
    if (!saBuckets[sa]) return;
    const sto = String(o.sto || o.workzone || '').toUpperCase().trim();
    const stoB = stoBuckets[sto];

    let dCr: Date | null = null;
    if (o.date_created) {
      const parsed = new Date(o.date_created);
      if (!isNaN(parsed.getTime())) dCr = parsed;
    }

    if (dCr && dCr >= periodStart && dCr <= periodEnd) {
      const dayCr = dCr.getDate();
      pushRe(saBuckets[sa], dayCr, o);
      pushRe(stoB, dayCr, o);
      pushRe(branchBucket, dayCr, o);
    }

    if (isKproOfficialPs(o)) {
      const psRaw = getEffectivePsDate(o);
      if (psRaw) {
        const dPs = new Date(psRaw);
        if (!isNaN(dPs.getTime()) && dPs >= periodStart && dPs <= periodEnd) {
          const dayPs = dPs.getDate();
          const psDayStart = new Date(selYear, selMonth - 1, dayPs, 0, 0, 0, 0);
          const isCarry = Boolean(dCr && dCr < psDayStart);
          pushPs(saBuckets[sa], dayPs, o, isCarry);
          pushPs(stoB, dayPs, o, isCarry);
          pushPs(branchBucket, dayPs, o, isCarry);
        }
      }
    }
  });

  return {
    selYear,
    selMonth,
    isCurMonth,
    endDay,
    monthName,
    periodStart,
    periodEnd,
    saBuckets,
    stoBuckets,
    branchBucket,
  };
}

// ==================== PARETO KENDALA ====================
export interface ParetoSubItem {
  name: string;
  count: number;
  pct: number;
  orders: OrderRecord[];
}

export interface ParetoGroup {
  name: string;
  count: number;
  pct: number;
  orders: OrderRecord[];
  subs: ParetoSubItem[];
}

export interface ParetoSummary {
  totalOrders: number;
  totalKendalaOrders: number;
  kendalaPct: number;
  maxPct: number;
  groups: ParetoGroup[];
}

export function buildGroupedParetoData(pool: OrderRecord[]): ParetoSummary {
  const totalOrders = pool.length;
  const errMap = new Map<
    string,
    { count: number; orders: OrderRecord[]; subs: Map<string, { count: number; orders: OrderRecord[] }> }
  >();
  let totalKendalaOrders = 0;

  pool.forEach((o) => {
    const effSt = getEffectiveStatus(o);
    if (effSt !== 'KENDALA' && effSt !== 'CANCELED') return;
    const err = String(o.kpro_error_code || '').trim();
    const sub = String(o.kpro_suberror_code || '').trim();
    if (!err && !sub) return;
    totalKendalaOrders += 1;

    const errKey = err || 'TANPA ERROR CODE';
    if (!errMap.has(errKey)) {
      errMap.set(errKey, { count: 0, orders: [], subs: new Map() });
    }
    const entry = errMap.get(errKey)!;
    entry.count += 1;
    entry.orders.push(o);

    if (sub) {
      if (!entry.subs.has(sub)) entry.subs.set(sub, { count: 0, orders: [] });
      const subEntry = entry.subs.get(sub)!;
      subEntry.count += 1;
      subEntry.orders.push(o);
    }
  });

  const groups: ParetoGroup[] = Array.from(errMap.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .map(([name, info]) => ({
      name,
      count: info.count,
      pct: totalOrders ? Number(((info.count / totalOrders) * 100).toFixed(2)) : 0,
      orders: info.orders,
      subs: Array.from(info.subs.entries())
        .sort((a, b) => b[1].count - a[1].count)
        .map(([subName, subInfo]) => ({
          name: subName,
          count: subInfo.count,
          pct: totalOrders ? Number(((subInfo.count / totalOrders) * 100).toFixed(2)) : 0,
          orders: subInfo.orders,
        })),
    }));

  const maxPct = groups.reduce((m, g) => Math.max(m, g.pct), 0);
  const kendalaPct = totalOrders ? Number(((totalKendalaOrders / totalOrders) * 100).toFixed(1)) : 0;

  return { totalOrders, totalKendalaOrders, kendalaPct, maxPct, groups };
}
