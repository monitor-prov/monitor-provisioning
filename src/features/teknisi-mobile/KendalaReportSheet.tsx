import { useEffect, useMemo, useState } from 'react';
import { Camera, Film, Loader2, Send, Trash2, Video, X } from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from 'src/components/ui/sheet';
import { Button } from 'src/components/ui/button';
import { Label } from 'src/components/ui/label';
import { Textarea } from 'src/components/ui/textarea';
import { Badge } from 'src/components/ui/badge';
import { Progress } from 'src/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from 'src/components/ui/select';
import { MediaLightbox, type LightboxMediaItem } from 'src/components/shared/MediaLightbox';
import { RouteVideoRecorderModal } from 'src/components/shared/RouteVideoRecorderModal';
import { getKendalaCategory, KENDALA_GROUPS } from 'src/lib/kawal-logic';
import {
  compressImageForUpload,
  formatBytes,
  prepareVideoForUpload,
  type CompressedMediaResult,
} from 'src/lib/media-utils';
import { submitKendalaWorkflow } from 'src/services/supabase/dispatch.service';
import type {
  DispatchTicketRecord,
  OrderRecord,
  OrderTimHistoryRecord,
  TeamRecord,
} from 'src/types/kawal';

interface TeamMemberSummary {
  id: string;
  nama: string;
}

interface KendalaReportSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: OrderRecord | null;
  existingTicket: DispatchTicketRecord | null;
  actorUserId: string;
  actorName: string;
  activeTeam: TeamRecord | null;
  teamMembers: TeamMemberSummary[];
  buildHistoryEntry: (nextOrder: OrderRecord) => OrderTimHistoryRecord | null;
  onSubmitted: (res: { ticket: DispatchTicketRecord; nextOrder: OrderRecord }) => void;
}

interface PendingMediaItem {
  id: string;
  label: string;
  media: CompressedMediaResult;
}

const MAX_KENDALA_MEDIA = 10;

