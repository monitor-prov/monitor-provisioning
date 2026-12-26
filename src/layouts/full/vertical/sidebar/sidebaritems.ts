import type { UserRole } from 'src/types/kawal';

export interface SidebarChildItem {
  id: string;
  name: string;
  icon: string;
  url: string;
  allowedRoles?: UserRole[];
  badgeKey?: 'helpdesk' | 'eskalasi';
}

export interface SidebarSection {
  heading: string;
  allowedRoles?: UserRole[];
  children: SidebarChildItem[];
}

const NON_TEK_ROLES: UserRole[] = [
  'admin',
  'service_area',
  'helpdesk',
  'oc3',
  'tif',
  'tsel',
  'viewer',
];

const NON_TSEL_NON_TEK_ROLES: UserRole[] = [
  'admin',
  'service_area',
  'helpdesk',
  'oc3',
  'tif',
  'viewer',
];

// Menggunakan Iconify animated icon set (line-md:*)
export const KAWAL_SIDEBAR_ITEMS: SidebarSection[] = [
  {
    heading: 'Operasional',
    children: [
      {
        id: 'monitoring-order',
        name: 'Monitoring Order',
        icon: 'line-md:clipboard-list',
        url: '/',
        allowedRoles: NON_TEK_ROLES,
      },
      {
        id: 'helpdesk-inbox',
        name: 'Inbox Helpdesk',
        icon: 'line-md:bell-alert-loop',
        url: '/helpdesk',
        allowedRoles: ['admin', 'helpdesk'],
        badgeKey: 'helpdesk',
      },
      {
        id: 'eskalasi-inbox',
        name: 'Inbox Kendala',
        icon: 'line-md:alert',
        url: '/eskalasi',
        allowedRoles: ['admin', 'service_area', 'oc3', 'tif', 'tsel'],
        badgeKey: 'eskalasi',
      },
      {
        id: 'teknisi-tasks',
        name: 'Tugas Teknisi',
        icon: 'line-md:confirm-circle',
        url: '/teknisi-tasks',
        allowedRoles: ['teknisi'],
      },
      {
        id: 'analisa-tim',
        name: 'Analisa Tim',
        icon: 'line-md:gauge-loop',
        url: '/analisa-tim',
        allowedRoles: NON_TSEL_NON_TEK_ROLES,
      },
      {
        id: 'analytics',
        name: 'Analytics',
        icon: 'line-md:document-report',
        url: '/analytics',
        allowedRoles: NON_TSEL_NON_TEK_ROLES,
      },
    ],
  },
  {
    heading: 'Master Data',
    allowedRoles: NON_TSEL_NON_TEK_ROLES,
    children: [
      {
        id: 'tim-roster',
        name: 'Tim & Roster',
        icon: 'line-md:calendar',
        url: '/tim-roster',
        allowedRoles: NON_TSEL_NON_TEK_ROLES,
      },
      {
        id: 'teknisi',
        name: 'Teknisi',
        icon: 'line-md:account',
        url: '/teknisi',
        allowedRoles: NON_TSEL_NON_TEK_ROLES,
      },
    ],
  },
  {
    heading: 'Administrasi',
    allowedRoles: ['admin'],
    children: [
      {
        id: 'manajemen-user',
        name: 'Manajemen User',
        icon: 'line-md:security',
        url: '/manajemen-user',
        allowedRoles: ['admin'],
      },
      {
        id: 'pengaturan-bot',
        name: 'Bot & Group Telegram',
        icon: 'line-md:telegram',
        url: '/pengaturan-bot',
        allowedRoles: ['admin'],
      },
    ],
  },
  {
    heading: 'Pengaturan',
    children: [
      {
        id: 'account-setting',
        name: 'Account Setting',
        icon: 'line-md:cog-loop',
        url: '/account-setting',
      },
    ],
  },
];
