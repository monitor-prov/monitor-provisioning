import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Search,
  TrendingDown,
} from 'lucide-react';
import { toast } from 'sonner';
import CardBox from 'src/components/shared/CardBox';
import { Button } from 'src/components/ui/button';
import { Switch } from 'src/components/ui/switch';
import { Badge } from 'src/components/ui/badge';
import { Input } from 'src/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from 'src/components/ui/dialog';
import { StatusBadge } from 'src/components/shared/StatusBadge';
import {
  calcKpiRowDetailed,
  type FfgDetailRow,
  type KpiDetailedResult,
  type PsReDetailRow,
  type TtiDetailRow,
  type TtrDetailRow,
} from 'src/lib/analytics-logic';
import {
  fmtShortDate,
  getEffectivePsDate,
  getEffectiveStatusInfo,
  getOrderSaUnified,
  MONTH_NAMES,
  SA_ANALYTICS_ORDER,
  STO_TO_SA,
} from 'src/lib/kawal-logic';
import { useAuth } from 'src/context/AuthContext';
import type { KpiFfgncRow, KpiFfgRow, OrderRecord } from 'src/types/kawal';

interface KpiProvisioningCardProps {
  orders: OrderRecord[];
  ffgRows: KpiFfgRow[];
  ffgncRows: KpiFfgncRow[];
  selYear: number;
  selMonth: number;
  onOpenFfgUpload: () => void;
}

type ScopeType = 'BRANCH' | 'SA' | 'STO';
type MetricGroup = 'TTI' | 'FFG' | 'TTR_FFG' | 'PS_RE';

function fmt2(n: number) {
  return Number(n || 0).toFixed(2);
}

function DeltaInline({
  cur,
  prev,
  isPct = true,
  showPrev = true,
}: {
  cur: number;
  prev: number;
  isPct?: boolean;
  showPrev?: boolean;
}) {
  const curR = Number((cur || 0).toFixed(2));
  const prevR = Number((prev || 0).toFixed(2));
  const diff = Number((curR - prevR).toFixed(2));
  const suf = isPct ? '%' : '';

  const deltaNode =
    Math.abs(diff) < 0.005 ? (
      <span className="text-muted-foreground/60">—</span>
    ) : diff > 0 ? (
      <span className="text-success font-semibold">▲ +{diff.toFixed(2)}</span>
    ) : (
      <span className="text-error font-semibold">▼ {diff.toFixed(2)}</span>
    );

  if (!showPrev) {
    return <span className="font-mono text-[10.5px] tabular-nums whitespace-nowrap">{deltaNode}</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[9.5px] tabular-nums whitespace-nowrap">
      <span className="text-muted-foreground">
        {prevR.toFixed(2)}
        {suf}
      </span>
      {deltaNode}
    </span>
  );
}

