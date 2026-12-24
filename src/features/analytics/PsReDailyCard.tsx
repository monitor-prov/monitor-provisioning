import { useMemo, useState } from 'react';
import Chart from 'react-apexcharts';
import type { ApexOptions } from 'apexcharts';
import { ChevronDown, ChevronRight, LineChart, Search } from 'lucide-react';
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
import { useTheme } from 'src/components/provider/theme-provider';
import {
  buildPsReDailyData,
  DAY_SHORT_NAMES,
  PS_RE_DAILY_TARGET,
  type PsReScopeBucket,
} from 'src/lib/analytics-logic';
import {
  fmtShortDate,
  getEffectivePsDate,
  getEffectiveStatusInfo,
  getOrderSaUnified,
  SA_ANALYTICS_ORDER,
  STO_TO_SA,
} from 'src/lib/kawal-logic';
import type { OrderRecord } from 'src/types/kawal';

interface PsReDailyCardProps {
  orders: OrderRecord[];
  selYear: number;
  selMonth: number;
}

type DisplayMode = 'both' | 'pct' | 'count';

const PsReDailyCard = ({ orders, selYear, selMonth }: PsReDailyCardProps) => {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  const [mode, setMode] = useState<DisplayMode>('both');
  const [showChart, setShowChart] = useState(true);
  const [showH1, setShowH1] = useState(true);
  const [expandedSa, setExpandedSa] = useState<Record<string, boolean>>({});
  const [modal, setModal] = useState<{
    open: boolean;
    title: string;
    pctText: string;
    meets: boolean;
    tab: 'ps' | 're';
    search: string;
    psRows: { order: OrderRecord; isCarryover: boolean }[];
    reRows: OrderRecord[];
  }>({
    open: false,
    title: '',
    pctText: '',
    meets: true,
    tab: 'ps',
    search: '',
    psRows: [],
    reRows: [],
  });

  const data = useMemo(
    () => buildPsReDailyData(orders, selYear, selMonth),
    [orders, selYear, selMonth],
  );

  const daysList = useMemo(
    () => Array.from({ length: data.endDay }, (_, i) => i + 1),
    [data.endDay],
  );

  const openModal = (scopeLabel: string, bucket: PsReScopeBucket, dayNum: number) => {
    const isMtd = dayNum === 0;
    const psRows = isMtd ? bucket.mtdPs : bucket.days[dayNum]?.ps || [];
    const reRows = isMtd ? bucket.mtdRe : bucket.days[dayNum]?.re || [];
    const psCnt = psRows.length;
    const reCnt = reRows.length;
    const pctVal = reCnt > 0 ? (psCnt / reCnt) * 100 : null;
    const meets = pctVal !== null ? pctVal >= PS_RE_DAILY_TARGET : true;
    const pctText = psCnt === 0 && reCnt === 0 ? '0.00%' : pctVal !== null ? `${pctVal.toFixed(2)}%` : '>100%';
    const dateLbl = isMtd
      ? `MTD 1–${data.endDay} ${data.monthName} ${data.selYear}`
      : `${String(dayNum).padStart(2, '0')} ${data.monthName} ${data.selYear}`;

    setModal({
      open: true,
      title: `${scopeLabel} • ${dateLbl}`,
      pctText,
      meets,
      tab: psCnt > 0 ? 'ps' : 're',
      search: '',
      psRows,
      reRows,
    });
  };

  // ApexCharts Multi-Line Series & Options (gaya Tailwind Admin smooth line chart)
  const { chartSeries, chartOptions } = useMemo(() => {
    const meta = [
      { name: 'BRANCH PEKALONGAN', bucket: data.branchBucket },
      ...SA_ANALYTICS_ORDER.map((sa) => ({ name: sa, bucket: data.saBuckets[sa] })),
    ];

    const series = meta.map((m) => ({
      name: m.name,
      data: daysList.map((d) => {
        const obj = m.bucket?.days[d];
        const ps = obj ? obj.ps.length : 0;
        const re = obj ? obj.re.length : 0;
        return re > 0 ? Number(((ps / re) * 100).toFixed(1)) : null;
      }),
    }));

    const gridColor = isDark ? '#333f55' : '#e5eaef';
    const foreColor = isDark ? '#7c8fac' : '#5a6a85';
    const branchStroke = isDark ? '#eaeff4' : '#2a3547';

    const options: ApexOptions = {
      chart: {
        type: 'line',
        background: 'transparent',
        fontFamily: 'inherit',
        foreColor,
        toolbar: { show: false },
        zoom: { enabled: false },
      },
      theme: { mode: isDark ? 'dark' : 'light' },
      colors: [branchStroke, '#5d87ff', '#ffae1f', '#13deb9', '#8754ec'],
      stroke: { width: [3, 2, 2, 2, 2], curve: 'smooth' },
      markers: { size: [3, 0, 0, 0, 0], hover: { size: 5 } },
      dataLabels: { enabled: false },
      xaxis: {
        categories: daysList.map((d) => String(d).padStart(2, '0')),
        axisBorder: { show: false },
        axisTicks: { show: false },
      },
      yaxis: {
        min: 0,
        labels: { formatter: (v: number) => `${Math.round(v)}%` },
      },
      annotations: {
        yaxis: [
          {
            y: PS_RE_DAILY_TARGET,
            borderColor: '#fa896b',
            strokeDashArray: 4,
            borderWidth: 1.5,
            label: {
              borderColor: '#fa896b',
              style: { color: '#ffffff', background: '#fa896b', fontSize: '10px', fontWeight: 700 },
              text: `Target ${PS_RE_DAILY_TARGET}%`,
            },
          },
        ],
      },
      grid: { borderColor: gridColor, strokeDashArray: 3 },
      legend: { position: 'top', horizontalAlign: 'left', fontSize: '11.5px', fontWeight: 600 },
      tooltip: { theme: isDark ? 'dark' : 'light', shared: true, intersect: false },
    };

    return { chartSeries: series, chartOptions: options };
  }, [data, daysList, isDark]);

  const renderCell = (scopeLabel: string, bucket: PsReScopeBucket, d: number, isSub = false) => {
    const obj = bucket.days[d];
    const ps = obj.ps.length;
    const re = obj.re.length;
    const isToday = data.isCurMonth && d === data.endDay;
    if (ps === 0 && re === 0) {
      return (
        <td key={d} className={`px-1 py-2 text-center border-b border-border ${isToday ? 'bg-lightprimary/50' : ''}`}>
          <span className="text-muted-foreground/25">—</span>
        </td>
      );
    }
    const pct = re > 0 ? (ps / re) * 100 : null;
    const meets = pct !== null ? pct >= PS_RE_DAILY_TARGET : true;
    const pctText = pct !== null ? `${pct.toFixed(0)}%` : '>100%';
    return (
      <td key={d} className={`px-1 ${isSub ? 'py-1.5' : 'py-2'} text-center border-b border-border ${isToday ? 'bg-lightprimary/50' : ''}`}>
        <button
          type="button"
          onClick={() => openModal(scopeLabel, bucket, d)}
          className="w-full px-1 py-0.5 rounded hover:bg-lightprimary transition-colors leading-tight"
        >
          {mode !== 'count' && (
            <div className={`text-[10.5px] font-bold ${meets ? 'text-success' : 'text-error'}`}>
              {pctText}
            </div>
          )}
          {mode !== 'pct' && (
            <div className="text-[9.5px] font-mono text-muted-foreground">
              {ps}/{re}
            </div>
          )}
        </button>
      </td>
    );
  };

  const hasH1 = data.endDay > 1;
  const effectiveShowH1 = showH1 && hasH1;
  const h1ShortLabel = hasH1
    ? `${String(data.endDay - 1).padStart(2, '0')} ${data.monthName.slice(0, 3)}`
    : '';

  const renderMtd = (scopeLabel: string, bucket: PsReScopeBucket, isSub = false) => {
    const ps = bucket.mtdPs.length;
    const re = bucket.mtdRe.length;
    const pct = re > 0 ? (ps / re) * 100 : null;
    const meets = pct !== null ? pct >= PS_RE_DAILY_TARGET : true;
    const pctText = ps === 0 && re === 0 ? '—' : pct !== null ? `${pct.toFixed(2)}%` : '>100%';

    const lastDayObj = bucket.days[data.endDay] || { ps: [], re: [] };
    const h1Ps = ps - lastDayObj.ps.length;
    const h1Re = re - lastDayObj.re.length;
    const h1Pct = h1Re > 0 ? (h1Ps / h1Re) * 100 : 0;
    const diff =
      pct !== null
        ? Number((Number(pct.toFixed(2)) - Number(h1Pct.toFixed(2))).toFixed(2))
        : 0;

    return (
      <td className={`px-2.5 ${isSub ? 'py-1.5' : 'py-2'} text-center border-b border-l border-border bg-muted/60 whitespace-nowrap`}>
        <button
          type="button"
          onClick={() => openModal(scopeLabel, bucket, 0)}
          className="px-1.5 py-0.5 rounded hover:bg-lightprimary transition-colors leading-tight"
        >
          <div
            className={`inline-flex px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
              ps === 0 && re === 0
                ? 'text-muted-foreground'
                : meets
                  ? 'bg-lightsuccess text-success'
                  : 'bg-lighterror text-error'
            }`}
          >
            {pctText}
          </div>
          {effectiveShowH1 && pct !== null && (
            <div className="mt-0.5 font-mono text-[9px] tabular-nums whitespace-nowrap flex items-center justify-center gap-1">
              <span className="text-muted-foreground">{h1Pct.toFixed(2)}%</span>
              {Math.abs(diff) >= 0.005 ? (
                <span className={diff > 0 ? 'text-success font-semibold' : 'text-error font-semibold'}>
                  {diff > 0 ? `▲+${diff.toFixed(2)}` : `▼${diff.toFixed(2)}`}
                </span>
              ) : (
                <span className="text-muted-foreground/50">—</span>
              )}
            </div>
          )}
          <div className="text-[9.5px] font-mono text-muted-foreground mt-0.5">
            {ps} / {re}
          </div>
        </button>
      </td>
    );
  };

  const filteredModalRows = useMemo(() => {
    const q = modal.search.trim().toLowerCase();
    const list =
      modal.tab === 'ps'
        ? modal.psRows
        : modal.reRows.map((order) => ({ order, isCarryover: false }));
    if (!q) return list;
    return list.filter(({ order }) =>
      `${order.sc_normalized} ${order.customer_name || ''} ${order.workzone || ''} ${order.tim_nama || ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [modal.tab, modal.psRows, modal.reRows, modal.search]);

  return (
    <>
      <CardBox className="p-0 overflow-hidden rounded-xl border border-border bg-card">
        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="card-title">PS / RE Harian</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              1 – {data.endDay} {data.monthName} {data.selYear} • Target {PS_RE_DAILY_TARGET}%
              {effectiveShowH1 ? ` • vs H-1 (${h1ShortLabel})` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground cursor-pointer">
              <span>H-1</span>
              <Switch checked={showH1} onCheckedChange={setShowH1} />
            </label>
            <Button
              type="button"
              size="sm"
              variant={showChart ? 'lightprimary' : 'outline'}
              onClick={() => setShowChart((p) => !p)}
              className="h-8 text-xs gap-1.5"
            >
              <LineChart className="h-3.5 w-3.5" />
              <span>Grafik Tren</span>
            </Button>
            <div className="inline-flex p-1 rounded-lg bg-muted border border-border text-xs font-medium">
              {(
                [
                  ['both', 'Ringkas'],
                  ['pct', '%'],
                  ['count', 'PS/RE'],
                ] as const
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`px-2.5 py-0.5 rounded-md transition-colors ${
                    mode === m
                      ? 'bg-primary text-white font-semibold shadow-xs'
                      : 'text-muted-foreground hover:text-primary'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>

        {showChart && (
          <div className="px-5 pt-4 pb-2 border-b border-border">
            <Chart options={chartOptions} series={chartSeries} type="line" height={250} width="100%" />
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse tabular-nums">
            <thead className="bg-muted/70 text-[10px] uppercase text-muted-foreground">
              <tr>
                <th className="sticky left-0 z-10 bg-muted px-5 py-3 text-left font-bold text-foreground border-b border-r border-border min-w-[175px]">
                  Service Area / STO
                </th>
                {daysList.map((d) => {
                  const wk = DAY_SHORT_NAMES[new Date(selYear, selMonth - 1, d).getDay()];
                  const isToday = data.isCurMonth && d === data.endDay;
                  return (
                    <th
                      key={d}
                      className={`px-1.5 py-2 text-center border-b border-border min-w-[48px] ${
                        isToday ? 'bg-lightprimary text-primary border-t-2 border-t-primary' : ''
                      }`}
                    >
                      <div className="text-[11px] font-bold">{String(d).padStart(2, '0')}</div>
                      <div className="text-[9px] font-medium opacity-75">{wk}</div>
                    </th>
                  );
                })}
                <th className="px-3 py-2 text-center font-bold text-success border-b border-l border-border border-t-2 border-t-success bg-muted min-w-[112px]">
                  <div>MTD</div>
                  {effectiveShowH1 && (
                    <div className="text-[8px] font-medium text-muted-foreground normal-case tracking-normal mt-0.5 leading-none">
                      HI / H-1
                    </div>
                  )}
                </th>
              </tr>
            </thead>
            <tbody>
              {SA_ANALYTICS_ORDER.map((sa) => {
                const isOpen = !!expandedSa[sa];
                const stos = Object.keys(STO_TO_SA).filter((s) => STO_TO_SA[s] === sa);
                return (
                  <SaPsReRows
                    key={sa}
                    sa={sa}
                    isOpen={isOpen}
                    onToggle={() => setExpandedSa((prev) => ({ ...prev, [sa]: !prev[sa] }))}
                    saRow={
                      <>
                        {daysList.map((d) => renderCell(sa, data.saBuckets[sa], d, false))}
                        {renderMtd(sa, data.saBuckets[sa], false)}
                      </>
                    }
                    stoRows={stos.map((sto) => ({
                      sto,
                      cells: (
                        <>
                          {daysList.map((d) => renderCell(`${sa} / ${sto}`, data.stoBuckets[sto], d, true))}
                          {renderMtd(`${sa} / ${sto}`, data.stoBuckets[sto], true)}
                        </>
                      ),
                    }))}
                  />
                );
              })}

              <tr className="bg-muted/70 font-bold border-t-2 border-border">
                <td className="sticky left-0 z-10 bg-muted px-5 py-3 border-b border-r border-border text-foreground whitespace-nowrap">
                  BRANCH PEKALONGAN
                </td>
                {daysList.map((d) => renderCell('BRANCH PEKALONGAN', data.branchBucket, d, false))}
                {renderMtd('BRANCH PEKALONGAN', data.branchBucket, false)}
              </tr>
            </tbody>
          </table>
        </div>
      </CardBox>

      <Dialog open={modal.open} onOpenChange={(open) => setModal((p) => ({ ...p, open }))}>
        <DialogContent className="max-w-5xl max-h-[88vh] flex flex-col p-0 gap-0 overflow-hidden rounded-xl">
          <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
            <div className="flex items-center gap-2 pr-8">
              <DialogTitle className="text-base">{modal.title}</DialogTitle>
              <Badge variant={modal.meets ? 'lightSuccess' : 'lightError'}>{modal.pctText}</Badge>
            </div>
            <DialogDescription className="text-xs">
              PS: {modal.psRows.length} • RE: {modal.reRows.length}
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setModal((p) => ({ ...p, tab: 'ps' }))}
                className={`px-3 py-1 rounded-md text-xs font-semibold ${
                  modal.tab === 'ps' ? 'bg-success text-white' : 'bg-muted text-muted-foreground'
                }`}
              >
                PS ({modal.psRows.length})
              </button>
              <button
                type="button"
                onClick={() => setModal((p) => ({ ...p, tab: 're' }))}
                className={`px-3 py-1 rounded-md text-xs font-semibold ${
                  modal.tab === 're' ? 'bg-primary text-white' : 'bg-muted text-muted-foreground'
                }`}
              >
                RE ({modal.reRows.length})
              </button>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-2.5" />
              <Input
                value={modal.search}
                onChange={(e) => setModal((p) => ({ ...p, search: e.target.value }))}
                placeholder="Cari SC, STO, Tim..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          <div className="overflow-auto flex-1">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-muted border-b border-border text-[10.5px] uppercase text-muted-foreground">
                <tr>
                  <th className="py-2.5 px-3 w-10 text-center">No</th>
                  <th className="py-2.5 px-3">SC / Customer</th>
                  <th className="py-2.5 px-3">SA / STO</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Created / PS</th>
                  <th className="py-2.5 px-3">Tim</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredModalRows.map(({ order, isCarryover }, idx) => (
                  <tr key={`${order.sc_normalized}-${idx}`} className="hover:bg-muted/40">
                    <td className="py-2.5 px-3 text-center font-mono text-muted-foreground">{idx + 1}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-semibold flex items-center gap-1.5">
                        <span>{order.sc_normalized}</span>
                        {isCarryover && (
                          <Badge variant="lightWarning" className="text-[9.5px] px-1.5 py-0">
                            Carryover
                          </Badge>
                        )}
                      </div>
                      <div className="text-[10.5px] text-muted-foreground truncate max-w-[200px]">
                        {order.customer_name || '-'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold">{order.workzone || '-'}</div>
                      <div className="text-[10.5px] text-muted-foreground">{getOrderSaUnified(order)}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge status={getEffectiveStatusInfo(order).status} />
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[10.5px]">
                      <div>Cr: {fmtShortDate(order.date_created)}</div>
                      {getEffectivePsDate(order) && (
                        <div className="text-success">PS: {fmtShortDate(getEffectivePsDate(order))}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-semibold">{order.tim_nama || 'Unassigned'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

function SaPsReRows({
  sa,
  isOpen,
  onToggle,
  saRow,
  stoRows,
}: {
  sa: string;
  isOpen: boolean;
  onToggle: () => void;
  saRow: React.ReactNode;
  stoRows: { sto: string; cells: React.ReactNode }[];
}) {
  return (
    <>
      <tr className="hover:bg-lightprimary/40 transition-colors font-semibold">
        <td
          onClick={onToggle}
          className="sticky left-0 z-10 bg-card px-5 py-2.5 border-b border-r border-border text-foreground cursor-pointer select-none whitespace-nowrap"
        >
          <span className="inline-flex items-center gap-2">
            <span className="w-5 h-5 rounded-md bg-muted border border-border inline-flex items-center justify-center text-muted-foreground">
              {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </span>
            <span>{sa}</span>
          </span>
        </td>
        {saRow}
      </tr>
      {isOpen &&
        stoRows.map(({ sto, cells }) => (
          <tr key={sto} className="bg-muted/30 hover:bg-lightprimary/30 text-[11px]">
            <td className="sticky left-0 z-10 bg-muted/60 px-5 py-1.5 pl-10 border-b border-r border-border font-mono text-muted-foreground">
              └ {sto}
            </td>
            {cells}
          </tr>
        ))}
    </>
  );
}

export default PsReDailyCard;
