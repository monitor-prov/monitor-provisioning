import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Icon } from '@iconify/react';
import { Sheet, SheetContent, SheetTitle } from 'src/components/ui/sheet';
import { Badge } from 'src/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from 'src/components/ui/popover';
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
import { getRoleDisplayLabel, getRoleMeta } from 'src/lib/roles';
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
  const {
    role,
    isAdmin,
    isTeknisi,
    canViewMonitoring,
    canViewAnalisaTim,
    canViewAnalytics,
    canViewTimRoster,
    userServiceArea,
  } = useAuth();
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

  const quickNavLinks = useMemo(() => {
    const links: { label: string; to: string }[] = [];
    if (canViewMonitoring) links.push({ label: 'Monitoring', to: '/' });
    if (canViewAnalisaTim) links.push({ label: 'Analisa Tim', to: '/analisa-tim' });
    if (canViewAnalytics) links.push({ label: 'Analytics', to: '/analytics' });
    if (canViewTimRoster) links.push({ label: 'Tim & Roster', to: '/tim-roster' });
    return links;
  }, [canViewMonitoring, canViewAnalisaTim, canViewAnalytics, canViewTimRoster]);

  const allPages = useMemo(
    () =>
      KAWAL_SIDEBAR_ITEMS.filter(
        (s) => !s.allowedRoles || s.allowedRoles.includes(role),
      ).flatMap((s) =>
        s.children
          .filter((c) => !c.allowedRoles || c.allowedRoles.includes(role))
          .map((c) => ({ ...c, section: s.heading })),
      ),
    [role],
  );

  useEffect(() => {
    const onScroll = () => setIsSticky(window.scrollY > 16);
    const onResize = () => {
      if (window.innerWidth >= 1280) onMobileOpenChange(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTeknisi) return;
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
  }, [onMobileOpenChange, isTeknisi]);

  const toggleMode = () => {
    setTheme(resolvedTheme === 'light' ? 'dark' : 'light');
  };

  const roleMeta = getRoleMeta(role);
  const roleBadgeLabel = getRoleDisplayLabel(role, userServiceArea);
  const unreadNotifCount = 0;

  // Header ringkas khusus Role Teknisi: Logo + Lonceng + Tema + Profil (tanpa navbar/sidebar)
  if (isTeknisi) {
    return (
      <header
        className={`sticky top-0 z-20 h-[64px] transition-all duration-200 backdrop-blur-md border-b border-border/60 ${
          isSticky
            ? 'bg-background/95 shadow-[0_4px_20px_-4px_rgba(16,24,40,0.08)] dark:shadow-[0_4px_20px_-4px_rgba(0,0,0,0.4)]'
            : 'bg-background/90'
        }`}
      >
        <nav className="h-full max-w-xl mx-auto px-3.5 sm:px-5 flex items-center justify-between gap-3">
          <Link to="/teknisi-tasks" className="inline-flex items-center shrink-0">
            <FullLogo />
          </Link>

          <div className="flex items-center gap-1.5">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Notifikasi Tugas & Tiket"
                  title="Notifikasi"
                  className="ta-icon-halo relative shrink-0"
                >
                  <Icon
                    icon={unreadNotifCount > 0 ? 'line-md:bell-alert-loop' : 'line-md:bell-loop'}
                    width={20}
                    height={20}
                    className={unreadNotifCount > 0 ? 'text-primary' : undefined}
                  />
                  {unreadNotifCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-error text-white text-[9.5px] font-bold flex items-center justify-center ring-2 ring-background tabular-nums">
                      {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                    </span>
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                sideOffset={8}
                className="w-72 p-0 overflow-hidden rounded-xl border-border shadow-lg"
              >
                <div className="px-4 py-3 border-b border-border flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground">Notifikasi Lapangan</span>
                  <Badge variant="gray" className="text-[10px] tabular-nums">
                    {unreadNotifCount} Baru
                  </Badge>
                </div>
                <div className="px-4 py-6 text-center space-y-1.5">
                  <Icon
                    icon="line-md:bell"
                    width={24}
                    height={24}
                    className="mx-auto text-muted-foreground/60"
                  />
                  <div className="text-xs font-semibold text-foreground">
                    Belum ada notifikasi baru
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Penugasan baru, balasan Helpdesk, dan return SA akan tampil di sini.
                  </div>
                </div>
              </PopoverContent>
            </Popover>

            <button
              type="button"
              onClick={toggleMode}
              aria-label="Ubah tema"
              title="Ubah Tema"
              className="ta-icon-halo shrink-0"
            >
              {resolvedTheme === 'dark' ? (
                <Icon
                  key="sun-anim-tek"
                  icon="line-md:moon-alt-to-sunny-outline-loop-transition"
                  width={21}
                  height={21}
                  className="text-warning"
                />
              ) : (
                <Icon
                  key="moon-anim-tek"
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
    );
  }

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
          {/* LEFT: Hamburger + Search + Quick Nav Links */}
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

          {/* RIGHT: Role Pill + Date + Notification Bell + Online Users + Theme + Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {!isAdmin && (
              <Badge
                variant={roleMeta.badgeVariant}
                className="hidden md:inline-flex text-[10.5px] uppercase tracking-wider"
              >
                {roleBadgeLabel}
              </Badge>
            )}

            <div className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-muted text-xs font-medium text-muted-foreground">
              <Icon icon="line-md:calendar" width={15} height={15} className="text-primary" />
              <span>{todayLabel}</span>
            </div>

            {/* Notification Bell (Iconify) */}
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Notifikasi Aktivasi & Eskalasi"
                  title="Notifikasi Dispatch"
                  className="ta-icon-halo relative shrink-0"
                >
                  <Icon
                    icon={unreadNotifCount > 0 ? 'line-md:bell-alert-loop' : 'line-md:bell-loop'}
                    width={20}
                    height={20}
                    className={unreadNotifCount > 0 ? 'text-primary' : undefined}
                  />
                  {unreadNotifCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-error text-white text-[9.5px] font-bold flex items-center justify-center ring-2 ring-background tabular-nums">
                      {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                    </span>
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                sideOffset={8}
                className="w-80 p-0 overflow-hidden rounded-xl border-border shadow-lg"
              >
                <div className="px-4 py-3 border-b border-border flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground">Notifikasi Dispatch</span>
                  <Badge variant="gray" className="text-[10px] tabular-nums">
                    {unreadNotifCount} Baru
                  </Badge>
                </div>
                <div className="px-4 py-7 text-center space-y-1.5">
                  <Icon
                    icon="line-md:bell"
                    width={26}
                    height={26}
                    className="mx-auto text-muted-foreground/60"
                  />
                  <div className="text-xs font-semibold text-foreground">
                    Belum ada notifikasi baru
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Permintaan aktivasi, review kendala, dan balasan tiket akan muncul di sini.
                  </div>
                </div>
              </PopoverContent>
            </Popover>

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
          {canViewMonitoring && orders.length > 0 && (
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
