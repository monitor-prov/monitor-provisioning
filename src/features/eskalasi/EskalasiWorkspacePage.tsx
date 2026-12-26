import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Icon } from '@iconify/react';
import { RefreshCw, Search, X } from 'lucide-react';
import BreadcrumbComp from 'src/layouts/full/shared/breadcrumb/BreadcrumbComp';
import CardBox from 'src/components/shared/CardBox';
import { Badge } from 'src/components/ui/badge';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'src/components/ui/select';
import { useAuth } from 'src/context/AuthContext';
import { useKawalData } from 'src/context/KawalDataContext';
import { getWorkflowStageMeta } from 'src/lib/dispatch-constants';
import { loadSessionFilter, saveSessionFilter } from 'src/lib/filter-session';
import { fmtShortDate, SA_ANALYTICS_ORDER } from 'src/lib/kawal-logic';
import EskalasiTicketDrawer from './EskalasiTicketDrawer';
import type { OrderRecord, WorkflowStage } from 'src/types/kawal';

type EskalasiTab = 'INBOX' | 'SA_REVIEW' | 'OC3_TIF' | 'TSEL' | 'RETURN_SA' | 'CANCLWORK' | 'ALL';

const KENDALA_STAGES = new Set<WorkflowStage>([
  'KENDALA_REVIEW_SA',
  'RETURNED_TO_TECH',
  'ESCALATED_OC3_TIF',
  'ESCALATED_TSEL_CUST_IZIN',
  'ESCALATED_TSEL_JT',
  'ESCALATED_TSEL_CANCEL',
  'RETURNED_TO_SA',
  'CANCLWORK_RECOMMENDED',
]);

