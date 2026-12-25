import type { DateRange } from 'react-day-picker';

const FILTER_SESSION_PREFIX = 'kawal_filter_session_v1:';

export interface SerializedDateRange {
  from?: string;
  to?: string;
}

export function serializeDateRange(range?: DateRange): SerializedDateRange | null {
  if (!range?.from) return null;
  return {
    from: range.from.toISOString(),
    to: range.to ? range.to.toISOString() : undefined,
  };
}

export function deserializeDateRange(raw?: SerializedDateRange | null): DateRange | undefined {
  if (!raw?.from) return undefined;
  const from = new Date(raw.from);
  if (isNaN(from.getTime())) return undefined;
  const to = raw.to ? new Date(raw.to) : undefined;
  return {
    from,
    to: to && !isNaN(to.getTime()) ? to : undefined,
  };
}

export function loadSessionFilter<T>(pageKey: string): Partial<T> | null {
  try {
    const raw = sessionStorage.getItem(`${FILTER_SESSION_PREFIX}${pageKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as Partial<T>;
  } catch {
    return null;
  }
}

export function saveSessionFilter<T>(pageKey: string, value: T): void {
  try {
    sessionStorage.setItem(`${FILTER_SESSION_PREFIX}${pageKey}`, JSON.stringify(value));
  } catch {
    // Abaikan jika sessionStorage dibatasi browser
  }
}

export function clearSessionFilter(pageKey: string): void {
  try {
    sessionStorage.removeItem(`${FILTER_SESSION_PREFIX}${pageKey}`);
  } catch {
    // ignore
  }
}

export function clearAllFilterSessions(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(FILTER_SESSION_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // ignore
  }
}
