import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import {
  fetchAnalyticsExtras,
  fetchDeltaOrdersSince,
  fetchInitialDashboardBundle,
  fetchMasterTeamsOnly,
  fetchMasterTeknisiOnly,
  fetchRemainingOrdersOutsideWorkzones,
  fetchRosterHistoryAll,
  fetchSingleOrderDetail,
  fetchTimHistoryAll,
} from 'src/services/supabase/dashboard.service';
import {
  fetchActiveDispatchTickets,
  markTicketReadForRole,
  syncSystemPsForTicket,
} from 'src/services/supabase/dispatch.service';
import {
  removeRealtimeChannel,
  subscribeKawalSyncBus,
  subscribeOnlinePresence,
  type KawalSyncBusHandle,
  type MasterChangeScope,
} from 'src/services/supabase/realtime.service';
import { resolveLastSourceDates } from 'src/lib/kpi-logic';
import { getSystemStatusInfo, getTodayYMD } from 'src/lib/kawal-logic';
import { buildMasterLookups, type MasterLookups } from 'src/lib/team-helpers';
import type {
  DispatchTicketRecord,
  KpiFfgncRow,
  KpiFfgRow,
  OnlineUser,
  OrderRecord,
  OrderTimHistoryRecord,
  RosterRecord,
  TeamMemberRecord,
  TeamRecord,
  TechnicianRecord,
  UserRole,
} from 'src/types/kawal';

interface KawalDataContextValue {
  orders: OrderRecord[];
  teknisi: TechnicianRecord[];
  teams: TeamRecord[];
  teamMembers: TeamMemberRecord[];
  todayRoster: RosterRecord[];
  rosterHistory: RosterRecord[];
  timHistory: OrderTimHistoryRecord[];
  dispatchTickets: DispatchTicketRecord[];
  ticketsBySc: Map<string, DispatchTicketRecord>;
  unreadTickets: DispatchTicketRecord[];
  unreadTicketScSet: Set<string>;
  hdPendingCount: number;
  eskalasiPendingCount: number;
  lookups: MasterLookups;
  syncMeta: Record<string, string | null>;
  ffgRows: KpiFfgRow[];
  ffgncRows: KpiFfgncRow[];
  lastSourceDates: { BIMA: string | null; KPRO: string | null; XPRO: string | null };
  onlineUsers: OnlineUser[];
  isLoadingData: boolean;
  isLoadingAnalytics: boolean;
  isLoadingTimHistory: boolean;
  dataError: string | null;
  reloadDashboard: (silent?: boolean) => Promise<void>;
  runDeltaSync: () => Promise<void>;
  refreshTickets: () => Promise<void>;
  upsertLocalTicket: (ticket: DispatchTicketRecord) => void;
  markTicketRead: (ticketId: string) => Promise<void>;
  reloadMasterData: (scope: MasterChangeScope, broadcast?: boolean) => Promise<void>;
  ensureTimHistoryLoaded: () => Promise<void>;
  ensureRosterHistoryLoaded: () => Promise<void>;
  ensureAnalyticsLoaded: () => Promise<void>;
  loadOrderDetailOnDemand: (scNormalized: string) => Promise<void>;
  markLocalWrite: () => void;
  patchLocalOrder: (
    scNormalized: string,
    nextOrder: OrderRecord,
    historyEntry?: OrderTimHistoryRecord | null,
    broadcast?: boolean,
  ) => void;
  upsertLocalRosterForDate: (dateStr: string, rows: RosterRecord[], broadcast?: boolean) => void;
}

const KawalDataContext = createContext<KawalDataContextValue | undefined>(undefined);

function mergeOrderHistoryRows(
  prev: OrderTimHistoryRecord[],
  incoming: OrderTimHistoryRecord[],
  replaceSc?: string,
): OrderTimHistoryRecord[] {
  const base = replaceSc ? prev.filter((x) => x.sc_normalized !== replaceSc) : [...prev];
  const keyIndex = new Map<string, number>();
  base.forEach((item, idx) => {
    keyIndex.set(`${item.sc_normalized}::${String(item.tanggal || '').slice(0, 10)}`, idx);
  });
  incoming.forEach((row) => {
    if (!row?.sc_normalized || !row?.tanggal) return;
    const tgl = String(row.tanggal).slice(0, 10);
    const key = `${row.sc_normalized}::${tgl}`;
    const clean: OrderTimHistoryRecord = { ...row, tanggal: tgl };
    const idx = keyIndex.get(key);
    if (idx !== undefined) {
      base[idx] = { ...base[idx], ...clean };
    } else {
      keyIndex.set(key, base.length);
      base.push(clean);
    }
  });
  return base;
}

