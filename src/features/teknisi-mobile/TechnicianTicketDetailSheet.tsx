import { useCallback, useEffect, useMemo, useState } from 'react';
import { Camera, CheckCircle2, ExternalLink, Loader2, MessageSquare, RefreshCw, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from 'src/components/ui/sheet';
import { Badge } from 'src/components/ui/badge';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Skeleton } from 'src/components/ui/skeleton';
import {
  EvidenceThumbnailGrid,
  type LightboxMediaItem,
} from 'src/components/shared/MediaLightbox';
import { useKawalData } from 'src/context/KawalDataContext';
import { getWorkflowStageMeta, REVISION_FIELD_OPTIONS } from 'src/lib/dispatch-constants';
import {
  removeRealtimeChannel,
  subscribeTicketLogsRealtime,
} from 'src/services/supabase/realtime.service';
import { fmtShortDate } from 'src/lib/kawal-logic';
import { compressImageForUpload } from 'src/lib/media-utils';
import { verifyValinsFinalWeb } from 'src/services/supabase/dispatch-bridge.service';
import {
  fetchTicketFullDetailById,
  sendTechnicianWebReply,
  techSubmitRevisionWorkflow,
  type TicketFullDetail,
} from 'src/services/supabase/dispatch.service';
import type { DispatchTicketRecord } from 'src/types/kawal';

interface TechnicianTicketDetailSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticket: DispatchTicketRecord | null;
  actorUserId: string;
  actorName: string;
}

