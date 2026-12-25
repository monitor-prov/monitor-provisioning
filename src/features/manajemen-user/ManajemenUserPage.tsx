import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '@iconify/react';
import { Copy, KeyRound, Loader2, Pencil, Plus, Search, Trash2, UserCheck, UserX, X } from 'lucide-react';
import { toast } from 'sonner';
import BreadcrumbComp from 'src/layouts/full/shared/breadcrumb/BreadcrumbComp';
import CardBox from 'src/components/shared/CardBox';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import { Badge } from 'src/components/ui/badge';
import { Progress } from 'src/components/ui/progress';
import { Skeleton } from 'src/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'src/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'src/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from 'src/components/ui/alert-dialog';
import { useAuth } from 'src/context/AuthContext';
import { useKawalData } from 'src/context/KawalDataContext';
import {
  evaluatePasswordStrength,
  fmtShortDate,
  generateStrongPassword,
  SA_ANALYTICS_ORDER,
} from 'src/lib/kawal-logic';
import { getTeknisiSA } from 'src/lib/team-helpers';
import {
  ALL_ROLES,
  formatLoginDisplay,
  getRoleMeta,
  INTERNAL_EMAIL_DOMAIN,
  normalizeLoginIdentifier,
} from 'src/lib/roles';
import { getUserAvatarImage } from 'src/lib/avatars';
import {
  adminCreateUser,
  adminDeleteUser,
  adminListUsers,
  adminResetUserPassword,
  adminSetUserActive,
  adminUpdateUserProfile,
} from 'src/services/supabase/users.service';
import { loadSessionFilter, saveSessionFilter } from 'src/lib/filter-session';
import type { ManagedUser, UserRole } from 'src/types/kawal';

