import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from 'src/components/ui/sheet';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import { Textarea } from 'src/components/ui/textarea';
import { Badge } from 'src/components/ui/badge';
import { Progress } from 'src/components/ui/progress';
import { MediaLightbox, type LightboxMediaItem } from 'src/components/shared/MediaLightbox';
import {
  ACTIVATION_PHOTO_SLOTS,
  isStrictActivationEvidenceRequired,
} from 'src/lib/dispatch-constants';
import {
  calculateDistanceMeters,
  compressImageForUpload,
  formatBytes,
  reverseGeocodeCoords,
  type CompressedMediaResult,
} from 'src/lib/media-utils';
import { getOrderCategory } from 'src/lib/kawal-logic';
import {
  checkBcDcAvailable,
  submitActivationWorkflow,
} from 'src/services/supabase/dispatch.service';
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

interface ActivationWizardSheetProps {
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

interface ActivationFormState {
  id_valins: string;
  odp_real: string;
  port_odp: string;
  sisa_port_idle: string;
  bc_dc: string;
  sn_ont_lama: string;
  sn_ont_baru: string;
  stb_id: string;
  ip_cam: string;
  wifi_ext: string;
  dc: string;
  soc: string;
  precon: string;
  sclam: string;
  breket: string;
  otp: string;
  prekso: string;
  t7: string;
  ass_tiang: string;
  nomor_smooa: string[];
  odp_coord_text: string;
  cust_coord_text: string;
  alamat: string;
}

const DRAFT_PREFIX = 'kawal_act_draft_v2:';

function parseCoordPair(raw: string): { lat: number; lng: number } | null {
  const m = String(raw || '')
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

const MATERIAL_FIELDS = [
  ['dc', 'DC (Meter)'],
  ['soc', 'SOC'],
  ['precon', 'PRECON'],
  ['sclam', 'SCLAM'],
  ['breket', 'BREKET'],
  ['otp', 'OTP'],
  ['prekso', 'PREKSO'],
  ['t7', 'T7'],
  ['ass_tiang', 'ACC TIANG'],
] as const;

function createEmptyActivationForm(): ActivationFormState {
  return {
    id_valins: '',
    odp_real: '',
    port_odp: '',
    sisa_port_idle: '',
    bc_dc: '',
    sn_ont_lama: '',
    sn_ont_baru: '',
    stb_id: '',
    ip_cam: '',
    wifi_ext: '',
    dc: '',
    soc: '',
    precon: '',
    sclam: '',
    breket: '',
    otp: '',
    prekso: '',
    t7: '',
    ass_tiang: '',
    nomor_smooa: [''],
    odp_coord_text: '',
    cust_coord_text: '',
    alamat: '',
  };
}

const ActivationWizardSheet = ({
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
}: ActivationWizardSheetProps) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [form, setForm] = useState<ActivationFormState>(() => createEmptyActivationForm());
  const [showOptionalDevice, setShowOptionalDevice] = useState(false);

  // BC DC real-time validation state
  const [bcChecking, setBcChecking] = useState(false);
  const [bcStatus, setBcStatus] = useState<{
    checkedValue: string;
    available: boolean;
    message?: string;
  } | null>(null);

  // GPS capture loading
  const [gpsLoading, setGpsLoading] = useState<'odp' | 'cust' | null>(null);

  // 10 photo slots state (slotKey -> CompressedMediaResult)
  const [photosMap, setPhotosMap] = useState<Record<string, CompressedMediaResult>>({});
  const [compressingKey, setCompressingKey] = useState<string | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  // Submitting progress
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
  const draftKey = sc ? `${DRAFT_PREFIX}${sc}` : '';
  const strictEvidence = order ? isStrictActivationEvidenceRequired(order) : true;
  const firstWo = order && Array.isArray(order.workorders) ? order.workorders[0]?.wo_number || '' : '';
  const jenisOrder = order
    ? order.effective_crm_type || order.crm_order_type || getOrderCategory(order)
    : '-';
  const odpSystemSource = order?.odp_system || order?.odp_display || '-';

  const tek1 = teamMembers[0] || null;
  const tek2 = teamMembers[1] || null;

  // Hydrate form & draft when opened for a given order
  useEffect(() => {
    if (!open || !order) return;
    setStep(1);
    setBcStatus(null);
    setSubmitting(false);
    setProgressPct(0);
    setProgressLabel('');

    let initial = createEmptyActivationForm();
    try {
      const raw = localStorage.getItem(`${DRAFT_PREFIX}${order.sc_normalized}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ActivationFormState>;
        initial = {
          ...initial,
          ...parsed,
          nomor_smooa:
            Array.isArray(parsed.nomor_smooa) && parsed.nomor_smooa.length > 0
              ? parsed.nomor_smooa
              : [''],
        };
      }
    } catch {
      // ignore corrupted draft
    }
    setForm(initial);
    setPhotosMap({});
  }, [open, order]);

  // Auto-save Stage 1 & GPS text draft to localStorage
  useEffect(() => {
    if (!open || !draftKey) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify(form));
    } catch {
      // ignore quota error
    }
  }, [open, draftKey, form]);

  // Guard tombol Back HP/browser agar tidak keluar halaman atau memutus upload eviden
  const stepRef = useRef(step);
  const submittingRef = useRef(submitting);
  const lightboxOpenRef = useRef(lightboxIdx !== null);
  stepRef.current = step;
  submittingRef.current = submitting;
  lightboxOpenRef.current = lightboxIdx !== null;

  useEffect(() => {
    if (!open) return;
    window.history.pushState({ kawalSheet: 'activation' }, '');
    const onPopState = () => {
      if (lightboxOpenRef.current) {
        window.history.pushState({ kawalSheet: 'activation' }, '');
        setLightboxIdx(null);
        return;
      }
      if (submittingRef.current) {
        window.history.pushState({ kawalSheet: 'activation' }, '');
        toast.info('Sedang mengunggah eviden, mohon tunggu sampai selesai...');
        return;
      }
      if (stepRef.current === 2) {
        window.history.pushState({ kawalSheet: 'activation' }, '');
        setStep(1);
        return;
      }
      onOpenChange(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, [open, onOpenChange]);

  // Revoke object URLs on unmount only (tidak menghapus pratinjau saat ganti foto lain)
  const photosMapRef = useRef(photosMap);
  photosMapRef.current = photosMap;
  useEffect(() => {
    return () => {
      Object.values(photosMapRef.current).forEach((m) => URL.revokeObjectURL(m.previewObjectUrl));
    };
  }, []);

  const setField = <K extends keyof ActivationFormState>(key: K, val: ActivationFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: val }));
    if (key === 'bc_dc') {
      setBcStatus(null);
    }
  };

  const odpCoords = useMemo(() => parseCoordPair(form.odp_coord_text), [form.odp_coord_text]);
  const custCoords = useMemo(() => parseCoordPair(form.cust_coord_text), [form.cust_coord_text]);
  const distanceMeters = useMemo(() => {
    if (!odpCoords || !custCoords) return null;
    return calculateDistanceMeters(odpCoords.lat, odpCoords.lng, custCoords.lat, custCoords.lng);
  }, [odpCoords, custCoords]);

  const runBcDcCheck = async (val?: string): Promise<boolean> => {
    const clean = (val ?? form.bc_dc).trim().toUpperCase();
    if (!clean) {
      setBcStatus({ checkedValue: '', available: false, message: 'BC DC wajib diisi.' });
      return false;
    }
    setBcChecking(true);
    try {
      const res = await checkBcDcAvailable(clean, sc);
      setBcStatus({
        checkedValue: clean,
        available: res.available,
        message: res.available
          ? `BC DC ${clean} tersedia.`
          : res.reason || `BC DC ${clean} sudah terdaftar di database.`,
      });
      return res.available;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memeriksa BC DC.';
      setBcStatus({ checkedValue: clean, available: false, message: msg });
      return false;
    } finally {
      setBcChecking(false);
    }
  };

  const handleNextStep = async () => {
    if (!form.id_valins.trim()) {
      toast.warning('ID VALINS wajib diisi.');
      return;
    }
    if (!form.odp_real.trim()) {
      toast.warning('ODP REAL Lapangan wajib diisi.');
      return;
    }
    if (!form.port_odp.trim()) {
      toast.warning('PORT ODP wajib diisi.');
      return;
    }
    if (form.sisa_port_idle.trim() === '' || Number.isNaN(Number(form.sisa_port_idle))) {
      toast.warning('SISA PORT IDLE wajib diisi angka.');
      return;
    }
    if (!form.bc_dc.trim()) {
      toast.warning('BC DC wajib diisi.');
      return;
    }
    if (!form.sn_ont_baru.trim()) {
      toast.warning('SN ONT BARU wajib diisi.');
      return;
    }
    for (const [matKey, matLabel] of MATERIAL_FIELDS) {
      if (!form[matKey].trim()) {
        toast.warning(`Material ${matLabel} wajib diisi (isikan 0 jika tidak digunakan).`);
        return;
      }
    }

    const cleanBc = form.bc_dc.trim().toUpperCase();
    const okBc =
      bcStatus && bcStatus.checkedValue === cleanBc && bcStatus.available
        ? true
        : await runBcDcCheck(cleanBc);
    if (!okBc) {
      toast.error(bcStatus?.message || `BC DC ${cleanBc} sudah pernah terdaftar di database.`);
      return;
    }

    setStep(2);
  };

  const handleCaptureGps = (target: 'odp' | 'cust') => {
    if (!navigator.geolocation) {
      toast.error('Perangkat/browser tidak mendukung GPS. Isi koordinat secara manual.');
      return;
    }
    setGpsLoading(target);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const text = `${lat.toFixed(6)},${lng.toFixed(6)}`;
        if (target === 'odp') {
          setField('odp_coord_text', text);
          toast.success(`Koordinat ODP terkunci (±${Math.round(pos.coords.accuracy)} m).`);
        } else {
          setField('cust_coord_text', text);
          toast.success(`Koordinat Rumah terkunci (±${Math.round(pos.coords.accuracy)} m).`);
          if (!form.alamat.trim()) {
            const addr = await reverseGeocodeCoords(lat, lng);
            if (addr) {
              setForm((prev) => (prev.alamat.trim() ? prev : { ...prev, alamat: addr }));
            }
          }
        }
        setGpsLoading(null);
      },
      (err) => {
        setGpsLoading(null);
        toast.error(
          err.code === 1
            ? 'Izin lokasi ditolak. Aktifkan izin GPS browser atau isi koordinat manual.'
            : 'Gagal mengambil lokasi GPS. Coba ulangi di area terbuka.',
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  const handleSelectPhoto = async (slotKey: string, file: File | null) => {
    if (!file) return;
    setCompressingKey(slotKey);
    try {
      const compressed = await compressImageForUpload(file, `${slotKey}_${sc}`);
      setPhotosMap((prev) => {
        if (prev[slotKey]) URL.revokeObjectURL(prev[slotKey].previewObjectUrl);
        return { ...prev, [slotKey]: compressed };
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memproses foto.');
    } finally {
      setCompressingKey(null);
    }
  };

  const handleRemovePhoto = (slotKey: string) => {
    setPhotosMap((prev) => {
      const copy = { ...prev };
      if (copy[slotKey]) {
        URL.revokeObjectURL(copy[slotKey].previewObjectUrl);
        delete copy[slotKey];
      }
      return copy;
    });
  };

  const uploadedPhotoList = useMemo(
    () =>
      ACTIVATION_PHOTO_SLOTS.filter((s) => Boolean(photosMap[s.key])).map((s) => ({
        key: s.key,
        label: s.label,
        media: photosMap[s.key],
      })),
    [photosMap],
  );

  const lightboxItems = useMemo<LightboxMediaItem[]>(
    () =>
      uploadedPhotoList.map((p) => ({
        id: p.key,
        label: p.label,
        mediaType: 'image',
        previewUrl: p.media.previewObjectUrl,
      })),
    [uploadedPhotoList],
  );

  const handleSubmit = async () => {
    if (!order || submitting) return;

    if (strictEvidence) {
      if (!odpCoords) {
        toast.warning('Share Lokasi ODP wajib diisi (format lat,lng) untuk order PSB/PDA.');
        return;
      }
      if (!custCoords) {
        toast.warning('Share Lokasi Rumah Pelanggan wajib diisi (format lat,lng) untuk order PSB/PDA.');
        return;
      }
      const missingSlots = ACTIVATION_PHOTO_SLOTS.filter((s) => !photosMap[s.key]);
      if (missingSlots.length > 0) {
        toast.warning(
          `Masih ada ${missingSlots.length} foto wajib yang belum diunggah (${missingSlots[0].label}).`,
        );
        return;
      }
    }

    setSubmitting(true);
    setProgressPct(2);
    setProgressLabel('Menyiapkan pengiriman...');

    try {
      const previewOrder: OrderRecord = {
        ...order,
        status_manual: 'OGP',
        odp_manual: form.odp_real.trim() || order.odp_manual || null,
        tim_id: activeTeam?.id || order.tim_id || null,
        tim_nama: activeTeam?.nama_tim || order.tim_nama || null,
        updated_at: new Date().toISOString(),
      };
      const histEntry = buildHistoryEntry(previewOrder);

      const res = await submitActivationWorkflow({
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
        form: {
          id_valins: form.id_valins,
          odp_real: form.odp_real,
          port_odp: form.port_odp,
          sisa_port_idle: Number(form.sisa_port_idle || 0),
          bc_dc: form.bc_dc,
          sn_ont_lama: form.sn_ont_lama,
          sn_ont_baru: form.sn_ont_baru,
          stb_id: form.stb_id,
          ip_cam: form.ip_cam,
          wifi_ext: form.wifi_ext,
          dc: form.dc,
          soc: form.soc,
          precon: form.precon,
          sclam: form.sclam,
          breket: form.breket,
          otp: form.otp,
          prekso: form.prekso,
          t7: form.t7,
          ass_tiang: form.ass_tiang,
          nomor_smooa: form.nomor_smooa,
          odp_lat: odpCoords?.lat ?? null,
          odp_lng: odpCoords?.lng ?? null,
          cust_lat: custCoords?.lat ?? null,
          cust_lng: custCoords?.lng ?? null,
          distance_meters: distanceMeters,
          alamat: form.alamat,
        },
        photos: uploadedPhotoList,
        historyEntry: histEntry && !histEntry.unassign ? histEntry : null,
        onProgress: (label, pct) => {
          setProgressLabel(label);
          setProgressPct(pct);
        },
      });

      if (draftKey) {
        try {
          localStorage.removeItem(draftKey);
        } catch {
          // ignore
        }
      }

      if (res.telegramWarning) {
        toast.warning(
          `Tiket ${res.ticket.ticket_no} tersimpan & status OGP, tetapi gagal kirim Telegram: ${res.telegramWarning}`,
        );
      } else {
        toast.success(
          `Permintaan aktivasi ${res.ticket.ticket_no} berhasil dikirim ke Group Aktivasi & Helpdesk.`,
        );
      }

      onSubmitted({ ticket: res.ticket, nextOrder: res.nextOrder });
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim permintaan aktivasi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next && (submitting || lightboxIdx !== null)) return;
          onOpenChange(next);
        }}
      >
        <SheetContent
          side="bottom"
          onPointerDownOutside={(e) => { if (submitting || lightboxIdx !== null) e.preventDefault(); }}
          onInteractOutside={(e) => { if (submitting || lightboxIdx !== null) e.preventDefault(); }}
          onEscapeKeyDown={(e) => { if (submitting || lightboxIdx !== null) e.preventDefault(); }}
          className="h-[94dvh] sm:h-[92vh] max-w-2xl mx-auto rounded-t-2xl p-0 flex flex-col bg-card border-t border-border"
        >
          {/* Header */}
          <SheetHeader className="px-4 sm:px-6 py-3.5 border-b border-border shrink-0 text-left">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Badge variant="lightSuccess" className="text-[10px] font-bold">
                    REQ AKTIVASI
                  </Badge>
                  <Badge variant="gray" className="text-[10px] font-mono">
                    Tahap {step} / 2
                  </Badge>
                </div>
                <SheetTitle className="font-mono text-sm font-bold text-foreground truncate mt-1">
                  {sc || 'Aktivasi'} {firstWo ? `• ${firstWo}` : ''}
                </SheetTitle>
                <SheetDescription className="text-[11.5px] text-muted-foreground truncate">
                  {order?.customer_name || '-'} • {jenisOrder}
                </SheetDescription>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
                aria-label="Tutup form aktivasi"
                className="ta-icon-halo w-8 h-8 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Stepper Pills */}
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStep(1)}
                className={`py-1.5 px-3 rounded-lg text-[11.5px] font-semibold border transition-all ${
                  step === 1
                    ? 'bg-primary text-white border-primary'
                    : 'bg-muted text-muted-foreground border-border'
                }`}
              >
                1. Parameter Teknis
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleNextStep()}
                className={`py-1.5 px-3 rounded-lg text-[11.5px] font-semibold border transition-all ${
                  step === 2
                    ? 'bg-primary text-white border-primary'
                    : 'bg-muted text-muted-foreground border-border'
                }`}
              >
                2. GPS &amp; Eviden ({uploadedPhotoList.length}/10)
              </button>
            </div>
          </SheetHeader>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4 text-xs">
            {step === 1 ? (
              <>
                {/* Auto-filled System Summary */}
                <div className="rounded-xl bg-muted/70 border border-border p-3.5 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                  <div>
                    <div className="text-muted-foreground">Jenis Order</div>
                    <div className="font-semibold text-foreground">{jenisOrder}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Mitra</div>
                    <div className="font-semibold text-foreground">{activeTeam?.mitra || '-'}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Nama Tim</div>
                    <div className="font-semibold text-foreground">
                      {activeTeam?.nama_tim || order?.tim_nama || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Teknisi 1 / 2</div>
                    <div className="font-semibold text-foreground truncate">
                      {[tek1?.nama || actorName, tek2?.nama].filter(Boolean).join(' / ')}
                    </div>
                  </div>
                </div>

                {/* Parameter Utama */}
                <div className="space-y-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
                    Parameter Utama
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">
                      ID VALINS <span className="text-error">*</span>
                    </Label>
                    <Input
                      value={form.id_valins}
                      onChange={(e) => setField('id_valins', e.target.value)}
                      placeholder="Masukkan ID Valins"
                      className="h-10 text-xs font-mono"
                    />
                  </div>

                  {/* 2 Kolom ODP: ODP Inputan/Sistem (Read-Only) vs ODP REAL Lapangan (Wajib Input Manual) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-muted-foreground">
                        ODP Sistem (BIMA/KPRO/XPRO)
                      </Label>
                      <Input
                        value={odpSystemSource}
                        readOnly
                        disabled
                        className="h-10 text-xs font-mono bg-muted/70 text-muted-foreground cursor-not-allowed"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">
                        ODP REAL Lapangan <span className="text-error">*</span>
                      </Label>
                      <Input
                        value={form.odp_real}
                        onChange={(e) => setField('odp_real', e.target.value.toUpperCase())}
                        placeholder="Ketik ODP aktual lapangan"
                        className="h-10 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">
                        PORT ODP <span className="text-error">*</span>
                      </Label>
                      <Input
                        value={form.port_odp}
                        onChange={(e) => setField('port_odp', e.target.value)}
                        placeholder="Contoh: 4"
                        className="h-10 text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">
                        SISA PORT IDLE <span className="text-error">*</span>
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        value={form.sisa_port_idle}
                        onChange={(e) => setField('sisa_port_idle', e.target.value)}
                        placeholder="Contoh: 3"
                        className="h-10 text-xs font-mono"
                      />
                    </div>
                  </div>

                  {/* BC DC with Live Uniqueness Validation */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-semibold">
                        BC DC <span className="text-error">*</span>
                      </Label>
                      <button
                        type="button"
                        disabled={bcChecking || !form.bc_dc.trim()}
                        onClick={() => void runBcDcCheck()}
                        className="text-[11px] font-semibold text-primary hover:underline disabled:opacity-50"
                      >
                        {bcChecking ? 'Memeriksa...' : 'Cek Unik'}
                      </button>
                    </div>
                    <Input
                      value={form.bc_dc}
                      onChange={(e) => setField('bc_dc', e.target.value.toUpperCase())}
                      onBlur={() => {
                        if (form.bc_dc.trim()) void runBcDcCheck();
                      }}
                      placeholder="Masukkan kode barcode DC"
                      className={`h-10 text-xs font-mono ${
                        bcStatus && !bcStatus.available
                          ? 'border-error focus-visible:border-error'
                          : bcStatus?.available
                            ? 'border-success focus-visible:border-success'
                            : ''
                      }`}
                    />
                    {bcStatus && (
                      <div
                        className={`flex items-center gap-1.5 text-[11px] font-medium ${
                          bcStatus.available ? 'text-successemphasis dark:text-success' : 'text-error'
                        }`}
                      >
                        {bcStatus.available ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{bcStatus.message}</span>
                      </div>
                    )}
                  </div>

                  {/* SN ONT LAMA di bagian utama, tepat di atas SN ONT BARU (untuk order MO / ganti ONT) */}
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">
                      SN ONT LAMA{' '}
                      <span className="text-[10.5px] font-normal text-muted-foreground">
                        (Opsional — khusus order MO / ganti ONT)
                      </span>
                    </Label>
                    <Input
                      value={form.sn_ont_lama}
                      onChange={(e) => setField('sn_ont_lama', e.target.value.toUpperCase())}
                      placeholder="Masukkan SN ONT lama jika ada"
                      className="h-10 text-xs font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">
                      SN ONT BARU <span className="text-error">*</span>
                    </Label>
                    <Input
                      value={form.sn_ont_baru}
                      onChange={(e) => setField('sn_ont_baru', e.target.value.toUpperCase())}
                      placeholder="Contoh: ZTEGDF3A6AD2"
                      className="h-10 text-xs font-mono"
                    />
                  </div>
                </div>

                {/* Wajib: Material NTE & Instalasi */}
                <div className="rounded-xl border border-border p-4 space-y-3 bg-muted/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
                        Material NTE &amp; Instalasi <span className="text-error">*</span>
                      </div>
                      <div className="text-[10.5px] text-muted-foreground">
                        Wajib diisi semua — isikan <strong>0</strong> jika tidak digunakan
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => {
                          const next = { ...prev };
                          for (const [matKey] of MATERIAL_FIELDS) {
                            if (!next[matKey].trim()) next[matKey] = '0';
                          }
                          return next;
                        })
                      }
                      className="text-[11px] font-semibold text-primary hover:underline shrink-0"
                    >
                      Isi 0 yg Kosong
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {MATERIAL_FIELDS.map(([fieldKey, label]) => (
                      <div key={fieldKey} className="space-y-1">
                        <Label className="text-[11px] font-semibold">
                          {label} <span className="text-error">*</span>
                        </Label>
                        <Input
                          value={form[fieldKey]}
                          onChange={(e) => setField(fieldKey, e.target.value)}
                          placeholder="Isi 0 jika tdk pakai"
                          className="h-9 text-xs font-mono bg-card"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Opsional: Perangkat Tambahan & Nomor SMOOA */}
                <div className="rounded-xl border border-border overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowOptionalDevice((p) => !p)}
                    className="w-full px-4 py-3 bg-muted/50 flex items-center justify-between text-xs font-semibold text-foreground"
                  >
                    <span>Perangkat Tambahan &amp; Nomor SMOOA (Opsional)</span>
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${showOptionalDevice ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {showOptionalDevice && (
                    <div className="p-4 space-y-3 bg-card">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <Label className="text-xs">STB ID</Label>
                          <Input
                            value={form.stb_id}
                            onChange={(e) => setField('stb_id', e.target.value.toUpperCase())}
                            placeholder="Opsional"
                            className="h-9 text-xs font-mono"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">IP CAM</Label>
                          <Input
                            value={form.ip_cam}
                            onChange={(e) => setField('ip_cam', e.target.value.toUpperCase())}
                            placeholder="Opsional"
                            className="h-9 text-xs font-mono"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">WIFI EXT</Label>
                          <Input
                            value={form.wifi_ext}
                            onChange={(e) => setField('wifi_ext', e.target.value.toUpperCase())}
                            placeholder="Opsional"
                            className="h-9 text-xs font-mono"
                          />
                        </div>
                      </div>

                      {/* Multi-input Nomor SMOOA */}
                      <div className="space-y-2 pt-2 border-t border-border">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-semibold">NOMOR SMOOA (Bisa &gt; 1)</Label>
                          <button
                            type="button"
                            onClick={() => setField('nomor_smooa', [...form.nomor_smooa, ''])}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Tambah Nomor</span>
                          </button>
                        </div>
                        {form.nomor_smooa.map((num, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <Input
                              value={num}
                              onChange={(e) => {
                                const next = [...form.nomor_smooa];
                                next[idx] = e.target.value;
                                setField('nomor_smooa', next);
                              }}
                              placeholder={`Nomor SMOOA #${idx + 1}`}
                              className="h-9 text-xs font-mono flex-1"
                            />
                            {form.nomor_smooa.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const next = form.nomor_smooa.filter((_, i) => i !== idx);
                                  setField('nomor_smooa', next.length > 0 ? next : ['']);
                                }}
                                className="w-9 h-9 rounded-lg border border-border text-error hover:bg-lighterror flex items-center justify-center shrink-0"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                {/* Tahap 2: Share Lokasi ODP & Rumah Pelanggan */}
                <div className="rounded-xl border border-border p-4 space-y-3 bg-muted/25">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
                      Koordinat Lokasi &amp; Alamat
                    </div>
                    <Badge
                      variant={strictEvidence ? 'lightError' : 'gray'}
                      className="text-[10px] font-bold"
                    >
                      {strictEvidence ? 'Wajib (PSB / PDA)' : 'Opsional (Non-PSB/PDA)'}
                    </Badge>
                  </div>

                  {/* Lokasi ODP */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">
                      Share Lokasi ODP {strictEvidence && <span className="text-error">*</span>}
                    </Label>
                    <div className="flex items-center gap-2">
                      <Input
                        value={form.odp_coord_text}
                        onChange={(e) => setField('odp_coord_text', e.target.value)}
                        placeholder="-6.882133,109.120652"
                        className="h-10 text-xs font-mono flex-1"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={gpsLoading !== null}
                        onClick={() => handleCaptureGps('odp')}
                        className="h-10 px-3 text-xs gap-1.5 shrink-0"
                      >
                        {gpsLoading === 'odp' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <MapPin className="h-3.5 w-3.5 text-primary" />
                        )}
                        <span>Ambil GPS</span>
                      </Button>
                    </div>
                  </div>

                  {/* Lokasi Rumah Pelanggan */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">
                      Share Lokasi Rumah Pelanggan{' '}
                      {strictEvidence && <span className="text-error">*</span>}
                    </Label>
                    <div className="flex items-center gap-2">
                      <Input
                        value={form.cust_coord_text}
                        onChange={(e) => setField('cust_coord_text', e.target.value)}
                        placeholder="-6.882215,109.121496"
                        className="h-10 text-xs font-mono flex-1"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={gpsLoading !== null}
                        onClick={() => handleCaptureGps('cust')}
                        className="h-10 px-3 text-xs gap-1.5 shrink-0"
                      >
                        {gpsLoading === 'cust' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <MapPin className="h-3.5 w-3.5 text-success" />
                        )}
                        <span>Ambil GPS</span>
                      </Button>
                    </div>
                  </div>

                  {/* Auto Distance + Maps Link */}
                  {(distanceMeters !== null || custCoords) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-lightprimary/60 text-primary text-[11.5px] font-semibold">
                      <span>
                        Jarak ODP ke Pelanggan:{' '}
                        <strong className="font-mono">
                          {distanceMeters !== null ? `${distanceMeters} meter` : '-'}
                        </strong>
                      </span>
                      {custCoords && (
                        <a
                          href={`https://www.google.com/maps?q=${custCoords.lat.toFixed(6)},${custCoords.lng.toFixed(6)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 underline"
                        >
                          <span>Buka Maps</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  )}

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Alamat Pelanggan</Label>
                    <Textarea
                      rows={2}
                      value={form.alamat}
                      onChange={(e) => setField('alamat', e.target.value)}
                      placeholder="Terisi otomatis dari GPS rumah atau ketik manual"
                      className="text-xs resize-none"
                    />
                  </div>
                </div>

                {/* 10 Photo Evidence Slots */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
                      Eviden Foto ({uploadedPhotoList.length} / {ACTIVATION_PHOTO_SLOTS.length})
                    </div>
                    <span className="text-[10.5px] text-muted-foreground">
                      Otomatis dikompres di HP
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {ACTIVATION_PHOTO_SLOTS.map((slot) => {
                      const uploaded = photosMap[slot.key];
                      const isBusy = compressingKey === slot.key;
                      const lbIdx = uploadedPhotoList.findIndex((p) => p.key === slot.key);

                      return (
                        <div
                          key={slot.key}
                          className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition-colors ${
                            uploaded
                              ? 'border-success/50 bg-lightsuccess/25'
                              : 'border-border bg-card'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1">
                            <span className="text-[11px] font-semibold text-foreground leading-tight">
                              {slot.label}
                              {strictEvidence && !uploaded && (
                                <span className="text-error ml-0.5">*</span>
                              )}
                            </span>
                            {uploaded && (
                              <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
                            )}
                          </div>

                          {uploaded ? (
                            <div className="space-y-1.5">
                              <button
                                type="button"
                                onClick={() => setLightboxIdx(lbIdx)}
                                className="w-full aspect-[4/3] rounded-lg overflow-hidden border border-border bg-muted block"
                              >
                                <img
                                  src={uploaded.previewObjectUrl}
                                  alt={slot.label}
                                  className="w-full h-full object-cover"
                                />
                              </button>
                              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                                <span className="font-mono">{formatBytes(uploaded.sizeBytes)}</span>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleRemovePhoto(slot.key)}
                                  className="text-error font-semibold hover:underline"
                                >
                                  Hapus
                                </button>
                              </div>
                            </div>
                          ) : (
                            <label className="w-full aspect-[4/3] rounded-lg border border-dashed border-border hover:border-primary bg-muted/40 flex flex-col items-center justify-center gap-1 cursor-pointer text-muted-foreground hover:text-primary transition-colors">
                              {isBusy ? (
                                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                              ) : (
                                <>
                                  <Camera className="h-5 w-5" />
                                  <span className="text-[10.5px] font-medium">Ambil / Pilih</span>
                                </>
                              )}
                              <input
                                type="file"
                                accept="image/*"
                                disabled={submitting || isBusy}
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0] || null;
                                  void handleSelectPhoto(slot.key, f);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}


          </div>

          {/* Sticky Footer */}
          <div className="px-4 sm:px-6 py-3.5 border-t border-border bg-card shrink-0 flex items-center justify-between gap-2.5">
            {step === 1 ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  className="h-10 text-xs"
                >
                  Tutup
                </Button>
                <Button
                  type="button"
                  disabled={bcChecking}
                  onClick={() => void handleNextStep()}
                  className="h-10 px-5 text-xs font-semibold gap-1.5 flex-1 sm:flex-none"
                >
                  {bcChecking ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <span>Lanjut Tahap 2</span>
                      <ChevronRight className="h-4 w-4" />
                    </>
                  )}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => setStep(1)}
                  className="h-10 text-xs gap-1"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>Kembali</span>
                </Button>
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                  className="h-10 px-5 text-xs font-semibold gap-1.5 flex-1 sm:flex-none bg-success hover:bg-successemphasis text-[#0a2e28]"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span>{submitting ? 'Mengirim...' : 'Submit Permintaan Aktivasi'}</span>
                </Button>
              </>
            )}
          </div>
          {/* Center Upload Progress Overlay */}
          {submitting && (
            <div className="absolute inset-0 z-50 bg-background/85 backdrop-blur-sm flex items-center justify-center p-6 rounded-t-2xl">
              <div className="w-full max-w-xs rounded-2xl bg-card border border-border shadow-xl p-5 space-y-3 text-center">
                <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />
                <div className="space-y-1">
                  <div className="text-sm font-bold text-foreground">Mengirim Permintaan Aktivasi</div>
                  <div className="text-xs text-muted-foreground">
                    {progressLabel || 'Memproses...'}
                  </div>
                </div>
                <Progress value={progressPct} className="h-2.5" />
                <div className="text-xs font-mono font-bold text-primary tabular-nums">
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
    </>
  );
};

export default ActivationWizardSheet;
