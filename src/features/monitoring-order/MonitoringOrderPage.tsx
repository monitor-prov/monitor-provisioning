import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { Icon } from '@iconify/react';
import * as XLSX from 'xlsx';
import type { DateRange } from 'react-day-picker';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  FilterX,
  Loader2,
  Pencil,
  Plus,
  Search,
  StickyNote,
  TriangleAlert,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import WelcomeHeroCard from 'src/components/shared/WelcomeHeroCard';
import CardBox from 'src/components/shared/CardBox';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Badge } from 'src/components/ui/badge';
import { Skeleton } from 'src/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'src/components/ui/select';
import { StatusBadge } from 'src/components/shared/StatusBadge';
import { MultiSelectCombobox, type ComboboxOption } from 'src/components/shared/MultiSelectCombobox';
import { DateRangePicker } from 'src/components/shared/DateRangePicker';
import { useKawalData } from 'src/context/KawalDataContext';
import { useAuth } from 'src/context/AuthContext';
import {
  CAT_LABELS,
  fmtShortDate,
  getCleanWoDescription,
  getEffectiveBookingDate,
  getEffectivePsDate,
  getEffectiveStatus,
  getEffectiveStatusDate,
  getEffectiveStatusInfo,
  getKendalaCategory,
  getOrderCategory,
  getOrderProductName,
  getOrderSA,
  getPsBucket,
  getSlaPriority,
  getTodayYMD,
  getWoDisplayStatus,
  isHsiOrder,
  KENDALA_GROUPS,
  MONTH_NAMES,
  needsWorkfailAttention,
  SA_LIST,
  SLA_BUCKETS,
  toLocalYMD,
} from 'src/lib/kawal-logic';
import { classifyDayBucket } from 'src/lib/analytics-logic';
import {
  buildTodayHistoryEntry,
  compareWoAsc,
  getEffectiveTeamMembersList,
  getOrderKendalaLabel,
  getOrderTeam,
  getOrderTeamName,
} from 'src/lib/team-helpers';
import { getOrderTeamAnalysisEntries } from 'src/lib/team-analysis-logic';
import { getWorkflowStageMeta } from 'src/lib/dispatch-constants';
import {
  deserializeDateRange,
  loadSessionFilter,
  saveSessionFilter,
  serializeDateRange,
  type SerializedDateRange,
} from 'src/lib/filter-session';
import { updateOrderManual } from 'src/services/supabase/orders.service';
import MonitoringSummaryCards, {
  formatMonthYear,
  getCardFilterDisplayLabel,
  type ActiveCardFilter,
  type MonitoringSummaryStats,
} from './MonitoringSummaryCards';
import OrderEditDrawer, { WoStatusPill } from './OrderEditDrawer';
import ManualOrderDialog from './ManualOrderDialog';
import type { OrderCategoryTab, OrderRecord, PsBucket } from 'src/types/kawal';

const PAGE_SIZE = 50;

type DateFieldMode = 'auto' | 'ps_date' | 'status_date' | 'date_created' | 'booking_date' | 'any';

const CATEGORY_TABS: { key: OrderCategoryTab; label: string }[] = [
  { key: 'PSB', label: 'Pasang Baru' },
  { key: 'MO', label: 'Modifikasi' },
  { key: 'PDA', label: 'Pindah Alamat' },
  { key: 'DO', label: 'Cabut / DO' },
  { key: 'ORBIT', label: 'Orbit' },
  { key: 'LAINNYA', label: 'Lainnya' },
  { key: 'ALL', label: 'Semua' },
];

interface DrilldownLocationState {
  drilldown?: {
    teamKey: string;
    statusVal: string;
    category?: OrderCategoryTab;
    sas?: string[];
    start?: number | null;
    end?: number | null;
    periodLabel?: string;
  };
}