const KpiProvisioningCard = ({
  orders,
  ffgRows,
  ffgncRows,
  selYear,
  selMonth,
  onOpenFfgUpload,
}: KpiProvisioningCardProps) => {
  const { isAdmin, canDownload } = useAuth();
  const [showH1, setShowH1] = useState(true);
  const [expandedSa, setExpandedSa] = useState<Record<string, boolean>>({});
  const [modalState, setModalState] = useState<{
    open: boolean;
    scopeType: ScopeType;
    scopeKey: string;
    metricGroup: MetricGroup;
    tab: string;
    periodMode: 'hi' | 'h1';
    search: string;
  }>({
    open: false,
    scopeType: 'BRANCH',
    scopeKey: 'BRANCH',
    metricGroup: 'TTI',
    tab: 'all',
    periodMode: 'hi',
    search: '',
  });

  const periodInfo = useMemo(() => {
    const now = new Date();
    const isCur = selYear === now.getFullYear() && selMonth === now.getMonth() + 1;
    const lastDay = isCur ? now.getDate() : new Date(selYear, selMonth, 0).getDate();
    const periodStart = new Date(selYear, selMonth - 1, 1, 0, 0, 0, 0);
    const periodEnd = new Date(selYear, selMonth - 1, lastDay, 23, 59, 59, 999);
    const hasH1 = lastDay > 1;
    const periodEndH1 = hasH1
      ? new Date(selYear, selMonth - 1, lastDay - 1, 23, 59, 59, 999)
      : periodEnd;
    const reportMonthKey = `${selYear}-${String(selMonth).padStart(2, '0')}`;
    const monthName = MONTH_NAMES[selMonth - 1] || '';
    const monthShort = monthName.slice(0, 3);
    const hiLabel = `${String(lastDay).padStart(2, '0')} ${monthShort}`;
    const h1Label = hasH1 ? `${String(lastDay - 1).padStart(2, '0')} ${monthShort}` : '';
    const periodText =
      lastDay === 1 ? `1 ${monthName} ${selYear}` : `1 – ${lastDay} ${monthName} ${selYear}`;
    const periodTextH1 = hasH1
      ? lastDay - 1 === 1
        ? `1 ${monthName} ${selYear}`
        : `1 – ${lastDay - 1} ${monthName} ${selYear}`
      : '';
    return {
      lastDay,
      hasH1,
      periodStart,
      periodEnd,
      periodEndH1,
      reportMonthKey,
      monthName,
      hiLabel,
      h1Label,
      periodText,
      periodTextH1,
    };
  }, [selYear, selMonth]);

  const effectiveShowH1 = showH1 && periodInfo.hasH1;

  const computed = useMemo(() => {
    const saRows = SA_ANALYTICS_ORDER.map((sa) => {
      const saOrders = orders.filter((o) => getOrderSaUnified(o) === sa);
      const saFfg = ffgRows.filter((r) => getOrderSaUnified(r) === sa);
      const saNc = ffgncRows.filter((r) => getOrderSaUnified(r) === sa);
      const k = calcKpiRowDetailed(
        saOrders,
        saFfg,
        saNc,
        periodInfo.reportMonthKey,
        periodInfo.periodStart,
        periodInfo.periodEnd,
      );
      const k1 = effectiveShowH1
        ? calcKpiRowDetailed(
            saOrders,
            saFfg,
            saNc,
            periodInfo.reportMonthKey,
            periodInfo.periodStart,
            periodInfo.periodEndH1,
          )
        : k;

      const stos = Object.keys(STO_TO_SA)
        .filter((sto) => STO_TO_SA[sto] === sa)
        .map((sto) => {
          const sOrd = saOrders.filter((o) => String(o.sto || o.workzone || '').toUpperCase().trim() === sto);
          const sFfg = saFfg.filter((r) => String(r.sto || '').toUpperCase().trim() === sto);
          const sNc = saNc.filter((r) => String(r.sto || '').toUpperCase().trim() === sto);
          const sk = calcKpiRowDetailed(
            sOrd,
            sFfg,
            sNc,
            periodInfo.reportMonthKey,
            periodInfo.periodStart,
            periodInfo.periodEnd,
          );
          const sk1 = effectiveShowH1
            ? calcKpiRowDetailed(
                sOrd,
                sFfg,
                sNc,
                periodInfo.reportMonthKey,
                periodInfo.periodStart,
                periodInfo.periodEndH1,
              )
            : sk;
          return { sto, k: sk, k1: sk1 };
        });

      return { sa, k, k1, stos };
    });

    const brOrders = orders.filter((o) => (SA_ANALYTICS_ORDER as readonly string[]).includes(getOrderSaUnified(o)));
    const brFfg = ffgRows.filter((r) => (SA_ANALYTICS_ORDER as readonly string[]).includes(getOrderSaUnified(r)));
    const brNc = ffgncRows.filter((r) => (SA_ANALYTICS_ORDER as readonly string[]).includes(getOrderSaUnified(r)));
    const bk = calcKpiRowDetailed(
      brOrders,
      brFfg,
      brNc,
      periodInfo.reportMonthKey,
      periodInfo.periodStart,
      periodInfo.periodEnd,
    );
    const bk1 = effectiveShowH1
      ? calcKpiRowDetailed(
          brOrders,
          brFfg,
          brNc,
          periodInfo.reportMonthKey,
          periodInfo.periodStart,
          periodInfo.periodEndH1,
        )
      : bk;

    return { saRows, bk, bk1 };
  }, [orders, ffgRows, ffgncRows, periodInfo, effectiveShowH1]);

  const openDetailModal = (
    scopeType: ScopeType,
    scopeKey: string,
    metricGroup: MetricGroup,
    initialTab = 'all',
  ) => {
    const tab =
      metricGroup === 'PS_RE'
        ? ['ps', 're'].includes(initialTab)
          ? initialTab
          : 'ps'
        : ['all', 'comply', 'non_comply'].includes(initialTab)
          ? initialTab
          : 'all';
    setModalState({
      open: true,
      scopeType,
      scopeKey,
      metricGroup,
      tab,
      periodMode: 'hi',
      search: '',
    });
  };

  // Compute modal crosscheck data dynamically for HI or MTD H-1
  const modalData = useMemo(() => {
    if (!modalState.open) return null;
    const isH1 = modalState.periodMode === 'h1' && periodInfo.hasH1;
    const activeEnd = isH1 ? periodInfo.periodEndH1 : periodInfo.periodEnd;
    let scOrders = orders;
    let scFfg = ffgRows;
    let scNc = ffgncRows;
    let scopeLabel = 'BRANCH PEKALONGAN';

    if (modalState.scopeType === 'SA') {
      scopeLabel = modalState.scopeKey;
      scOrders = orders.filter((o) => getOrderSaUnified(o) === modalState.scopeKey);
      scFfg = ffgRows.filter((r) => getOrderSaUnified(r) === modalState.scopeKey);
      scNc = ffgncRows.filter((r) => getOrderSaUnified(r) === modalState.scopeKey);
    } else if (modalState.scopeType === 'STO') {
      const stoUp = modalState.scopeKey.toUpperCase();
      scopeLabel = STO_TO_SA[stoUp] ? `${STO_TO_SA[stoUp]} • ${stoUp}` : stoUp;
      scOrders = orders.filter((o) => String(o.sto || o.workzone || '').toUpperCase().trim() === stoUp);
      scFfg = ffgRows.filter((r) => String(r.sto || '').toUpperCase().trim() === stoUp);
      scNc = ffgncRows.filter((r) => String(r.sto || '').toUpperCase().trim() === stoUp);
    } else {
      scOrders = orders.filter((o) => (SA_ANALYTICS_ORDER as readonly string[]).includes(getOrderSaUnified(o)));
      scFfg = ffgRows.filter((r) => (SA_ANALYTICS_ORDER as readonly string[]).includes(getOrderSaUnified(r)));
      scNc = ffgncRows.filter((r) => (SA_ANALYTICS_ORDER as readonly string[]).includes(getOrderSaUnified(r)));
    }

    const k = calcKpiRowDetailed(
      scOrders,
      scFfg,
      scNc,
      periodInfo.reportMonthKey,
      periodInfo.periodStart,
      activeEnd,
    );
    const activePeriodText = isH1
      ? `${periodInfo.periodTextH1} (MTD H-1)`
      : `${periodInfo.periodText} (HI)`;

    return { k, scopeLabel, activePeriodText, isH1 };
  }, [modalState.open, modalState.scopeType, modalState.scopeKey, modalState.periodMode, orders, ffgRows, ffgncRows, periodInfo]);

  const activeModalRows = useMemo(() => {
    if (!modalData) return [];
    const { rows } = modalData.k;
    const q = modalState.search.trim().toLowerCase();

    if (modalState.metricGroup === 'TTI') {
      const base =
        modalState.tab === 'comply'
          ? rows.ttiComply
          : modalState.tab === 'non_comply'
            ? rows.ttiNonComply
            : rows.ttiAll;
      return q
        ? base.filter((x) =>
            `${x.order.sc_normalized} ${x.order.customer_name || ''} ${x.order.workzone || ''} ${x.order.tim_nama || ''}`
              .toLowerCase()
              .includes(q),
          )
        : base;
    }
    if (modalState.metricGroup === 'FFG') {
      const base =
        modalState.tab === 'comply'
          ? rows.ffgComply
          : modalState.tab === 'non_comply'
            ? rows.ffgNonComply
            : rows.ffgAll;
      return q
        ? base.filter((x) =>
            `${x.row.order_id} ${x.row.no_inet || ''} ${x.row.sto || ''}`.toLowerCase().includes(q),
          )
        : base;
    }
    if (modalState.metricGroup === 'TTR_FFG') {
      const base =
        modalState.tab === 'comply'
          ? rows.ttrComply
          : modalState.tab === 'non_comply'
            ? rows.ttrNonComply
            : rows.ttrAll;
      return q
        ? base.filter((x) =>
            `${x.row.trouble_no} ${x.row.order_id || ''} ${x.row.sto || ''} ${x.row.trouble_headline || ''}`
              .toLowerCase()
              .includes(q),
          )
        : base;
    }
    const base = modalState.tab === 're' ? rows.psReRe : rows.psRePs;
    return q
      ? base.filter((x) =>
          `${x.order.sc_normalized} ${x.order.customer_name || ''} ${x.order.workzone || ''} ${x.order.tim_nama || ''}`
            .toLowerCase()
            .includes(q),
        )
      : base;
  }, [modalData, modalState.metricGroup, modalState.tab, modalState.search]);

  const handleExportKpiModal = () => {
    if (!canDownload) {
      toast.warning('Role viewer tidak memiliki akses unduh data.');
      return;
    }
    if (!modalData || activeModalRows.length === 0) {
      toast.info('Tidak ada data untuk diunduh.');
      return;
    }

    let exportRows: Record<string, unknown>[] = [];
    if (modalState.metricGroup === 'TTI') {
      exportRows = (activeModalRows as TtiDetailRow[]).map((x, idx) => ({
        No: idx + 1,
        SC: x.order.sc_normalized,
        SA: getOrderSaUnified(x.order),
        STO: x.order.workzone || '',
        Customer: x.order.customer_name || '',
        'Date Created': x.order.date_created || '',
        'Tanggal PS': getEffectivePsDate(x.order) || '',
        'Durasi (Jam)': x.durasiJam !== null ? Number(x.durasiJam.toFixed(2)) : '',
        'Status TTI': x.isComply ? 'COMPLY' : 'NON-COMPLY',
        Tim: x.order.tim_nama || 'Unassigned',
      }));
    } else if (modalState.metricGroup === 'FFG') {
      exportRows = (activeModalRows as FfgDetailRow[]).map((x, idx) => ({
        No: idx + 1,
        'Order ID': x.row.order_id,
        'No. Inet': x.row.no_inet || '',
        SA: getOrderSaUnified(x.row),
        STO: x.row.sto || '',
        'Tgl PS': x.row.tgl_ps || '',
        'Status FFG': x.isComply ? 'COMPLY' : 'NON-COMPLY',
        'Tiket GGN': x.incidents.map((i) => i.row.trouble_no).join(', '),
      }));
    } else if (modalState.metricGroup === 'TTR_FFG') {
      exportRows = (activeModalRows as TtrDetailRow[]).map((x, idx) => ({
        No: idx + 1,
        'Trouble No': x.row.trouble_no,
        'Order ID': x.row.order_id || '',
        SA: getOrderSaUnified(x.row),
        STO: x.row.sto || '',
        'Umur (Hari)': Number(x.ageDays.toFixed(1)),
        'TTR (Jam)': x.row.ttr_open_tclose ?? '',
        F_TTR: x.row.f_ttr || '',
        Status: x.isComply ? 'COMPLY' : 'NON-COMPLY',
        Headline: x.row.trouble_headline || '',
      }));
    } else {
      exportRows = (activeModalRows as PsReDetailRow[]).map((x, idx) => ({
        No: idx + 1,
        SC: x.order.sc_normalized,
        SA: getOrderSaUnified(x.order),
        STO: x.order.workzone || '',
        Customer: x.order.customer_name || '',
        Status: getEffectiveStatusInfo(x.order).status,
        'Date Created': x.order.date_created || '',
        'Tanggal PS': getEffectivePsDate(x.order) || '',
        Carryover: x.isCarryover ? 'Ya' : 'Tidak',
        Tim: x.order.tim_nama || 'Unassigned',
      }));
    }

    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, modalState.metricGroup);
    const slug = (s: string) => s.replace(/[^a-zA-Z0-9]+/g, '_');
    const fname = `KAWAL_KPI_${modalState.metricGroup}_${slug(modalData.scopeLabel)}_${modalState.periodMode.toUpperCase()}.xlsx`;
    XLSX.writeFile(wb, fname);
    toast.success(`Berhasil mengunduh ${fname}`);
  };

  const { bk, bk1 } = computed;

  const renderMetricCells = (
    k: KpiDetailedResult,
    k1: KpiDetailedResult,
    scopeType: ScopeType,
    scopeKey: string,
    isSub = false,
  ) => {
    const pad = isSub ? 'py-2' : 'py-3';

    const countTd = (val: number, group: MetricGroup, tab: string) => (
      <td className={`px-1.5 ${pad} text-center`}>
        {val > 0 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openDetailModal(scopeType, scopeKey, group, tab);
            }}
            className="min-w-[26px] px-1.5 py-0.5 rounded-md hover:bg-lightprimary hover:text-primary font-medium transition-colors tabular-nums"
          >
            {val}
          </button>
        ) : (
          <span className="text-muted-foreground/35">0</span>
        )}
      </td>
    );

    const realTd = (val: number, prev: number, below: boolean, group: MetricGroup, defaultTab: string) => (
      <td className={`px-2 ${pad} text-center whitespace-nowrap`}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openDetailModal(scopeType, scopeKey, group, defaultTab);
          }}
          className="px-1.5 py-0.5 rounded-md hover:bg-lightprimary transition-colors leading-tight"
        >
          <div className={`font-semibold ${below ? 'text-error' : 'text-foreground'}`}>{fmt2(val)}%</div>
          {effectiveShowH1 && (
            <div className="mt-0.5">
              <DeltaInline cur={val} prev={prev} />
            </div>
          )}
        </button>
      </td>
    );

    const achTd = (val: number) => {
      const below = val < 100;
      return (
        <td className={`px-1.5 ${pad} text-center whitespace-nowrap`}>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
              below ? 'bg-lighterror text-error' : 'bg-lightsuccess text-success'
            }`}
          >
            {below ? <TrendingDown className="h-2.5 w-2.5" /> : <Check className="h-2.5 w-2.5" />}
            {fmt2(val)}%
          </span>
        </td>
      );
    };

    const scoreTd = (val: number) => (
      <td className={`px-2 ${pad} text-center border-r border-border font-mono text-muted-foreground`}>
        {fmt2(val)}
      </td>
    );

    const totBelow = k.totalKpi < 100;

    return (
      <>
        {countTd(k.ttiComply, 'TTI', 'comply')}
        {countTd(k.ttiPs, 'TTI', 'all')}
        {realTd(k.ttiReal, k1.ttiReal, k.ttiAch < 100, 'TTI', 'all')}
        {achTd(k.ttiAch)}
        {scoreTd(k.ttiScore)}

        {countTd(k.ffgComply, 'FFG', 'comply')}
        {countTd(k.ffgPs, 'FFG', 'all')}
        {realTd(k.ffgReal, k1.ffgReal, k.ffgAch < 100, 'FFG', 'all')}
        {achTd(k.ffgAch)}
        {scoreTd(k.ffgScore)}

        {countTd(k.ttrComply, 'TTR_FFG', 'comply')}
        {countTd(k.ttrGgn, 'TTR_FFG', 'all')}
        {realTd(k.ttrReal, k1.ttrReal, k.ttrAch < 100, 'TTR_FFG', 'all')}
        {achTd(k.ttrAch)}
        {scoreTd(k.ttrScore)}

        {countTd(k.psReJmlPs, 'PS_RE', 'ps')}
        {countTd(k.psReJmlRe, 'PS_RE', 're')}
        {realTd(k.psReReal, k1.psReReal, k.psReAch < 100, 'PS_RE', 'ps')}
        {achTd(k.psReAch)}
        {scoreTd(k.psReScore)}

        <td className={`px-3 ${pad} text-center whitespace-nowrap`}>
          <span
            className={`inline-flex items-center justify-center min-w-[60px] px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
              totBelow ? 'bg-lighterror text-error' : 'bg-lightsuccess text-success'
            }`}
          >
            {fmt2(k.totalKpi)}
          </span>
          {effectiveShowH1 && (
            <div className="mt-0.5">
              <DeltaInline cur={k.totalKpi} prev={k1.totalKpi} isPct={false} />
            </div>
          )}
        </td>
      </>
    );
  };

  // Pastel Top KPI Strip cards (inspired by TopCards in video_1.mp4)
  const kpiCards = [
    {
      title: 'TTI 3x24 Jam',
      real: bk.ttiReal,
      prev: bk1.ttiReal,
      ach: bk.ttiAch,
      meta: `${bk.ttiComply}/${bk.ttiPs} PS • Score ${fmt2(bk.ttiScore)}`,
      bg: 'bg-lightprimary',
      accent: 'text-primary',
      bar: '#5d87ff',
      group: 'TTI' as MetricGroup,
      tab: 'all',
    },
    {
      title: 'FFG',
      real: bk.ffgReal,
      prev: bk1.ffgReal,
      ach: bk.ffgAch,
      meta: `${bk.ffgComply}/${bk.ffgPs} PS • Score ${fmt2(bk.ffgScore)}`,
      bg: 'bg-lightinfo',
      accent: 'text-info',
      bar: '#8754ec',
      group: 'FFG' as MetricGroup,
      tab: 'all',
    },
    {
      title: 'TTR FFG',
      real: bk.ttrReal,
      prev: bk1.ttrReal,
      ach: bk.ttrAch,
      meta: `${bk.ttrComply}/${bk.ttrGgn} GGN • Score ${fmt2(bk.ttrScore)}`,
      bg: 'bg-lightwarning',
      accent: 'text-warning',
      bar: '#ffae1f',
      group: 'TTR_FFG' as MetricGroup,
      tab: 'all',
    },
    {
      title: 'PS / RE',
      real: bk.psReReal,
      prev: bk1.psReReal,
      ach: bk.psReAch,
      meta: `${bk.psReJmlPs}/${bk.psReJmlRe} RE • Score ${fmt2(bk.psReScore)}`,
      bg: 'bg-lightsuccess',
      accent: 'text-success',
      bar: '#13deb9',
      group: 'PS_RE' as MetricGroup,
      tab: 'ps',
    },
  ];

  const totBelow = bk.totalKpi < 100;

  return (
    <>
      <CardBox className="p-0 overflow-hidden rounded-xl border border-border bg-card">
        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="card-title">KPI Provisioning per Service Area</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Periode {periodInfo.periodText} • Target: TTI 93.31% • FFG 98.29% • TTR FFG 80.81% •
              PS/RE 86.24%
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {effectiveShowH1 && (
              <Badge variant="gray" className="text-[11px] font-mono">
                vs H-1 ({periodInfo.h1Label})
              </Badge>
            )}
            <label className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground cursor-pointer">
              <span>Banding H-1</span>
              <Switch checked={showH1} onCheckedChange={setShowH1} />
            </label>
            {isAdmin && (
              <Button type="button" size="sm" onClick={onOpenFfgUpload} className="h-8 text-xs gap-1.5">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Impor FFG</span>
              </Button>
            )}
          </div>
        </div>

        {/* 5-Card Pastel KPI Strip (gaya Tailwind Admin TopCards) */}
        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 border-b border-border">
          {kpiCards.map((c) => {
            const below = c.ach < 100;
            const diffNum = Number((Number(c.real.toFixed(2)) - Number(c.prev.toFixed(2))).toFixed(2));
            const diffSign = diffNum > 0 ? '+' : '';
            const cardTip = effectiveShowH1
              ? `H-1 (${periodInfo.h1Label}): ${fmt2(c.prev)}% → HI (${periodInfo.hiLabel}): ${fmt2(c.real)}% (${diffSign}${diffNum.toFixed(2)}%) • Klik untuk crosscheck & unduh data`
              : 'Klik untuk crosscheck & unduh data';
            return (
              <button
                key={c.title}
                type="button"
                title={cardTip}
                onClick={() => openDetailModal('BRANCH', 'BRANCH', c.group, c.tab)}
                className={`text-left rounded-xl p-4 ${c.bg} hover:-translate-y-0.5 transition-all flex flex-col justify-between gap-2.5`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-[11px] font-bold uppercase tracking-wider ${c.accent}`}>
                    {c.title}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                      below ? 'bg-error/15 text-error' : 'bg-success/15 text-success'
                    }`}
                  >
                    {fmt2(c.ach)}%
                  </span>
                </div>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className={`text-2xl font-extrabold tabular-nums leading-none ${c.accent}`}>
                    {fmt2(c.real)}%
                  </span>
                  {effectiveShowH1 && <DeltaInline cur={c.real} prev={c.prev} showPrev={false} />}
                </div>
                <div className="h-1.5 w-full rounded-full bg-background/60 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, Math.max(0, c.ach)).toFixed(1)}%`,
                      backgroundColor: below ? '#fa896b' : c.bar,
                    }}
                  />
                </div>
                <div className="space-y-0.5 tabular-nums">
                  {effectiveShowH1 && (
                    <div className="text-[10.5px] font-mono font-semibold text-foreground/85">
                      MTD H-1 ({periodInfo.h1Label}): {fmt2(c.prev)}%
                    </div>
                  )}
                  <div className="text-[10.5px] text-muted-foreground truncate">{c.meta}</div>
                </div>
              </button>
            );
          })}

          <div
            title={
              effectiveShowH1
                ? `H-1 (${periodInfo.h1Label}): ${fmt2(bk1.totalKpi)} → HI (${periodInfo.hiLabel}): ${fmt2(bk.totalKpi)}`
                : 'Total KPI Score (Target 100)'
            }
            className={`rounded-xl p-4 ${
              totBelow ? 'bg-lighterror' : 'bg-lightsuccess'
            } flex flex-col justify-between gap-2.5`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-foreground">
                Branch Pekalongan
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  totBelow ? 'bg-error/15 text-error' : 'bg-success/15 text-success'
                }`}
              >
                {totBelow ? 'BELOW' : 'ON TARGET'}
              </span>
            </div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span
                className={`text-2xl font-extrabold tabular-nums leading-none ${
                  totBelow ? 'text-error' : 'text-success'
                }`}
              >
                {fmt2(bk.totalKpi)}
              </span>
              {effectiveShowH1 && (
                <DeltaInline cur={bk.totalKpi} prev={bk1.totalKpi} isPct={false} showPrev={false} />
              )}
            </div>
            <div className="h-1.5 w-full rounded-full bg-background/60 overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.min(100, Math.max(0, bk.totalKpi)).toFixed(1)}%`,
                  backgroundColor: totBelow ? '#fa896b' : '#13deb9',
                }}
              />
            </div>
            <div className="space-y-0.5 tabular-nums">
              {effectiveShowH1 && (
                <div className="text-[10.5px] font-mono font-semibold text-foreground/85">
                  MTD H-1 ({periodInfo.h1Label}): {fmt2(bk1.totalKpi)}
                </div>
              )}
              <div className="text-[10.5px] text-muted-foreground">Total KPI Score • Target 100</div>
            </div>
          </div>
        </div>

        {/* Full KPI Matrix Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-[11.5px] border-collapse tabular-nums">
            <thead className="bg-muted/70 text-[10px] uppercase tracking-wider text-muted-foreground">
              <tr className="border-b border-border">
                <th
                  rowSpan={2}
                  className="sticky left-0 z-10 bg-muted px-5 py-3 text-left font-bold text-foreground border-r border-border min-w-[180px]"
                >
                  Service Area / STO
                </th>
                <th
                  colSpan={5}
                  className="px-2 py-2.5 text-center border-r border-border border-t-2 border-t-primary font-bold text-primary"
                >
                  TTI 3x24 Jam <span className="font-normal text-muted-foreground">(30)</span>
                </th>
                <th
                  colSpan={5}
                  className="px-2 py-2.5 text-center border-r border-border border-t-2 border-t-info font-bold text-info"
                >
                  FFG <span className="font-normal text-muted-foreground">(20.35)</span>
                </th>
                <th
                  colSpan={5}
                  className="px-2 py-2.5 text-center border-r border-border border-t-2 border-t-warning font-bold text-warning"
                >
                  TTR FFG <span className="font-normal text-muted-foreground">(12.37)</span>
                </th>
                <th
                  colSpan={5}
                  className="px-2 py-2.5 text-center border-r border-border border-t-2 border-t-success font-bold text-success"
                >
                  PS / RE <span className="font-normal text-muted-foreground">(37.28)</span>
                </th>
                <th
                  rowSpan={2}
                  className="px-3 py-2.5 text-center font-bold text-foreground border-t-2 border-t-foreground/40 min-w-[104px]"
                >
                  <div>Total KPI</div>
                  {effectiveShowH1 && (
                    <div className="text-[8.5px] font-medium text-muted-foreground normal-case tracking-normal mt-0.5 leading-none">
                      HI / H-1
                    </div>
                  )}
                </th>
              </tr>
              <tr className="border-b border-border text-[9.5px]">
                <th className="px-1.5 py-1.5 text-center">Comply</th>
                <th className="px-1.5 py-1.5 text-center">PS</th>
                <th className="px-2 py-1.5 text-center">
                  <div>Real</div>
                  {effectiveShowH1 && (
                    <div className="text-[8px] font-medium text-muted-foreground normal-case tracking-normal leading-none mt-0.5">
                      HI / H-1
                    </div>
                  )}
                </th>
                <th className="px-1.5 py-1.5 text-center">ACH</th>
                <th className="px-2 py-1.5 text-center border-r border-border">Score</th>

                <th className="px-1.5 py-1.5 text-center">Comply</th>
                <th className="px-1.5 py-1.5 text-center">PS</th>
                <th className="px-2 py-1.5 text-center">
                  <div>Real</div>
                  {effectiveShowH1 && (
                    <div className="text-[8px] font-medium text-muted-foreground normal-case tracking-normal leading-none mt-0.5">
                      HI / H-1
                    </div>
                  )}
                </th>
                <th className="px-1.5 py-1.5 text-center">ACH</th>
                <th className="px-2 py-1.5 text-center border-r border-border">Score</th>

                <th className="px-1.5 py-1.5 text-center">Comply</th>
                <th className="px-1.5 py-1.5 text-center">GGN</th>
                <th className="px-2 py-1.5 text-center">
                  <div>Real</div>
                  {effectiveShowH1 && (
                    <div className="text-[8px] font-medium text-muted-foreground normal-case tracking-normal leading-none mt-0.5">
                      HI / H-1
                    </div>
                  )}
                </th>
                <th className="px-1.5 py-1.5 text-center">ACH</th>
                <th className="px-2 py-1.5 text-center border-r border-border">Score</th>

                <th className="px-1.5 py-1.5 text-center">PS</th>
                <th className="px-1.5 py-1.5 text-center">RE</th>
                <th className="px-2 py-1.5 text-center">
                  <div>Real</div>
                  {effectiveShowH1 && (
                    <div className="text-[8px] font-medium text-muted-foreground normal-case tracking-normal leading-none mt-0.5">
                      HI / H-1
                    </div>
                  )}
                </th>
                <th className="px-1.5 py-1.5 text-center">ACH</th>
                <th className="px-2 py-1.5 text-center border-r border-border">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {computed.saRows.map(({ sa, k, k1, stos }) => {
                const isOpen = !!expandedSa[sa];
                return (
                  <SaKpiGroup
                    key={sa}
                    sa={sa}
                    isOpen={isOpen}
                    onToggle={() => setExpandedSa((prev) => ({ ...prev, [sa]: !prev[sa] }))}
                    saCells={renderMetricCells(k, k1, 'SA', sa, false)}
                    stos={stos.map(({ sto, k: sk, k1: sk1 }) => ({
                      sto,
                      cells: renderMetricCells(sk, sk1, 'STO', sto, true),
                    }))}
                  />
                );
              })}

              <tr className="bg-muted/70 font-bold border-t-2 border-border">
                <td className="sticky left-0 z-10 bg-muted px-5 py-3 border-r border-border text-foreground whitespace-nowrap">
                  BRANCH PEKALONGAN
                </td>
                {renderMetricCells(bk, bk1, 'BRANCH', 'BRANCH', false)}
              </tr>
            </tbody>
          </table>
        </div>
      </CardBox>

      {/* Crosscheck Detail Modal + Export Excel */}
      <Dialog
        open={modalState.open}
        onOpenChange={(open) => setModalState((prev) => ({ ...prev, open }))}
      >
        <DialogContent className="max-w-6xl max-h-[88vh] flex flex-col p-0 gap-0 overflow-hidden rounded-xl">
          <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
            <div className="flex items-center gap-2 flex-wrap pr-8">
              <DialogTitle className="text-base">
                {modalState.metricGroup.replace('_', ' ')} • {modalData?.scopeLabel || ''}
              </DialogTitle>
              {modalData && (
                <Badge variant="lightPrimary" className="text-[10.5px]">
                  {modalData.activePeriodText}
                </Badge>
              )}
            </div>
            <DialogDescription className="text-xs">
              Klik Unduh Excel untuk crosscheck data mentah sesuai periode HI atau MTD H-1.
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap gap-1">
                {(modalState.metricGroup === 'PS_RE'
                  ? [
                      { k: 'ps', l: `PS (${modalData?.k.rows.psRePs.length || 0})` },
                      { k: 're', l: `RE (${modalData?.k.rows.psReRe.length || 0})` },
                    ]
                  : [
                      {
                        k: 'all',
                        l: `Semua (${
                          modalState.metricGroup === 'TTI'
                            ? modalData?.k.rows.ttiAll.length || 0
                            : modalState.metricGroup === 'FFG'
                              ? modalData?.k.rows.ffgAll.length || 0
                              : modalData?.k.rows.ttrAll.length || 0
                        })`,
                      },
                      {
                        k: 'comply',
                        l: `Comply (${
                          modalState.metricGroup === 'TTI'
                            ? modalData?.k.rows.ttiComply.length || 0
                            : modalState.metricGroup === 'FFG'
                              ? modalData?.k.rows.ffgComply.length || 0
                              : modalData?.k.rows.ttrComply.length || 0
                        })`,
                      },
                      {
                        k: 'non_comply',
                        l: `Non-Comply (${
                          modalState.metricGroup === 'TTI'
                            ? modalData?.k.rows.ttiNonComply.length || 0
                            : modalState.metricGroup === 'FFG'
                              ? modalData?.k.rows.ffgNonComply.length || 0
                              : modalData?.k.rows.ttrNonComply.length || 0
                        })`,
                      },
                    ]
                ).map((t) => (
                  <button
                    key={t.k}
                    type="button"
                    onClick={() => setModalState((prev) => ({ ...prev, tab: t.k }))}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                      modalState.tab === t.k
                        ? 'bg-primary text-white'
                        : 'bg-muted text-muted-foreground hover:text-primary'
                    }`}
                  >
                    {t.l}
                  </button>
                ))}
              </div>

              <div className="inline-flex p-0.5 rounded-lg bg-muted border border-border text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setModalState((prev) => ({ ...prev, periodMode: 'hi' }))}
                  className={`px-2.5 py-1 rounded-md ${
                    modalState.periodMode === 'hi' ? 'bg-primary text-white' : 'text-muted-foreground'
                  }`}
                >
                  s.d. HI ({periodInfo.hiLabel})
                </button>
                <button
                  type="button"
                  disabled={!periodInfo.hasH1}
                  onClick={() => setModalState((prev) => ({ ...prev, periodMode: 'h1' }))}
                  className={`px-2.5 py-1 rounded-md disabled:opacity-40 ${
                    modalState.periodMode === 'h1' ? 'bg-primary text-white' : 'text-muted-foreground'
                  }`}
                >
                  MTD H-1 ({periodInfo.h1Label || '-'})
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-56">
                <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-2.5" />
                <Input
                  value={modalState.search}
                  onChange={(e) => setModalState((prev) => ({ ...prev, search: e.target.value }))}
                  placeholder="Cari SC / Order ID / STO..."
                  className="h-8 pl-8 text-xs"
                />
              </div>
              {canDownload && (
                <Button type="button" variant="outline" size="sm" onClick={handleExportKpiModal} className="h-8 text-xs gap-1.5 shrink-0">
                  <Download className="h-3.5 w-3.5 text-success" />
                  <span>Unduh Excel</span>
                </Button>
              )}
            </div>
          </div>

          <div className="overflow-auto flex-1">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-muted border-b border-border text-[10.5px] uppercase text-muted-foreground">
                {modalState.metricGroup === 'FFG' ? (
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center">No</th>
                    <th className="py-2.5 px-3">Order ID / No. Inet</th>
                    <th className="py-2.5 px-3">SA / STO</th>
                    <th className="py-2.5 px-3">Tgl PS</th>
                    <th className="py-2.5 px-3 text-center">Status FFG</th>
                    <th className="py-2.5 px-3">Tiket GGN</th>
                  </tr>
                ) : modalState.metricGroup === 'TTR_FFG' ? (
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center">No</th>
                    <th className="py-2.5 px-3">Trouble No / Order ID</th>
                    <th className="py-2.5 px-3">SA / STO</th>
                    <th className="py-2.5 px-3">Umur / TTR</th>
                    <th className="py-2.5 px-3 text-center">Status TTR</th>
                    <th className="py-2.5 px-3">Headline</th>
                  </tr>
                ) : (
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center">No</th>
                    <th className="py-2.5 px-3">SC / Customer</th>
                    <th className="py-2.5 px-3">SA / STO</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Created / PS</th>
                    <th className="py-2.5 px-3">
                      {modalState.metricGroup === 'TTI' ? 'Durasi & Hasil TTI' : 'Tim / Teknisi'}
                    </th>
                  </tr>
                )}
              </thead>
              <tbody className="divide-y divide-border">
                {activeModalRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-muted-foreground">
                      Tidak ada data ditemukan.
                    </td>
                  </tr>
                ) : modalState.metricGroup === 'FFG' ? (
                  (activeModalRows as FfgDetailRow[]).map((item, idx) => (
                    <tr key={`${item.row.order_id}-${idx}`} className="hover:bg-muted/40">
                      <td className="py-2.5 px-3 text-center font-mono text-muted-foreground">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-semibold">{item.row.order_id}</div>
                        <div className="text-[10.5px] text-muted-foreground font-mono">
                          {item.row.no_inet || '-'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{item.row.sto || '-'}</div>
                        <div className="text-[10.5px] text-muted-foreground">
                          {getOrderSaUnified(item.row)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">{fmtShortDate(item.row.tgl_ps)}</td>
                      <td className="py-2.5 px-3 text-center">
                        <Badge variant={item.isComply ? 'lightSuccess' : 'lightError'} className="text-[10px]">
                          {item.isComply ? 'COMPLY' : 'NON-COMPLY'}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-[11px]">
                        {item.incidents.length > 0
                          ? item.incidents.map((i) => `${i.row.trouble_no} (${Math.round(i.ageDays)} hr)`).join(', ')
                          : '-'}
                      </td>
                    </tr>
                  ))
                ) : modalState.metricGroup === 'TTR_FFG' ? (
                  (activeModalRows as TtrDetailRow[]).map((item, idx) => (
                    <tr key={`${item.row.trouble_no}-${idx}`} className="hover:bg-muted/40">
                      <td className="py-2.5 px-3 text-center font-mono text-muted-foreground">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-semibold">{item.row.trouble_no}</div>
                        <div className="text-[10.5px] text-muted-foreground font-mono">
                          {item.row.order_id || '-'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{item.row.sto || '-'}</div>
                        <div className="text-[10.5px] text-muted-foreground">
                          {getOrderSaUnified(item.row)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        {Math.round(item.ageDays)} hr •{' '}
                        {item.row.ttr_open_tclose != null ? `${Number(item.row.ttr_open_tclose).toFixed(1)}j` : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <Badge variant={item.isComply ? 'lightSuccess' : 'lightError'} className="text-[10px]">
                          {item.row.f_ttr || (item.isComply ? 'TTR-COMP' : 'NON-COMP')}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 max-w-[240px] truncate">{item.row.trouble_headline || '-'}</td>
                    </tr>
                  ))
                ) : modalState.metricGroup === 'TTI' ? (
                  (activeModalRows as TtiDetailRow[]).map((item, idx) => (
                    <tr key={`${item.order.sc_normalized}-${idx}`} className="hover:bg-muted/40">
                      <td className="py-2.5 px-3 text-center font-mono text-muted-foreground">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-semibold">{item.order.sc_normalized}</div>
                        <div className="text-[10.5px] text-muted-foreground truncate max-w-[200px]">
                          {item.order.customer_name || '-'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{item.order.workzone || '-'}</div>
                        <div className="text-[10.5px] text-muted-foreground">
                          {getOrderSaUnified(item.order)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge status={getEffectiveStatusInfo(item.order).status} />
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[10.5px]">
                        <div>Cr: {fmtShortDate(item.order.date_created)}</div>
                        <div className="text-success">PS: {fmtShortDate(getEffectivePsDate(item.order))}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-mono font-semibold mr-2">
                          {item.durasiJam !== null ? `${item.durasiJam.toFixed(1)} jam` : '-'}
                        </span>
                        <Badge variant={item.isComply ? 'lightSuccess' : 'lightError'} className="text-[10px]">
                          {item.isComply ? 'COMPLY' : 'NON-COMPLY'}
                        </Badge>
                      </td>
                    </tr>
                  ))
                ) : (
                  (activeModalRows as PsReDetailRow[]).map((item, idx) => (
                    <tr key={`${item.order.sc_normalized}-${idx}`} className="hover:bg-muted/40">
                      <td className="py-2.5 px-3 text-center font-mono text-muted-foreground">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-semibold flex items-center gap-1.5">
                          <span>{item.order.sc_normalized}</span>
                          {item.isCarryover && (
                            <Badge variant="lightWarning" className="text-[9.5px] px-1.5 py-0">
                              Carryover
                            </Badge>
                          )}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground truncate max-w-[200px]">
                          {item.order.customer_name || '-'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{item.order.workzone || '-'}</div>
                        <div className="text-[10.5px] text-muted-foreground">
                          {getOrderSaUnified(item.order)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge status={getEffectiveStatusInfo(item.order).status} />
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[10.5px]">
                        <div>Cr: {fmtShortDate(item.order.date_created)}</div>
                        {getEffectivePsDate(item.order) && (
                          <div className="text-success">PS: {fmtShortDate(getEffectivePsDate(item.order))}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{item.order.tim_nama || 'Unassigned'}</div>
                        {item.order.teknisi_nama && (
                          <div className="text-[10.5px] text-muted-foreground truncate max-w-[150px]">
                            {item.order.teknisi_nama}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="px-6 py-3 border-t border-border bg-muted/40 text-xs text-muted-foreground">
            Menampilkan {activeModalRows.length} data • {modalData?.activePeriodText || ''}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

function SaKpiGroup({
  sa,
  isOpen,
  onToggle,
  saCells,
  stos,
}: {
  sa: string;
  isOpen: boolean;
  onToggle: () => void;
  saCells: React.ReactNode;
  stos: { sto: string; cells: React.ReactNode }[];
}) {
  return (
    <>
      <tr onClick={onToggle} className="cursor-pointer hover:bg-lightprimary/40 transition-colors font-semibold">
        <td className="sticky left-0 z-10 bg-card px-5 py-3 border-r border-border text-foreground whitespace-nowrap">
          <span className="inline-flex items-center gap-2">
            <span className="w-5 h-5 rounded-md bg-muted border border-border inline-flex items-center justify-center text-muted-foreground">
              {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </span>
            <span>{sa}</span>
          </span>
        </td>
        {saCells}
      </tr>
      {isOpen &&
        stos.map(({ sto, cells }) => (
          <tr key={sto} className="text-[11px] bg-muted/30 hover:bg-lightprimary/30 transition-colors">
            <td className="sticky left-0 z-10 bg-muted/60 px-5 py-2 pl-10 border-r border-border text-muted-foreground font-mono">
              └ {sto}
            </td>
            {cells}
          </tr>
        ))}
    </>
  );
}

export default KpiProvisioningCard;
