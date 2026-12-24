import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Icon } from '@iconify/react';
import CardBox from 'src/components/shared/CardBox';
import welcomeAnimWebp from 'src/assets/images/backgrounds/welcome-hero-anim.webp';
import { useAuth } from 'src/context/AuthContext';
import { useUserAvatar } from 'src/lib/avatars';

export interface HeroMetricItem {
  value: string | number;
  label: string;
  accent?: 'success' | 'primary' | 'warning';
}

interface WelcomeHeroCardProps {
  phrases: string[];
  metrics: HeroMetricItem[];
  subtitle?: string;
  action?: React.ReactNode;
}

// 5 Fokus Utama Operasional Web KAWAL (interaktif: hover jeda, klik langsung ke modul)
const KAWAL_FOCUSES = [
  {
    key: 'monitoring',
    icon: 'line-md:clipboard-list',
    title: 'Monitoring Order',
    desc: 'BIMA · KPRO · XPRO, SLA & Prognosa PS',
    route: '/',
    iconBg: 'bg-lightprimary text-primary',
    ringCls: 'hover:border-primary/50',
  },
  {
    key: 'kpi',
    icon: 'line-md:document-report',
    title: 'KPI Provisioning',
    desc: 'TTI 3x24j · FFG · TTR FFG · PS/RE',
    route: '/analytics',
    iconBg: 'bg-lightsecondary text-secondaryemphasis dark:text-secondary',
    ringCls: 'hover:border-secondary/60',
  },
  {
    key: 'analisa-tim',
    icon: 'line-md:gauge-loop',
    title: 'Analisa Tim & Bobot',
    desc: 'Produktivitas, Bobot PS & CR% Teknisi',
    route: '/analisa-tim',
    iconBg: 'bg-lightsuccess text-successemphasis dark:text-success',
    ringCls: 'hover:border-success/60',
  },
  {
    key: 'roster',
    icon: 'line-md:calendar',
    title: 'Tim & Roster Harian',
    desc: 'Kehadiran, Pairing & Perbantuan Tim',
    route: '/tim-roster',
    iconBg: 'bg-lightinfo text-info',
    ringCls: 'hover:border-info/60',
  },
  {
    key: 'kendala',
    icon: 'line-md:alert-circle',
    title: 'Atensi Kendala & SLA',
    desc: 'Pareto Error & Follow-Up Belum WORKFAIL',
    route: '/analytics',
    iconBg: 'bg-lightwarning text-warningemphasis dark:text-warning',
    ringCls: 'hover:border-warning/60',
  },
] as const;

