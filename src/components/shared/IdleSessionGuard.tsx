import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@iconify/react';
import { LogOut } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'src/components/ui/dialog';
import { Button } from 'src/components/ui/button';
import { useAuth } from 'src/context/AuthContext';
import {
  formatCountdownMMSS,
  getLastActivityTimestamp,
  IDLE_TIMEOUT_MS,
  IDLE_WARNING_MS,
  LAST_ACTIVITY_KEY,
  touchLastActivity,
} from 'src/lib/session-timeout';

const ACTIVITY_THROTTLE_MS = 20_000;

const IdleSessionGuard = () => {
  const { session, logout } = useAuth();
  const [warningOpen, setWarningOpen] = useState(false);
  const [remainingMs, setRemainingMs] = useState(IDLE_WARNING_MS);

  const lastTouchRef = useRef(0);
  const warningOpenRef = useRef(false);
  const signingOutRef = useRef(false);

  useEffect(() => {
    warningOpenRef.current = warningOpen;
  }, [warningOpen]);

  const staySignedIn = useCallback(() => {
    const now = Date.now();
    lastTouchRef.current = now;
    touchLastActivity(now);
    setWarningOpen(false);
    setRemainingMs(IDLE_WARNING_MS);
  }, []);

  useEffect(() => {
    if (!session) {
      setWarningOpen(false);
      signingOutRef.current = false;
      return;
    }

    // Pastikan timestamp awal selalu terisi saat sesi aktif
    if (!getLastActivityTimestamp()) {
      touchLastActivity();
    }

    const handleUserActivity = () => {
      // Saat modal peringatan 5 menit terakhir terbuka, user harus klik tombol "Tetap Masuk"
      if (warningOpenRef.current) return;
      const now = Date.now();
      if (now - lastTouchRef.current < ACTIVITY_THROTTLE_MS) return;
      lastTouchRef.current = now;
      touchLastActivity(now);
    };

    const evaluateIdle = () => {
      if (signingOutRef.current) return;
      const last = getLastActivityTimestamp() || Date.now();
      const elapsed = Date.now() - last;
      const remaining = IDLE_TIMEOUT_MS - elapsed;

      if (remaining <= 0) {
        signingOutRef.current = true;
        setWarningOpen(false);
        void logout('idle');
        return;
      }

      if (remaining <= IDLE_WARNING_MS) {
        setRemainingMs(remaining);
        setWarningOpen(true);
      } else if (warningOpenRef.current) {
        // Tab lain baru saja aktif -> tutup peringatan otomatis
        setWarningOpen(false);
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === LAST_ACTIVITY_KEY) {
        evaluateIdle();
      }
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        evaluateIdle();
      }
    };

    const events: (keyof WindowEventMap)[] = [
      'pointerdown',
      'keydown',
      'touchstart',
      'scroll',
      'wheel',
    ];
    events.forEach((ev) => window.addEventListener(ev, handleUserActivity, { passive: true }));
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    evaluateIdle();
    const intervalId = window.setInterval(evaluateIdle, warningOpen ? 1000 : 15_000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, handleUserActivity));
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.clearInterval(intervalId);
    };
  }, [session, logout, warningOpen]);

  if (!session || !warningOpen) return null;

  return (
    <Dialog open={warningOpen} onOpenChange={() => {}}>
      <DialogContent
        className="sm:max-w-md rounded-2xl border border-warning/35 bg-card p-6 shadow-2xl"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader className="items-center text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-lightwarning text-warningemphasis dark:text-warning flex items-center justify-center shadow-sm">
            <Icon icon="line-md:watch-loop" width={34} height={34} />
          </div>
          <DialogTitle className="text-lg font-bold text-foreground text-center">
            Sesi Akan Segera Berakhir
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-[13px] text-muted-foreground text-center leading-relaxed">
            Tidak terdeteksi aktivitas selama hampir 12 jam. Demi keamanan akun, sesi Anda akan
            keluar otomatis dalam:
          </DialogDescription>
          <div className="px-4 py-2 rounded-xl bg-lightwarning text-warningemphasis dark:text-warning font-mono text-2xl font-extrabold tabular-nums">
            {formatCountdownMMSS(remainingMs)}
          </div>
        </DialogHeader>

        <DialogFooter className="mt-4 flex flex-col-reverse sm:flex-row sm:justify-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={() => void logout('manual')}
            className="gap-1.5"
          >
            <LogOut className="h-4 w-4" />
            <span>Keluar Sekarang</span>
          </Button>
          <Button type="button" onClick={staySignedIn} className="sm:min-w-[160px] shadow-sm">
            Tetap Masuk
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default IdleSessionGuard;
