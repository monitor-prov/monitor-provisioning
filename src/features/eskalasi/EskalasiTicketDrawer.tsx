import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Loader2,
  MapPin,
  RefreshCw,
  RotateCcw,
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
import { Badge } from 'src/components/ui/badge';
import { Button } from 'src/components/ui/button';
import { Label } from 'src/components/ui/label';
import { Skeleton } from 'src/components/ui/skeleton';
import { Textarea } from 'src/components/ui/textarea';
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
import { useAuth } from 'src/context/AuthContext';
import { useKawalData } from 'src/context/KawalDataContext';
import { getWorkflowStageMeta } from 'src/lib/dispatch-constants';
import { fmtShortDate, getEffectiveStatusInfo } from 'src/lib/kawal-logic';
import {
  fetchTicketFullDetailById,
  oc3TifReviewWorkflow,
  saReviewKendalaWorkflow,
  tselReviewWorkflow,
  type Oc3TifDecision,
  type SaKendalaDecision,
  type TicketFullDetail,
  type TselDecision,
} from 'src/services/supabase/dispatch.service';
import type { DispatchTicketRecord, OrderRecord } from 'src/types/kawal';

interface EskalasiTicketDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticket: DispatchTicketRecord | null;
  order: OrderRecord | null;
}

const EskalasiTicketDrawer = ({
  open,
  onOpenChange,
  ticket,
  order,
}: EskalasiTicketDrawerProps) => {
  const { session, profile, role, isAdmin, isServiceArea, isOc3, isTif, isTsel } = useAuth();
  const { upsertLocalTicket, markTicketRead } = useKawalData();
  const navigate = useNavigate();

  const [detail, setDetail] = useState<TicketFullDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState('');
  const [jtType, setJtType] = useState<'PT2' | 'PT3' | 'PT4'>('PT2');
  const [submitting, setSubmitting] = useState(false);

  const userId = session?.user?.id || '';
  const actorName = profile?.full_name || role.toUpperCase();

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
      toast.error(err instanceof Error ? err.message : 'Gagal memuat tiket.');
    } finally {
      setLoading(false);
    }
  }, [ticket?.id, upsertLocalTicket]);

  useEffect(() => {
    if (!open || !ticket?.id) {
      setDetail(null);
      setNote('');
      return;
    }
    void loadDetail();
    void markTicketRead(ticket.id);
  }, [open, ticket?.id, loadDetail, markTicketRead]);

  const activeTk = detail?.ticket || ticket;
  const logs = detail?.logs || [];
  const stageMeta = getWorkflowStageMeta(activeTk?.workflow_stage);
  const effStatusInfo = order ? getEffectiveStatusInfo(order) : null;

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

  const stage = activeTk?.workflow_stage;
  const canSaReview = Boolean((isAdmin || isServiceArea) && stage === 'KENDALA_REVIEW_SA');
  const canSaReassign = Boolean((isAdmin || isServiceArea) && stage === 'RETURNED_TO_SA');
  const canOc3TifReview = Boolean((isAdmin || isOc3 || isTif) && stage === 'ESCALATED_OC3_TIF');
  const canTselReview = Boolean(
    (isAdmin || isTsel) &&
      (stage === 'ESCALATED_TSEL_CUST_IZIN' ||
        stage === 'ESCALATED_TSEL_JT' ||
        stage === 'ESCALATED_TSEL_CANCEL'),
  );

  const handleSaDecision = async (decision: SaKendalaDecision) => {
    if (!activeTk || submitting) return;
    if (decision === 'RETURN_TECH' && !note.trim()) {
      toast.warning('Isi catatan alasan return ke teknisi.');
      return;
    }
    setSubmitting(true);
    try {
      const updated = await saReviewKendalaWorkflow({
        ticket: activeTk,
        decision,
        note,
        actorUserId: userId,
        actorName,
        actorRole: role,
      });
      upsertLocalTicket(updated);
      setNote('');
      toast.success('Review SA tersimpan.');
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan review SA.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOc3TifDecision = async (decision: Oc3TifDecision) => {
    if (!activeTk || submitting) return;
    if (!note.trim()) {
      toast.warning('Isi catatan review OC3/TIF.');
      return;
    }
    setSubmitting(true);
    try {
      const updated = await oc3TifReviewWorkflow({
        ticket: activeTk,
        decision,
        jtType: decision === 'ESCALATE_TSEL_JT' ? jtType : null,
        note,
        actorUserId: userId,
        actorName,
        actorRole: role,
      });
      upsertLocalTicket(updated);
      setNote('');
      toast.success('Review OC3/TIF tersimpan.');
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan review.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTselDecision = async (decision: TselDecision) => {
    if (!activeTk || submitting) return;
    if (!note.trim()) {
      toast.warning('Isi catatan keputusan TSEL.');
      return;
    }
    setSubmitting(true);
    try {
      const updated = await tselReviewWorkflow({
        ticket: activeTk,
        decision,
        note,
        actorUserId: userId,
        actorName,
        actorRole: role,
      });
      upsertLocalTicket(updated);
      setNote('');
      toast.success(
        decision === 'CANCLWORK'
          ? 'Rekomendasi CANCLWORK tercatat (menunggu update sistem).'
          : 'Tiket dikembalikan ke Service Area.',
      );
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan keputusan TSEL.');
    } finally {
      setSubmitting(false);
    }
  };

  const hasCoords = order?.latitude_ins != null && order?.longitude_ins != null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[560px] p-0 flex flex-col bg-card border-l border-border"
      >
        <SheetHeader className="px-5 py-4 border-b border-border shrink-0 text-left">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={stageMeta.badgeVariant} className="text-[10px] font-bold">
                  {stageMeta.label}
                </Badge>
                {activeTk?.jt_type && (
                  <Badge variant="lightError" className="text-[10px] font-bold">
                    JT {activeTk.jt_type}
                  </Badge>
                )}
                {effStatusInfo && <StatusBadge status={effStatusInfo.status} />}
              </div>
              <SheetTitle className="font-mono text-sm sm:text-base font-bold text-foreground truncate mt-1.5">
                {activeTk?.ticket_no} • {activeTk?.sc_normalized}
              </SheetTitle>
              <SheetDescription className="text-xs text-muted-foreground truncate mt-0.5">
                {order?.customer_name || '-'} • {activeTk?.service_area}
                {order?.workzone ? ` / ${order.workzone}` : ''}
              </SheetDescription>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadDetail()}
                className="ta-icon-halo w-8 h-8"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="ta-icon-halo w-8 h-8"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
          {loading && !detail ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
          ) : (
            <>
              {/* Info Order & Kendala */}
              <div className="rounded-xl border border-warning/35 bg-lightwarning/25 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-warningemphasis dark:text-warning">
                    {activeTk?.kendala_sub || '-'}
                    {activeTk?.kendala_kategori ? ` (${activeTk.kendala_kategori})` : ''}
                  </span>
                  <span className="text-[10.5px] text-muted-foreground">
                    Tim: <strong className="text-foreground">{activeTk?.tim_nama || '-'}</strong>
                  </span>
                </div>
                {activeTk?.kendala_keterangan && (
                  <div className="text-foreground">{activeTk.kendala_keterangan}</div>
                )}
                {activeTk?.kendala_catatan && (
                  <div className="text-muted-foreground">{activeTk.kendala_catatan}</div>
                )}
                <div className="pt-2 border-t border-border/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>
                    Dilaporkan: <strong className="text-foreground">{activeTk?.submitted_by_name || '-'}</strong>
                    {activeTk?.submitted_at ? ` • ${fmtShortDate(activeTk.submitted_at)}` : ''}
                  </span>
                  {hasCoords && (
                    <a
                      href={`https://www.google.com/maps?q=${order.latitude_ins},${order.longitude_ins}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      <span>Lokasi Installasi</span>
                    </a>
                  )}
                </div>
              </div>

              {/* Ringkasan Approval */}
              {(activeTk?.sa_reviewed_at || activeTk?.oc3_tif_reviewed_at || activeTk?.tsel_reviewed_at) && (
                <div className="rounded-xl border border-border bg-muted/40 p-3.5 space-y-1.5 text-[11px]">
                  <div className="font-bold uppercase text-[10px] tracking-wider text-muted-foreground">
                    Riwayat Approval
                  </div>
                  {activeTk.sa_reviewed_at && (
                    <div>
                      <span className="font-semibold text-foreground">SA:</span>{' '}
                      {activeTk.sa_reviewed_by_name || 'Service Area'} ({fmtShortDate(activeTk.sa_reviewed_at)})
                      {activeTk.sa_review_note ? ` — ${activeTk.sa_review_note}` : ''}
                    </div>
                  )}
                  {activeTk.oc3_tif_reviewed_at && (
                    <div>
                      <span className="font-semibold text-foreground uppercase">
                        {activeTk.oc3_tif_reviewed_role || 'OC3/TIF'}:
                      </span>{' '}
                      {activeTk.oc3_tif_reviewed_by_name || 'Reviewer'} ({fmtShortDate(activeTk.oc3_tif_reviewed_at)})
                      {activeTk.oc3_tif_note ? ` — ${activeTk.oc3_tif_note}` : ''}
                    </div>
                  )}
                  {activeTk.tsel_reviewed_at && (
                    <div>
                      <span className="font-semibold text-foreground">TSEL:</span>{' '}
                      {activeTk.tsel_reviewed_by_name || 'TSEL'} ({fmtShortDate(activeTk.tsel_reviewed_at)})
                      {activeTk.tsel_note ? ` — ${activeTk.tsel_note}` : ''}
                    </div>
                  )}
                </div>
              )}

              {/* Eviden Lightbox */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Eviden ({evidenceItems.length})
                </div>
                <EvidenceThumbnailGrid items={evidenceItems} />
              </div>

              {/* Panel Aksi Sesuai Role & Stage */}
              {(canSaReview || canOc3TifReview || canTselReview) && (
                <div className="rounded-xl border border-primary/30 bg-lightprimary/15 p-4 space-y-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
                    {canSaReview
                      ? 'Validasi Service Area'
                      : canOc3TifReview
                        ? 'Review OC3 / TIF'
                        : 'Keputusan TSEL'}
                  </div>

                  {canOc3TifReview && (
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Tipe JT (jika perlu JT)</Label>
                      <Select value={jtType} onValueChange={(v) => setJtType(v as 'PT2' | 'PT3' | 'PT4')}>
                        <SelectTrigger className="h-9 text-xs bg-card">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PT2">PT2</SelectItem>
                          <SelectItem value="PT3">PT3</SelectItem>
                          <SelectItem value="PT4">PT4</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Catatan Review</Label>
                    <Textarea
                      rows={3}
                      disabled={submitting}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Masukkan catatan validasi / solusi / alasan..."
                      className="text-xs resize-none bg-card"
                    />
                  </div>

                  {canSaReview && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={submitting}
                        onClick={() => void handleSaDecision('RETURN_TECH')}
                        className="h-9 text-[11px] font-semibold gap-1 border-error/50 text-error hover:bg-lighterror"
                      >
                        {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                        <span>Return Teknisi</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={submitting}
                        onClick={() => void handleSaDecision('ESCALATE_OC3_TIF')}
                        className="h-9 text-[11px] font-semibold gap-1"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                        <span>Valid → OC3/TIF</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={submitting}
                        onClick={() => void handleSaDecision('ESCALATE_TSEL_CUST_IZIN')}
                        className="h-9 text-[11px] font-semibold gap-1 border-warning/50 text-warningemphasis dark:text-warning hover:bg-lightwarning"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                        <span>Plg/Izin → TSEL</span>
                      </Button>
                    </div>
                  )}

                  {canOc3TifReview && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={submitting}
                        onClick={() => void handleOc3TifDecision('RETURN_SA')}
                        className="h-9 text-[11px] font-semibold gap-1 border-info/50 text-info hover:bg-lightinfo"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Alt Solusi → SA</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={submitting}
                        onClick={() => void handleOc3TifDecision('ESCALATE_TSEL_JT')}
                        className="h-9 text-[11px] font-semibold gap-1"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                        <span>JT {jtType} → TSEL</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={submitting}
                        onClick={() => void handleOc3TifDecision('ESCALATE_TSEL_CANCEL')}
                        className="h-9 text-[11px] font-semibold gap-1 border-error/50 text-error hover:bg-lighterror"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>No Solusi → TSEL</span>
                      </Button>
                    </div>
                  )}

                  {canTselReview && (
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={submitting}
                        onClick={() => void handleTselDecision('RETURN_SA')}
                        className="h-9 text-[11px] font-semibold gap-1 bg-success hover:bg-successemphasis text-[#0a2e28]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Solusi → Return SA</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={submitting}
                        onClick={() => void handleTselDecision('CANCLWORK')}
                        className="h-9 text-[11px] font-semibold gap-1 border-error/50 text-error hover:bg-lighterror"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>CANCLWORK</span>
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {canSaReassign && activeTk && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    onOpenChange(false);
                    navigate(`/?openSc=${encodeURIComponent(activeTk.sc_normalized)}`);
                  }}
                  className="w-full h-9 text-xs font-semibold"
                >
                  Assign Ulang ke Tim di Monitoring Order →
                </Button>
              )}

              {/* Audit Log */}
              <div className="space-y-2 pt-2 border-t border-border">
                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Log Riwayat ({logs.length})
                </div>
                {logs.length === 0 ? (
                  <div className="text-muted-foreground">Belum ada log.</div>
                ) : (
                  <div className="space-y-1.5">
                    {logs.map((lg) => (
                      <div
                        key={lg.id}
                        className="rounded-lg px-3 py-2 border border-border bg-muted/40 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                          <span className="font-bold text-foreground">
                            {lg.actor_name} ({lg.actor_role.toUpperCase()})
                          </span>
                          <span className="font-mono">{fmtShortDate(lg.created_at)}</span>
                        </div>
                        <div className="text-foreground mt-0.5">{lg.message || lg.action_type}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default EskalasiTicketDrawer;
