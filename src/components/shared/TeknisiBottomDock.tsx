import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@iconify/react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTeknisiDockCounts } from 'src/lib/teknisi-dock-store';

type DockKey = 'tugas' | 'tiket' | 'riwayat' | 'akun';

const DOCK_ITEMS: { key: DockKey; label: string; icon: string }[] = [
  { key: 'tugas', label: 'Tugas', icon: 'line-md:clipboard-list' },
  { key: 'tiket', label: 'Tiket', icon: 'line-md:telegram' },
  { key: 'riwayat', label: 'Riwayat', icon: 'line-md:confirm-circle' },
  { key: 'akun', label: 'Akun', icon: 'line-md:account' },
];

const TeknisiBottomDock = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const counts = useTeknisiDockCounts();

  const [animRev, setAnimRev] = useState(0);
  const [isScrolling, setIsScrolling] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [viewportBottomInset, setViewportBottomInset] = useState(0);
  const scrollTimerRef = useRef<number | null>(null);

  // Deteksi scroll untuk efek floating lembut & pantau visualViewport (keyboard / toolbar mobile)
  useEffect(() => {
    const onScroll = () => {
      setIsScrolling(true);
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = window.setTimeout(() => {
        setIsScrolling(false);
      }, 180);
    };

    const syncViewport = () => {
      const vv = window.visualViewport;
      if (!vv) {
        setViewportBottomInset(0);
        setKeyboardOpen(false);
        return;
      }
      const layoutH = window.innerHeight;
      const visibleBottom = vv.offsetTop + vv.height;
      const gap = Math.max(0, Math.round(layoutH - visibleBottom));

      const activeTag = (document.activeElement?.tagName || '').toUpperCase();
      const isEditingInput =
        activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

      if (isEditingInput && gap > 140) {
        setKeyboardOpen(true);
        setViewportBottomInset(0);
      } else {
        setKeyboardOpen(false);
        // Jika bottom toolbar browser mempersempit visualViewport, angkat dock di atasnya
        setViewportBottomInset(gap > 0 && gap <= 140 ? gap : 0);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', syncViewport, { passive: true });
    window.addEventListener('focusin', syncViewport);
    window.addEventListener('focusout', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    window.visualViewport?.addEventListener('scroll', syncViewport);
    syncViewport();

    return () => {
      if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('focusin', syncViewport);
      window.removeEventListener('focusout', syncViewport);
      window.visualViewport?.removeEventListener('resize', syncViewport);
      window.visualViewport?.removeEventListener('scroll', syncViewport);
    };
  }, []);

  const activeKey: DockKey = (() => {
    if (location.pathname.startsWith('/account-setting')) return 'akun';
    const rawTab = searchParams.get('tab');
    if (rawTab === 'tiket' || rawTab === 'riwayat') return rawTab;
    return 'tugas';
  })();

  const activeIdx = Math.max(
    0,
    DOCK_ITEMS.findIndex((item) => item.key === activeKey),
  );

  const handleSelect = (key: DockKey) => {
    setAnimRev((n) => n + 1);
    if (key === 'akun') {
      if (!location.pathname.startsWith('/account-setting')) {
        navigate('/account-setting');
      }
      return;
    }
    const targetUrl = key === 'tugas' ? '/teknisi-tasks' : `/teknisi-tasks?tab=${key}`;
    navigate(targetUrl);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const getBadgeCount = (key: DockKey): number => {
    if (key === 'tugas') return counts.tugas;
    if (key === 'tiket') return counts.tiket;
    if (key === 'riwayat') return counts.riwayat;
    return 0;
  };

  if (typeof document === 'undefined') return null;

  const dockContent = (
    <div
      style={{
        bottom: `calc(16px + env(safe-area-inset-bottom, 0px) + ${viewportBottomInset}px)`,
      }}
      className={`fixed inset-x-0 z-40 px-4 pointer-events-none transition-[transform,opacity] duration-300 ease-out ${
        keyboardOpen
          ? 'translate-y-24 opacity-0'
          : isScrolling
            ? 'translate-y-0.5 opacity-95'
            : 'translate-y-0 opacity-100'
      }`}
    >
      <nav
        aria-label="Navigasi Teknisi"
        className={`pointer-events-auto max-w-[390px] mx-auto p-1.5 rounded-[22px] bg-card/85 dark:bg-card/80 backdrop-blur-xl border border-border/80 ta-dock-shell transition-transform duration-300 ${
          isScrolling ? 'scale-[0.985]' : 'scale-100'
        }`}
      >
        <div className="relative grid grid-cols-4">
          {/* Sliding Spring Active Pill */}
          <span
            aria-hidden="true"
            className="ta-dock-pill absolute inset-y-0 left-0 w-1/4 rounded-2xl bg-lightprimary border border-primary/20 shadow-xs"
            style={{ transform: `translate3d(${activeIdx * 100}%, 0, 0)` }}
          />

          {DOCK_ITEMS.map((item) => {
            const active = activeKey === item.key;
            const count = getBadgeCount(item.key);
            const hasReturnPulse = item.key === 'tugas' && counts.returned > 0;

            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelect(item.key)}
                aria-current={active ? 'page' : undefined}
                className={`relative z-10 py-1.5 px-1 rounded-2xl flex flex-col items-center justify-center gap-0.5 text-[10.5px] transition-colors duration-200 active:scale-95 ${
                  active
                    ? 'text-primary font-bold'
                    : 'text-muted-foreground hover:text-foreground font-medium'
                }`}
              >
                <div className={`relative ${active ? 'ta-dock-icon-active' : ''}`}>
                  <Icon
                    key={active ? `${item.key}-${animRev}` : `${item.key}-idle`}
                    icon={item.icon}
                    width={21}
                    height={21}
                  />
                  {count > 0 && (
                    <span
                      className={`absolute -top-1.5 -right-3 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center tabular-nums ring-2 ring-card transition-colors ${
                        hasReturnPulse
                          ? 'bg-error text-white animate-pulse'
                          : active
                            ? 'bg-primary text-white'
                            : 'bg-muted text-foreground'
                      }`}
                    >
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
                </div>
                <span className="leading-none tracking-tight">{item.label}</span>
                <span
                  aria-hidden="true"
                  className={`h-0.5 rounded-full transition-all duration-300 ${
                    active ? 'w-4 bg-primary opacity-100' : 'w-0 bg-transparent opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );

  return createPortal(dockContent, document.body);
};

export default TeknisiBottomDock;
