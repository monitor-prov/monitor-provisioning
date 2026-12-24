import { Clock, Copy, Layers, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { CAT_LABELS, MONTH_NAMES } from 'src/lib/kawal-logic';
import type { OrderCategoryTab, PsBucket } from 'src/types/kawal';

export type ActiveCardFilter =
  | null
  | {
      type:
        | 'total_today'
        | 'open_today'
        | 'other_today'
        | 'sisa_open'
        | 'ps_today'
        | 'ogp_today'
        | 'ps_bucket'
        | 'ogp_bucket'
        | 'kendala_today'
        | 'kendala_sub_today'
        | 'ta_status';
      value?: string | null;
      teamKey?: string;
      start?: number | null;
      end?: number | null;
      periodLabel?: string;
    };

export interface MonitoringSummaryStats {
  dateLabel: string;
  monthYearLabel: string;
  totalToday: number;
  openToday: number;
  otherToday: number;
  totalMonthOrders: number;
  sisaOpenMonth: number;
  sisaOpenHI: number;
  sisaOpenLate: number;
  psBuckets: Record<PsBucket, number>;
  ogpBuckets: Record<PsBucket, number>;
  psTotalAll: number;
  ogpTotalAll: number;
  prognosaAll: number;
  kendalaHariIni: number;
  sortedSubs: [string, number][];
}

interface MonitoringSummaryCardsProps {
  stats: MonitoringSummaryStats;
  currentCategory: OrderCategoryTab;
  activeCardFilter: ActiveCardFilter;
  psCardMode: 'aktual' | 'prognosa';
  selectedSAs: string[];
  onSetPsCardMode: (mode: 'aktual' | 'prognosa') => void;
  onApplyCardFilter: (type: NonNullable<ActiveCardFilter>['type'], value?: string | null) => void;
}

const BUCKET_ITEMS: { code: PsBucket; label: string }[] = [
  { code: 'INDIHOME', label: 'IndiHome' },
  { code: 'HSI', label: 'HSI' },
  { code: 'DATIN', label: 'DATIN' },
  { code: 'TIF', label: 'TIF' },
  { code: 'ORBIT', label: 'Orbit' },
  { code: 'PDA', label: 'PDA' },
  { code: 'MO', label: 'Modif' },
  { code: 'DO', label: 'DO' },
  { code: 'LAINNYA', label: 'Lainnya' },
];

const MonitoringSummaryCards = ({
  stats,
  currentCategory,
  activeCardFilter,
  psCardMode,
  selectedSAs,
  onSetPsCardMode,
  onApplyCardFilter,
}: MonitoringSummaryCardsProps) => {
  const activeCatName = CAT_LABELS[currentCategory] || currentCategory;
  const psPct = stats.prognosaAll > 0 ? (stats.psTotalAll / stats.prognosaAll) * 100 : 0;
  const ogpPct = stats.prognosaAll > 0 ? (stats.ogpTotalAll / stats.prognosaAll) * 100 : 0;

  const handleCopyPrognosa = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const areaLabel = selectedSAs.length > 0 ? selectedSAs.join(', ') : 'All SA';
    const lines = [
      `*Prognosa PS (${stats.dateLabel}) — ${areaLabel}*`,
      `Total Prognosa: *${stats.prognosaAll}* (PS: ${stats.psTotalAll} | OGP: +${stats.ogpTotalAll})`,
      '',
    ];
    BUCKET_ITEMS.forEach(({ code, label }) => {
      const ps = stats.psBuckets[code] || 0;
      const ogp = stats.ogpBuckets[code] || 0;
      if (ps > 0 || ogp > 0) {
        lines.push(`• ${label}: ${ps + ogp} (PS ${ps}${ogp > 0 ? ` + OGP ${ogp}` : ''})`);
      }
    });
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Ringkasan prognosa disalin ke clipboard.');
    } catch {
      toast.info('Gagal menyalin otomatis. Izinkan akses clipboard di browser.');
    }
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-5">
      {/* CARD 1: TOTAL HARI INI */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onApplyCardFilter('total_today')}
        onKeyDown={(e) => e.key === 'Enter' && onApplyCardFilter('total_today')}
        className={`ta-top-card sm:col-span-1 lg:col-span-6 xl:col-span-2 bg-lightprimary p-5 flex flex-col justify-between cursor-pointer ${
          activeCardFilter?.type === 'total_today' ? 'ring-2 ring-primary' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Total • {stats.dateLabel}
            </div>
            <div className="text-[30px] font-extrabold text-primary tabular-nums leading-tight mt-1.5">
              {stats.totalToday}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <Layers className="h-4 w-4" />
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-primary/15 flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onApplyCardFilter('open_today');
            }}
            className={`px-2 py-0.5 rounded-md transition-colors tabular-nums ${
              activeCardFilter?.type === 'open_today'
                ? 'bg-primary text-white'
                : 'bg-card/85 text-primary hover:bg-primary hover:text-white'
            }`}
          >
            Open <b>{stats.openToday}</b>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onApplyCardFilter('other_today');
            }}
            className={`px-2 py-0.5 rounded-md transition-colors tabular-nums ${
              activeCardFilter?.type === 'other_today'
                ? 'bg-primary text-white'
                : 'bg-card/65 text-muted-foreground hover:text-foreground'
            }`}
          >
            PI/Btl <b>{stats.otherToday}</b>
          </button>
        </div>
        <div className="text-[11px] text-muted-foreground mt-2 tabular-nums truncate">
          Bln ini: {stats.totalMonthOrders} ({activeCatName})
        </div>
      </div>

      {/* CARD 2: SISA OPEN BULAN */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onApplyCardFilter('sisa_open')}
        onKeyDown={(e) => e.key === 'Enter' && onApplyCardFilter('sisa_open')}
        className={`ta-top-card sm:col-span-1 lg:col-span-6 xl:col-span-2 bg-lighterror p-5 flex flex-col justify-between cursor-pointer ${
          activeCardFilter?.type === 'sisa_open' ? 'ring-2 ring-error' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-error">Sisa Open</div>
            <div className="text-[30px] font-extrabold text-error tabular-nums leading-tight mt-1.5">
              {stats.sisaOpenMonth}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-error/15 text-error flex items-center justify-center shrink-0">
            <Clock className="h-4 w-4" />
          </div>
        </div>
        <div className="text-[11px] font-semibold text-foreground mt-4 pt-3 border-t border-error/15 tabular-nums flex items-center justify-between">
          <span>
            HI <b className="text-primary">{stats.sisaOpenHI}</b>
          </span>
          <span>
            Late <b className="text-error">{stats.sisaOpenLate}</b>
          </span>
        </div>
        <div className="text-[11px] text-muted-foreground mt-2 truncate">
          {activeCatName} • {stats.monthYearLabel}
        </div>
      </div>

      {/* CARD 3: PS & PROGNOSA (9 BUCKET MINI-TILES) */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onApplyCardFilter('ps_today')}
        onKeyDown={(e) => e.key === 'Enter' && onApplyCardFilter('ps_today')}
        className={`ta-top-card sm:col-span-2 lg:col-span-7 xl:col-span-5 bg-lightsuccess p-5 flex flex-col justify-between cursor-pointer ${
          activeCardFilter?.type === 'ps_today' ? 'ring-2 ring-success' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-successemphasis dark:text-success">
              PS &amp; Prognosa • {stats.dateLabel}
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 mt-1">
              <span className="text-[30px] font-extrabold text-successemphasis dark:text-success tabular-nums leading-tight">
                {stats.psTotalAll}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onApplyCardFilter('ogp_today');
                }}
                title="OGP hari ini"
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold transition-colors tabular-nums ${
                  activeCardFilter?.type === 'ogp_today'
                    ? 'bg-secondary text-white'
                    : 'bg-secondary/20 text-secondaryemphasis dark:text-secondary hover:bg-secondary hover:text-white'
                }`}
              >
                +{stats.ogpTotalAll} OGP
              </button>
              <span className="text-[11.5px] font-semibold text-muted-foreground tabular-nums">
                Prognosa <b className="text-foreground">{stats.prognosaAll}</b>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
            <div className="inline-flex p-0.5 rounded-lg bg-card/85 border border-success/25 text-[10.5px] font-bold">
              <button
                type="button"
                onClick={() => onSetPsCardMode('aktual')}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  psCardMode === 'aktual'
                    ? 'bg-success text-[#0b2e28]'
                    : 'text-muted-foreground hover:text-success'
                }`}
              >
                Aktual
              </button>
              <button
                type="button"
                onClick={() => onSetPsCardMode('prognosa')}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  psCardMode === 'prognosa'
                    ? 'bg-secondary text-[#082436]'
                    : 'text-muted-foreground hover:text-secondary'
                }`}
              >
                Prognosa
              </button>
            </div>
            <button
              type="button"
              onClick={handleCopyPrognosa}
              aria-label="Salin ringkasan prognosa"
              title="Salin ringkasan prognosa"
              className="w-8 h-8 rounded-lg border border-success/25 bg-card/85 text-muted-foreground hover:text-success flex items-center justify-center transition-colors"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Dual progress bar PS + OGP */}
        <div className="mt-2.5 h-1.5 w-full rounded-full bg-card/75 overflow-hidden flex">
          <div
            className="h-full bg-success transition-all duration-300"
            style={{ width: `${psPct.toFixed(1)}%` }}
          />
          <div
            className="h-full bg-secondary transition-all duration-300"
            style={{ width: `${ogpPct.toFixed(1)}%` }}
          />
        </div>

        {/* 9 Mini Bucket Tiles */}
        <div className="grid grid-cols-3 gap-1.5 mt-3 text-left">
          {BUCKET_ITEMS.map(({ code, label }) => {
            const psVal = stats.psBuckets[code] || 0;
            const ogpVal = stats.ogpBuckets[code] || 0;
            const shownVal = psCardMode === 'prognosa' ? psVal + ogpVal : psVal;
            const isPsAct = activeCardFilter?.type === 'ps_bucket' && activeCardFilter?.value === code;
            const isOgpAct = activeCardFilter?.type === 'ogp_bucket' && activeCardFilter?.value === code;
            const matchTab =
              (currentCategory === 'PSB' && (code === 'INDIHOME' || code === 'HSI')) ||
              currentCategory === code;

            return (
              <div
                key={code}
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  onApplyCardFilter('ps_bucket', code);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation();
                    onApplyCardFilter('ps_bucket', code);
                  }
                }}
                className={`flex items-center justify-between py-1 px-2 rounded-lg bg-card/85 border transition-all cursor-pointer hover:border-success ${
                  isPsAct
                    ? 'ring-2 ring-success border-success'
                    : isOgpAct
                      ? 'ring-2 ring-secondary border-secondary'
                      : matchTab
                        ? 'border-success/70'
                        : 'border-success/20'
                }`}
              >
                <span className="text-[10px] font-semibold text-muted-foreground uppercase">
                  {label}
                </span>
                <span className="flex items-center gap-1">
                  <span
                    className={`text-xs font-extrabold tabular-nums ${
                      psCardMode === 'prognosa' && ogpVal > 0 ? 'text-secondary' : 'text-foreground'
                    }`}
                  >
                    {shownVal}
                  </span>
                  {ogpVal > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onApplyCardFilter('ogp_bucket', code);
                      }}
                      className="text-[10px] font-bold text-secondary hover:underline tabular-nums"
                    >
                      +{ogpVal}
                    </button>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* CARD 4: KENDALA HARI INI */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onApplyCardFilter('kendala_today')}
        onKeyDown={(e) => e.key === 'Enter' && onApplyCardFilter('kendala_today')}
        className={`ta-top-card sm:col-span-2 lg:col-span-5 xl:col-span-3 bg-lightwarning p-5 flex flex-col justify-between cursor-pointer ${
          activeCardFilter?.type === 'kendala_today' ? 'ring-2 ring-warning' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-warningemphasis dark:text-warning">
              Kendala • {stats.dateLabel}
            </div>
            <div className="flex items-baseline gap-2 mt-1.5">
              <span className="text-[30px] font-extrabold text-warningemphasis dark:text-warning tabular-nums leading-tight">
                {stats.kendalaHariIni}
              </span>
              <span className="text-[11px] text-muted-foreground truncate">{activeCatName}</span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-warning/20 text-warningemphasis dark:text-warning flex items-center justify-center shrink-0">
            <TriangleAlert className="h-4 w-4" />
          </div>
        </div>

        <div className="mt-3 pt-2.5 border-t border-warning/20 flex flex-wrap gap-1.5 max-h-[92px] overflow-y-auto">
          {stats.sortedSubs.length === 0 ? (
            <span className="text-[11px] text-muted-foreground">—</span>
          ) : (
            stats.sortedSubs.map(([sub, cnt]) => {
              const isAct =
                activeCardFilter?.type === 'kendala_sub_today' && activeCardFilter?.value === sub;
              return (
                <button
                  key={sub}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onApplyCardFilter('kendala_sub_today', sub);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-card text-warningemphasis dark:text-warning border transition-colors ${
                    isAct
                      ? 'ring-2 ring-warning border-warning'
                      : 'border-border hover:border-warning'
                  }`}
                >
                  <span className="truncate max-w-[130px]">{sub}</span>
                  <span className="px-1 rounded bg-warning/20 font-mono text-[10px] text-foreground">
                    {cnt}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export function getCardFilterDisplayLabel(cf: ActiveCardFilter): string {
  if (!cf) return '';
  if (cf.type === 'total_today') return 'Total Hari Ini';
  if (cf.type === 'open_today') return 'Open Hari Ini';
  if (cf.type === 'other_today') return 'PI / Batal Hari Ini';
  if (cf.type === 'sisa_open') return 'Sisa Open Bulan';
  if (cf.type === 'ps_today') return 'Semua PS';
  if (cf.type === 'ogp_today') return 'Semua OGP';
  if (cf.type === 'ps_bucket' || cf.type === 'ogp_bucket') {
    const found = BUCKET_ITEMS.find((b) => b.code === cf.value);
    return `${cf.type === 'ogp_bucket' ? 'OGP' : 'PS'} • ${found?.label || cf.value}`;
  }
  if (cf.type === 'kendala_today') return 'Kendala';
  if (cf.type === 'kendala_sub_today') return `Kendala • ${cf.value}`;
  if (cf.type === 'ta_status') {
    return `Analisa Tim${cf.periodLabel ? ` (${cf.periodLabel})` : ''}${cf.value ? ` • ${cf.value}` : ''}`;
  }
  return '';
}

export function formatMonthYear(year: number, monthIndex0: number): string {
  return `${MONTH_NAMES[monthIndex0] || ''} ${year}`;
}

export default MonitoringSummaryCards;
