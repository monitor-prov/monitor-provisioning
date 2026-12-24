import type { KpiFfgncRow, KpiFfgRow, OrderRecord } from 'src/types/kawal';
import {
  getEffectivePsDate,
  getEffectiveStatus,
  getPsBucket,
  isValidOperationalDate,
  toTimeMs,
} from './kawal-logic';

export function isKproPsbIndihome(order: OrderRecord): boolean {
  const sc = String(order.sc_normalized || order.sc || '').toUpperCase();
  if (sc.includes('PDA')) return false;
  return getPsBucket(order) === 'INDIHOME';
}

export function isKproOfficialPs(order: OrderRecord): boolean {
  return getEffectiveStatus(order) === 'PS';
}

export interface KpiRowMetrics {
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
}

export function calcKpiRow(
  orders: OrderRecord[],
  ffgRows: KpiFfgRow[],
  ffgncRows: KpiFfgncRow[],
  reportingMonthKey: string,
  periodStart: Date | null = null,
  periodEnd: Date | null = null,
): KpiRowMetrics {
  const base = reportingMonthKey ? new Date(`${reportingMonthKey}-01T12:00:00`) : new Date();
  base.setMonth(base.getMonth() - 2);
  const monthKey = `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}`;

  const inPeriod = (val?: string | null) => {
    if (!periodStart || !periodEnd) return true;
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
    if (directRaw !== null && directRaw !== undefined && directRaw !== '' && Number.isFinite(direct) && direct >= 0) {
      return direct;
    }
    const a = new Date(o.date_created || o.booking_date || o.effective_booking_date || '').getTime();
    const b = new Date(
      getEffectivePsDate(o) || o.status_date || o.status_date_kpro || o.ps_date_kpro || o.ps_date || '',
    ).getTime();
    return a > 0 && b >= a ? (b - a) / 3600000 : null;
  };

  let ttiComply = 0;
  psOrders.forEach((o) => {
    const d = orderDuration(o);
    if (d !== null && d <= 72) ttiComply += 1;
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

  const ffgIncidents: KpiFfgncRow[] = [];
  ffgncRows.forEach((g) => {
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
      age = p > 0 && t >= p ? (t - p) / 86400000 : NaN;
    }
    if (Number.isFinite(age) && age >= 0 && age < 90) {
      ffgIncidents.push(g);
    }
  });

  const incidentIds = new Set(ffgIncidents.map((g) => String(g.order_id || '').trim()));
  const ffgPs = ffgUniverse.length;
  const ffgComply = ffgUniverse.filter((r) => !incidentIds.has(String(r.order_id || '').trim())).length;
  const ffgReal = ffgPs ? (ffgComply / ffgPs) * 100 : 100;
  const ffgAch = ffgPs ? (ffgReal / 98.29) * 100 : 100;
  const ffgScore = (ffgAch / 100) * 20.35;

  const ttrGgn = ffgIncidents.length;
  const ttrComply = ffgIncidents.filter((g) => String(g.f_ttr || '').toUpperCase() === 'TTR-COMP').length;
  const ttrReal = ttrGgn ? (ttrComply / ttrGgn) * 100 : 100;
  const ttrAch = ttrGgn ? (ttrReal / 80.81) * 100 : 100;
  const ttrScore = (ttrAch / 100) * 12.37;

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
  };
}

export function resolveLastSourceDates(
  orders: OrderRecord[],
  syncMeta: Record<string, string | null>,
): { BIMA: string | null; KPRO: string | null; XPRO: string | null } {
  const newest = (values: (string | null | undefined)[]): string | null => {
    let best: string | null = null;
    let bestMs = 0;
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (!isValidOperationalDate(v)) continue;
      const ms = toTimeMs(v);
      if (ms > bestMs) {
        bestMs = ms;
        best = v as string;
      }
    }
    return best;
  };

  const metaBima = isValidOperationalDate(syncMeta.BIMA) ? syncMeta.BIMA : null;
  const metaKpro = isValidOperationalDate(syncMeta.KPRO) ? syncMeta.KPRO : null;
  const metaXpro = isValidOperationalDate(syncMeta.XPRO) ? syncMeta.XPRO : null;

  return {
    BIMA: metaBima || newest(orders.map((o) => o.status_date)),
    KPRO: metaKpro || newest(orders.map((o) => o.status_date_kpro)),
    XPRO: metaXpro || newest(orders.map((o) => o.last_updated_xpro)),
  };
}
