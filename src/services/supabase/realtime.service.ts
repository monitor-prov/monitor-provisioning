import type { RealtimeChannel } from '@supabase/supabase-js';
import { sbClient } from './client';
import type {
  DispatchTicketRecord,
  OnlineUser,
  OrderRecord,
  OrderTimHistoryRecord,
  RosterRecord,
  TicketLogRecord,
} from 'src/types/kawal';

export type MasterChangeScope = 'teknisi' | 'teams' | 'ffg';

export interface OrderPatchBroadcastPayload {
  senderId: string;
  scNormalized: string;
  order: OrderRecord;
  historyEntry?: OrderTimHistoryRecord | null;
}

export interface RosterPatchBroadcastPayload {
  senderId: string;
  dateStr: string;
  rows: RosterRecord[];
}

export interface MasterChangedBroadcastPayload {
  senderId: string;
  scope: MasterChangeScope;
}

export interface KawalSyncBusHandlers {
  onSyncMetadataChanged: (source?: string) => void;
  onDispatchTicketChanged?: (
    eventType: 'INSERT' | 'UPDATE' | 'DELETE',
    record: DispatchTicketRecord,
  ) => void;
  onOrderPatchBroadcast: (payload: OrderPatchBroadcastPayload) => void;
  onRosterPatchBroadcast: (payload: RosterPatchBroadcastPayload) => void;
  onMasterChangedBroadcast: (payload: MasterChangedBroadcastPayload) => void;
}

export interface KawalSyncBusHandle {
  channel: RealtimeChannel;
  sendOrderPatch: (payload: OrderPatchBroadcastPayload) => void;
  sendRosterPatch: (payload: RosterPatchBroadcastPayload) => void;
  sendMasterChanged: (payload: MasterChangedBroadcastPayload) => void;
}

/**
 * Satu channel sinkronisasi ringan:
 * - Hanya mendengarkan postgres_changes pada sync_metadata (1 pesan per upload Python)
 *   dan dispatch_tickets (tabel transaksi kecil untuk notifikasi lonceng & status HD/eskalasi real-time)
 * - Perubahan manual order, order_tim_history, roster, dan master disebarkan lewat Broadcast
 *   agar browser lain langsung patch in-memory dengan 0 query ulang & 0 WAL Realtime storm.
 */
export function subscribeKawalSyncBus(handlers: KawalSyncBusHandlers): KawalSyncBusHandle {
  let subscribed = false;

  const channel = sbClient
    .channel('kawal-sync-bus', {
      config: { broadcast: { self: false } },
    })
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'sync_metadata' },
      (payload) => {
        const rec = (payload.new || payload.old || {}) as { source?: string };
        handlers.onSyncMetadataChanged(rec.source);
      },
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'dispatch_tickets' },
      (payload) => {
        if (!handlers.onDispatchTicketChanged) return;
        const ev = String(payload.eventType || '').toUpperCase() as 'INSERT' | 'UPDATE' | 'DELETE';
        const rec = (ev === 'DELETE' ? payload.old : payload.new) as DispatchTicketRecord | null;
        if (rec && rec.id) {
          handlers.onDispatchTicketChanged(ev, rec);
        }
      },
    )
    .on('broadcast', { event: 'order-patch' }, ({ payload }) => {
      if (payload && typeof payload === 'object') {
        handlers.onOrderPatchBroadcast(payload as OrderPatchBroadcastPayload);
      }
    })
    .on('broadcast', { event: 'roster-patch' }, ({ payload }) => {
      if (payload && typeof payload === 'object') {
        handlers.onRosterPatchBroadcast(payload as RosterPatchBroadcastPayload);
      }
    })
    .on('broadcast', { event: 'master-changed' }, ({ payload }) => {
      if (payload && typeof payload === 'object') {
        handlers.onMasterChangedBroadcast(payload as MasterChangedBroadcastPayload);
      }
    })
    .subscribe((status) => {
      subscribed = status === 'SUBSCRIBED';
    });

  const safeSend = (event: string, payload: unknown) => {
    if (!subscribed) return;
    void channel.send({ type: 'broadcast', event, payload }).catch(() => {
      // Abaikan gangguan jaringan sementara
    });
  };

  return {
    channel,
    sendOrderPatch: (payload) => safeSend('order-patch', payload),
    sendRosterPatch: (payload) => safeSend('roster-patch', payload),
    sendMasterChanged: (payload) => safeSend('master-changed', payload),
  };
}

/**
 * Langganan live log chat khusus 1 tiket saat Drawer Detail sedang dibuka
 * (langsung menangkap balasan teknisi dari Group Telegram via Webhook).
 */
export function subscribeTicketLogsRealtime(
  ticketId: string,
  onNewLog: (log: TicketLogRecord) => void,
): RealtimeChannel {
  return sbClient
    .channel(`kawal-ticket-logs-${ticketId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'ticket_logs',
        filter: `ticket_id=eq.${ticketId}`,
      },
      (payload) => {
        const rec = payload.new as TicketLogRecord | null;
        if (rec && rec.id) onNewLog(rec);
      },
    )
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
    const roleOrder: Record<string, number> = {
      admin: 1,
      service_area: 2,
      helpdesk: 3,
      oc3: 4,
      tif: 5,
      tsel: 6,
      teknisi: 7,
      viewer: 8,
    };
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
