import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { CheckCircle2, Clock3, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from 'src/components/ui/sheet';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import { Textarea } from 'src/components/ui/textarea';
import { Badge } from 'src/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'src/components/ui/select';
import { StatusBadge } from 'src/components/shared/StatusBadge';
import {
  EvidenceThumbnailGrid,
  type LightboxMediaItem,
} from 'src/components/shared/MediaLightbox';
import { SearchableSelect, type ComboboxOption } from 'src/components/shared/MultiSelectCombobox';
import {
  CRM_TYPES,
  fmtShortDate,
  getCleanWoDescription,
  getKendalaCategory,
  getLatestWoStatus,
  getOrderCategory,
  getOrderSA,
  getSystemStatusInfo,
  getWoDisplayStatus,
  isHsiOrder,
  isManualStatusSuperseded,
  isOrbitOrder,
  KENDALA_GROUPS,
} from 'src/lib/kawal-logic';
import {
  buildTodayHistoryEntry,
  compareWoAsc,
  getOrderTeam,
  getOrderTeamName,
  getTeamAnalysisStatus,
  resolveHistoryTeamName,
} from 'src/lib/team-helpers';
import { updateOrderManual } from 'src/services/supabase/orders.service';
import { getWorkflowStageMeta } from 'src/lib/dispatch-constants';
import {
  fetchTicketFullDetailBySc,
  syncAssignmentTicketOnOrderSave,
  type TicketFullDetail,
} from 'src/services/supabase/dispatch.service';
import { useKawalData } from 'src/context/KawalDataContext';
import { useAuth } from 'src/context/AuthContext';
import type { EffectiveStatus, OrderRecord } from 'src/types/kawal';

interface OrderEditDrawerProps {
  order: OrderRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function toDatetimeLocalValue(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function WoStatusPill({ rawStatus }: { rawStatus: string }) {
  const st = String(rawStatus || '').trim().toUpperCase();
  if (!st || st === '-') return null;
  let cls = 'bg-muted text-muted-foreground border-border';
  if (['COMPWORK', 'COMPLETE', 'PS'].includes(st)) {
    cls = 'bg-lightsuccess text-successemphasis dark:text-success border-success/30';
  } else if (['VALSTART', 'INSTCOMP', 'ACTCOMP', 'VALCOMP', 'VALCOM', 'OGP'].includes(st)) {
    cls = 'bg-lightsecondary text-secondaryemphasis dark:text-secondary border-secondary/35';
  } else if (['STARTWORK', 'CONTWORK', 'OPEN', 'PI'].includes(st)) {
    cls = 'bg-lightprimary text-primary border-primary/30';
  } else if (['WORKFAIL', 'KENDALA', 'FO_WFM'].includes(st)) {
    cls = 'bg-lightwarning text-warningemphasis dark:text-warning border-warning/30';
  } else if (['WAPPR', 'BELUM PI', 'PRE_PI', 'SURVEY_NEW_MANJA', 'UNSC', 'INPROGRESS_SC'].includes(st)) {
    cls = 'bg-lightinfo text-info border-info/30';
  }
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-mono font-semibold border whitespace-nowrap ${cls}`}>
      {st}
    </span>
  );
}

const OrderEditDrawer = ({ order, open, onOpenChange }: OrderEditDrawerProps) => {
  const { teams, teknisi, todayRoster, lookups, markLocalWrite, patchLocalOrder, loadOrderDetailOnDemand } = useKawalData();
  const { session, profile, role, isAdmin, isHelpdesk, isServiceArea, isOc3, isTif, isTsel, userServiceArea } = useAuth();
  const navigate = useNavigate();

  const [statusManual, setStatusManual] = useState('');
  const [psDateManualLocal, setPsDateManualLocal] = useState('');
  const [crmType, setCrmType] = useState('');
  const [odp, setOdp] = useState('');
  const [timId, setTimId] = useState('');
  const [tekId, setTekId] = useState('');
  const [kendalaSub, setKendalaSub] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [detailKendala, setDetailKendala] = useState('');
  const [saving, setSaving] = useState(false);
  const [ticketDetail, setTicketDetail] = useState<TicketFullDetail | null>(null);

  const canEdit = useMemo(() => {
    if (!order) return false;
    if (isAdmin) return true;
    if (isServiceArea) return getOrderSA(order) === userServiceArea;
    return false;
  }, [order, isAdmin, isServiceArea, userServiceArea]);
  const canEditAdminOnly = canEdit && isAdmin;

  const scopedTeams = useMemo(
    () =>
      teams
        .filter((t) => t.is_active !== false)
        .filter((t) => (!isServiceArea ? true : t.homebase_sa === userServiceArea)),
    [teams, isServiceArea, userServiceArea],
  );

  const scopedTeks = useMemo(
    () =>
      teknisi
        .filter((t) => t.is_active !== false)
        .filter((t) => {
          if (!isServiceArea) return true;
          const home = lookups.teamByTeknisi.get(t.id);
          return (t.service_area || home?.homebase_sa) === userServiceArea;
        }),
    [teknisi, isServiceArea, userServiceArea, lookups],
  );

  // Load memo panjang, riwayat tim, & detail tiket/eviden 1 SC secara on-demand saat drawer dibuka
  useEffect(() => {
    if (!order?.sc_normalized || !open) {
      setTicketDetail(null);
      return;
    }
    let active = true;
    void loadOrderDetailOnDemand(order.sc_normalized);
    fetchTicketFullDetailBySc(order.sc_normalized)
      .then((res) => {
        if (active) setTicketDetail(res);
      })
      .catch(() => {
        if (active) setTicketDetail(null);
      });
    return () => {
      active = false;
    };
  }, [order?.sc_normalized, open, loadOrderDetailOnDemand]);

  // Sync drawer form values whenever a different order is opened
  useEffect(() => {
    if (!order || !open) return;
    const sysInfo = getSystemStatusInfo(order);
    const superseded = isManualStatusSuperseded(order, sysInfo);
    const curManualSt = superseded ? '' : order.status_manual || '';

    setStatusManual(curManualSt);
    setPsDateManualLocal(
      curManualSt === 'PS'
        ? toDatetimeLocalValue(order.ps_date_manual || new Date().toISOString())
        : '',
    );
    setCrmType(order.effective_crm_type || order.crm_order_type || '');
    setOdp(order.odp_manual || order.odp_system || '');

    const mappedTeam = getOrderTeam(order, lookups, todayRoster);
    setTimId(mappedTeam ? mappedTeam.id : '');
    setTekId(order.teknisi_id || '');
    setKendalaSub(order.kendala_sub || '');
    setKeterangan(order.keterangan_manual || '');
    setDetailKendala(order.detail_kendala_manual || '');
  }, [order, open, lookups, todayRoster]);

  const timOptions = useMemo<ComboboxOption[]>(
    () =>
      scopedTeams.map((t) => {
        const st = lookups.todayRosterStatusMap.get(t.id);
        const members = (lookups.teamMembersMap.get(t.id) || []).map((m) => m.nama).join(' / ');
        return {
          value: t.id,
          label: `${t.nama_tim}${st ? ` • ${st.label}` : ''}${members ? ` — ${members}` : ''}`,
        };
      }),
    [scopedTeams, lookups],
  );

  const tekOptions = useMemo<ComboboxOption[]>(
    () =>
      scopedTeks.map((t) => ({
        value: t.id,
        label: `${t.nama}${t.nik ? ` (${t.nik})` : ''}`,
      })),
    [scopedTeks],
  );

  const kendalaOptions = useMemo<ComboboxOption[]>(
    () =>
      KENDALA_GROUPS.flatMap((g) =>
        g.items.map((item) => ({ value: item, label: item, group: g.group })),
      ),
    [],
  );

  const crmOptions = useMemo<ComboboxOption[]>(
    () => CRM_TYPES.map((v) => ({ value: v, label: v })),
    [],
  );

  const handleTimChange = (nextTimId: string) => {
    setTimId(nextTimId);
    if (!nextTimId) return;
    const members = lookups.teamMembersMap.get(nextTimId) || [];
    if (members.length > 0 && (!tekId || !members.some((m) => m.teknisi_id === tekId))) {
      setTekId(members[0].teknisi_id);
    }
  };

  const handleTekChange = (nextTekId: string) => {
    setTekId(nextTekId);
    if (!nextTekId) return;
    const homeTeam = lookups.teamByTeknisi.get(nextTekId);
    if (homeTeam && homeTeam.id !== timId) {
      setTimId(homeTeam.id);
    }
  };

  const handleStatusChange = (val: string) => {
    const next = val === '__SYSTEM__' ? '' : val;
    setStatusManual(next);
    if (next === 'PS' && !psDateManualLocal) {
      setPsDateManualLocal(toDatetimeLocalValue(new Date().toISOString()));
    } else if (next !== 'PS') {
      setPsDateManualLocal('');
    }
  };

  const selectedTeamRosterWarn = useMemo(() => {
    if (!timId) return null;
    const st = lookups.todayRosterStatusMap.get(timId);
    if (!st) return null;
    if (st.code === 'ABSEN') return 'Tim tercatat ABSEN pada roster hari ini.';
    if (st.code === 'SOLO' && st.total >= 2) {
      return `Hadir 1 dari ${st.total} teknisi hari ini (Single).`;
    }
    return null;
  }, [timId, lookups]);

  const kendalaCatBadge = getKendalaCategory(kendalaSub);
  const showOgpTeamWarn = statusManual === 'OGP' && !timId && !tekId;

  const handleSave = async () => {
    if (!order || !canEdit) return;
    setSaving(true);

    const tekObj = teknisi.find((t) => t.id === tekId) || null;
    const timObj = teams.find((t) => t.id === timId) || null;
    const kendalaKat = getKendalaCategory(kendalaSub);

    let psDateManualIso: string | null = null;
    if (statusManual === 'PS') {
      const parsed = psDateManualLocal ? new Date(psDateManualLocal) : new Date();
      psDateManualIso = isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
    }

    const payload = isAdmin
      ? {
          status_manual: statusManual || null,
          ps_date_manual: psDateManualIso,
          crm_order_type_manual: crmType || null,
          odp_manual: odp.trim() || null,
          tim_id: timId || null,
          tim_nama: timObj ? timObj.nama_tim : null,
          teknisi_id: tekId || null,
          teknisi_nama: tekObj ? tekObj.nama : null,
          kendala_kategori: kendalaKat,
          kendala_sub: kendalaSub || null,
          keterangan_manual: keterangan.trim() || null,
          detail_kendala_manual: detailKendala.trim() || null,
          updated_by_name: profile?.full_name || 'Admin',
          updated_by_role: role,
        }
      : {
          tim_id: timId || null,
          tim_nama: timObj ? timObj.nama_tim : null,
          teknisi_id: tekId || null,
          teknisi_nama: tekObj ? tekObj.nama : null,
          updated_by_name: profile?.full_name || 'Service Area',
          updated_by_role: role,
        };

    const nextEffCrm = payload.crm_order_type_manual || order.crm_order_type || '';
    const mergedOrder: OrderRecord = {
      ...order,
      ...payload,
      effective_crm_type: nextEffCrm,
      product_name: isOrbitOrder(order) ? 'ORBIT' : order.product_name,
      odp_display: payload.odp_manual || order.odp_system || '',
      tim_display: payload.tim_nama || '',
      updated_at: new Date().toISOString(),
    };
    mergedOrder.order_category = getOrderCategory(mergedOrder);

    const histEntry = buildTodayHistoryEntry(mergedOrder, lookups, todayRoster);

    try {
      markLocalWrite();
      await updateOrderManual(order.sc_normalized, payload, histEntry);
      if (timObj) {
        const mems = lookups.teamMembersMap.get(timObj.id) || [];
        await syncAssignmentTicketOnOrderSave({
          order: mergedOrder,
          timId: timObj.id,
          timNama: timObj.nama_tim,
          mitra: timObj.mitra || null,
          teknisi1Id: mems[0]?.teknisi_id || tekObj?.id || null,
          teknisi1Nama: mems[0]?.nama || tekObj?.nama || null,
          teknisi2Id: mems[1]?.teknisi_id || null,
          teknisi2Nama: mems[1]?.nama || null,
          actorUserId: session?.user?.id || null,
        });
      }
      patchLocalOrder(order.sc_normalized, mergedOrder, histEntry, true);
      toast.success(`Order ${order.sc_normalized} berhasil disimpan.`);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan perubahan order.');
    } finally {
      setSaving(false);
    }
  };

  const sysInfo = order ? getSystemStatusInfo(order) : null;
  const manualSuperseded = order && sysInfo ? isManualStatusSuperseded(order, sysInfo) : false;
  const woList = order && Array.isArray(order.workorders) ? [...order.workorders].sort(compareWoAsc) : [];
  const woLatest = order ? getLatestWoStatus(order) : null;
  const histList = order ? lookups.timHistoryBySc.get(order.sc_normalized) || [] : [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[460px] p-0 flex flex-col bg-card border-l border-border"
      >
        <SheetHeader className="px-6 py-4 border-b border-border shrink-0 text-left">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <SheetTitle className="font-mono text-base font-bold text-foreground truncate">
                {order ? `${order.sc_normalized} • ${order.workzone || '-'}` : 'Detail Order'}
              </SheetTitle>
              <SheetDescription className="text-xs text-muted-foreground truncate mt-0.5">
                {order ? `${order.customer_name || 'Customer'} (${getOrderSA(order)})` : ''}
              </SheetDescription>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Tutup panel"
              className="ta-icon-halo w-8 h-8 shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </SheetHeader>

        {order && (
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs">
            {/* System Notes, Multi-WO & Team History Timeline */}
            <div className="rounded-xl bg-muted/70 border border-border p-4 space-y-2 text-[11.5px]">
              {sysInfo && (
                <div>
                  <span className="font-semibold text-foreground">Status File: </span>
                  <span className="text-muted-foreground">
                    {sysInfo.status} ({sysInfo.source})
                  </span>
                </div>
              )}
              {order.updated_by_name && (
                <div>
                  <span className="font-semibold text-foreground">Update Terakhir: </span>
                  <span className="text-muted-foreground">
                    {order.updated_by_name}
                    {order.updated_by_role ? ` (${order.updated_by_role.toUpperCase()})` : ''}
                    {order.updated_at ? ` • ${fmtShortDate(order.updated_at)}` : ''}
                  </span>
                </div>
              )}
              {woLatest && woLatest.total > 1 && (
                <div>
                  <span className="font-semibold text-foreground">WO Acuan: </span>
                  <span className="font-mono">{woLatest.wo_number}</span> → {woLatest.status}
                  {woLatest.ignoredCanceled > 0 && ` • ${woLatest.ignoredCanceled} CANCELED diabaikan`}
                  {woLatest.ignoredPreAct > 0 && ` • ${woLatest.ignoredPreAct} Validasi ODP diabaikan`}
                </div>
              )}
              {order.kpro_error_code && (
                <div>
                  <span className="font-semibold text-foreground">KPRO Error: </span>
                  {order.kpro_error_code} / {order.kpro_suberror_code || '-'}
                </div>
              )}
              {(order.catatan_teknisi || order.engineer_memo_full) && (
                <div>
                  <span className="font-semibold text-foreground">Catatan Teknisi / Memo: </span>
                  <span className="text-muted-foreground">
                    {order.catatan_teknisi || order.engineer_memo_full}
                  </span>
                </div>
              )}
              {(order.xpro_kelompok_status || order.status_xpro) && (
                <div>
                  <span className="font-semibold text-foreground">XPRO Status: </span>
                  {order.xpro_kelompok_status || '-'} / {order.status_xpro || '-'}
                </div>
              )}
              {isHsiOrder(order) && order.booking_date_xpro && (
                <div>
                  <span className="font-semibold text-foreground">TANGGAL_MANJA: </span>
                  {fmtShortDate(order.booking_date_xpro)}
                </div>
              )}
              {order.xpro_suberror && (
                <div>
                  <span className="font-semibold text-foreground">XPRO Sub-Error: </span>
                  {order.xpro_suberror}
                </div>
              )}
              {order.xpro_memo && (
                <div>
                  <span className="font-semibold text-foreground">XPRO Memo: </span>
                  {order.xpro_memo}
                </div>
              )}
              {manualSuperseded && sysInfo && (
                <div className="text-success flex items-center gap-1.5 font-medium pt-0.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Terkonfirmasi otomatis dari {sysInfo.source}.</span>
                </div>
              )}

              {woList.length > 0 && (
                <div className="pt-2 mt-2 border-t border-border">
                  <div className="font-semibold text-foreground mb-1.5">
                    Workorders ({woList.length})
                  </div>
                  <div className="space-y-1">
                    {woList.map((w) => {
                      const desc = getCleanWoDescription(w.description);
                      const rawSt = getWoDisplayStatus(w, order, woList.length);
                      return (
                        <div key={w.wo_number} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-mono font-semibold text-foreground">{w.wo_number}</span>
                          {desc && <span className="text-muted-foreground">• {desc}</span>}
                          <WoStatusPill rawStatus={rawSt} />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {histList.length > 0 && (
                <div className="pt-2 mt-2 border-t border-border">
                  <div className="font-semibold text-foreground mb-2 flex items-center gap-1.5">
                    <Clock3 className="h-3.5 w-3.5 text-primary" />
                    <span>Riwayat Tim ({histList.length})</span>
                  </div>
                  <div className="space-y-2">
                    {histList.map((h, i) => {
                      const prev = i > 0 ? histList[i - 1] : null;
                      const tName = resolveHistoryTeamName(h, lookups) || 'Tanpa Tim';
                      const prevName = prev ? resolveHistoryTeamName(prev, lookups) || 'Tanpa Tim' : '';
                      const isCarry = Boolean(prev && prevName !== tName);
                      const isLast = i === histList.length - 1;
                      const stSnap = (
                        isLast && resolveHistoryTeamName(h, lookups) === getOrderTeamName(order, lookups, todayRoster)
                          ? getTeamAnalysisStatus(order)
                          : String(h.status_snapshot || 'OPEN').toUpperCase() === 'BELUM PI'
                            ? 'OPEN'
                            : String(h.status_snapshot || 'OPEN').toUpperCase()
                      ) as EffectiveStatus;
                      const d = new Date(`${String(h.tanggal).slice(0, 10)}T00:00:00`);
                      const tglLbl = isNaN(d.getTime())
                        ? h.tanggal
                        : d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });

                      return (
                        <div key={`${h.tanggal}-${i}`} className="relative pl-4">
                          {!isLast && (
                            <span className="absolute left-[4.5px] top-3 bottom-[-10px] w-px bg-border" />
                          )}
                          <span className="absolute left-0 top-1.5 w-2.5 h-2.5 rounded-full bg-primary ring-2 ring-card" />
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] font-bold text-muted-foreground">
                              {tglLbl}
                            </span>
                            <span className="font-bold text-foreground">{tName}</span>
                            <StatusBadge status={stSnap} />
                            {isCarry && (
                              <Badge variant="lightWarning" className="text-[9.5px] px-1.5 py-0">
                                Carry-Over
                              </Badge>
                            )}
                          </div>
                          {(h.teknisi_nama || h.kendala_sub || h.keterangan) && (
                            <div className="text-[10.5px] text-muted-foreground mt-0.5">
                              {[h.teknisi_nama, h.kendala_sub, h.keterangan].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Dispatch Ticket & Eviden Lightbox (if any) */}
            {ticketDetail && (
              <div className="rounded-xl border border-primary/25 bg-lightprimary/20 p-4 space-y-3 text-[11.5px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-mono font-bold text-foreground">
                    {ticketDetail.ticket.ticket_no}
                  </div>
                  <Badge
                    variant={getWorkflowStageMeta(ticketDetail.ticket.workflow_stage).badgeVariant}
                    className="text-[10px] font-bold"
                  >
                    {getWorkflowStageMeta(ticketDetail.ticket.workflow_stage).label}
                  </Badge>
                </div>

                {ticketDetail.activation && (
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] bg-card/80 rounded-lg p-2.5 border border-border">
                    <div>
                      <span className="text-muted-foreground">ID Valins: </span>
                      <span className="font-mono font-semibold">{ticketDetail.activation.id_valins}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">BC DC: </span>
                      <span className="font-mono font-semibold">{ticketDetail.activation.bc_dc}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">SN ONT: </span>
                      <span className="font-mono font-semibold">{ticketDetail.activation.sn_ont_baru}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">ODP: </span>
                      <span className="font-mono font-semibold">
                        {ticketDetail.activation.odp_real} (P{ticketDetail.activation.port_odp})
                      </span>
                    </div>
                  </div>
                )}

                {(isAdmin || isHelpdesk) &&
                  (ticketDetail.ticket.ticket_type === 'AKTIVASI' ||
                    ticketDetail.ticket.workflow_stage === 'REQ_AKTIVASI' ||
                    ticketDetail.ticket.workflow_stage === 'HD_IN_PROGRESS' ||
                    ticketDetail.ticket.workflow_stage === 'PS_COMPLETED') && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        onOpenChange(false);
                        navigate(`/helpdesk?ticket=${encodeURIComponent(ticketDetail.ticket.id)}`);
                      }}
                      className="w-full h-8 text-[11px] font-semibold border-primary/40 text-primary hover:bg-primary hover:text-white"
                    >
                      Buka di Workspace Helpdesk (Pickup / Chat / PS) →
                    </Button>
                  )}

                {(isAdmin || isServiceArea || isOc3 || isTif || isTsel) &&
                  ticketDetail.ticket.ticket_type === 'KENDALA' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        onOpenChange(false);
                        navigate(`/eskalasi?ticket=${encodeURIComponent(ticketDetail.ticket.id)}`);
                      }}
                      className="w-full h-8 text-[11px] font-semibold border-warning/50 text-warningemphasis dark:text-warning hover:bg-lightwarning"
                    >
                      Buka Review Kendala / Eskalasi →
                    </Button>
                  )}

                {ticketDetail.evidences.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                      Eviden Lapangan ({ticketDetail.evidences.length})
                    </div>
                    <EvidenceThumbnailGrid
                      items={ticketDetail.evidences.map<LightboxMediaItem>((ev) => ({
                        id: ev.id,
                        label: ev.evidence_label,
                        mediaType: ev.media_type,
                        driveFileId: ev.drive_file_id,
                        previewUrl: ev.preview_url,
                        driveUrl: ev.drive_url,
                        createdAt: ev.created_at,
                      }))}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Editable Fields */}
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Status Manual</Label>
                <Select
                  value={statusManual || '__SYSTEM__'}
                  onValueChange={handleStatusChange}
                  disabled={!canEditAdminOnly}
                >
                  <SelectTrigger className="w-full h-10 text-xs">
                    <SelectValue placeholder="Ikuti Sistem" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__SYSTEM__">Ikuti Sistem</SelectItem>
                    <SelectItem value="OGP">OGP</SelectItem>
                    <SelectItem value="PS">PS</SelectItem>
                    <SelectItem value="OPEN">OPEN</SelectItem>
                    <SelectItem value="KENDALA">KENDALA</SelectItem>
                    <SelectItem value="CANCELED">CANCELED</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {showOgpTeamWarn && (
                <div className="px-3 py-2 rounded-lg bg-lightsecondary text-secondaryemphasis dark:text-secondary text-[11px] font-medium">
                  Lengkapi Tim atau Teknisi untuk order OGP.
                </div>
              )}

              {statusManual === 'PS' && (
                <div className="space-y-1.5">
                  <Label htmlFor="psDateManual" className="text-xs font-semibold">
                    Tanggal PS Manual
                  </Label>
                  <Input
                    id="psDateManual"
                    type="datetime-local"
                    disabled={!canEditAdminOnly}
                    value={psDateManualLocal}
                    onChange={(e) => setPsDateManualLocal(e.target.value)}
                    className="h-10 text-xs"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Order Type</Label>
                <SearchableSelect
                  options={crmOptions}
                  value={crmType}
                  onChange={setCrmType}
                  placeholder="Pilih Order Type"
                  disabled={!canEditAdminOnly}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="editOdpInput" className="text-xs font-semibold">
                  ODP
                </Label>
                <Input
                  id="editOdpInput"
                  value={odp}
                  disabled={!canEdit}
                  onChange={(e) => setOdp(e.target.value)}
                  placeholder="ODP-..."
                  className="h-10 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Tim</Label>
                <SearchableSelect
                  options={timOptions}
                  value={timId}
                  onChange={handleTimChange}
                  placeholder="Pilih Tim"
                  disabled={!canEdit}
                />
                {selectedTeamRosterWarn && (
                  <div className="px-3 py-2 rounded-lg bg-lightwarning text-warningemphasis dark:text-warning text-[11px] font-medium">
                    {selectedTeamRosterWarn}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Teknisi</Label>
                <SearchableSelect
                  options={tekOptions}
                  value={tekId}
                  onChange={handleTekChange}
                  placeholder="Pilih Teknisi"
                  disabled={!canEdit}
                />
              </div>

              <div className="space-y-1.5 pt-2 border-t border-border">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">Kendala</Label>
                  {kendalaCatBadge && (
                    <Badge variant="lightWarning" className="text-[10px] px-2 py-0">
                      {kendalaCatBadge}
                    </Badge>
                  )}
                </div>
                <SearchableSelect
                  options={kendalaOptions}
                  value={kendalaSub}
                  onChange={setKendalaSub}
                  placeholder="Pilih Kendala"
                  disabled={!canEdit}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="editKetInput" className="text-xs font-semibold">
                  Keterangan
                </Label>
                <Input
                  id="editKetInput"
                  value={keterangan}
                  disabled={!canEdit}
                  onChange={(e) => setKeterangan(e.target.value)}
                  placeholder="Keterangan..."
                  className="h-10 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="editDetailKendala" className="text-xs font-semibold">
                  Catatan Kendala
                </Label>
                <Textarea
                  id="editDetailKendala"
                  rows={3}
                  value={detailKendala}
                  disabled={!canEdit}
                  onChange={(e) => setDetailKendala(e.target.value)}
                  placeholder="Catatan tambahan..."
                  className="text-xs mt-0"
                />
              </div>
            </div>
          </div>
        )}

        <div className="px-6 py-4 border-t border-border bg-muted/40 flex justify-end gap-2 shrink-0">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Tutup
          </Button>
          {canEdit && (
            <Button type="button" onClick={() => void handleSave()} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Simpan</span>
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default OrderEditDrawer;