function useTypewriter(phrases: string[]) {
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [displayed, setDisplayed] = useState(phrases[0] || '');
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (!phrases.length) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplayed(phrases[0]);
      return;
    }

    const current = phrases[phraseIdx % phrases.length] || '';
    let delay = isDeleting ? 34 : 56;
    if (!isDeleting && displayed === current) delay = 2200;
    else if (isDeleting && displayed === '') delay = 300;

    const timer = window.setTimeout(() => {
      if (!isDeleting && displayed === current) {
        setIsDeleting(true);
      } else if (isDeleting && displayed === '') {
        setIsDeleting(false);
        setPhraseIdx((prev) => (prev + 1) % phrases.length);
      } else if (isDeleting) {
        setDisplayed(current.slice(0, Math.max(0, displayed.length - 1)));
      } else {
        setDisplayed(current.slice(0, displayed.length + 1));
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [phrases, phraseIdx, displayed, isDeleting]);

  return displayed;
}

const WelcomeHeroCard = ({ phrases, metrics, subtitle, action }: WelcomeHeroCardProps) => {
  const navigate = useNavigate();
  const { session, profile, userServiceArea } = useAuth();
  const typedText = useTypewriter(phrases);

  const [focusIdx, setFocusIdx] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (isPaused) return;
    const id = window.setInterval(() => {
      setFocusIdx((prev) => (prev + 1) % KAWAL_FOCUSES.length);
    }, 3400);
    return () => window.clearInterval(id);
  }, [isPaused]);

  const fullName = profile?.full_name || 'User';
  const avatarSrc = useUserAvatar({
    id: session?.user?.id,
    email: profile?.email,
    role: profile?.role,
    serviceArea: userServiceArea,
  });

  const activeFocus = KAWAL_FOCUSES[focusIdx];

  return (
    <CardBox className="p-0 overflow-hidden bg-[#ebf3fe] dark:bg-card border border-primary/15 dark:border-border rounded-xl relative">
      <div className="grid grid-cols-12 items-center gap-4 px-6 py-5 sm:py-6">
        {/* LEFT: Avatar + Animated Typewriter Greeting + 2 Live KPI Metrics */}
        <div className="col-span-12 lg:col-span-7 space-y-5 relative z-10">
          <div className="flex items-center gap-3.5">
            <img
              src={avatarSrc}
              alt={fullName}
              className="w-11 h-11 rounded-full object-cover shrink-0 ring-2 ring-card shadow-xs"
            />
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-[21px] font-bold text-foreground tracking-[-0.015em] leading-snug min-h-[29px]">
                <span>{typedText}</span>
                <span className="ta-typewriter-caret" aria-hidden="true" />
              </h1>
              {subtitle && (
                <p className="text-xs text-muted-foreground mt-0.5 truncate">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-y-3">
            {metrics.map((m, idx) => {
              const colorCls =
                m.accent === 'primary'
                  ? 'text-primary'
                  : m.accent === 'warning'
                    ? 'text-warning'
                    : 'text-success';
              return (
                <div
                  key={m.label}
                  className={`${
                    idx > 0 ? 'pl-6 sm:pl-8 border-l border-border/80' : ''
                  } pr-6 sm:pr-8`}
                >
                  <div className="flex items-start gap-1">
                    <span className="text-2xl sm:text-[28px] font-extrabold text-foreground tabular-nums leading-none">
                      {m.value}
                    </span>
                    <Icon
                      icon="line-md:arrow-small-right"
                      width={18}
                      height={18}
                      className={`shrink-0 -rotate-45 ${colorCls}`}
                    />
                  </div>
                  <div className="text-xs font-medium text-muted-foreground mt-1.5">{m.label}</div>
                </div>
              );
            })}
            {action && <div className="ml-auto">{action}</div>}
          </div>
        </div>

        {/* RIGHT: Typing Operator + Interactive KAWAL Focus Speech Bubble */}
        <div className="hidden lg:flex lg:col-span-5 justify-end items-end relative min-h-[164px]">
          {/* Interactive Speech Bubble showcasing KAWAL Core Focuses */}
          <div
            onMouseEnter={() => setIsPaused(true)}
            onMouseLeave={() => setIsPaused(false)}
            className="absolute right-0 top-0 z-20 flex flex-col items-end gap-1.5 max-w-[235px]"
          >
            <button
              key={activeFocus.key}
              type="button"
              onClick={() => navigate(activeFocus.route)}
              title={`Buka ${activeFocus.title}`}
              className={`ta-kawal-bubble group relative text-left flex items-center gap-2.5 pl-2.5 pr-3 py-2 rounded-2xl bg-card/95 dark:bg-popover/95 border border-primary/20 dark:border-border shadow-md backdrop-blur-xs transition-all hover:shadow-lg ${activeFocus.ringCls}`}
            >
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${activeFocus.iconBg}`}
              >
                <Icon icon={activeFocus.icon} width={20} height={20} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="text-[11.5px] font-bold text-foreground group-hover:text-primary transition-colors truncate">
                    {activeFocus.title}
                  </span>
                  <Icon
                    icon="line-md:chevron-small-right"
                    width={14}
                    height={14}
                    className="text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0"
                  />
                </div>
                <div className="text-[10px] text-muted-foreground leading-snug line-clamp-1">
                  {activeFocus.desc}
                </div>
              </div>
              {/* Speech bubble pointer toward the operator */}
              <span
                aria-hidden="true"
                className="absolute -bottom-1.5 left-5 w-3 h-3 rotate-45 bg-card dark:bg-popover border-r border-b border-primary/20 dark:border-border"
              />
            </button>

            {/* Interactive Focus Selector Dots */}
            <div
              className="flex items-center gap-1.5 pr-2"
              role="tablist"
              aria-label="Fokus operasional KAWAL"
            >
              {KAWAL_FOCUSES.map((item, idx) => {
                const active = idx === focusIdx;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-label={item.title}
                    title={item.title}
                    onClick={() => setFocusIdx(idx)}
                    className={`h-1.5 rounded-full transition-all duration-200 ${
                      active
                        ? 'w-4 bg-primary'
                        : 'w-1.5 bg-primary/30 hover:bg-primary/60'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <img
            src={welcomeAnimWebp}
            alt="KAWAL Animated Workspace"
            className="w-[300px] xl:w-[325px] h-auto object-contain -mb-5 -mr-2 dark:brightness-95 select-none pointer-events-none"
          />
        </div>
      </div>
    </CardBox>
  );
};

export default WelcomeHeroCard;
