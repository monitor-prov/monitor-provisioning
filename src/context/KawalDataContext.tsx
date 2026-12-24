import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useAuth } from './AuthContext';
import {
  fetchAnalyticsExtras,
  fetchDashboardBundle,
} from 'src/services/supabase/dashboard.service';
import {
  removeRealtimeChannel,
  subscribeDashboardRealtime,
  subscribeOnlinePresence,
} from 'src/services/supabase/realtime.service';
import { resolveLastSourceDates } from 'src/lib/kpi-logic';
import { getTodayYMD } from 'src/lib/kawal-logic';
import { buildMasterLookups, type MasterLookups } from 'src/lib/team-helpers';
import type {
  KpiFfgncRow,
  KpiFfgRow,
  OnlineUser,
  OrderRecord,
  OrderTimHistoryRecord,
  RosterRecord,
  TeamMemberRecord,
  TeamRecord,
  TechnicianRecord,
} from 'src/types/kawal';

interface KawalDataContextValue {
  orders: OrderRecord[];
  teknisi: TechnicianRecord[];
  teams: TeamRecord[];
  teamMembers: TeamMemberRecord[];
  todayRoster: RosterRecord[];
  rosterHistory: RosterRecord[];
  timHistory: OrderTimHistoryRecord[];
  lookups: MasterLookups;
  syncMeta: Record<string, string | null>;
  ffgRows: KpiFfgRow[];
  ffgncRows: KpiFfgncRow[];
  lastSourceDates: { BIMA: string | null; KPRO: string | null; XPRO: string | null };
  onlineUsers: OnlineUser[];
  isLoadingData: boolean;
  dataError: string | null;
  reloadDashboard: (silent?: boolean) => Promise<void>;
  markLocalWrite: () => void;
  patchLocalOrder: (
    scNormalized: string,
    nextOrder: OrderRecord,
    historyEntry?: OrderTimHistoryRecord | null,
  ) => void;
  upsertLocalRosterForDate: (dateStr: string, rows: RosterRecord[]) => void;
}

const KawalDataContext = createContext<KawalDataContextValue | undefined>(undefined);

export function KawalDataProvider({ children }: { children: React.ReactNode }) {
  const { session, profile, mustChangePassword } = useAuth();

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [teknisi, setTeknisi] = useState<TechnicianRecord[]>([]);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMemberRecord[]>([]);
  const [todayRoster, setTodayRoster] = useState<RosterRecord[]>([]);
  const [rosterHistory, setRosterHistory] = useState<RosterRecord[]>([]);
  const [timHistory, setTimHistory] = useState<OrderTimHistoryRecord[]>([]);
  const [syncMeta, setSyncMeta] = useState<Record<string, string | null>>({});
  const [ffgRows, setFfgRows] = useState<KpiFfgRow[]>([]);
  const [ffgncRows, setFfgncRows] = useState<KpiFfgncRow[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const isLoadingRef = useRef(false);
  const suppressRealtimeUntilRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);

  const markLocalWrite = useCallback(() => {
    suppressRealtimeUntilRef.current = Date.now() + 4500;
  }, []);

  const patchLocalOrder = useCallback(
    (
      scNormalized: string,
      nextOrder: OrderRecord,
      historyEntry?: OrderTimHistoryRecord | null,
    ) => {
      setOrders((prev) =>
        prev.map((o) => (o.sc_normalized === scNormalized ? nextOrder : o)),
      );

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


  const upsertLocalRosterForDate = useCallback((dateStr: string, rows: RosterRecord[]) => {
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

  const reloadDashboard = useCallback(
    async (silent = false) => {
      if (!session || mustChangePassword || isLoadingRef.current) return;
      isLoadingRef.current = true;
      if (!silent) {
        setIsLoadingData(true);
        setDataError(null);
      }
      try {
        const [bundle, extras] = await Promise.all([
          fetchDashboardBundle(session),
          fetchAnalyticsExtras(),
        ]);
        setOrders(bundle.orders);
        setTeknisi(bundle.teknisi);
        setTeams(bundle.teams);
        setTeamMembers(bundle.teamMembers);
        setTodayRoster(bundle.todayRoster);
        setRosterHistory(bundle.rosterHistory);
        setTimHistory(bundle.timHistory);
        setSyncMeta(extras.syncMeta);
        setFfgRows(extras.ffgRows);
        setFfgncRows(extras.ffgncRows);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memuat data Supabase.';
        if (!silent) setDataError(msg);
      } finally {
        isLoadingRef.current = false;
        if (!silent) setIsLoadingData(false);
      }
    },
    [session, mustChangePassword],
  );

  useEffect(() => {
    if (!session || mustChangePassword) {
      setOrders([]);
      setTeknisi([]);
      setTeams([]);
      setTeamMembers([]);
      setTodayRoster([]);
      setRosterHistory([]);
      setTimHistory([]);
      setOnlineUsers([]);
      return;
    }

    void reloadDashboard(false);

    const scheduleRefresh = () => {
      if (Date.now() < suppressRealtimeUntilRef.current) return;
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = window.setTimeout(() => {
        if (Date.now() < suppressRealtimeUntilRef.current) return;
        void reloadDashboard(true);
      }, 1500);
    };

    const rtChannel: RealtimeChannel = subscribeDashboardRealtime(scheduleRefresh);

    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
      void removeRealtimeChannel(rtChannel);
    };
  }, [session, mustChangePassword, reloadDashboard]);

  useEffect(() => {
    if (!session?.user?.id || !profile || mustChangePassword) {
      setOnlineUsers([]);
      return;
    }

    const selfPayload: OnlineUser = {
      id: session.user.id,
      email: session.user.email || '',
      full_name: profile.full_name || session.user.email?.split('@')[0] || 'User',
      role: profile.role || 'viewer',
      service_area: profile.role === 'service_area' ? profile.service_area : null,
      online_at: new Date().toISOString(),
    };

    const { channel } = subscribeOnlinePresence(selfPayload, setOnlineUsers);

    return () => {
      void channel.untrack().catch(() => {});
      void removeRealtimeChannel(channel);
    };
  }, [session, profile, mustChangePassword]);

  const lookups = useMemo(
    () => buildMasterLookups(teams, teknisi, teamMembers, todayRoster, timHistory),
    [teams, teknisi, teamMembers, todayRoster, timHistory],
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
        lookups,
        syncMeta,
        ffgRows,
        ffgncRows,
        lastSourceDates,
        onlineUsers,
        isLoadingData,
        dataError,
        reloadDashboard,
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
