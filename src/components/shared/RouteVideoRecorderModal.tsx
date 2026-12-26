import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Circle, Loader2, Square, Video, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from 'src/components/ui/button';
import { formatBytes } from 'src/lib/media-utils';

const MAX_DURATION_SEC = 120; // 2 menit (720p HD ~14 MB)
const MAX_RECORD_BYTES = 14 * 1024 * 1024; // 14 MB (aman di bawah batas 15 MB)
const VIDEO_BITRATE = 1_200_000; // ~1.2 Mbps (720p HD tajam untuk review rute)
const AUDIO_BITRATE = 64_000;

interface RouteVideoRecorderModalProps {
  open: boolean;
  onClose: () => void;
  onRecorded: (file: File) => void;
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

export function RouteVideoRecorderModal({
  open,
  onClose,
  onRecorded,
}: RouteVideoRecorderModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const cancelFlagRef = useRef(false);

  const [initializing, setInitializing] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedBytes, setRecordedBytes] = useState(0);

  const stopTracks = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      cancelFlagRef.current = true;
      stopTracks();
      setRecording(false);
      setElapsedSec(0);
      setRecordedBytes(0);
      setCameraError(null);
      return;
    }

    let mounted = true;
    cancelFlagRef.current = false;

    const initCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        setCameraError('Browser tidak mendukung perekam video langsung. Gunakan tombol Pilih dari Galeri.');
        return;
      }
      setInitializing(true);
      setCameraError(null);
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280, max: 1280 },
              height: { ideal: 720, max: 720 },
              frameRate: { ideal: 24, max: 30 },
            },
            audio: true,
          });
        } catch {
          // Fallback tanpa audio bila izin mikrofon ditolak
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280, max: 1280 },
              height: { ideal: 720, max: 720 },
            },
            audio: false,
          });
        }

        if (!mounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        if (!mounted) return;
        setCameraError(
          err instanceof Error
            ? `Gagal mengakses kamera: ${err.message}`
            : 'Izin kamera ditolak atau kamera tidak tersedia.',
        );
      } finally {
        if (mounted) setInitializing(false);
      }
    };

    void initCamera();

    return () => {
      mounted = false;
      cancelFlagRef.current = true;
      stopTracks();
    };
  }, [open, stopTracks]);

  const handleStopAndSave = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      cancelFlagRef.current = false;
      rec.stop();
    }
  }, []);

  const handleStartRecording = () => {
    const stream = streamRef.current;
    if (!stream || recording) return;

    const mimeType = pickSupportedMimeType();
    chunksRef.current = [];
    setElapsedSec(0);
    setRecordedBytes(0);
    cancelFlagRef.current = false;

    let rec: MediaRecorder;
    try {
      const options: MediaRecorderOptions = {
        videoBitsPerSecond: VIDEO_BITRATE,
        audioBitsPerSecond: AUDIO_BITRATE,
      };
      if (mimeType) options.mimeType = mimeType;
      rec = new MediaRecorder(stream, options);
    } catch {
      rec = new MediaRecorder(stream);
    }

    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
        const total = chunksRef.current.reduce((acc, b) => acc + b.size, 0);
        setRecordedBytes(total);
        if (total >= MAX_RECORD_BYTES && rec.state === 'recording') {
          toast.info('Batas ukuran aman 14 MB tercapai. Rekaman otomatis disimpan.');
          handleStopAndSave();
        }
      }
    };

    rec.onstop = () => {
      setRecording(false);
      if (cancelFlagRef.current) return;
      const finalMime = rec.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunksRef.current, { type: finalMime });
      if (blob.size === 0) {
        toast.warning('Rekaman video kosong.');
        return;
      }
      const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
      const file = new File([blob], `video_rute_${Date.now()}.${ext}`, { type: finalMime });
      stopTracks();
      onRecorded(file);
      onClose();
    };

    recorderRef.current = rec;
    rec.start(1000);
    setRecording(true);

    const startedAt = Date.now();
    timerRef.current = window.setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      setElapsedSec(sec);
      if (sec >= MAX_DURATION_SEC) {
        toast.info('Batas durasi 2 menit tercapai. Rekaman otomatis disimpan.');
        handleStopAndSave();
      }
    }, 500);
  };

  const handleCancel = () => {
    cancelFlagRef.current = true;
    stopTracks();
    onClose();
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Perekam Video Rute 720p HD"
      className="fixed inset-0 z-[110] pointer-events-auto bg-black flex flex-col select-none"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top HUD */}
      <div className="px-4 py-3 bg-black/70 border-b border-white/10 flex items-center justify-between gap-2 text-white shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Video className="h-4 w-4 text-warning shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">Rekam Video Rute (720p HD)</div>
            <div className="text-[10.5px] text-white/70 font-mono tabular-nums">
              {formatTimer(elapsedSec)} / 02:00 • {formatBytes(recordedBytes)} / 14 MB
            </div>
          </div>
        </div>
        <button
          type="button"
          aria-label="Tutup Perekam"
          onClick={handleCancel}
          className="w-9 h-9 rounded-lg bg-white/15 hover:bg-error text-white flex items-center justify-center transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Camera Preview */}
      <div className="flex-1 relative bg-black flex items-center justify-center overflow-hidden">
        {initializing && (
          <div className="flex flex-col items-center gap-2 text-white/80 text-xs">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
            <span>Membuka kamera belakang...</span>
          </div>
        )}
        {cameraError && (
          <div className="p-6 text-center max-w-xs space-y-3">
            <div className="text-xs text-error font-semibold">{cameraError}</div>
            <Button type="button" size="sm" variant="outline" onClick={handleCancel}>
              Tutup
            </Button>
          </div>
        )}
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`w-full h-full object-cover ${initializing || cameraError ? 'hidden' : ''}`}
        />
        {recording && (
          <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-error text-white text-[11px] font-bold flex items-center gap-1.5 shadow-lg">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
            <span>REC {formatTimer(elapsedSec)}</span>
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="px-4 py-4 bg-black/80 border-t border-white/10 flex items-center justify-center gap-3 shrink-0">
        {!recording ? (
          <Button
            type="button"
            disabled={initializing || Boolean(cameraError)}
            onClick={handleStartRecording}
            className="h-12 px-6 rounded-full bg-error hover:bg-erroremphasis text-white font-bold text-xs gap-2"
          >
            <Circle className="h-4 w-4 fill-white" />
            <span>Mulai Rekam Video Rute</span>
          </Button>
        ) : (
          <Button
            type="button"
            onClick={handleStopAndSave}
            className="h-12 px-6 rounded-full bg-success hover:bg-successemphasis text-[#0a2e28] font-bold text-xs gap-2"
          >
            <Square className="h-4 w-4 fill-current" />
            <span>Selesai &amp; Simpan Video</span>
          </Button>
        )}
      </div>
    </div>,
    document.body,
  );
}
