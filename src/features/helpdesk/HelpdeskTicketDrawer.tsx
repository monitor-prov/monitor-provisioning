import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Hand,
  Loader2,
  MessageSquare,
  Ban,
  Pencil,
  RefreshCw,
  ScanLine,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from 'src/components/ui/sheet';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from 'src/components/ui/alert-dialog';
import { Badge } from 'src/components/ui/badge';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import { Skeleton } from 'src/components/ui/skeleton';
import { Textarea } from 'src/components/ui/textarea';
import { StatusBadge } from 'src/components/shared/StatusBadge';
import {
  EvidenceThumbnailGrid,
  type LightboxMediaItem,
} from 'src/components/shared/MediaLightbox';
import { useAuth } from 'src/context/AuthContext';
import { useKawalData } from 'src/context/KawalDataContext';
import { getWorkflowStageMeta, REVISION_FIELD_OPTIONS } from 'src/lib/dispatch-constants';
import { fmtShortDate, getEffectiveStatusInfo, getSystemStatusInfo } from 'src/lib/kawal-logic';
import { buildTodayHistoryEntry } from 'src/lib/team-helpers';
import {
  fetchTicketFullDetailById,
  formatActivationParamsCopyText,
  hdBypassValinsFinalWorkflow,
  hdMarkManualPsWorkflow,
  hdPickupTicketWorkflow,
  hdRejectValinsFinalWorkflow,
  hdRequestRevisionWorkflow,
  hdRequestValinsFinalWorkflow,
  hdRevokeTicketWorkflow,
  sendHelpdeskChatReply,
  syncSystemPsForTicket,
  type TicketFullDetail,
} from 'src/services/supabase/dispatch.service';
import {
  removeRealtimeChannel,
  subscribeTicketLogsRealtime,
} from 'src/services/supabase/realtime.service';
import type { DispatchTicketRecord, OrderRecord } from 'src/types/kawal';

interface HelpdeskTicketDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticket: DispatchTicketRecord | null;
  order: OrderRecord | null;
}

function toDatetimeLocalNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const HelpdeskTicketDrawer = ({
  open,
  onOpenChange,
  ticket,
  order,
}: HelpdeskTicketDrawerProps) => {
  const { session, profile, role, isAdmin, isHelpdesk } = useAuth();
  const { lookups, todayRoster, upsertLocalTicket, patchLocalOrder, markTicketRead } =
    useKawalData();

  const [detail, setDetail] = useState<TicketFullDetail | null>(null);
  const [loading, setLoading] = useState(false);

  const [pickingUp, setPickingUp] = useState(false);
  const [chatText, setChatText] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  const [psDialogOpen, setPsDialogOpen] = useState(false);
  const [psDateLocal, setPsDateLocal] = useState(toDatetimeLocalNow);
  const [markingPs, setMarkingPs] = useState(false);
  const [syncingSysPs, setSyncingSysPs] = useState(false);
  const [reqValinsBusy, setReqValinsBusy] = useState(false);
  const [bypassOpen, setBypassOpen] = useState(false);
  const [bypassValinsId, setBypassValinsId] = useState('');
  const [bypassNote, setBypassNote] = useState('');
  const [bypassBusy, setBypassBusy] = useState(false);
  const [rejectBusy, setRejectBusy] = useState(false);
  const [revOpen, setRevOpen] = useState(false);
  const [revFields, setRevFields] = useState<string[]>([]);
  const [revNote, setRevNote] = useState('');
  const [revBusy, setRevBusy] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState('REVOKE ORDER');
  const [revokeBusy, setRevokeBusy] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);

  const userId = session?.user?.id || '';
  const actorName = profile?.full_name || 'Helpdesk';
  const canActHd = isAdmin || isHelpdesk;

  const loadDetail = useCallback(async () => {
    if (!ticket?.id) return;
    setLoading(true);
    try {
      const res = await fetchTicketFullDetailById(ticket.id);
      if (res) {
        setDetail(res);
        upsertLocalTicket(res.ticket);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memuat detail tiket.');
    } finally {
      setLoading(false);
    }
  }, [ticket?.id, upsertLocalTicket]);

  // Load full detail & clear unread badge when drawer opens
  useEffect(() => {
    if (!open || !ticket?.id) {
      setDetail(null);
      setChatText('');
      return;
    }
    void loadDetail();
    void markTicketRead(ticket.id);
  }, [open, ticket?.id, loadDetail, markTicketRead]);

  // Live subscribe to ticket_logs while drawer is open (instant Telegram Webhook replies!)
  useEffect(() => {
    if (!open || !ticket?.id) return;
    const ch = subscribeTicketLogsRealtime(ticket.id, (newLog) => {
      setDetail((prev) => {
        if (!prev) return prev;
        if (prev.logs.some((x) => x.id === newLog.id)) return prev;
        return { ...prev, logs: [...prev.logs, newLog] };
      });
      if (newLog.source_channel === 'TELEGRAM') {
        toast.info(`Balasan Telegram dari ${newLog.actor_name}`);
      }
    });
    return () => {
      void removeRealtimeChannel(ch);
    };
  }, [open, ticket?.id]);

  // Keep local detail.ticket synced with real-time ticket updates from context
  useEffect(() => {
    if (!ticket || !detail) return;
    if (
      ticket.workflow_stage !== detail.ticket.workflow_stage ||
      ticket.picked_by_hd !== detail.ticket.picked_by_hd ||
      ticket.ps_notified_at !== detail.ticket.ps_notified_at ||
      ticket.valins_final_status !== detail.ticket.valins_final_status
    ) {
      setDetail((prev) => (prev ? { ...prev, ticket } : prev));
    }
  }, [ticket, detail]);

  const activeTk = detail?.ticket || ticket;
  const act = detail?.activation || null;
  const logs = detail?.logs || [];

  useEffect(() => {
    if (logs.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [logs.length]);

  const evidenceItems = useMemo<LightboxMediaItem[]>(
    () =>
      (detail?.evidences || []).map((ev) => ({
        id: ev.id,
        label: ev.evidence_label,
        mediaType: ev.media_type,
        driveFileId: ev.drive_file_id,
        previewUrl: ev.preview_url,
        driveUrl: ev.drive_url,
        createdAt: ev.created_at,
      })),
    [detail?.evidences],
  );

  const effStatusInfo = order ? getEffectiveStatusInfo(order) : null;
  const sysStatusInfo = order ? getSystemStatusInfo(order) : null;
  const stageMeta = getWorkflowStageMeta(activeTk?.workflow_stage);

  const isReqAktivasi = activeTk?.workflow_stage === 'REQ_AKTIVASI';
  const isHdInProgress = activeTk?.workflow_stage === 'HD_IN_PROGRESS';
  const isPsCompleted = activeTk?.workflow_stage === 'PS_COMPLETED';
  const isPickedByOther = Boolean(
    isHdInProgress && activeTk?.picked_by_hd && activeTk.picked_by_hd !== userId && !isAdmin,
  );
  const canChatAndComplete = canActHd && isHdInProgress && !isPickedByOther;
  const valinsStatus = activeTk?.valins_final_status || 'NONE';
  const isValinsCleared = valinsStatus === 'VERIFIED' || valinsStatus === 'BYPASSED';

  const handleRequestValinsFinal = async () => {
    if (!activeTk || reqValinsBusy) return;
    setReqValinsBusy(true);
    try {
      const res = await hdRequestValinsFinalWorkflow({
        ticket: activeTk,
        actorUserId: userId,
        actorName,
        actorRole: role,
      });
      upsertLocalTicket(res.ticket);
      setDetail((prev) => (prev ? { ...prev, ticket: res.ticket } : prev));
      if (res.telegramWarning) toast.warning(`Permintaan tercatat, Telegram gagal: ${res.telegramWarning}`);
      else toast.success('Permintaan Valins Akhir dikirim ke Teknisi & Group Telegram.');
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal meminta Valins Akhir.');
    } finally {
      setReqValinsBusy(false);
    }
  };


  const handleRejectValinsFinal = async () => {
    if (!activeTk || rejectBusy) return;
    setRejectBusy(true);
    try {
      const res = await hdRejectValinsFinalWorkflow({
        ticket: activeTk,
        reason: 'ID Valins pada screenshot tidak sesuai / perlu kirim ulang',
        actorUserId: userId,
        actorName,
        actorRole: role,
      });
      upsertLocalTicket(res.ticket);
      setDetail((prev) => (prev ? { ...prev, ticket: res.ticket } : prev));
      if (res.telegramWarning) toast.warning(`Valins ditolak, Telegram gagal: ${res.telegramWarning}`);
      else toast.success('Valins Akhir ditolak & permintaan kirim ulang dikirim ke Teknisi.');
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menolak Valins Akhir.');
    } finally {
      setRejectBusy(false);
    }
  };


  const toggleRevField = (key: string) => {
    setRevFields((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const handleConfirmRevision = async () => {
    if (!activeTk || revBusy) return;
    if (revFields.length === 0) {
      toast.warning('Pilih minimal 1 parameter.');
      return;
    }
    setRevBusy(true);
    try {
      const res = await hdRequestRevisionWorkflow({
        ticket: activeTk,
        fields: revFields,
        note: revNote,
        actorUserId: userId,
        actorName,
        actorRole: role,
      });
      upsertLocalTicket(res.ticket);
      setDetail((prev) => (prev ? { ...prev, ticket: res.ticket } : prev));
      setRevOpen(false);
      setRevFields([]);
      setRevNote('');
      if (res.telegramWarning) toast.warning(`Permintaan revisi tersimpan, Telegram gagal: ${res.telegramWarning}`);
      else toast.success('Permintaan revisi parameter dikirim ke Teknisi.');
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal meminta revisi.');
    } finally {
      setRevBusy(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!activeTk || revokeBusy) return;
    if (!revokeReason.trim()) {
      toast.warning('Isi alasan Batal ACT / Revoke.');
      return;
    }
    setRevokeBusy(true);
    try {
      const res = await hdRevokeTicketWorkflow({
        ticket: activeTk,
        reason: revokeReason,
        actorUserId: userId,
        actorName,
        actorRole: role,
      });
      upsertLocalTicket(res.ticket);
      setDetail((prev) => (prev ? { ...prev, ticket: res.ticket } : prev));
      setRevokeOpen(false);
      if (res.telegramWarning) toast.warning(`Tiket di-revoke, Telegram gagal: ${res.telegramWarning}`);
      else toast.success('Tiket dibatalkan (REVOKED).');
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membatalkan tiket.');
    } finally {
      setRevokeBusy(false);
    }
  };

  const handleConfirmBypassValins = async () => {
    if (!activeTk || bypassBusy) return;
    if (!bypassValinsId.trim()) {
      toast.warning('Isi ID VALINS manual.');
      return;
    }
    setBypassBusy(true);
    try {
      const res = await hdBypassValinsFinalWorkflow({
        ticket: activeTk,
        manualValinsId: bypassValinsId,
        reason: bypassNote,
        actorUserId: userId,
        actorName,
        actorRole: role,
      });
      upsertLocalTicket(res.ticket);
      setDetail((prev) => (prev ? { ...prev, ticket: res.ticket } : prev));
      setBypassOpen(false);
      setBypassValinsId('');
      setBypassNote('');
      if (res.telegramWarning) toast.warning(`Bypass tersimpan, Telegram gagal: ${res.telegramWarning}`);
      else toast.success('Valins Akhir di-bypass manual (CLEAR).');
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal bypass Valins.');
    } finally {
      setBypassBusy(false);
    }
  };

  const handlePickup = async () => {
    if (!activeTk || !canActHd || pickingUp) return;
    setPickingUp(true);
    try {
      const res = await hdPickupTicketWorkflow(activeTk);
      upsertLocalTicket(res.ticket);
      setDetail((prev) => (prev ? { ...prev, ticket: res.ticket } : prev));
      if (res.telegramWarning) {
        toast.warning(`Tiket berhasil di-pickup, tetapi reply Telegram gagal: ${res.telegramWarning}`);
      } else {
        toast.success(`Tiket ${res.ticket.ticket_no} berhasil diambil & di-reply ke Group.`);
      }
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal pickup tiket.');
      await loadDetail();
    } finally {
      setPickingUp(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTk || !chatText.trim() || sendingChat || !canActHd) return;

    setSendingChat(true);
    try {
      const res = await sendHelpdeskChatReply({
        ticket: activeTk,
        message: chatText,
        actorUserId: userId,
        actorName,
        actorRole: role,
      });
      setChatText('');
      if (res.telegramWarning) {
        toast.warning(`Pesan dicatat di log, tetapi gagal ke Telegram: ${res.telegramWarning}`);
      } else {
        toast.success('Pesan dikirim ke Group Telegram & tersimpan di Log.');
      }
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim pesan.');
    } finally {
      setSendingChat(false);
    }
  };

  const handleConfirmManualPs = async () => {
    if (!activeTk || markingPs) return;
    setMarkingPs(true);
    try {
      const parsed = psDateLocal ? new Date(psDateLocal) : new Date();
      const psIso = isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();

      let histEntry = null;
      if (order) {
        const previewOrder: OrderRecord = {
          ...order,
          status_manual: 'PS',
          ps_date_manual: psIso,
          updated_at: new Date().toISOString(),
        };
        const built = buildTodayHistoryEntry(previewOrder, lookups, todayRoster);
        histEntry = !built.unassign ? built : null;
      }

      const res = await hdMarkManualPsWorkflow({
        ticket: activeTk,
        order,
        psDateIso: psIso,
        historyEntry: histEntry,
      });

      upsertLocalTicket(res.ticket);
      if (res.nextOrder) {
        patchLocalOrder(res.nextOrder.sc_normalized, res.nextOrder, histEntry, true);
      }

      setPsDialogOpen(false);
      if (res.telegramWarning) {
        toast.warning(`Order ditandai PS, tetapi reply Telegram gagal: ${res.telegramWarning}`);
      } else if (res.skippedTelegram) {
        toast.info('Order ditandai PS (notifikasi Telegram sudah terkirim lebih dulu dari sistem).');
      } else {
        toast.success(`Tiket ${res.ticket.ticket_no} selesai PS & notifikasi dikirim ke Group.`);
      }
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menandai PS.');
    } finally {
      setMarkingPs(false);
    }
  };

  const handleSyncSystemPs = async () => {
    if (!activeTk || !sysStatusInfo || sysStatusInfo.status !== 'PS' || syncingSysPs) return;
    const src = sysStatusInfo.source;
    if (src !== 'BIMA' && src !== 'KPRO' && src !== 'XPRO') return;

    setSyncingSysPs(true);
    try {
      const res = await syncSystemPsForTicket(activeTk.id, src);
      if (res.skipped) {
        toast.info('Notifikasi PS sistem sudah pernah terkirim sebelumnya.');
      } else {
        toast.success(`Status PS dari ${src} dikonfirmasi & notifikasi dikirim ke Group Telegram.`);
      }
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyinkronkan PS sistem.');
    } finally {
      setSyncingSysPs(false);
    }
  };

  const handleCopyParams = async () => {
    if (!activeTk || !act) return;
    const text = formatActivationParamsCopyText(activeTk, act, order);
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Seluruh parameter aktivasi disalin ke clipboard.');
    } catch {
      toast.info('Salin parameter secara manual.');
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-[580px] p-0 flex flex-col bg-card border-l border-border"
        >
          {/* Header */}
          <SheetHeader className="px-5 py-4 border-b border-border shrink-0 text-left">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={stageMeta.badgeVariant} className="text-[10px] font-bold">
                    {stageMeta.label}
                  </Badge>
                  {activeTk?.service_area && (
                    <Badge variant="lightPrimary" className="text-[10px] font-semibold">
                      {activeTk.service_area}
                    </Badge>
                  )}
                  {effStatusInfo && <StatusBadge status={effStatusInfo.status} />}
                </div>
                <SheetTitle className="font-mono text-sm sm:text-base font-bold text-foreground truncate mt-1.5">
                  {activeTk?.ticket_no || 'Tiket Aktivasi'} • {activeTk?.sc_normalized || ''}
                </SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground truncate mt-0.5">
                  {order?.customer_name || '-'}
                  {activeTk?.wo_number ? ` • ${activeTk.wo_number}` : ''}
                  {order?.workzone ? ` • STO ${order.workzone}` : ''}
                </SheetDescription>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadDetail()}
                  title="Muat ulang tiket"
                  className="ta-icon-halo w-8 h-8"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  aria-label="Tutup panel tiket"
                  className="ta-icon-halo w-8 h-8"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Action Banner: Pickup / Process / PS */}
            {activeTk && (
              <div className="pt-3 mt-1 flex flex-wrap items-center justify-between gap-2">
                {isReqAktivasi && canActHd && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={pickingUp}
                    onClick={() => void handlePickup()}
                    className="w-full h-9 text-xs font-semibold gap-1.5 shadow-sm"
                  >
                    {pickingUp ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Hand className="h-4 w-4" />
                    )}
                    <span>Pickup Tiket Ini &amp; Reply ke Group Telegram</span>
                  </Button>
                )}

                {isHdInProgress && (
                  <div className="w-full flex flex-wrap items-center justify-between gap-2 rounded-xl bg-lightinfo/60 border border-info/30 px-3 py-2">
                    <div className="text-[11.5px]">
                      <span className="text-muted-foreground">PIC Helpdesk: </span>
                      <strong className="text-foreground">
                        {activeTk.picked_by_hd_name || '-'}
                      </strong>
                      {activeTk.picked_at && (
                        <span className="text-[10.5px] text-muted-foreground font-mono ml-1.5">
                          ({fmtShortDate(activeTk.picked_at)})
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {sysStatusInfo?.status === 'PS' &&
                        (sysStatusInfo.source === 'BIMA' ||
                          sysStatusInfo.source === 'KPRO' ||
                          sysStatusInfo.source === 'XPRO') && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={syncingSysPs}
                            onClick={() => void handleSyncSystemPs()}
                            className="h-8 px-3 text-[11px] font-semibold gap-1 bg-primary text-white"
                          >
                            {syncingSysPs ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            <span>Kirim Notif PS ({sysStatusInfo.source})</span>
                          </Button>
                        )}

                      {canChatAndComplete && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={!isValinsCleared}
                          title={!isValinsCleared ? 'Tunggu Valins Akhir COCOK atau Bypass Manual' : 'Tandai PS Manual'}
                          onClick={() => {
                            setPsDateLocal(toDatetimeLocalNow());
                            setPsDialogOpen(true);
                          }}
                          className="h-8 px-3 text-[11px] font-semibold gap-1 bg-success hover:bg-successemphasis text-[#0a2e28] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Tandai PS Manual</span>
                        </Button>
                      )}
                      {canChatAndComplete && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setRevFields(activeTk?.revision_requested_fields || []);
                              setRevNote(activeTk?.revision_note || '');
                              setRevOpen(true);
                            }}
                            className="h-8 px-2.5 text-[11px] font-semibold gap-1 border-primary/40 text-primary hover:bg-lightprimary"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Revisi</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setRevokeReason('REVOKE ORDER');
                              setRevokeOpen(true);
                            }}
                            className="h-8 px-2.5 text-[11px] font-semibold gap-1 border-error/45 text-error hover:bg-lighterror"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>Revoke</span>
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {isPsCompleted && (
                  <div className="w-full rounded-xl bg-lightsuccess/70 border border-success/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-successemphasis dark:text-success">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        Aktivasi Selesai PS ({activeTk.ps_source || 'PS'})
                      </span>
                    </div>
                    {activeTk.ps_completed_at && (
                      <span className="font-mono text-[10.5px]">
                        {fmtShortDate(activeTk.ps_completed_at)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </SheetHeader>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
            {loading && !detail ? (
              <div className="space-y-3">
                <Skeleton className="h-32 w-full rounded-xl" />
                <Skeleton className="h-28 w-full rounded-xl" />
                <Skeleton className="h-36 w-full rounded-xl" />
              </div>
            ) : (
              <>
                {/* Panel Valins Akhir & OCR */}
                {activeTk && isHdInProgress && (
                  <div className="rounded-xl border border-border bg-muted/35 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                        <ScanLine className="h-3.5 w-3.5 text-primary" />
                        <span>Valins Akhir (OCR)</span>
                      </div>
                      <Badge
                        variant={
                          valinsStatus === 'VERIFIED' || valinsStatus === 'BYPASSED'
                            ? 'lightSuccess'
                            : valinsStatus === 'MISMATCH'
                              ? 'lightError'
                              : valinsStatus === 'REQUESTED'
                                ? 'lightWarning'
                                : 'gray'
                        }
                        className="text-[10px] font-bold"
                      >
                        {valinsStatus === 'VERIFIED'
                          ? 'COCOK (OCR)'
                          : valinsStatus === 'BYPASSED'
                            ? 'BYPASS MANUAL'
                            : valinsStatus === 'MISMATCH'
                              ? 'TIDAK COCOK'
                              : valinsStatus === 'REQUESTED'
                                ? 'MENUNGGU TEKNISI'
                                : 'BELUM DIMINTA'}
                      </Badge>
                    </div>

                    {valinsStatus === 'VERIFIED' && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] text-successemphasis dark:text-success font-medium">
                          ID Awal: <strong className="font-mono">{act?.id_valins || '-'}</strong> • OCR:{' '}
                          <strong className="font-mono">{activeTk.valins_final_ocr_id}</strong>
                          {activeTk.valins_final_ocr_status ? ` (${activeTk.valins_final_ocr_status})` : ''}
                        </div>
                        {canChatAndComplete && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={rejectBusy}
                            onClick={() => void handleRejectValinsFinal()}
                            className="h-7 px-2.5 text-[10.5px] font-semibold border-error/50 text-error hover:bg-lighterror"
                          >
                            {rejectBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Tolak / Minta Ulang'}
                          </Button>
                        )}
                      </div>
                    )}
                    {valinsStatus === 'MISMATCH' && (
                      <div className="text-[11px] text-error font-medium">
                        OCR terbaca <strong className="font-mono">{activeTk.valins_final_ocr_id || '-'}</strong> (seharusnya <strong className="font-mono">{act?.id_valins || '-'}</strong>). Menunggu kirim ulang teknisi.
                      </div>
                    )}
                    {valinsStatus === 'BYPASSED' && (
                      <div className="text-[11px] text-successemphasis dark:text-success font-medium">
                        Bypass oleh <strong>{activeTk.valins_final_bypassed_by_name}</strong> — ID:{' '}
                        <strong className="font-mono">{activeTk.valins_final_manual_id}</strong>
                        {activeTk.valins_final_bypass_note ? ` (${activeTk.valins_final_bypass_note})` : ''}
                      </div>
                    )}

                    {canChatAndComplete && !isValinsCleared && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          disabled={reqValinsBusy}
                          onClick={() => void handleRequestValinsFinal()}
                          className="h-8 px-3 text-[11px] font-semibold gap-1.5"
                        >
                          {reqValinsBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ScanLine className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {valinsStatus === 'REQUESTED' || valinsStatus === 'MISMATCH'
                              ? 'Minta Ulang Valins Akhir'
                              : 'Minta Valins Akhir'}
                          </span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setBypassValinsId(act?.id_valins || '');
                            setBypassNote('');
                            setBypassOpen(true);
                          }}
                          className="h-8 px-3 text-[11px] font-semibold gap-1 border-warning/50 text-warningemphasis dark:text-warning hover:bg-lightwarning"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Bypass Manual</span>
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {/* System Status Info Banner */}
                {sysStatusInfo && (
                  <div className="rounded-xl bg-muted/60 border border-border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    <div>
                      <span className="text-muted-foreground">Status Sistem BIMA/KPRO/XPRO: </span>
                      <strong className="text-foreground">
                        {sysStatusInfo.status} ({sysStatusInfo.source})
                      </strong>
                    </div>
                    <span className="text-[10.5px] text-muted-foreground">
                      Auto-Notif PS aktif (First-Wins)
                    </span>
                  </div>
                )}

                {/* 24 Parameter Aktivasi */}
                {act && (
                  <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
                        Parameter Aktivasi Teknisi
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCopyParams()}
                        className="h-7 px-2.5 text-[11px] gap-1"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Salin Semua</span>
                      </Button>
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11.5px]">
                      <div>
                        <div className="text-[10px] text-muted-foreground">ID VALINS</div>
                        <div className="font-mono font-bold text-foreground">{act.id_valins}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">JENIS ORDER</div>
                        <div className="font-semibold text-foreground">{act.jenis_order || '-'}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">ODP SISTEM</div>
                        <div className="font-mono text-muted-foreground">
                          {order?.odp_system || '-'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">ODP REAL / PORT / IDLE</div>
                        <div className="font-mono font-bold text-foreground">
                          {act.odp_real} • P{act.port_odp} (Idle {act.sisa_port_idle})
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">BC DC</div>
                        <div className="font-mono font-bold text-primary">{act.bc_dc}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">SN ONT LAMA</div>
                        <div className="font-mono text-foreground">{act.sn_ont_lama || '-'}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">SN ONT BARU</div>
                        <div className="font-mono font-bold text-foreground">{act.sn_ont_baru}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">TIM / MITRA</div>
                        <div className="font-semibold text-foreground">
                          {act.nama_tim || activeTk?.tim_nama || '-'}
                          {act.mitra ? ` (${act.mitra})` : ''}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">TEKNISI 1 / 2</div>
                        <div className="font-semibold text-foreground">
                          {[act.nama_teknisi_1, act.nama_teknisi_2].filter(Boolean).join(' / ') || '-'}
                        </div>
                      </div>
                    </div>

                    {/* Optional Devices & SMOOA */}
                    {(act.stb_id || act.ip_cam || act.wifi_ext || act.nomor_smooa.length > 0) && (
                      <div className="pt-2.5 border-t border-border/70 grid grid-cols-2 gap-2 text-[11px]">
                        {act.stb_id && (
                          <div>
                            <span className="text-muted-foreground">STB ID: </span>
                            <span className="font-mono font-semibold">{act.stb_id}</span>
                          </div>
                        )}
                        {act.ip_cam && (
                          <div>
                            <span className="text-muted-foreground">IP CAM: </span>
                            <span className="font-mono font-semibold">{act.ip_cam}</span>
                          </div>
                        )}
                        {act.wifi_ext && (
                          <div>
                            <span className="text-muted-foreground">WIFI EXT: </span>
                            <span className="font-mono font-semibold">{act.wifi_ext}</span>
                          </div>
                        )}
                        {act.nomor_smooa.length > 0 && (
                          <div className="col-span-2">
                            <span className="text-muted-foreground">NOMOR SMOOA: </span>
                            <span className="font-mono font-semibold">
                              {act.nomor_smooa.join(', ')}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Material Pills */}
                    {(() => {
                      const mats = [
                        ['DC', act.dc],
                        ['SOC', act.soc],
                        ['PRECON', act.precon],
                        ['SCLAM', act.sclam],
                        ['BREKET', act.breket],
                        ['OTP', act.otp],
                        ['PREKSO', act.prekso],
                        ['T7', act.t7],
                        ['ACC TIANG', act.ass_tiang],
                      ].filter(([, v]) => Boolean(v));
                      if (mats.length === 0) return null;
                      return (
                        <div className="pt-2.5 border-t border-border/70 flex flex-wrap gap-1.5">
                          {mats.map(([lbl, val]) => (
                            <span
                              key={lbl}
                              className="px-2 py-0.5 rounded-md bg-card border border-border text-[10.5px] font-mono"
                            >
                              <span className="text-muted-foreground">{lbl}:</span>{' '}
                              <strong className="text-foreground">{val}</strong>
                            </span>
                          ))}
                        </div>
                      );
                    })()}

                    {/* Coordinates, Distance & Address */}
                    {(act.odp_lat != null || act.cust_lat != null || act.alamat) && (
                      <div className="pt-2.5 border-t border-border/70 space-y-1 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-muted-foreground">
                            ODP:{' '}
                            <strong className="text-foreground">
                              {act.odp_lat != null && act.odp_lng != null
                                ? `${act.odp_lat.toFixed(6)},${act.odp_lng.toFixed(6)}`
                                : '-'}
                            </strong>
                          </span>
                          {act.distance_meters != null && (
                            <Badge variant="lightPrimary" className="text-[10px] font-mono">
                              Jarak: {act.distance_meters} m
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-muted-foreground">
                            Rumah:{' '}
                            <strong className="text-foreground">
                              {act.cust_lat != null && act.cust_lng != null
                                ? `${act.cust_lat.toFixed(6)},${act.cust_lng.toFixed(6)}`
                                : '-'}
                            </strong>
                          </span>
                          {act.cust_lat != null && act.cust_lng != null && (
                            <a
                              href={`https://www.google.com/maps?q=${act.cust_lat.toFixed(6)},${act.cust_lng.toFixed(6)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary font-semibold inline-flex items-center gap-1 hover:underline"
                            >
                              <span>Buka Maps</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        {act.alamat && (
                          <div className="text-muted-foreground pt-0.5">{act.alamat}</div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Evidence Lightbox Grid */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Eviden Lapangan ({evidenceItems.length})
                  </div>
                  <EvidenceThumbnailGrid items={evidenceItems} />
                </div>

                {/* Real-Time 2-Way Communication Log */}
                <div className="space-y-2.5 pt-3 border-t border-border">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <MessageSquare className="h-3.5 w-3.5 text-primary" />
                      <span>Log Transaksi &amp; Chat 2 Arah ({logs.length})</span>
                    </div>
                    <Badge variant="lightSuccess" className="text-[9.5px] font-semibold">
                      Live Webhook
                    </Badge>
                  </div>

                  {logs.length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3">
                      Belum ada catatan komunikasi.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
                      {logs.map((lg) => {
                        const isHdMsg = lg.actor_role === 'helpdesk' || lg.actor_role === 'admin';
                        const isSystem = lg.source_channel === 'SYSTEM';
                        return (
                          <div
                            key={lg.id}
                            className={`rounded-xl px-3 py-2 border text-[11.5px] ${
                              isSystem
                                ? 'bg-muted/70 border-border text-center'
                                : isHdMsg
                                  ? 'bg-lightprimary/45 border-primary/25 ml-6'
                                  : 'bg-muted/50 border-border mr-6'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground mb-0.5">
                              <span className="font-bold text-foreground truncate">
                                {lg.actor_name}{' '}
                                <span className="uppercase text-muted-foreground font-semibold">
                                  ({lg.actor_role})
                                </span>
                              </span>
                              <div className="flex items-center gap-1 shrink-0 font-mono">
                                <span
                                  className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                                    lg.source_channel === 'TELEGRAM'
                                      ? 'bg-lightinfo text-info'
                                      : 'bg-background/80 border border-border text-muted-foreground'
                                  }`}
                                >
                                  {lg.source_channel}
                                </span>
                                <span>{fmtShortDate(lg.created_at)}</span>
                              </div>
                            </div>
                            <div className="text-foreground whitespace-pre-wrap break-words">
                              {lg.message || lg.action_type}
                            </div>
                          </div>
                        );
                      })}
                      <div ref={chatEndRef} />
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Sticky 2-Way Reply Form (HD -> Group Telegram Reply) */}
          {activeTk && canActHd && !isPsCompleted && (
            <form
              onSubmit={handleSendChat}
              className="px-5 py-3.5 border-t border-border bg-card shrink-0 space-y-2"
            >
              {isReqAktivasi && (
                <div className="text-[11px] text-warningemphasis dark:text-warning font-medium">
                  Pickup tiket terlebih dahulu sebelum memproses aktivasi atau mengirim pesan ke Group.
                </div>
              )}
              {isPickedByOther && (
                <div className="text-[11px] text-error font-medium">
                  Tiket ini sedang ditangani oleh {activeTk.picked_by_hd_name}.
                </div>
              )}
              <div className="flex items-end gap-2">
                <Textarea
                  rows={2}
                  disabled={sendingChat || !canChatAndComplete}
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (chatText.trim() && canChatAndComplete && !sendingChat) {
                        void handleSendChat(e as unknown as React.FormEvent);
                      }
                    }
                  }}
                  placeholder={
                    canChatAndComplete
                      ? 'Ketik komentar untuk teknisi (otomatis reply pesan tiket di Group Telegram)...'
                      : 'Pickup tiket untuk mengaktifkan chat 2 arah'
                  }
                  className="text-xs resize-none flex-1 min-h-[44px]"
                />
                <Button
                  type="submit"
                  disabled={sendingChat || !chatText.trim() || !canChatAndComplete}
                  className="h-11 px-4 text-xs font-semibold gap-1.5 shrink-0"
                >
                  {sendingChat ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span>Kirim ke Group</span>
                </Button>
              </div>
            </form>
          )}
        </SheetContent>
      </Sheet>

      {/* Manual PS Confirmation Dialog */}
      <AlertDialog open={psDialogOpen} onOpenChange={(v) => !markingPs && setPsDialogOpen(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Tandai PS Manual — {activeTk?.ticket_no}?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs">
              Order <strong className="font-mono">{activeTk?.sc_normalized}</strong> akan diubah ke
              status <strong>PS (Manual HD)</strong> dan Bot akan otomatis me-reply pesan permintaan
              aktivasi di Group Telegram (dijamin 1x, anti-dobel dengan update BIMA/KPRO/XPRO).
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-1.5 py-1">
            <Label htmlFor="hdPsDateInput" className="text-xs font-semibold">
              Tanggal &amp; Jam PS
            </Label>
            <Input
              id="hdPsDateInput"
              type="datetime-local"
              value={psDateLocal}
              onChange={(e) => setPsDateLocal(e.target.value)}
              className="h-10 text-xs font-mono"
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={markingPs}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={markingPs}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmManualPs();
              }}
              className="bg-success hover:bg-successemphasis text-[#0a2e28] font-bold"
            >
              {markingPs && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Konfirmasi PS &amp; Reply Telegram</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bypass Valins Manual Dialog (HD & Admin) */}
      <AlertDialog open={bypassOpen} onOpenChange={(v) => !bypassBusy && setBypassOpen(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bypass Valins Akhir Manual</AlertDialogTitle>
            <AlertDialogDescription className="text-xs">
              Gunakan jika aplikasi Valins sedang kendala. Tiket akan dianggap CLEAR dan kunci order teknisi langsung terbuka.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">ID VALINS Manual *</Label>
              <Input
                value={bypassValinsId}
                onChange={(e) => setBypassValinsId(e.target.value)}
                placeholder="Masukkan ID Valins"
                className="h-9 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Alasan Bypass</Label>
              <Input
                value={bypassNote}
                onChange={(e) => setBypassNote(e.target.value)}
                placeholder="Contoh: Aplikasi Valins error / timeout"
                className="h-9 text-xs"
              />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bypassBusy}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={bypassBusy}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmBypassValins();
              }}
              className="bg-primary text-white font-semibold"
            >
              {bypassBusy && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Konfirmasi Bypass</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog Minta Revisi Parameter Parsial */}
      <AlertDialog open={revOpen} onOpenChange={(v) => !revBusy && setRevOpen(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Minta Revisi Parameter</AlertDialogTitle>
            <AlertDialogDescription className="text-xs">
              Teknisi hanya perlu memperbaiki parameter yang dipilih tanpa mengunggah ulang 10 foto eviden.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 py-1">
            <div className="grid grid-cols-2 gap-2">
              {REVISION_FIELD_OPTIONS.map((opt) => {
                const checked = revFields.includes(opt.key);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => toggleRevField(opt.key)}
                    className={`px-2.5 py-2 rounded-lg border text-left text-xs font-semibold transition-colors ${
                      checked
                        ? 'bg-lightprimary border-primary text-primary'
                        : 'bg-muted/40 border-border text-foreground hover:border-primary/40'
                    }`}
                  >
                    {checked ? '✓ ' : ''}
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Catatan untuk Teknisi</Label>
              <Input
                value={revNote}
                onChange={(e) => setRevNote(e.target.value)}
                placeholder="Contoh: SN ONT kurang 1 digit"
                className="h-9 text-xs"
              />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revBusy}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={revBusy}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmRevision();
              }}
              className="bg-primary text-white font-semibold"
            >
              {revBusy && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Kirim Permintaan Revisi</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog Batal ACT / Revoke */}
      <AlertDialog open={revokeOpen} onOpenChange={(v) => !revokeBusy && setRevokeOpen(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Batal ACT / Revoke Tiket</AlertDialogTitle>
            <AlertDialogDescription className="text-xs">
              Tiket akan ditutup (REVOKED) dan kunci order teknisi otomatis terbuka.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1 py-1">
            <Label className="text-xs font-semibold">Alasan Batal / Revoke *</Label>
            <Input
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="REVOKE ORDER"
              className="h-9 text-xs"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revokeBusy}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={revokeBusy}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmRevoke();
              }}
              className="bg-error text-white font-semibold"
            >
              {revokeBusy && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Konfirmasi Revoke</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default HelpdeskTicketDrawer;
