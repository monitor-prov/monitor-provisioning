import { sbClient } from './client';
import type { RosterAssignmentHistoryInput, RosterRecord } from 'src/types/kawal';

export async function fetchRosterByDate(dateStr: string): Promise<RosterRecord[]> {
  const { data, error } = await sbClient
    .from('roster_harian')
    .select('*')
    .eq('tanggal', dateStr);
  if (error) throw new Error(error.message);
  return (data || []) as RosterRecord[];
}

export async function upsertRosterRows(
  tanggal: string,
  rows: Omit<RosterRecord, 'id' | 'tanggal'>[],
): Promise<void> {
  const payload = rows.map((r) => ({
    tanggal,
    teknisi_id: r.teknisi_id,
    tim_id: r.tim_id || null,
    status_hadir: r.status_hadir || 'HADIR',
    catatan: r.catatan || null,
  }));
  const { error } = await sbClient
    .from('roster_harian')
    .upsert(payload, { onConflict: 'tanggal,teknisi_id' });
  if (error) throw new Error(error.message);
}

export async function insertRosterAssignmentHistory(
  rows: RosterAssignmentHistoryInput[],
): Promise<void> {
  if (!rows.length) return;
  const { error } = await sbClient.from('roster_penugasan_history').insert(rows);
  if (error) throw new Error(error.message);
}

export async function copyRosterFromPreviousDay(
  targetDate: string,
): Promise<{ sourceDate: string | null; copied: number }> {
  const { data: latestRow, error: e1 } = await sbClient
    .from('roster_harian')
    .select('tanggal')
    .lt('tanggal', targetDate)
    .order('tanggal', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (e1) throw new Error(e1.message);
  if (!latestRow?.tanggal) return { sourceDate: null, copied: 0 };

  const { data: prevRows, error: e2 } = await sbClient
    .from('roster_harian')
    .select('teknisi_id, tim_id, status_hadir, catatan')
    .eq('tanggal', latestRow.tanggal);
  if (e2) throw new Error(e2.message);

  const toCopy = (prevRows || []).map((r) => ({
    tanggal: targetDate,
    teknisi_id: r.teknisi_id,
    tim_id: r.tim_id || null,
    status_hadir: r.status_hadir || 'HADIR',
    catatan: r.catatan || null,
  }));

  if (toCopy.length > 0) {
    const { error: e3 } = await sbClient
      .from('roster_harian')
      .upsert(toCopy, { onConflict: 'tanggal,teknisi_id' });
    if (e3) throw new Error(e3.message);
  }

  return { sourceDate: latestRow.tanggal as string, copied: toCopy.length };
}