const TechnicianTicketDetailSheet = ({
  open,
  onOpenChange,
  ticket,
  actorUserId,
  actorName,
}: TechnicianTicketDetailSheetProps) => {
  const { markTicketRead } = useKawalData();
  const [detail, setDetail] = useState<TicketFullDetail | null>(null);
  const [uploadingValins, setUploadingValins] = useState(false);
  const [revValues, setRevValues] = useState<Record<string, string>>({});
  const [savingRev, setSavingRev] = useState(false);
  const [loading, setLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!ticket?.id) return;
    setLoading(true);
    try {
      const res = await fetchTicketFullDetailById(ticket.id);
      setDetail(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memuat detail tiket.');
    } finally {
      setLoading(false);
    }
  }, [ticket?.id]);

  useEffect(() => {
    if (open && ticket?.id) {
      void loadDetail();
      void markTicketRead(ticket.id);
    } else if (!open) {
      setDetail(null);
      setReplyText('');
    }
  }, [open, ticket?.id, loadDetail, markTicketRead]);

  // Live subscribe ke balasan HD secara real-time saat sheet detail tiket dibuka
  useEffect(() => {
    if (!open || !ticket?.id) return;
    const ch = subscribeTicketLogsRealtime(ticket.id, (newLog) => {
      setDetail((prev) => {
        if (!prev) return prev;
        if (prev.logs.some((x) => x.id === newLog.id)) return prev;
        return { ...prev, logs: [...prev.logs, newLog] };
      });
    });
    return () => {
      void removeRealtimeChannel(ch);
    };
  }, [open, ticket?.id]);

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

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeTicket = detail?.ticket || ticket;
    if (!activeTicket || !replyText.trim() || sendingReply) return;

    setSendingReply(true);
    try {
      await sendTechnicianWebReply({
        ticket: activeTicket,
        message: replyText,
        actorUserId,
        actorName,
      });
      setReplyText('');
      toast.success('Pesan terkirim.');
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim balasan.');
    } finally {
      setSendingReply(false);
    }
  };

  const activeTk = detail?.ticket || ticket;
  const valinsStatus = activeTk?.valins_final_status || 'NONE';
  const reqRevFields = Array.isArray(activeTk?.revision_requested_fields)
    ? activeTk.revision_requested_fields
    : [];

  useEffect(() => {
    if (!detail?.activation || reqRevFields.length === 0) return;
    const a = detail.activation as unknown as Record<string, unknown>;
    const init: Record<string, string> = {};
    reqRevFields.forEach((k) => {
      init[k] = String(a[k] ?? '');
    });
    setRevValues(init);
  }, [detail?.activation, activeTk?.revision_requested_at]);

  const handleSaveRevision = async () => {
    if (!activeTk || savingRev || reqRevFields.length === 0) return;
    setSavingRev(true);
    try {
      const res = await techSubmitRevisionWorkflow({
        ticket: activeTk,
        updates: revValues,
        actorUserId,
        actorName,
      });
      if (res.telegramWarning) toast.warning(`Revisi tersimpan, Telegram gagal: ${res.telegramWarning}`);
      else toast.success('Revisi parameter berhasil dikirim ke Helpdesk.');
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan revisi parameter.');
    } finally {
      setSavingRev(false);
    }
  };
  const needsValinsUpload = valinsStatus === 'REQUESTED' || valinsStatus === 'MISMATCH';

  const handleUploadValinsFinal = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeTk || uploadingValins) return;
    setUploadingValins(true);
    try {
      const compressed = await compressImageForUpload(file);
      const res = await verifyValinsFinalWeb({
        ticketId: activeTk.id,
        base64: compressed.base64,
        mimeType: compressed.mimeType,
        fileName: `valins_akhir_${activeTk.sc_normalized}.jpg`,
      });
      URL.revokeObjectURL(compressed.previewObjectUrl);
      if (res.matched) {
        toast.success(`Valins Akhir COCOK (${res.ocr_valins_id})!`);
      } else {
        toast.error(
          `Valins tidak cocok (terbaca: ${res.ocr_valins_id || '-'}, seharusnya: ${res.expected_valins_id}). Kirim ulang.`,
        );
      }
      await loadDetail();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal verifikasi Valins Akhir.');
    } finally {
      setUploadingValins(false);
    }
  };
  const stageMeta = getWorkflowStageMeta(activeTk?.workflow_stage);
  const act = detail?.activation || null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="h-[92dvh] sm:h-[90vh] max-w-2xl mx-auto rounded-t-2xl p-0 flex flex-col bg-card border-t border-border"
      >
        <SheetHeader className="px-4 sm:px-6 py-3.5 border-b border-border shrink-0 text-left">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={stageMeta.badgeVariant} className="text-[10px] font-bold">
                  {stageMeta.label}
                </Badge>
                {activeTk?.picked_by_hd_name && (
                  <Badge variant="lightInfo" className="text-[10px] font-semibold">
                    HD: {activeTk.picked_by_hd_name}
                  </Badge>
                )}
              </div>
              <SheetTitle className="font-mono text-sm font-bold text-foreground truncate mt-1">
                {activeTk?.ticket_no || 'Detail Tiket'} • {activeTk?.sc_normalized || ''}
              </SheetTitle>
              <SheetDescription className="text-[11px] text-muted-foreground">
                {activeTk?.service_area || '-'} {activeTk?.tim_nama ? `• ${activeTk.tim_nama}` : ''}
              </SheetDescription>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadDetail()}
                aria-label="Muat ulang tiket"
                className="ta-icon-halo w-8 h-8"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="Tutup detail tiket"
                className="ta-icon-halo w-8 h-8"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4 text-xs">
          {loading && !detail ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
          ) : (
            <>
              {/* Review notes from SA / OC3-TIF / TSEL */}
              {activeTk?.sa_review_note && (
                <div className="rounded-xl bg-lightwarning/70 border border-warning/35 p-3 text-[11.5px]">
                  <div className="font-bold text-warningemphasis dark:text-warning">
                    Catatan Service Area
                  </div>
                  <div className="text-foreground mt-0.5">{activeTk.sa_review_note}</div>
                </div>
              )}

              {/* Form Revisi Parameter Parsial (Diminta HD) */}
              {reqRevFields.length > 0 && (
                <div className="rounded-xl border border-primary/45 bg-lightprimary/35 p-3.5 space-y-2.5">
                  <div className="text-xs font-bold text-primary">
                    Revisi Parameter Diminta Helpdesk
                  </div>
                  {activeTk?.revision_note && (
                    <div className="text-[11px] text-foreground">{activeTk.revision_note}</div>
                  )}
                  <div className="space-y-2">
                    {reqRevFields.map((fieldKey) => {
                      const opt = REVISION_FIELD_OPTIONS.find((x) => x.key === fieldKey);
                      return (
                        <div key={fieldKey} className="space-y-1">
                          <div className="text-[10.5px] font-bold text-muted-foreground">
                            {opt?.label || fieldKey.toUpperCase()}
                          </div>
                          <Input
                            value={revValues[fieldKey] ?? ''}
                            onChange={(e) =>
                              setRevValues((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                            }
                            className="h-9 text-xs font-mono bg-card"
                          />
                        </div>
                      );
                    })}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={savingRev}
                    onClick={() => void handleSaveRevision()}
                    className="w-full h-9 text-xs font-semibold gap-1.5"
                  >
                    {savingRev && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Simpan Revisi Parameter</span>
                  </Button>
                </div>
              )}

              {/* Upload Eviden Valins Akhir (OCR) */}
              {needsValinsUpload && (
                <div
                  className={`rounded-xl border p-3.5 space-y-2.5 ${
                    valinsStatus === 'MISMATCH'
                      ? 'bg-lighterror/60 border-error/40'
                      : 'bg-lightwarning/60 border-warning/40'
                  }`}
                >
                  <div className="text-xs font-bold text-foreground">
                    {valinsStatus === 'MISMATCH'
                      ? 'Valins Akhir Tidak Cocok — Kirim Ulang'
                      : 'Helpdesk Meminta Eviden Valins Akhir'}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {valinsStatus === 'MISMATCH'
                      ? `OCR terbaca: ${activeTk?.valins_final_ocr_id || 'tidak terbaca'}. Unggah ulang screenshot Valins yang sesuai ID ${act?.id_valins || '-'}.`
                      : 'Unggah screenshot hasil Valins Apps di sini atau reply foto di Group Telegram.'}
                  </div>
                  <label className="inline-flex items-center justify-center gap-2 w-full h-10 rounded-xl bg-primary text-white text-xs font-semibold cursor-pointer hover:bg-primaryemphasis transition-colors">
                    {uploadingValins ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Memverifikasi OCR...</span>
                      </>
                    ) : (
                      <>
                        <Camera className="h-4 w-4" />
                        <span>Upload Screenshot Valins Akhir</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingValins}
                      onChange={(e) => void handleUploadValinsFinal(e)}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              {(valinsStatus === 'VERIFIED' || valinsStatus === 'BYPASSED') && (
                <div className="rounded-xl border border-success/35 bg-lightsuccess/50 px-3.5 py-2.5 flex items-center gap-2 text-[11.5px] font-semibold text-successemphasis dark:text-success">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Valins Akhir CLEAR ({valinsStatus === 'VERIFIED' ? `OCR ${activeTk?.valins_final_ocr_id}` : `Bypass ${activeTk?.valins_final_manual_id}`})
                  </span>
                </div>
              )}

              {/* Activation Parameter Summary */}
              {act && (
                <div className="rounded-xl border border-border bg-muted/40 p-3.5 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
                    Parameter Aktivasi
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11.5px]">
                    <div>
                      <span className="text-muted-foreground">ID Valins: </span>
                      <span className="font-mono font-semibold">{act.id_valins}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">ODP Real: </span>
                      <span className="font-mono font-semibold">
                        {act.odp_real} (P{act.port_odp} / Idle {act.sisa_port_idle})
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">BC DC: </span>
                      <span className="font-mono font-semibold">{act.bc_dc}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">SN ONT Baru: </span>
                      <span className="font-mono font-semibold">{act.sn_ont_baru}</span>
                    </div>
                    {act.distance_meters !== null && act.distance_meters !== undefined && (
                      <div>
                        <span className="text-muted-foreground">Jarak ODP: </span>
                        <span className="font-mono font-semibold">{act.distance_meters} m</span>
                      </div>
                    )}
                    {act.nomor_smooa.length > 0 && (
                      <div>
                        <span className="text-muted-foreground">SMOOA: </span>
                        <span className="font-mono font-semibold">
                          {act.nomor_smooa.join(', ')}
                        </span>
                      </div>
                    )}
                  </div>
                  {act.alamat && (
                    <div className="text-[11px] text-muted-foreground pt-1 border-t border-border/60 flex items-start justify-between gap-2">
                      <span>{act.alamat}</span>
                      {act.cust_lat != null && act.cust_lng != null && (
                        <a
                          href={`https://www.google.com/maps?q=${act.cust_lat},${act.cust_lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary font-semibold inline-flex items-center gap-0.5 shrink-0 hover:underline"
                        >
                          <span>Maps</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Kendala Info Summary */}
              {activeTk?.ticket_type === 'KENDALA' && activeTk.kendala_sub && (
                <div className="rounded-xl border border-warning/35 bg-lightwarning/30 p-3.5 space-y-1.5 text-[11.5px]">
                  <div className="font-bold text-warningemphasis dark:text-warning">
                    {activeTk.kendala_sub}{' '}
                    {activeTk.kendala_kategori ? `(${activeTk.kendala_kategori})` : ''}
                  </div>
                  {activeTk.kendala_keterangan && (
                    <div className="text-foreground">{activeTk.kendala_keterangan}</div>
                  )}
                  {activeTk.kendala_catatan && (
                    <div className="text-muted-foreground">{activeTk.kendala_catatan}</div>
                  )}
                </div>
              )}

              {/* Evidence Lightbox Grid */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Eviden ({evidenceItems.length})
                </div>
                <EvidenceThumbnailGrid items={evidenceItems} />
              </div>

              {/* 2-Way Communication Log */}
              <div className="space-y-2.5 pt-2 border-t border-border">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <MessageSquare className="h-3.5 w-3.5 text-primary" />
                    <span>Log &amp; Komunikasi 2 Arah ({detail?.logs.length || 0})</span>
                  </div>
                  <span className="text-[10px] text-muted-foreground">
                    Bisa balas di sini atau reply Bot di Telegram
                  </span>
                </div>

                {!detail?.logs.length ? (
                  <div className="text-xs text-muted-foreground py-3">Belum ada percakapan.</div>
                ) : (
                  <div className="space-y-2">
                    {detail.logs.map((lg) => {
                      const isTech = lg.actor_role === 'teknisi';
                      return (
                        <div
                          key={lg.id}
                          className={`rounded-xl px-3 py-2 border text-[11.5px] ${
                            isTech
                              ? 'bg-lightprimary/45 border-primary/25 ml-6'
                              : 'bg-muted/60 border-border mr-6'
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
                              <span className="px-1 rounded bg-background/80 border border-border text-[9px]">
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
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Sticky 2-Way Reply Input */}
        {activeTk && activeTk.workflow_stage !== 'PS_COMPLETED' && (
          <form
            onSubmit={handleSendReply}
            className="px-4 sm:px-6 py-3 border-t border-border bg-card shrink-0 flex items-center gap-2"
          >
            <Input
              value={replyText}
              disabled={sendingReply}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Balas pesan HD / kirim info ke Group..."
              className="h-10 text-xs flex-1"
            />
            <Button
              type="submit"
              disabled={sendingReply || !replyText.trim()}
              className="h-10 px-4 text-xs gap-1.5 shrink-0"
            >
              {sendingReply ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>Kirim</span>
            </Button>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
};

export default TechnicianTicketDetailSheet;
