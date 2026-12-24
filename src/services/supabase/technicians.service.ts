import { sbClient } from './client';

export interface TechnicianPayload {
  nik: string | null;
  nama: string;
  service_area: string;
  is_active: boolean;
}

export async function createTechnician(payload: TechnicianPayload): Promise<void> {
  const { error } = await sbClient.from('master_teknisi').insert(payload);
  if (error) throw new Error(error.message);
}

export async function updateTechnician(id: string, payload: TechnicianPayload): Promise<void> {
  const { error } = await sbClient.from('master_teknisi').update(payload).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteTechnician(id: string): Promise<void> {
  const { error } = await sbClient.from('master_teknisi').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
