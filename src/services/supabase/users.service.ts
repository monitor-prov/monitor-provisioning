import { sbClient } from './client';
import type { ManagedUser, UserRole } from 'src/types/kawal';

export async function adminListUsers(): Promise<ManagedUser[]> {
  const { data, error } = await sbClient.rpc('admin_list_users');
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : []) as ManagedUser[];
}

export async function adminCreateUser(params: {
  email: string;
  password: string;
  fullName: string;
  role: UserRole;
  serviceArea: string | null;
  teknisiId?: string | null;
}): Promise<void> {
  const { error } = await sbClient.rpc('admin_create_user', {
    p_email: params.email,
    p_password: params.password,
    p_full_name: params.fullName,
    p_role: params.role,
    p_service_area: params.serviceArea,
    p_teknisi_id: params.teknisiId || null,
  });
  if (error) throw new Error(error.message);
}

export async function adminUpdateUserProfile(params: {
  userId: string;
  fullName: string;
  role: UserRole;
  serviceArea: string | null;
  teknisiId?: string | null;
}): Promise<void> {
  const { error } = await sbClient.rpc('admin_update_user_profile', {
    p_user_id: params.userId,
    p_full_name: params.fullName,
    p_role: params.role,
    p_service_area: params.serviceArea,
    p_teknisi_id: params.teknisiId || null,
  });
  if (error) throw new Error(error.message);
}

export async function adminResetUserPassword(
  userId: string,
  newPassword: string | null,
): Promise<{ email?: string; default_password?: string } | null> {
  const { data, error } = await sbClient.rpc('admin_reset_user_password', {
    p_user_id: userId,
    p_new_password: newPassword,
  });
  if (error) throw new Error(error.message);
  return (data || null) as { email?: string; default_password?: string } | null;
}

export async function adminSetUserActive(userId: string, isActive: boolean): Promise<void> {
  const { error } = await sbClient.rpc('admin_set_user_active', {
    p_user_id: userId,
    p_is_active: isActive,
  });
  if (error) throw new Error(error.message);
}

export async function adminDeleteUser(userId: string): Promise<void> {
  const { error } = await sbClient.rpc('admin_delete_user', { p_user_id: userId });
  if (error) throw new Error(error.message);
}