const MonitoringOrderPage = () => {
  const {
    orders,
    teams,
    teknisi,
    todayRoster,
    lookups,
    lastSourceDates,
    isLoadingData,
    dataError,
    ticketsBySc,
    unreadTicketScSet,
    reloadDashboard,
    ensureTimHistoryLoaded,
    markLocalWrite,
    patchLocalOrder,
  } = useKawalData();
  const { profile, isAdmin, isHelpdesk, isServiceArea, canDownload, userServiceArea } =
    useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement>(null);

  type MonitoringSessionState = {
    currentCategory: OrderCategoryTab;
    dateField: DateFieldMode;
    selectedYears: string[];
    selectedMonths: string[];
    dateRange: SerializedDateRange | null;
    selectedSAs: string[];
    selectedWzs: string[];
    selectedTims: string[];
    selectedStatuses: string[];
    selectedSlas: string[];
    selectedKendalas: string[];
    selectedProducts: string[];
    searchText: string;
    filterAtensiOnly: boolean;
    activeCardFilter: ActiveCardFilter;
    psCardMode: 'aktual' | 'prognosa';
    currentPage: number;
  };

  const [savedFilter] = useState(() => loadSessionFilter<MonitoringSessionState>('monitoring'));

  const now = new Date();
  const [currentCategory, setCurrentCategory] = useState<OrderCategoryTab>(
    () => savedFilter?.currentCategory ?? 'PSB',
  );
  const [dateField, setDateField] = useState<DateFieldMode>(() => savedFilter?.dateField ?? 'auto');
  const [selectedYears, setSelectedYears] = useState<string[]>(() =>
    Array.isArray(savedFilter?.selectedYears) ? savedFilter.selectedYears : [String(now.getFullYear())],
  );
  const [selectedMonths, setSelectedMonths] = useState<string[]>(() =>
    Array.isArray(savedFilter?.selectedMonths)
      ? savedFilter.selectedMonths
      : [String(now.getMonth() + 1)],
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
  const [selectedWzs, setSelectedWzs] = useState<string[]>(() =>
    Array.isArray(savedFilter?.selectedWzs) ? savedFilter.selectedWzs : [],
  );
  const [selectedTims, setSelectedTims] = useState<string[]>(() =>
    Array.isArray(savedFilter?.selectedTims) ? savedFilter.selectedTims : [],
  );
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(() =>
    Array.isArray(savedFilter?.selectedStatuses) ? savedFilter.selectedStatuses : [],
  );
  const [selectedSlas, setSelectedSlas] = useState<string[]>(() =>
    Array.isArray(savedFilter?.selectedSlas) ? savedFilter.selectedSlas : [],
  );
  const [selectedKendalas, setSelectedKendalas] = useState<string[]>(() =>
    Array.isArray(savedFilter?.selectedKendalas) ? savedFilter.selectedKendalas : [],
  );
  const [selectedProducts, setSelectedProducts] = useState<string[]>(() =>
    Array.isArray(savedFilter?.selectedProducts) ? savedFilter.selectedProducts : [],
  );

  const [searchText, setSearchText] = useState(() => savedFilter?.searchText ?? '');
  const [filterAtensiOnly, setFilterAtensiOnly] = useState(
    () => Boolean(savedFilter?.filterAtensiOnly),
  );
  const [activeCardFilter, setActiveCardFilter] = useState<ActiveCardFilter>(
    () => savedFilter?.activeCardFilter ?? null,
  );
  const [psCardMode, setPsCardMode] = useState<'aktual' | 'prognosa'>(
    () => savedFilter?.psCardMode ?? 'aktual',
  );

  const [currentPage, setCurrentPage] = useState(() =>
    typeof savedFilter?.currentPage === 'number' && savedFilter.currentPage >= 1
      ? savedFilter.currentPage
      : 1,
  );
  const [expandedWoScs, setExpandedWoScs] = useState<Record<string, boolean>>({});
  const [pendingOgpScs, setPendingOgpScs] = useState<Record<string, boolean>>({});
  const [editOrderSc, setEditOrderSc] = useState<string | null>(null);
  const [manualScOpen, setManualScOpen] = useState(false);

  // Enforce SA scope lock for service_area role
  useEffect(() => {
    if (isServiceArea && userServiceArea) {
      setSelectedSAs([userServiceArea]);
    }
  }, [isServiceArea, userServiceArea]);

  // Pastikan riwayat tim tersedia bila drilldown Analisa Tim aktif
  useEffect(() => {
    if (activeCardFilter?.type === 'ta_status') {
      void ensureTimHistoryLoaded();
    }
  }, [activeCardFilter?.type, ensureTimHistoryLoaded]);

  // Buka otomatis drawer order bila datang dari notifikasi lonceng (?openSc=<sc>)
  const openScParam = searchParams.get('openSc');
  useEffect(() => {
    if (!openScParam) return;
    setEditOrderSc(openScParam);
    const next = new URLSearchParams(searchParams);
    next.delete('openSc');
    setSearchParams(next, { replace: true });
  }, [openScParam, searchParams, setSearchParams]);

  // Persist filter state per sesi tab (otomatis terhapus saat logout atau tab ditutup)
  useEffect(() => {
    saveSessionFilter<MonitoringSessionState>('monitoring', {
      currentCategory,
      dateField,
      selectedYears,
      selectedMonths,
      dateRange: serializeDateRange(dateRange),
      selectedSAs: isServiceArea ? [] : selectedSAs,
      selectedWzs,
      selectedTims,
      selectedStatuses,
      selectedSlas,
      selectedKendalas,
      selectedProducts,
      searchText,
      filterAtensiOnly,
      activeCardFilter,
      psCardMode,
      currentPage,
    });
  }, [
    currentCategory,
    dateField,
    selectedYears,
    selectedMonths,
    dateRange,
    isServiceArea,
    selectedSAs,
    selectedWzs,
    selectedTims,
    selectedStatuses,
    selectedSlas,
    selectedKendalas,
    selectedProducts,
    searchText,
    filterAtensiOnly,
    activeCardFilter,
    psCardMode,
    currentPage,
  ]);

  // Accept drilldown navigation from Analisa Tim (Tahap 5C)
  useEffect(() => {
    const st = location.state as DrilldownLocationState | null;
    if (!st?.drilldown) return;
    const d = st.drilldown;
    setSelectedYears([]);
    setSelectedMonths([]);
    setDateRange(undefined);
    setSelectedWzs([]);
    setSelectedStatuses([]);
    setSelectedSlas([]);
    setSelectedKendalas([]);
    setSelectedProducts([]);
    setSearchText('');
    setFilterAtensiOnly(false);
    if (!isServiceArea && d.sas) setSelectedSAs(d.sas);
    setSelectedTims([d.teamKey]);
    setCurrentCategory(d.category || 'ALL');
    setActiveCardFilter({
      type: 'ta_status',
      value: d.statusVal || '',
      teamKey: d.teamKey,
      start: d.start ?? null,
      end: d.end ?? null,
      periodLabel: d.periodLabel || '',
    });
    setCurrentPage(1);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, isServiceArea, navigate]);

  // Keyboard shortcut '/' to focus Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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

  // Dropdown options derived dynamically from live data
  const yearOptions = useMemo<ComboboxOption[]>(() => {
    const yrs = new Set<number>([new Date().getFullYear()]);
    scopedOrders.forEach((o) => {
      const d = new Date(o.date_created || getEffectiveBookingDate(o) || '');
      if (!isNaN(d.getTime()) && d.getFullYear() >= 2020) yrs.add(d.getFullYear());
    });
    return Array.from(yrs)
      .sort((a, b) => b - a)
      .map((y) => ({ value: String(y), label: String(y) }));
  }, [scopedOrders]);

  const monthOptions = useMemo<ComboboxOption[]>(
    () => MONTH_NAMES.map((m, idx) => ({ value: String(idx + 1), label: m })),
    [],
  );

  const saOptions = useMemo<ComboboxOption[]>(
    () => SA_LIST.map((sa) => ({ value: sa, label: sa })),
    [],
  );

  const wzOptions = useMemo<ComboboxOption[]>(() => {
    const set = new Set<string>();
    scopedOrders.forEach((o) => {
      if (!o.workzone) return;
      if (effectiveSAs.length > 0 && !effectiveSAs.includes(getOrderSA({ workzone: o.workzone }))) {
        return;
      }
      set.add(o.workzone);
    });
    return Array.from(set)
      .sort()
      .map((w) => ({ value: w, label: w }));
  }, [scopedOrders, effectiveSAs]);

  const timOptions = useMemo<ComboboxOption[]>(
    () => [
      { value: '__UNASSIGNED__', label: 'Tanpa Tim' },
      ...scopedTeams
        .filter((t) => t.is_active !== false)
        .map((t) => ({ value: t.nama_tim, label: `${t.nama_tim} (${t.homebase_sa})` })),
    ],
    [scopedTeams],
  );

  const statusOptions = useMemo<ComboboxOption[]>(
    () => ['OPEN', 'OGP', 'PS', 'KENDALA', 'BELUM PI', 'CANCELED'].map((v) => ({ value: v, label: v })),
    [],
  );

  const slaOptions = useMemo<ComboboxOption[]>(
    () => SLA_BUCKETS.map((v) => ({ value: v, label: v })),
    [],
  );

  const kendalaOptions = useMemo<ComboboxOption[]>(
    () =>
      KENDALA_GROUPS.flatMap((g) =>
        g.items.map((item) => ({ value: item, label: item, group: g.group })),
      ),
    [],
  );

  const productOptions = useMemo<ComboboxOption[]>(() => {
    const set = new Set<string>();
    scopedOrders.forEach((o) => {
      const p = getOrderProductName(o);
      if (p) set.add(p);
    });
    return Array.from(set)
      .sort()
      .map((p) => ({ value: p, label: p }));
  }, [scopedOrders]);

  // Date anchor bounds for Summary Cards
  const summaryBounds = useMemo(() => {
    if (dateRange?.from) {
      const s = new Date(dateRange.from);
      s.setHours(0, 0, 0, 0);
      const e = new Date(dateRange.to || dateRange.from);
      e.setHours(23, 59, 59, 999);
      const fmt = (d: Date) => d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
      const startYMD = toLocalYMD(s);
      const endYMD = toLocalYMD(e);
      return {
        start: s,
        end: e,
        startYMD,
        endYMD,
        label: startYMD === endYMD ? fmt(s) : `${fmt(s)}–${fmt(e)}`,
      };
    }
    const today = new Date();
    const s = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0, 0);
    const e = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
    const ymd = toLocalYMD(s);
    return {
      start: s,
      end: e,
      startYMD: ymd,
      endYMD: ymd,
      label: s.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }),
    };
  }, [dateRange]);

  const summaryMonthBounds = useMemo(() => {
    const today = new Date();
    const year = selectedYears.length === 1 ? Number(selectedYears[0]) : today.getFullYear();
    const month = selectedMonths.length === 1 ? Number(selectedMonths[0]) - 1 : today.getMonth();
    return { year, month };
  }, [selectedYears, selectedMonths]);

  // Period matching logic (exact 1:1 port of matchesPeriode)
  const matchesPeriode = useMemo(() => {
    const hasRange = Boolean(dateRange?.from);
    const rangeStart = dateRange?.from ? new Date(dateRange.from) : null;
    if (rangeStart) rangeStart.setHours(0, 0, 0, 0);
    const rangeEnd = dateRange?.from ? new Date(dateRange.to || dateRange.from) : null;
    if (rangeEnd) rangeEnd.setHours(23, 59, 59, 999);

    return (order: OrderRecord): boolean => {
      if (!hasRange && selectedYears.length === 0 && selectedMonths.length === 0) return true;
      const effStDate = getEffectiveStatusDate(order);
      const effBkDate = getEffectiveBookingDate(order);
      const effPsDate = getEffectivePsDate(order);
      const rawList: string[] = [];

      if (dateField === 'auto') {
        const effSt = getEffectiveStatus(order);
        if (effSt === 'PS') {
          if (effPsDate) rawList.push(effPsDate);
        } else if (effSt === 'KENDALA') {
          if (effStDate) rawList.push(effStDate);
        } else if (effSt === 'OGP') {
          if (order.updated_at) rawList.push(order.updated_at);
          if (order.date_created) rawList.push(order.date_created);
          if (effBkDate) rawList.push(effBkDate);
        } else if (effSt === 'OPEN') {
          if (order.date_created) rawList.push(order.date_created);
          if (effBkDate) rawList.push(effBkDate);
          if (needsWorkfailAttention(order)) {
            if (order.updated_at) rawList.push(order.updated_at);
            if (effStDate) rawList.push(effStDate);
          }
        } else {
          if (effStDate) rawList.push(effStDate);
          else if (order.date_created) rawList.push(order.date_created);
        }
      } else if (dateField === 'status_date') {
        if (effStDate) rawList.push(effStDate);
      } else if (dateField === 'date_created') {
        if (order.date_created) rawList.push(order.date_created);
      } else if (dateField === 'ps_date') {
        if (effPsDate) rawList.push(effPsDate);
      } else if (dateField === 'booking_date') {
        if (effBkDate) rawList.push(effBkDate);
      } else {
        if (effStDate) rawList.push(effStDate);
        if (order.date_created) rawList.push(order.date_created);
        if (effPsDate) rawList.push(effPsDate);
        if (effBkDate) rawList.push(effBkDate);
      }

      const dates = rawList.map((s) => new Date(s)).filter((d) => !isNaN(d.getTime()));
      if (dates.length === 0) return false;
      if (hasRange && rangeStart && rangeEnd) {
        return dates.some((d) => d >= rangeStart && d <= rangeEnd);
      }
      return dates.some((d) => {
        const okY = selectedYears.length === 0 || selectedYears.includes(String(d.getFullYear()));
        const okM = selectedMonths.length === 0 || selectedMonths.includes(String(d.getMonth() + 1));
        return okY && okM;
      });
    };
  }, [dateField, dateRange, selectedYears, selectedMonths]);

  // Compute Tab Counts, Summary Stats, Atensi Count, and SLA Bucket Counts
  const computedMetrics = useMemo(() => {
    const tabCounts: Record<OrderCategoryTab, number> = {
      PSB: 0,
      MO: 0,
      PDA: 0,
      DO: 0,
      ORBIT: 0,
      LAINNYA: 0,
      ALL: 0,
    };

    const psBuckets: Record<PsBucket, number> = {
      INDIHOME: 0,
      HSI: 0,
      DATIN: 0,
      TIF: 0,
      ORBIT: 0,
      PDA: 0,
      MO: 0,
      DO: 0,
      LAINNYA: 0,
    };
    const ogpBuckets: Record<PsBucket, number> = { ...psBuckets };

    let totalToday = 0;
    let openToday = 0;
    let otherToday = 0;
    let totalMonthOrders = 0;
    let sisaOpenMonth = 0;
    let sisaOpenHI = 0;
    let sisaOpenLate = 0;
    let kendalaHariIni = 0;
    let atensiCount = 0;
    const slaCounts: Record<string, number> = {
      'LATE > 3 Hari': 0,
      'LATE > 2 Hari': 0,
      'LATE > 1 Hari': 0,
      'ORDER HI': 0,
      'ORDER H+': 0,
    };
    const subKendalaMap: Record<string, number> = {};

    scopedOrders.forEach((o) => {
      if (effectiveSAs.length > 0 && !effectiveSAs.includes(getOrderSA(o))) return;
      if (selectedWzs.length > 0 && !selectedWzs.includes(o.workzone || '')) return;
      if (selectedProducts.length > 0 && !selectedProducts.includes(getOrderProductName(o))) return;

      const cat = getOrderCategory(o);
      if (matchesPeriode(o)) {
        tabCounts[cat] = (tabCounts[cat] || 0) + 1;
        tabCounts.ALL += 1;
      }

      const effStatus = getEffectiveStatus(o);
      const dayBucket = classifyDayBucket(o, summaryBounds.start, summaryBounds.end);

      if (dayBucket === 'PS') {
        const pb = getPsBucket(o);
        psBuckets[pb] = (psBuckets[pb] || 0) + 1;
      } else if (dayBucket === 'OGP') {
        const pb = getPsBucket(o);
        ogpBuckets[pb] = (ogpBuckets[pb] || 0) + 1;
      }

      if (currentCategory !== 'ALL' && cat !== currentCategory) return;

      if (dayBucket !== null) {
        totalToday += 1;
        if (dayBucket === 'OPEN') openToday += 1;
        else if (dayBucket === 'OTHER') otherToday += 1;
        else if (dayBucket === 'KENDALA') {
          kendalaHariIni += 1;
          const subLbl = getOrderKendalaLabel(o);
          subKendalaMap[subLbl] = (subKendalaMap[subLbl] || 0) + 1;
        }
      }

      const refD = new Date(o.date_created || getEffectiveBookingDate(o) || '');
      if (
        !isNaN(refD.getTime()) &&
        refD.getFullYear() === summaryMonthBounds.year &&
        refD.getMonth() === summaryMonthBounds.month
      ) {
        totalMonthOrders += 1;
        if (effStatus === 'OPEN') {
          sisaOpenMonth += 1;
          const { diffDays } = getSlaPriority(o);
          if (diffDays > 0) sisaOpenLate += 1;
          else if (diffDays === 0) sisaOpenHI += 1;
        }
      }

      if (needsWorkfailAttention(o)) atensiCount += 1;

      if (effStatus !== 'PS' && effStatus !== 'CANCELED') {
        const { bucket } = getSlaPriority(o);
        if (bucket && bucket in slaCounts) slaCounts[bucket] += 1;
      }
    });

    const psTotalAll = Object.values(psBuckets).reduce((a, b) => a + b, 0);
    const ogpTotalAll = Object.values(ogpBuckets).reduce((a, b) => a + b, 0);
    const sortedSubs = Object.entries(subKendalaMap).sort((a, b) => b[1] - a[1]);

    const summaryStats: MonitoringSummaryStats = {
      dateLabel: summaryBounds.label,
      monthYearLabel: formatMonthYear(summaryMonthBounds.year, summaryMonthBounds.month),
      totalToday,
      openToday,
      otherToday,
      totalMonthOrders,
      sisaOpenMonth,
      sisaOpenHI,
      sisaOpenLate,
      psBuckets,
      ogpBuckets,
      psTotalAll,
      ogpTotalAll,
      prognosaAll: psTotalAll + ogpTotalAll,
      kendalaHariIni,
      sortedSubs,
    };

    return { tabCounts, summaryStats, atensiCount, slaCounts };
  }, [
    scopedOrders,
    effectiveSAs,
    selectedWzs,
    selectedProducts,
    matchesPeriode,
    summaryBounds,
    summaryMonthBounds,
    currentCategory,
  ]);

  // Filtered Orders for Table
  const filteredOrders = useMemo(() => {
    const q = searchText.trim().toLowerCase();

    return scopedOrders.filter((o) => {
      const sa = getOrderSA(o);
      const timName = getOrderTeamName(o, lookups, todayRoster);
      if (filterAtensiOnly && !needsWorkfailAttention(o)) return false;

      if (activeCardFilter) {
        const cf = activeCardFilter;
        if (cf.type === 'ta_status') {
          if (currentCategory !== 'ALL' && getOrderCategory(o) !== currentCategory) return false;
          const taStart = cf.start ? new Date(cf.start) : null;
          const taEnd = cf.end ? new Date(cf.end) : null;
          const tk = cf.teamKey || '';
          const entries = getOrderTeamAnalysisEntries(o, taStart, taEnd, lookups, todayRoster);
          if (entries.length === 0) return false;
          const matched = entries.some((entry) => {
            const teamOk =
              tk === '__UNASSIGNED__'
                ? !entry.team && !entry.teamName
                : !tk || entry.teamName === tk;
            if (!teamOk) return false;
            if (cf.value && entry.status !== cf.value) return false;
            return true;
          });
          if (!matched) return false;
        } else if (cf.type === 'sisa_open') {
          if (currentCategory !== 'ALL' && getOrderCategory(o) !== currentCategory) return false;
          const refD = new Date(o.date_created || getEffectiveBookingDate(o) || '');
          if (
            isNaN(refD.getTime()) ||
            refD.getFullYear() !== summaryMonthBounds.year ||
            refD.getMonth() !== summaryMonthBounds.month
          ) {
            return false;
          }
          if (getEffectiveStatus(o) !== 'OPEN') return false;
        } else {
          const db = classifyDayBucket(o, summaryBounds.start, summaryBounds.end);
          if (cf.type === 'ps_today' && db !== 'PS') return false;
          else if (cf.type === 'ogp_today' && db !== 'OGP') return false;
          else if (cf.type === 'ps_bucket' && (db !== 'PS' || getPsBucket(o) !== cf.value)) return false;
          else if (cf.type === 'ogp_bucket' && (db !== 'OGP' || getPsBucket(o) !== cf.value)) return false;
          else if (
            ['total_today', 'open_today', 'other_today', 'kendala_today', 'kendala_sub_today'].includes(
              cf.type,
            )
          ) {
            if (currentCategory !== 'ALL' && getOrderCategory(o) !== currentCategory) return false;
            if (cf.type === 'total_today' && db === null) return false;
            if (cf.type === 'open_today' && db !== 'OPEN') return false;
            if (cf.type === 'other_today' && db !== 'OTHER') return false;
            if (cf.type === 'kendala_today' && db !== 'KENDALA') return false;
            if (
              cf.type === 'kendala_sub_today' &&
              (db !== 'KENDALA' || getOrderKendalaLabel(o) !== cf.value)
            ) {
              return false;
            }
          }
        }
      } else {
        if (!matchesPeriode(o)) return false;
        if (currentCategory !== 'ALL' && getOrderCategory(o) !== currentCategory) return false;
      }

      if (effectiveSAs.length > 0 && !effectiveSAs.includes(sa)) return false;
      if (selectedWzs.length > 0 && !selectedWzs.includes(o.workzone || '')) return false;
      if (selectedTims.length > 0 && activeCardFilter?.type !== 'ta_status') {
        const matchUnassigned = selectedTims.includes('__UNASSIGNED__') && !timName;
        if (!matchUnassigned && !selectedTims.includes(timName)) return false;
      }
      if (selectedStatuses.length > 0 && !selectedStatuses.includes(getEffectiveStatus(o))) {
        return false;
      }
      if (selectedSlas.length > 0) {
        const effSt = getEffectiveStatus(o);
        if (selectedStatuses.length === 0 && (effSt === 'PS' || effSt === 'CANCELED')) return false;
        if (!selectedSlas.includes(getSlaPriority(o).bucket)) return false;
      }
      if (selectedKendalas.length > 0 && !selectedKendalas.includes(o.kendala_sub || '')) {
        return false;
      }
      if (selectedProducts.length > 0 && !selectedProducts.includes(getOrderProductName(o))) {
        return false;
      }

      if (q) {
        const wos = Array.isArray(o.workorders) ? o.workorders : [];
        const hay = [
          o.sc_normalized,
          o.secondary_ref,
          o.service_no,
          o.customer_name,
          o.odp_display,
          getOrderProductName(o),
          o.teknisi_nama,
          timName,
          o.kendala_sub,
          getKendalaCategory(o.kendala_sub) || o.kendala_kategori,
          sa,
          ...wos.map(
            (w) =>
              `${w.wo_number} ${getCleanWoDescription(w.description)} ${getWoDisplayStatus(w, o, wos.length)}`,
          ),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    scopedOrders,
    lookups,
    todayRoster,
    filterAtensiOnly,
    activeCardFilter,
    currentCategory,
    summaryMonthBounds,
    summaryBounds,
    matchesPeriode,
    effectiveSAs,
    selectedWzs,
    selectedTims,
    selectedStatuses,
    selectedSlas,
    selectedKendalas,
    selectedProducts,
    searchText,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageSlice = filteredOrders.slice(startIdx, startIdx + PAGE_SIZE);

  // Smart axis badge label
  const smartAxisLabel = useMemo(() => {
    const hasDate =
      Boolean(dateRange?.from) || selectedYears.length > 0 || selectedMonths.length > 0;
    if (!hasDate || dateField !== 'auto') return null;
    if (selectedStatuses.length === 1) {
      const s = selectedStatuses[0];
      if (s === 'PS') return 'Acuan: Tgl PS';
      if (s === 'OGP') return 'Acuan: Tgl OGP';
      if (s === 'KENDALA' || s === 'CANCELED' || s === 'BELUM PI') return 'Acuan: Status Date';
      if (s === 'OPEN') return 'Acuan: Created / Manja';
    }
    return 'Acuan: Otomatis';
  }, [dateRange, selectedYears, selectedMonths, dateField, selectedStatuses]);

  const handleApplyCardFilter = (
    type: NonNullable<ActiveCardFilter>['type'],
    value: string | null = null,
  ) => {
    const same =
      activeCardFilter &&
      activeCardFilter.type === type &&
      (activeCardFilter.value || null) === (value || null);
    if (same) {
      setActiveCardFilter(null);
      setSelectedStatuses([]);
      return;
    }

    setFilterAtensiOnly(false);
    setSelectedTims([]);
    setSelectedSlas([]);
    setSelectedKendalas([]);
    setSearchText('');
    setDateField('auto');

    if (type === 'sisa_open') {
      setDateRange(undefined);
      setSelectedYears([String(summaryMonthBounds.year)]);
      setSelectedMonths([String(summaryMonthBounds.month + 1)]);
      setSelectedStatuses(['OPEN']);
    } else {
      const fromD = new Date(
        summaryBounds.start.getFullYear(),
        summaryBounds.start.getMonth(),
        summaryBounds.start.getDate(),
      );
      const toD = new Date(
        summaryBounds.end.getFullYear(),
        summaryBounds.end.getMonth(),
        summaryBounds.end.getDate(),
      );
      setDateRange(
        summaryBounds.startYMD === summaryBounds.endYMD
          ? { from: fromD, to: undefined }
          : { from: fromD, to: toD },
      );

      if (type === 'ps_today') {
        setCurrentCategory('ALL');
        setSelectedStatuses(['PS']);
      } else if (type === 'ogp_today') {
        setCurrentCategory('ALL');
        setSelectedStatuses(['OGP']);
      } else if (type === 'ps_bucket' || type === 'ogp_bucket') {
        const tabMap: Record<string, OrderCategoryTab> = {
          INDIHOME: 'PSB',
          HSI: 'PSB',
          DATIN: 'ALL',
          TIF: 'ALL',
          ORBIT: 'ORBIT',
          PDA: 'PDA',
          MO: 'MO',
          DO: 'DO',
          LAINNYA: 'ALL',
        };
        setCurrentCategory(tabMap[value || ''] || 'ALL');
        setSelectedStatuses([type === 'ogp_bucket' ? 'OGP' : 'PS']);
      } else if (type === 'open_today') {
        setSelectedStatuses(['OPEN']);
      } else if (type === 'other_today') {
        setSelectedStatuses(['BELUM PI', 'CANCELED']);
      } else {
        setSelectedStatuses([]);
      }
    }

    setActiveCardFilter({ type, value });
    setCurrentPage(1);
  };

  const handleApplySlaBucket = (bucket: string) => {
    setActiveCardFilter(null);
    setFilterAtensiOnly(false);
    setSelectedStatuses([]);
    setSearchText('');
    setSelectedSlas((prev) => (prev.length === 1 && prev[0] === bucket ? [] : [bucket]));
    setCurrentPage(1);
  };

  const handleResetFilters = () => {
    setFilterAtensiOnly(false);
    setActiveCardFilter(null);
    setDateField('auto');
    setSelectedYears([]);
    setSelectedMonths([]);
    setDateRange(undefined);
    if (!isServiceArea) setSelectedSAs([]);
    setSelectedWzs([]);
    setSelectedTims([]);
    setSelectedStatuses([]);
    setSelectedSlas([]);
    setSelectedKendalas([]);
    setSelectedProducts([]);
    setSearchText('');
    setCurrentPage(1);
  };

  const canManageOrder = (o: OrderRecord) => {
    if (isAdmin) return true;
    if (isServiceArea) return getOrderSA(o) === userServiceArea;
    return false;
  };

  // Quick OGP Toggle with Optimistic UI + Automatic Rollback
  const handleQuickToggleOgp = async (order: OrderRecord) => {
    if (!isAdmin) return;
    const sc = order.sc_normalized;
    if (pendingOgpScs[sc]) return;

    const curEff = getEffectiveStatus(order);
    const nextStatusManual = curEff === 'OGP' ? null : 'OGP';
    const payload = { status_manual: nextStatusManual, ps_date_manual: null, updated_by_name: profile?.full_name || 'Admin', updated_by_role: profile?.role || 'admin' };
    const nextOrder: OrderRecord = {
      ...order,
      ...payload,
      updated_at: new Date().toISOString(),
    };
    const histEntry = buildTodayHistoryEntry(nextOrder, lookups, todayRoster);
    const sendHist = !histEntry.unassign ? histEntry : null;

    setPendingOgpScs((prev) => ({ ...prev, [sc]: true }));
    markLocalWrite();
    patchLocalOrder(sc, nextOrder, sendHist);

    try {
      await updateOrderManual(sc, payload, sendHist);
      patchLocalOrder(sc, nextOrder, sendHist, true);
      toast.success(
        nextStatusManual === 'OGP' ? `${sc} ditandai OGP.` : `Status OGP ${sc} dibatalkan.`,
      );
    } catch (err) {
      const prevHist = buildTodayHistoryEntry(order, lookups, todayRoster);
      patchLocalOrder(sc, order, !prevHist.unassign ? prevHist : null);
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui status OGP.');
    } finally {
      setPendingOgpScs((prev) => {
        const copy = { ...prev };
        delete copy[sc];
        return copy;
      });
    }
  };

  // Export Excel (Exact 27-Column Parity with Legacy exportMonitoringOrders)
  const handleExportExcel = () => {
    if (!canDownload) {
      toast.warning('Role viewer hanya memiliki akses lihat tanpa unduh data.');
      return;
    }
    if (filteredOrders.length === 0) {
      toast.info('Tidak ada data order untuk diunduh.');
      return;
    }

    const fmtExport = (iso?: string | null) => {
      if (!iso) return '';
      const d = new Date(iso);
      if (isNaN(d.getTime())) return String(iso);
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    const rows = filteredOrders.map((o, idx) => {
      const stInfo = getEffectiveStatusInfo(o);
      const wos = Array.isArray(o.workorders) ? o.workorders : [];
      const woNums = wos.map((w) => w.wo_number).filter(Boolean).join(', ');
      const teamObj = getOrderTeam(o, lookups, todayRoster);
      const teamName = getOrderTeamName(o, lookups, todayRoster);
      const allTeamTechNames = teamObj
        ? getEffectiveTeamMembersList(teamObj.id, teknisi, lookups, todayRoster).map((m) => m.nama)
        : [];
      const tekNames = [
        ...new Set([
          ...(o.teknisi_nama
            ? String(o.teknisi_nama)
                .split(/[,/|]+/)
                .map((x) => x.trim())
                .filter(Boolean)
            : []),
          ...allTeamTechNames,
        ]),
      ].join(' / ');
      const sla = getSlaPriority(o);
      const memoTxt =
        o.catatan_teknisi ||
        o.engineer_memo_full ||
        o.engineer_memo_short ||
        o.kpro_engineer_memo ||
        o.xpro_memo ||
        o.xpro_comment ||
        '';

      return {
        No: idx + 1,
        SC: o.sc_normalized || '',
        Workorder: woNums,
        'Service Area': getOrderSA(o),
        'STO / Workzone': o.workzone || '',
        ODP: o.odp_display || '',
        'Service No': o.service_no || '',
        Customer: o.customer_name || '',
        Kategori: CAT_LABELS[getOrderCategory(o)] || getOrderCategory(o),
        'Order Type': o.effective_crm_type || o.crm_order_type || '',
        Produk: getOrderProductName(o),
        Paket: o.package_name || '',
        Status: stInfo.status,
        'Sumber Status': stInfo.source,
        'Date Created': fmtExport(o.date_created),
        'Booking / Manja': fmtExport(getEffectiveBookingDate(o)),
        'Status Date': fmtExport(getEffectiveStatusDate(o)),
        'Tanggal PS': stInfo.status === 'PS' ? fmtExport(getEffectivePsDate(o)) : '',
        'Prioritas SLA': sla.bucket || '',
        Tim: teamName || 'Unassigned',
        Teknisi: tekNames,
        'KPRO Error': o.kpro_error_code || '',
        'KPRO Sub-Error': o.kpro_suberror_code || '',
        'Kendala Manual': o.kendala_sub || '',
        'Keterangan Manual': o.keterangan_manual || '',
        'Catatan Kendala': o.detail_kendala_manual || '',
        'Catatan Teknisi / Memo': memoTxt,
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Monitoring Order');
    const filename = `KAWAL_Monitoring_Order_${currentCategory.toLowerCase()}_${getTodayYMD()}.xlsx`;
    XLSX.writeFile(wb, filename);
    toast.success(`Berhasil mengunduh ${filename}`);
  };

  const activeEditOrder = useMemo(
    () => (editOrderSc ? orders.find((o) => o.sc_normalized === editOrderSc) || null : null),
    [editOrderSc, orders],
  );

  const renderSlaCell = (o: OrderRecord) => {
    const effSt = getEffectiveStatus(o);
    const isDone = effSt === 'PS' || effSt === 'CANCELED';
    const { bucket, diffDays } = getSlaPriority(o);
    if (!bucket) return <span className="text-muted-foreground">-</span>;
    if (isDone) {
      const elapsed = Math.max(0, Math.floor(parseFloat(String(o.sla_elapsed_hours || 0))));
      return (
        <div>
          <div className="text-muted-foreground font-medium tabular-nums">{elapsed}j</div>
          <div className="text-[10px] text-muted-foreground/75">Selesai</div>
        </div>
      );
    }
    const styles: Record<string, string> = {
      'LATE > 3 Hari': 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35 font-bold',
      'LATE > 2 Hari': 'bg-lighterror text-error border-error/35 font-bold',
      'LATE > 1 Hari': 'bg-lightwarning text-warningemphasis dark:text-warning border-warning/35 font-semibold',
      'ORDER HI': 'bg-lightprimary text-primary border-primary/35 font-semibold',
      'ORDER H+': 'bg-lightinfo text-info border-info/35 font-semibold',
    };
    const subTxt =
      diffDays > 0
        ? `Telat ${diffDays} hari`
        : diffDays === 0
          ? 'Target Hari Ini'
          : `Jadwal H+${Math.abs(diffDays)}`;
    return (
      <div>
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] border whitespace-nowrap ${styles[bucket] || ''}`}
        >
          {bucket}
        </span>
        <div className="text-[10px] text-muted-foreground mt-0.5 tabular-nums">{subTxt}</div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <WelcomeHeroCard
        phrases={[
          `Selamat datang kembali, ${profile?.full_name || 'User'}`,
          'Selamat datang di Dashboard KAWAL',
        ]}
        subtitle="Monitoring Order • Kendali Aktivasi & Analisa Lapangan"
        metrics={[
          {
            value: computedMetrics.summaryStats.psTotalAll,
            label: `PS • ${computedMetrics.summaryStats.dateLabel}`,
            accent: 'success',
          },
          {
            value: computedMetrics.summaryStats.prognosaAll,
            label: `Prognosa PS (+${computedMetrics.summaryStats.ogpTotalAll} OGP)`,
            accent: 'primary',
          },
        ]}
      />

      {dataError && (
        <CardBox className="p-4 border-error/40 bg-lighterror text-error text-xs flex flex-row flex-wrap items-center justify-between gap-3">
          <span>Gagal memuat data Supabase: {dataError}</span>
          <Button type="button" size="sm" variant="outlineerror" onClick={() => void reloadDashboard(false)}>
            Coba Lagi
          </Button>
        </CardBox>
      )}

      {/* 4 Interactive Summary Stat Cards */}
      <MonitoringSummaryCards
        stats={computedMetrics.summaryStats}
        currentCategory={currentCategory}
        activeCardFilter={activeCardFilter}
        psCardMode={psCardMode}
        selectedSAs={effectiveSAs}
        onSetPsCardMode={setPsCardMode}
        onApplyCardFilter={handleApplyCardFilter}
      />

      {/* Main Data Card: Header (Daftar Order + Last Update) + Tabs + Filters + Table */}
      <CardBox className="p-0 overflow-hidden">
        {/* Card Header: Primary Title (Left) + Last Update Metadata Badges (Right) */}
        <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <h3 className="card-title">Daftar Order</h3>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Last Update
            </span>
            <Badge variant="lightPrimary" className="font-mono text-[11px] font-medium tabular-nums">
              BIMA: {fmtShortDate(lastSourceDates.BIMA)}
            </Badge>
            <Badge variant="lightSuccess" className="font-mono text-[11px] font-medium tabular-nums">
              KPRO: {fmtShortDate(lastSourceDates.KPRO)}
            </Badge>
            <Badge variant="lightSecondary" className="font-mono text-[11px] font-medium tabular-nums">
              XPRO: {fmtShortDate(lastSourceDates.XPRO)}
            </Badge>
          </div>
        </div>

        <div className="px-5 py-4 space-y-3.5 border-b border-border">
          {/* 7 Transaction Category Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border">
            <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-xl bg-muted border border-border">
              {CATEGORY_TABS.map((t) => {
                const isAct = currentCategory === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setActiveCardFilter(null);
                      setCurrentCategory(t.key);
                      setCurrentPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs transition-all ${
                      isAct
                        ? 'bg-primary text-white font-semibold shadow-xs'
                        : 'text-muted-foreground hover:text-primary font-medium'
                    }`}
                  >
                    {t.label}{' '}
                    <span
                      className={`ml-1 text-[10.5px] font-mono ${
                        isAct
                          ? 'opacity-90'
                          : t.key === 'LAINNYA'
                            ? 'text-warning font-bold'
                            : 'opacity-75'
                      }`}
                    >
                      {computedMetrics.tabCounts[t.key]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filter Row 1: Date Axis, Year, Month, Date Range, Reset */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <Select
              value={dateField}
              onValueChange={(v) => {
                setDateField(v as DateFieldMode);
                setActiveCardFilter(null);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="w-full h-[38px] text-xs">
                <SelectValue placeholder="Acuan Tanggal" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Tgl: Otomatis</SelectItem>
                <SelectItem value="ps_date">Tanggal PS</SelectItem>
                <SelectItem value="status_date">Status Date</SelectItem>
                <SelectItem value="date_created">Date Created</SelectItem>
                <SelectItem value="booking_date">Booking / Manja</SelectItem>
                <SelectItem value="any">Semua Tanggal</SelectItem>
              </SelectContent>
            </Select>

            <MultiSelectCombobox
              options={yearOptions}
              selected={selectedYears}
              onChange={(v) => {
                setSelectedYears(v);
                setActiveCardFilter(null);
                setCurrentPage(1);
              }}
              placeholder="Tahun"
            />

            <MultiSelectCombobox
              options={monthOptions}
              selected={selectedMonths}
              onChange={(v) => {
                setSelectedMonths(v);
                setActiveCardFilter(null);
                setCurrentPage(1);
              }}
              placeholder="Bulan"
            />

            <DateRangePicker
              value={dateRange}
              onChange={(v) => {
                setDateRange(v);
                setActiveCardFilter(null);
                setCurrentPage(1);
              }}
            />

            {(() => {
              const activeFilterCount =
                (dateField !== 'auto' ? 1 : 0) +
                (dateRange?.from ? 1 : 0) +
                (!isServiceArea && selectedSAs.length > 0 ? 1 : 0) +
                (selectedWzs.length > 0 ? 1 : 0) +
                (selectedTims.length > 0 ? 1 : 0) +
                (selectedStatuses.length > 0 ? 1 : 0) +
                (selectedSlas.length > 0 ? 1 : 0) +
                (selectedKendalas.length > 0 ? 1 : 0) +
                (selectedProducts.length > 0 ? 1 : 0) +
                (searchText.trim() ? 1 : 0) +
                (filterAtensiOnly ? 1 : 0) +
                (activeCardFilter ? 1 : 0);
              return (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleResetFilters}
                  className={`h-[38px] text-xs gap-1.5 transition-colors ${
                    activeFilterCount > 0
                      ? 'border-primary/45 bg-lightprimary/65 text-primary hover:bg-primary hover:text-white'
                      : 'border-input text-foreground hover:bg-lightprimary hover:text-primary hover:border-primary/40'
                  }`}
                >
                  <FilterX className="h-3.5 w-3.5" />
                  <span>Reset Filter</span>
                  {activeFilterCount > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-primary text-white text-[10px] font-bold tabular-nums leading-tight">
                      {activeFilterCount}
                    </span>
                  )}
                </Button>
              );
            })()}
          </div>

          {/* Filter Row 2: SA, Workzone, Tim, Status, SLA, Sub-Kendala, Produk */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
            <MultiSelectCombobox
              options={saOptions}
              selected={effectiveSAs}
              disabled={isServiceArea}
              onChange={(v) => {
                setSelectedSAs(v);
                setSelectedWzs([]);
                setCurrentPage(1);
              }}
              placeholder="Service Area"
            />
            <MultiSelectCombobox
              options={wzOptions}
              selected={selectedWzs}
              onChange={(v) => {
                setSelectedWzs(v);
                setCurrentPage(1);
              }}
              placeholder="Workzone"
            />
            <MultiSelectCombobox
              options={timOptions}
              selected={selectedTims}
              onChange={(v) => {
                setSelectedTims(v);
                setActiveCardFilter(null);
                setCurrentPage(1);
              }}
              placeholder="Tim"
            />
            <MultiSelectCombobox
              options={statusOptions}
              selected={selectedStatuses}
              onChange={(v) => {
                setSelectedStatuses(v);
                setActiveCardFilter(null);
                setCurrentPage(1);
              }}
              placeholder="Status"
            />
            <MultiSelectCombobox
              options={slaOptions}
              selected={selectedSlas}
              onChange={(v) => {
                setSelectedSlas(v);
                setActiveCardFilter(null);
                setCurrentPage(1);
              }}
              placeholder="SLA"
            />
            <MultiSelectCombobox
              options={kendalaOptions}
              selected={selectedKendalas}
              onChange={(v) => {
                setSelectedKendalas(v);
                setActiveCardFilter(null);
                setCurrentPage(1);
              }}
              placeholder="Sub-Kendala"
            />
            <MultiSelectCombobox
              options={productOptions}
              selected={selectedProducts}
              onChange={(v) => {
                setSelectedProducts(v);
                setCurrentPage(1);
              }}
              placeholder="Produk"
            />
          </div>

          {/* Quick Filters Bar: Belum WORKFAIL + Active Card Pill + SLA Buckets */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveCardFilter(null);
                  setFilterAtensiOnly((p) => !p);
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg border font-semibold text-[11.5px] inline-flex items-center gap-1.5 transition-all ${
                  filterAtensiOnly
                    ? 'bg-error border-error text-white shadow-xs'
                    : 'bg-lighterror border-error/35 text-error hover:bg-error hover:text-white'
                }`}
              >
                <TriangleAlert className="h-3.5 w-3.5" />
                <span>
                  Belum WORKFAIL{' '}
                  <strong className="font-mono ml-1">{computedMetrics.atensiCount}</strong>
                </span>
              </button>

              {activeCardFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveCardFilter(null);
                    setSelectedStatuses([]);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-lightprimary text-primary font-semibold text-[11.5px] inline-flex items-center gap-1.5 hover:bg-primary hover:text-white transition-colors"
                >
                  <span>{getCardFilterDisplayLabel(activeCardFilter)}</span>
                  <X className="h-3 w-3" />
                </button>
              )}

              {smartAxisLabel && (
                <Badge variant="gray" className="text-[10.5px] font-semibold">
                  {smartAxisLabel}
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              {[
                { key: 'LATE > 3 Hari', short: '>3H', cls: 'bg-rose-500/12 text-rose-500 border-rose-500/25 hover:bg-rose-500 hover:text-white' },
                { key: 'LATE > 2 Hari', short: '>2H', cls: 'bg-lighterror text-error border-error/30 hover:bg-error hover:text-white' },
                { key: 'LATE > 1 Hari', short: '>1H', cls: 'bg-lightwarning text-warningemphasis dark:text-warning border-warning/30 hover:bg-warning hover:text-[#2b1d00]' },
                { key: 'ORDER HI', short: 'HI', cls: 'bg-lightprimary text-primary border-primary/25 hover:bg-primary hover:text-white' },
                { key: 'ORDER H+', short: 'H+', cls: 'bg-muted text-muted-foreground border-border hover:text-primary' },
              ].map((b) => {
                const isSel = selectedSlas.length === 1 && selectedSlas[0] === b.key;
                return (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => handleApplySlaBucket(b.key)}
                    className={`px-2.5 py-1 rounded-full border transition-colors tabular-nums ${b.cls} ${
                      isSel ? 'ring-2 ring-primary' : ''
                    }`}
                  >
                    {b.short}: <b>{computedMetrics.slaCounts[b.key] || 0}</b>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Table Action Bar: Filtered Count + Search + Export Excel */}
        <div className="px-5 py-3 border-b border-border bg-muted/20 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground tabular-nums">
            <strong className="font-semibold text-foreground">{filteredOrders.length}</strong> order
          </span>
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-none sm:w-72">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
              <Input
                ref={searchInputRef}
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Cari SC, WO, Tim, ODP..."
                className="h-[38px] pl-8 pr-9 text-xs"
              />
              {searchText ? (
                <button
                  type="button"
                  aria-label="Hapus pencarian"
                  onClick={() => {
                    setSearchText('');
                    setCurrentPage(1);
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-error"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : (
                <kbd className="hidden sm:inline-block absolute right-2.5 top-2 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground bg-muted border border-border rounded pointer-events-none">
                  /
                </kbd>
              )}
            </div>
            {(isAdmin || isHelpdesk) && (
              <Button
                type="button"
                onClick={() => setManualScOpen(true)}
                className="h-[38px] text-xs gap-1.5 shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>Tambah SC</span>
              </Button>
            )}
            {canDownload && (
              <Button
                type="button"
                variant="outline"
                onClick={handleExportExcel}
                className="h-[38px] text-xs gap-1.5 border-input text-foreground hover:bg-lightsuccess hover:text-successemphasis hover:border-success/40 shrink-0"
              >
                <FileSpreadsheet className="h-4 w-4 text-success" />
                <span>Unduh Excel</span>
              </Button>
            )}
          </div>
        </div>

        {/* 12-Column Sticky Table */}
        <div className="overflow-auto max-h-[74vh]">
          <table className="kawal-order-table w-full text-left text-xs">
            <thead>
              <tr className="text-muted-foreground font-bold text-[11px] uppercase tracking-wider">
                <th className="kawal-sticky kawal-sticky-1 py-3.5 px-2 text-center">No</th>
                <th className="kawal-sticky kawal-sticky-2 py-3.5 px-3.5">SC &amp; Workorder</th>
                <th className="kawal-sticky kawal-sticky-3 py-3.5 px-3.5">Service Area / STO</th>
                <th className="kawal-sticky kawal-sticky-4 py-3.5 px-3.5">ODP</th>
                <th className="py-3.5 px-3.5">Service No.</th>
                <th className="py-3.5 px-3.5">Status</th>
                <th className="py-3.5 px-3.5 min-w-[155px]">Product &amp; Package</th>
                <th className="py-3.5 px-3.5 min-w-[145px]">Created / Booking</th>
                <th className="py-3.5 px-3.5 min-w-[125px]">Prioritas SLA</th>
                <th className="py-3.5 px-3.5 min-w-[175px]">Tim / Teknisi</th>
                <th className="py-3.5 px-3.5 min-w-[215px]">Kendala &amp; Keterangan</th>
                <th className="py-3.5 px-3.5 text-center w-20">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {isLoadingData && orders.length === 0 ? (
                Array.from({ length: 6 }).map((_, rIdx) => (
                  <tr key={rIdx}>
                    {Array.from({ length: 12 }).map((__, cIdx) => (
                      <td key={cIdx} className="py-3.5 px-3">
                        <Skeleton className="h-3.5 w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : pageSlice.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-14 px-4 text-center">
                    <div className="text-sm font-semibold text-foreground">
                      Tidak ada order yang sesuai
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      Ubah periode, kategori transaksi, atau klik Reset Filter untuk melihat seluruh
                      order.
                    </div>
                  </td>
                </tr>
              ) : (
                pageSlice.map((o, idx) => {
                  const sc = o.sc_normalized;
                  const wos = Array.isArray(o.workorders)
                    ? [...o.workorders].sort(compareWoAsc)
                    : [];
                  const isWoExpanded = Boolean(expandedWoScs[sc]);
                  const stInfo = getEffectiveStatusInfo(o);
                  const effStDate = getEffectiveStatusDate(o);
                  const effBkDate = getEffectiveBookingDate(o);
                  const bkFromManja = isHsiOrder(o) && Boolean(o.booking_date_xpro);
                  const showAtensi = needsWorkfailAttention(o);

                  const teamObj = getOrderTeam(o, lookups, todayRoster);
                  const teamName = getOrderTeamName(o, lookups, todayRoster);
                  const teamRoster = teamObj ? lookups.todayRosterStatusMap.get(teamObj.id) : null;
                  const rosterDotColor =
                    teamRoster?.code === 'FULL'
                      ? '#13deb9'
                      : teamRoster?.code === 'SOLO'
                        ? '#ffae1f'
                        : teamRoster?.code === 'ABSEN'
                          ? '#fa896b'
                          : '#94a3b8';

                  const allTeamTechNames = teamObj
                    ? getEffectiveTeamMembersList(teamObj.id, teknisi, lookups, todayRoster).map(
                        (m) => m.nama,
                      )
                    : [];
                  const displayedTechNames = [
                    ...new Set([
                      ...(o.teknisi_nama
                        ? String(o.teknisi_nama)
                            .split(/[,/|]+/)
                            .map((x) => x.trim())
                            .filter(Boolean)
                        : []),
                      ...allTeamTechNames,
                    ]),
                  ];

                  const pName = getOrderProductName(o);
                  const previewMemo =
                    o.catatan_teknisi ||
                    o.engineer_memo_short ||
                    o.engineer_memo_full ||
                    o.kpro_engineer_memo ||
                    o.xpro_memo ||
                    o.xpro_comment ||
                    '';
                  const canEditRow = canManageOrder(o);
                  const isOgpBusy = Boolean(pendingOgpScs[sc]);
                  const rowTicket = ticketsBySc.get(sc) || null;
                  const rowTicketStage = rowTicket
                    ? getWorkflowStageMeta(rowTicket.workflow_stage)
                    : null;
                  const rowHasBell = unreadTicketScSet.has(sc);
                  const rowIsHdTicket = Boolean(
                    rowTicket &&
                      (isAdmin || isHelpdesk) &&
                      (rowTicket.ticket_type === 'AKTIVASI' ||
                        rowTicket.workflow_stage === 'REQ_AKTIVASI' ||
                        rowTicket.workflow_stage === 'HD_IN_PROGRESS' ||
                        rowTicket.workflow_stage === 'PS_COMPLETED'),
                  );

                  return (
                    <tr key={sc} className="align-top hover:bg-lightprimary/45 transition-colors">
                      <td className="kawal-sticky kawal-sticky-1 py-3 px-2 text-center text-muted-foreground font-mono tabular-nums">
                        {startIdx + idx + 1}
                      </td>

                      <td className="kawal-sticky kawal-sticky-2 py-3 px-3.5 break-words">
                        <div className="flex items-center gap-1.5">
                          {rowHasBell && (
                            <button
                              type="button"
                              title={
                                rowTicket
                                  ? `${rowTicket.ticket_no} • ${rowTicketStage?.label || 'Notifikasi'}`
                                  : 'Notifikasi aktif'
                              }
                              onClick={() => {
                                if (rowIsHdTicket && rowTicket) {
                                  navigate(`/helpdesk?ticket=${encodeURIComponent(rowTicket.id)}`);
                                } else {
                                  setEditOrderSc(sc);
                                }
                              }}
                              className="inline-flex items-center justify-center text-error hover:scale-110 transition-transform shrink-0"
                            >
                              <Icon icon="line-md:bell-alert-loop" width={15} height={15} />
                            </button>
                          )}
                          <span className="font-mono font-semibold text-foreground">{sc}</span>
                        </div>
                        {o.secondary_ref && (
                          <div className="text-[10px] font-mono text-warningemphasis dark:text-warning bg-lightwarning px-1.5 py-0.5 rounded inline-block mt-1">
                            Ref: {o.secondary_ref}
                          </div>
                        )}
                        {wos.length > 1 ? (
                          <div className="mt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedWoScs((p) => ({ ...p, [sc]: !p[sc] }))
                              }
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-lightprimary text-primary text-[10px] font-semibold"
                            >
                              <ChevronDown
                                className={`h-3 w-3 transition-transform ${isWoExpanded ? 'rotate-180' : ''}`}
                              />
                              <span>{wos.length} Workorders</span>
                            </button>
                            {isWoExpanded && (
                              <div className="mt-1.5 space-y-1 pl-2 border-l-2 border-border">
                                {wos.map((w) => {
                                  const desc = getCleanWoDescription(w.description);
                                  return (
                                    <div key={w.wo_number} className="text-[11px] flex flex-wrap items-center gap-1">
                                      <span className="font-mono font-medium text-foreground">
                                        {w.wo_number}
                                      </span>
                                      {desc && <span className="text-muted-foreground">• {desc}</span>}
                                      <WoStatusPill rawStatus={getWoDisplayStatus(w, o, wos.length)} />
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ) : (
                          wos[0] && (
                            <div className="mt-0.5 text-[11px] flex flex-wrap items-center gap-1">
                              <span className="font-mono font-medium text-foreground">
                                {wos[0].wo_number}
                              </span>
                              {getCleanWoDescription(wos[0].description) && (
                                <span className="text-muted-foreground">
                                  • {getCleanWoDescription(wos[0].description)}
                                </span>
                              )}
                              <WoStatusPill rawStatus={getWoDisplayStatus(wos[0], o, 1)} />
                            </div>
                          )
                        )}
                      </td>

                      <td className="kawal-sticky kawal-sticky-3 py-3 px-3.5">
                        <div className="font-semibold text-foreground">{getOrderSA(o)}</div>
                        <div className="text-[10.5px] font-mono text-muted-foreground mt-0.5">
                          {o.workzone || '-'}
                        </div>
                      </td>

                      <td className="kawal-sticky kawal-sticky-4 py-3 px-3.5 font-mono text-[11px] text-foreground break-all">
                        {o.odp_display || <span className="text-muted-foreground/50">-</span>}
                      </td>

                      <td className="py-3 px-3.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {o.service_no || '-'}
                      </td>

                      <td className="py-3 px-3.5">
                        <div className="flex items-center flex-wrap gap-1">
                          <StatusBadge status={stInfo.status} />
                          {stInfo.source !== 'BIMA' && (
                            <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-muted border border-border text-muted-foreground">
                              {stInfo.source}
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground font-mono mt-1 tabular-nums">
                          {stInfo.status === 'PS' && getEffectivePsDate(o)
                            ? `PS: ${fmtShortDate(getEffectivePsDate(o))}`
                            : effStDate
                              ? `St: ${fmtShortDate(effStDate)}`
                              : ''}
                        </div>
                        {rowTicket && rowTicketStage && (
                          <button
                            type="button"
                            onClick={() => {
                              if (rowIsHdTicket) {
                                navigate(`/helpdesk?ticket=${encodeURIComponent(rowTicket.id)}`);
                              } else {
                                setEditOrderSc(sc);
                              }
                            }}
                            title={`${rowTicket.ticket_no} • ${rowTicketStage.label}`}
                            className="mt-1 inline-flex items-center gap-1"
                          >
                            <Badge
                              variant={rowTicketStage.badgeVariant}
                              className="text-[9px] font-bold px-1.5 py-0 cursor-pointer hover:opacity-90"
                            >
                              {rowTicketStage.shortLabel}
                              {rowTicket.picked_by_hd_name &&
                              rowTicket.workflow_stage === 'HD_IN_PROGRESS'
                                ? ` • ${rowTicket.picked_by_hd_name.split(' ')[0]}`
                                : ''}
                            </Badge>
                          </button>
                        )}
                      </td>

                      <td className="py-3 px-3.5">
                        {pName.toUpperCase() === 'ORBIT' ? (
                          <Badge variant="lightInfo" className="text-[10px] font-bold mb-0.5">
                            ORBIT
                          </Badge>
                        ) : (
                          <div className="font-semibold text-foreground">{pName || '-'}</div>
                        )}
                        <div
                          className="text-[11px] text-muted-foreground truncate max-w-[160px]"
                          title={o.package_name || ''}
                        >
                          {o.package_name || '-'}
                        </div>
                      </td>

                      <td className="py-3 px-3.5 text-[11px] tabular-nums whitespace-nowrap">
                        <div className="text-muted-foreground">
                          Cr: <span className="text-foreground">{fmtShortDate(o.date_created)}</span>
                        </div>
                        <div className="text-muted-foreground mt-0.5">
                          Bk: <span className="text-primary font-medium">{fmtShortDate(effBkDate)}</span>
                          {bkFromManja && (
                            <span className="ml-1 px-1 rounded bg-lightsecondary text-secondary text-[8.5px] font-bold">
                              MANJA
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3.5">{renderSlaCell(o)}</td>

                      <td className="py-3 px-3.5">
                        {teamName ? (
                          <>
                            <div className="font-bold text-foreground flex items-center gap-1.5">
                              {teamObj && (
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: rosterDotColor }}
                                  title={teamRoster?.label || ''}
                                />
                              )}
                              <span>{teamName}</span>
                            </div>
                            {displayedTechNames.length > 0 && (
                              <div className="text-[10.5px] text-muted-foreground mt-0.5 whitespace-normal">
                                {displayedTechNames.join(' / ')}
                              </div>
                            )}
                          </>
                        ) : o.teknisi_nama ? (
                          <div className="font-medium text-foreground">{o.teknisi_nama}</div>
                        ) : (
                          <span className="text-muted-foreground/60">Unassigned</span>
                        )}
                      </td>

                      <td className="py-3 px-3.5 space-y-1">
                        {showAtensi && (
                          <div>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-lighterror text-error border border-error/35">
                              <TriangleAlert className="h-3 w-3" />
                              Belum WORKFAIL
                            </span>
                          </div>
                        )}
                        {(o.kpro_error_code || o.kpro_suberror_code) && (
                          <div>
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-lightprimary text-primary">
                              KPRO: {o.kpro_error_code || '-'} / {o.kpro_suberror_code || '-'}
                            </span>
                          </div>
                        )}
                        {!o.kpro_suberror_code && o.xpro_suberror && (
                          <div>
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-lightsecondary text-secondary">
                              XPRO: {o.xpro_suberror}
                            </span>
                          </div>
                        )}
                        {o.kendala_sub && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-lightwarning text-warningemphasis dark:text-warning">
                              {o.kendala_sub}
                            </span>
                            <span className="text-[9.5px] text-muted-foreground">
                              {getKendalaCategory(o.kendala_sub) || o.kendala_kategori || ''}
                            </span>
                          </div>
                        )}
                        {o.keterangan_manual && (
                          <div className="text-foreground font-medium">{o.keterangan_manual}</div>
                        )}
                        {o.detail_kendala_manual && (
                          <div className="text-[11px] text-error">{o.detail_kendala_manual}</div>
                        )}
                        {previewMemo && (
                          <div
                            className="text-[10.5px] text-muted-foreground flex items-center gap-1 truncate max-w-[205px]"
                            title={previewMemo}
                          >
                            <StickyNote className="h-3 w-3 text-primary shrink-0" />
                            <span className="truncate">{previewMemo}</span>
                          </div>
                        )}
                        {!showAtensi &&
                          !o.kpro_error_code &&
                          !o.kpro_suberror_code &&
                          !o.xpro_suberror &&
                          !o.kendala_sub &&
                          !o.keterangan_manual &&
                          !o.detail_kendala_manual &&
                          !previewMemo && <span className="text-muted-foreground/45">-</span>}
                      </td>

                      <td className="py-3 px-3.5 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          {isAdmin && (stInfo.status === 'OPEN' || stInfo.status === 'OGP') && (
                            <button
                              type="button"
                              disabled={isOgpBusy}
                              onClick={() => void handleQuickToggleOgp(o)}
                              title={
                                isOgpBusy
                                  ? 'Menyimpan...'
                                  : stInfo.status === 'OGP'
                                    ? 'Batalkan OGP'
                                    : 'Tandai OGP'
                              }
                              className={`w-7 h-7 rounded-lg border inline-flex items-center justify-center transition-colors ${
                                isOgpBusy
                                  ? 'border-secondary/60 bg-lightsecondary text-secondary opacity-70 cursor-not-allowed'
                                  : stInfo.status === 'OGP'
                                    ? 'border-secondary bg-secondary text-white'
                                    : 'border-border bg-muted text-muted-foreground hover:bg-secondary hover:border-secondary hover:text-white'
                              }`}
                            >
                              {isOgpBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Zap className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditOrderSc(sc)}
                            title={canEditRow ? 'Edit & Detail Order' : 'Lihat Detail Order'}
                            className="w-7 h-7 rounded-lg border border-border bg-muted text-muted-foreground hover:bg-primary hover:border-primary hover:text-white inline-flex items-center justify-center transition-colors"
                          >
                            {canEditRow ? (
                              <Pencil className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-5 py-3.5 bg-muted/40 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="font-medium tabular-nums">
            Menampilkan {pageSlice.length} dari {filteredOrders.length} order
          </span>
          <div className="inline-flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="h-8 px-2.5 text-xs gap-1"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Prev</span>
            </Button>
            <span className="px-2.5 font-mono font-bold text-foreground tabular-nums">
              {safePage} / {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 px-2.5 text-xs gap-1"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardBox>

      {/* Slide-over Detail & Manual Update Drawer */}
      <OrderEditDrawer
        order={activeEditOrder}
        open={Boolean(activeEditOrder)}
        onOpenChange={(open) => {
          if (!open) setEditOrderSc(null);
        }}
      />
      <ManualOrderDialog open={manualScOpen} onOpenChange={setManualScOpen} />
    </div>
  );
};

export default MonitoringOrderPage;
