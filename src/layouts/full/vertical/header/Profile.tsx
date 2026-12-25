import { Link } from 'react-router';
import { Icon } from '@iconify/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from 'src/components/ui/dropdown-menu';
import { Button } from 'src/components/ui/button';
import { useAuth } from 'src/context/AuthContext';
import { useUserAvatar } from 'src/lib/avatars';
import { formatLoginDisplay, getRoleDisplayLabel } from 'src/lib/roles';

const Profile = () => {
  const {
    session,
    profile,
    role,
    isAdmin,
    isHelpdesk,
    isTeknisi,
    canViewMonitoring,
    canViewTimRoster,
    userServiceArea,
    logout,
  } = useAuth();
  const fullName = profile?.full_name || 'User';
  const roleTxt = getRoleDisplayLabel(role, userServiceArea);
  const loginDisp = formatLoginDisplay(profile?.email);
  const avatarSrc = useUserAvatar({
    id: session?.user?.id,
    email: profile?.email,
    role: profile?.role,
    serviceArea: userServiceArea,
  });

  const quickLinks = [
    {
      title: 'Account Setting',
      subtitle: 'Foto profil, password & keamanan',
      icon: 'line-md:account',
      url: '/account-setting',
    },
    ...(canViewMonitoring
      ? [
          {
            title: 'Monitoring Order',
            subtitle: 'Daftar order & status aktif',
            icon: 'line-md:clipboard-list',
            url: '/',
          },
        ]
      : []),
    ...(isAdmin || isHelpdesk
      ? [
          {
            title: 'Inbox Helpdesk',
            subtitle: 'Antrean aktivasi & chat 2 arah',
            icon: 'line-md:bell-alert-loop',
            url: '/helpdesk',
          },
        ]
      : []),
    ...(isTeknisi
      ? [
          {
            title: 'Tugas Teknisi',
            subtitle: 'Daftar order yang di-assign',
            icon: 'line-md:confirm-circle',
            url: '/teknisi-tasks',
          },
        ]
      : []),
    ...(canViewTimRoster
      ? [
          {
            title: 'Tim & Roster',
            subtitle: 'Kehadiran & mapping tim',
            icon: 'line-md:calendar',
            url: '/tim-roster',
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            title: 'Manajemen User',
            subtitle: 'Kelola akun & 8 role akses',
            icon: 'line-md:security',
            url: '/manajemen-user',
          },
          {
            title: 'Bot & Group Telegram',
            subtitle: 'Kelola ID group Aktivasi & Kendala',
            icon: 'line-md:telegram',
            url: '/pengaturan-bot',
          },
        ]
      : []),
  ];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Menu akun pengguna"
          className="relative rounded-full p-0.5 ring-2 ring-transparent hover:ring-primary/35 transition-all duration-200 shrink-0"
        >
          <img
            src={avatarSrc}
            alt={fullName}
            className="w-9 h-9 rounded-full object-cover block"
          />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="w-[min(320px,calc(100vw-24px))] p-5 sm:p-6 rounded-xl border border-border bg-card shadow-lg"
      >
        <h5 className="text-base font-semibold text-foreground mb-4">Profil Pengguna</h5>

        <div className="flex items-center gap-4 pb-5 border-b border-border">
          <img
            src={avatarSrc}
            alt={fullName}
            className="w-[68px] h-[68px] rounded-full object-cover shrink-0 ring-2 ring-lightprimary"
          />
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-foreground truncate">{fullName}</div>
            <div className="text-xs font-medium text-muted-foreground uppercase mt-0.5">
              {roleTxt}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1.5">
              <Icon icon="line-md:account" width={14} height={14} className="shrink-0" />
              <span className="truncate font-mono">{loginDisp}</span>
            </div>
          </div>
        </div>

        <div className="py-3 space-y-1">
          {quickLinks.map((item) => (
            <DropdownMenuItem
              key={item.url}
              asChild
              className="p-2.5 rounded-lg cursor-pointer group focus:bg-lightprimary"
            >
              <Link to={item.url} className="flex items-center gap-3.5 w-full">
                <div className="w-10 h-10 rounded-lg bg-lightprimary text-primary flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Icon icon={item.icon} width={20} height={20} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                    {item.title}
                  </div>
                  <div className="text-xs text-muted-foreground truncate">{item.subtitle}</div>
                </div>
              </Link>
            </DropdownMenuItem>
          ))}
        </div>

        <DropdownMenuSeparator className="my-2" />

        <Button
          type="button"
          variant="outline"
          onClick={() => void logout()}
          className="w-full mt-2 h-10 rounded-lg font-semibold gap-2"
        >
          <Icon icon="line-md:logout" width={17} height={17} />
          <span>Keluar</span>
        </Button>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default Profile;
