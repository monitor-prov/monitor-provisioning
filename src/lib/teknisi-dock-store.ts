import { useEffect, useState } from 'react';

export interface TeknisiDockCounts {
  tugas: number;
  tiket: number;
  riwayat: number;
  returned: number;
}

const DEFAULT_COUNTS: TeknisiDockCounts = {
  tugas: 0,
  tiket: 0,
  riwayat: 0,
  returned: 0,
};

let currentCounts: TeknisiDockCounts = DEFAULT_COUNTS;
const listeners = new Set<() => void>();

export function setTeknisiDockCounts(next: TeknisiDockCounts): void {
  if (
    currentCounts.tugas === next.tugas &&
    currentCounts.tiket === next.tiket &&
    currentCounts.riwayat === next.riwayat &&
    currentCounts.returned === next.returned
  ) {
    return;
  }
  currentCounts = next;
  listeners.forEach((fn) => fn());
}

export function useTeknisiDockCounts(): TeknisiDockCounts {
  const [counts, setCounts] = useState<TeknisiDockCounts>(currentCounts);

  useEffect(() => {
    const onUpdate = () => setCounts(currentCounts);
    listeners.add(onUpdate);
    onUpdate();
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  return counts;
}
