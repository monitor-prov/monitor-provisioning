import type { Session } from '@supabase/supabase-js';
import { sbClient } from './client';
import { normalizeSAName } from 'src/lib/kawal-logic';
import type { UserProfile, UserRole } from 'src/types/kawal';

export async function signInWithEmailPassword(email: string, password: string) {
  return sbClient.auth.signInWithPassword({ email, password });
}

export async function signOutUser() {
  return sbClient.auth.signOut();
}

export async function getCurrentSession() {
  return sbClient.auth.getSession();
}

export async function fetchUserProfile(session: Session | null): Promise<UserProfile> {
  const user = session?.user;
  const fallbackName =
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email?.split('@')[0] ||
    'User';
  const fallbackRole = String(
    user?.app_metadata?.role || user?.user_metadata?.role || 'viewer',
  ).toLowerCase() as UserRole;
  const fallbackSa =
    (user?.app_metadata?.service_area as string | undefined) ||
    (user?.user_metadata?.service_area as string | undefined) ||
    null;

  if (!user?.id) {
    return {
      full_name: fallbackName,
      role: fallbackRole,
      service_area: fallbackSa ? normalizeSAName(fallbackSa) : null,
      is_active: true,
      must_change_password: false,
    };
  }

  try {
    const { data, error } = await sbClient
      .from('user_profiles')
      .select('full_name, role, service_area, is_active, must_change_password')
      .eq('id', user.id)
      .maybeSingle();

    if (!error && data) {
      const r = String(data.role || fallbackRole).trim().toLowerCase() as UserRole;
      return {
        id: user.id,
        email: user.email,
        full_name: data.full_name || fallbackName,
        role: r,
        service_area:
          r === 'service_area' && (data.service_area || fallbackSa)
            ? normalizeSAName(data.service_area || fallbackSa)
            : null,
        is_active: data.is_active !== false,
        must_change_password: Boolean(data.must_change_password),
      };
    }
  } catch {
    // fallback ke tabel profiles
  }

  try {
    const { data, error } = await sbClient
      .from('profiles')
      .select('full_name, role')
      .eq('id', user.id)
      .maybeSingle();

    if (!error && data) {
      const r = String(data.role || fallbackRole).trim().toLowerCase() as UserRole;
      return {
        id: user.id,
        email: user.email,
        full_name: data.full_name || fallbackName,
        role: r,
        service_area:
          r === 'service_area' && fallbackSa ? normalizeSAName(fallbackSa) : null,
        is_active: true,
        must_change_password: false,
      };
    }
  } catch {
    // fallback metadata
  }

  return {
    id: user.id,
    email: user.email,
    full_name: fallbackName,
    role: fallbackRole,
    service_area:
      fallbackRole === 'service_area' && fallbackSa ? normalizeSAName(fallbackSa) : null,
    is_active: true,
    must_change_password: false,
  };
}

export async function updatePasswordAndCompleteFirstChange(newPassword: string): Promise<void> {
  const { error: authErr } = await sbClient.auth.updateUser({ password: newPassword });
  if (authErr) throw authErr;

  const { error: rpcErr } = await sbClient.rpc('complete_first_password_change');
  if (rpcErr) throw rpcErr;
}
