import { useState } from 'react';
import { Check, Circle, Eye, EyeOff, Loader2, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'src/components/ui/dialog';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import { Progress } from 'src/components/ui/progress';
import { useAuth } from 'src/context/AuthContext';
import { evaluatePasswordStrength } from 'src/lib/kawal-logic';
import { updatePasswordAndCompleteFirstChange } from 'src/services/supabase/auth.service';

const ForcePasswordDialog = () => {
  const { profile, mustChangePassword, lastPasswordAttempt, logout, markPasswordChanged } =
    useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [saving, setSaving] = useState(false);

  const strength = evaluatePasswordStrength(newPassword);
  const sameAsOld = Boolean(lastPasswordAttempt && newPassword && newPassword === lastPasswordAttempt);
  const confirmMatches = Boolean(confirmPassword && newPassword === confirmPassword);
  const canSubmit = strength.isValid && confirmMatches && !sameAsOld && !saving;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    try {
      await updatePasswordAndCompleteFirstChange(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      markPasswordChanged();
      toast.success('Password berhasil diperbarui.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={mustChangePassword}>
      <DialogContent
        className="sm:max-w-md"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-lightprimary text-primary flex items-center justify-center shrink-0">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle>Wajib Ganti Password</DialogTitle>
              <DialogDescription className="text-xs mt-0.5">
                {profile?.email
                  ? `Akun ${profile.email} wajib membuat password baru yang kuat sebelum melanjutkan.`
                  : 'Buat password baru yang kuat untuk melanjutkan.'}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          <div className="space-y-1.5">
            <Label htmlFor="fpNew" className="text-xs font-semibold">
              Password Baru
            </Label>
            <div className="relative">
              <Input
                id="fpNew"
                type={showNew ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                autoComplete="new-password"
                className="pr-10"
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
          </div>

          <div className="p-3.5 rounded-xl bg-muted border border-border space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground font-medium">Kekuatan Password</span>
              <span className="font-bold text-foreground">{strength.label}</span>
            </div>
            <Progress value={strength.level * 25} className="h-1.5" />
            <ul className="grid grid-cols-2 gap-1.5 text-[11px]">
              {[
                { ok: strength.length, text: 'Minimal 8 karakter' },
                { ok: strength.upper, text: 'Huruf besar (A-Z)' },
                { ok: strength.lower, text: 'Huruf kecil (a-z)' },
                { ok: strength.number, text: 'Angka (0-9)' },
                { ok: strength.symbol, text: 'Simbol (!@#$%...)' },
              ].map((rule) => (
                <li
                  key={rule.text}
                  className={`flex items-center gap-1.5 ${
                    rule.ok ? 'text-success font-medium' : 'text-muted-foreground'
                  }`}
                >
                  {rule.ok ? <Check className="h-3 w-3" /> : <Circle className="h-2.5 w-2.5" />}
                  <span>{rule.text}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fpConfirm" className="text-xs font-semibold">
              Konfirmasi Password Baru
            </Label>
            <div className="relative">
              <Input
                id="fpConfirm"
                type={showConfirm ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi password baru"
                autoComplete="new-password"
                className="pr-10"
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
            {sameAsOld && (
              <p className="text-[11px] text-error font-medium">
                Password baru tidak boleh sama dengan password lama.
              </p>
            )}
            {!sameAsOld && confirmPassword && !confirmMatches && (
              <p className="text-[11px] text-error font-medium">
                Konfirmasi password belum cocok.
              </p>
            )}
          </div>

          <DialogFooter className="pt-2 border-t border-border sm:justify-between">
            <Button type="button" variant="outline" onClick={() => void logout()}>
              Keluar
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Simpan Password Baru</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ForcePasswordDialog;
