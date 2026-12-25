import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Icon } from '@iconify/react';
import {
  CheckCircle2,
  Hand,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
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
import { StatusBadge } from 'src/components/shared/StatusBadge';
import { useAuth } from 'src/context/AuthContext';
import { useKawalData } from 'src/context/KawalDataContext';
import { getWorkflowStageMeta } from 'src/lib/dispatch-constants';
import { loadSessionFilter, saveSessionFilter } from 'src/lib/filter-session';
import {
  fmtShortDate,
  getEffectiveStatusInfo,
  getSystemStatusInfo,
  getTodayYMD,
  isoToLocalYMD,
  SA_ANALYTICS_ORDER,
} from 'src/lib/kawal-logic';
import {
  hdPickupTicketWorkflow,
  syncSystemPsForTicket,
} from 'src/services/supabase/dispatch.service';
import HelpdeskTicketDrawer from './HelpdeskTicketDrawer';
import type { DispatchTicketRecord, OrderRecord } from 'src/types/kawal';

type HdQueueTab = 'REQ_AKTIVASI' | 'HD_IN_PROGRESS' | 'PS_COMPLETED' | 'ALL';

const HelpdeskWorkspacePage = () => {
  const { session, role } = useAuth();
  const {
    orders,
    dispatchTickets,
    refreshTickets,
    runDeltaSync,
    upsertLocalTicket,
  } = useKawalData();
  const [searchParams, setSearchParams] = useSearchParams();

  const [savedFilter] = useState(() =>
    loadSessionFilter<{
      activeTab: HdQueueTab;
      filterSa: string;
      onlyMine: boolean;
      searchText: string;
    }>('helpdesk_workspace'),
  );

  const [activeTab, setActiveTab] = useState<HdQueueTab>(
    () => savedFilter?.activeTab ?? 'REQ_AKTIVASI',
  );
  const [filterSa, setFilterSa] = useState<string>(() => savedFilter?.filterSa ?? 'ALL');
  const [onlyMine, setOnlyMine] = useState<boolean>(() => Boolean(savedFilter?.onlyMine));
  const [searchText, setSearchText] = useState<string>(() => savedFilter?.searchText ?? '');

  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [pickupBusyId, setPickupBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingPs, setSyncingPs] = useState(false);

  const userId = session?.user?.id || '';

  useEffect(() => {
    saveSessionFilter('helpdesk_workspace', {
      activeTab,
      filterSa,
      onlyMine,
      searchText,
    });
  }, [activeTab, filterSa, onlyMine, searchText]);

  // Buka otomatis drawer jika datang dari notifikasi lonceng (?ticket=<id>)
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

  // Semua tiket jalur Aktivasi (REQ_AKTIVASI, HD_IN_PROGRESS, PS_COMPLETED) lintas semua 4 SA
  const activationTickets = useMemo(
    () =>
      dispatchTickets.filter(
        (t) =>
          t.ticket_type === 'AKTIVASI' ||
          t.workflow_stage === 'REQ_AKTIVASI' ||
          t.workflow_stage === 'HD_IN_PROGRESS' ||
          t.workflow_stage === 'PS_COMPLETED',
      ),
    [dispatchTickets],
  );

  const kpi = useMemo(() => {
    const todayYmd = getTodayYMD();
    let reqCount = 0;
    let inProgCount = 0;
    let mineCount = 0;
    let psTodayCount = 0;

    activationTickets.forEach((t) => {
      if (t.workflow_stage === 'REQ_AKTIVASI') reqCount += 1;
      else if (t.workflow_stage === 'HD_IN_PROGRESS') {
        inProgCount += 1;
        if (t.picked_by_hd === userId) mineCount += 1;
      } else if (t.workflow_stage === 'PS_COMPLETED') {
        if (isoToLocalYMD(t.ps_completed_at || t.updated_at) === todayYmd) {
          psTodayCount += 1;
        }
      }
    });

    return { reqCount, inProgCount, mineCount, psTodayCount };
  }, [activationTickets, userId]);

  const filteredTickets = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return activationTickets.filter((t) => {
      if (activeTab !== 'ALL' && t.workflow_stage !== activeTab) return false;
      if (activeTab === 'HD_IN_PROGRESS' && onlyMine && t.picked_by_hd !== userId) return false;
      if (filterSa !== 'ALL' && t.service_area !== filterSa) return false;
      if (!q) return true;
      const ord = orderBySc.get(t.sc_normalized);
      const hay = `${t.ticket_no} ${t.sc_normalized} ${t.wo_number || ''} ${t.service_area} ${t.tim_nama || ''} ${t.submitted_by_name || ''} ${t.picked_by_hd_name || ''} ${ord?.customer_name || ''} ${ord?.workzone || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [activationTickets, activeTab, onlyMine, userId, filterSa, searchText, orderBySc]);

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

  const handleQuickPickup = async (tk: DispatchTicketRecord) => {
    if (pickupBusyId) return;
    setPickupBusyId(tk.id);
    try {
      const res = await hdPickupTicketWorkflow(tk);
      upsertLocalTicket(res.ticket);
      if (res.telegramWarning) {
        toast.warning(
          `Tiket ${res.ticket.ticket_no} berhasil diambil, tetapi reply Telegram gagal: ${res.telegramWarning}`,
        );
      } else {
        toast.success(`Tiket ${res.ticket.ticket_no} berhasil diambil & di-reply ke Group.`);
      }
      setActiveTicketId(res.ticket.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal pickup tiket.');
      await refreshTickets();
    } finally {
      setPickupBusyId(null);
    }
  };

  const handleBatchSyncSystemPs = async () => {
    if (syncingPs) return;
    setSyncingPs(true);
    try {
      await runDeltaSync();
      const candidates = activationTickets.filter(
        (tk) =>
          (tk.workflow_stage === 'REQ_AKTIVASI' || tk.workflow_stage === 'HD_IN_PROGRESS') &&
          !tk.ps_notified_at,
      );

      let notified = 0;
      for (const tk of candidates) {
        const ord = orderBySc.get(tk.sc_normalized);
        if (!ord) continue;
        const sys = getSystemStatusInfo(ord);
        if (
          sys.status === 'PS' &&
          (sys.source === 'BIMA' || sys.source === 'KPRO' || sys.source === 'XPRO')
        ) {
          const res = await syncSystemPsForTicket(tk.id, sys.source);
          if (!res.skipped) notified += 1;
        }
      }

      await refreshTickets();
      if (notified > 0) {
        toast.success(`${notified} tiket PS dari BIMA/KPRO/XPRO berhasil disinkronkan & di-reply ke Telegram.`);
      } else {
        toast.info('Semua tiket aktivasi sudah sinkron dengan status PS sistem.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyinkronkan PS sistem.');
    } finally {
      setSyncingPs(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex-1 min-w-[260px]">
          <BreadcrumbComp
            title="Workspace Helpdesk"
            subtitle="Antrean permintaan aktivasi seluruh 4 Service Area, pickup anti-dobel, chat 2 arah Telegram, dan konfirmasi PS."
            items={[{ title: 'Home', to: '/' }, { title: 'Inbox Helpdesk' }]}
          />
        </div>
      </div>

      {/* 4 Pastel KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
        <button
          type="button"
          onClick={() => setActiveTab('REQ_AKTIVASI')}
          className="ta-top-card bg-lightsecondary p-5 flex items-start justify-between gap-3 text-left"
        >
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-secondary">
              Antrean Masuk
            </div>
            <div className="text-[28px] font-extrabold text-secondary tabular-nums mt-1">
              {kpi.reqCount}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-secondary/15 text-secondary flex items-center justify-center shrink-0">
            <Icon
              icon={kpi.reqCount > 0 ? 'line-md:bell-alert-loop' : 'line-md:bell-loop'}
              width={22}
              height={22}
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('HD_IN_PROGRESS');
            setOnlyMine(true);
          }}
          className="ta-top-card bg-lightprimary p-5 flex items-start justify-between gap-3 text-left"
        >
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Diproses Saya
            </div>
            <div className="text-[28px] font-extrabold text-primary tabular-nums mt-1">
              {kpi.mineCount}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <Icon icon="line-md:account" width={22} height={22} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('HD_IN_PROGRESS');
            setOnlyMine(false);
          }}
          className="ta-top-card bg-lightinfo p-5 flex items-start justify-between gap-3 text-left"
        >
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-info">
              Proses Semua HD
            </div>
            <div className="text-[28px] font-extrabold text-info tabular-nums mt-1">
              {kpi.inProgCount}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-info/15 text-info flex items-center justify-center shrink-0">
            <Icon icon="line-md:watch-loop" width={22} height={22} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('PS_COMPLETED')}
          className="ta-top-card bg-lightsuccess p-5 flex items-start justify-between gap-3 text-left"
        >
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-successemphasis dark:text-success">
              PS Hari Ini
            </div>
            <div className="text-[28px] font-extrabold text-successemphasis dark:text-success tabular-nums mt-1">
              {kpi.psTodayCount}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-success/20 text-successemphasis dark:text-success flex items-center justify-center shrink-0">
            <Icon icon="line-md:confirm-circle" width={22} height={22} />
          </div>
        </button>
      </div>

      {/* Main Queue Table Card */}
      <CardBox className="p-0 overflow-hidden">
        {/* Toolbar */}
        <div className="p-5 border-b border-border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Stage Tabs */}
            <div className="inline-flex flex-wrap gap-1.5 p-1 rounded-xl bg-muted border border-border">
              {(
                [
                  { key: 'REQ_AKTIVASI', label: 'Antrean Masuk', count: kpi.reqCount },
                  { key: 'HD_IN_PROGRESS', label: 'Diproses HD', count: kpi.inProgCount },
                  { key: 'PS_COMPLETED', label: 'Selesai PS', count: activationTickets.filter((t) => t.workflow_stage === 'PS_COMPLETED').length },
                  { key: 'ALL', label: 'Semua', count: activationTickets.length },
                ] as const
              ).map((t) => {
                const act = activeTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setActiveTab(t.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs transition-all ${
                      act
                        ? 'bg-primary text-white font-semibold shadow-xs'
                        : 'text-muted-foreground hover:text-primary font-medium'
                    }`}
                  >
                    {t.label}{' '}
                    <span className="ml-1 text-[10.5px] font-mono opacity-80">{t.count}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={syncingPs}
                onClick={() => void handleBatchSyncSystemPs()}
                className="h-9 text-xs gap-1.5 border-input hover:bg-lightsuccess hover:text-successemphasis"
              >
                {syncingPs ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-success" />
                )}
                <span>Cek PS Sistem</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={refreshing}
                onClick={() => void handleRefresh()}
                className="h-9 text-xs gap-1.5 border-input"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </Button>
            </div>
          </div>

          {/* Search & SA Filter */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Cari tiket, SC, WO, pelanggan, tim, HD..."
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

            <Select value={filterSa} onValueChange={setFilterSa}>
              <SelectTrigger className="w-44 h-[38px] text-xs">
                <SelectValue placeholder="Semua SA" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua Service Area</SelectItem>
                {SA_ANALYTICS_ORDER.map((sa) => (
                  <SelectItem key={sa} value={sa}>
                    {sa}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {activeTab === 'HD_IN_PROGRESS' && (
              <button
                type="button"
                onClick={() => setOnlyMine((p) => !p)}
                className={`h-[38px] px-3 rounded-lg border text-xs font-semibold transition-colors ${
                  onlyMine
                    ? 'bg-lightprimary border-primary/40 text-primary'
                    : 'bg-card border-input text-muted-foreground hover:text-foreground'
                }`}
              >
                {onlyMine ? '✓ Milik Saya Saja' : 'Tampilkan Milik Saya'}
              </button>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-muted/70 border-b border-border text-muted-foreground font-bold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="py-3.5 px-4 min-w-[165px]">Tiket &amp; Waktu</th>
                <th className="py-3.5 px-4 min-w-[215px]">SC / WO &amp; Pelanggan</th>
                <th className="py-3.5 px-4 min-w-[145px]">SA &amp; Tim</th>
                <th className="py-3.5 px-4 min-w-[165px]">Tahap &amp; Status</th>
                <th className="py-3.5 px-4 min-w-[140px]">PIC Helpdesk</th>
                <th className="py-3.5 px-4 text-right min-w-[185px]">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredTickets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-muted-foreground">
                    Tidak ada tiket aktivasi pada filter ini.
                  </td>
                </tr>
              ) : (
                filteredTickets.map((tk) => {
                  const ord = orderBySc.get(tk.sc_normalized) || null;
                  const stInfo = ord ? getEffectiveStatusInfo(ord) : null;
                  const stageMeta = getWorkflowStageMeta(tk.workflow_stage);
                  const unreadRoles = Array.isArray(tk.unread_for_roles) ? tk.unread_for_roles : [];
                  const hasBellAlert =
                    tk.workflow_stage === 'REQ_AKTIVASI' ||
                    unreadRoles.includes(role) ||
                    unreadRoles.includes('helpdesk');
                  const isBusy = pickupBusyId === tk.id;

                  return (
                    <tr
                      key={tk.id}
                      className={`hover:bg-lightprimary/35 transition-colors ${
                        hasBellAlert ? 'bg-lightprimary/15' : ''
                      }`}
                    >
                      <td className="py-3 px-4 align-top">
                        <div className="flex items-center gap-1.5">
                          {hasBellAlert && (
                            <Icon
                              icon="line-md:bell-alert-loop"
                              width={15}
                              height={15}
                              className="text-error shrink-0"
                            />
                          )}
                          <span className="font-mono font-bold text-foreground">{tk.ticket_no}</span>
                        </div>
                        <div className="text-[10.5px] font-mono text-muted-foreground mt-1 tabular-nums">
                          {fmtShortDate(tk.last_activity_at || tk.submitted_at || tk.created_at)}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="font-mono font-semibold text-foreground">
                          {tk.sc_normalized}
                        </div>
                        {tk.wo_number && (
                          <div className="font-mono text-[10.5px] text-muted-foreground">
                            {tk.wo_number}
                          </div>
                        )}
                        <div className="text-[11px] font-medium text-foreground mt-0.5 truncate max-w-[230px]">
                          {ord?.customer_name || '-'}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="font-semibold text-foreground">{tk.service_area}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {tk.tim_nama || '-'}
                          {ord?.workzone ? ` • ${ord.workzone}` : ''}
                        </div>
                        {tk.submitted_by_name && (
                          <div className="text-[10px] text-muted-foreground mt-0.5">
                            Tek: {tk.submitted_by_name}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant={stageMeta.badgeVariant} className="text-[10px] font-bold">
                            {stageMeta.shortLabel}
                          </Badge>
                          {stInfo && <StatusBadge status={stInfo.status} />}
                        </div>
                        {tk.ps_source && (
                          <div className="text-[10px] text-successemphasis dark:text-success font-semibold mt-1">
                            PS via {tk.ps_source}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top">
                        {tk.picked_by_hd_name ? (
                          <div>
                            <div className="font-semibold text-foreground">
                              {tk.picked_by_hd_name}
                            </div>
                            {tk.picked_at && (
                              <div className="text-[10px] font-mono text-muted-foreground">
                                {fmtShortDate(tk.picked_at)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-[11px]">Belum diambil</span>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {tk.workflow_stage === 'REQ_AKTIVASI' && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => void handleQuickPickup(tk)}
                              className="h-8 px-3 text-[11px] font-semibold gap-1 shadow-xs"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Hand className="h-3.5 w-3.5" />
                              )}
                              <span>Pickup</span>
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setActiveTicketId(tk.id)}
                            className={`h-8 px-2.5 text-[11px] font-semibold gap-1 ${
                              hasBellAlert && tk.workflow_stage === 'HD_IN_PROGRESS'
                                ? 'border-primary/50 bg-lightprimary/60 text-primary'
                                : 'border-input'
                            }`}
                          >
                            {tk.workflow_stage === 'PS_COMPLETED' ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                                <span>Detail</span>
                              </>
                            ) : (
                              <>
                                <MessageSquare className="h-3.5 w-3.5 text-primary" />
                                <span>Proses / Chat</span>
                              </>
                            )}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CardBox>

      {/* Helpdesk Detail, 24 Params, Lightbox, 2-Way Chat & Manual/Auto PS Drawer */}
      <HelpdeskTicketDrawer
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

export default HelpdeskWorkspacePage;
