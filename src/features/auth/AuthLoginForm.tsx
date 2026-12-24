import { useEffect, useState } from 'react';
import { AlertCircle, Clock, Eye, EyeOff, Loader2 } from 'lucide-react';
import { Button } from 'src/components/ui/button';
import { Checkbox } from 'src/components/ui/checkbox';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import { Alert, AlertDescription } from 'src/components/ui/alert';
import { useAuth } from 'src/context/AuthContext';

const REMEMBER_EMAIL_KEY = 'kawal_remember_email';

const AuthLoginForm = () => {
  const { login, idleExpiredMessage, clearIdleExpiredMessage } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(REMEMBER_EMAIL_KEY) || '';
      if (saved) {
        setEmail(saved);
        setRememberEmail(true);
      }
    } catch {
      // ignore storage error
    }
  }, []);

  const handleKeyState = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMsg('Email dan password wajib diisi.');
      return;
    }

    try {
      if (rememberEmail) localStorage.setItem(REMEMBER_EMAIL_KEY, cleanEmail);
      else localStorage.removeItem(REMEMBER_EMAIL_KEY);
    } catch {
      // ignore
    }

    setSubmitting(true);
    const res = await login(cleanEmail, password);
    setSubmitting(false);

    if (res.error) {
      setErrorMsg(res.error);
      setPassword('');
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {idleExpiredMessage && !errorMsg && (
        <Alert variant="lightwarning" className="border border-warning/35 py-3 rounded-lg">
          <Clock className="h-4 w-4 text-warningemphasis dark:text-warning" />
          <AlertDescription className="text-xs font-medium text-warningemphasis dark:text-warning">
            {idleExpiredMessage}
          </AlertDescription>
        </Alert>
      )}
      {errorMsg && (
        <Alert variant="lighterror" className="border border-error/30 py-3 rounded-lg">
          <AlertCircle className="h-4 w-4 text-error" />
          <AlertDescription className="text-xs font-medium text-error">{errorMsg}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <Label htmlFor="loginEmail" className="text-[13px] font-semibold text-foreground">
          Email
        </Label>
        <Input
          id="loginEmail"
          type="email"
          required
          autoComplete="username"
          placeholder="Masukkan email Anda"
          value={email}
          disabled={submitting}
          onChange={(e) => {
            setEmail(e.target.value);
            if (errorMsg) setErrorMsg(null);
            if (idleExpiredMessage) clearIdleExpiredMessage();
          }}
          className="h-11 rounded-lg px-3.5 text-[14px] border-input bg-card focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/15 transition-all"
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="loginPassword" className="text-[13px] font-semibold text-foreground">
            Password
          </Label>
          {capsLockOn && (
            <span className="text-[11px] font-semibold text-warning">Caps Lock aktif</span>
          )}
        </div>
        <div className="relative">
          <Input
            id="loginPassword"
            type={showPassword ? 'text' : 'password'}
            required
            autoComplete="current-password"
            placeholder="Masukkan password Anda"
            value={password}
            disabled={submitting}
            onKeyUp={handleKeyState}
            onKeyDown={handleKeyState}
            onChange={(e) => {
              setPassword(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            className="h-11 rounded-lg pl-3.5 pr-11 text-[14px] border-input bg-card focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/15 transition-all"
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
            onClick={() => setShowPassword((prev) => !prev)}
            className="absolute right-2 top-1.5 h-8 w-8 rounded-full text-muted-foreground hover:text-primary hover:bg-lightprimary flex items-center justify-center transition-colors"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between pt-0.5">
        <div className="flex items-center gap-2.5">
          <Checkbox
            id="rememberEmail"
            checked={rememberEmail}
            onCheckedChange={(checked) => setRememberEmail(checked === true)}
          />
          <Label
            htmlFor="rememberEmail"
            className="text-[13.5px] font-medium text-foreground/90 cursor-pointer"
          >
            Ingat email saya
          </Label>
        </div>
      </div>

      <Button
        type="submit"
        disabled={submitting}
        className="w-full h-11 rounded-lg text-[14px] font-semibold bg-primary hover:bg-primaryemphasis text-white shadow-[0_6px_16px_-4px_rgba(93,135,255,0.45)] hover:shadow-[0_8px_22px_-4px_rgba(93,135,255,0.55)] active:scale-[0.99] transition-all"
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Memverifikasi...</span>
          </>
        ) : (
          <span>Masuk</span>
        )}
      </Button>
    </form>
  );
};

export default AuthLoginForm;
