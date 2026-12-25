import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import Chart from 'react-apexcharts';
import type { ApexOptions } from 'apexcharts';
import type { DateRange } from 'react-day-picker';
import { Icon } from '@iconify/react';
import { ArrowUpDown, FilterX, Search, X } from 'lucide-react';
import BreadcrumbComp from 'src/layouts/full/shared/breadcrumb/BreadcrumbComp';
import CardBox from 'src/components/shared/CardBox';
import { Badge } from 'src/components/ui/badge';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from 'src/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'src/components/ui/select';
import { MultiSelectCombobox, type ComboboxOption } from 'src/components/shared/MultiSelectCombobox';
import { DateRangePicker } from 'src/components/shared/DateRangePicker';
import { useKawalData } from 'src/context/KawalDataContext';
import { useAuth } from 'src/context/AuthContext';
import { useTheme } from 'src/components/provider/theme-provider';
import { getOrderSA, SA_LIST } from 'src/lib/kawal-logic';
import { getTeknisiSA } from 'src/lib/team-helpers';
import {
  buildTeamAnalysisData,
  buildTeknisiAnalysisData,
  formatBobot,
  getTaPeriodBounds,
  type CatCounts,
  type TaPeriodMode,
  type TeamAnalysisRow,
} from 'src/lib/team-analysis-logic';
import {
  deserializeDateRange,
  loadSessionFilter,
  saveSessionFilter,
  serializeDateRange,
  type SerializedDateRange,
} from 'src/lib/filter-session';
import type { OrderCategoryTab, TeamRosterCode } from 'src/types/kawal';

const TA_CAT_TABS: { key: OrderCategoryTab; label: string }[] = [
  { key: 'ALL', label: 'Semua' },
  { key: 'PSB', label: 'Pasang Baru' },
  { key: 'PDA', label: 'PDA' },
  { key: 'MO', label: 'Modifikasi' },
  { key: 'DO', label: 'Cabut / DO' },
  { key: 'ORBIT', label: 'Orbit' },
  { key: 'LAINNYA', label: 'Lainnya' },
];

const ROSTER_BADGE_CLS: Record<TeamRosterCode, string> = {
  FULL: 'bg-lightsuccess text-successemphasis dark:text-success border-success/30',
  SOLO: 'bg-lightwarning text-warningemphasis dark:text-warning border-warning/30',
  ABSEN: 'bg-lighterror text-error border-error/35',
  BELUM: 'bg-muted text-muted-foreground border-border',
  KOSONG: 'bg-muted/60 text-muted-foreground border-border/70',
};

const TEK_STATUS_CLS: Record<string, string> = {
  HADIR: 'bg-lightsuccess text-successemphasis dark:text-success border-success/30',
  BACKUP: 'bg-lightprimary text-primary border-primary/30',
  IZIN: 'bg-lightwarning text-warningemphasis dark:text-warning border-warning/30',
  SAKIT: 'bg-lighterror text-error border-error/35',
  CUTI: 'bg-lightinfo text-info border-info/30',
  OFF: 'bg-muted text-muted-foreground border-border',
  BELUM: 'bg-muted/60 text-muted-foreground border-border/70',
};

