import { useState } from 'react';
import SimpleBar from 'simplebar-react';
import 'simplebar-react/dist/simplebar.min.css';
import { Icon } from '@iconify/react';
import { Link, useLocation } from 'react-router';
import FullLogo from '../../shared/logo/FullLogo';
import { KAWAL_SIDEBAR_ITEMS } from './sidebaritems';
import { useAuth } from 'src/context/AuthContext';
import { useKawalData } from 'src/context/KawalDataContext';
import { useUserAvatar } from 'src/lib/avatars';
import { getRoleDisplayLabel } from 'src/lib/roles';

interface SidebarLayoutProps {
  collapsed?: boolean;
  onClose?: () => void;
}

const SidebarLayout = ({ collapsed = false, onClose }: SidebarLayoutProps) => {
  const location = useLocation();
  const pathname = location.pathname;
  const { session, profile, role, userServiceArea, homePath, logout } = useAuth();
  const { hdPendingCount, eskalasiPendingCount } = useKawalData();
  const [isHovered, setIsHovered] = useState(false);
  const [hoverItemId, setHoverItemId] = useState<string | null>(null);

  const isMiniVisual = collapsed && !isHovered;
  const isHoverExpanded = collapsed && isHovered;

  const visibleSections = KAWAL_SIDEBAR_ITEMS.filter(
    (sec) => !sec.allowedRoles || sec.allowedRoles.includes(role),
  )
    .map((sec) => ({
      ...sec,
      children: sec.children.filter(
        (item) => !item.allowedRoles || item.allowedRoles.includes(role),
      ),
    }))
    .filter((sec) => sec.children.length > 0);

  const fullName = profile?.full_name || 'User';
  const roleLabel = getRoleDisplayLabel(role, userServiceArea);
  const avatarSrc = useUserAvatar({
    id: session?.user?.id,
    email: profile?.email,
    role: profile?.role,
    serviceArea: userServiceArea,
  });

  return (
    <aside
      onMouseEnter={() => {
        if (collapsed) setIsHovered(true);
      }}
      onMouseLeave={() => setIsHovered(false)}
      className={`fixed left-0 top-0 h-screen bg-sidebar border-r border-border flex flex-col transition-[width,box-shadow] duration-250 ease-[cubic-bezier(0.4,0,0.2,1)] ${
        isMiniVisual ? 'w-[80px] z-20' : 'w-[270px]'
      } ${
        isHoverExpanded
          ? 'z-40 shadow-[8px_0_32px_rgba(16,24,40,0.12)] dark:shadow-[8px_0_32px_rgba(0,0,0,0.45)]'
          : 'z-20'
      }`}
    >
      {/* Brand Header */}
      <div
        className={`h-[70px] flex items-center shrink-0 transition-all duration-200 ${
          isMiniVisual ? 'justify-center px-0' : 'px-6'
        }`}
      >
        <Link to={homePath} onClick={onClose} className="inline-flex items-center overflow-hidden">
          <FullLogo compact={isMiniVisual} />
        </Link>
      </div>

      {/* Navigation Items with Animated Iconify line-md Icons */}
      <SimpleBar className="flex-1 min-h-0">
        <div className={`${isMiniVisual ? 'px-0' : 'px-4'} py-3 space-y-5`}>
          {visibleSections.map((section) => (
            <div key={section.heading}>
              {isMiniVisual ? (
                <div className="flex justify-center py-1.5 text-muted-foreground/60">
                  <Icon icon="tabler:dots" width={16} height={16} />
                </div>
              ) : (
                <div className="px-3.5 mb-2 text-[11px] font-bold uppercase tracking-[0.07em] text-foreground/70">
                  {section.heading}
                </div>
              )}

              <div className="space-y-1.5">
                {section.children.map((item) => {
                  const isSelected = pathname === item.url;
                  const iconKey =
                    hoverItemId === item.id ? `${item.id}-hover` : `${item.id}-idle`;
                  const badgeCount = item.badgeKey === 'helpdesk' ? hdPendingCount : item.badgeKey === 'eskalasi' ? eskalasiPendingCount : 0;
                  return (
                    <Link
                      key={item.id}
                      to={item.url}
                      onClick={onClose}
                      onMouseEnter={() => setHoverItemId(item.id)}
                      onMouseLeave={() => setHoverItemId(null)}
                      aria-current={isSelected ? 'page' : undefined}
                      title={isMiniVisual ? item.name : undefined}
                      className={`relative ta-sidebar-item ${
                        isSelected ? 'ta-sidebar-item-active' : 'ta-sidebar-item-idle'
                      } ${
                        isMiniVisual
                          ? 'w-[42px] h-[42px] mx-auto justify-center px-0'
                          : 'w-full gap-3 px-3.5 py-2.5'
                      }`}
                    >
                      <Icon
                        key={iconKey}
                        icon={item.icon}
                        width={21}
                        height={21}
                        className="ta-sidebar-icon shrink-0"
                      />
                      {!isMiniVisual && (
                        <span className="ta-sidebar-label truncate flex-1">{item.name}</span>
                      )}
                      {badgeCount > 0 &&
                        (isMiniVisual ? (
                          <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-error ring-2 ring-sidebar" />
                        ) : (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                              isSelected ? 'bg-white/20 text-white' : 'bg-error text-white'
                            }`}
                          >
                            {badgeCount > 99 ? '99+' : badgeCount}
                          </span>
                        ))}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </SimpleBar>

      {/* Bottom Profile Card */}
      <div className={`${isMiniVisual ? 'py-4 flex justify-center' : 'p-4'} shrink-0`}>
        {isMiniVisual ? (
          <button
            type="button"
            onClick={() => void logout()}
            aria-label="Keluar"
            title={`Keluar (${fullName})`}
            className="w-[42px] h-[42px] rounded-xl bg-lightprimary text-primary hover:bg-primary hover:text-white flex items-center justify-center transition-all duration-200"
          >
            <Icon icon="line-md:logout" width={20} height={20} />
          </button>
        ) : (
          <div className="flex items-center justify-between gap-2.5 p-3.5 rounded-xl bg-lightprimary">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={avatarSrc}
                alt={fullName}
                className="w-10 h-10 rounded-full object-cover shrink-0 ring-2 ring-card shadow-xs"
              />
              <div className="min-w-0">
                <div className="text-[14px] font-bold text-foreground truncate leading-tight">
                  {fullName}
                </div>
                <div className="text-[11px] font-medium text-muted-foreground uppercase truncate mt-0.5">
                  {roleLabel}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Keluar"
              title="Keluar"
              className="w-9 h-9 rounded-full text-primary hover:bg-primary hover:text-white flex items-center justify-center transition-all duration-200 shrink-0"
            >
              <Icon icon="line-md:logout" width={19} height={19} />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};

export default SidebarLayout;