const ManajemenUserPage = () => {
  const { session, isAdmin } = useAuth();
  const { teknisi, lookups } = useKawalData();
  const selfId = session?.user?.id || '';

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedUsers] = useState(() =>
    loadSessionFilter<{ searchText: string; roleFilter: 'ALL' | UserRole }>('manajemen_user'),
  );
  const [searchText, setSearchText] = useState(() => savedUsers?.searchText ?? '');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>(
    () => savedUsers?.roleFilter ?? 'ALL',
  );

  useEffect(() => {
    saveSessionFilter('manajemen_user', { searchText, roleFilter });
  }, [searchText, roleFilter]);

  // Add / Edit User Modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<ManagedUser | null>(null);
  const [loginInput, setLoginInput] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('service_area');
  const [serviceArea, setServiceArea] = useState<string>('SA PEKALONGAN');
  const [teknisiId, setTeknisiId] = useState<string>('__NONE__');
  const [password, setPassword] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  // Reset Password Dialog
  const [resetTarget, setResetTarget] = useState<ManagedUser | null>(null);
  const [customResetPwd, setCustomResetPwd] = useState('');
  const [resetting, setResetting] = useState(false);

  // Credential Display Dialog
  const [credModal, setCredModal] = useState<{
    open: boolean;
    title: string;
    loginId: string;
    email: string;
    password: string;
    note: string;
  }>({ open: false, title: '', loginId: '', email: '', password: '', note: '' });

  // Toggle Active / Delete AlertDialog
  const [toggleTarget, setToggleTarget] = useState<{ user: ManagedUser; nextActive: boolean } | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<ManagedUser | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await adminListUsers();
      setUsers(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar user.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const teknisiById = useMemo(
    () => new Map(teknisi.map((t) => [String(t.id), t])),
    [teknisi],
  );

  const filteredTeknisiForSa = useMemo(
    () =>
      teknisi
        .filter((t) => t.is_active !== false)
        .filter((t) => getTeknisiSA(t, lookups) === serviceArea)
        .sort((a, b) => a.nama.localeCompare(b.nama)),
    [teknisi, lookups, serviceArea],
  );

  const kpi = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.is_active).length;
    const inactive = total - active;
    const mustChange = users.filter((u) => u.must_change_password).length;
    return { total, active, inactive, mustChange };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (!q) return true;
      const linkedTek = u.teknisi_id ? teknisiById.get(String(u.teknisi_id)) : null;
      return `${u.email || ''} ${formatLoginDisplay(u.email)} ${u.full_name || ''} ${u.role || ''} ${u.service_area || ''} ${linkedTek?.nama || ''} ${linkedTek?.nik || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [users, searchText, roleFilter, teknisiById]);

  const pwdStrength = evaluatePasswordStrength(password);
  const resetPwdStrength = evaluatePasswordStrength(customResetPwd);
  const selectedRoleMeta = getRoleMeta(role);
  const normalizedPreviewEmail = normalizeLoginIdentifier(loginInput);

  const openUserModal = (target: ManagedUser | null) => {
    setEditTarget(target);
    setLoginInput(target ? formatLoginDisplay(target.email) : '');
    setFullName(target?.full_name || '');
    setRole(target?.role || 'service_area');
    setServiceArea(target?.service_area || 'SA PEKALONGAN');
    setTeknisiId(target?.teknisi_id ? String(target.teknisi_id) : '__NONE__');
    setPassword(target ? '' : generateStrongPassword(14));
    setUserModalOpen(true);
  };

  const handleSelectLinkedTeknisi = (val: string) => {
    setTeknisiId(val);
    if (val === '__NONE__') return;
    const tek = teknisiById.get(val);
    if (!tek) return;
    if (!fullName.trim()) setFullName(tek.nama);
    if (!editTarget && !loginInput.trim() && tek.nik) {
      setLoginInput(String(tek.nik).trim());
    }
  };

  const handleSaveUser = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const resolvedEmail = normalizeLoginIdentifier(loginInput);
    const cleanName = fullName.trim();
    const effSa = selectedRoleMeta.needsServiceArea ? serviceArea : null;
    const effTekId =
      selectedRoleMeta.needsTeknisiLink && teknisiId !== '__NONE__' ? teknisiId : null;

    if (!cleanName || (!editTarget && !resolvedEmail)) {
      toast.warning('NIK/Username/Email dan nama lengkap wajib diisi.');
      return;
    }
    if (!editTarget && !pwdStrength.isValid) {
      toast.warning(
        'Password default harus minimal 8 karakter (huruf besar, huruf kecil, angka, simbol).',
      );
      return;
    }

    setSavingUser(true);
    try {
      if (editTarget) {
        await adminUpdateUserProfile({
          userId: editTarget.id,
          fullName: cleanName,
          role,
          serviceArea: effSa,
          teknisiId: effTekId,
        });
        setUserModalOpen(false);
        await loadUsers();
        toast.success(`Profil ${formatLoginDisplay(editTarget.email)} diperbarui.`);
      } else {
        await adminCreateUser({
          email: resolvedEmail,
          password,
          fullName: cleanName,
          role,
          serviceArea: effSa,
          teknisiId: effTekId,
        });
        setUserModalOpen(false);
        await loadUsers();
        setCredModal({
          open: true,
          title: 'User Berhasil Dibuat',
          loginId: formatLoginDisplay(resolvedEmail),
          email: resolvedEmail,
          password,
          note: 'User wajib mengganti password saat login pertama.',
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan user.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!resetTarget) return;
    const cleanCustom = customResetPwd.trim();
    if (cleanCustom && !resetPwdStrength.isValid) {
      toast.warning(
        'Password kustom harus minimal 8 karakter (huruf besar, huruf kecil, angka, simbol).',
      );
      return;
    }

    setResetting(true);
    try {
      const res = await adminResetUserPassword(resetTarget.id, cleanCustom || null);
      const targetEmail = res?.email || resetTarget.email;
      const newPwd = res?.default_password || cleanCustom || '(Password default akun)';
      setResetTarget(null);
      setCustomResetPwd('');
      await loadUsers();
      setCredModal({
        open: true,
        title: 'Password Berhasil Direset',
        loginId: formatLoginDisplay(targetEmail),
        email: targetEmail,
        password: newPwd,
        note: 'Sesi aktif user telah diputus dan status wajib ganti password diaktifkan.',
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mereset password.');
    } finally {
      setResetting(false);
    }
  };

  const handleConfirmToggleActive = async () => {
    if (!toggleTarget) return;
    setBusyAction(true);
    try {
      await adminSetUserActive(toggleTarget.user.id, toggleTarget.nextActive);
      toast.success(
        toggleTarget.nextActive
          ? `${formatLoginDisplay(toggleTarget.user.email)} diaktifkan.`
          : `${formatLoginDisplay(toggleTarget.user.email)} dinonaktifkan.`,
      );
      setToggleTarget(null);
      await loadUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status user.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyAction(true);
    try {
      await adminDeleteUser(deleteTarget.id);
      toast.success(`User ${formatLoginDisplay(deleteTarget.email)} dihapus permanen.`);
      setDeleteTarget(null);
      await loadUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus user.');
    } finally {
      setBusyAction(false);
    }
  };

  const copyCredentialText = async () => {
    const txt = `Login: ${credModal.loginId}
