import { sbClient } from './client';
import type { TechnicianRecord } from 'src/types/kawal';

export interface TechnicianPayload {
  nik: string | null;
  nama: string;
  service_area: string;
  is_active: boolean;
}

export interface TechnicianAccountInfo {
  teknisi_id: string;
  user_id: string;
  email: string;
  is_active: boolean;
  must_change_password: boolean;
  last_sign_in_at: string | null;
}

export interface ProvisionedAccountResult {
  user_id?: string;
  email: string;
  login_id: string;
  password: string;
  teknisi_id?: string;
}

export async function createTechnician(payload: TechnicianPayload): Promise<TechnicianRecord> {
  const { data, error } = await sbClient
    .from('master_teknisi')
    .insert(payload)
    .select('id, nik, nama, service_area, is_active')
    .single();
  if (error) throw new Error(error.message);
  return data as TechnicianRecord;
}

export async function updateTechnician(id: string, payload: TechnicianPayload): Promise<void> {
  const { error } = await sbClient.from('master_teknisi').update(payload).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteTechnician(id: string): Promise<void> {
  const { error } = await sbClient.from('master_teknisi').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function listTechnicianAccounts(): Promise<TechnicianAccountInfo[]> {
  const { data, error } = await sbClient.rpc('list_technician_accounts');
  if (error) {
    // Graceful fallback jika SQL migrasi akun teknisi belum dijalankan
    if (/function|does not exist|schema cache/i.test(error.message)) {
      return [];
    }
    throw new Error(error.message);
  }
  return (Array.isArray(data) ? data : []) as TechnicianAccountInfo[];
}

export async function provisionTechnicianAccount(params: {
  teknisiId: string;
  loginId?: string | null;
  password?: string | null;
}): Promise<ProvisionedAccountResult> {
  const { data, error } = await sbClient.rpc('provision_technician_account', {
    p_teknisi_id: params.teknisiId,
    p_login_id: params.loginId?.trim() || null,
    p_password: params.password?.trim() || null,
  });
  if (error) throw new Error(error.message);
  return data as ProvisionedAccountResult;
}

export async function syncTechnicianAccountStatus(params: {
  teknisiId: string;
  fullName: string;
  serviceArea: string;
  isActive: boolean;
}): Promise<void> {
  const { error } = await sbClient.rpc('sync_technician_account_status', {
    p_teknisi_id: params.teknisiId,
    p_full_name: params.fullName,
    p_service_area: params.serviceArea,
    p_is_active: params.isActive,
  });
  if (error && !/function|does not exist|schema cache/i.test(error.message)) {
    throw new Error(error.message);
  }
}

export async function resetTechnicianPassword(
  teknisiId: string,
  newPassword?: string | null,
): Promise<ProvisionedAccountResult> {
  const { data, error } = await sbClient.rpc('reset_technician_password', {
    p_teknisi_id: teknisiId,
    p_new_password: newPassword?.trim() || null,
  });
  if (error) throw new Error(error.message);
  return data as ProvisionedAccountResult;
}