function sortTicketsDesc(list: DispatchTicketRecord[]): DispatchTicketRecord[] {
  return [...list].sort((a, b) =>
    String(b.last_activity_at || b.updated_at || b.created_at || '').localeCompare(
      String(a.last_activity_at || a.updated_at || a.created_at || ''),
    ),
  );
}

function isTicketAlertForUser(
  t: DispatchTicketRecord,
  role: UserRole,
  userSa: string | null,
  scopedTimId: string | null,
): boolean {
  if (role === 'viewer') return false;
  const unread = Array.isArray(t.unread_for_roles) ? t.unread_for_roles : [];

  if (role === 'helpdesk') {
    if (t.workflow_stage === 'REQ_AKTIVASI') return true;
    return unread.includes('helpdesk');
  }
  if (role === 'admin') {
    if (t.workflow_stage === 'REQ_AKTIVASI' || t.workflow_stage === 'KENDALA_REVIEW_SA') {
      return true;
    }
    return unread.includes('admin');
  }
  if (role === 'service_area') {
    if (userSa && t.service_area !== userSa) return false;
    if (t.workflow_stage === 'KENDALA_REVIEW_SA' || t.workflow_stage === 'RETURNED_TO_SA') {
      return true;
    }
    return unread.includes('service_area');
  }
  if (role === 'oc3' || role === 'tif') {
    if (t.workflow_stage === 'ESCALATED_OC3_TIF') return true;
    return unread.includes(role);
  }
  if (role === 'tsel') {
    if (
      t.workflow_stage === 'ESCALATED_TSEL_CUST_IZIN' ||
      t.workflow_stage === 'ESCALATED_TSEL_JT' ||
      t.workflow_stage === 'ESCALATED_TSEL_CANCEL'
    ) {
      return true;
    }
    return unread.includes('tsel');
  }
  if (role === 'teknisi') {
    if (userSa && t.service_area !== userSa) return false;
    if (scopedTimId && t.tim_id && String(t.tim_id) !== scopedTimId) return false;
    if (t.workflow_stage === 'RETURNED_TO_TECH') return true;
    return unread.includes('teknisi');
  }
  return false;
}

