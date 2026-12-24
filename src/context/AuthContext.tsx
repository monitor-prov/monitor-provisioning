import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { sbClient } from 'src/services/supabase/client';
import {
  fetchUserProfile,
  getCurrentSession,
  signInWithEmailPassword,
  signOutUser,
} from 'src/services/supabase/auth.service';
import type { UserProfile } from 'src/types/kawal';

interface AuthContextValue {
  session: Session | null;
  profile: UserProfile | null;
  isLoadingAuth: boolean;
  mustChangePassword: boolean;
  lastPasswordAttempt: string;
  isAdmin: boolean;
  isServiceArea: boolean;
  isViewer: boolean;
  canManage: boolean;
  canDownload: boolean;
  userServiceArea: string | null;
  login: (email: string, password: string) => Promise<{ error: string | null }>;
  logout: () => Promise<void>;
  markPasswordChanged: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [lastPasswordAttempt, setLastPasswordAttempt] = useState('');

  const hydrateSession = useCallback(async (nextSession: Session | null) => {
    if (!nextSession) {
      setSession(null);
      setProfile(null);
      setIsLoadingAuth(false);
      return;
    }

    const userProfile = await fetchUserProfile(nextSession);
    if (userProfile.is_active === false) {
      await signOutUser();
      setSession(null);
      setProfile(null);
      setLastPasswordAttempt('');
      setIsLoadingAuth(false);
      throw new Error('Akun Anda sedang dinonaktifkan. Hubungi Administrator.');
    }

    setSession(nextSession);
    setProfile(userProfile);
    setIsLoadingAuth(false);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { data } = await getCurrentSession();
        if (!mounted) return;
        await hydrateSession(data.session);
      } catch {
        if (mounted) {
          setSession(null);
          setProfile(null);
          setIsLoadingAuth(false);
        }
      }
    })();

    const { data: authListener } = sbClient.auth.onAuthStateChange((_event, nextSession) => {
      if (!nextSession) {
        setSession(null);
        setProfile(null);
        setLastPasswordAttempt('');
        setIsLoadingAuth(false);
      } else {
        setSession(nextSession);
      }
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [hydrateSession]);

  const login = useCallback(
    async (email: string, password: string): Promise<{ error: string | null }> => {
      setLastPasswordAttempt(password);
      const { data, error } = await signInWithEmailPassword(email, password);
      if (error) {
        setLastPasswordAttempt('');
        if (/banned|disabled/i.test(error.message)) {
          return { error: 'Akun Anda sedang dinonaktifkan oleh Administrator.' };
        }
        if (/invalid login credentials/i.test(error.message)) {
          return { error: 'Email atau password yang Anda masukkan tidak sesuai.' };
        }
        return { error: error.message };
      }

      try {
        await hydrateSession(data.session);
        return { error: null };
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : 'Gagal memverifikasi profil pengguna.',
        };
      }
    },
    [hydrateSession],
  );

  const logout = useCallback(async () => {
    setLastPasswordAttempt('');
    await signOutUser();
    setSession(null);
    setProfile(null);
  }, []);

  const markPasswordChanged = useCallback(() => {
    setLastPasswordAttempt('');
    setProfile((prev) => (prev ? { ...prev, must_change_password: false } : prev));
  }, []);

  const role = profile?.role || 'viewer';
  const isAdmin = role === 'admin';
  const userServiceArea = role === 'service_area' ? profile?.service_area || null : null;
  const isServiceArea = role === 'service_area' && Boolean(userServiceArea);
  const isViewer = role === 'viewer';

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        isLoadingAuth,
        mustChangePassword: Boolean(profile?.must_change_password),
        lastPasswordAttempt,
        isAdmin,
        isServiceArea,
        isViewer,
        canManage: isAdmin || isServiceArea,
        canDownload: !isViewer,
        userServiceArea,
        login,
        logout,
        markPasswordChanged,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
