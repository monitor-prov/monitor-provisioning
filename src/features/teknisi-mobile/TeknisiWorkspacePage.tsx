import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Icon } from '@iconify/react';
import {
  AlertTriangle,
  CheckCircle2,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import CardBox from 'src/components/shared/CardBox';
import { Badge } from 'src/components/ui/badge';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Skeleton } from 'src/components/ui/skeleton';
import { StatusBadge } from 'src/components/shared/StatusBadge';
import { useAuth } from 'src/context/AuthContext';
import { useKawalData } from 'src/context/KawalDataContext';
import {
  fmtShortDate,
  getEffectiveBookingDate,
  getEffectiveStatus,
  getOrderCategory,
  getOrderProductName,
  getSlaPriority,
} from 'src/lib/kawal-logic';
import {
  buildTodayHistoryEntry,
  getEffectiveTeamMembersList,
  getOrderTeam,
} from 'src/lib/team-helpers';
import { formatLoginDisplay } from 'src/lib/roles';
import { setTeknisiDockCounts } from 'src/lib/teknisi-dock-store';
import { getWorkflowStageMeta } from 'src/lib/dispatch-constants';
import { fetchTicketsByScList } from 'src/services/supabase/dispatch.service';
import ActivationWizardSheet from './ActivationWizardSheet';
import KendalaReportSheet from './KendalaReportSheet';
import TechnicianTicketDetailSheet from './TechnicianTicketDetailSheet';
import type { DispatchTicketRecord, OrderRecord } from 'src/types/kawal';

type MobileTab = 'tugas' | 'tiket' | 'riwayat';

