import { Navigate, Outlet } from 'react-router';
import { useAuth } from 'src/context/AuthContext';
import Spinner from 'src/views/spinner/Spinner';
import ForcePasswordDialog from 'src/features/auth/ForcePasswordDialog';

export function RequireAuth() {
  const { session, isLoadingAuth, mustChangePassword } = useAuth();
  if (isLoadingAuth) return <Spinner />;
  if (!session) return <Navigate to="/auth/login" replace />;
  if (mustChangePassword) return <ForcePasswordDialog />;
  return <Outlet />;
}

export function RequireGuest() {
  const { session, isLoadingAuth, mustChangePassword } = useAuth();
  if (isLoadingAuth) return <Spinner />;
  if (session && !mustChangePassword) return <Navigate to="/" replace />;
  return <Outlet />;
}

export function RequireAdmin() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return <Navigate to="/" replace />;
  return <Outlet />;
}
