import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@iconify/react';
import { RefreshCw } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'src/components/ui/dialog';
import { Button } from 'src/components/ui/button';

const CHECK_INTERVAL_MS = 3 * 60 * 1000; // Cek setiap 3 menit
const MIN_CHECK_GAP_MS = 30 * 1000; // Minimal jeda 30 detik antar cek fokus tab
const SNOOZE_MS = 5 * 60 * 1000; // Tunda 5 menit jika user sedang mengisi form

const AppUpdateModal = () => {
  const [remoteVersion, setRemoteVersion] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [reloading, setReloading] = useState(false);

  const lastCheckedRef = useRef(0);
  const snoozeUntilRef = useRef(0);

  const checkForUpdate = useCallback(async (force = false) => {
    if (!import.meta.env.PROD) return;
    const now = Date.now();
    if (!force && now - lastCheckedRef.current < MIN_CHECK_GAP_MS) return;
    lastCheckedRef.current = now;

    try {
      const manifestUrl = `${import.meta.env.BASE_URL}version.json?t=${now}`;
      const res = await fetch(manifestUrl, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { version?: string };
      if (data?.version && data.version !== __APP_VERSION__) {
        setRemoteVersion(data.version);
        if (Date.now() >= snoozeUntilRef.current) {
          setOpen(true);
        }
      }
    } catch {
      // Abaikan gangguan jaringan sementara
    }
  }, []);

  useEffect(() => {
    if (!import.meta.env.PROD) return;

    const initialTimer = window.setTimeout(() => {
      void checkForUpdate(true);
    }, 15_000);

    const intervalId = window.setInterval(() => {
      void checkForUpdate(false);
    }, CHECK_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate(false);
      }
    };
    const onFocus = () => {
      void checkForUpdate(false);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [checkForUpdate]);

  // Munculkan kembali setelah waktu tunda 5 menit habis
  useEffect(() => {
    if (!remoteVersion || open) return;
    const waitMs = Math.max(1000, snoozeUntilRef.current - Date.now());
    const t = window.setTimeout(() => {
      setOpen(true);
    }, waitMs);
    return () => window.clearTimeout(t);
  }, [remoteVersion, open]);

  const handleReloadNow = () => {
    setReloading(true);
    // Tambahkan query ?v=<version> sambil mempertahankan hash route agar browser
    // mengambil index.html baru tanpa user perlu tekan Ctrl+Shift+R
    const url = new URL(window.location.href);
    url.searchParams.set('v', remoteVersion || String(Date.now()));
    window.location.replace(url.toString());
  };

  const handleSnooze = () => {
    snoozeUntilRef.current = Date.now() + SNOOZE_MS;
    setOpen(false);
  };

  if (!remoteVersion) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) handleSnooze();
      }}
    >
      <DialogContent
        className="sm:max-w-md rounded-2xl border border-primary/25 bg-card p-6 shadow-2xl"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="items-center text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-lightprimary text-primary flex items-center justify-center shadow-sm">
            <Icon icon="line-md:cloud-alt-download-loop" width={36} height={36} />
          </div>
          <DialogTitle className="text-lg font-bold text-foreground text-center">
            Pembaruan KAWAL Tersedia
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-[13px] text-muted-foreground text-center leading-relaxed">
            Versi terbaru dashboard KAWAL baru saja dirilis. Klik tombol di bawah untuk memuat
            pembaruan otomatis tanpa perlu melakukan hard refresh manual.
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="mt-4 flex flex-col-reverse sm:flex-row sm:justify-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={handleSnooze}
            disabled={reloading}
            className="sm:min-w-[130px]"
          >
            Nanti (5 Menit)
          </Button>
          <Button
            type="button"
            onClick={handleReloadNow}
            disabled={reloading}
            className="sm:min-w-[180px] gap-2 shadow-sm"
          >
            <RefreshCw className={`h-4 w-4 ${reloading ? 'animate-spin' : ''}`} />
            <span>{reloading ? 'Memuat Ulang...' : 'Perbarui Sekarang'}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AppUpdateModal;
