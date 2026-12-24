import { Lock, Moon, Sun } from 'lucide-react';
import loginIllustration from 'src/assets/images/backgrounds/login-security.svg';
import FullLogo from 'src/layouts/full/shared/logo/FullLogo';
import { useTheme } from 'src/components/provider/theme-provider';
import AuthLoginForm from './AuthLoginForm';
import ForcePasswordDialog from './ForcePasswordDialog';

// 99% faithful split-screen authentication matching TailwindAdmin (image_a66c98.png)
// Left 8/12: soft periwinkle (#ebf3fe / dark #111c2d) + top-left KAWAL logo + official login-security.svg
// Right 4/12: pure clean white surface + crisp typography + focused KAWAL Supabase Auth form
const LoginPage = () => {
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-background">
      {/* LEFT ILLUSTRATION SHOWCASE PANEL (8 cols on xl, 7 cols on lg) */}
      <div className="hidden lg:flex lg:col-span-7 xl:col-span-8 relative flex-col justify-between bg-[#ebf3fe] dark:bg-[#111c2d] p-8 xl:p-10 overflow-hidden">
        {/* Top-left KAWAL Brand Logo */}
        <div className="relative z-10">
          <FullLogo />
        </div>

        {/* Centered Official TailwindAdmin Illustration */}
        <div className="relative z-10 flex-1 flex items-center justify-center py-8 px-6">
          <img
            src={loginIllustration}
            alt="KAWAL Workspace Security Illustration"
            className="w-full max-w-[470px] h-auto select-none ta-float-slow drop-shadow-xs"
          />
        </div>

        {/* Subtle bottom caption */}
        <div className="relative z-10 flex items-center justify-between text-xs text-muted-foreground/85">
          <span>KAWAL — Kendali Aktivasi &amp; Analisa Lapangan</span>
          <span className="font-mono text-[11px]">Provisioning Ops • 4 Service Area</span>
        </div>
      </div>

      {/* RIGHT AUTHENTICATION PANEL (4 cols on xl, 5 cols on lg) */}
      <div className="lg:col-span-5 xl:col-span-4 bg-card flex flex-col justify-between min-h-screen p-6 sm:p-8 lg:p-10 relative">
        {/* Top Bar: Mobile Logo + Expanding-Halo Theme Toggle */}
        <div className="flex items-center justify-between lg:justify-end">
          <div className="lg:hidden">
            <FullLogo />
          </div>
          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === 'light' ? 'dark' : 'light')}
            aria-label="Ubah tema"
            title="Ubah Tema"
            className="ta-icon-halo"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="h-[19px] w-[19px] text-warning" />
            ) : (
              <Moon className="h-[19px] w-[19px]" />
            )}
          </button>
        </div>

        {/* Centered Clean Form matching image_a66c98.png */}
        <div className="w-full max-w-[380px] mx-auto my-auto py-8 ta-page-enter">
          <div className="mb-7">
            <h1 className="font-display text-[24px] sm:text-[26px] font-bold text-foreground tracking-[-0.02em] leading-tight">
              Selamat Datang di KAWAL
            </h1>
            <p className="text-[14px] text-muted-foreground mt-1.5">
              Kendali Aktivasi &amp; Analisa Lapangan
            </p>
          </div>

          <AuthLoginForm />

          <div className="mt-7 pt-5 border-t border-border flex items-start gap-2.5 text-xs text-muted-foreground leading-relaxed">
            <Lock className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
            <span>
              Akses khusus akun terdaftar. Hubungi Administrator untuk pembuatan akun baru atau
              reset password.
            </span>
          </div>
        </div>

        <div className="text-center lg:text-left text-[11.5px] text-muted-foreground/80">
          Provisioning Ops • Telkom Akses
        </div>
      </div>

      <ForcePasswordDialog />
    </div>
  );
};

export default LoginPage;