const KendalaReportSheet = ({
  open,
  onOpenChange,
  order,
  existingTicket,
  actorUserId,
  actorName,
  activeTeam,
  teamMembers,
  buildHistoryEntry,
  onSubmitted,
}: KendalaReportSheetProps) => {
  const [kendalaSub, setKendalaSub] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [catatan, setCatatan] = useState('');
  const [mediaList, setMediaList] = useState<PendingMediaItem[]>([]);
  const [processingMedia, setProcessingMedia] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [recorderOpen, setRecorderOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [progressLabel, setProgressLabel] = useState('');
  const [progressPct, setProgressPct] = useState(0);

  useEffect(() => {
    if (!submitting) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [submitting]);

  const sc = order?.sc_normalized || '';
  const firstWo = order && Array.isArray(order.workorders) ? order.workorders[0]?.wo_number || '' : '';
  const kendalaKat = getKendalaCategory(kendalaSub);
  const tek1 = teamMembers[0] || null;
  const tek2 = teamMembers[1] || null;

  useEffect(() => {
    if (!open || !order) return;
    setKendalaSub(existingTicket?.kendala_sub || order.kendala_sub || '');
    setKeterangan(existingTicket?.kendala_keterangan || order.keterangan_manual || '');
    setCatatan(existingTicket?.kendala_catatan || order.detail_kendala_manual || '');
    setMediaList([]);
    setSubmitting(false);
    setProgressPct(0);
    setProgressLabel('');
  }, [open, order, existingTicket]);

  useEffect(() => {
    return () => {
      mediaList.forEach((m) => URL.revokeObjectURL(m.media.previewObjectUrl));
    };
  }, [mediaList]);

  const handleAddFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const remaining = MAX_KENDALA_MEDIA - mediaList.length;
    if (remaining <= 0) {
      toast.warning(`Maksimal ${MAX_KENDALA_MEDIA} file foto/video per laporan kendala.`);
      return;
    }

    setProcessingMedia(true);
    const chosen = Array.from(files).slice(0, remaining);
    const added: PendingMediaItem[] = [];

    for (let i = 0; i < chosen.length; i++) {
      const f = chosen[i];
      try {
        const idxNum = mediaList.length + added.length + 1;
        if (f.type.startsWith('video/')) {
          const vid = await prepareVideoForUpload(f, `video_kendala_${idxNum}`);
          added.push({
            id: `${Date.now()}_${i}`,
            label: `Video Kendala #${idxNum}`,
            media: vid,
          });
        } else if (f.type.startsWith('image/')) {
          const img = await compressImageForUpload(f, `foto_kendala_${idxNum}`);
          added.push({
            id: `${Date.now()}_${i}`,
            label: `Foto Kendala #${idxNum}`,
            media: img,
          });
        } else {
          toast.warning(`Format file ${f.name} tidak didukung (hanya foto atau video).`);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : `Gagal memproses ${f.name}`);
      }
    }

    if (added.length > 0) {
      setMediaList((prev) => [...prev, ...added]);
    }
    setProcessingMedia(false);
  };

  const handleRecordedRouteVideo = async (file: File) => {
    if (mediaList.length >= MAX_KENDALA_MEDIA) {
      toast.warning(`Maksimal ${MAX_KENDALA_MEDIA} file foto/video per laporan kendala.`);
      return;
    }
    setProcessingMedia(true);
    try {
      const idxNum = mediaList.length + 1;
      const vid = await prepareVideoForUpload(file, `video_rute_${idxNum}`);
      setMediaList((prev) => [
        ...prev,
        {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          label: `Video Rute #${idxNum}`,
          media: vid,
        },
      ]);
      toast.success(`Video rute (${formatBytes(vid.sizeBytes)}) siap diunggah.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memproses video rekaman.');
    } finally {
      setProcessingMedia(false);
    }
  };

  const handleRemoveMedia = (id: string) => {
    setMediaList((prev) => {
      const target = prev.find((x) => x.id === id);
      if (target) URL.revokeObjectURL(target.media.previewObjectUrl);
      return prev.filter((x) => x.id !== id);
    });
  };

  const lightboxItems = useMemo<LightboxMediaItem[]>(
    () =>
      mediaList.map((m) => ({
        id: m.id,
        label: m.label,
        mediaType: m.media.mediaType,
        previewUrl: m.media.previewObjectUrl,
      })),
    [mediaList],
  );

  const handleSubmit = async () => {
    if (!order || submitting) return;
    if (!kendalaSub) {
      toast.warning('Pilih Jenis Kendala terlebih dahulu.');
      return;
    }
    if (!keterangan.trim()) {
      toast.warning('Keterangan kendala wajib diisi.');
      return;
    }
    if (mediaList.length === 0) {
      toast.warning('Unggah minimal 1 foto atau video eviden kendala.');
      return;
    }

    setSubmitting(true);
    setProgressPct(5);
    setProgressLabel('Menyiapkan laporan kendala...');

    try {
      const previewOrder: OrderRecord = {
        ...order,
        status_manual: 'KENDALA',
        kendala_kategori: kendalaKat,
        kendala_sub: kendalaSub,
        keterangan_manual: keterangan.trim(),
        detail_kendala_manual: catatan.trim() || null,
        tim_id: activeTeam?.id || order.tim_id || null,
        tim_nama: activeTeam?.nama_tim || order.tim_nama || null,
        updated_at: new Date().toISOString(),
      };
      const histEntry = buildHistoryEntry(previewOrder);

      const res = await submitKendalaWorkflow({
        order,
        existingTicket,
        actorUserId,
        actorName,
        teamId: activeTeam?.id || order.tim_id || null,
        teamName: activeTeam?.nama_tim || order.tim_nama || null,
        mitra: activeTeam?.mitra || null,
        teknisi1Id: tek1?.id || null,
        teknisi1Nama: tek1?.nama || actorName,
        teknisi2Id: tek2?.id || null,
        teknisi2Nama: tek2?.nama || null,
        kendalaSub,
        keterangan,
        catatan,
        mediaFiles: mediaList,
        historyEntry: histEntry && !histEntry.unassign ? histEntry : null,
        onProgress: (label, pct) => {
          setProgressLabel(label);
          setProgressPct(pct);
        },
      });

      if (res.telegramWarning) {
        toast.warning(
          `Kendala ${res.ticket.ticket_no} tersimpan & masuk Review SA, tetapi gagal kirim Telegram: ${res.telegramWarning}`,
        );
      } else {
        toast.success(
          `Laporan kendala ${res.ticket.ticket_no} dikirim ke Review Service Area & Group Kendala.`,
        );
      }

      onSubmitted({ ticket: res.ticket, nextOrder: res.nextOrder });
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim laporan kendala.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next && (submitting || lightboxIdx !== null || recorderOpen)) return;
          onOpenChange(next);
        }}
      >
        <SheetContent
          side="bottom"
          onPointerDownOutside={(e) => { if (submitting || lightboxIdx !== null || recorderOpen) e.preventDefault(); }}
          onInteractOutside={(e) => { if (submitting || lightboxIdx !== null || recorderOpen) e.preventDefault(); }}
          onEscapeKeyDown={(e) => { if (submitting || lightboxIdx !== null || recorderOpen) e.preventDefault(); }}
          className="h-[90dvh] sm:h-[88vh] max-w-2xl mx-auto rounded-t-2xl p-0 flex flex-col bg-card border-t border-border"
        >
          <SheetHeader className="px-4 sm:px-6 py-3.5 border-b border-border shrink-0 text-left">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <Badge variant="lightWarning" className="text-[10px] font-bold">
                  LAPORAN KENDALA
                </Badge>
                <SheetTitle className="font-mono text-sm font-bold text-foreground truncate mt-1">
                  {sc || 'Kendala'} {firstWo ? `• ${firstWo}` : ''}
                </SheetTitle>
                <SheetDescription className="text-[11.5px] text-muted-foreground truncate">
                  {order?.customer_name || '-'} • {order?.workzone || '-'}
                </SheetDescription>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
                aria-label="Tutup form kendala"
                className="ta-icon-halo w-8 h-8 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4 text-xs">
            {existingTicket?.workflow_stage === 'RETURNED_TO_TECH' && existingTicket.sa_review_note && (
              <div className="rounded-xl bg-lighterror border border-error/30 p-3 text-error text-[11.5px]">
                <div className="font-bold">Catatan Return dari Service Area:</div>
                <div className="mt-0.5">{existingTicket.sa_review_note}</div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">
                  Jenis Kendala <span className="text-error">*</span>
                </Label>
                {kendalaKat && (
                  <Badge variant="lightWarning" className="text-[10px] font-semibold">
                    {kendalaKat}
                  </Badge>
                )}
              </div>
              <Select value={kendalaSub} onValueChange={setKendalaSub} disabled={submitting}>
                <SelectTrigger className="w-full h-10 text-xs">
                  <SelectValue placeholder="Pilih jenis kendala lapangan..." />
                </SelectTrigger>
                <SelectContent>
                  {KENDALA_GROUPS.map((grp) => (
                    <SelectGroup key={grp.group}>
                      <SelectLabel className="text-[10.5px] font-bold uppercase text-primary">
                        {grp.group}
                      </SelectLabel>
                      {grp.items.map((item) => (
                        <SelectItem key={item} value={item} className="text-xs">
                          {item}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">
                Keterangan Kendala <span className="text-error">*</span>
              </Label>
              <Textarea
                rows={3}
                disabled={submitting}
                value={keterangan}
                onChange={(e) => setKeterangan(e.target.value)}
                placeholder="Jelaskan kondisi kendala di lokasi secara jelas..."
                className="text-xs resize-none"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Catatan Tambahan (Opsional)</Label>
              <Textarea
                rows={2}
                disabled={submitting}
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Misal: estimasi jarak tarikan, nomor kontak pelanggan, titik tiang, dll."
                className="text-xs resize-none"
              />
            </div>

            {/* Eviden Foto & Video */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">
                  Eviden Foto / Video <span className="text-error">*</span> ({mediaList.length}/
                  {MAX_KENDALA_MEDIA})
                </Label>
                <span className="text-[10.5px] text-muted-foreground">Galeri maks 15 MB • Rekam HD 2 mnt</span>
              </div>

              <Button
                type="button"
                variant="outline"
                disabled={processingMedia || submitting || mediaList.length >= MAX_KENDALA_MEDIA}
                onClick={() => setRecorderOpen(true)}
                className="w-full h-10 text-xs font-semibold gap-2 border-primary/45 text-primary hover:bg-lightprimary"
              >
                <Video className="h-4 w-4" />
                <span>Rekam Video Rute (720p HD • Maks 2 Menit)</span>
              </Button>

              <label className="w-full py-5 px-4 rounded-xl border-2 border-dashed border-border hover:border-primary bg-muted/35 flex flex-col items-center justify-center gap-1.5 cursor-pointer text-muted-foreground hover:text-primary transition-colors">
                {processingMedia ? (
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                ) : (
                  <Camera className="h-6 w-6" />
                )}
                <span className="text-xs font-semibold">
                  {processingMedia ? 'Memproses media...' : 'Tambah Foto atau Video Eviden'}
                </span>
                <span className="text-[10.5px] text-muted-foreground">
                  Bisa memilih beberapa foto/video sekaligus
                </span>
                <input
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  disabled={submitting || processingMedia || mediaList.length >= MAX_KENDALA_MEDIA}
                  className="hidden"
                  onChange={(e) => {
                    void handleAddFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>

              {mediaList.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {mediaList.map((m, idx) => (
                    <div
                      key={m.id}
                      className="rounded-xl border border-border bg-card overflow-hidden flex flex-col"
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxIdx(idx)}
                        className="relative aspect-[4/3] bg-muted w-full overflow-hidden flex items-center justify-center"
                      >
                        {m.media.mediaType === 'image' ? (
                          <img
                            src={m.media.previewObjectUrl}
                            alt={m.label}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1 text-warning">
                            <Film className="h-7 w-7" />
                            <span className="text-[10px] font-bold">VIDEO</span>
                          </div>
                        )}
                      </button>
                      <div className="px-2.5 py-1.5 flex items-center justify-between gap-1 text-[10px]">
                        <span className="font-mono text-muted-foreground truncate">
                          {formatBytes(m.media.sizeBytes)}
                        </span>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleRemoveMedia(m.id)}
                          className="text-error hover:underline inline-flex items-center gap-0.5 font-semibold"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>


          </div>

          <div className="px-4 sm:px-6 py-3.5 border-t border-border bg-card shrink-0 flex items-center justify-between gap-2.5">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
              className="h-10 text-xs"
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={submitting || processingMedia}
              onClick={() => void handleSubmit()}
              className="h-10 px-5 text-xs font-semibold gap-1.5 flex-1 sm:flex-none bg-warning hover:bg-warningemphasis text-[#2b1d00]"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>{submitting ? 'Mengirim...' : 'Submit Kendala'}</span>
            </Button>
          </div>
          {/* Center Upload Progress Overlay */}
          {submitting && (
            <div className="absolute inset-0 z-50 bg-background/85 backdrop-blur-sm flex items-center justify-center p-6 rounded-t-2xl">
              <div className="w-full max-w-xs rounded-2xl bg-card border border-border shadow-xl p-5 space-y-3 text-center">
                <Loader2 className="h-8 w-8 animate-spin text-warning mx-auto" />
                <div className="space-y-1">
                  <div className="text-sm font-bold text-foreground">Mengirim Laporan Kendala</div>
                  <div className="text-xs text-muted-foreground">
                    {progressLabel || 'Memproses...'}
                  </div>
                </div>
                <Progress value={progressPct} className="h-2.5" />
                <div className="text-xs font-mono font-bold text-warningemphasis dark:text-warning tabular-nums">
                  {progressPct}%
                </div>
              </div>
            </div>
          )}

        </SheetContent>
      </Sheet>

      <MediaLightbox
        items={lightboxItems}
        open={lightboxIdx !== null}
        initialIndex={lightboxIdx ?? 0}
        onClose={() => setLightboxIdx(null)}
      />

      <RouteVideoRecorderModal
        open={recorderOpen}
        onClose={() => setRecorderOpen(false)}
        onRecorded={(file) => void handleRecordedRouteVideo(file)}
      />
    </>
  );
};

export default KendalaReportSheet;
