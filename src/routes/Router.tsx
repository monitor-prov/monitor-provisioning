import { lazy } from 'react';
import { createHashRouter, Navigate } from 'react-router';
import Loadable from 'src/layouts/full/shared/loadable/Loadable';
import { RequireAdmin, RequireAuth, RequireGuest, RequireRoles } from './RouteGuards';

const FullLayout = Loadable(lazy(() => import('src/layouts/full/FullLayout')));
const BlankLayout = Loadable(lazy(() => import('src/layouts/blank/BlankLayout')));
const LoginPage = Loadable(lazy(() => import('src/features/auth/LoginPage')));
const MonitoringOrderPage = Loadable(
  lazy(() => import('src/features/monitoring-order/MonitoringOrderPage')),
);
const HelpdeskWorkspacePage = Loadable(
  lazy(() => import('src/features/helpdesk/HelpdeskWorkspacePage')),
);
const EskalasiWorkspacePage = Loadable(
  lazy(() => import('src/features/eskalasi/EskalasiWorkspacePage')),
);
const AnalisaTimPage = Loadable(lazy(() => import('src/features/analisa-tim/AnalisaTimPage')));
const AnalyticsPage = Loadable(lazy(() => import('src/features/analytics/AnalyticsPage')));
const TimRosterPage = Loadable(lazy(() => import('src/features/tim-roster/TimRosterPage')));
const MasterTeknisiPage = Loadable(
  lazy(() => import('src/features/master-teknisi/MasterTeknisiPage')),
);
const ManajemenUserPage = Loadable(
  lazy(() => import('src/features/manajemen-user/ManajemenUserPage')),
);
const TelegramGroupsPage = Loadable(
  lazy(() => import('src/features/bot-telegram/TelegramGroupsPage')),
);
const TeknisiWorkspacePage = Loadable(
  lazy(() => import('src/features/teknisi-mobile/TeknisiWorkspacePage')),
);
const AccountSettingPage = Loadable(
  lazy(() => import('src/features/account-setting/AccountSettingPage')),
);

// Menggunakan createHashRouter agar seluruh deep-link & refresh pada GitHub Pages subpath
// (https://monitor-prov.github.io/monitor-provisioning/) tidak pernah mengembalikan 404.
const router = createHashRouter([
  {
    element: <RequireGuest />,
    children: [
      {
        element: <BlankLayout />,
        children: [{ path: '/auth/login', element: <LoginPage /> }],
      },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        path: '/',
        element: <FullLayout />,
        children: [
          {
            element: (
              <RequireRoles
                allowed={['admin', 'service_area', 'helpdesk', 'oc3', 'tif', 'tsel', 'viewer']}
              />
            ),
            children: [{ index: true, element: <MonitoringOrderPage /> }],
          },
          {
            element: <RequireRoles allowed={['admin', 'helpdesk']} />,
            children: [{ path: 'helpdesk', element: <HelpdeskWorkspacePage /> }],
          },
          {
            element: <RequireRoles allowed={['admin', 'service_area', 'oc3', 'tif', 'tsel']} />,
            children: [{ path: 'eskalasi', element: <EskalasiWorkspacePage /> }],
          },
          {
            // TSEL & Teknisi diblokir dari Evaluasi Tim, Analytics, Roster, dan Master Teknisi
            element: (
              <RequireRoles
                allowed={['admin', 'service_area', 'helpdesk', 'oc3', 'tif', 'viewer']}
              />
            ),
            children: [
              { path: 'analisa-tim', element: <AnalisaTimPage /> },
              { path: 'analytics', element: <AnalyticsPage /> },
              { path: 'tim-roster', element: <TimRosterPage /> },
              { path: 'teknisi', element: <MasterTeknisiPage /> },
            ],
          },
          {
            element: <RequireRoles allowed={['teknisi']} />,
            children: [{ path: 'teknisi-tasks', element: <TeknisiWorkspacePage /> }],
          },
          { path: 'account-setting', element: <AccountSettingPage /> },
          {
            element: <RequireAdmin />,
            children: [
              { path: 'manajemen-user', element: <ManajemenUserPage /> },
              { path: 'pengaturan-bot', element: <TelegramGroupsPage /> },
            ],
          },
        ],
      },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/" replace />,
  },
]);

export default router;
