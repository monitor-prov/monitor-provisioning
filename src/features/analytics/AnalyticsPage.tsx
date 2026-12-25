import { useEffect, useMemo, useState } from 'react';
import Chart from 'react-apexcharts';
import type { ApexOptions } from 'apexcharts';
import { Icon } from '@iconify/react';
import BreadcrumbComp from 'src/layouts/full/shared/breadcrumb/BreadcrumbComp';
import CardBox from 'src/components/shared/CardBox';
import { Badge } from 'src/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'src/components/ui/select';
import iconUser from 'src/assets/images/svgs/icon-user-male.svg';
import iconSpeech from 'src/assets/images/svgs/icon-speech-bubble.svg';
import iconFavorites from 'src/assets/images/svgs/icon-favorites.svg';
import iconConnect from 'src/assets/images/svgs/icon-connect.svg';
import iconTasks from 'src/assets/images/svgs/icon-tasks.svg';
import iconPie from 'src/assets/images/svgs/icon-pie.svg';
import iconMailbox from 'src/assets/images/svgs/icon-mailbox.svg';
import iconBriefcase from 'src/assets/images/svgs/icon-briefcase.svg';
import { useKawalData } from 'src/context/KawalDataContext';
import { useTheme } from 'src/components/provider/theme-provider';
import {
  fmtShortDate,
  getEffectivePsDate,
  getEffectiveStatus,
  getOrderSaUnified,
  MONTH_NAMES,
  SA_ANALYTICS_ORDER,
} from 'src/lib/kawal-logic';
import { isKproOfficialPs, isKproPsbIndihome } from 'src/lib/kpi-logic';
import {
  buildGroupedParetoData,
  buildPsReDailyData,
  calcKpiRowDetailed,
  PS_RE_DAILY_TARGET,
} from 'src/lib/analytics-logic';
import SaSummaryMatrixCard from './SaSummaryMatrixCard';
import KpiProvisioningCard from './KpiProvisioningCard';
import PsReDailyCard from './PsReDailyCard';
import ParetoKendalaSection from './ParetoKendalaSection';
import { loadSessionFilter, saveSessionFilter } from 'src/lib/filter-session';
import FfgUploadModal from './FfgUploadModal';

