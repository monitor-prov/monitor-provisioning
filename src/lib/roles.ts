import type { UserRole } from 'src/types/kawal';

export const INTERNAL_EMAIL_DOMAIN = 'prov.com';

export interface RoleMeta {
  value: UserRole;
  label: string;
  shortLabel: string;
  badgeVariant:
    | 'lightPrimary'
    | 'lightSuccess'
    | 'lightInfo'
    | 'lightWarning'
    | 'lightSecondary'
    | 'lightError'
    | 'gray';
  needsServiceArea: boolean;
  needsTeknisiLink: boolean;
}

export const ALL_ROLES: RoleMeta[] = [
  {
    value: 'admin',
    label: 'Admin',
    shortLabel: 'ADMIN',
    badgeVariant: 'lightPrimary',
    needsServiceArea: false,
    needsTeknisiLink: false,
  },
  {
    value: 'service_area',
    label: 'Service Area',
    shortLabel: 'SERVICE AREA',
    badgeVariant: 'lightSuccess',
    needsServiceArea: true,
    needsTeknisiLink: false,
  },
  {
    value: 'teknisi',
    label: 'Teknisi SA',
    shortLabel: 'TEKNISI',
    badgeVariant: 'lightInfo',
    needsServiceArea: true,
    needsTeknisiLink: true,
  },
  {
    value: 'helpdesk',
    label: 'Helpdesk',
    shortLabel: 'HELPDESK',
    badgeVariant: 'lightSecondary',
    needsServiceArea: false,
    needsTeknisiLink: false,
  },
  {
    value: 'oc3',
    label: 'OC3',
    shortLabel: 'OC3',
    badgeVariant: 'lightWarning',
    needsServiceArea: false,
    needsTeknisiLink: false,
  },
  {
    value: 'tif',
    label: 'TIF',
    shortLabel: 'TIF',
    badgeVariant: 'lightWarning',
    needsServiceArea: false,
    needsTeknisiLink: false,
  },
  {
    value: 'tsel',
    label: 'TSEL',
    shortLabel: 'TSEL',
    badgeVariant: 'lightError',
    needsServiceArea: false,
    needsTeknisiLink: false,
  },
  {
    value: 'viewer',
    label: 'Viewer',
    shortLabel: 'VIEWER',
    badgeVariant: 'gray',
    needsServiceArea: false,
    needsTeknisiLink: false,
  },
];

const ROLE_META_MAP = new Map<UserRole, RoleMeta>(ALL_ROLES.map((r) => [r.value, r]));
const VALID_ROLE_SET = new Set<string>(ALL_ROLES.map((r) => r.value));

export function normalizeUserRole(raw?: string | null): UserRole {
  const s = String(raw || '').trim().toLowerCase();
  if (VALID_ROLE_SET.has(s)) return s as UserRole;
  return 'viewer';
}

export function getRoleMeta(role?: UserRole | string | null): RoleMeta {
  return ROLE_META_MAP.get(normalizeUserRole(role)) || ALL_ROLES[ALL_ROLES.length - 1];
}

export function getRoleDisplayLabel(
  role?: UserRole | string | null,
  serviceArea?: string | null,
): string {
  const r = normalizeUserRole(role);
  if (r === 'service_area' && serviceArea) return serviceArea;
  if (r === 'teknisi' && serviceArea) return `TEKNISI • ${serviceArea}`;
  return getRoleMeta(r).shortLabel;
}

/**
 * Mengubah NIK/Username menjadi format email internal Supabase (@prov.com).
 * Jika sudah mengandung '@', dipakai apa adanya (mendukung akun email eksisting).
 */
export function normalizeLoginIdentifier(raw: string): string {
  const cleaned = String(raw || '').trim().toLowerCase();
  if (!cleaned) return '';
  if (cleaned.includes('@')) return cleaned;
  const localPart = cleaned.replace(/\s+/g, '').replace(/[^a-z0-9._-]/g, '');
  if (!localPart) return '';
  return `${localPart}@${INTERNAL_EMAIL_DOMAIN}`;
}

