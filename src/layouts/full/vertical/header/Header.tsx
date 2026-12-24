import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Icon } from '@iconify/react';
import { Sheet, SheetContent, SheetTitle } from 'src/components/ui/sheet';
import { Badge } from 'src/components/ui/badge';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from 'src/components/ui/command';
import { useTheme } from 'src/components/provider/theme-provider';
import { useAuth } from 'src/context/AuthContext';
import { useKawalData } from 'src/context/KawalDataContext';
import SidebarLayout from '../sidebar/Sidebar';
import { KAWAL_SIDEBAR_ITEMS } from '../sidebar/sidebaritems';
import FullLogo from '../../shared/logo/FullLogo';
import OnlineUsersPopover from './OnlineUsersPopover';
import Profile from './Profile';

interface HeaderProps {
  onToggleSidebar: () => void;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
}

const Header = ({ onToggleSidebar, mobileOpen, onMobileOpenChange }: HeaderProps) => {
  const { resolvedTheme, setTheme } = useTheme();
  const { isAdmin, isServiceArea, isViewer, userServiceArea } = useAuth();
  const { orders } = useKawalData();
  const location = useLocation();
  const navigate = useNavigate();

  const [isSticky, setIsSticky] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  const todayLabel = new Date().toLocaleDateString('id-ID', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const quickNavLinks = useMemo(
    () => [
      { label: 'Monitoring', to: '/' },
      { label: 'Analisa Tim', to: '/analisa-tim' },
      { label: 'Analytics', to: '/analytics' },
      { label: 'Tim & Roster', to: '/tim-roster' },
    ],
    [],
  );

  const allPages = useMemo(
    () =>
      KAWAL_SIDEBAR_ITEMS.filter((s) => !s.adminOnly || isAdmin).flatMap((s) =>
        s.children
          .filter((c) => !c.adminOnly || isAdmin)
          .map((c) => ({ ...c, section: s.heading })),
      ),
    [isAdmin],
  );

  useEffect(() => {
    const onScroll = () => setIsSticky(window.scrollY > 16);
    const onResize = () => {
      if (window.innerWidth >= 1280) onMobileOpenChange(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onMobileOpenChange]);

  const toggleMode = () => {
    setTheme(resolvedTheme === 'light' ? 'dark' : 'light');
  };

  return (
    <>
      <header
        className={`sticky top-0 z-10 h-[70px] transition-all duration-200 backdrop-blur-md ${
          isSticky
            ? 'bg-background/95 shadow-[0_4px_20px_-4px_rgba(16,24,40,0.08)] dark:shadow-[0_4px_20px_-4px_rgba(0,0,0,0.4)]'
            : 'bg-background/90'
        }`}
      >
        <nav className="h-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          {/* LEFT: Single Hamburger + Search + Quick Nav Links (Animated Iconify line-md:*) */}
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-label="Toggle sidebar"
              title="Toggle Sidebar"
              className="ta-icon-halo shrink-0"
            >
              <Icon icon="line-md:menu" width={21} height={21} />
            </button>

            <div className="xl:hidden mr-1">
              <FullLogo compact />
            </div>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Cari halaman atau order (Ctrl+K)"
              title="Pencarian Cepat (Ctrl+K)"
              className="ta-icon-halo shrink-0"
            >
              <Icon icon="line-md:search" width={20} height={20} />
            </button>

            <div className="hidden lg:flex items-center gap-1 ml-1">
              {quickNavLinks.map((item) => {
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`ta-header-link ${active ? 'ta-header-link-active' : ''}`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </div>

          {/* RIGHT: Scope Pill + Date + Online Users Stack + Animated Theme Toggle + Avatar */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {isServiceArea && userServiceArea && (
              <Badge
                variant="lightPrimary"
                className="hidden md:inline-flex text-[10.5px] uppercase tracking-wider"
              >
                {userServiceArea}
              </Badge>
            )}
            {isViewer && (
              <Badge
                variant="lightSecondary"
                className="hidden md:inline-flex text-[10.5px] uppercase tracking-wider"
              >
                VIEWER
              </Badge>
            )}

            <div className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-muted text-xs font-medium text-muted-foreground">
              <Icon icon="line-md:calendar" width={15} height={15} className="text-primary" />
              <span>{todayLabel}</span>
            </div>

            <OnlineUsersPopover />

            <button
              type="button"
              onClick={toggleMode}
              aria-label="Ubah tema"
              title="Ubah Tema"
              className="ta-icon-halo shrink-0"
            >
              {resolvedTheme === 'dark' ? (
                <Icon
                  key="sun-anim"
                  icon="line-md:moon-alt-to-sunny-outline-loop-transition"
                  width={21}
                  height={21}
                  className="text-warning"
                />
              ) : (
                <Icon
                  key="moon-anim"
                  icon="line-md:sunny-outline-to-moon-alt-loop-transition"
                  width={20}
                  height={20}
                />
              )}
            </button>

            <Profile />
          </div>
        </nav>
      </header>

      {/* Command Search Dialog */}
      <CommandDialog open={cmdOpen} onOpenChange={setCmdOpen}>
        <CommandInput placeholder="Cari halaman atau nomor SC..." />
        <CommandList>
          <CommandEmpty>Tidak ada hasil ditemukan.</CommandEmpty>
          <CommandGroup heading="Quick Page Links">
            {allPages.map((p) => (
              <CommandItem
                key={p.id}
                value={`${p.name} ${p.section}`}
                onSelect={() => {
                  setCmdOpen(false);
                  navigate(p.url);
                }}
                className="flex items-center gap-3 py-2.5 px-3 rounded-lg"
              >
                <Icon icon={p.icon} width={18} height={18} className="text-primary shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-foreground">{p.name}</div>
                  <div className="text-[11px] text-muted-foreground">{p.section}</div>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
          {orders.length > 0 && (
            <CommandGroup heading="Order Terbaru">
              {orders.slice(0, 8).map((o) => (
                <CommandItem
                  key={o.sc_normalized}
                  value={`${o.sc_normalized} ${o.customer_name || ''} ${o.workzone || ''}`}
                  onSelect={() => {
                    setCmdOpen(false);
                    navigate('/');
                  }}
                  className="flex items-center justify-between py-2 px-3 rounded-lg"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-xs font-semibold text-foreground">
                      {o.sc_normalized}
                    </span>
                    <span className="text-xs text-muted-foreground ml-2 truncate">
                      {o.customer_name || '-'}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                    {o.workzone || '-'}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>

      <Sheet open={mobileOpen} onOpenChange={onMobileOpenChange}>
        <SheetContent side="left" className="w-[270px] p-0 border-r border-border">
          <SheetTitle className="sr-only">Navigasi KAWAL</SheetTitle>
          <SidebarLayout collapsed={false} onClose={() => onMobileOpenChange(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
};

export default Header;