const AnalyticsPage = () => {
  const now = new Date();
  const {
    orders,
    ffgRows,
    ffgncRows,
    lastSourceDates,
    ensureAnalyticsLoaded,
    reloadMasterData,
  } = useKawalData();

  useEffect(() => {
    void ensureAnalyticsLoaded();
  }, [ensureAnalyticsLoaded]);
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  const [savedAnalytics] = useState(() =>
    loadSessionFilter<{ selYear: number; selMonth: number }>('analytics'),
  );
  const [selYear, setSelYear] = useState<number>(() =>
    typeof savedAnalytics?.selYear === 'number' ? savedAnalytics.selYear : now.getFullYear(),
  );
  const [selMonth, setSelMonth] = useState<number>(() =>
    typeof savedAnalytics?.selMonth === 'number' &&
    savedAnalytics.selMonth >= 1 &&
    savedAnalytics.selMonth <= 12
      ? savedAnalytics.selMonth
      : now.getMonth() + 1,
  );

  useEffect(() => {
    saveSessionFilter('analytics', { selYear, selMonth });
  }, [selYear, selMonth]);
  const [ffgModalOpen, setFfgModalOpen] = useState(false);

  const availableYears = useMemo(() => {
    const s = new Set<number>([now.getFullYear()]);
    orders.forEach((o) => {
      const d = new Date(o.date_created || '');
      if (!isNaN(d.getTime()) && d.getFullYear() >= 2020) s.add(d.getFullYear());
    });
    return Array.from(s).sort((a, b) => b - a);
  }, [orders, now]);

  const periodStats = useMemo(() => {
    const isCur = selYear === now.getFullYear() && selMonth === now.getMonth() + 1;
    const endDay = isCur ? now.getDate() : new Date(selYear, selMonth, 0).getDate();
    const startDate = new Date(selYear, selMonth - 1, 1, 0, 0, 0, 0);
    const endDate = new Date(selYear, selMonth - 1, endDay, 23, 59, 59, 999);
    const reportMonthKey = `${selYear}-${String(selMonth).padStart(2, '0')}`;

    const inPeriod = (val?: string | null) => {
      if (!val) return false;
      const d = new Date(val);
      return !isNaN(d.getTime()) && d >= startDate && d <= endDate;
    };

    const branchOrders = orders.filter((o) =>
      (SA_ANALYTICS_ORDER as readonly string[]).includes(getOrderSaUnified(o)),
    );
    const eligibleBase = branchOrders.filter((o) => isKproPsbIndihome(o));
    const reOrders = eligibleBase.filter((o) => inPeriod(o.date_created));
    const psOrders = eligibleBase.filter(
      (o) => isKproOfficialPs(o) && inPeriod(getEffectivePsDate(o)),
    );
    const pareto = buildGroupedParetoData(reOrders);

    const brFfg = ffgRows.filter((r) =>
      (SA_ANALYTICS_ORDER as readonly string[]).includes(getOrderSaUnified(r)),
    );
    const brNc = ffgncRows.filter((r) =>
      (SA_ANALYTICS_ORDER as readonly string[]).includes(getOrderSaUnified(r)),
    );
    const branchKpi = calcKpiRowDetailed(
      branchOrders,
      brFfg,
      brNc,
      reportMonthKey,
      startDate,
      endDate,
    );
    const daily = buildPsReDailyData(orders, selYear, selMonth);
    const sparklineData = Array.from({ length: daily.endDay }, (_, i) => {
      const obj = daily.branchBucket.days[i + 1];
      const ps = obj?.ps.length || 0;
      const re = obj?.re.length || 0;
      return re > 0 ? Number(((ps / re) * 100).toFixed(1)) : 0;
    });

    const periodLabel =
      endDay === 1
        ? `1 ${MONTH_NAMES[selMonth - 1]} ${selYear}`
        : `1 – ${endDay} ${MONTH_NAMES[selMonth - 1]} ${selYear}`;

    return { reOrders, psOrders, pareto, branchKpi, sparklineData, periodLabel };
  }, [orders, ffgRows, ffgncRows, selYear, selMonth, now]);

  // 8 Pastel TopCards sesuai urutan: Total RE, Total PS, Kendala, TTI, FFG, TTR FFG, PS/RE, Total KPI
  // Menggunakan icon SVG berwarna resmi TailwindAdmin sebelumnya
  const topCards = useMemo(() => {
    const { reOrders, psOrders, pareto, branchKpi } = periodStats;
    return [
      {
        title: 'Total RE',
        value: String(reOrders.length),
        img: iconUser,
        bg: 'bg-lightprimary',
        text: 'text-primary',
      },
      {
        title: 'Total PS',
        value: String(psOrders.length),
        img: iconSpeech,
        bg: 'bg-lightsuccess',
        text: 'text-successemphasis dark:text-success',
      },
      {
        title: 'Kendala',
        value: String(pareto.totalKendalaOrders),
        img: iconFavorites,
        bg: 'bg-lighterror',
        text: 'text-error',
      },
      {
        title: 'TTI',
        value: `${branchKpi.ttiReal.toFixed(1)}%`,
        img: iconConnect,
        bg: 'bg-lightinfo',
        text: 'text-info',
      },
      {
        title: 'FFG',
        value: `${branchKpi.ffgReal.toFixed(1)}%`,
        img: iconTasks,
        bg: 'bg-[#f3ecff] dark:bg-[#8754ec]/15',
        text: 'text-[#7c3aed] dark:text-[#b794f4]',
      },
      {
        title: 'TTR FFG',
        value: `${branchKpi.ttrReal.toFixed(1)}%`,
        img: iconPie,
        bg: 'bg-lightwarning',
        text: 'text-warningemphasis dark:text-warning',
      },
      {
        title: 'PS / RE',
        value: `${branchKpi.psReReal.toFixed(1)}%`,
        img: iconMailbox,
        bg: 'bg-lightsecondary',
        text: 'text-secondaryemphasis dark:text-secondary',
      },
      {
        title: 'Total KPI',
        value: branchKpi.totalKpi.toFixed(2),
        img: iconBriefcase,
        bg: 'bg-lightwarning',
        text: 'text-warningemphasis dark:text-warning',
      },
    ];
  }, [periodStats]);

  // 8-Col Bar Chart — 100% Parity Logika Lama (PS, Open, Kendala, CANCELED)
  const { saBarSeries, saBarOptions, canceledTotal } = useMemo(() => {
    const { reOrders, psOrders } = periodStats;
    const psData = SA_ANALYTICS_ORDER.map(
      (sa) => psOrders.filter((o) => getOrderSaUnified(o) === sa).length,
    );
    const openData = SA_ANALYTICS_ORDER.map(
      (sa) =>
        reOrders.filter(
          (o) => getOrderSaUnified(o) === sa && ['OPEN', 'OGP'].includes(getEffectiveStatus(o)),
        ).length,
    );
    const kendalaData = SA_ANALYTICS_ORDER.map(
      (sa) =>
        reOrders.filter((o) => getOrderSaUnified(o) === sa && getEffectiveStatus(o) === 'KENDALA')
          .length,
    );
    const canceledData = SA_ANALYTICS_ORDER.map(
      (sa) =>
        reOrders.filter((o) => getOrderSaUnified(o) === sa && getEffectiveStatus(o) === 'CANCELED')
          .length,
    );

    const series = [
      { name: 'PS', data: psData },
      { name: 'Open', data: openData },
      { name: 'Kendala', data: kendalaData },
      { name: 'CANCELED', data: canceledData },
    ];

    const options: ApexOptions = {
      chart: {
        type: 'bar',
        background: 'transparent',
        fontFamily: 'inherit',
        foreColor: isDark ? '#7c8fac' : '#5a6a85',
        toolbar: { show: false },
      },
      theme: { mode: isDark ? 'dark' : 'light' },
      colors: ['#13deb9', '#5d87ff', '#ffae1f', '#94a3b8'],
      plotOptions: {
        bar: {
          horizontal: false,
          columnWidth: '48%',
          borderRadius: 6,
          borderRadiusApplication: 'end',
        },
      },
      dataLabels: { enabled: false },
      xaxis: {
        categories: [...SA_ANALYTICS_ORDER],
        axisBorder: { color: isDark ? '#333f55' : '#e5eaef' },
        axisTicks: { color: isDark ? '#333f55' : '#e5eaef' },
      },
      grid: {
        borderColor: isDark ? 'rgba(124,143,172,0.16)' : 'rgba(133,146,173,0.18)',
        strokeDashArray: 4,
      },
      legend: { position: 'top', horizontalAlign: 'right', fontSize: '12px', fontWeight: 500 },
      tooltip: { theme: isDark ? 'dark' : 'light' },
    };

    const totalCanceled = canceledData.reduce((a, b) => a + b, 0);
    return { saBarSeries: series, saBarOptions: options, canceledTotal: totalCanceled };
  }, [periodStats, isDark]);

  // 4-Col Donut Chart — 100% Parity Logika Lama (PS, OPEN, KENDALA, BELUM PI, CANCELED)
  const { donutSeries, donutOptions } = useMemo(() => {
    const { reOrders, psOrders } = periodStats;
    const openCnt = reOrders.filter((o) => ['OPEN', 'OGP'].includes(getEffectiveStatus(o))).length;
    const kdlCnt = reOrders.filter((o) => getEffectiveStatus(o) === 'KENDALA').length;
    const belumPiCnt = reOrders.filter((o) => getEffectiveStatus(o) === 'BELUM PI').length;
    const canceledCnt = reOrders.filter((o) => getEffectiveStatus(o) === 'CANCELED').length;

    const options: ApexOptions = {
      chart: { type: 'donut', background: 'transparent', fontFamily: 'inherit', toolbar: { show: false } },
      theme: { mode: isDark ? 'dark' : 'light' },
      labels: ['PS', 'OPEN', 'KENDALA', 'BELUM PI', 'CANCELED'],
      colors: ['#13deb9', '#5d87ff', '#ffae1f', '#a855f7', '#94a3b8'],
      stroke: { colors: [isDark ? '#1c2536' : '#ffffff'], width: 2 },
      plotOptions: { pie: { donut: { size: '72%' } } },
      dataLabels: { enabled: false },
      legend: { show: false },
      tooltip: { theme: isDark ? 'dark' : 'light' },
    };

    return {
      donutSeries: [psOrders.length, openCnt, kdlCnt, belumPiCnt, canceledCnt],
      donutOptions: options,
    };
  }, [periodStats, isDark]);

  // 4-Col Bottom Sparkline Card (matching MonthlyEarning in video_1.mp4 00:12 & 01:18)
  const sparkOptions: ApexOptions = useMemo(
    () => ({
      chart: {
        type: 'area',
        background: 'transparent',
        height: 68,
        sparkline: { enabled: true },
        fontFamily: 'inherit',
      },
      stroke: { curve: 'smooth', width: 2.2 },
      colors: ['#49beff'],
      fill: {
        type: 'gradient',
        gradient: { shadeIntensity: 0, opacityFrom: 0.22, opacityTo: 0.0, stops: [0, 100] },
      },
      tooltip: {
        theme: isDark ? 'dark' : 'light',
        x: { formatter: (val) => `Tgl ${val}` },
        y: { formatter: (val) => `${val}%` },
      },
    }),
    [isDark],
  );

  const psReMeets = periodStats.branchKpi.psReReal >= PS_RE_DAILY_TARGET;

  return (
    <div className="space-y-6">
      <BreadcrumbComp
        title="Analytics"
        subtitle="Ringkasan Service Area, KPI Provisioning, tren PS/RE harian, dan pareto kendala."
        items={[{ title: 'Home', to: '/' }, { title: 'Analytics' }]}
      />

      {/* Last Data + Period Filter Bar */}
      <CardBox className="px-6 py-4 flex flex-row flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[11.5px] font-bold uppercase tracking-wider text-muted-foreground mr-1">
            Last Data
          </span>
          <Badge variant="lightPrimary" className="font-mono text-[11px]">
            BIMA: {fmtShortDate(lastSourceDates.BIMA)}
          </Badge>
          <Badge variant="lightSuccess" className="font-mono text-[11px]">
            KPRO: {fmtShortDate(lastSourceDates.KPRO)}
          </Badge>
          <Badge variant="lightSecondary" className="font-mono text-[11px]">
            XPRO: {fmtShortDate(lastSourceDates.XPRO)}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Select value={String(selYear)} onValueChange={(v) => setSelYear(Number(v))}>
            <SelectTrigger className="w-[100px] h-9 text-xs">
              <SelectValue placeholder="Tahun" />
            </SelectTrigger>
            <SelectContent>
              {availableYears.map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={String(selMonth)} onValueChange={(v) => setSelMonth(Number(v))}>
            <SelectTrigger className="w-[138px] h-9 text-xs">
              <SelectValue placeholder="Bulan" />
            </SelectTrigger>
            <SelectContent>
              {MONTH_NAMES.map((m, idx) => (
                <SelectItem key={m} value={String(idx + 1)}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

        </div>
      </CardBox>

      {/* 8 Pastel TopCards dengan Efek Bergulir Halus (Infinite Marquee seperti live demo video_1.mp4, pause saat hover) */}
      <div className="ta-marquee-viewport" aria-label="Ringkasan KPI bergulir">
        <div className="ta-marquee-track">
          {[...topCards, ...topCards].map((card, idx) => (
            <div
              key={`${card.title}-${idx}`}
              className={`ta-top-card ${card.bg} w-[186px] sm:w-[200px] shrink-0 py-6 px-4 text-center flex flex-col items-center justify-center select-none`}
            >
              <img
                src={card.img}
                alt={card.title}
                width={48}
                height={48}
                className="ta-top-icon mb-3 select-none"
              />
              <p className={`text-[13px] font-semibold ${card.text}`}>{card.title}</p>
              <h4 className={`text-[22px] font-bold tabular-nums mt-1 ${card.text}`}>
                {card.value}
              </h4>
            </div>
          ))}
        </div>
      </div>

      {/* 8 / 4 Modern Dashboard Grid (RevenueUpdate + YearlyBreakup + MonthlyEarning pattern from video_1.mp4) */}
      <div className="grid grid-cols-12 gap-6">
        <div className="col-span-12 lg:col-span-8 flex">
          <CardBox className="p-6 h-full flex flex-col justify-between">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div>
                <h3 className="card-title">Performa per Service Area</h3>
                <p className="card-subtitle">
                  Perbandingan PS, Open, Kendala, dan Batal ({periodStats.periodLabel})
                </p>
              </div>
              <Badge variant="lightPrimary" className="text-xs font-medium">
                {MONTH_NAMES[selMonth - 1]} {selYear}
              </Badge>
            </div>

            <div className="grid grid-cols-12 gap-6 items-center flex-1">
              <div className="col-span-12 md:col-span-8">
                <Chart
                  key={`sabar-${isDark ? 'd' : 'l'}`}
                  options={saBarOptions}
                  series={saBarSeries}
                  type="bar"
                  height={305}
                  width="100%"
                />
              </div>
              <div className="col-span-12 md:col-span-4 space-y-4 md:border-l md:border-border md:pl-6">
                <div className="flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-lg bg-lightprimary text-primary flex items-center justify-center shrink-0">
                    <Icon icon="solar:chart-square-linear" width={22} />
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-foreground tabular-nums leading-tight">
                      {periodStats.branchKpi.totalKpi.toFixed(2)}
                    </div>
                    <div className="text-xs text-muted-foreground">Skor KPI Branch</div>
                  </div>
                </div>

                <div className="space-y-3 pt-1">
                  <div className="flex items-start gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#13deb9] mt-1.5 shrink-0" />
                    <div>
                      <div className="text-xs text-muted-foreground">Order PS Periode</div>
                      <div className="text-[15px] font-bold text-foreground tabular-nums">
                        {periodStats.psOrders.length} order
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#5d87ff] mt-1.5 shrink-0" />
                    <div>
                      <div className="text-xs text-muted-foreground">Total RE Periode</div>
                      <div className="text-[15px] font-bold text-foreground tabular-nums">
                        {periodStats.reOrders.length} order
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#ffae1f] mt-1.5 shrink-0" />
                    <div>
                      <div className="text-xs text-muted-foreground">Order Kendala</div>
                      <div className="text-[15px] font-bold text-foreground tabular-nums">
                        {periodStats.pareto.totalKendalaOrders} order
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#94a3b8] mt-1.5 shrink-0" />
                    <div>
                      <div className="text-xs text-muted-foreground">Order CANCELED</div>
                      <div className="text-[15px] font-bold text-foreground tabular-nums">
                        {canceledTotal} order
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </CardBox>
        </div>

        <div className="col-span-12 lg:col-span-4 flex flex-col gap-6">
          {/* Card 1: Distribusi Status — 5 Status Persis Logika Awal */}
          <CardBox className="p-6">
            <div className="grid grid-cols-12 items-center gap-2">
              <div className="col-span-7 space-y-2">
                <h3 className="card-title">Distribusi Status</h3>
                <div className="text-2xl font-bold text-foreground tabular-nums">
                  {periodStats.branchKpi.psReReal.toFixed(2)}%
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className={`w-6 h-6 rounded-full inline-flex items-center justify-center ${
                      psReMeets ? 'bg-lightsuccess text-success' : 'bg-lighterror text-error'
                    }`}
                  >
                    <Icon
                      icon={psReMeets ? 'tabler:arrow-up-left' : 'tabler:arrow-down-right'}
                      width={14}
                    />
                  </span>
                  <span className="font-semibold text-foreground">
                    ACH {periodStats.branchKpi.psReAch.toFixed(1)}%
                  </span>
                  <span className="text-muted-foreground">PS/RE</span>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1.5 pt-2 text-[11px] font-medium text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#13deb9]" /> PS
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#5d87ff]" /> OPEN
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#ffae1f]" /> KENDALA
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#a855f7]" /> BELUM PI
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#94a3b8]" /> CANCELED
                  </span>
                </div>
              </div>
              <div className="col-span-5 flex justify-center">
                <Chart
                  key={`donut-${isDark ? 'd' : 'l'}`}
                  options={donutOptions}
                  series={donutSeries}
                  type="donut"
                  height={155}
                  width={155}
                />
              </div>
            </div>
          </CardBox>

          {/* Card 2: Tren PS/RE Sparkline (MonthlyEarning pattern) */}
          <CardBox className="p-0 overflow-hidden flex-1 flex flex-col justify-between">
            <div className="p-6 pb-2 flex items-start justify-between gap-3">
              <div>
                <h3 className="card-title">Tren PS / RE Harian</h3>
                <div className="text-2xl font-bold text-foreground tabular-nums mt-2">
                  {periodStats.psOrders.length} / {periodStats.reOrders.length}
                </div>
                <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                  <span className="w-6 h-6 rounded-full bg-lightsecondary text-secondary inline-flex items-center justify-center">
                    <Icon icon="tabler:activity" width={14} />
                  </span>
                  <span>Target harian {PS_RE_DAILY_TARGET}%</span>
                </div>
              </div>
              <div className="w-11 h-11 rounded-full bg-secondary text-white flex items-center justify-center shrink-0 shadow-sm">
                <Icon icon="solar:graph-up-linear" width={21} />
              </div>
            </div>
            <Chart
              options={sparkOptions}
              series={[{ name: 'PS/RE %', data: periodStats.sparklineData }]}
              type="area"
              height={72}
              width="100%"
            />
          </CardBox>
        </div>
      </div>

      {/* Ringkasan Service Area (Hari Berjalan) */}
      <SaSummaryMatrixCard orders={orders} />

      {/* KPI Provisioning per Service Area (Bulanan + Banding H-1 + Impor FFG + Crosscheck Excel) */}
      <KpiProvisioningCard
        orders={orders}
        ffgRows={ffgRows}
        ffgncRows={ffgncRows}
        selYear={selYear}
        selMonth={selMonth}
        onOpenFfgUpload={() => setFfgModalOpen(true)}
      />

      {/* PS / RE Harian Chart + Table */}
      <PsReDailyCard orders={orders} selYear={selYear} selMonth={selMonth} />

      {/* Pareto Kendala Global & 4 Service Area */}
      <ParetoKendalaSection reOrders={periodStats.reOrders} />

      {/* Impor FFG Modal (Admin Only) */}
      <FfgUploadModal
        open={ffgModalOpen}
        onOpenChange={setFfgModalOpen}
        onSuccess={() => reloadMasterData('ffg', true)}
      />
    </div>
  );
};

export default AnalyticsPage;
