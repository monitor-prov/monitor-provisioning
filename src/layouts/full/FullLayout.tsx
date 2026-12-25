import { useEffect, useState, type FC } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useAuth } from 'src/context/AuthContext';
import TeknisiBottomDock from 'src/components/shared/TeknisiBottomDock';
import SidebarLayout from './vertical/sidebar/Sidebar';
import Header from './vertical/header/Header';

const SIDEBAR_STORAGE_KEY = 'sidebar_collapsed';

const FullLayout: FC = () => {
  const location = useLocation();
  const { isTeknisi } = useAuth();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleToggleSidebar = () => {
    if (isTeknisi) return;
    if (window.innerWidth >= 1280) {
      setCollapsed((prev) => {
        const next = !prev;
        try {
          localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
        } catch {
          // ignore
        }
        return next;
      });
    } else {
      setMobileOpen(true);
    }
  };

  useEffect(() => {
    if (isTeknisi) return;
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 260);
    return () => window.clearTimeout(timer);
  }, [collapsed, isTeknisi]);

  // Dedicated Mobile App Shell untuk role teknisi (100dvh flex-col agar dock tidak pernah
  // terpotong di Android/iPhone dan tetap tampil saat membuka Account Setting)
  if (isTeknisi) {
    return (
      <div className="fixed inset-0 ta-mobile-shell w-full bg-background flex flex-col overflow-hidden">
        <div key={`bar-${location.pathname}`} className="ta-route-progress" />

        <div className="shrink-0">
          <Header
            onToggleSidebar={handleToggleSidebar}
            mobileOpen={false}
            onMobileOpenChange={setMobileOpen}
          />
        </div>

        <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain w-full">
          <div
            key={location.pathname}
            className="max-w-xl mx-auto px-3.5 sm:px-5 pt-4 pb-5 ta-page-enter"
          >
            <Outlet />
          </div>
        </main>

        <TeknisiBottomDock />
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-background flex">
      {/* Top Route Transition Progress Bar */}
      <div key={`bar-${location.pathname}`} className="ta-route-progress" />

      {/* Desktop Sidebar: 80px mini icon rail (hover-to-expand) <-> 270px pinned */}
      <div className="hidden xl:block shrink-0">
        <SidebarLayout collapsed={collapsed} />
      </div>

      {/* Main Content Area */}
      <div
        className={`flex-1 min-w-0 flex flex-col bg-background transition-[margin-left] duration-250 ease-[cubic-bezier(0.4,0,0.2,1)] ${
          collapsed ? 'xl:ml-[80px]' : 'xl:ml-[270px]'
        }`}
      >
        <Header
          onToggleSidebar={handleToggleSidebar}
          mobileOpen={mobileOpen}
          onMobileOpenChange={setMobileOpen}
        />

        <main
          key={location.pathname}
          className="grow w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 ta-page-enter"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default FullLayout;