function CategoryChips({ byCat }: { byCat: CatCounts }) {
  const meta: [keyof CatCounts, string, string][] = [
    ['PSB', 'PSB', 'bg-lightprimary text-primary'],
    ['PDA', 'PDA', 'bg-lightinfo text-info'],
    ['MO', 'MO', 'bg-lightwarning text-warningemphasis dark:text-warning'],
    ['DO', 'DO', 'bg-muted text-muted-foreground'],
    ['ORBIT', 'Orbit', 'bg-lightsecondary text-secondaryemphasis dark:text-secondary'],
    ['LAINNYA', 'Lain', 'bg-muted/70 text-muted-foreground'],
  ];
  const visible = meta.filter(([k]) => (byCat[k] || 0) > 0);
  if (visible.length === 0) return <span className="text-muted-foreground/40">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {visible.map(([k, lbl, cls]) => (
        <span
          key={k}
          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-bold tabular-nums ${cls}`}
        >
          {lbl} {byCat[k]}
        </span>
      ))}
    </div>
  );
}

const AnalisaTimPage = () => {
  const navigate = useNavigate();
  const {
    orders,
    teams,
    teknisi,
    teamMembers,
    todayRoster,
    rosterHistory,
    lookups,
    ensureTimHistoryLoaded,
    ensureRosterHistoryLoaded,
  } = useKawalData();

  useEffect(() => {
    void ensureTimHistoryLoaded();
    void ensureRosterHistoryLoaded();
  }, [ensureTimHistoryLoaded, ensureRosterHistoryLoaded]);
  const { isServiceArea, userServiceArea } = useAuth();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  type AnalisaTimSessionState = {
    viewMode: 'team' | 'teknisi';
    taCategory: OrderCategoryTab;
    periodMode: TaPeriodMode;
    dateRange: SerializedDateRange | null;
    selectedSAs: string[];
    selectedRoster: string[];
    searchText: string;
    teamSortCol: string;
    teamSortDir: 'asc' | 'desc';
    tekSortCol: string;
    tekSortDir: 'asc' | 'desc';
  };

  const [savedFilter] = useState(() => loadSessionFilter<AnalisaTimSessionState>('analisa_tim'));

  const [viewMode, setViewMode] = useState<'team' | 'teknisi'>(
    () => savedFilter?.viewMode ?? 'team',
  );
  const [taCategory, setTaCategory] = useState<OrderCategoryTab>(
    () => savedFilter?.taCategory ?? 'ALL',
  );
  const [periodMode, setPeriodMode] = useState<TaPeriodMode>(
    () => savedFilter?.periodMode ?? 'month',
  );
  const [dateRange, setDateRange] = useState<DateRange | undefined>(() =>
    deserializeDateRange(savedFilter?.dateRange),
  );
  const [selectedSAs, setSelectedSAs] = useState<string[]>(() =>
    isServiceArea && userServiceArea
      ? [userServiceArea]
      : Array.isArray(savedFilter?.selectedSAs)
        ? savedFilter.selectedSAs
        : [],
  );
  const [selectedRoster, setSelectedRoster] = useState<string[]>(() =>
    Array.isArray(savedFilter?.selectedRoster) ? savedFilter.selectedRoster : [],
  );
  const [searchText, setSearchText] = useState(() => savedFilter?.searchText ?? '');

  const [teamSortCol, setTeamSortCol] = useState(() => savedFilter?.teamSortCol ?? 'bobot');
  const [teamSortDir, setTeamSortDir] = useState<'asc' | 'desc'>(
    () => savedFilter?.teamSortDir ?? 'desc',
  );
  const [tekSortCol, setTekSortCol] = useState(() => savedFilter?.tekSortCol ?? 'bobot');
  const [tekSortDir, setTekSortDir] = useState<'asc' | 'desc'>(
    () => savedFilter?.tekSortDir ?? 'desc',
  );

  useEffect(() => {
    saveSessionFilter<AnalisaTimSessionState>('analisa_tim', {
      viewMode,
      taCategory,
      periodMode,
      dateRange: serializeDateRange(dateRange),
      selectedSAs: isServiceArea ? [] : selectedSAs,
      selectedRoster,
      searchText,
      teamSortCol,
      teamSortDir,
      tekSortCol,
      tekSortDir,
    });
  }, [
    viewMode,
    taCategory,
    periodMode,
    dateRange,
    isServiceArea,
    selectedSAs,
    selectedRoster,
    searchText,
    teamSortCol,
    teamSortDir,
    tekSortCol,
    tekSortDir,
  ]);

  const taActiveFilterCount =
    (taCategory !== 'ALL' ? 1 : 0) +
    (periodMode !== 'month' ? 1 : 0) +
    (!isServiceArea && selectedSAs.length > 0 ? 1 : 0) +
    (viewMode === 'team' && selectedRoster.length > 0 ? 1 : 0) +
    (searchText.trim() ? 1 : 0);

  const handleResetTaFilters = () => {
    setTaCategory('ALL');
    setPeriodMode('month');
    setDateRange(undefined);
    if (!isServiceArea) setSelectedSAs([]);
    setSelectedRoster([]);
    setSearchText('');
  };

  useEffect(() => {
    if (isServiceArea && userServiceArea) setSelectedSAs([userServiceArea]);
  }, [isServiceArea, userServiceArea]);

  const effectiveSAs = useMemo(
    () => (isServiceArea && userServiceArea ? [userServiceArea] : selectedSAs),
    [isServiceArea, userServiceArea, selectedSAs],
  );

  const scopedOrders = useMemo(
    () =>
      isServiceArea && userServiceArea
        ? orders.filter((o) => getOrderSA(o) === userServiceArea)
        : orders,
    [orders, isServiceArea, userServiceArea],
  );

  const scopedTeams = useMemo(
    () =>
      isServiceArea && userServiceArea
        ? teams.filter((t) => t.homebase_sa === userServiceArea)
        : teams,
    [teams, isServiceArea, userServiceArea],
  );

  const scopedTeknisi = useMemo(
    () =>
      isServiceArea && userServiceArea
        ? teknisi.filter((t) => getTeknisiSA(t, lookups) === userServiceArea)
        : teknisi,
    [teknisi, isServiceArea, userServiceArea, lookups],
  );

  const bounds = useMemo(
    () => getTaPeriodBounds(periodMode, dateRange?.from, dateRange?.to),
    [periodMode, dateRange],
  );

  const teamData = useMemo(
    () =>
      buildTeamAnalysisData({
        scopedOrders,
        allOrders: orders,
        scopedTeams,
        allTeknisi: teknisi,
        allTeamMembers: teamMembers,
        todayRoster,
        rosterHistory,
        lookups,
        taMode: periodMode,
        start: bounds.start,
        end: bounds.end,
        selSAs: effectiveSAs,
        selCat: taCategory,
        selRoster: selectedRoster,
        search: searchText,
        sortCol: teamSortCol,
        sortDir: teamSortDir,
      }),
    [
      scopedOrders,
      orders,
      scopedTeams,
      teknisi,
      teamMembers,
      todayRoster,
      rosterHistory,
      lookups,
      periodMode,
      bounds,
      effectiveSAs,
      taCategory,
      selectedRoster,
      searchText,
      teamSortCol,
      teamSortDir,
    ],
  );

  const tekData = useMemo(
    () =>
      buildTeknisiAnalysisData({
        scopedOrders,
        scopedTeknisi,
        allTeknisi: teknisi,
        todayRoster,
        rosterHistory,
        lookups,
        taMode: periodMode,
        start: bounds.start,
        end: bounds.end,
        selSAs: effectiveSAs,
        selCat: taCategory,
        search: searchText,
        sortCol: tekSortCol,
        sortDir: tekSortDir,
      }),
    [
      scopedOrders,
      scopedTeknisi,
      teknisi,
      todayRoster,
      rosterHistory,
      lookups,
      periodMode,
      bounds,
      effectiveSAs,
      taCategory,
      searchText,
      tekSortCol,
      tekSortDir,
    ],
  );

  const saOptions = useMemo<ComboboxOption[]>(
    () => SA_LIST.map((sa) => ({ value: sa, label: sa })),
    [],
  );
  const rosterOptions = useMemo<ComboboxOption[]>(
    () => [
      { value: 'FULL', label: 'FULL' },
      { value: 'SOLO', label: 'SINGLE' },
      { value: 'ABSEN', label: 'ABSEN' },
      { value: 'BELUM', label: 'BELUM' },
    ],
    [],
  );

  const toggleTeamSort = (col: string) => {
    if (teamSortCol === col) setTeamSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setTeamSortCol(col);
      setTeamSortDir(col === 'nama' ? 'asc' : 'desc');
    }
  };

  const toggleTekSort = (col: string) => {
    if (tekSortCol === col) setTekSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setTekSortCol(col);
      setTekSortDir(col === 'nama' ? 'asc' : 'desc');
    }
  };

  const drilldownToMonitoring = (teamKey: string, statusVal: string) => {
    navigate('/', {
      state: {
        drilldown: {
          teamKey,
          statusVal,
          category: taCategory,
          sas: effectiveSAs,
          start: bounds.start ? bounds.start.getTime() : null,
          end: bounds.end ? bounds.end.getTime() : null,
          periodLabel: bounds.label,
        },
      },
    });
  };

  // Summary KPIs depending on active viewMode
  const headerKpi = useMemo(() => {
    if (viewMode === 'team') {
      const { rows, unassigned, hideOffToday, hiddenAbsenCnt } = teamData;
      const fullCnt = rows.filter((r) => r.roster.code === 'FULL').length;
      const soloCnt = rows.filter((r) => r.roster.code === 'SOLO').length;
      const absenCnt = rows.filter((r) => r.roster.code === 'ABSEN').length;
      const totPeople = rows.reduce((s, r) => s + (r.roster.present || 0), 0);
      const totAssigned = rows.reduce((s, r) => s + r.total, 0);
      const totOpen = rows.reduce((s, r) => s + r.open, 0);
      const totOgp = rows.reduce((s, r) => s + r.ogp, 0);
      const totPs = rows.reduce((s, r) => s + r.ps, 0);
      const totKendala = rows.reduce((s, r) => s + r.kendala, 0);
      const totBatal = rows.reduce((s, r) => s + r.canceled, 0);
      const totBobot = Math.round(rows.reduce((s, r) => s + r.bobot, 0) * 100) / 100;
      const totLoadDenom = rows.reduce((s, r) => s + (r.loadDenom || 0), 0);
      const totLoadAvg = totLoadDenom > 0 ? totBobot / totLoadDenom : null;
      const totCr =
        totPs + totOpen + totOgp + totKendala > 0
          ? Math.round((totPs / (totPs + totOpen + totOgp + totKendala)) * 100)
          : 0;
      const totByCat: CatCounts = { PSB: 0, PDA: 0, MO: 0, DO: 0, ORBIT: 0, LAINNYA: 0 };
      rows.forEach((r) => {
        (Object.keys(totByCat) as (keyof CatCounts)[]).forEach((k) => {
          totByCat[k] += r.byCat[k] || 0;
        });
      });

      const offMeta = hideOffToday
        ? hiddenAbsenCnt > 0
          ? ` • Libur ${hiddenAbsenCnt}`
          : ''
        : ` • ABSEN ${absenCnt}`;

      return {
        c1Title: 'Tim Aktif',
        c1Val: rows.length,
        c1Meta: `FULL ${fullCnt} • SINGLE ${soloCnt}${offMeta} (${totPeople} org)`,
        c2Val: totAssigned,
        c2Meta: `Unassigned: ${unassigned.total}`,
        c3Val: totOpen,
        c3Meta: `OGP: ${totOgp} • Kendala: ${totKendala}`,
        c4Val: totPs,
        c4Bobot: `${formatBobot(totBobot)} bbt`,
        c4Meta: `CR: ${totCr}% • Kendala: ${totKendala}`,
        totAssigned,
        totOpen,
        totOgp,
        totPs,
        totKendala,
        totBatal,
        totCr,
        totBobot,
        totLoadAvg,
        totByCat,
      };
    }

    const { rows, kpiAssigned, kpiUnassigned, kpiOpen, kpiOgp, kpiPs, kpiKendala } = tekData;
    const hadirTechs = rows.filter((r) => r.days > 0).length;
    const bantuTechs = rows.filter((r) => r.bantuDays > 0 || r.bantuTeams.size > 0).length;
    const totDays = rows.reduce((s, r) => s + r.days, 0);
    const totBobot = Math.round(rows.reduce((s, r) => s + r.bobot, 0) * 100) / 100;
    const totAvg = totDays > 0 ? Math.round((totBobot / totDays) * 100) / 100 : null;
    const totCr =
      kpiPs + kpiOpen + kpiOgp + kpiKendala > 0
        ? Math.round((kpiPs / (kpiPs + kpiOpen + kpiOgp + kpiKendala)) * 100)
        : 0;

    return {
      c1Title: 'Teknisi Aktif',
      c1Val: rows.length,
      c1Meta: `Hadir ${hadirTechs} • Bantu tim lain ${bantuTechs}`,
      c2Val: kpiAssigned,
      c2Meta: `Unassigned: ${kpiUnassigned}`,
      c3Val: kpiOpen,
      c3Meta: `OGP: ${kpiOgp} • Kendala: ${kpiKendala}`,
      c4Val: kpiPs,
      c4Bobot: `${formatBobot(totBobot)} bbt`,
      c4Meta: `CR: ${totCr}% • Kendala: ${kpiKendala}`,
      totDays,
      totBobot,
      totAvg,
      kpiPs,
    };
  }, [viewMode, teamData, tekData]);

  // ApexCharts Top 15 Horizontal Chart
  const { chartSeries, chartOptions, chartHeight } = useMemo(() => {
    const gridColor = isDark ? '#333f55' : '#e5eaef';
    const foreColor = isDark ? '#7c8fac' : '#5a6a85';

    if (viewMode === 'team') {
      const top = teamData.rows.slice(0, 15);
      const height = Math.max(290, top.length * 34 + 60);
      const options: ApexOptions = {
        chart: {
          type: 'bar',
          stacked: true,
          background: 'transparent',
          toolbar: { show: false },
          fontFamily: 'inherit',
          foreColor,
        },
        theme: { mode: isDark ? 'dark' : 'light' },
        colors: ['#13deb9', '#49beff', '#5d87ff', '#ffae1f'],
        plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: '60%' } },
        dataLabels: { enabled: false },
        xaxis: { categories: top.map((r) => r.nama), axisBorder: { show: false } },
        grid: { borderColor: gridColor, strokeDashArray: 3 },
        legend: { position: 'top', horizontalAlign: 'right' },
        tooltip: { theme: isDark ? 'dark' : 'light' },
        noData: { text: 'Belum ada data', style: { color: foreColor } },
      };
      const series = [
        { name: 'PS', data: top.map((r) => r.ps) },
        { name: 'OGP', data: top.map((r) => r.ogp) },
        { name: 'Open', data: top.map((r) => r.open) },
        { name: 'Kendala', data: top.map((r) => r.kendala) },
      ];
      return { chartSeries: series, chartOptions: options, chartHeight: height };
    }

    const top = tekData.rows.filter((r) => r.bobot > 0).slice(0, 15);
    const height = Math.max(290, top.length * 32 + 60);
    const options: ApexOptions = {
      chart: {
        type: 'bar',
        background: 'transparent',
        toolbar: { show: false },
        fontFamily: 'inherit',
        foreColor,
      },
      theme: { mode: isDark ? 'dark' : 'light' },
      colors: ['#13deb9'],
      plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: '58%' } },
      dataLabels: {
        enabled: true,
        textAnchor: 'start',
        offsetX: 6,
        formatter: (v: number) => formatBobot(v),
        style: { fontSize: '10.5px', fontWeight: 600, colors: [isDark ? '#eaeff4' : '#2a3547'] },
      },
      xaxis: { categories: top.map((r) => r.nama), axisBorder: { show: false } },
      grid: { borderColor: gridColor, strokeDashArray: 3 },
      tooltip: { theme: isDark ? 'dark' : 'light' },
      noData: { text: 'Belum ada data', style: { color: foreColor } },
    };
    return {
      chartSeries: [{ name: 'Bobot PS', data: top.map((r) => r.bobot) }],
      chartOptions: options,
      chartHeight: height,
    };
  }, [viewMode, teamData.rows, tekData.rows, isDark]);

  const tabCounts = viewMode === 'team' ? teamData.tabCounts : tekData.tabCounts;

  const renderStateBadge = (r: TeamAnalysisRow) => {
    if (r.total === 0) return null;
    if (r.openLate > 0) {
      return (
        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-500/15 text-rose-500 border border-rose-500/30">
          KRITIS
        </span>
      );
    }
    if (r.open > 0 || r.kendala > 0) {
      return (
        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-lightwarning text-warningemphasis dark:text-warning">
          FOLLOW-UP
        </span>
      );
    }
    if (r.ogp > 0) {
      return (
        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-lightsecondary text-secondaryemphasis dark:text-secondary">
          OGP
        </span>
      );
    }
    if (r.ps > 0) {
      return (
        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-lightsuccess text-successemphasis dark:text-success">
          CLEAR
        </span>
      );
    }
    return null;
  };

  const renderCountPill = (
    val: number,
    teamKey: string,
    statusVal: string,
    variant: 'critical' | 'open' | 'ogp' | 'ps' | 'kendala' | 'batal',
  ) => {
    if (!val || val <= 0) {
      return <span className="text-muted-foreground/30 font-mono tabular-nums">0</span>;
    }
    const styles: Record<string, string> = {
      critical: 'bg-rose-500/15 text-rose-500 border border-rose-500/35 hover:bg-rose-500 hover:text-white',
      open: 'bg-lightprimary text-primary hover:bg-primary hover:text-white',
      ogp: 'bg-lightsecondary text-secondaryemphasis dark:text-secondary hover:bg-secondary hover:text-white',
      ps: 'bg-lightsuccess text-successemphasis dark:text-success hover:bg-success hover:text-[#0b2e28]',
      kendala: 'bg-lightwarning text-warningemphasis dark:text-warning hover:bg-warning hover:text-[#2b1d00]',
      batal: 'bg-muted text-muted-foreground border border-border hover:bg-foreground hover:text-background',
    };
    return (
      <button
        type="button"
        onClick={() => drilldownToMonitoring(teamKey, statusVal)}
        className={`inline-flex items-center justify-center gap-1 min-w-[28px] px-2 py-0.5 rounded-md font-bold tabular-nums transition-colors ${styles[variant]}`}
      >
        {variant === 'critical' && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />}
        {variant === 'ogp' && <span className="w-1.5 h-1.5 rounded-full bg-secondary animate-pulse" />}
        {val}
      </button>
    );
  };

  return (
    <div className="space-y-6">
      <BreadcrumbComp
        title="Analisa Tim"
        subtitle="Evaluasi produktivitas, conversion rate, dan pembobotan PS per tim maupun teknisi."
        items={[{ title: 'Home', to: '/' }, { title: 'Analisa Tim' }]}
      />

      {/* Mode Switcher: Per Tim vs Per Teknisi */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={viewMode} onValueChange={(v) => setViewMode(v === 'teknisi' ? 'teknisi' : 'team')}>
          <TabsList className="bg-card border border-border p-1 rounded-xl">
            <TabsTrigger value="team" className="rounded-lg px-4 py-1.5 text-xs font-semibold">
              Per Tim
            </TabsTrigger>
            <TabsTrigger value="teknisi" className="rounded-lg px-4 py-1.5 text-xs font-semibold">
              Per Teknisi
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* 4 Pastel KPI Cards with Animated Iconify line-md Icons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="ta-top-card bg-lightprimary p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
              {headerKpi.c1Title}
            </div>
            <div className="text-[28px] font-extrabold text-primary tabular-nums mt-1 leading-tight">
              {headerKpi.c1Val}
            </div>
            <div className="text-[11px] text-muted-foreground mt-1.5">{headerKpi.c1Meta}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <Icon icon="line-md:account" width={22} height={22} />
          </div>
        </div>

        <div className="ta-top-card bg-lightsecondary p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-secondaryemphasis dark:text-secondary">
              Assigned
            </div>
            <div className="text-[28px] font-extrabold text-secondaryemphasis dark:text-secondary tabular-nums mt-1 leading-tight">
              {headerKpi.c2Val}
            </div>
            <div className="text-[11px] text-muted-foreground mt-1.5">{headerKpi.c2Meta}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-secondary/20 text-secondaryemphasis dark:text-secondary flex items-center justify-center shrink-0">
            <Icon icon="line-md:clipboard-check" width={22} height={22} />
          </div>
        </div>

        <div className="ta-top-card bg-lightwarning p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-warningemphasis dark:text-warning">
              Open Aktif
            </div>
            <div className="text-[28px] font-extrabold text-warningemphasis dark:text-warning tabular-nums mt-1 leading-tight">
              {headerKpi.c3Val}
            </div>
            <div className="text-[11px] text-muted-foreground mt-1.5">{headerKpi.c3Meta}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-warning/20 text-warningemphasis dark:text-warning flex items-center justify-center shrink-0">
            <Icon icon="line-md:gauge-loop" width={22} height={22} />
          </div>
        </div>

        <div className="ta-top-card bg-lightsuccess p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-successemphasis dark:text-success">
              PS &amp; Bobot PS
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-[28px] font-extrabold text-successemphasis dark:text-success tabular-nums leading-tight">
                {headerKpi.c4Val}
              </span>
              <span className="text-xs font-bold font-mono text-successemphasis dark:text-success tabular-nums">
                {headerKpi.c4Bobot}
              </span>
            </div>
            <div className="text-[11px] text-muted-foreground mt-1.5">{headerKpi.c4Meta}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-success/20 text-successemphasis dark:text-success flex items-center justify-center shrink-0">
            <Icon icon="line-md:confirm-circle" width={22} height={22} />
          </div>
        </div>
      </div>

      {/* Main Analysis Card: Category Tabs + Filters + Per Tim / Per Teknisi Table */}
      <CardBox className="p-0 overflow-hidden">
        <div className="p-5 space-y-4 border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border">
            <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-xl bg-muted border border-border">
              {TA_CAT_TABS.map((t) => {
                const act = taCategory === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTaCategory(t.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs transition-all ${
                      act
                        ? 'bg-primary text-white font-semibold shadow-xs'
                        : 'text-muted-foreground hover:text-primary font-medium'
                    }`}
                  >
                    {t.label}{' '}
                    <span className="ml-1 text-[10.5px] font-mono opacity-80">
                      {tabCounts[t.key]}
                    </span>
                  </button>
                );
              })}
            </div>
            <span className="text-xs text-muted-foreground">
              Bobot: PSB &amp; PDA <strong className="text-foreground">1</strong> • MO, DO, Orbit{' '}
              <strong className="text-foreground">0.25</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <Select
              value={periodMode}
              onValueChange={(v) => setPeriodMode(v as TaPeriodMode)}
            >
              <SelectTrigger className="w-full h-[38px] text-xs">
                <SelectValue placeholder="Periode" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="today">Hari Ini</SelectItem>
                <SelectItem value="mtd_h1">MTD H-1</SelectItem>
                <SelectItem value="month">Bulan Ini</SelectItem>
                <SelectItem value="range">Rentang Tanggal</SelectItem>
                <SelectItem value="all">Semua</SelectItem>
              </SelectContent>
            </Select>

            {periodMode === 'range' && (
              <DateRangePicker value={dateRange} onChange={setDateRange} />
            )}

            <MultiSelectCombobox
              options={saOptions}
              selected={effectiveSAs}
              disabled={isServiceArea}
              onChange={setSelectedSAs}
              placeholder="Service Area"
            />

            {viewMode === 'team' && (
              <MultiSelectCombobox
                options={rosterOptions}
                selected={selectedRoster}
                onChange={setSelectedRoster}
                placeholder="Roster"
              />
            )}

            <Button
              type="button"
              variant="outline"
              onClick={handleResetTaFilters}
              className={`h-[38px] text-xs gap-1.5 transition-colors ${
                taActiveFilterCount > 0
                  ? 'border-primary/45 bg-lightprimary/65 text-primary hover:bg-primary hover:text-white'
                  : 'border-input text-foreground hover:bg-lightprimary hover:text-primary hover:border-primary/40'
              }`}
            >
              <FilterX className="h-3.5 w-3.5" />
              <span>Reset Filter</span>
              {taActiveFilterCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-primary text-white text-[10px] font-bold tabular-nums leading-tight">
                  {taActiveFilterCount}
                </span>
              )}
            </Button>
          </div>
        </div>

        {/* Table Header Bar */}
        <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <h3 className="card-title">
                {viewMode === 'team' ? 'Performa Tim' : 'Performa Teknisi'}
              </h3>
              <Badge variant="gray" className="font-mono text-[11px]">
                {bounds.label}
              </Badge>
            </div>
            {viewMode === 'team' && (
              <div className="hidden xl:flex items-center gap-3 text-[11px] font-medium text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  Kritis
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-primary" />
                  Open HI
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-secondary" />
                  OGP
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-warning" />
                  Kendala
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-success" />
                  Clear / PS
                </span>
              </div>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
            <Input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Cari tim / teknisi..."
              className="h-[38px] pl-8 pr-8 text-xs"
            />
            {searchText && (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => setSearchText('')}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-error"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* TABLE: PER TIM */}
        {viewMode === 'team' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-muted/70 border-b border-border text-muted-foreground font-bold text-[11px] uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-3 w-10 text-center">No</th>
                  <th className="py-3.5 px-3 min-w-[220px]">
                    <button
                      type="button"
                      onClick={() => toggleTeamSort('nama')}
                      className="inline-flex items-center gap-1 uppercase hover:text-primary"
                    >
                      Tim &amp; Anggota <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3.5 px-3 min-w-[110px]">Service Area</th>
                  <th className="py-3.5 px-3 min-w-[110px]">Roster</th>
                  <th className="py-3.5 px-3 min-w-[165px]">Jenis Order</th>
                  {[
                    ['total', 'Total'],
                    ['open', 'Open'],
                    ['ogp', 'OGP'],
                    ['ps', 'PS'],
                    ['kendala', 'Kendala'],
                    ['canceled', 'Batal'],
                  ].map(([col, lbl]) => (
                    <th key={col} className="py-3.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => toggleTeamSort(col)}
                        className="inline-flex items-center gap-1 uppercase hover:text-primary"
                      >
                        {lbl}
                      </button>
                    </th>
                  ))}
                  <th className="py-3.5 px-3 min-w-[115px]">
                    <button
                      type="button"
                      onClick={() => toggleTeamSort('cr')}
                      className="inline-flex items-center gap-1 uppercase hover:text-primary"
                    >
                      CR % <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3.5 px-3 text-center">
                    <button
                      type="button"
                      onClick={() => toggleTeamSort('bobot')}
                      className="inline-flex items-center gap-1 uppercase hover:text-primary"
                    >
                      Bobot PS <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th
                    className="py-3.5 px-3 text-center min-w-[100px]"
                    title="Rata-rata bobot PS per kehadiran personel"
                  >
                    <button
                      type="button"
                      onClick={() => toggleTeamSort('load')}
                      className="inline-flex items-center gap-1 uppercase hover:text-primary"
                    >
                      Bobot / Org
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {teamData.rows.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="py-12 text-center text-muted-foreground">
                      Tidak ada data performa tim untuk filter ini.
                    </td>
                  </tr>
                ) : (
                  teamData.rows.map((r, idx) => {
                    const pr = r.periodRoster;
                    const bantuEntries = Array.from(pr.bantuOut.entries());
                    const assistTargets = Array.from(r.assist.byTarget.entries());
                    const mergedTargets = Array.from(
                      new Set([...bantuEntries.map((x) => x[0]), ...assistTargets.map((x) => x[0])]),
                    );

                    const assistNotes = mergedTargets.map((tName) => {
                      const dCnt = pr.bantuOut.get(tName) || 0;
                      const aInfo = r.assist.byTarget.get(tName);
                      const sub: string[] = [];
                      if (dCnt > 0) sub.push(`${dCnt} hr`);
                      if (aInfo && aInfo.bobot > 0) sub.push(`+${formatBobot(aInfo.bobot)} bbt`);
                      return `${tName}${sub.length ? ` (${sub.join(', ')})` : ''}`;
                    });

                    const barColor = r.cr >= 70 ? '#13deb9' : r.cr >= 40 ? '#ffae1f' : '#fa896b';

                    return (
                      <tr key={r.id} className="hover:bg-lightprimary/35 transition-colors">
                        <td className="py-3 px-3 text-center font-mono text-muted-foreground tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-foreground flex items-center flex-wrap gap-1.5">
                            <span>{r.nama}</span>
                            {r.mitra && (
                              <span className="px-1.5 py-0.5 rounded bg-muted border border-border text-[9.5px] font-semibold text-muted-foreground">
                                {r.mitra}
                              </span>
                            )}
                            {renderStateBadge(r)}
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-0.5">
                            {r.members.length > 0 ? r.members.join(' • ') : '—'}
                          </div>
                          {assistNotes.length > 0 && (
                            <div className="text-[10.5px] text-primary font-semibold mt-0.5">
                              Bantu: {assistNotes.join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 font-semibold text-foreground">{r.area}</td>
                        <td className="py-3 px-3">
                          {periodMode === 'today' ? (
                            r.roster.code === 'KOSONG' &&
                            pr.homeCount > 0 &&
                            bantuEntries.length > 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-lightprimary text-primary border-primary/30 whitespace-nowrap">
                                BANTU {bantuEntries[0][0]}
                              </span>
                            ) : (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${ROSTER_BADGE_CLS[r.roster.code]}`}
                              >
                                {r.roster.label}
                              </span>
                            )
                          ) : pr.manDays > 0 ? (
                            (() => {
                              const modeSummary =
                                pr.fullDays > 0 && pr.singleDays > 0
                                  ? `${pr.fullDays} Full · ${pr.singleDays} Single`
                                  : pr.homeCount <= 1 && !pr.hasChange
                                    ? 'Single'
                                    : 'Lengkap';
                              const memberTip = pr.memberBreakdown
                                .map((m) =>
                                  m.isHome
                                    ? `${m.nama}: ${m.days} hr`
                                    : `+${m.nama} (dari ${m.fromTeam}): ${m.days} hr`,
                                )
                                .join(', ');
                              const fullTip = `${pr.activeDays} hari aktif (${modeSummary}) • ${memberTip} • Pembagi bobot: ${pr.manDays} hadir`;
                              const dayBadgeCls = pr.hasHomeAbsence
                                ? 'bg-lightwarning text-warningemphasis dark:text-warning border-warning/30'
                                : 'bg-lightsuccess text-successemphasis dark:text-success border-success/30';

                              return (
                                <div className="space-y-1" title={fullTip}>
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap tabular-nums ${dayBadgeCls}`}
                                  >
                                    {pr.activeDays} hari
                                  </span>

                                  {pr.hasChange ? (
                                    <div className="flex flex-col items-start gap-0.5">
                                      {pr.memberBreakdown.map((m) => {
                                        const chipCls = !m.isHome
                                          ? 'bg-lightprimary text-primary border-primary/25'
                                          : m.days < pr.activeDays
                                            ? 'bg-lightwarning text-warningemphasis dark:text-warning border-warning/30'
                                            : 'bg-lightsuccess/80 text-successemphasis dark:text-success border-success/25';
                                        const chipTip = m.isHome
                                          ? `${m.nama}: hadir ${m.days} dari ${pr.activeDays} hari`
                                          : `Bantu masuk dari ${m.fromTeam}: ${m.nama} (${m.days} hr)`;
                                        return (
                                          <span
                                            key={m.id}
                                            title={chipTip}
                                            className={`inline-flex items-center px-1.5 py-0.25 rounded text-[9.5px] font-semibold border whitespace-nowrap tabular-nums max-w-[118px] truncate ${chipCls}`}
                                          >
                                            {m.isHome ? `${m.shortName} · ${m.days}` : `+${m.shortName} · ${m.days}`}
                                          </span>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <div className="text-[10px] font-medium text-muted-foreground leading-tight">
                                      {pr.homeCount <= 1 ? 'Single' : 'Lengkap'}
                                    </div>
                                  )}

                                  {bantuEntries.length > 0 && (
                                    <div className="text-[9.5px] text-primary font-semibold whitespace-nowrap">
                                      +{bantuEntries.reduce((s, x) => s + x[1], 0)} hr bantu
                                    </div>
                                  )}
                                </div>
                              );
                            })()
                          ) : bantuEntries.length > 0 ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-lightprimary text-primary border-primary/30 whitespace-nowrap">
                              BANTU ({bantuEntries.reduce((s, x) => s + x[1], 0)} hr)
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border bg-muted text-muted-foreground border-border whitespace-nowrap">
                              {pr.homeCount > 0 ? '0 hr' : 'KOSONG'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <CategoryChips byCat={r.byCat} />
                        </td>
                        <td className="py-3 px-3 text-center font-bold tabular-nums">
                          {r.total > 0 ? (
                            <button
                              type="button"
                              onClick={() => drilldownToMonitoring(r.nama, '')}
                              className="text-foreground hover:text-primary hover:underline"
                            >
                              {r.total}
                            </button>
                          ) : (
                            <span className="text-muted-foreground/30 font-mono">0</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {renderCountPill(r.open, r.nama, 'OPEN', r.openLate > 0 ? 'critical' : 'open')}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {renderCountPill(r.ogp, r.nama, 'OGP', 'ogp')}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {renderCountPill(r.ps, r.nama, 'PS', 'ps')}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {renderCountPill(r.kendala, r.nama, 'KENDALA', 'kendala')}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {renderCountPill(r.canceled, r.nama, 'CANCELED', 'batal')}
                        </td>
                        <td className="py-3 px-3">
                          {r.denom > 0 ? (
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
                                <div
                                  className="h-full rounded-full"
                                  style={{ width: `${r.cr}%`, backgroundColor: barColor }}
                                />
                              </div>
                              <span className="font-mono font-bold text-[11px] tabular-nums w-9 text-right">
                                {r.cr}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-muted-foreground/40">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <div
                            className={`font-mono font-bold tabular-nums ${
                              r.bobot > 0
                                ? 'text-successemphasis dark:text-success'
                                : 'text-muted-foreground/35'
                            }`}
                          >
                            {formatBobot(r.bobot)}
                          </div>
                          {r.assist.bobot > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSearchText(r.nama);
                                setViewMode('teknisi');
                              }}
                              className="mt-0.5 px-1.5 py-0.5 rounded bg-lightprimary text-primary hover:bg-primary hover:text-white text-[9.5px] font-bold transition-colors whitespace-nowrap tabular-nums"
                            >
                              +{formatBobot(r.assist.bobot)} bantu
                            </button>
                          )}
                        </td>
                        <td
                          className="py-3 px-3 text-center"
                          title={
                            r.loadDenom > 0
                              ? `${formatBobot(r.bobot)} bobot ÷ ${r.loadDenom} ${r.loadUnit === 'hadir' ? 'total kehadiran personel' : 'personel hadir'}`
                              : undefined
                          }
                        >
                          {r.loadDenom > 0 ? (
                            <div>
                              <div
                                className={`font-mono font-bold tabular-nums ${
                                  r.bobot > 0 ? 'text-foreground' : 'text-muted-foreground/45'
                                }`}
                              >
                                {r.bobot > 0 ? formatBobot(r.load) : '0'}
                              </div>
                              <div className="text-[9.5px] text-muted-foreground">
                                /{r.loadDenom} {r.loadUnit}
                              </div>
                            </div>
                          ) : (
                            <span className="text-muted-foreground/40">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="bg-muted/70 border-t-2 border-border font-semibold">
                <tr>
                  <td colSpan={4} className="py-3 px-3 text-right uppercase text-[11px] tracking-wider">
                    Total Assigned
                  </td>
                  <td className="py-3 px-3">
                    {headerKpi.totByCat && <CategoryChips byCat={headerKpi.totByCat} />}
                  </td>
                  <td className="py-3 px-3 text-center tabular-nums">{headerKpi.totAssigned}</td>
                  <td className="py-3 px-3 text-center text-primary tabular-nums">{headerKpi.totOpen}</td>
                  <td className="py-3 px-3 text-center text-secondary tabular-nums">{headerKpi.totOgp}</td>
                  <td className="py-3 px-3 text-center text-successemphasis dark:text-success tabular-nums">
                    {headerKpi.totPs}
                  </td>
                  <td className="py-3 px-3 text-center text-warningemphasis dark:text-warning tabular-nums">
                    {headerKpi.totKendala}
                  </td>
                  <td className="py-3 px-3 text-center text-muted-foreground tabular-nums">
                    {headerKpi.totBatal}
                  </td>
                  <td className="py-3 px-3 font-mono text-right">{headerKpi.totCr}%</td>
                  <td className="py-3 px-3 text-center font-mono text-successemphasis dark:text-success tabular-nums">
                    {formatBobot(headerKpi.totBobot)}
                  </td>
                  <td className="py-3 px-3 text-center font-mono tabular-nums">
                    {headerKpi.totLoadAvg !== null && headerKpi.totLoadAvg !== undefined
                      ? formatBobot(headerKpi.totLoadAvg)
                      : '—'}
                  </td>
                </tr>
                <tr className="bg-lighterror/70 text-error">
                  <td colSpan={4} className="py-2.5 px-3 text-right uppercase text-[11px] tracking-wider">
                    Unassigned
                  </td>
                  <td className="py-2.5 px-3">
                    <CategoryChips byCat={teamData.unassigned.byCat} />
                  </td>
                  {(
                    [
                      ['', teamData.unassigned.total],
                      ['OPEN', teamData.unassigned.open],
                      ['OGP', teamData.unassigned.ogp],
                      ['PS', teamData.unassigned.ps],
                      ['KENDALA', teamData.unassigned.kendala],
                      ['CANCELED', teamData.unassigned.canceled],
                    ] as [string, number][]
                  ).map(([st, cnt], i) => (
                    <td key={i} className="py-2.5 px-3 text-center tabular-nums">
                      <button
                        type="button"
                        onClick={() => drilldownToMonitoring('__UNASSIGNED__', st)}
                        className="hover:underline font-bold"
                      >
                        {cnt}
                      </button>
                    </td>
                  ))}
                  <td className="py-2.5 px-3 text-right">—</td>
                  <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                    {formatBobot(teamData.unassigned.bobot)}
                  </td>
                  <td className="py-2.5 px-3 text-center">—</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          /* TABLE: PER TEKNISI */
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-muted/70 border-b border-border text-muted-foreground font-bold text-[11px] uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-3 w-10 text-center">No</th>
                  <th className="py-3.5 px-3 min-w-[205px]">
                    <button
                      type="button"
                      onClick={() => toggleTekSort('nama')}
                      className="inline-flex items-center gap-1 uppercase hover:text-primary"
                    >
                      Teknisi <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3.5 px-3 min-w-[180px]">Tim Asal &amp; Area</th>
                  <th className="py-3.5 px-3 min-w-[130px]">
                    <button
                      type="button"
                      onClick={() => toggleTekSort('days')}
                      className="inline-flex items-center gap-1 uppercase hover:text-primary"
                    >
                      Kehadiran <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3.5 px-3 min-w-[165px]">Jenis Order (PS)</th>
                  <th className="py-3.5 px-3 text-center">
                    <button
                      type="button"
                      onClick={() => toggleTekSort('ps')}
                      className="inline-flex items-center gap-1 uppercase hover:text-primary"
                    >
                      Order PS <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3.5 px-3 text-center">
                    <button
                      type="button"
                      onClick={() => toggleTekSort('bobot')}
                      className="inline-flex items-center gap-1 uppercase hover:text-primary"
                    >
                      Bobot PS <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3.5 px-3 text-center min-w-[110px]">
                    <button
                      type="button"
                      onClick={() => toggleTekSort('avg')}
                      className="inline-flex items-center gap-1 uppercase hover:text-primary"
                    >
                      Bobot / Hari <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tekData.rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-muted-foreground">
                      Tidak ada data teknisi untuk periode ini.
                    </td>
                  </tr>
                ) : (
                  tekData.rows.map((r, idx) => {
                    const bantuNotes = Array.from(r.bantuTeams.entries()).map(([tName, info]) => {
                      const p: string[] = [];
                      if (info.days > 0) p.push(`${info.days} hr`);
                      if (info.bobot > 0) p.push(`${formatBobot(info.bobot)} bbt`);
                      return `${tName}${p.length ? ` (${p.join(', ')})` : ''}`;
                    });
                    const todaySt = r.todayStatus || (r.days > 0 ? 'HADIR' : 'BELUM');

                    return (
                      <tr key={r.id} className="hover:bg-lightprimary/35 transition-colors">
                        <td className="py-3 px-3 text-center font-mono text-muted-foreground tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-bold text-foreground">{r.nama}</div>
                          <div className="text-[10.5px] font-mono text-muted-foreground">
                            {r.nik || '-'}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-foreground">
                            {r.homeTeamName || 'Tanpa Tim'}
                          </div>
                          <div className="text-[10.5px] text-muted-foreground">{r.area}</div>
                          {bantuNotes.length > 0 && (
                            <div className="text-[10.5px] text-primary font-semibold mt-0.5">
                              Bantu: {bantuNotes.join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          {periodMode === 'today' ? (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${TEK_STATUS_CLS[todaySt] || TEK_STATUS_CLS.BELUM}`}
                            >
                              {todaySt}
                            </span>
                          ) : r.days > 0 ? (
                            <div>
                              <div className="font-mono font-bold text-foreground tabular-nums">
                                {r.days} hr
                              </div>
                              {r.absenDays > 0 && (
                                <div className="text-[10px] text-muted-foreground">
                                  Absen: {r.absenDays} hr
                                </div>
                              )}
                            </div>
                          ) : r.absenDays > 0 ? (
                            <span className="text-[10.5px] text-error font-semibold">
                              Absen {r.absenDays} hr
                            </span>
                          ) : (
                            <span className="text-muted-foreground/40">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <CategoryChips byCat={r.byCat} />
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-semibold tabular-nums">
                          <span className={r.ps > 0 ? 'text-foreground' : 'text-muted-foreground/35'}>
                            {r.ps}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-bold tabular-nums">
                          <span
                            className={
                              r.bobot > 0
                                ? 'text-successemphasis dark:text-success'
                                : 'text-muted-foreground/35'
                            }
                          >
                            {formatBobot(r.bobot)}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          {r.days > 0 ? (
                            r.bobot > 0 ? (
                              <div>
                                <div className="font-mono font-bold text-foreground tabular-nums">
                                  {formatBobot(r.avg)}
                                </div>
                                <div className="text-[9.5px] text-muted-foreground">/{r.days} hr</div>
                              </div>
                            ) : (
                              <span className="text-muted-foreground/40 font-mono">0</span>
                            )
                          ) : (
                            <span className="text-muted-foreground/40">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="bg-muted/70 border-t-2 border-border font-semibold">
                <tr>
                  <td colSpan={3} className="py-3 px-3 text-right uppercase text-[11px] tracking-wider">
                    Total ({tekData.rows.length} Teknisi)
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums">{headerKpi.totDays || 0} hr</td>
                  <td className="py-3 px-3" />
                  <td className="py-3 px-3 text-center font-mono tabular-nums">
                    {headerKpi.kpiPs || 0}
                  </td>
                  <td className="py-3 px-3 text-center font-mono text-successemphasis dark:text-success tabular-nums">
                    {formatBobot(headerKpi.totBobot)}
                  </td>
                  <td className="py-3 px-3 text-center font-mono tabular-nums">
                    {headerKpi.totAvg !== null && headerKpi.totAvg !== undefined
                      ? formatBobot(headerKpi.totAvg)
                      : '—'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CardBox>

      {/* Top 15 Horizontal ApexCharts Card */}
      <CardBox className="p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h3 className="card-title">
              {viewMode === 'team' ? 'Distribusi Order per Tim' : 'Distribusi Bobot PS per Teknisi'}
            </h3>
            <p className="card-subtitle mt-0.5">Peringkat 15 teratas pada periode terpilih</p>
          </div>
          <Badge variant="lightPrimary" className="font-bold">
            Top 15
          </Badge>
        </div>
        <Chart
          key={`${viewMode}-${isDark ? 'd' : 'l'}`}
          options={chartOptions}
          series={chartSeries}
          type="bar"
          height={chartHeight}
          width="100%"
        />
      </CardBox>
    </div>
  );
};

export default AnalisaTimPage;
