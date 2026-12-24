export const IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000; // 12 jam
export const IDLE_WARNING_MS = 5 * 60 * 1000; // Peringatan 5 menit terakhir
export const LAST_ACTIVITY_KEY = 'kawal_last_activity_at';
export const IDLE_EXPIRED_KEY = 'kawal_idle_expired_notice';

export const IDLE_EXPIRED_MESSAGE =
  'Sesi Anda berakhir otomatis karena tidak ada aktivitas selama 12 jam. Silakan login kembali.';

export function getLastActivityTimestamp(): number | null {
  try {
    const raw = localStorage.getItem(LAST_ACTIVITY_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function touchLastActivity(now = Date.now()): void {
  try {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
  } catch {
    // ignore storage restriction
  }
}

export function clearLastActivity(): void {
  try {
    localStorage.removeItem(LAST_ACTIVITY_KEY);
  } catch {
    // ignore
  }
}

export function isSessionIdleExpired(now = Date.now()): boolean {
  const last = getLastActivityTimestamp();
  if (!last) return false;
  return now - last >= IDLE_TIMEOUT_MS;
}

export function setIdleExpiredNotice(): void {
  try {
    localStorage.setItem(IDLE_EXPIRED_KEY, '1');
  } catch {
    // ignore
  }
}

export function hasIdleExpiredNotice(): boolean {
  try {
    return localStorage.getItem(IDLE_EXPIRED_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearIdleExpiredNotice(): void {
  try {
    localStorage.removeItem(IDLE_EXPIRED_KEY);
  } catch {
    // ignore
  }
}

export function formatCountdownMMSS(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
