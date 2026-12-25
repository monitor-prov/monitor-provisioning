import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Icon } from '@iconify/react';
import { ArrowLeft, Check, Circle, Eye, EyeOff, Loader2, LogOut, RotateCcw, Upload } from 'lucide-react';
import { toast } from 'sonner';
import BreadcrumbComp from 'src/layouts/full/shared/breadcrumb/BreadcrumbComp';
import CardBox from 'src/components/shared/CardBox';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import { Badge } from 'src/components/ui/badge';
import { Progress } from 'src/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from 'src/components/ui/tabs';
import { useAuth } from 'src/context/AuthContext';
import { useTheme } from 'src/components/provider/theme-provider';
import {
  AVATAR_PRESETS,
  resetCustomUserAvatar,
  saveCustomUserAvatar,
  useUserAvatar,
} from 'src/lib/avatars';
import { evaluatePasswordStrength } from 'src/lib/kawal-logic';
import { formatLoginDisplay, getRoleDisplayLabel, getRoleScopeDescription } from 'src/lib/roles';
import { sbClient } from 'src/services/supabase/client';
import { adminUpdateUserProfile } from 'src/services/supabase/users.service';

const MAX_AVATAR_BYTES = 800 * 1024; // 800KB sesuai keterangan template

const AccountSettingPage = () => {
  const { session, profile, isAdmin, isTeknisi, userServiceArea, homePath, logout } = useAuth();
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const userId = session?.user?.id || '';
  const userEmail = profile?.email || session?.user?.email || '';
  const roleLabel = getRoleDisplayLabel(profile?.role, userServiceArea);
  const scopeLabel = getRoleScopeDescription(profile?.role, userServiceArea);

  const currentAvatar = useUserAvatar({
    id: userId,
    email: userEmail,
    role: profile?.role,
    serviceArea: userServiceArea,
  });

  // Personal detail state (Admin dapat simpan langsung ke user_profiles via RPC)
  const [displayName, setDisplayName] = useState(profile?.full_name || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change Password state (Real Supabase Auth)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const pwdStrength = evaluatePasswordStrength(newPassword);
  const confirmOk = Boolean(confirmPassword && newPassword === confirmPassword);
  const sameAsCurrent = Boolean(currentPassword && newPassword && currentPassword === newPassword);

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !userId) return;

    if (!/^image\/(jpeg|jpg|png|gif|webp)$/i.test(file.type)) {
      toast.error('Format file harus JPG, GIF, PNG, atau WEBP.');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      toast.error('Ukuran file maksimal 800KB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const result = String(reader.result || '');
        saveCustomUserAvatar(userId, result);
        toast.success('Foto profil berhasil diperbarui.');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal menyimpan foto profil.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSelectPreset = (src: string) => {
    if (!userId) return;
    try {
      saveCustomUserAvatar(userId, src);
      toast.success('Avatar berhasil diganti.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengganti avatar.');
    }
  };

  const handleResetAvatar = () => {
    if (!userId) return;
    resetCustomUserAvatar(userId);
    toast.info('Foto profil dikembalikan ke bawaan.');
  };

  const handleSaveDisplayName = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const clean = displayName.trim();
    if (!clean) {
      toast.warning('Nama tampilan tidak boleh kosong.');
      return;
    }
    setSavingProfile(true);
    try {
      const { error: authErr } = await sbClient.auth.updateUser({
        data: { full_name: clean },
      });
      if (authErr) throw authErr;

      if (isAdmin && userId) {
        await adminUpdateUserProfile({
          userId,
          fullName: clean,
          role: profile?.role || 'admin',
          serviceArea: profile?.service_area || null,
        });
      }
      toast.success('Nama tampilan diperbarui. Perubahan penuh tampil pada sesi berikutnya.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui nama profil.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.warning('Masukkan password saat ini terlebih dahulu.');
      return;
    }
    if (!pwdStrength.isValid) {
      toast.warning(
        'Password baru harus minimal 8 karakter (huruf besar, huruf kecil, angka, dan simbol).',
      );
      return;
    }
    if (!confirmOk) {
      toast.warning('Konfirmasi password baru belum cocok.');
      return;
    }
    if (sameAsCurrent) {
      toast.warning('Password baru harus berbeda dari password saat ini.');
      return;
    }

    setSavingPassword(true);
    try {
      // Verifikasi password saat ini ke Supabase Auth sebelum mengizinkan ganti password
      const { error: verifyErr } = await sbClient.auth.signInWithPassword({
        email: userEmail,
        password: currentPassword,
      });
      if (verifyErr) {
        throw new Error('Password saat ini tidak sesuai.');
      }

      const { error: updateErr } = await sbClient.auth.updateUser({ password: newPassword });
      if (updateErr) throw updateErr;

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password akun berhasil diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengganti password.');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      {isTeknisi ? (
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => navigate('/teknisi-tasks')}
            className="h-9 px-3 text-xs font-semibold gap-1.5 rounded-xl border-border bg-card hover:bg-lightprimary hover:text-primary"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Kembali ke Tugas</span>
          </Button>
          {userServiceArea && (
            <Badge variant="lightPrimary" className="text-[10.5px] font-bold uppercase">
              {userServiceArea}
            </Badge>
          )}
        </div>
      ) : (
        <BreadcrumbComp
          title="Account Setting"
          items={[{ title: 'Home', to: homePath }, { title: 'Account Setting' }]}
        />
      )}

      <CardBox className="p-0 overflow-hidden">
        <Tabs defaultValue="account" className="w-full">
          {/* Centered Pill Tabs matching image_9a266c.png */}
          <div className="px-6 py-4 border-b border-border flex justify-center">
            <TabsList className="bg-transparent gap-2 p-0 h-auto flex-wrap justify-center">
              <TabsTrigger
                value="account"
                className="px-4 py-2 rounded-lg text-xs sm:text-sm font-medium gap-2 data-[state=active]:bg-primary data-[state=active]:text-white data-[state=active]:shadow-sm"
              >
                <Icon icon="line-md:account" width={18} height={18} />
                <span>Account</span>
              </TabsTrigger>
              <TabsTrigger
                value="preferences"
                className="px-4 py-2 rounded-lg text-xs sm:text-sm font-medium gap-2 data-[state=active]:bg-primary data-[state=active]:text-white data-[state=active]:shadow-sm"
              >
                <Icon icon="line-md:cog-loop" width={18} height={18} />
                <span>Tampilan</span>
              </TabsTrigger>
              <TabsTrigger
                value="security"
                className="px-4 py-2 rounded-lg text-xs sm:text-sm font-medium gap-2 data-[state=active]:bg-primary data-[state=active]:text-white data-[state=active]:shadow-sm"
              >
                <Icon icon="line-md:security" width={18} height={18} />
                <span>Security</span>
              </TabsTrigger>
            </TabsList>
          </div>

          {/* TAB 1: ACCOUNT (Exact 2-column layout from image_9a266c.png) */}
          <TabsContent value="account" className="p-6 mt-0 space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* LEFT CARD: Change Profile */}
              <div className="rounded-xl border border-border p-6 bg-card flex flex-col justify-between">
                <div>
                  <h3 className="card-title">Change Profile</h3>
                  <p className="card-subtitle mt-0.5">Ubah foto profil akun KAWAL Anda di sini</p>

                  <div className="flex flex-col items-center text-center my-7">
                    <img
                      src={currentAvatar}
                      alt={profile?.full_name || 'Profil'}
                      className="w-[116px] h-[116px] rounded-full object-cover ring-4 ring-lightprimary shadow-sm"
                    />

                    <div className="flex items-center gap-3 mt-6">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/gif,image/webp"
                        onChange={handleUploadFile}
                        className="hidden"
                      />
                      <Button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-5 gap-2 shadow-sm"
                      >
                        <Upload className="h-4 w-4" />
                        <span>Upload</span>
                      </Button>
                      <Button
                        type="button"
                        variant="lighterror"
                        onClick={handleResetAvatar}
                        className="px-5 gap-2"
                      >
                        <RotateCcw className="h-4 w-4" />
                        <span>Reset</span>
                      </Button>
                    </div>

                    <p className="text-xs text-muted-foreground mt-4">
                      Allowed JPG, GIF or PNG. Max size of 800K
                    </p>
                  </div>
                </div>

                {/* Preset TailwindAdmin Avatars */}
                <div className="pt-4 border-t border-border">
                  <div className="text-xs font-semibold text-muted-foreground mb-2.5">
                    Atau pilih avatar cepat:
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {AVATAR_PRESETS.map((av) => {
                      const isSel = currentAvatar === av.src;
                      return (
                        <button
                          key={av.id}
                          type="button"
                          title={av.label}
                          onClick={() => handleSelectPreset(av.src)}
                          className={`w-9 h-9 rounded-full overflow-hidden ring-2 transition-transform hover:scale-110 ${
                            isSel ? 'ring-primary scale-105' : 'ring-transparent'
                          }`}
                        >
                          <img src={av.src} alt={av.label} className="w-full h-full object-cover" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* RIGHT CARD: Change Password (exact 3 fields from image_9a266c.png) */}
              <div className="rounded-xl border border-border p-6 bg-card">
                <h3 className="card-title">Change Password</h3>
                <p className="card-subtitle mt-0.5">
                  Konfirmasi password saat ini untuk memperbarui password akun Anda
                </p>

                <form onSubmit={handleChangePassword} className="mt-6 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="accCurPwd" className="text-xs font-semibold">
                      Current Password
                    </Label>
                    <div className="relative">
                      <Input
                        id="accCurPwd"
                        type={showCurrent ? 'text' : 'password'}
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        autoComplete="current-password"
                        placeholder="Masukkan password saat ini"
                        className="h-10 pr-10 text-sm"
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label="Toggle password saat ini"
                        onClick={() => setShowCurrent((p) => !p)}
                        className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-primary"
                      >
                        {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="accNewPwd" className="text-xs font-semibold">
                      New Password
                    </Label>
                    <div className="relative">
                      <Input
                        id="accNewPwd"
                        type={showNew ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        autoComplete="new-password"
                        placeholder="Minimal 8 karakter kuat"
                        className="h-10 pr-10 text-sm"
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label="Toggle password baru"
                        onClick={() => setShowNew((p) => !p)}
                        className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-primary"
                      >
                        {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>

                    {newPassword && (
                      <div className="rounded-lg bg-muted/70 border border-border p-3 space-y-2 mt-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground">Kekuatan Password</span>
                          <span className="font-bold text-foreground">{pwdStrength.label}</span>
                        </div>
                        <Progress value={pwdStrength.level * 25} className="h-1.5" />
                        <div className="grid grid-cols-2 gap-1 text-[10.5px]">
                          {[
                            { ok: pwdStrength.length, t: 'Min 8 karakter' },
                            { ok: pwdStrength.upper, t: 'Huruf besar (A-Z)' },
                            { ok: pwdStrength.lower, t: 'Huruf kecil (a-z)' },
                            { ok: pwdStrength.number, t: 'Angka (0-9)' },
                            { ok: pwdStrength.symbol, t: 'Simbol (!@#$%)' },
                          ].map((r) => (
                            <div
                              key={r.t}
                              className={`flex items-center gap-1.5 ${
                                r.ok ? 'text-success font-medium' : 'text-muted-foreground'
                              }`}
                            >
                              {r.ok ? (
                                <Check className="h-3 w-3" />
                              ) : (
                                <Circle className="h-2.5 w-2.5" />
                              )}
                              <span>{r.t}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="accConfirmPwd" className="text-xs font-semibold">
                      Confirm Password
                    </Label>
                    <div className="relative">
                      <Input
                        id="accConfirmPwd"
                        type={showConfirm ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        autoComplete="new-password"
                        placeholder="Ulangi password baru"
                        className="h-10 pr-10 text-sm"
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label="Toggle konfirmasi password"
                        onClick={() => setShowConfirm((p) => !p)}
                        className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-primary"
                      >
                        {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {sameAsCurrent && (
                      <p className="text-[11px] text-error font-medium">
                        Password baru tidak boleh sama dengan password saat ini.
                      </p>
                    )}
                    {!sameAsCurrent && confirmPassword && !confirmOk && (
                      <p className="text-[11px] text-error font-medium">
                        Konfirmasi password belum cocok.
                      </p>
                    )}
                  </div>

                  <div className="pt-2 flex justify-end">
                    <Button
                      type="submit"
                      disabled={
                        savingPassword ||
                        !currentPassword ||
                        !pwdStrength.isValid ||
                        !confirmOk ||
                        sameAsCurrent
                      }
                      className="px-6 shadow-sm"
                    >
                      {savingPassword && <Loader2 className="h-4 w-4 animate-spin" />}
                      <span>Simpan Password</span>
                    </Button>
                  </div>
                </form>
              </div>
            </div>

            {/* BOTTOM CARD: Personal Details */}
            <div className="rounded-xl border border-border p-6 bg-card">
              <h3 className="card-title">Detail Akun</h3>
              <p className="card-subtitle mt-0.5">
                Informasi identitas dan cakupan akses akun KAWAL Anda
              </p>

              <form onSubmit={handleSaveDisplayName} className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="accName" className="text-xs font-semibold">
                    Nama Lengkap
                  </Label>
                  <Input
                    id="accName"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="h-10 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="accEmail" className="text-xs font-semibold">
                    NIK / Username / Email
                  </Label>
                  <Input id="accEmail" value={formatLoginDisplay(userEmail)} disabled className="h-10 text-sm bg-muted font-mono" />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Role Akses</Label>
                  <div className="h-10 px-3 rounded-lg border border-border bg-muted/60 flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground uppercase">
                      {profile?.role || 'viewer'}
                    </span>
                    <Badge variant="lightPrimary" className="text-[10px] uppercase">
                      RBAC Aktif
                    </Badge>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Cakupan Service Area</Label>
                  <div className="h-10 px-3 rounded-lg border border-border bg-muted/60 flex items-center text-xs font-semibold text-foreground">
                    {scopeLabel}
                  </div>
                </div>

                <div className="md:col-span-2 flex justify-end gap-2 pt-2">
                  <Button type="submit" disabled={savingProfile} className="px-6 shadow-sm">
                    {savingProfile && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>Simpan Profil</span>
                  </Button>
                </div>
              </form>
            </div>
          </TabsContent>

          {/* TAB 2: TAMPILAN / PREFERENSI */}
          <TabsContent value="preferences" className="p-6 mt-0">
            <div className="max-w-2xl mx-auto rounded-xl border border-border p-6 bg-card space-y-5">
              <div>
                <h3 className="card-title">Preferensi Tema</h3>
                <p className="card-subtitle mt-0.5">
                  Pilih mode tampilan antarmuka KAWAL sesuai kenyamanan kerja Anda
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(
                  [
                    { key: 'light', label: 'Light Mode', icon: 'line-md:sunny-outline-loop' },
                    { key: 'dark', label: 'Dark Mode', icon: 'line-md:moon-alt-loop' },
                    { key: 'system', label: 'Ikuti Sistem', icon: 'line-md:computer' },
                  ] as const
                ).map((opt) => {
                  const active = theme === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        setTheme(opt.key);
                        toast.success(`Tema diubah ke ${opt.label}.`);
                      }}
                      className={`p-4 rounded-xl border text-left flex items-center gap-3 transition-all ${
                        active
                          ? 'border-primary bg-lightprimary text-primary font-semibold'
                          : 'border-border bg-card text-foreground hover:border-primary/50'
                      }`}
                    >
                      <Icon icon={opt.icon} width={22} height={22} className="shrink-0" />
                      <span className="text-sm">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </TabsContent>

          {/* TAB 3: SECURITY */}
          <TabsContent value="security" className="p-6 mt-0">
            <div className="max-w-2xl mx-auto rounded-xl border border-border p-6 bg-card space-y-5">
              <div>
                <h3 className="card-title">Keamanan &amp; Sesi Aktif</h3>
                <p className="card-subtitle mt-0.5">
                  Ringkasan status proteksi akun Supabase Auth Anda
                </p>
              </div>

              <div className="divide-y divide-border rounded-xl border border-border overflow-hidden text-xs">
                <div className="px-4 py-3.5 flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Status Akun</span>
                  <Badge variant="lightSuccess">AKTIF &amp; TERVERIFIKASI</Badge>
                </div>
                <div className="px-4 py-3.5 flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Otorisasi Role</span>
                  <span className="font-semibold text-foreground">{roleLabel}</span>
                </div>
                <div className="px-4 py-3.5 flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Standar Enkripsi Password</span>
                  <span className="font-mono font-semibold text-foreground">Supabase Auth (bcrypt + RLS)</span>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <Button
                  type="button"
                  variant="outlineerror"
                  onClick={() => void logout()}
                  className="gap-2"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Keluar dari Sesi Ini</span>
                </Button>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </CardBox>
    </div>
  );
};

export default AccountSettingPage;
