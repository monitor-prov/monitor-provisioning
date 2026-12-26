import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, KeyRound, Loader2, Pencil, Plus, Search, Trash2, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import BreadcrumbComp from 'src/layouts/full/shared/breadcrumb/BreadcrumbComp';
import CardBox from 'src/components/shared/CardBox';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import { Badge } from 'src/components/ui/badge';
import { Switch } from 'src/components/ui/switch';
import { Progress } from 'src/components/ui/progress';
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
import { useKawalData } from 'src/context/KawalDataContext';
import { useAuth } from 'src/context/AuthContext';
import {
  evaluatePasswordStrength,
  generateStrongPassword,
  SA_LIST,
} from 'src/lib/kawal-logic';
import { getTeknisiSA } from 'src/lib/team-helpers';
import {
  formatLoginDisplay,
  INTERNAL_EMAIL_DOMAIN,
  suggestTechnicianLoginId,
} from 'src/lib/roles';
import {
  createTechnician,
  deleteTechnician,
  listTechnicianAccounts,
  provisionTechnicianAccount,
  resetTechnicianPassword,
  syncTechnicianAccountStatus,
  updateTechnician,
  type TechnicianAccountInfo,
} from 'src/services/supabase/technicians.service';
import { loadSessionFilter, saveSessionFilter } from 'src/lib/filter-session';
import type { TechnicianRecord } from 'src/types/kawal';

const DEFAULT_TECH_PASSWORD = 'Kawal@2026';

