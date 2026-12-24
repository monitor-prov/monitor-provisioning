import { useEffect, useState } from 'react';
import user1 from 'src/assets/images/profile/user-1.jpg';
import user2 from 'src/assets/images/profile/user-2.jpg';
import user3 from 'src/assets/images/profile/user-3.jpg';
import user4 from 'src/assets/images/profile/user-4.jpg';
import user5 from 'src/assets/images/profile/user-5.jpg';
import user6 from 'src/assets/images/profile/user-6.jpg';
import user7 from 'src/assets/images/profile/user-7.jpg';
import user8 from 'src/assets/images/profile/user-8.jpg';
import user9 from 'src/assets/images/profile/user-9.jpg';
import user10 from 'src/assets/images/profile/user-10.jpg';
import { normalizeSAName } from './kawal-logic';

export const AVATAR_PRESETS = [
  { id: 'user-1', src: user1, label: 'Avatar 1' },
  { id: 'user-2', src: user2, label: 'Avatar 2' },
  { id: 'user-3', src: user3, label: 'Avatar 3' },
  { id: 'user-4', src: user4, label: 'Avatar 4' },
  { id: 'user-5', src: user5, label: 'Avatar 5' },
  { id: 'user-6', src: user6, label: 'Avatar 6' },
  { id: 'user-7', src: user7, label: 'Avatar 7' },
  { id: 'user-8', src: user8, label: 'Avatar 8' },
  { id: 'user-9', src: user9, label: 'Avatar 9' },
  { id: 'user-10', src: user10, label: 'Avatar 10' },
] as const;

const AVATAR_POOL = AVATAR_PRESETS.map((p) => p.src);
const CUSTOM_AVATAR_PREFIX = 'kawal_custom_avatar_';
const AVATAR_CHANGE_EVENT = 'kawal-avatar-updated';

export function getCustomUserAvatar(userId?: string | null): string | null {
  if (!userId) return null;
  try {
    return localStorage.getItem(`${CUSTOM_AVATAR_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

export function saveCustomUserAvatar(userId: string, dataUrlOrPreset: string): void {
  try {
    localStorage.setItem(`${CUSTOM_AVATAR_PREFIX}${userId}`, dataUrlOrPreset);
    window.dispatchEvent(new CustomEvent(AVATAR_CHANGE_EVENT, { detail: { userId } }));
  } catch {
    throw new Error('Ukuran gambar terlalu besar untuk disimpan di browser.');
  }
}

export function resetCustomUserAvatar(userId: string): void {
  try {
    localStorage.removeItem(`${CUSTOM_AVATAR_PREFIX}${userId}`);
    window.dispatchEvent(new CustomEvent(AVATAR_CHANGE_EVENT, { detail: { userId } }));
  } catch {
    // ignore
  }
}

export function getDefaultAvatarImage(params: {
  id?: string | null;
  email?: string | null;
  role?: string | null;
  serviceArea?: string | null;
}): string {
  const role = String(params.role || '').toLowerCase();
  if (role === 'admin') return user1;
  if (role === 'service_area') {
    const sa = normalizeSAName(params.serviceArea);
    if (sa === 'SA PEKALONGAN') return user2;
    if (sa === 'SA PEMALANG') return user3;
    if (sa === 'SA TEGAL') return user4;
    if (sa === 'SA BREBES') return user5;
    return user6;
  }
  const seed = String(params.id || params.email || 'viewer');
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_POOL[5 + (hash % 5)];
}

export function getUserAvatarImage(params: {
  id?: string | null;
  email?: string | null;
  role?: string | null;
  serviceArea?: string | null;
}): string {
  const custom = getCustomUserAvatar(params.id);
  if (custom) return custom;
  return getDefaultAvatarImage(params);
}

// Reactive hook agar perubahan foto di Account Setting langsung update Header, Sidebar, Profile & Hero!
export function useUserAvatar(params: {
  id?: string | null;
  email?: string | null;
  role?: string | null;
  serviceArea?: string | null;
}): string {
  const [rev, setRev] = useState(0);

  useEffect(() => {
    const onChange = () => setRev((r) => r + 1);
    window.addEventListener(AVATAR_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(AVATAR_CHANGE_EVENT, onChange);
  }, []);

  void rev;
  return getUserAvatarImage(params);
}