export function KawalDataProvider({ children }: { children: React.ReactNode }) {
  const { session, profile, mustChangePassword } = useAuth();

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [teknisi, setTeknisi] = useState<TechnicianRecord[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMemberRecord[]>([]);
  const [todayRoster, setTodayRoster] = useState<RosterRecord[]>([]);
  const [rosterHistory, setRosterHistory] = useState<RosterRecord[]>([]);
  const [timHistory, setTimHistory] = useState<OrderTimHistoryRecord[]>([]);
  const [dispatchTickets, setDispatchTickets] = useState<DispatchTicketRecord[]>([]);
  const [syncMeta, setSyncMeta] = useState<Record<string, string | null>>({});
  const [ffgRows, setFfgRows] = useState<KpiFfgRow[]>([]);
  const [ffgncRows, setFfgncRows] = useState<KpiFfgncRow[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isLoadingAnalytics, setIsLoadingAnalytics] = useState(false);
  const [isLoadingTimHistory, setIsLoadingTimHistory] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const clientTabIdRef = useRef(`tab_${Math.random().toString(36).slice(2, 10)}`);
  const syncBusRef = useRef<KawalSyncBusHandle | null>(null);
  const isLoadingRef = useRef(false);
  const isDeltaSyncingRef = useRef(false);
  const lastSyncedAtRef = useRef<string | null>(null);
  const pendingDeltaRef = useRef(false);
  const pendingFfgRefreshRef = useRef(false);

  // Scope & lazy-load tracking refs
  const scopedWorkzonesRef = useRef<string[] | null>(null);
  const scopedTimIdRef = useRef<string | null>(null);
  const scopedTimNamaRef = useRef<string | null>(null);
  const scopedTeknisiIdRef = useRef<string | null>(null);
  const ordersExpandedAllRef = useRef(false);
  const timHistoryLoadedRef = useRef(false);
  const timHistoryLoadingRef = useRef(false);
  const rosterHistoryLoadedRef = useRef(false);
  const rosterHistoryLoadingRef = useRef(false);
  const analyticsLoadedRef = useRef(false);
  const analyticsLoadingRef = useRef(false);
  const loadedDetailScsRef = useRef<Set<string>>(new Set());
  const autoPsTriggeredRef = useRef<Set<string>>(new Set());

  const sessionUserId = session?.user?.id || '';
  const sessionEmail = session?.user?.email || '';
  const profileName = profile?.full_name || '';
  const profileRole = profile?.role || 'viewer';
  const profileSa = profile?.service_area || null;
  const profileTekId = profile?.teknisi_id || null;

  const markLocalWrite = useCallback(() => {
    // Kompatibilitas pemanggil lama; broadcast membawa senderId
  }, []);

  const upsertLocalTicket = useCallback((ticket: DispatchTicketRecord) => {
    if (!ticket?.id) return;
    setDispatchTickets((prev) => {
      const idx = prev.findIndex((x) => x.id === ticket.id);
      const next = idx === -1 ? [ticket, ...prev] : prev.map((x) => (x.id === ticket.id ? { ...x, ...ticket } : x));
      return sortTicketsDesc(next);
    });
  }, []);

  const refreshTickets = useCallback(async () => {
    if (!sessionUserId || mustChangePassword) return;
    try {
      const saScope =
        profileRole === 'service_area' || profileRole === 'teknisi' ? profileSa : null;
      const rows = await fetchActiveDispatchTickets({ serviceArea: saScope, limit: 300 });
      setDispatchTickets(sortTicketsDesc(rows));
    } catch {
      // Abaikan gangguan jaringan sementara
    }
  }, [sessionUserId, mustChangePassword, profileRole, profileSa]);

  const markTicketRead = useCallback(
    async (ticketId: string) => {
      if (!ticketId || !sessionUserId) return;
      const target = dispatchTickets.find((t) => t.id === ticketId);
      if (!target) return;
      const curUnread = Array.isArray(target.unread_for_roles) ? target.unread_for_roles : [];
      if (!curUnread.includes(profileRole)) return;

      const nextUnread = curUnread.filter((r) => r !== profileRole);
      setDispatchTickets((prev) =>
        prev.map((t) => (t.id === ticketId ? { ...t, unread_for_roles: nextUnread } : t)),
      );
      try {
        await markTicketReadForRole(ticketId, profileRole, curUnread);
      } catch {
        // non-blocking
      }
    },
    [dispatchTickets, profileRole, sessionUserId],
  );

  const applyLocalOrderPatch = useCallback(
    (
      scNormalized: string,
      nextOrder: OrderRecord,
      historyEntry?: OrderTimHistoryRecord | null,
    ) => {
      setOrders((prev) => {
        const idx = prev.findIndex((o) => o.sc_normalized === scNormalized);
        if (idx === -1) return prev;
        const next = [...prev];
        next[idx] = {
          ...prev[idx],
          ...nextOrder,
          workorders: nextOrder.workorders || prev[idx].workorders,
        };
        return next;
      });

      if (historyEntry && historyEntry.tanggal) {
        const sc = String(historyEntry.sc_normalized);
        const tgl = String(historyEntry.tanggal).slice(0, 10);
        setTimHistory((prev) => {
          const next = [...prev];
          const idx = next.findIndex(
            (x) => String(x.sc_normalized) === sc && String(x.tanggal || '').slice(0, 10) === tgl,
          );
          if (historyEntry.unassign) {
            if (idx !== -1) next.splice(idx, 1);
          } else {
            const clean: OrderTimHistoryRecord = {
              tanggal: tgl,
              sc_normalized: sc,
              tim_id: historyEntry.tim_id || null,
              tim_nama: historyEntry.tim_nama || null,
              teknisi_id: historyEntry.teknisi_id || null,
              teknisi_nama: historyEntry.teknisi_nama || null,
              status_snapshot: historyEntry.status_snapshot || 'OPEN',
              kendala_sub: historyEntry.kendala_sub || null,
              keterangan: historyEntry.keterangan || null,
              updated_at: new Date().toISOString(),
            };
            if (idx !== -1) next[idx] = { ...next[idx], ...clean };
            else next.push(clean);
          }
          return next;
        });
      }
    },
    [],
  );

  const patchLocalOrder = useCallback(
    (
      scNormalized: string,
      nextOrder: OrderRecord,
      historyEntry?: OrderTimHistoryRecord | null,
      broadcast = false,
    ) => {
      applyLocalOrderPatch(scNormalized, nextOrder, historyEntry);
      if (broadcast && syncBusRef.current) {
        syncBusRef.current.sendOrderPatch({
          senderId: clientTabIdRef.current,
          scNormalized,
          order: nextOrder,
          historyEntry: historyEntry ?? null,
        });
      }
    },
    [applyLocalOrderPatch],
  );

  const applyLocalRosterPatch = useCallback((dateStr: string, rows: RosterRecord[]) => {
    if (!dateStr) return;
    const tgl = String(dateStr).slice(0, 10);
    const normalized = rows
      .filter((r) => Boolean(r?.teknisi_id))
      .map((r) => ({ ...r, tanggal: tgl }));

    setRosterHistory((prev) => [
      ...prev.filter((r) => String(r.tanggal || '').slice(0, 10) !== tgl),
      ...normalized,
    ]);
    if (tgl === getTodayYMD()) {
      setTodayRoster(normalized);
    }
  }, []);

  const upsertLocalRosterForDate = useCallback(
    (dateStr: string, rows: RosterRecord[], broadcast = false) => {
      applyLocalRosterPatch(dateStr, rows);
      if (broadcast && syncBusRef.current) {
        syncBusRef.current.sendRosterPatch({
          senderId: clientTabIdRef.current,
          dateStr,
          rows,
        });
      }
    },
    [applyLocalRosterPatch],
  );

  const reloadMasterData = useCallback(
    async (scope: MasterChangeScope, broadcast = false) => {
      if (!sessionUserId || mustChangePassword) return;
      try {
        if (scope === 'teknisi') {
          const list = await fetchMasterTeknisiOnly();
          setTeknisi(list);
        } else if (scope === 'teams') {
          const { teams: nextTeams, teamMembers: nextMembers } = await fetchMasterTeamsOnly();
          setTeams(nextTeams);
          setTeamMembers(nextMembers);
        } else if (scope === 'ffg') {
          const extras = await fetchAnalyticsExtras();
          setSyncMeta(extras.syncMeta);
          setFfgRows(extras.ffgRows);
          setFfgncRows(extras.ffgncRows);
          analyticsLoadedRef.current = true;
        }
        if (broadcast && syncBusRef.current) {
          syncBusRef.current.sendMasterChanged({
            senderId: clientTabIdRef.current,
            scope,
          });
        }
      } catch {
        // biarkan state lama tetap tampil jika jaringan terputus
      }
    },
    [sessionUserId, mustChangePassword],
  );

  const runDeltaSync = useCallback(async () => {
    if (!sessionUserId || mustChangePassword || isLoadingRef.current || isDeltaSyncingRef.current) {
      return;
    }
    if (!lastSyncedAtRef.current) return;

    isDeltaSyncingRef.current = true;
    pendingDeltaRef.current = false;
    try {
      const { changedOrders, syncMeta: nextMeta, syncedAt } = await fetchDeltaOrdersSince({
        sinceIso: lastSyncedAtRef.current,
        workzones: ordersExpandedAllRef.current ? null : scopedWorkzonesRef.current,
        timId: ordersExpandedAllRef.current ? null : scopedTimIdRef.current,
        timNama: ordersExpandedAllRef.current ? null : scopedTimNamaRef.current,
        teknisiId: ordersExpandedAllRef.current ? null : scopedTeknisiIdRef.current,
      });

      lastSyncedAtRef.current = syncedAt;
      setSyncMeta(nextMeta);

      if (changedOrders.length > 0) {
        setOrders((prev) => {
          const map = new Map(prev.map((o) => [o.sc_normalized, o]));
          changedOrders.forEach((fresh) => {
            const existing = map.get(fresh.sc_normalized);
            map.set(fresh.sc_normalized, {
              ...fresh,
              engineer_memo_full: fresh.engineer_memo_full ?? existing?.engineer_memo_full ?? null,
              xpro_memo: fresh.xpro_memo ?? existing?.xpro_memo ?? null,
              xpro_comment: fresh.xpro_comment ?? existing?.xpro_comment ?? null,
            });
          });
          return Array.from(map.values()).sort((a, b) =>
            String(b.date_created || '').localeCompare(String(a.date_created || '')),
          );
        });
      }

      if (pendingFfgRefreshRef.current && analyticsLoadedRef.current) {
        pendingFfgRefreshRef.current = false;
        const extras = await fetchAnalyticsExtras();
        setFfgRows(extras.ffgRows);
        setFfgncRows(extras.ffgncRows);
      }
    } catch {
      // Abaikan gangguan jaringan sementara saat silent delta sync
    } finally {
      isDeltaSyncingRef.current = false;
    }
  }, [sessionUserId, mustChangePassword]);

  const loadInitial = useCallback(
    async (silent = false) => {
      if (!session || mustChangePassword || isLoadingRef.current) return;
      isLoadingRef.current = true;
      if (!silent) {
        setIsLoadingData(true);
        setDataError(null);
      }
      try {
        const saScope =
          profile?.role === 'service_area' || profile?.role === 'teknisi'
            ? profile?.service_area || null
            : null;

        const [bundle, ticketRows] = await Promise.all([
          fetchInitialDashboardBundle(session, profile),
          fetchActiveDispatchTickets({ serviceArea: saScope, limit: 300 }).catch(
            () => [] as DispatchTicketRecord[],
          ),
        ]);

        scopedWorkzonesRef.current = bundle.scopedWorkzones;
        scopedTimIdRef.current = bundle.scopedTimId;
        scopedTimNamaRef.current = bundle.scopedTimNama;
        scopedTeknisiIdRef.current = bundle.scopedTeknisiId;
        ordersExpandedAllRef.current = !bundle.isScopedOrders;
        lastSyncedAtRef.current = bundle.syncedAt;
        loadedDetailScsRef.current = new Set();

        setOrders(bundle.orders);
        setTeknisi(bundle.teknisi);
        setTeams(bundle.teams);
        setTeamMembers(bundle.teamMembers);
        setTodayRoster(bundle.todayRoster);
        if (!rosterHistoryLoadedRef.current) {
          setRosterHistory(bundle.todayRoster);
        }
        setSyncMeta(bundle.syncMeta);
        setDispatchTickets(sortTicketsDesc(ticketRows));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memuat data Supabase.';
        if (!silent) setDataError(msg);
      } finally {
        isLoadingRef.current = false;
        if (!silent) setIsLoadingData(false);
      }
    },
    [session, profile, mustChangePassword],
  );

  const reloadDashboard = useCallback(
    async (silent = false) => {
      if (silent && lastSyncedAtRef.current) {
        await runDeltaSync();
        return;
      }
      await loadInitial(silent);
    },
    [loadInitial, runDeltaSync],
  );

  const ensureTimHistoryLoaded = useCallback(async () => {
    if (!sessionUserId || mustChangePassword) return;
    if (timHistoryLoadedRef.current || timHistoryLoadingRef.current) return;
    timHistoryLoadingRef.current = true;
    setIsLoadingTimHistory(true);
    try {
      const rows = await fetchTimHistoryAll(90);
      setTimHistory((prev) => mergeOrderHistoryRows(prev, rows));
      timHistoryLoadedRef.current = true;
    } catch {
      // Abaikan error sementara
    } finally {
      timHistoryLoadingRef.current = false;
      setIsLoadingTimHistory(false);
    }
  }, [sessionUserId, mustChangePassword]);

  const ensureRosterHistoryLoaded = useCallback(async () => {
    if (!sessionUserId || mustChangePassword) return;
    if (rosterHistoryLoadedRef.current || rosterHistoryLoadingRef.current) return;
    rosterHistoryLoadingRef.current = true;
    try {
      const rows = await fetchRosterHistoryAll(180);
      setRosterHistory(rows);
      const todayStr = getTodayYMD();
      setTodayRoster(rows.filter((r) => String(r.tanggal || '').slice(0, 10) === todayStr));
      rosterHistoryLoadedRef.current = true;
    } catch {
      // Abaikan error sementara
    } finally {
      rosterHistoryLoadingRef.current = false;
    }
  }, [sessionUserId, mustChangePassword]);

  const ensureAnalyticsLoaded = useCallback(async () => {
    if (!sessionUserId || mustChangePassword) return;
    if (analyticsLoadedRef.current && ordersExpandedAllRef.current) return;
    if (analyticsLoadingRef.current) return;

    analyticsLoadingRef.current = true;
    setIsLoadingAnalytics(true);
    try {
      const tasks: Promise<void>[] = [];

      if (!analyticsLoadedRef.current) {
        tasks.push(
          fetchAnalyticsExtras().then((extras) => {
            setSyncMeta(extras.syncMeta);
            setFfgRows(extras.ffgRows);
            setFfgncRows(extras.ffgncRows);
            analyticsLoadedRef.current = true;
          }),
        );
      }

      if (!ordersExpandedAllRef.current && scopedWorkzonesRef.current?.length) {
        const loadedStos = scopedWorkzonesRef.current;
        tasks.push(
          fetchRemainingOrdersOutsideWorkzones(loadedStos).then((restOrders) => {
            ordersExpandedAllRef.current = true;
            if (restOrders.length > 0) {
              setOrders((prev) => {
                const map = new Map(prev.map((o) => [o.sc_normalized, o]));
                restOrders.forEach((o) => {
                  if (!map.has(o.sc_normalized)) map.set(o.sc_normalized, o);
                });
                return Array.from(map.values()).sort((a, b) =>
                  String(b.date_created || '').localeCompare(String(a.date_created || '')),
                );
              });
            }
          }),
        );
      }

      await Promise.all(tasks);
    } catch {
      // Abaikan error sementara
    } finally {
      analyticsLoadingRef.current = false;
      setIsLoadingAnalytics(false);
    }
  }, [sessionUserId, mustChangePassword]);

  const loadOrderDetailOnDemand = useCallback(
    async (scNormalized: string) => {
      if (!scNormalized || !sessionUserId || mustChangePassword) return;
      if (loadedDetailScsRef.current.has(scNormalized)) return;
      const needHistory = !timHistoryLoadedRef.current;
      loadedDetailScsRef.current.add(scNormalized);

      try {
        const { memoPatch, historyRows } = await fetchSingleOrderDetail(scNormalized, needHistory);

        if (memoPatch) {
          setOrders((prev) =>
            prev.map((o) => (o.sc_normalized === scNormalized ? { ...o, ...memoPatch } : o)),
          );
        }
        if (historyRows) {
          setTimHistory((prev) => mergeOrderHistoryRows(prev, historyRows, scNormalized));
        }
      } catch {
        loadedDetailScsRef.current.delete(scNormalized);
      }
    },
    [sessionUserId, mustChangePassword],
  );

  // Initial Load + Single Lightweight Sync Bus + Visibility-Aware Delta Sync + Live Tickets
  useEffect(() => {
    if (!sessionUserId || mustChangePassword) {
      setOrders([]);
      setTeknisi([]);
      setTeams([]);
      setTeamMembers([]);
      setTodayRoster([]);
      setRosterHistory([]);
      setTimHistory([]);
      setDispatchTickets([]);
      setFfgRows([]);
      setFfgncRows([]);
      setOnlineUsers([]);
      lastSyncedAtRef.current = null;
      scopedWorkzonesRef.current = null;
      scopedTimIdRef.current = null;
      scopedTimNamaRef.current = null;
      scopedTeknisiIdRef.current = null;
      ordersExpandedAllRef.current = false;
      timHistoryLoadedRef.current = false;
      rosterHistoryLoadedRef.current = false;
      analyticsLoadedRef.current = false;
      loadedDetailScsRef.current = new Set();
      autoPsTriggeredRef.current = new Set();
      return;
    }

    if (!profile) return;

    void loadInitial(false);

    let deltaTimer: number | null = null;
    const scheduleDelta = (source?: string) => {
      if (source === 'FFG' || source === 'FFGNC') {
        pendingFfgRefreshRef.current = true;
      }
      if (document.visibilityState === 'hidden') {
        pendingDeltaRef.current = true;
        return;
      }
      if (deltaTimer) window.clearTimeout(deltaTimer);
      deltaTimer = window.setTimeout(() => {
        void runDeltaSync();
      }, 1200);
    };

    const bus = subscribeKawalSyncBus({
      onSyncMetadataChanged: (source) => {
        scheduleDelta(source);
      },
      onDispatchTicketChanged: (eventType, record) => {
        if (
          (profileRole === 'service_area' || profileRole === 'teknisi') &&
          profileSa &&
          record.service_area !== profileSa
        ) {
          return;
        }
        setDispatchTickets((prev) => {
          if (eventType === 'DELETE') {
            return prev.filter((x) => x.id !== record.id);
          }
          const idx = prev.findIndex((x) => x.id === record.id);
          const next =
            idx === -1
              ? [record, ...prev]
              : prev.map((x) => (x.id === record.id ? { ...x, ...record } : x));
          return sortTicketsDesc(next);
        });
      },
      onOrderPatchBroadcast: (payload) => {
        if (payload.senderId === clientTabIdRef.current) return;
        applyLocalOrderPatch(payload.scNormalized, payload.order, payload.historyEntry);
      },
      onRosterPatchBroadcast: (payload) => {
        if (payload.senderId === clientTabIdRef.current) return;
        applyLocalRosterPatch(payload.dateStr, payload.rows);
      },
      onMasterChangedBroadcast: (payload) => {
        if (payload.senderId === clientTabIdRef.current) return;
        if (payload.scope === 'ffg' && !analyticsLoadedRef.current) return;
        void reloadMasterData(payload.scope, false);
      },
    });
    syncBusRef.current = bus;

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && pendingDeltaRef.current) {
        void runDeltaSync();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      if (deltaTimer) window.clearTimeout(deltaTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      syncBusRef.current = null;
      void removeRealtimeChannel(bus.channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionUserId, profileRole, profileSa, profileTekId, mustChangePassword]);

  // Auto-Notif PS First-Wins: jika update BIMA/KPRO/XPRO lebih dulu mengubah order menjadi PS
  // sementara tiket masih REQ_AKTIVASI / HD_IN_PROGRESS & belum ps_notified_at, kirim reply Telegram otomatis 1x.
  useEffect(() => {
    if (!sessionUserId || mustChangePassword) return;
    if (profileRole !== 'admin' && profileRole !== 'helpdesk') return;
    if (orders.length === 0 || dispatchTickets.length === 0) return;

    const orderBySc = new Map(orders.map((o) => [o.sc_normalized, o]));
    const candidates = dispatchTickets.filter(
      (tk) =>
        (tk.workflow_stage === 'REQ_AKTIVASI' || tk.workflow_stage === 'HD_IN_PROGRESS') &&
        !tk.ps_notified_at &&
        !autoPsTriggeredRef.current.has(tk.id),
    );
    if (candidates.length === 0) return;

    candidates.forEach((tk) => {
      const ord = orderBySc.get(tk.sc_normalized);
      if (!ord) return;
      const sysInfo = getSystemStatusInfo(ord);
      if (
        sysInfo.status === 'PS' &&
        (sysInfo.source === 'BIMA' || sysInfo.source === 'KPRO' || sysInfo.source === 'XPRO')
      ) {
        autoPsTriggeredRef.current.add(tk.id);
        void syncSystemPsForTicket(tk.id, sysInfo.source)
          .then(() => {
            upsertLocalTicket({
              ...tk,
              workflow_stage: 'PS_COMPLETED',
              ps_source: sysInfo.source as 'BIMA' | 'KPRO' | 'XPRO',
              ps_notified_at: new Date().toISOString(),
              unread_for_roles: [],
            });
          })
          .catch(() => {
            autoPsTriggeredRef.current.delete(tk.id);
          });
      }
    });
  }, [orders, dispatchTickets, profileRole, sessionUserId, mustChangePassword, upsertLocalTicket]);

  // Online Presence
  useEffect(() => {
    if (!sessionUserId || !profileName || mustChangePassword) {
      setOnlineUsers([]);
      return;
    }

    const selfPayload: OnlineUser = {
      id: sessionUserId,
      email: sessionEmail,
      full_name: profileName || sessionEmail.split('@')[0] || 'User',
      role: profileRole,
      service_area: profileRole === 'service_area' || profileRole === 'teknisi' ? profileSa : null,
      online_at: new Date().toISOString(),
    };

    const { channel } = subscribeOnlinePresence(selfPayload, setOnlineUsers);

    return () => {
      void channel.untrack().catch(() => {});
      void removeRealtimeChannel(channel);
    };
  }, [sessionUserId, sessionEmail, profileName, profileRole, profileSa, mustChangePassword]);

  const lookups = useMemo(
    () => buildMasterLookups(teams, teknisi, teamMembers, todayRoster, timHistory),
    [teams, teknisi, teamMembers, todayRoster, timHistory],
  );

  const ticketsBySc = useMemo(() => {
    const map = new Map<string, DispatchTicketRecord>();
    dispatchTickets.forEach((tk) => {
      if (tk.sc_normalized && !map.has(tk.sc_normalized)) {
        map.set(tk.sc_normalized, tk);
      }
    });
    return map;
  }, [dispatchTickets]);

  const unreadTickets = useMemo(() => {
    const scTimId = scopedTimIdRef.current;
    return dispatchTickets.filter((t) =>
      isTicketAlertForUser(t, profileRole, profileSa, scTimId),
    );
  }, [dispatchTickets, profileRole, profileSa]);

  const unreadTicketScSet = useMemo(
    () => new Set(unreadTickets.map((t) => t.sc_normalized)),
    [unreadTickets],
  );

  const hdPendingCount = useMemo(
    () =>
      dispatchTickets.filter(
        (t) =>
          t.workflow_stage === 'REQ_AKTIVASI' ||
          (t.workflow_stage === 'HD_IN_PROGRESS' &&
            Array.isArray(t.unread_for_roles) &&
            t.unread_for_roles.includes('helpdesk')),
      ).length,
    [dispatchTickets],
  );

  const eskalasiPendingCount = useMemo(
    () =>
      dispatchTickets.filter((t) => {
        if (profileRole === 'service_area') {
          if (profileSa && t.service_area !== profileSa) return false;
          return t.workflow_stage === 'KENDALA_REVIEW_SA' || t.workflow_stage === 'RETURNED_TO_SA';
        }
        if (profileRole === 'oc3' || profileRole === 'tif') {
          return t.workflow_stage === 'ESCALATED_OC3_TIF';
        }
        if (profileRole === 'tsel') {
          return (
            t.workflow_stage === 'ESCALATED_TSEL_CUST_IZIN' ||
            t.workflow_stage === 'ESCALATED_TSEL_JT' ||
            t.workflow_stage === 'ESCALATED_TSEL_CANCEL'
          );
        }
        if (profileRole === 'admin') {
          return (
            t.workflow_stage === 'KENDALA_REVIEW_SA' ||
            t.workflow_stage === 'ESCALATED_OC3_TIF' ||
            t.workflow_stage === 'ESCALATED_TSEL_CUST_IZIN' ||
            t.workflow_stage === 'ESCALATED_TSEL_JT' ||
            t.workflow_stage === 'ESCALATED_TSEL_CANCEL' ||
            t.workflow_stage === 'RETURNED_TO_SA'
          );
        }
        return false;
      }).length,
    [dispatchTickets, profileRole, profileSa],
  );

  const lastSourceDates = useMemo(
    () => resolveLastSourceDates(orders, syncMeta),
    [orders, syncMeta],
  );

  return (
    <KawalDataContext.Provider
      value={{
        orders,
        teknisi,
        teams,
        teamMembers,
        todayRoster,
        rosterHistory,
        timHistory,
        dispatchTickets,
        ticketsBySc,
        unreadTickets,
        unreadTicketScSet,
        hdPendingCount,
        eskalasiPendingCount,
        lookups,
        syncMeta,
        ffgRows,
        ffgncRows,
        lastSourceDates,
        onlineUsers,
        isLoadingData,
        isLoadingAnalytics,
        isLoadingTimHistory,
        dataError,
        reloadDashboard,
        runDeltaSync,
        refreshTickets,
        upsertLocalTicket,
        markTicketRead,
        reloadMasterData,
        ensureTimHistoryLoaded,
        ensureRosterHistoryLoaded,
        ensureAnalyticsLoaded,
        loadOrderDetailOnDemand,
        markLocalWrite,
        patchLocalOrder,
        upsertLocalRosterForDate,
      }}
    >
      {children}
    </KawalDataContext.Provider>
  );
}

export function useKawalData() {
  const ctx = useContext(KawalDataContext);
  if (!ctx) throw new Error('useKawalData must be used within KawalDataProvider');
  return ctx;
}