/**
 * Menampilkan NIK/Username secara bersih jika memakai domain internal @prov.com,
 * dan menampilkan email penuh untuk domain eksternal.
 */
export function formatLoginDisplay(email?: string | null): string {
  const s = String(email || '').trim();
  if (!s) return '-';
  const suffix = `@${INTERNAL_EMAIL_DOMAIN}`;
  if (s.toLowerCase().endsWith(suffix)) {
    return s.slice(0, -suffix.length);
  }
  return s;
}

export interface RolePermissions {
  role: UserRole;
  isAdmin: boolean;
  isServiceArea: boolean;
  isTeknisi: boolean;
  isHelpdesk: boolean;
  isOc3: boolean;
  isTif: boolean;
  isTsel: boolean;
  isViewer: boolean;
  canManage: boolean;
  canDownload: boolean;
  canViewMonitoring: boolean;
  canViewAnalisaTim: boolean;
  canViewAnalytics: boolean;
  canViewTimRoster: boolean;
  canViewMasterTeknisi: boolean;
  homePath: string;
}

export function getRolePermissions(
  roleInput?: UserRole | string | null,
  serviceArea?: string | null,
): RolePermissions {
  const role = normalizeUserRole(roleInput);
  const isAdmin = role === 'admin';
  const isServiceArea = role === 'service_area' && Boolean(serviceArea);
  const isTeknisi = role === 'teknisi';
  const isHelpdesk = role === 'helpdesk';
  const isOc3 = role === 'oc3';
  const isTif = role === 'tif';
  const isTsel = role === 'tsel';
  const isViewer = role === 'viewer';

  return {
    role,
    isAdmin,
    isServiceArea,
    isTeknisi,
    isHelpdesk,
    isOc3,
    isTif,
    isTsel,
    isViewer,
    canManage: isAdmin || isServiceArea,
    canDownload: !isViewer && !isTeknisi,
    canViewMonitoring: !isTeknisi,
    canViewAnalisaTim: !isTsel && !isTeknisi,
    canViewAnalytics: !isTsel && !isTeknisi,
    canViewTimRoster: !isTsel && !isTeknisi,
    canViewMasterTeknisi: !isTsel && !isTeknisi,
    homePath: isTeknisi ? '/teknisi-tasks' : '/',
  };
}

/**
 * Menghasilkan saran Login ID untuk teknisi:
 * - Memakai NIK jika tersedia (contoh: 16953988)
 * - Jika NIK kosong, otomatis membentuk username dari nama (contoh: IMAM KHAERUL -> imam.khaerul)
 */
export function suggestTechnicianLoginId(nik?: string | null, nama?: string | null): string {
  const cleanNik = String(nik || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '');
  if (cleanNik) return cleanNik;
  return String(nama || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
}

/**
 * Deskripsi cakupan Service Area & hak akses untuk halaman Account Setting (8 Role).
 */
export function getRoleScopeDescription(
  role?: UserRole | string | null,
  serviceArea?: string | null,
): string {
  const r = normalizeUserRole(role);
  if (r === 'admin') return 'Seluruh 4 Service Area (Full Access)';
  if (r === 'service_area') return serviceArea || 'Service Area Terdaftar';
  if (r === 'teknisi') {
    return serviceArea
      ? `${serviceArea} (Operasional Lapangan)`
      : 'Service Area Terdaftar (Operasional Lapangan)';
  }
  if (r === 'helpdesk') return 'Semua 4 Service Area (Aktivasi & Helpdesk)';
  if (r === 'oc3') return 'Semua 4 Service Area (Review Eskalasi OC3)';
  if (r === 'tif') return 'Semua 4 Service Area (Review Eskalasi TIF)';
  if (r === 'tsel') return 'Semua 4 Service Area (Monitoring & Eskalasi TSEL)';
  return 'Read-Only (Semua Area)';
}
