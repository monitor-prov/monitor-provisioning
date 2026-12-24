import type { RealtimeChannel } from '@supabase/supabase-js';
import { sbClient } from './client';
import type { OnlineUser } from 'src/types/kawal';

export function subscribeDashboardRealtime(onAnyChange: () => void): RealtimeChannel {
  return sbClient
    .channel('orderadmin-sa-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, onAnyChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'master_teknisi' }, onAnyChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'master_tim' }, onAnyChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tim_anggota' }, onAnyChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'roster_harian' }, onAnyChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_tim_history' }, onAnyChange)
    .subscribe();
}

export function subscribeOnlinePresence(
  selfPayload: OnlineUser,
  onSync: (users: OnlineUser[]) => void,
): { channel: RealtimeChannel; updateSelf: (next: OnlineUser) => Promise<void> } {
  const channel = sbClient.channel('kawal-online-users', {
    config: { presence: { key: selfPayload.id } },
  });

  let latestSelf = selfPayload;

  const extractUsers = () => {
    const state = channel.presenceState<OnlineUser>() || {};
    const map = new Map<string, OnlineUser>();
    Object.entries(state).forEach(([key, entries]) => {
      if (!Array.isArray(entries) || entries.length === 0) return;
      const last = entries[entries.length - 1];
      const uid = last?.id || key;
      if (!uid) return;
      map.set(uid, {
        id: uid,
        email: last?.email || '',
        full_name: last?.full_name || last?.email?.split('@')[0] || 'User',
        role: last?.role || 'viewer',
        service_area: last?.service_area || null,
        online_at: last?.online_at || '',
      });
    });
    if (!map.has(latestSelf.id)) {
      map.set(latestSelf.id, latestSelf);
    }
    const roleOrder: Record<string, number> = { admin: 1, service_area: 2, viewer: 3 };
    const sorted = Array.from(map.values()).sort((a, b) => {
      if (a.id === latestSelf.id) return -1;
      if (b.id === latestSelf.id) return 1;
      const ra = roleOrder[a.role] || 9;
      const rb = roleOrder[b.role] || 9;
      if (ra !== rb) return ra - rb;
      return String(a.full_name || a.email).localeCompare(String(b.full_name || b.email));
    });
    onSync(sorted);
  };

  channel
    .on('presence', { event: 'sync' }, extractUsers)
    .on('presence', { event: 'join' }, extractUsers)
    .on('presence', { event: 'leave' }, extractUsers)
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        try {
          await channel.track(latestSelf);
        } catch {
          // ignore transient network error
        }
      }
    });

  extractUsers();

  return {
    channel,
    updateSelf: async (next: OnlineUser) => {
      latestSelf = next;
      try {
        await channel.track(next);
      } catch {
        // ignore
      }
      extractUsers();
    },
  };
}

export async function removeRealtimeChannel(channel: RealtimeChannel | null): Promise<void> {
  if (!channel) return;
  try {
    await sbClient.removeChannel(channel);
  } catch {
    // ignore cleanup error
  }
}