const MasterTeknisiPage = () => {
  const { teknisi, teamMembers, lookups, reloadMasterData, markLocalWrite } = useKawalData();
  const { canManage, isServiceArea, userServiceArea } = useAuth();

  const [savedTek] = useState(() =>
    loadSessionFilter<{ searchText: string; filterSa: string }>('master_teknisi'),
  );
  const [searchText, setSearchText] = useState(() => savedTek?.searchText ?? '');
  const [filterSa, setFilterSa] = useState<string>(() =>
    isServiceArea && userServiceArea ? userServiceArea : savedTek?.filterSa ?? 'ALL',
  );

  useEffect(() => {
    saveSessionFilter('master_teknisi', {
      searchText,
      filterSa: isServiceArea ? 'ALL' : filterSa,
    });
  }, [searchText, filterSa, isServiceArea]);

  // Technician Auth Accounts Map (teknisi_id -> account info)
  const [accountsMap, setAccountsMap] = useState<Record<string, TechnicianAccountInfo>>({});

  const loadAccounts = useCallback(async () => {
    if (!canManage) return;
    try {
      const list = await listTechnicianAccounts();
      const map: Record<string, TechnicianAccountInfo> = {};
      list.forEach((acc) => {
        if (acc.teknisi_id) map[String(acc.teknisi_id)] = acc;
      });
      setAccountsMap(map);
    } catch {
      // Abaikan bila migrasi RPC belum dijalankan
    }
  }, [canManage]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  // Add / Edit Technician Form Dialog State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editTek, setEditTek] = useState<TechnicianRecord | null>(null);
  const [nik, setNik] = useState('');
  const [nama, setNama] = useState('');
  const [serviceArea, setServiceArea] = useState('SA TEGAL');
  const [isActive, setIsActive] = useState(true);
  const [autoCreateAccount, setAutoCreateAccount] = useState(true);
  const [customLoginId, setCustomLoginId] = useState('');
  const [initialPassword, setInitialPassword] = useState(DEFAULT_TECH_PASSWORD);
  const [saving, setSaving] = useState(false);

  // Quick Provision Account Dialog (for existing technician without account)
  const [provisionTarget, setProvisionTarget] = useState<TechnicianRecord | null>(null);
  const [provisionLoginId, setProvisionLoginId] = useState('');
  const [provisionPassword, setProvisionPassword] = useState(DEFAULT_TECH_PASSWORD);
  const [provisioning, setProvisioning] = useState(false);

  // Reset Password Dialog
  const [resetTarget, setResetTarget] = useState<TechnicianRecord | null>(null);
  const [resetCustomPwd, setResetCustomPwd] = useState('');
  const [resetting, setResetting] = useState(false);

  // Credential Result Dialog
  const [credModal, setCredModal] = useState<{
    open: boolean;
    title: string;
    nama: string;
    loginId: string;
    password: string;
    note: string;
  }>({ open: false, title: '', nama: '', loginId: '', password: '', note: '' });

  // Delete AlertDialog State
  const [deleteTarget, setDeleteTarget] = useState<TechnicianRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const scopedTeknisi = useMemo(
    () =>
      teknisi.filter((t) =>
        isServiceArea && userServiceArea ? getTeknisiSA(t, lookups) === userServiceArea : true,
      ),
    [teknisi, isServiceArea, userServiceArea, lookups],
  );

  const filteredList = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const effSa = isServiceArea && userServiceArea ? userServiceArea : filterSa;
    return scopedTeknisi.filter((t) => {
      const saVal = getTeknisiSA(t, lookups);
      if (effSa !== 'ALL' && saVal !== effSa) return false;
      if (!q) return true;
      const tim = lookups.teamByTeknisi.get(t.id);
      const acc = accountsMap[String(t.id)];
      const loginDisp = acc ? formatLoginDisplay(acc.email) : '';
      const hay = `${t.nik || ''} ${t.nama || ''} ${loginDisp} ${saVal} ${tim?.nama_tim || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [scopedTeknisi, searchText, filterSa, isServiceArea, userServiceArea, lookups, accountsMap]);

  const suggestedCreateLogin = useMemo(
    () => customLoginId.trim() || suggestTechnicianLoginId(nik, nama),
    [customLoginId, nik, nama],
  );

  const createPwdStrength = evaluatePasswordStrength(initialPassword);
  const provPwdStrength = evaluatePasswordStrength(provisionPassword);
  const resetPwdStrength = evaluatePasswordStrength(resetCustomPwd);

  const openModal = (tek: TechnicianRecord | null) => {
    setEditTek(tek);
    setNik(tek?.nik || '');
    setNama(tek?.nama || '');
    setServiceArea(
      isServiceArea && userServiceArea
        ? userServiceArea
        : tek
          ? getTeknisiSA(tek, lookups) || 'SA TEGAL'
          : 'SA TEGAL',
    );
    setIsActive(tek ? tek.is_active !== false : true);
    setAutoCreateAccount(!tek);
    setCustomLoginId('');
    setInitialPassword(DEFAULT_TECH_PASSWORD);
    setDialogOpen(true);
  };

  const openProvisionModal = (tek: TechnicianRecord) => {
    setProvisionTarget(tek);
    setProvisionLoginId(suggestTechnicianLoginId(tek.nik, tek.nama));
    setProvisionPassword(DEFAULT_TECH_PASSWORD);
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanName = nama.trim().toUpperCase();
    if (!cleanName) {
      toast.warning('Nama teknisi wajib diisi.');
      return;
    }

    const effSa = isServiceArea && userServiceArea ? userServiceArea : serviceArea;
    if (!editTek && autoCreateAccount) {
      if (!suggestedCreateLogin) {
        toast.warning('NIK atau Username login wajib terisi agar akun dapat dibuat.');
        return;
      }
      if (!createPwdStrength.isValid) {
        toast.warning(
          'Password awal minimal 8 karakter (huruf besar, huruf kecil, angka, simbol).',
        );
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        nik: nik.trim() || null,
        nama: cleanName,
        service_area: effSa,
        is_active: isActive,
      };
      markLocalWrite();

      if (editTek) {
        await updateTechnician(editTek.id, payload);
        try {
          await syncTechnicianAccountStatus({
            teknisiId: String(editTek.id),
            fullName: cleanName,
            serviceArea: effSa,
            isActive,
          });
        } catch (syncErr) {
          toast.warning(
            syncErr instanceof Error
              ? `Data teknisi tersimpan, tetapi sinkron akun gagal: ${syncErr.message}`
              : 'Data teknisi tersimpan, tetapi sinkron akun gagal.',
          );
        }
        setDialogOpen(false);
        await Promise.all([reloadMasterData('teknisi', true), loadAccounts()]);
        toast.success(`Data teknisi ${cleanName} tersimpan.`);
      } else {
        const created = await createTechnician(payload);
        let provisionedCred: { loginId: string; password: string } | null = null;
        if (autoCreateAccount && created?.id) {
          try {
            const res = await provisionTechnicianAccount({
              teknisiId: String(created.id),
              loginId: suggestedCreateLogin,
              password: initialPassword,
            });
            provisionedCred = { loginId: res.login_id, password: res.password };
          } catch (accErr) {
            toast.warning(
              accErr instanceof Error
                ? `Teknisi ${cleanName} tersimpan, tetapi akun login gagal dibuat otomatis: ${accErr.message}`
                : 'Teknisi tersimpan, tetapi akun login gagal dibuat otomatis.',
            );
          }
        }

        setDialogOpen(false);
        await Promise.all([reloadMasterData('teknisi', true), loadAccounts()]);

        if (provisionedCred) {
          setCredModal({
            open: true,
            title: 'Teknisi & Akun Login Berhasil Dibuat',
            nama: cleanName,
            loginId: provisionedCred.loginId,
            password: provisionedCred.password,
            note: 'Teknisi cukup masuk menggunakan Login ID di bawah (tanpa @prov.com) dan wajib mengganti password saat login pertama.',
          });
        } else {
          toast.success(`Data teknisi ${cleanName} tersimpan.`);
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan teknisi.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmProvision = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!provisionTarget) return;
    const cleanLogin = provisionLoginId.trim();
    if (!cleanLogin) {
      toast.warning('NIK atau Username login wajib diisi.');
      return;
    }
    if (!provPwdStrength.isValid) {
      toast.warning('Password minimal 8 karakter (huruf besar, huruf kecil, angka, simbol).');
      return;
    }

    setProvisioning(true);
    try {
      const res = await provisionTechnicianAccount({
        teknisiId: String(provisionTarget.id),
        loginId: cleanLogin,
        password: provisionPassword,
      });
      const targetName = provisionTarget.nama;
      setProvisionTarget(null);
      await loadAccounts();
      setCredModal({
        open: true,
        title: 'Akun Login Teknisi Siap Digunakan',
        nama: targetName,
        loginId: res.login_id,
        password: res.password,
        note: 'Teknisi wajib mengganti password saat login pertama.',
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat akun teknisi.');
    } finally {
      setProvisioning(false);
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!resetTarget) return;
    const cleanCustom = resetCustomPwd.trim();
    if (cleanCustom && !resetPwdStrength.isValid) {
      toast.warning(
        'Password kustom harus minimal 8 karakter (huruf besar, huruf kecil, angka, simbol).',
      );
      return;
    }

    setResetting(true);
    try {
      const res = await resetTechnicianPassword(String(resetTarget.id), cleanCustom || null);
      const targetName = resetTarget.nama;
      setResetTarget(null);
      setResetCustomPwd('');
      await loadAccounts();
      setCredModal({
        open: true,
        title: 'Password Teknisi Berhasil Direset',
        nama: targetName,
        loginId: res.login_id,
        password: res.password,
        note: 'Sesi aktif teknisi telah diputus dan wajib mengganti password saat login berikutnya.',
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mereset password teknisi.');
    } finally {
      setResetting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      markLocalWrite();
      // Nonaktifkan akun login terlebih dahulu jika tertaut
      try {
        await syncTechnicianAccountStatus({
          teknisiId: String(deleteTarget.id),
          fullName: deleteTarget.nama,
          serviceArea: getTeknisiSA(deleteTarget, lookups) || 'SA TEGAL',
          isActive: false,
        });
      } catch {
        // non-blocking
      }
      await deleteTechnician(deleteTarget.id);
      const deletedName = deleteTarget.nama;
      setDeleteTarget(null);
      await Promise.all([reloadMasterData('teknisi', true), loadAccounts()]);
      toast.success(`Teknisi ${deletedName} dihapus.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus teknisi.');
    } finally {
      setDeleting(false);
    }
  };

  const copyCredentialText = async () => {
    const txt = [
      `Nama: ${credModal.nama}`,
      `Login KAWAL: ${credModal.loginId}`,
      `Password: ${credModal.password}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(txt);
      toast.success('Kredensial teknisi disalin ke clipboard.');
    } catch {
      toast.info('Salin teks secara manual.');
    }
  };

  const provisionedCount = useMemo(
    () => scopedTeknisi.filter((t) => Boolean(accountsMap[String(t.id)])).length,
    [scopedTeknisi, accountsMap],
  );

  return (
    <div className="space-y-6 max-w-6xl">
      <BreadcrumbComp
        title="Master Teknisi"
        subtitle="Kelola master data teknisi, NIK, penempatan Service Area, dan akun login aplikasi lapangan."
        items={[{ title: 'Home', to: '/' }, { title: 'Teknisi' }]}
      />

      <CardBox className="p-0 overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="card-title">Daftar Teknisi</h3>
              <Badge variant="lightPrimary" className="font-mono text-xs tabular-nums">
                {filteredList.length}
              </Badge>
              {canManage && (
                <Badge variant="lightSuccess" className="font-mono text-[11px] tabular-nums">
                  Akun Login: {provisionedCount}/{scopedTeknisi.length}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Daftar teknisi, tim penugasan, serta status akun login (@{INTERNAL_EMAIL_DOMAIN})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            {!isServiceArea && (
              <Select value={filterSa} onValueChange={setFilterSa}>
                <SelectTrigger className="w-40 h-[38px] text-xs">
                  <SelectValue placeholder="Semua SA" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Semua SA</SelectItem>
                  {SA_LIST.map((sa) => (
                    <SelectItem key={sa} value={sa}>
                      {sa}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <div className="relative flex-1 sm:flex-none sm:w-64">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Cari NIK, username, nama, tim..."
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
            {canManage && (
              <Button
                type="button"
                size="sm"
                onClick={() => openModal(null)}
                className="h-[38px] px-4 text-xs gap-1.5 shadow-sm shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>Tambah Teknisi</span>
              </Button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-muted/70 border-b border-border text-muted-foreground font-bold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="py-3.5 px-4 w-12 text-center">No</th>
                <th className="py-3.5 px-4">NIK</th>
                <th className="py-3.5 px-4">Nama Teknisi</th>
                <th className="py-3.5 px-4">Service Area</th>
                <th className="py-3.5 px-4">Tim</th>
                {canManage && <th className="py-3.5 px-4 min-w-[175px]">Akun Login</th>}
                <th className="py-3.5 px-4">Status</th>
                {canManage && <th className="py-3.5 px-4 text-right min-w-[140px]">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredList.length === 0 ? (
                <tr>
                  <td
                    colSpan={canManage ? 8 : 6}
                    className="py-12 text-center text-muted-foreground"
                  >
                    {searchText
                      ? 'Teknisi tidak ditemukan.'
                      : 'Belum ada data teknisi terdaftar.'}
                  </td>
                </tr>
              ) : (
                filteredList.map((t, idx) => {
                  const tim = lookups.teamByTeknisi.get(t.id);
                  const rel = teamMembers.find((m) => m.teknisi_id === t.id);
                  const saName = getTeknisiSA(t, lookups);
                  const acc = accountsMap[String(t.id)];
                  const loginDisp = acc ? formatLoginDisplay(acc.email) : '';

                  return (
                    <tr key={t.id} className="hover:bg-lightprimary/35 transition-colors">
                      <td className="py-3 px-4 text-center font-mono text-muted-foreground tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4 font-mono text-muted-foreground">{t.nik || '-'}</td>
                      <td className="py-3 px-4 font-semibold text-foreground">{t.nama}</td>
                      <td className="py-3 px-4 font-medium text-foreground">{saName || '—'}</td>
                      <td className="py-3 px-4">
                        {tim ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Badge variant="lightPrimary" className="text-[10.5px] font-bold">
                              {tim.nama_tim}
                            </Badge>
                            {rel?.peran && (
                              <span className="text-[10px] text-muted-foreground">{rel.peran}</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>

                      {canManage && (
                        <td className="py-3 px-4">
                          {acc ? (
                            <div className="space-y-0.5">
                              <div className="font-mono text-[11.5px] font-semibold text-foreground flex items-center gap-1.5">
                                <span>{loginDisp}</span>
                                {!acc.is_active && (
                                  <Badge variant="lightError" className="text-[9px] px-1.5 py-0">
                                    NONAKTIF
                                  </Badge>
                                )}
                              </div>
                              <div className="text-[10px] text-muted-foreground">
                                {acc.must_change_password ? 'Wajib ganti PW awal' : 'Akun aktif'}
                              </div>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openProvisionModal(t)}
                              className="h-7 px-2.5 text-[10.5px] gap-1 border-primary/40 text-primary hover:bg-primary hover:text-white"
                            >
                              <UserPlus className="h-3 w-3" />
                              <span>Buat Akun</span>
                            </Button>
                          )}
                        </td>
                      )}

                      <td className="py-3 px-4">
                        <Badge
                          variant={t.is_active !== false ? 'lightSuccess' : 'gray'}
                          className="text-[10px] font-bold"
                        >
                          {t.is_active !== false ? 'AKTIF' : 'NONAKTIF'}
                        </Badge>
                      </td>

                      {canManage && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {acc && (
                              <button
                                type="button"
                                onClick={() => {
                                  setResetTarget(t);
                                  setResetCustomPwd('');
                                }}
                                title={`Reset password ${loginDisp}`}
                                aria-label={`Reset password ${t.nama}`}
                                className="w-7 h-7 rounded-lg border border-border bg-muted text-warningemphasis dark:text-warning hover:bg-warning hover:border-warning hover:text-[#2b1d00] inline-flex items-center justify-center transition-colors"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openModal(t)}
                              aria-label={`Edit ${t.nama}`}
                              className="w-7 h-7 rounded-lg border border-border bg-muted text-muted-foreground hover:bg-primary hover:border-primary hover:text-white inline-flex items-center justify-center transition-colors"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(t)}
                              aria-label={`Hapus ${t.nama}`}
                              className="w-7 h-7 rounded-lg border border-border bg-muted text-muted-foreground hover:bg-error hover:border-error hover:text-white inline-flex items-center justify-center transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CardBox>

      {/* Add / Edit Technician Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>{editTek ? 'Edit Teknisi' : 'Tambah Teknisi'}</DialogTitle>
            <DialogDescription className="text-xs">
              {editTek
                ? 'Perubahan nama, Service Area, dan status aktif otomatis tersinkron ke akun login teknisi.'
                : 'Daftarkan teknisi baru sekaligus membuatkan akun login KAWAL secara otomatis.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 mt-1">
            <div className="space-y-1.5">
              <Label htmlFor="tekNik" className="text-xs font-semibold">
                NIK (Opsional jika belum memiliki NIK)
              </Label>
              <Input
                id="tekNik"
                value={nik}
                onChange={(e) => setNik(e.target.value)}
                placeholder="Contoh: 16001983 (kosongkan jika pakai username)"
                className="h-10 text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tekNama" className="text-xs font-semibold">
                Nama Teknisi
              </Label>
              <Input
                id="tekNama"
                required
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                placeholder="NAMA LENGKAP"
                className="h-10 text-xs uppercase"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Service Area</Label>
              <Select
                value={serviceArea}
                onValueChange={setServiceArea}
                disabled={isServiceArea}
              >
                <SelectTrigger className="w-full h-10 text-xs">
                  <SelectValue placeholder="Pilih Service Area" />
                </SelectTrigger>
                <SelectContent>
                  {SA_LIST.map((sa) => (
                    <SelectItem key={sa} value={sa}>
                      {sa}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {!editTek && (
              <div className="rounded-xl border border-primary/25 bg-lightprimary/25 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-foreground">
                      Otomatis Buat Akun Login Teknisi
                    </div>
                    <div className="text-[10.5px] text-muted-foreground">
                      Langsung bisa login di HP tanpa perlu input ulang di Manajemen User
                    </div>
                  </div>
                  <Switch checked={autoCreateAccount} onCheckedChange={setAutoCreateAccount} />
                </div>

                {autoCreateAccount && (
                  <div className="space-y-2.5 pt-2 border-t border-border/70">
                    <div className="space-y-1">
                      <Label htmlFor="tekCustomLogin" className="text-[11px] font-semibold">
                        Login ID (Otomatis dari NIK / Username Nama)
                      </Label>
                      <Input
                        id="tekCustomLogin"
                        value={customLoginId}
                        onChange={(e) => setCustomLoginId(e.target.value)}
                        placeholder={suggestedCreateLogin || 'Otomatis terisi dari NIK / Nama'}
                        className="h-9 text-xs font-mono bg-card"
                      />
                      {suggestedCreateLogin && (
                        <div className="text-[10.5px] text-muted-foreground font-mono">
                          Login: <strong className="text-foreground">{suggestedCreateLogin}</strong>{' '}
                          ({suggestedCreateLogin}@{INTERNAL_EMAIL_DOMAIN})
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="tekInitPw" className="text-[11px] font-semibold">
                          Password Awal
                        </Label>
                        <button
                          type="button"
                          onClick={() => setInitialPassword(generateStrongPassword(12))}
                          className="text-[10.5px] font-semibold text-primary hover:underline"
                        >
                          Generate Acak
                        </button>
                      </div>
                      <Input
                        id="tekInitPw"
                        required
                        value={initialPassword}
                        onChange={(e) => setInitialPassword(e.target.value)}
                        className="h-9 text-xs font-mono bg-card"
                      />
                      <Progress value={createPwdStrength.level * 25} className="h-1" />
                    </div>
                  </div>
                )}
              </div>
            )}

            {editTek && (
              <div className="flex items-center justify-between rounded-lg bg-muted/60 border border-border px-3.5 py-2.5">
                <div>
                  <div className="text-xs font-semibold text-foreground">Status Aktif</div>
                  <div className="text-[11px] text-muted-foreground">
                    Teknisi nonaktif tidak muncul di roster &amp; akun login otomatis dinonaktifkan
                  </div>
                </div>
                <Switch checked={isActive} onCheckedChange={setIsActive} />
              </div>
            )}

            <DialogFooter className="pt-3 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saving}
              >
                Batal
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Simpan</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Quick Provision Account Modal (for existing technician without account) */}
      <Dialog
        open={Boolean(provisionTarget)}
        onOpenChange={(open) => {
          if (!open) setProvisionTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>Buat Akun Login — {provisionTarget?.nama}</DialogTitle>
            <DialogDescription className="text-xs">
              Gunakan NIK jika tersedia, atau username singkat jika belum memiliki NIK.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmProvision} className="space-y-4 mt-1">
            <div className="space-y-1.5">
              <Label htmlFor="provLoginId" className="text-xs font-semibold">
                NIK / Username Login
              </Label>
              <Input
                id="provLoginId"
                required
                value={provisionLoginId}
                onChange={(e) => setProvisionLoginId(e.target.value)}
                placeholder="Contoh: 16953988 atau imam.khaerul"
                className="h-10 text-xs font-mono"
              />
              {provisionLoginId.trim() && (
                <p className="text-[10.5px] text-muted-foreground font-mono">
                  Auth: {provisionLoginId.trim().toLowerCase()}@{INTERNAL_EMAIL_DOMAIN}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="provPwd" className="text-xs font-semibold">
                  Password Awal
                </Label>
                <button
                  type="button"
                  onClick={() => setProvisionPassword(generateStrongPassword(12))}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  Generate Acak
                </button>
              </div>
              <Input
                id="provPwd"
                required
                value={provisionPassword}
                onChange={(e) => setProvisionPassword(e.target.value)}
                className="h-10 text-xs font-mono"
              />
              <Progress value={provPwdStrength.level * 25} className="h-1.5" />
            </div>

            <DialogFooter className="pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                disabled={provisioning}
                onClick={() => setProvisionTarget(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={provisioning}>
                {provisioning && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Buat Akun</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reset Technician Password Modal */}
      <Dialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>Reset Password — {resetTarget?.nama}</DialogTitle>
            <DialogDescription className="text-xs">
              Kosongkan untuk mereset ke password default (<code>{DEFAULT_TECH_PASSWORD}</code>),
              atau isi password kuat kustom.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmResetPassword} className="space-y-4 mt-1">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="tekResetPw" className="text-xs font-semibold">
                  Password Baru (Opsional)
                </Label>
                <button
                  type="button"
                  onClick={() => setResetCustomPwd(generateStrongPassword(12))}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  Generate Kuat
                </button>
              </div>
              <Input
                id="tekResetPw"
                value={resetCustomPwd}
                onChange={(e) => setResetCustomPwd(e.target.value)}
                placeholder={`Kosongkan untuk ${DEFAULT_TECH_PASSWORD}`}
                className="h-10 text-xs font-mono"
              />
              {resetCustomPwd && (
                <Progress value={resetPwdStrength.level * 25} className="h-1.5" />
              )}
            </div>
            <DialogFooter className="pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                disabled={resetting}
                onClick={() => setResetTarget(null)}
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

      {/* Post-Provision / Post-Reset Credential Dialog */}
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
              <span className="text-muted-foreground">Teknisi</span>
              <span className="font-semibold text-foreground">{credModal.nama}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Login ID (NIK/Username)</span>
              <span className="font-mono font-bold text-foreground">{credModal.loginId}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Password</span>
              <span className="font-mono font-bold text-primary">{credModal.password}</span>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => void copyCredentialText()}
              className="gap-1.5"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Salin Kredensial</span>
            </Button>
            <Button type="button" onClick={() => setCredModal((p) => ({ ...p, open: false }))}>
              Selesai
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Technician AlertDialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus {deleteTarget?.nama}?</AlertDialogTitle>
            <AlertDialogDescription>
              Data teknisi akan dihapus dari <code>master_teknisi</code> dan akun loginnya (bila
              ada) akan otomatis dinonaktifkan. Order historis tetap tersimpan aman.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
              className="bg-error hover:bg-erroremphasis text-white"
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Ya, Hapus</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default MasterTeknisiPage;
