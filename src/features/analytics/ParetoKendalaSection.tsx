import { useMemo, useState } from 'react';
import Chart from 'react-apexcharts';
import type { ApexOptions } from 'apexcharts';
import { BarChart3, ChevronDown, ChevronRight, ListTree, Search } from 'lucide-react';
import CardBox from 'src/components/shared/CardBox';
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
import { buildGroupedParetoData, type ParetoSummary } from 'src/lib/analytics-logic';
import {
  fmtShortDate,
  getEffectivePsDate,
  getEffectiveStatusDate,
  getEffectiveStatusInfo,
  getOrderSaUnified,
  SA_ANALYTICS_ORDER,
} from 'src/lib/kawal-logic';
import type { OrderRecord } from 'src/types/kawal';

interface ParetoKendalaSectionProps {
  reOrders: OrderRecord[];
}

type GlobalViewMode = 'both' | 'chart' | 'tree';
type SaViewMode = 'chart' | 'tree';

function truncateLabel(s: string, maxLen = 22): string {
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

const ParetoKendalaSection = ({ reOrders }: ParetoKendalaSectionProps) => {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  const [globalView, setGlobalView] = useState<GlobalViewMode>('both');
  const [saViewMode, setSaViewMode] = useState<Record<string, SaViewMode>>({});
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [modal, setModal] = useState<{
    open: boolean;
    title: string;
    subtitle: string;
    isSub: boolean;
    search: string;
    rows: OrderRecord[];
  }>({
    open: false,
    title: '',
    subtitle: '',
    isSub: false,
    search: '',
    rows: [],
  });

  const globalPareto = useMemo(() => buildGroupedParetoData(reOrders), [reOrders]);

  const perSaPareto = useMemo(() => {
    const items = SA_ANALYTICS_ORDER.map((sa) => ({
      sa,
      grouped: buildGroupedParetoData(reOrders.filter((o) => getOrderSaUnified(o) === sa)),
    }));
    const unifiedMaxPct = items.reduce((m, x) => Math.max(m, x.grouped.maxPct), 0);
    return { items, unifiedMaxPct };
  }, [reOrders]);

  const openDrilldown = (
    title: string,
    scopeLabel: string,
    isSub: boolean,
    pct: number,
    totalOrders: number,
    orders: OrderRecord[],
  ) => {
    setModal({
      open: true,
      title,
      subtitle: `${scopeLabel} • ${orders.length} order (${pct.toFixed(2)}% dari ${totalOrders} order)`,
      isSub,
      search: '',
      rows: orders,
    });
  };

  // Global Animated Pareto Combo Chart (Bar: Jumlah Kendala + Line: Kumulatif %)
  const globalComboChart = useMemo(() => {
    const groups = globalPareto.groups.slice(0, 12);
    const totalKdl = Math.max(1, globalPareto.totalKendalaOrders);
    let running = 0;
    const cumPctData = groups.map((g) => {
      running += g.count;
      return Number(((running / totalKdl) * 100).toFixed(1));
    });

    const foreColor = isDark ? '#7c8fac' : '#5a6a85';
    const gridColor = isDark ? 'rgba(124,143,172,0.16)' : 'rgba(133,146,173,0.2)';

    const series = [
      {
        name: 'Jumlah Kendala',
        type: 'column',
        data: groups.map((g) => g.count),
      },
      {
        name: 'Kumulatif %',
        type: 'line',
        data: cumPctData,
      },
    ];

    const options: ApexOptions = {
      chart: {
        type: 'line',
        background: 'transparent',
        fontFamily: 'inherit',
        foreColor,
        toolbar: { show: false },
        animations: {
          enabled: true,
          speed: 720,
          animateGradually: { enabled: true, delay: 90 },
          dynamicAnimation: { enabled: true, speed: 420 },
        },
        events: {
          dataPointSelection: (_event, _ctx, config) => {
            const idx = config?.dataPointIndex;
            const g = typeof idx === 'number' ? groups[idx] : undefined;
            if (!g) return;
            openDrilldown(
              g.name,
              'Semua Service Area',
              false,
              g.pct,
              globalPareto.totalOrders,
              g.orders,
            );
          },
        },
      },
      theme: { mode: isDark ? 'dark' : 'light' },
      colors: ['#fa896b', '#ffae1f'],
      fill: {
        type: ['gradient', 'solid'],
        gradient: {
          shade: isDark ? 'dark' : 'light',
          type: 'vertical',
          shadeIntensity: 0.25,
          gradientToColors: ['#ffae1f'],
          inverseColors: false,
          opacityFrom: 0.95,
          opacityTo: 0.8,
          stops: [0, 100],
        },
      },
      plotOptions: {
        bar: {
          columnWidth: '46%',
          borderRadius: 6,
          borderRadiusApplication: 'end',
        },
      },
      stroke: {
        width: [0, 2.8],
        curve: 'smooth',
      },
      markers: {
        size: [0, 4.5],
        strokeWidth: 2,
        strokeColors: isDark ? '#1c2536' : '#ffffff',
        hover: { size: 6.5 },
      },
      dataLabels: {
        enabled: true,
        enabledOnSeries: [0],
        offsetY: -8,
        style: {
          fontSize: '10.5px',
          fontWeight: 700,
          colors: [isDark ? '#eaeff4' : '#2a3547'],
        },
      },
      xaxis: {
        categories: groups.map((g) => truncateLabel(g.name, 18)),
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: {
          rotate: -20,
          style: { fontSize: '10.5px' },
        },
      },
      yaxis: [
        {
          title: { text: 'Order', style: { fontSize: '11px', fontWeight: 600 } },
          labels: { formatter: (v) => `${Math.round(v)}` },
        },
        {
          opposite: true,
          min: 0,
          max: 100,
          title: { text: 'Kumulatif %', style: { fontSize: '11px', fontWeight: 600 } },
          labels: { formatter: (v) => `${Math.round(v)}%` },
        },
      ],
      grid: {
        borderColor: gridColor,
        strokeDashArray: 4,
      },
      legend: {
        position: 'top',
        horizontalAlign: 'right',
        fontSize: '11.5px',
        fontWeight: 600,
      },
      tooltip: {
        theme: isDark ? 'dark' : 'light',
        shared: true,
        intersect: false,
        x: {
          formatter: (_val, opts) => {
            const idx = opts?.dataPointIndex;
            const g = typeof idx === 'number' ? groups[idx] : undefined;
            return g ? `${g.name} (${g.pct.toFixed(2)}% dari total order)` : '';
          },
        },
        y: [
          { formatter: (v) => `${v} order` },
          { formatter: (v) => `${Number(v).toFixed(1)}%` },
        ],
      },
    };

    return { series, options, hasData: groups.length > 0 };
  }, [globalPareto, isDark]);

  // Animated Sub-Error Tree (with staggered CSS bar grow & hover micro-interaction)
  const renderAnimatedTree = (
    grouped: ParetoSummary,
    scopeKey: string,
    scopeLabel: string,
    scaleMaxPct: number,
  ) => {
    if (grouped.groups.length === 0) {
      return (
        <div className="py-10 text-center text-xs text-muted-foreground">
          {grouped.totalOrders > 0 ? 'Tidak ada data kendala pada periode ini.' : 'Tidak ada data.'}
        </div>
      );
    }

    const denom = Math.max(0.01, scaleMaxPct || grouped.maxPct || 1);

    return (
      <div>
        <div className="grid grid-cols-[minmax(140px,42%)_1fr_46px_58px] items-center gap-3 px-5 py-2.5 bg-muted/60 border-b border-border text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          <div>Kendala / Sub-Kendala</div>
          <div />
          <div className="text-right">Jml</div>
          <div className="text-right">%</div>
        </div>
        <div className="divide-y divide-border">
          {grouped.groups.map((g, gIdx) => {
            const key = `${scopeKey}::${g.name}`;
            const isSingle = g.subs.length === 1 && g.subs[0].count === g.count;
            const expandable = g.subs.length > 0 && !isSingle;
            const isCol = !!collapsed[key];
            const barW = Math.min(100, Math.max(3, (g.pct / denom) * 100));

            return (
              <div key={key}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    openDrilldown(
                      isSingle ? `${g.name} — ${g.subs[0].name}` : g.name,
                      scopeLabel,
                      false,
                      g.pct,
                      grouped.totalOrders,
                      g.orders,
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      openDrilldown(
                        isSingle ? `${g.name} — ${g.subs[0].name}` : g.name,
                        scopeLabel,
                        false,
                        g.pct,
                        grouped.totalOrders,
                        g.orders,
                      );
                    }
                  }}
                  className="group grid grid-cols-[minmax(140px,42%)_1fr_46px_58px] items-center gap-3 px-5 py-2.5 hover:bg-lightprimary/45 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {expandable ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCollapsed((p) => ({ ...p, [key]: !p[key] }));
                          }}
                          className="w-4 h-4 rounded hover:bg-lightprimary text-muted-foreground flex items-center justify-center shrink-0 transition-transform"
                        >
                          {isCol ? (
                            <ChevronRight className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      ) : (
                        <span className="w-2 h-2 rounded-full bg-error shrink-0 ml-1" />
                      )}
                      <span className="text-xs font-bold text-foreground group-hover:text-primary transition-colors truncate">
                        {g.name}
                      </span>
                    </div>
                    {isSingle && (
                      <div className="text-[10.5px] text-muted-foreground truncate pl-5">
                        {g.subs[0].name}
                      </div>
                    )}
                  </div>
                  <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                    <div
                      className="ta-pareto-bar-grow h-full rounded-full bg-gradient-to-r from-[#fa896b] to-[#ffae1f] group-hover:brightness-110 transition-all"
                      style={{
                        width: `${barW.toFixed(1)}%`,
                        animationDelay: `${Math.min(gIdx * 55, 450)}ms`,
                      }}
                    />
                  </div>
                  <div className="text-right font-mono text-xs font-bold text-foreground tabular-nums">
                    {g.count}
                  </div>
                  <div className="text-right font-mono text-xs font-bold text-foreground tabular-nums">
                    {g.pct.toFixed(2)}%
                  </div>
                </div>

                {expandable && !isCol && (
                  <div className="pb-2">
                    {g.subs.map((s, sIdx) => {
                      const subW = Math.min(100, Math.max(3, (s.pct / denom) * 100));
                      return (
                        <div
                          key={`${key}::${s.name}`}
                          role="button"
                          tabIndex={0}
                          onClick={() =>
                            openDrilldown(
                              `${g.name} • ${s.name}`,
                              scopeLabel,
                              true,
                              s.pct,
                              grouped.totalOrders,
                              s.orders,
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              openDrilldown(
                                `${g.name} • ${s.name}`,
                                scopeLabel,
                                true,
                                s.pct,
                                grouped.totalOrders,
                                s.orders,
                              );
                            }
                          }}
                          className="group/sub grid grid-cols-[minmax(140px,42%)_1fr_46px_58px] items-center gap-3 px-5 py-1.5 hover:bg-lightprimary/30 transition-colors cursor-pointer"
                        >
                          <div className="pl-6 text-[11px] text-muted-foreground group-hover/sub:text-primary transition-colors truncate">
                            └ {s.name}
                          </div>
                          <div className="h-2 rounded-full bg-muted overflow-hidden">
                            <div
                              className="ta-pareto-bar-grow h-full rounded-full bg-warning/90 group-hover/sub:bg-warning transition-all"
                              style={{
                                width: `${subW.toFixed(1)}%`,
                                animationDelay: `${Math.min((gIdx + sIdx) * 45, 420)}ms`,
                              }}
                            />
                          </div>
                          <div className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                            {s.count}
                          </div>
                          <div className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                            {s.pct.toFixed(2)}%
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Per-SA Animated Horizontal Bar Chart builder
  const renderSaAnimatedBarChart = (sa: string, grouped: ParetoSummary) => {
    const groups = grouped.groups.slice(0, 8);
    if (groups.length === 0) {
      return (
        <div className="py-12 text-center text-xs text-muted-foreground">
          {grouped.totalOrders > 0 ? 'Tidak ada data kendala pada periode ini.' : 'Tidak ada data.'}
        </div>
      );
    }

    const foreColor = isDark ? '#7c8fac' : '#5a6a85';
    const gridColor = isDark ? 'rgba(124,143,172,0.16)' : 'rgba(133,146,173,0.18)';
    const chartH = Math.max(225, groups.length * 36 + 44);

    const options: ApexOptions = {
      chart: {
        type: 'bar',
        background: 'transparent',
        fontFamily: 'inherit',
        foreColor,
        toolbar: { show: false },
        animations: {
          enabled: true,
          speed: 680,
          animateGradually: { enabled: true, delay: 85 },
          dynamicAnimation: { enabled: true, speed: 380 },
        },
        events: {
          dataPointSelection: (_event, _ctx, config) => {
            const idx = config?.dataPointIndex;
            const g = typeof idx === 'number' ? groups[idx] : undefined;
            if (!g) return;
            openDrilldown(g.name, sa, false, g.pct, grouped.totalOrders, g.orders);
          },
        },
      },
      theme: { mode: isDark ? 'dark' : 'light' },
      colors: ['#fa896b'],
      fill: {
        type: 'gradient',
        gradient: {
          shade: isDark ? 'dark' : 'light',
          type: 'horizontal',
          shadeIntensity: 0.2,
          gradientToColors: ['#ffae1f'],
          inverseColors: false,
          opacityFrom: 0.95,
          opacityTo: 0.88,
          stops: [0, 100],
        },
      },
      plotOptions: {
        bar: {
          horizontal: true,
          borderRadius: 6,
          borderRadiusApplication: 'end',
          barHeight: '58%',
        },
      },
      dataLabels: {
        enabled: true,
        textAnchor: 'start',
        offsetX: 6,
        formatter: (_val, opts) => {
          const idx = opts?.dataPointIndex;
          const g = typeof idx === 'number' ? groups[idx] : undefined;
          return g ? `${g.count} (${g.pct.toFixed(1)}%)` : '';
        },
        style: {
          fontSize: '10.5px',
          fontWeight: 600,
          colors: [isDark ? '#eaeff4' : '#2a3547'],
        },
      },
      xaxis: {
        categories: groups.map((g) => truncateLabel(g.name, 20)),
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: { formatter: (v) => `${Math.round(Number(v))}` },
      },
      yaxis: {
        labels: {
          maxWidth: 145,
          style: { fontSize: '11px', fontWeight: 500 },
        },
      },
      grid: {
        borderColor: gridColor,
        strokeDashArray: 3,
        padding: { right: 28 },
      },
      tooltip: {
        theme: isDark ? 'dark' : 'light',
        y: {
          formatter: (_v, opts) => {
            const idx = opts?.dataPointIndex;
            const g = typeof idx === 'number' ? groups[idx] : undefined;
            return g ? `${g.count} order (${g.pct.toFixed(2)}% dari ${grouped.totalOrders})` : '';
          },
        },
      },
    };

    return (
      <div className="px-3 pt-2 pb-1">
        <Chart
          key={`pareto-sa-${sa}-${isDark ? 'd' : 'l'}-${groups.length}`}
          options={options}
          series={[{ name: 'Kendala', data: groups.map((g) => g.count) }]}
          type="bar"
          height={chartH}
          width="100%"
        />
      </div>
    );
  };

  const filteredModalRows = useMemo(() => {
    const q = modal.search.trim().toLowerCase();
    if (!q) return modal.rows;
    return modal.rows.filter((o) =>
      `${o.sc_normalized} ${o.customer_name || ''} ${o.workzone || ''} ${o.tim_nama || ''} ${o.kpro_suberror_code || ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [modal.rows, modal.search]);

  return (
    <>
      {/* GLOBAL PARETO KENDALA — Animated Combo Chart + Animated Sub-Error Tree */}
      <CardBox className="p-0 overflow-hidden rounded-xl border border-border bg-card">
        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3 className="card-title">Pareto Kendala</h3>
            <Badge variant="gray" className="font-mono text-[11px]">
              {globalPareto.totalKendalaOrders} kendala / {globalPareto.totalOrders} order (
              {globalPareto.kendalaPct}%)
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex p-1 rounded-lg bg-muted border border-border text-xs font-medium">
              {(
                [
                  ['both', 'Grafik + Rincian'],
                  ['chart', 'Grafik'],
                  ['tree', 'Sub-Error'],
                ] as const
              ).map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setGlobalView(mode)}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    globalView === mode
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

        {(globalView === 'both' || globalView === 'chart') && (
          <div className={globalView === 'both' ? 'px-5 pt-4 pb-2 border-b border-border' : 'px-5 py-4'}>
            {globalComboChart.hasData ? (
              <>
                <Chart
                  key={`pareto-global-${isDark ? 'd' : 'l'}-${globalPareto.totalKendalaOrders}`}
                  options={globalComboChart.options}
                  series={globalComboChart.series}
                  type="line"
                  height={295}
                  width="100%"
                />
                <p className="text-[11px] text-muted-foreground text-center pb-1">
                  Klik batang kendala pada grafik untuk melihat detail daftar order.
                </p>
              </>
            ) : (
              <div className="py-10 text-center text-xs text-muted-foreground">
                Tidak ada data kendala pada periode ini.
              </div>
            )}
          </div>
        )}

        {(globalView === 'both' || globalView === 'tree') &&
          renderAnimatedTree(globalPareto, 'GLOBAL', 'Semua Service Area', globalPareto.maxPct)}
      </CardBox>

      {/* 4 SERVICE AREA PARETO CARDS — Animated Horizontal Bar Chart + Toggleable Sub-Error Tree */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {perSaPareto.items.map(({ sa, grouped }) => {
          const mode = saViewMode[sa] || 'chart';
          return (
            <CardBox key={sa} className="p-0 overflow-hidden rounded-xl border border-border bg-card flex flex-col">
              <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <h4 className="text-sm font-bold text-foreground truncate">
                    Pareto Kendala — {sa}
                  </h4>
                  <Badge variant="gray" className="font-mono text-[10.5px]">
                    {grouped.totalKendalaOrders} / {grouped.totalOrders} ({grouped.kendalaPct}%)
                  </Badge>
                </div>

                <div className="inline-flex p-0.5 rounded-lg bg-muted border border-border text-[11px] font-medium shrink-0">
                  <button
                    type="button"
                    onClick={() => setSaViewMode((p) => ({ ...p, [sa]: 'chart' }))}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors ${
                      mode === 'chart'
                        ? 'bg-primary text-white font-semibold shadow-xs'
                        : 'text-muted-foreground hover:text-primary'
                    }`}
                  >
                    <BarChart3 className="h-3 w-3" />
                    <span>Grafik</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSaViewMode((p) => ({ ...p, [sa]: 'tree' }))}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors ${
                      mode === 'tree'
                        ? 'bg-primary text-white font-semibold shadow-xs'
                        : 'text-muted-foreground hover:text-primary'
                    }`}
                  >
                    <ListTree className="h-3 w-3" />
                    <span>Sub-Error</span>
                  </button>
                </div>
              </div>

              <div className="flex-1">
                {mode === 'chart'
                  ? renderSaAnimatedBarChart(sa, grouped)
                  : renderAnimatedTree(grouped, sa, sa, perSaPareto.unifiedMaxPct)}
              </div>
            </CardBox>
          );
        })}
      </div>

      {/* DRILLDOWN ORDER DETAIL MODAL */}
      <Dialog open={modal.open} onOpenChange={(open) => setModal((p) => ({ ...p, open }))}>
        <DialogContent className="max-w-5xl max-h-[88vh] flex flex-col p-0 gap-0 overflow-hidden rounded-xl">
          <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
            <div className="flex items-center gap-2 pr-8">
              <DialogTitle className="text-base">{modal.title}</DialogTitle>
              <Badge variant={modal.isSub ? 'lightWarning' : 'lightError'}>
                {modal.isSub ? 'Sub-Error' : 'Error'}
              </Badge>
            </div>
            <DialogDescription className="text-xs">{modal.subtitle}</DialogDescription>
          </DialogHeader>
          <div className="px-6 py-3 border-b border-border flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs text-muted-foreground font-medium">
              Menampilkan {filteredModalRows.length} dari {modal.rows.length} order
            </span>
            <div className="relative w-64">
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
                  <th className="py-2.5 px-3">Tim</th>
                  <th className="py-2.5 px-3">Error / Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredModalRows.map((o, idx) => {
                  const st = getEffectiveStatusInfo(o);
                  return (
                    <tr key={`${o.sc_normalized}-${idx}`} className="hover:bg-muted/40">
                      <td className="py-2.5 px-3 text-center font-mono text-muted-foreground">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-semibold">{o.sc_normalized}</div>
                        <div className="text-[10.5px] text-muted-foreground truncate max-w-[200px]">
                          {o.customer_name || '-'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{o.workzone || '-'}</div>
                        <div className="text-[10.5px] text-muted-foreground">{getOrderSaUnified(o)}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge status={st.status} />
                        <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                          {fmtShortDate(
                            st.status === 'PS' ? getEffectivePsDate(o) : getEffectiveStatusDate(o),
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold">{o.tim_nama || 'Unassigned'}</td>
                      <td className="py-2.5 px-3">
                        <div className="text-[11px] font-semibold text-warning">
                          {[o.kpro_error_code, o.kpro_suberror_code].filter(Boolean).join(' / ') || '-'}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground truncate max-w-[240px]">
                          {o.catatan_teknisi || o.engineer_memo_short || o.detail_kendala_manual || ''}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ParetoKendalaSection;
