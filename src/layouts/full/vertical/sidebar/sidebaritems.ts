export interface SidebarChildItem {
  id: string;
  name: string;
  icon: string;
  url: string;
  adminOnly?: boolean;
}

export interface SidebarSection {
  heading: string;
  adminOnly?: boolean;
  children: SidebarChildItem[];
}

// Menggunakan Iconify animated icon set (line-md:*) sesuai standar animasi SVG modern
export const KAWAL_SIDEBAR_ITEMS: SidebarSection[] = [
  {
    heading: 'Operasional',
    children: [
      {
        id: 'monitoring-order',
        name: 'Monitoring Order',
        icon: 'line-md:clipboard-list',
        url: '/',
      },
      {
        id: 'analisa-tim',
        name: 'Analisa Tim',
        icon: 'line-md:gauge-loop',
        url: '/analisa-tim',
      },
      {
        id: 'analytics',
        name: 'Analytics',
        icon: 'line-md:document-report',
        url: '/analytics',
      },
    ],
  },
  {
    heading: 'Master Data',
    children: [
      {
        id: 'tim-roster',
        name: 'Tim & Roster',
        icon: 'line-md:calendar',
        url: '/tim-roster',
      },
      {
        id: 'teknisi',
        name: 'Teknisi',
        icon: 'line-md:account',
        url: '/teknisi',
      },
    ],
  },
  {
    heading: 'Administrasi',
    adminOnly: true,
    children: [
      {
        id: 'manajemen-user',
        name: 'Manajemen User',
        icon: 'line-md:security',
        url: '/manajemen-user',
        adminOnly: true,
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