const EskalasiWorkspacePage = () => {
  const { role, isServiceArea, userServiceArea } = useAuth();
  const { orders, dispatchTickets, refreshTickets, runDeltaSync } = useKawalData();
  const [searchParams, setSearchParams] = useSearchParams();

  const [saved] = useState(() =>
    loadSessionFilter<{ tab: EskalasiTab; filterSa: string; searchText: string }>('eskalasi_ws'),
  );
  const [tab, setTab] = useState<EskalasiTab>(() => saved?.tab ?? 'INBOX');
  const [filterSa, setFilterSa] = useState<string>(() =>
    isServiceArea && userServiceArea ? userServiceArea : saved?.filterSa ?? 'ALL',
  );
  const [searchText, setSearchText] = useState(() => saved?.searchText ?? '');
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    saveSessionFilter('eskalasi_ws', {
      tab,
      filterSa: isServiceArea ? 'ALL' : filterSa,
      searchText,
    });
  }, [tab, filterSa, searchText, isServiceArea]);

  const queryTicketId = searchParams.get('ticket');
  useEffect(() => {
    if (!queryTicketId) return;
    setActiveTicketId(queryTicketId);
    const next = new URLSearchParams(searchParams);
    next.delete('ticket');
    setSearchParams(next, { replace: true });
  }, [queryTicketId, searchParams, setSearchParams]);

  const orderBySc = useMemo(() => {
    const map = new Map<string, OrderRecord>();
    orders.forEach((o) => map.set(o.sc_normalized, o));
    return map;
  }, [orders]);

  const kendalaTickets = useMemo(
    () =>
      dispatchTickets.filter(
        (t) =>
          (t.ticket_type === 'KENDALA' || KENDALA_STAGES.has(t.workflow_stage)) &&
          (!isServiceArea || !userServiceArea || t.service_area === userServiceArea),
      ),
    [dispatchTickets, isServiceArea, userServiceArea],
  );

  const isRoleInbox = (stage: WorkflowStage): boolean => {
    if (role === 'service_area') return stage === 'KENDALA_REVIEW_SA' || stage === 'RETURNED_TO_SA';
    if (role === 'oc3' || role === 'tif') return stage === 'ESCALATED_OC3_TIF';
    if (role === 'tsel') {
      return (
        stage === 'ESCALATED_TSEL_CUST_IZIN' ||
        stage === 'ESCALATED_TSEL_JT' ||
        stage === 'ESCALATED_TSEL_CANCEL'
      );
    }
    return stage !== 'CANCLWORK_RECOMMENDED' && stage !== 'RETURNED_TO_TECH';
  };

  const counts = useMemo(() => {
    let inbox = 0;
    let saRev = 0;
    let oc3Tif = 0;
    let tsel = 0;
    let retSa = 0;
    let cancel = 0;
    kendalaTickets.forEach((t) => {
      if (isRoleInbox(t.workflow_stage)) inbox += 1;
      if (t.workflow_stage === 'KENDALA_REVIEW_SA') saRev += 1;
      else if (t.workflow_stage === 'ESCALATED_OC3_TIF') oc3Tif += 1;
      else if (
        t.workflow_stage === 'ESCALATED_TSEL_CUST_IZIN' ||
        t.workflow_stage === 'ESCALATED_TSEL_JT' ||
        t.workflow_stage === 'ESCALATED_TSEL_CANCEL'
      ) {
        tsel += 1;
      } else if (t.workflow_stage === 'RETURNED_TO_SA') retSa += 1;
      else if (t.workflow_stage === 'CANCLWORK_RECOMMENDED') cancel += 1;
    });
    return { inbox, saRev, oc3Tif, tsel, retSa, cancel };
  }, [kendalaTickets, role]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const effSa = isServiceArea && userServiceArea ? userServiceArea : filterSa;
    return kendalaTickets.filter((t) => {
      if (effSa !== 'ALL' && t.service_area !== effSa) return false;
      if (tab === 'INBOX' && !isRoleInbox(t.workflow_stage)) return false;
      if (tab === 'SA_REVIEW' && t.workflow_stage !== 'KENDALA_REVIEW_SA') return false;
      if (tab === 'OC3_TIF' && t.workflow_stage !== 'ESCALATED_OC3_TIF') return false;
      if (
        tab === 'TSEL' &&
        t.workflow_stage !== 'ESCALATED_TSEL_CUST_IZIN' &&
        t.workflow_stage !== 'ESCALATED_TSEL_JT' &&
        t.workflow_stage !== 'ESCALATED_TSEL_CANCEL'
      ) {
        return false;
      }
      if (tab === 'RETURN_SA' && t.workflow_stage !== 'RETURNED_TO_SA') return false;
      if (tab === 'CANCLWORK' && t.workflow_stage !== 'CANCLWORK_RECOMMENDED') return false;
      if (!q) return true;
      const ord = orderBySc.get(t.sc_normalized);
      return `${t.ticket_no} ${t.sc_normalized} ${t.kendala_sub || ''} ${t.tim_nama || ''} ${t.service_area} ${ord?.customer_name || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [kendalaTickets, tab, filterSa, searchText, isServiceArea, userServiceArea, orderBySc, role]);

  const activeTicket = useMemo(
    () => (activeTicketId ? dispatchTickets.find((t) => t.id === activeTicketId) || null : null),
    [activeTicketId, dispatchTickets],
  );
  const activeOrder = activeTicket ? orderBySc.get(activeTicket.sc_normalized) || null : null;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshTickets(), runDeltaSync()]);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-5">
      <BreadcrumbComp
        title="Inbox Kendala & Eskalasi"
        items={[{ title: 'Home', to: '/' }, { title: 'Inbox Kendala' }]}
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setTab('INBOX')}
          className="ta-top-card bg-lightprimary p-4 flex items-center justify-between text-left"
        >
          <div>
            <div className="text-[11px] font-bold uppercase text-primary">Antrean Saya</div>
            <div className="text-2xl font-extrabold text-primary tabular-nums mt-0.5">
              {counts.inbox}
            </div>
          </div>
          <Icon icon="line-md:bell-alert-loop" width={22} height={22} className="text-primary" />
        </button>

        <button
          type="button"
          onClick={() => setTab('SA_REVIEW')}
          className="ta-top-card bg-lightwarning p-4 flex items-center justify-between text-left"
        >
          <div>
            <div className="text-[11px] font-bold uppercase text-warningemphasis dark:text-warning">
              Review SA
            </div>
            <div className="text-2xl font-extrabold text-warningemphasis dark:text-warning tabular-nums mt-0.5">
              {counts.saRev}
            </div>
          </div>
          <Icon icon="line-md:alert" width={22} height={22} className="text-warning" />
        </button>

        <button
          type="button"
          onClick={() => setTab('OC3_TIF')}
          className="ta-top-card bg-lightinfo p-4 flex items-center justify-between text-left"
        >
          <div>
            <div className="text-[11px] font-bold uppercase text-info">OC3 / TIF</div>
            <div className="text-2xl font-extrabold text-info tabular-nums mt-0.5">
              {counts.oc3Tif}
            </div>
          </div>
          <Icon icon="line-md:cog-loop" width={22} height={22} className="text-info" />
        </button>

        <button
          type="button"
          onClick={() => setTab('TSEL')}
          className="ta-top-card bg-lighterror p-4 flex items-center justify-between text-left"
        >
          <div>
            <div className="text-[11px] font-bold uppercase text-error">Eskalasi TSEL</div>
            <div className="text-2xl font-extrabold text-error tabular-nums mt-0.5">
              {counts.tsel}
            </div>
          </div>
          <Icon icon="line-md:security" width={22} height={22} className="text-error" />
        </button>
      </div>

      {/* Main Table Card */}
      <CardBox className="p-0 overflow-hidden">
        <div className="p-4 border-b border-border space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-muted border border-border">
              {(
                [
                  { key: 'INBOX', label: 'Antrean', count: counts.inbox },
                  { key: 'SA_REVIEW', label: 'SA', count: counts.saRev },
                  { key: 'OC3_TIF', label: 'OC3/TIF', count: counts.oc3Tif },
                  { key: 'TSEL', label: 'TSEL', count: counts.tsel },
                  { key: 'RETURN_SA', label: 'Return SA', count: counts.retSa },
                  { key: 'CANCLWORK', label: 'Canclwork', count: counts.cancel },
                  { key: 'ALL', label: 'Semua', count: kendalaTickets.length },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs transition-all ${
                    tab === t.key
                      ? 'bg-primary text-white font-semibold'
                      : 'text-muted-foreground hover:text-primary font-medium'
                  }`}
                >
                  {t.label} <span className="font-mono text-[10px] opacity-80">{t.count}</span>
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
              className="h-9 text-xs gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Cari tiket, SC, kendala, pelanggan..."
                className="h-9 pl-8 pr-8 text-xs"
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => setSearchText('')}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-error"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {!isServiceArea && (
              <Select value={filterSa} onValueChange={setFilterSa}>
                <SelectTrigger className="w-44 h-9 text-xs">
                  <SelectValue placeholder="Semua SA" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Semua SA</SelectItem>
                  {SA_ANALYTICS_ORDER.map((sa) => (
                    <SelectItem key={sa} value={sa}>
                      {sa}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-muted/70 border-b border-border text-muted-foreground font-bold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="py-3 px-4 min-w-[155px]">Tiket</th>
                <th className="py-3 px-4 min-w-[200px]">SC &amp; Pelanggan</th>
                <th className="py-3 px-4 min-w-[140px]">SA / Tim</th>
                <th className="py-3 px-4 min-w-[190px]">Kendala</th>
                <th className="py-3 px-4 min-w-[150px]">Tahap</th>
                <th className="py-3 px-4 text-right min-w-[110px]">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">
                    Tidak ada tiket kendala.
                  </td>
                </tr>
              ) : (
                filtered.map((tk) => {
                  const ord = orderBySc.get(tk.sc_normalized);
                  const stMeta = getWorkflowStageMeta(tk.workflow_stage);
                  const unread = Array.isArray(tk.unread_for_roles) && tk.unread_for_roles.includes(role);
                  return (
                    <tr
                      key={tk.id}
                      className={`hover:bg-lightprimary/35 transition-colors ${unread ? 'bg-lightprimary/15' : ''}`}
                    >
                      <td className="py-3 px-4 align-top">
                        <div className="font-mono font-bold text-foreground">{tk.ticket_no}</div>
                        <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                          {fmtShortDate(tk.last_activity_at || tk.updated_at)}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="font-mono font-semibold text-foreground">{tk.sc_normalized}</div>
                        <div className="text-[11px] text-muted-foreground truncate max-w-[210px]">
                          {ord?.customer_name || '-'}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="font-semibold text-foreground">{tk.service_area}</div>
                        <div className="text-[11px] text-muted-foreground">{tk.tim_nama || '-'}</div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="font-semibold text-foreground">{tk.kendala_sub || '-'}</div>
                        {tk.kendala_keterangan && (
                          <div className="text-[10.5px] text-muted-foreground truncate max-w-[220px]">
                            {tk.kendala_keterangan}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top">
                        <Badge variant={stMeta.badgeVariant} className="text-[10px] font-bold">
                          {stMeta.shortLabel}
                          {tk.jt_type ? ` (${tk.jt_type})` : ''}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 align-top text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setActiveTicketId(tk.id)}
                          className="h-8 px-3 text-[11px] font-semibold"
                        >
                          Review
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CardBox>

      <EskalasiTicketDrawer
        open={Boolean(activeTicket)}
        onOpenChange={(open) => {
          if (!open) setActiveTicketId(null);
        }}
        ticket={activeTicket}
        order={activeOrder}
      />
    </div>
  );
};

export default EskalasiWorkspacePage;