Password: ${credModal.password}`;
    try {
      await navigator.clipboard.writeText(txt);
      toast.success('Kredensial disalin ke clipboard.');
    } catch {
      toast.info('Salin teks secara manual.');
    }
  };

  return (
    <div className="space-y-6">
      <BreadcrumbComp
        title="Manajemen User"
        subtitle="Kelola akun login NIK/Username (@prov.com), 8 role akses, tautan teknisi, dan keamanan password."
        items={[{ title: 'Home', to: '/' }, { title: 'Manajemen User' }]}
      />

      {/* 4 Pastel KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="ta-top-card bg-lightprimary p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Total User
            </div>
            <div className="text-[28px] font-extrabold text-primary tabular-nums mt-1">
              {kpi.total}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <Icon icon="line-md:account" width={22} height={22} />
          </div>
        </div>

        <div className="ta-top-card bg-lightsuccess p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-successemphasis dark:text-success">
              Aktif
            </div>
            <div className="text-[28px] font-extrabold text-successemphasis dark:text-success tabular-nums mt-1">
              {kpi.active}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-success/20 text-successemphasis dark:text-success flex items-center justify-center shrink-0">
            <Icon icon="line-md:confirm-circle" width={22} height={22} />
          </div>
        </div>

        <div className="ta-top-card bg-lighterror p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-error">
              Nonaktif
            </div>
            <div className="text-[28px] font-extrabold text-error tabular-nums mt-1">
              {kpi.inactive}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-error/15 text-error flex items-center justify-center shrink-0">
            <Icon icon="line-md:account-remove" width={22} height={22} />
          </div>
        </div>

        <div className="ta-top-card bg-lightwarning p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-warningemphasis dark:text-warning">
              Wajib Ganti PW
            </div>
            <div className="text-[28px] font-extrabold text-warningemphasis dark:text-warning tabular-nums mt-1">
              {kpi.mustChange}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-warning/20 text-warningemphasis dark:text-warning flex items-center justify-center shrink-0">
            <Icon icon="line-md:security" width={22} height={22} />
          </div>
        </div>
      </div>

      {/* Main Users Table Card */}
      <CardBox className="p-0 overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Cari NIK, username, nama, SA..."
                className="h-[38px] pl-8 pr-8 text-xs"
              />
              {searchText && (
                <button
                  type="button"
                  aria-label="Hapus pencarian"
                  onClick={() => setSearchText('')}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-error"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <Select
              value={roleFilter}
              onValueChange={(v) => setRoleFilter(v as 'ALL' | UserRole)}
            >
              <SelectTrigger className="w-44 h-[38px] text-xs">
                <SelectValue placeholder="Semua Role" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua Role</SelectItem>
                {ALL_ROLES.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={() => openUserModal(null)}
            className="h-[38px] px-4 text-xs gap-1.5 shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah User</span>
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-muted/70 border-b border-border text-muted-foreground font-bold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="py-3.5 px-4 w-10 text-center">No</th>
                <th className="py-3.5 px-4 min-w-[230px]">Login ID &amp; Nama</th>
                <th className="py-3.5 px-4 min-w-[125px]">Role</th>
                <th className="py-3.5 px-4 min-w-[155px]">Scope / Teknisi</th>
                <th className="py-3.5 px-4 min-w-[95px]">Status</th>
                <th className="py-3.5 px-4 min-w-[125px]">Password</th>
                <th className="py-3.5 px-4 min-w-[125px]">Login Terakhir</th>
                <th className="py-3.5 px-4 text-right min-w-[230px]">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    {Array.from({ length: 8 }).map((__, c) => (
                      <td key={c} className="py-3.5 px-4">
                        <Skeleton className="h-4 w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : errorMsg ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-error">
                    <div className="font-semibold mb-2">{errorMsg}</div>
                    <Button type="button" variant="outline" size="sm" onClick={() => void loadUsers()}>
                      Coba Lagi
                    </Button>
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    Tidak ada user ditemukan.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u, idx) => {
                  const isSelf = u.id === selfId;
                  const meta = getRoleMeta(u.role);
                  const loginDisp = formatLoginDisplay(u.email);
                  const linkedTek = u.teknisi_id ? teknisiById.get(String(u.teknisi_id)) : null;
                  const avatarSrc = getUserAvatarImage({
                    id: u.id,
                    email: u.email,
                    role: u.role,
                    serviceArea: u.service_area,
                  });

                  return (
                    <tr key={u.id} className="hover:bg-lightprimary/35 transition-colors">
                      <td className="py-3 px-4 text-center font-mono text-muted-foreground tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={avatarSrc}
                            alt={u.full_name || loginDisp}
                            className="w-9 h-9 rounded-full object-cover shrink-0 ring-1 ring-border"
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-foreground flex items-center gap-1.5">
                              <span className="truncate font-mono">{loginDisp}</span>
                              {isSelf && (
                                <Badge variant="lightPrimary" className="text-[9.5px] px-1.5 py-0">
                                  Anda
                                </Badge>
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {u.full_name || '-'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant={meta.badgeVariant} className="text-[10px] font-bold uppercase">
                          {meta.label}
                        </Badge>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-foreground">{u.service_area || 'Semua SA'}</div>
                        {u.role === 'teknisi' && (
                          <div className="text-[10.5px] text-muted-foreground truncate max-w-[180px]">
                            {linkedTek
                              ? `${linkedTek.nama}${linkedTek.nik ? ` (${linkedTek.nik})` : ''}`
                              : 'Belum ditautkan ke Master Teknisi'}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <Badge
                          variant={u.is_active ? 'lightSuccess' : 'lightError'}
                          className="text-[10px] font-bold"
                        >
                          {u.is_active ? 'AKTIF' : 'NONAKTIF'}
                        </Badge>
                      </td>
                      <td className="py-3 px-4">
                        {u.must_change_password ? (
                          <Badge variant="lightWarning" className="text-[10px] font-bold">
                            Wajib Ganti
                          </Badge>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">Sudah Ganti</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {u.last_sign_in_at ? fmtShortDate(u.last_sign_in_at) : 'Belum pernah'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openUserModal(u)}
                            className="h-7 px-2 text-[11px] gap-1 border-input text-foreground hover:bg-lightprimary hover:text-primary"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setResetTarget(u);
                              setCustomResetPwd('');
                            }}
                            className="h-7 px-2 text-[11px] gap-1 border-input text-foreground hover:bg-lightwarning hover:text-warningemphasis"
                          >
                            <KeyRound className="h-3 w-3" />
                            <span>Reset PW</span>
                          </Button>
                          {!isSelf && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  setToggleTarget({ user: u, nextActive: !u.is_active })
                                }
                                title={u.is_active ? 'Nonaktifkan user' : 'Aktifkan user'}
                                className={`h-7 px-2 text-[11px] gap-1 border-input ${
                                  u.is_active
                                    ? 'text-warningemphasis hover:bg-lightwarning'
                                    : 'text-successemphasis hover:bg-lightsuccess'
                                }`}
                              >
                                {u.is_active ? (
                                  <UserX className="h-3 w-3" />
                                ) : (
                                  <UserCheck className="h-3 w-3" />
                                )}
                                <span>{u.is_active ? 'Nonaktifkan' : 'Aktifkan'}</span>
                              </Button>
                              <button
                                type="button"
                                aria-label={`Hapus ${loginDisp}`}
                                onClick={() => setDeleteTarget(u)}
                                className="w-7 h-7 rounded-lg border border-border bg-muted text-error hover:bg-error hover:border-error hover:text-white inline-flex items-center justify-center transition-colors"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CardBox>

      {/* Add / Edit User Modal */}
      <Dialog open={userModalOpen} onOpenChange={setUserModalOpen}>
        <DialogContent className="sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>{editTarget ? 'Edit User' : 'Tambah User'}</DialogTitle>
            <DialogDescription className="text-xs">
              {editTarget
                ? 'Perbarui nama tampilan, role akses, batas Service Area, atau tautan teknisi.'
                : `Masukkan NIK/Username (otomatis menjadi @${INTERNAL_EMAIL_DOMAIN}) atau email lengkap.`}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveUser} className="space-y-4 mt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Role</Label>
                <Select
                  value={role}
                  onValueChange={(v) => {
                    const nextRole = v as UserRole;
                    setRole(nextRole);
                    if (nextRole !== 'teknisi') setTeknisiId('__NONE__');
                  }}
                >
                  <SelectTrigger className="w-full h-10 text-xs">
                    <SelectValue placeholder="Pilih Role" />
                  </SelectTrigger>
                  <SelectContent>
                    {ALL_ROLES.map((r) => (
                      <SelectItem key={r.value} value={r.value}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {selectedRoleMeta.needsServiceArea && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Service Area</Label>
                  <Select
                    value={serviceArea}
                    onValueChange={(v) => {
                      setServiceArea(v);
                      setTeknisiId('__NONE__');
                    }}
                  >
                    <SelectTrigger className="w-full h-10 text-xs">
                      <SelectValue placeholder="Service Area" />
                    </SelectTrigger>
                    <SelectContent>
                      {SA_ANALYTICS_ORDER.map((sa) => (
                        <SelectItem key={sa} value={sa}>
                          {sa}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {selectedRoleMeta.needsTeknisiLink && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">
                  Tautkan ke Master Teknisi ({serviceArea})
                </Label>
                <Select value={teknisiId} onValueChange={handleSelectLinkedTeknisi}>
                  <SelectTrigger className="w-full h-10 text-xs">
                    <SelectValue placeholder="Pilih teknisi dari Master Teknisi" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__NONE__">— Pilih nanti —</SelectItem>
                    {filteredTeknisiForSa.map((t) => (
                      <SelectItem key={t.id} value={String(t.id)}>
                        {t.nama} {t.nik ? `(${t.nik})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[10.5px] text-muted-foreground">
                  Memilih teknisi otomatis mengisi Nama Lengkap &amp; NIK untuk login.
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="umEmail" className="text-xs font-semibold">
                NIK / Username / Email
              </Label>
              <Input
                id="umEmail"
                type="text"
                required
                disabled={Boolean(editTarget)}
                value={loginInput}
                onChange={(e) => setLoginInput(e.target.value)}
                placeholder="Contoh: 950123 atau budi.tegal"
                className="h-10 text-xs font-mono"
              />
              {!editTarget && normalizedPreviewEmail && (
                <p className="text-[10.5px] text-muted-foreground font-mono">
                  Disimpan di Auth: <span className="text-foreground">{normalizedPreviewEmail}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="umFullName" className="text-xs font-semibold">
                Nama Lengkap
              </Label>
              <Input
                id="umFullName"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nama tampilan user"
                className="h-10 text-xs"
              />
            </div>

            {!editTarget && (
              <div className="space-y-2.5 pt-3 border-t border-border">
                <div className="flex items-center justify-between">
                  <Label htmlFor="umPassword" className="text-xs font-semibold">
                    Password Default
                  </Label>
                  <button
                    type="button"
                    onClick={() => setPassword(generateStrongPassword(14))}
                    className="text-[11px] font-semibold text-primary hover:underline"
                  >
                    Generate Password
                  </button>
                </div>
                <Input
                  id="umPassword"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 8 karakter kuat"
                  className="h-10 text-xs font-mono"
                />
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground">Kekuatan Password</span>
                  <span className="font-bold text-foreground">{pwdStrength.label}</span>
                </div>
                <Progress value={pwdStrength.level * 25} className="h-1.5" />
                <p className="text-[10.5px] text-muted-foreground">
                  User wajib mengganti password saat login pertama.
                </p>
              </div>
            )}

            <DialogFooter className="pt-3 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => setUserModalOpen(false)}
                disabled={savingUser}
              >
                Batal
              </Button>
              <Button type="submit" disabled={savingUser}>
                {savingUser && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Simpan</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reset Password Modal */}
      <Dialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>
              Reset Password {formatLoginDisplay(resetTarget?.email)}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Kosongkan kolom untuk mereset ke password default akun, atau masukkan password kuat
              kustom. Sesi login aktif user akan diputus.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleResetPassword} className="space-y-4 mt-1">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="resetPwdInput" className="text-xs font-semibold">
                  Password Baru (Opsional)
                </Label>
                <button
                  type="button"
                  onClick={() => setCustomResetPwd(generateStrongPassword(14))}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  Generate Kuat
                </button>
              </div>
              <Input
                id="resetPwdInput"
                value={customResetPwd}
                onChange={(e) => setCustomResetPwd(e.target.value)}
                placeholder="Kosongkan untuk password default"
                className="h-10 text-xs font-mono"
              />
              {customResetPwd && (
                <div className="space-y-1 pt-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-muted-foreground">Kekuatan</span>
                    <span className="font-bold">{resetPwdStrength.label}</span>
                  </div>
                  <Progress value={resetPwdStrength.level * 25} className="h-1.5" />
                </div>
              )}
            </div>
            <DialogFooter className="pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => setResetTarget(null)}
                disabled={resetting}
              >
                Batal
              </Button>
              <Button type="submit" disabled={resetting}>
                {resetting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Reset Password</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Post-Create / Post-Reset Credential Display Dialog */}
      <Dialog
        open={credModal.open}
        onOpenChange={(open) => setCredModal((p) => ({ ...p, open }))}
      >
        <DialogContent className="sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>{credModal.title}</DialogTitle>
            <DialogDescription className="text-xs">{credModal.note}</DialogDescription>
          </DialogHeader>
          <div className="rounded-xl bg-muted border border-border p-4 space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">NIK / Username</span>
              <span className="font-mono font-bold text-foreground">{credModal.loginId}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Password</span>
              <span className="font-mono font-bold text-primary">{credModal.password}</span>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => void copyCredentialText()} className="gap-1.5">
              <Copy className="h-3.5 w-3.5" />
              <span>Salin Kredensial</span>
            </Button>
            <Button type="button" onClick={() => setCredModal((p) => ({ ...p, open: false }))}>
              Selesai
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Toggle Active Confirmation AlertDialog */}
      <AlertDialog
        open={Boolean(toggleTarget)}
        onOpenChange={(open) => {
          if (!open) setToggleTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {toggleTarget?.nextActive ? 'Aktifkan' : 'Nonaktifkan'}{' '}
              {formatLoginDisplay(toggleTarget?.user.email)}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {toggleTarget?.nextActive
                ? 'User dapat kembali login ke dashboard KAWAL.'
                : 'User tidak akan bisa login dan sesi aktifnya akan segera diputus.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyAction}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={busyAction}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmToggleActive();
              }}
            >
              {busyAction && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{toggleTarget?.nextActive ? 'Ya, Aktifkan' : 'Ya, Nonaktifkan'}</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete User Confirmation AlertDialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Hapus permanen {formatLoginDisplay(deleteTarget?.email)}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Akun akan dihapus permanen dari sistem autentikasi Supabase dan tidak dapat
              dikembalikan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyAction}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={busyAction}
              className="bg-error text-white hover:bg-erroremphasis"
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
            >
              {busyAction && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Ya, Hapus Permanen</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default ManajemenUserPage;
