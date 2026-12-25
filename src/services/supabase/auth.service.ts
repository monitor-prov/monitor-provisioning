import type { Session } from '@supabase/supabase-js';
import { sbClient } from './client';
import { normalizeSAName } from 'src/lib/kawal-logic';
import { normalizeLoginIdentifier, normalizeUserRole } from 'src/lib/roles';
import type { UserProfile } from 'src/types/kawal';

export async function signInWithEmailPassword(identifier: string, password: string) {
  const email = normalizeLoginIdentifier(identifier);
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
  const fallbackRole = normalizeUserRole(
    (user?.app_metadata?.role as string | undefined) ||
      (user?.user_metadata?.role as string | undefined) ||
      'viewer',
  );
  const fallbackSa =
    (user?.app_metadata?.service_area as string | undefined) ||
    (user?.user_metadata?.service_area as string | undefined) ||
    null;
  const fallbackTekId = (user?.user_metadata?.teknisi_id as string | undefined) || null;

  if (!user?.id) {
    return {
      full_name: fallbackName,
      role: fallbackRole,
      service_area:
        (fallbackRole === 'service_area' || fallbackRole === 'teknisi') && fallbackSa
          ? normalizeSAName(fallbackSa)
          : null,
      teknisi_id: fallbackRole === 'teknisi' ? fallbackTekId : null,
      is_active: true,
      must_change_password: false,
    };
  }

  // Coba query dengan kolom teknisi_id (Fase 1+), fallback otomatis bila migrasi belum dijalankan
  try {
    let { data, error } = await sbClient
      .from('user_profiles')
      .select('full_name, role, service_area, teknisi_id, is_active, must_change_password')
      .eq('id', user.id)
      .maybeSingle();

    if (error && /teknisi_id/i.test(error.message)) {
      const legacyRes = await sbClient
        .from('user_profiles')
        .select('full_name, role, service_area, is_active, must_change_password')
        .eq('id', user.id)
        .maybeSingle();
      data = legacyRes.data ? { ...legacyRes.data, teknisi_id: fallbackTekId } : null;
      error = legacyRes.error;
    }

    if (!error && data) {
      const r = normalizeUserRole(data.role || fallbackRole);
      const rawSa = data.service_area || fallbackSa;
      return {
        id: user.id,
        email: user.email,
        full_name: data.full_name || fallbackName,
        role: r,
        service_area:
          (r === 'service_area' || r === 'teknisi') && rawSa ? normalizeSAName(rawSa) : null,
        teknisi_id: r === 'teknisi' ? (data.teknisi_id || fallbackTekId || null) : null,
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
      const r = normalizeUserRole(data.role || fallbackRole);
      return {
        id: user.id,
        email: user.email,
        full_name: data.full_name || fallbackName,
        role: r,
        service_area:
          (r === 'service_area' || r === 'teknisi') && fallbackSa
            ? normalizeSAName(fallbackSa)
            : null,
        teknisi_id: r === 'teknisi' ? fallbackTekId : null,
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
      (fallbackRole === 'service_area' || fallbackRole === 'teknisi') && fallbackSa
        ? normalizeSAName(fallbackSa)
        : null,
    teknisi_id: fallbackRole === 'teknisi' ? fallbackTekId : null,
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
