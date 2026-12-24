import { sbClient } from './client';
import type { TeamRecord } from 'src/types/kawal';

export interface TeamPayload {
  nama_tim: string;
  homebase_sa: string;
  mitra: string | null;
  is_active: boolean;
}

export async function createTeam(payload: TeamPayload): Promise<TeamRecord> {
  const { data, error } = await sbClient
    .from('master_tim')
    .insert(payload)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as TeamRecord;
}

export async function updateTeam(id: string, payload: TeamPayload): Promise<void> {
  const { error } = await sbClient.from('master_tim').update(payload).eq('id', id);
  if (error) throw new Error(error.message);
}

// Hapus relasi tim_anggota terlebih dahulu, lalu master_tim (sesuai kontrak KAWAL existing)
export async function deleteTeam(id: string): Promise<void> {
  const { error: memberDeleteError } = await sbClient
    .from('tim_anggota')
    .delete()
    .eq('tim_id', id);
  if (memberDeleteError) {
    throw new Error(`Gagal menghapus anggota mapping tim: ${memberDeleteError.message}`);
  }

  const { error: teamDeleteError } = await sbClient.from('master_tim').delete().eq('id', id);
  if (teamDeleteError) {
    throw new Error(`Mapping anggota dibersihkan, tetapi tim gagal dihapus: ${teamDeleteError.message}`);
  }
}

export async function saveTeamMembers(timId: string, memberIds: string[]): Promise<void> {
  const cleanIds = memberIds.filter(Boolean);
  const { error: d1 } = await sbClient.from('tim_anggota').delete().eq('tim_id', timId);
  if (d1) throw new Error(d1.message);

  if (cleanIds.length > 0) {
    const { error: d2 } = await sbClient.from('tim_anggota').delete().in('teknisi_id', cleanIds);
    if (d2) throw new Error(d2.message);

    const rows = cleanIds.map((tekId, idx) => ({
      tim_id: timId,
      teknisi_id: tekId,
      peran: idx === 0 ? 'LEADER' : 'ANGGOTA',
    }));
    const { error: insErr } = await sbClient.from('tim_anggota').insert(rows);
    if (insErr) throw new Error(insErr.message);
  }
}