const TeknisiWorkspacePage = () => {
  const { session, profile, userTeknisiId, userServiceArea } = useAuth();
  const {
    orders,
    teknisi,
    teams,
    teamMembers,
    todayRoster,
    lookups,
    isLoadingData,
    dataError,
    reloadDashboard,
    patchLocalOrder,
  } = useKawalData();

  const [searchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tab: MobileTab = rawTab === 'tiket' || rawTab === 'riwayat' ? rawTab : 'tugas';
  const [searchText, setSearchText] = useState('');
  const [ticketsBySc, setTicketsBySc] = useState<Record<string, DispatchTicketRecord>>({});
  const [refreshing, setRefreshing] = useState(false);

  // Active modals/sheets
  const [activationOrder, setActivationOrder] = useState<OrderRecord | null>(null);
  const [kendalaOrder, setKendalaOrder] = useState<OrderRecord | null>(null);
  const [detailTicket, setDetailTicket] = useState<DispatchTicketRecord | null>(null);

  const actorUserId = session?.user?.id || '';

  // Resolusi identitas teknisi tahan banting: teknisi_id -> cocok NIK -> cocok Nama Lengkap
  const linkedTeknisi = useMemo(() => {
    if (userTeknisiId) {
      const byId = teknisi.find((t) => String(t.id) === String(userTeknisiId));
      if (byId) return byId;
    }
    const loginLocal = formatLoginDisplay(profile?.email).trim().toLowerCase();
    if (loginLocal && loginLocal !== '-') {
      const byNik = teknisi.find(
        (t) => String(t.nik || '').trim().toLowerCase() === loginLocal,
      );
      if (byNik) return byNik;
    }
    const normName = String(profile?.full_name || '').trim().toUpperCase();
    if (normName) {
      const byName = teknisi.find(
        (t) => String(t.nama || '').trim().toUpperCase() === normName,
      );
      if (byName) return byName;
    }
    return null;
  }, [teknisi, userTeknisiId, profile?.email, profile?.full_name]);

  const effectiveTeknisiId = linkedTeknisi
    ? String(linkedTeknisi.id)
    : userTeknisiId
      ? String(userTeknisiId)
      : null;

  const actorName = linkedTeknisi?.nama || profile?.full_name || 'Teknisi';

  // Tim aktif hari ini (prioritas roster_harian hari ini -> fallback tim_anggota -> fallback lookups)
  const activeTeam = useMemo(() => {
    if (!effectiveTeknisiId) return null;
    const todayRec = todayRoster.find((r) => String(r.teknisi_id) === effectiveTeknisiId);
    if (todayRec?.tim_id) {
      const byRoster =
        lookups.teamById.get(String(todayRec.tim_id)) ||
        teams.find((t) => String(t.id) === String(todayRec.tim_id)) ||
        null;
      if (byRoster) return byRoster;
    }
    const mem = teamMembers.find((m) => String(m.teknisi_id) === effectiveTeknisiId);
    if (mem?.tim_id) {
      const byMember =
        lookups.teamById.get(String(mem.tim_id)) ||
        teams.find((t) => String(t.id) === String(mem.tim_id)) ||
        null;
      if (byMember) return byMember;
    }
    return lookups.teamByTeknisi.get(effectiveTeknisiId) || null;
  }, [effectiveTeknisiId, todayRoster, teamMembers, teams, lookups]);

  const activeTeamMembers = useMemo(() => {
    if (!activeTeam) return [];
    return getEffectiveTeamMembersList(activeTeam.id, teknisi, lookups, todayRoster).map((m) => ({
      id: m.id,
      nama: m.nama,
    }));
  }, [activeTeam, teknisi, lookups, todayRoster]);

  const teamOrders = useMemo(() => {
    if (!activeTeam && !effectiveTeknisiId) return [];
    const activeTeamNameUp = String(activeTeam?.nama_tim || '').trim().toUpperCase();
    return orders.filter((o) => {
      if (effectiveTeknisiId && String(o.teknisi_id || '') === effectiveTeknisiId) return true;
      if (!activeTeam) return false;
      const ordTeam = getOrderTeam(o, lookups, todayRoster);
      if (ordTeam && String(ordTeam.id) === String(activeTeam.id)) return true;
      if (activeTeamNameUp && String(o.tim_nama || '').trim().toUpperCase() === activeTeamNameUp) {
        return true;
      }
      return false;
    });
  }, [orders, activeTeam, effectiveTeknisiId, lookups, todayRoster]);

  const loadTickets = useCallback(async (scs: string[]) => {
    if (scs.length === 0) {
      setTicketsBySc({});
      return;
    }
    try {
      const map = await fetchTicketsByScList(scs);
      setTicketsBySc(map);
    } catch {
      // Abaikan error sementara saat load daftar tiket
    }
  }, []);

  const teamScKey = useMemo(
    () =>
      teamOrders
        .map((o) => o.sc_normalized)
        .slice(0, 200)
        .join(','),
    [teamOrders],
  );

  useEffect(() => {
    if (!teamScKey) {
      setTicketsBySc({});
      return;
    }
    void loadTickets(teamScKey.split(','));
  }, [teamScKey, loadTickets]);

  // Refresh penuh agar perubahan Mapping Tim / Roster Harian langsung terbaca
  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await reloadDashboard(false);
      if (teamScKey) await loadTickets(teamScKey.split(','));
    } finally {
      setRefreshing(false);
    }
  };

  // Hitung kategori kartu & return dari SA
  const { tugasList, tiketList, riwayatList, returnedCount } = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const matchesSearch = (o: OrderRecord, tk?: DispatchTicketRecord) => {
      if (!q) return true;
      return `${o.sc_normalized} ${o.customer_name || ''} ${o.workzone || ''} ${o.odp_display || ''} ${tk?.ticket_no || ''}`
        .toLowerCase()
        .includes(q);
    };

    const tugas: OrderRecord[] = [];
    const tiket: OrderRecord[] = [];
    const riwayat: OrderRecord[] = [];
    let retCnt = 0;

    teamOrders.forEach((o) => {
      const st = getEffectiveStatus(o);
      const tk = ticketsBySc[o.sc_normalized];
      const stage = tk?.workflow_stage;

      if (stage === 'RETURNED_TO_TECH') retCnt += 1;
      if (!matchesSearch(o, tk)) return;

      if (st === 'PS' || st === 'CANCELED' || stage === 'PS_COMPLETED') {
        riwayat.push(o);
        return;
      }

      if (
        tk &&
        (stage === 'REQ_AKTIVASI' ||
          stage === 'HD_IN_PROGRESS' ||
          stage === 'KENDALA_REVIEW_SA' ||
          stage === 'ESCALATED_OC3_TIF' ||
          stage === 'ESCALATED_TSEL_CUST_IZIN' ||
          stage === 'ESCALATED_TSEL_JT' ||
          stage === 'ESCALATED_TSEL_CANCEL' ||
          stage === 'CANCLWORK_RECOMMENDED')
      ) {
        tiket.push(o);
        return;
      }

      tugas.push(o);
    });

    tugas.sort((a, b) => {
      const aRet = ticketsBySc[a.sc_normalized]?.workflow_stage === 'RETURNED_TO_TECH' ? 0 : 1;
      const bRet = ticketsBySc[b.sc_normalized]?.workflow_stage === 'RETURNED_TO_TECH' ? 0 : 1;
      if (aRet !== bRet) return aRet - bRet;
      return String(b.date_created || '').localeCompare(String(a.date_created || ''));
    });

    return {
      tugasList: tugas,
      tiketList: tiket,
      riwayatList: riwayat.slice(0, 60),
      returnedCount: retCnt,
    };
  }, [teamOrders, ticketsBySc, searchText]);

  const activeList = tab === 'tugas' ? tugasList : tab === 'tiket' ? tiketList : riwayatList;

  useEffect(() => {
    setTeknisiDockCounts({
      tugas: tugasList.length,
      tiket: tiketList.length,
      riwayat: riwayatList.length,
      returned: returnedCount,
    });
  }, [tugasList.length, tiketList.length, riwayatList.length, returnedCount]);

  const blockingValinsTicket = useMemo(() => {
    return (
      Object.values(ticketsBySc).find(
        (tk) =>
          tk.workflow_stage === 'HD_IN_PROGRESS' &&
          (tk.valins_final_status === 'REQUESTED' || tk.valins_final_status === 'MISMATCH'),
      ) || null
    );
  }, [ticketsBySc]);

  const handleAfterSubmit = (res: { ticket: DispatchTicketRecord; nextOrder: OrderRecord }) => {
    const histEntry = buildTodayHistoryEntry(res.nextOrder, lookups, todayRoster);
    patchLocalOrder(
      res.nextOrder.sc_normalized,
      res.nextOrder,
      !histEntry.unassign ? histEntry : null,
      true,
    );
    setTicketsBySc((prev) => ({
      ...prev,
      [res.ticket.sc_normalized]: res.ticket,
    }));
  };

  return (
    <div className="space-y-4 pb-2">
      {/* Compact Mobile Team Header */}
      <CardBox className="p-4 bg-lightprimary/60 border-primary/20">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Operasional Lapangan
            </div>
            <h2 className="text-base sm:text-lg font-bold text-foreground truncate mt-0.5">
              {actorName}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              {(userServiceArea || linkedTeknisi?.service_area) && (
                <Badge variant="lightPrimary" className="text-[10px] font-semibold">
                  {userServiceArea || linkedTeknisi?.service_area}
                </Badge>
              )}
              {isLoadingData ? (
                <Badge variant="gray" className="text-[10px] font-semibold">
                  Memuat tim...
                </Badge>
              ) : activeTeam ? (
                <Badge variant="lightSuccess" className="text-[10px] font-semibold">
                  {activeTeam.nama_tim}
                  {activeTeam.mitra ? ` • ${activeTeam.mitra}` : ''}
                </Badge>
              ) : (
                <Badge variant="lightWarning" className="text-[10px] font-semibold">
                  Belum terhubung ke Tim
                </Badge>
              )}
            </div>
            {activeTeamMembers.length > 0 && (
              <div className="text-[11px] text-muted-foreground mt-1.5 truncate">
                Anggota: {activeTeamMembers.map((m) => m.nama).join(' • ')}
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={refreshing || isLoadingData}
            onClick={() => void handleManualRefresh()}
            aria-label="Sinkronkan tugas & tim"
            title="Refresh Tugas & Tim"
            className="w-10 h-10 rounded-xl bg-card border border-border text-primary hover:bg-primary hover:text-white flex items-center justify-center shrink-0 transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing || isLoadingData ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </CardBox>

      {/* Supabase Error Alert (never fail silently) */}
      {dataError && (
        <CardBox className="p-3.5 border-error/40 bg-lighterror text-error text-xs flex flex-row flex-wrap items-center justify-between gap-2">
          <span>Gagal memuat data: {dataError}</span>
          <Button
            type="button"
            size="sm"
            variant="outlineerror"
            onClick={() => void handleManualRefresh()}
            className="h-8 text-xs"
          >
            Coba Lagi
          </Button>
        </CardBox>
      )}

      {/* Alert Banner when SA returns a Kendala ticket to Technician */}
      {/* Kunci Order Lain bila ada Valins Akhir yang belum CLEAR */}
      {blockingValinsTicket && (
        <div className="rounded-2xl border border-error/45 bg-lighterror/65 p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0 text-xs">
            <div className="font-bold text-error">
              Wajib Kirim Valins Akhir ({blockingValinsTicket.ticket_no})
            </div>
            <div className="text-[11px] text-foreground/80 mt-0.5">
              Aktivasi order lain dikunci sampai Valins Akhir cocok atau di-bypass HD.
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => setDetailTicket(blockingValinsTicket)}
            className="h-8 px-3 text-[11px] font-semibold bg-error hover:bg-erroremphasis text-white shrink-0"
          >
            Kirim
          </Button>
        </div>
      )}

      {returnedCount > 0 && (
        <div className="rounded-xl bg-lighterror border border-error/35 px-4 py-3 flex items-center gap-2.5 text-xs text-error">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <div className="font-semibold">
            {returnedCount} order dikembalikan oleh Service Area untuk dicek ulang di lapangan.
          </div>
        </div>
      )}

      {/* Search Bar */}
      <div className="relative">
        <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
        <Input
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Cari SC, nomor tiket, pelanggan, ODP..."
          className="h-10 pl-9 pr-9 text-xs bg-card"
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

      {/* Order Task Cards */}
      <div className="space-y-3">
        {isLoadingData ? (
          Array.from({ length: 3 }).map((_, idx) => (
            <CardBox key={idx} className="p-4 space-y-2.5">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-3.5 w-60" />
              <Skeleton className="h-9 w-full rounded-lg" />
            </CardBox>
          ))
        ) : !activeTeam ? (
          <CardBox className="p-7 text-center space-y-2">
            <Icon
              icon="line-md:account-alert"
              width={34}
              height={34}
              className="mx-auto text-warning"
            />
            <div className="text-sm font-semibold text-foreground">
              Akun belum terhubung ke Tim
            </div>
            <div className="text-xs text-muted-foreground leading-relaxed">
              {teams.length === 0
                ? 'Data tim belum terbaca dari server. Pastikan SQL perbaikan RLS 8 Role sudah dijalankan di Supabase lalu tekan Refresh.'
                : 'Pastikan Service Area sudah memasukkan Anda pada menu Tim & Roster (Mapping Tim / Roster Harian), lalu tekan tombol Refresh di kanan atas.'}
            </div>
            <div className="pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={refreshing}
                onClick={() => void handleManualRefresh()}
                className="h-8 text-xs gap-1.5"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Muat Ulang Data Tim</span>
              </Button>
            </div>
          </CardBox>
        ) : activeList.length === 0 ? (
          <CardBox className="p-8 text-center space-y-1.5">
            <div className="text-sm font-semibold text-foreground">
              {tab === 'tugas'
                ? 'Tidak ada tugas aktif'
                : tab === 'tiket'
                  ? 'Belum ada tiket dalam antrean'
                  : 'Belum ada riwayat PS / Batal'}
            </div>
            <div className="text-xs text-muted-foreground">
              {tab === 'tugas'
                ? 'Order yang di-assign ke tim Anda akan langsung muncul di sini.'
                : 'Semua tiket aktivasi dan laporan kendala tim Anda akan tercatat rapi di sini.'}
            </div>
          </CardBox>
        ) : (
          activeList.map((o) => {
            const effStatus = getEffectiveStatus(o);
            const firstWo = Array.isArray(o.workorders) ? o.workorders[0] : null;
            const sla = getSlaPriority(o);
            const tk = ticketsBySc[o.sc_normalized] || null;
            const stageMeta = tk ? getWorkflowStageMeta(tk.workflow_stage) : null;
            const isReturned = tk?.workflow_stage === 'RETURNED_TO_TECH';
            const canSubmitAction =
              effStatus !== 'PS' &&
              effStatus !== 'CANCELED' &&
              tk?.workflow_stage !== 'PS_COMPLETED' &&
              tk?.workflow_stage !== 'REQ_AKTIVASI' &&
              tk?.workflow_stage !== 'HD_IN_PROGRESS';

            return (
              <CardBox
                key={o.sc_normalized}
                className={`p-4 space-y-3 ${isReturned ? 'border-error/50 ring-1 ring-error/25' : ''}`}
              >
                {/* Top Row: SC/WO + Status */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-foreground break-all">
                        {o.sc_normalized}
                      </span>
                      <Badge variant="gray" className="text-[9.5px] font-bold px-1.5 py-0">
                        {getOrderCategory(o)}
                      </Badge>
                    </div>
                    {firstWo?.wo_number && (
                      <div className="font-mono text-[11px] text-muted-foreground mt-0.5">
                        {firstWo.wo_number}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <StatusBadge status={effStatus} />
                    {sla.bucket && effStatus !== 'PS' && effStatus !== 'CANCELED' && (
                      <span className="text-[9.5px] font-semibold text-muted-foreground">
                        {sla.bucket}
                      </span>
                    )}
                  </div>
                </div>

                {/* Ticket Stage Pill + Return Note */}
                {tk && stageMeta && (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={stageMeta.badgeVariant} className="text-[10px] font-bold">
                        {stageMeta.label}
                      </Badge>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {tk.ticket_no}
                      </span>
                      {tk.picked_by_hd_name && (
                        <Badge variant="lightInfo" className="text-[10px] font-semibold">
                          HD: {tk.picked_by_hd_name}
                        </Badge>
                      )}
                    </div>
                    {isReturned && tk.sa_review_note && (
                      <div className="rounded-lg bg-lighterror px-2.5 py-1.5 text-[11px] text-error font-medium">
                        Return SA: {tk.sa_review_note}
                      </div>
                    )}
                  </div>
                )}

                {/* Customer & Technical Info */}
                <div className="text-xs space-y-1.5 border-t border-border pt-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-foreground">{o.customer_name || '-'}</div>
                    {o.latitude_ins != null && o.longitude_ins != null && (
                      <a
                        href={`https://www.google.com/maps?q=${o.latitude_ins},${o.longitude_ins}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-lightprimary text-primary text-[10.5px] font-semibold shrink-0 hover:underline"
                      >
                        <MapPin className="h-3 w-3" />
                        <span>Lokasi Installasi</span>
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                    <span>
                      STO: <strong className="text-foreground">{o.workzone || '-'}</strong>
                    </span>
                    <span>
                      No Inet:{' '}
                      <strong className="font-mono text-foreground">{o.service_no || '-'}</strong>
                    </span>
                    <span>
                      Produk:{' '}
                      <strong className="text-foreground">{getOrderProductName(o) || '-'}</strong>
                    </span>
                    {o.package_name && (
                      <span>
                        Paket: <strong className="text-foreground">{o.package_name}</strong>
                      </span>
                    )}
                    <span>
                      ODP:{' '}
                      <strong className="font-mono text-foreground">{o.odp_display || '-'}</strong>
                    </span>
                  </div>

                  {o.contact_number && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <a
                        href={`tel:${String(o.contact_number).replace(/[^0-9+]/g, '')}`}
                        className="inline-flex items-center gap-1 font-mono font-semibold text-primary hover:underline"
                      >
                        <Phone className="h-3 w-3" />
                        <span>{o.contact_number}</span>
                      </a>
                      <a
                        href={`https://wa.me/${String(o.contact_number).replace(/[^0-9]/g, '').replace(/^0/, '62')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-1.5 py-0.5 rounded bg-lightsuccess text-successemphasis dark:text-success text-[10px] font-bold"
                      >
                        WA
                      </a>
                    </div>
                  )}

                  {o.address && (
                    <div className="text-[11px] text-muted-foreground leading-snug">
                      {o.address}
                    </div>
                  )}

                  <div className="text-[11px] text-muted-foreground font-mono">
                    Manja/Bk: {fmtShortDate(getEffectiveBookingDate(o))}
                  </div>
                </div>

                {/* Touch-Friendly Action Buttons */}
                <div className="pt-2 border-t border-border/70 flex flex-wrap items-center gap-2">
                  {canSubmitAction && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        disabled={Boolean(blockingValinsTicket && blockingValinsTicket.sc_normalized !== o.sc_normalized)}
                        onClick={() => setActivationOrder(o)}
                        className="h-9 flex-1 text-xs font-semibold gap-1.5 bg-success hover:bg-successemphasis text-[#0a2e28] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>
                          {blockingValinsTicket && blockingValinsTicket.sc_normalized !== o.sc_normalized
                            ? 'Terkunci Valins'
                            : 'Aktivasi'}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setKendalaOrder(o)}
                        className="h-9 flex-1 text-xs font-semibold gap-1.5 border-warning/50 text-warningemphasis dark:text-warning hover:bg-lightwarning"
                      >
                        <Wrench className="h-3.5 w-3.5" />
                        <span>Kendala</span>
                      </Button>
                    </>
                  )}
                  {tk && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setDetailTicket(tk)}
                      className={`h-9 text-xs font-semibold gap-1.5 ${canSubmitAction ? 'px-3' : 'flex-1'}`}
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-primary" />
                      <span>Detail &amp; Chat</span>
                    </Button>
                  )}
                </div>
              </CardBox>
            );
          })
        )}
      </div>

      {/* 2-Step Activation Wizard */}
      <ActivationWizardSheet
        open={Boolean(activationOrder)}
        onOpenChange={(open) => {
          if (!open) setActivationOrder(null);
        }}
        order={activationOrder}
        existingTicket={activationOrder ? ticketsBySc[activationOrder.sc_normalized] || null : null}
        actorUserId={actorUserId}
        actorName={actorName}
        activeTeam={activeTeam}
        teamMembers={activeTeamMembers}
        buildHistoryEntry={(nextOrder) => buildTodayHistoryEntry(nextOrder, lookups, todayRoster)}
        onSubmitted={handleAfterSubmit}
      />

      {/* Kendala + Photo/Video Upload Sheet */}
      <KendalaReportSheet
        open={Boolean(kendalaOrder)}
        onOpenChange={(open) => {
          if (!open) setKendalaOrder(null);
        }}
        order={kendalaOrder}
        existingTicket={kendalaOrder ? ticketsBySc[kendalaOrder.sc_normalized] || null : null}
        actorUserId={actorUserId}
        actorName={actorName}
        activeTeam={activeTeam}
        teamMembers={activeTeamMembers}
        buildHistoryEntry={(nextOrder) => buildTodayHistoryEntry(nextOrder, lookups, todayRoster)}
        onSubmitted={handleAfterSubmit}
      />

      {/* Ticket Detail + Lightbox + 2-Way Chat Sheet */}
      <TechnicianTicketDetailSheet
        open={Boolean(detailTicket)}
        onOpenChange={(open) => {
          if (!open) setDetailTicket(null);
        }}
        ticket={detailTicket}
        actorUserId={actorUserId}
        actorName={actorName}
      />
    </div>
  );
};

export default TeknisiWorkspacePage;
