import { useState } from 'react';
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
  };

  const getBadgeCount = (key: DockKey): number => {
    if (key === 'tugas') return counts.tugas;
    if (key === 'tiket') return counts.tiket;
    if (key === 'riwayat') return counts.riwayat;
    return 0;
  };

  return (
    <div className="shrink-0 z-30 w-full px-3 pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-background via-background/95 to-transparent">
      <nav
        aria-label="Navigasi Teknisi"
        className="max-w-md mx-auto p-1.5 rounded-2xl bg-card/95 backdrop-blur-xl border border-border/90 ta-dock-shell"
      >
        <div className="relative grid grid-cols-4">
          {/* Sliding Spring Active Pill */}
          <span
            aria-hidden="true"
            className="ta-dock-pill absolute inset-y-0 left-0 w-1/4 rounded-xl bg-lightprimary border border-primary/20 shadow-xs"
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
                className={`relative z-10 py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10.5px] transition-colors duration-200 active:scale-95 ${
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
};

export default TeknisiBottomDock;
