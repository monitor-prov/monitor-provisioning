import type {
  EffectiveStatus,
  OrderCategory,
  OrderCategoryTab,
  OrderRecord,
  RosterRecord,
  TeamMemberRecord,
  TeamRecord,
  TeamRosterCode,
  TechnicianRecord,
} from 'src/types/kawal';
import {
  computeTeamRosterStatus,
  getEffectivePsDate,
  getEffectiveStatusDate,
  getEffectiveStatusInfo,
  getOrderCategory,
  getOrderSA,
  getOrderWeight,
  getSlaPriority,
  getTodayYMD,
  isoToLocalYMD,
  MONTH_NAMES,
  normalizeRosterStatus,
  PRESENT_STATUSES,
  toLocalYMD,
} from './kawal-logic';
import {
  getEffectiveTeamMembersList,
  getOrderTeam,
  getOrderTeamName,
  getTeamAnalysisStatus,
  getTeknisiSA,
  resolveHistoryTeam,
  resolveHistoryTeamName,
  type MasterLookups,
} from './team-helpers';

export type TaPeriodMode = 'today' | 'mtd_h1' | 'month' | 'range' | 'all';

export function formatBobot(val: number | null | undefined): string {
  if (val === null || val === undefined || isNaN(val)) return '—';
  return Number(val)
    .toFixed(2)
    .replace(/\.00$/, '')
    .replace(/(\.\d)0$/, '$1');
}

export function getTaPeriodBounds(
  mode: TaPeriodMode,
  customStart?: Date,
  customEnd?: Date,
): { start: Date | null; end: Date | null; label: string } {
  const now = new Date();
  if (mode === 'today') {
    const s = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const e = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return {
      start: s,
      end: e,
      label: s.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }),
    };
  }
  if (mode === 'mtd_h1') {
    const endDay = Math.max(1, now.getDate() - 1);
    const s = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const e = new Date(now.getFullYear(), now.getMonth(), endDay, 23, 59, 59, 999);
    return {
      start: s,
      end: e,
      label: `1–${endDay} ${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()} (H-1)`,
    };
  }
  if (mode === 'month') {
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const s = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const e = new Date(now.getFullYear(), now.getMonth(), lastDay, 23, 59, 59, 999);
    return { start: s, end: e, label: `${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()}` };
  }
  if (mode === 'range' && customStart) {
    const s = new Date(customStart);
    s.setHours(0, 0, 0, 0);
    const e = new Date(customEnd || customStart);
    e.setHours(23, 59, 59, 999);
    const f = (d: Date) => d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
    return { start: s, end: e, label: customEnd ? `${f(s)} – ${f(e)}` : f(s) };
  }
  return { start: null, end: null, label: 'Semua Periode' };
}

function buildRosterHistoryByDateMap(rosterHistory: RosterRecord[]): Map<string, RosterRecord[]> {
  const map = new Map<string, RosterRecord[]>();
  rosterHistory.forEach((r) => {
    if (!r?.tanggal || !r.teknisi_id) return;
    const tgl = String(r.tanggal).slice(0, 10);
    const list = map.get(tgl) || [];
    list.push({ ...r, tanggal: tgl });
    map.set(tgl, list);
  });
  return map;
}

function isOfficialSystemDatedStatus(order: OrderRecord, curSt: EffectiveStatus): boolean {
  if (curSt === 'PS') return true;
  const effInfo = getEffectiveStatusInfo(order);
  if (curSt === 'KENDALA') return effInfo.status === 'KENDALA' && effInfo.source !== 'Manual';
  if (curSt === 'CANCELED') return effInfo.status === 'CANCELED' && effInfo.source !== 'Manual';
  return false;
}

function isOrderCurrentInTaPeriod(
  order: OrderRecord,
  curSt: EffectiveStatus,
  start: Date | null,
  end: Date | null,
): boolean {
  if (!start || !end) return true;
  const inRange = (isoStr?: string | null) => {
    if (!isoStr) return false;
    const d = new Date(isoStr);
    return !isNaN(d.getTime()) && d >= start && d <= end;
  };
  if (curSt === 'OPEN' || curSt === 'OGP') return true;
  if (curSt === 'PS') return inRange(getEffectivePsDate(order) || order.date_created);
  return inRange(getEffectiveStatusDate(order) || order.date_created);
}

interface OrderTaEntry {
  team: TeamRecord | null;
  teamName: string;
  status: EffectiveStatus;
  allowPsWeight: boolean;
}

export function getOrderTeamAnalysisEntries(
  o: OrderRecord,
  start: Date | null,
  end: Date | null,
  lookups: MasterLookups,
  todayRoster: RosterRecord[],
): OrderTaEntry[] {
  const curSt = getTeamAnalysisStatus(o);
  const curTeam = getOrderTeam(o, lookups, todayRoster);
  const curTeamName = getOrderTeamName(o, lookups, todayRoster);
  const includeCurrent = isOrderCurrentInTaPeriod(o, curSt, start, end);
  const isOfficialDated = isOfficialSystemDatedStatus(o, curSt);

  const startYMD = start ? toLocalYMD(start) : '';
  const endYMD = end ? toLocalYMD(end) : '';
  const ymdInRange = (ymdStr?: string | null) => {
    if (!startYMD || !endYMD) return true;
    const s = String(ymdStr || '').slice(0, 10);
    return Boolean(s) && s >= startYMD && s <= endYMD;
  };

  const histAll = lookups.timHistoryBySc.get(o.sc_normalized) || [];
  const histInPeriod = histAll.filter((h) => ymdInRange(h.tanggal));

  if (!includeCurrent && histInPeriod.length === 0) return [];

  if (histInPeriod.length > 0) {
    const latestByTeam = new Map<
      string,
      { team: TeamRecord | null; teamName: string; statusSnap: string }
    >();
    histInPeriod.forEach((h) => {
      const t = resolveHistoryTeam(h, lookups);
      const tName = t ? t.nama_tim : resolveHistoryTeamName(h, lookups);
      if (!t && !tName) return;
      const key = t ? t.id : `NAME:${tName.toUpperCase()}`;
      latestByTeam.set(key, {
        team: t,
        teamName: tName,
        statusSnap: String(h.status_snapshot || 'KENDALA').trim().toUpperCase(),
      });
    });

    const curKey = curTeam
      ? curTeam.id
      : curTeamName
        ? `NAME:${curTeamName.toUpperCase()}`
        : null;
    if (includeCurrent && curKey && !latestByTeam.has(curKey)) {
      latestByTeam.set(curKey, { team: curTeam, teamName: curTeamName, statusSnap: curSt });
    }

    const entries: OrderTaEntry[] = [];
    latestByTeam.forEach(({ team, teamName, statusSnap }) => {
      const isCurrentOwner = Boolean(
        (curTeam && team && team.id === curTeam.id) ||
          (!curTeam &&
            !team &&
            curTeamName &&
            teamName &&
            curTeamName.toUpperCase() === teamName.toUpperCase()),
      );
      if (isCurrentOwner) {
        if (isOfficialDated && !includeCurrent) return;
        entries.push({ team, teamName, status: curSt, allowPsWeight: curSt === 'PS' });
      } else {
        const entrySt = (
          statusSnap === 'BELUM PI' ? 'OPEN' : statusSnap === 'PS' ? 'KENDALA' : statusSnap
        ) as EffectiveStatus;
        entries.push({ team, teamName, status: entrySt, allowPsWeight: false });
      }
    });

    if (entries.length > 0) return entries;
    if (!includeCurrent) return [];
  }

  if (includeCurrent) {
    return [{ team: curTeam, teamName: curTeamName, status: curSt, allowPsWeight: curSt === 'PS' }];
  }
  return [];
}

function getPresentTechniciansForTeamOnDate(
  timId: string | null,
  dateYMD: string,
  fallbackTekId: string | null | undefined,
  allTeknisi: TechnicianRecord[],
  lookups: MasterLookups,
  rosterByDateMap: Map<string, RosterRecord[]>,
): TechnicianRecord[] {
  const activeTeks = allTeknisi.filter((t) => t.is_active !== false);
  const tekById = new Map(activeTeks.map((t) => [t.id, t]));
  const dateRows = rosterByDateMap.get(dateYMD) || [];
  const rosterByTek = new Map(dateRows.map((r) => [r.teknisi_id, r]));

  if (!timId) {
    return fallbackTekId && tekById.has(fallbackTekId) ? [tekById.get(fallbackTekId)!] : [];
  }

  const effectiveMembers = activeTeks.filter((t) => {
    const rec = rosterByTek.get(t.id);
    const home = lookups.teamByTeknisi.get(t.id);
    return (rec?.tim_id || home?.id || null) === timId;
  });

  if (dateRows.length > 0) {
    let recordedOnTeam = 0;
    const present: TechnicianRecord[] = [];
    effectiveMembers.forEach((t) => {
      const rec = rosterByTek.get(t.id);
      if (rec) {
        recordedOnTeam += 1;
        if (PRESENT_STATUSES.has(normalizeRosterStatus(rec.status_hadir))) present.push(t);
      }
    });
    if (present.length > 0) return present;
    if (recordedOnTeam > 0) {
      if (fallbackTekId && tekById.has(fallbackTekId)) return [tekById.get(fallbackTekId)!];
      return effectiveMembers;
    }
  }

  if (effectiveMembers.length > 0) return effectiveMembers;
  if (fallbackTekId && tekById.has(fallbackTekId)) return [tekById.get(fallbackTekId)!];
  return [];
}

export type CatCounts = Record<OrderCategory, number>;
const makeEmptyCats = (): CatCounts => ({ PSB: 0, PDA: 0, MO: 0, DO: 0, ORBIT: 0, LAINNYA: 0 });

export interface PeriodMemberAttendance {
  id: string;
  nama: string;
  shortName: string;
  days: number;
  isHome: boolean;
  fromTeam?: string;
}

export interface TeamAnalysisRow {
  id: string;
  nama: string;
  area: string;
  sto: string;
  mitra: string;
  members: string[];
  roster: { code: TeamRosterCode; label: string; present: number; total: number };
  periodRoster: {
    manDays: number;
    activeDays: number;
    fullDays: number;
    singleDays: number;
    homeCount: number;
    hasChange: boolean;
    hasHomeAbsence: boolean;
    memberBreakdown: PeriodMemberAttendance[];
    bantuOut: Map<string, number>;
  };
  assist: { bobot: number; psCount: number; byTarget: Map<string, { bobot: number; ps: number }> };
  byCat: CatCounts;
  total: number;
  open: number;
  openLate: number;
  ogp: number;
  ps: number;
  kendala: number;
  canceled: number;
  denom: number;
  cr: number;
  bobot: number;
  loadDenom: number;
  loadUnit: 'org' | 'hadir';
  load: number;
}

const SKIP_NAME_PREFIXES = new Set([
  'MUHAMMAD',
  'MOHAMMAD',
  'MOHAMAD',
  'MUHAMAD',
  'MOCHAMMAD',
  'MOCHAMAD',
  'MOH',
  'MOCH',
  'MUH',
  'M',
  'M.',
  'ACHMAD',
  'AHMAD',
]);

function toTitleWord(w: string): string {
  const clean = w.replace(/[^A-Za-z0-9]/g, '');
  if (!clean) return w;
  return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
}

function buildShortNames(items: { id: string; nama: string }[]): Map<string, string> {
  const rawBase = new Map<string, { base: string; nextInitial: string }>();
  items.forEach((it) => {
    const words = String(it.nama || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (words.length === 0) {
      rawBase.set(it.id, { base: '-', nextInitial: '' });
      return;
    }
    let idx = 0;
    if (words.length > 1 && SKIP_NAME_PREFIXES.has(words[0].toUpperCase().replace(/\.$/, ''))) {
      idx = 1;
    }
    const base = toTitleWord(words[idx]);
    const nextWord = words[idx + 1] || (idx > 0 ? words[0] : '');
    const nextInitial = nextWord ? nextWord.charAt(0).toUpperCase() : '';
    rawBase.set(it.id, { base, nextInitial });
  });

  const freq = new Map<string, number>();
  rawBase.forEach((v) => freq.set(v.base, (freq.get(v.base) || 0) + 1));

  const out = new Map<string, string>();
  rawBase.forEach((v, id) => {
    const label = (freq.get(v.base) || 0) > 1 && v.nextInitial ? `${v.base} ${v.nextInitial}.` : v.base;
    out.set(id, label);
  });
  return out;
}

export interface UnassignedBucket {
  byCat: CatCounts;
  total: number;
  open: number;
  openLate: number;
  ogp: number;
  ps: number;
  kendala: number;
  canceled: number;
  bobot: number;
}

export function buildTeamAnalysisData(params: {
  scopedOrders: OrderRecord[];
  allOrders: OrderRecord[];
  scopedTeams: TeamRecord[];
  allTeknisi: TechnicianRecord[];
  allTeamMembers: TeamMemberRecord[];
  todayRoster: RosterRecord[];
  rosterHistory: RosterRecord[];
  lookups: MasterLookups;
  taMode: TaPeriodMode;
  start: Date | null;
  end: Date | null;
  selSAs: string[];
  selCat: OrderCategoryTab;
  selRoster: string[];
  search: string;
  sortCol: string;
  sortDir: 'asc' | 'desc';
}) {
  const {
    scopedOrders,
    allOrders,
    scopedTeams,
    allTeknisi,
    allTeamMembers,
    todayRoster,
    rosterHistory,
    lookups,
    taMode,
    start,
    end,
    selSAs,
    selCat,
    selRoster,
    search,
    sortCol,
    sortDir,
  } = params;

  const rosterByDateMap = buildRosterHistoryByDateMap(rosterHistory);
  const todayRosterByTek = new Map(todayRoster.map((r) => [r.teknisi_id, r]));
  const startYMD = start ? toLocalYMD(start) : '';
  const endYMD = end ? toLocalYMD(end) : '';

  const getTaMemberLabels = (teamId: string): string[] => {
    if (taMode !== 'today') {
      return (lookups.teamMembersMap.get(teamId) || []).map((m) => m.nama);
    }
    const eff = getEffectiveTeamMembersList(teamId, allTeknisi, lookups, todayRoster);
    return eff
      .map((m) => {
        const rec = todayRosterByTek.get(m.id);
        const st = rec?.status_hadir ? normalizeRosterStatus(rec.status_hadir) : '';
        const isPresent = !st || PRESENT_STATUSES.has(st);
        const home = lookups.teamByTeknisi.get(m.id);
        const tags: string[] = [];
        if (home && home.id !== teamId) tags.push(`dari ${home.nama_tim}`);
        if (st && !PRESENT_STATUSES.has(st)) tags.push(st);
        const label = tags.length > 0 ? `${m.nama} (${tags.join(', ')})` : m.nama;
        return { label, sortOrder: isPresent ? 0 : 1 };
      })
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((x) => x.label);
  };

  const makeRow = (t: TeamRecord): TeamAnalysisRow => ({
    id: t.id,
    nama: t.nama_tim,
    area: t.homebase_sa,
    sto: t.sto || '',
    mitra: t.mitra || '',
    members: getTaMemberLabels(t.id),
    roster: lookups.todayRosterStatusMap.get(t.id) || {
      code: 'BELUM',
      label: 'BELUM',
      present: 0,
      total: 0,
    },
    periodRoster: {
      manDays: 0,
      activeDays: 0,
      fullDays: 0,
      singleDays: 0,
      homeCount: 0,
      hasChange: false,
      hasHomeAbsence: false,
      memberBreakdown: [],
      bantuOut: new Map(),
    },
    assist: { bobot: 0, psCount: 0, byTarget: new Map() },
    byCat: makeEmptyCats(),
    total: 0,
    open: 0,
    openLate: 0,
    ogp: 0,
    ps: 0,
    kendala: 0,
    canceled: 0,
    denom: 0,
    cr: -1,
    bobot: 0,
    loadDenom: 0,
    loadUnit: 'org',
    load: -1,
  });

  const statsMap = new Map<string, TeamAnalysisRow>();
  scopedTeams
    .filter((t) => t.is_active !== false)
    .forEach((t) => statsMap.set(t.id, makeRow(t)));

  const unassigned: UnassignedBucket = {
    byCat: makeEmptyCats(),
    total: 0,
    open: 0,
    openLate: 0,
    ogp: 0,
    ps: 0,
    kendala: 0,
    canceled: 0,
    bobot: 0,
  };

  const tabCounts: Record<OrderCategoryTab, number> = {
    ALL: 0,
    PSB: 0,
    PDA: 0,
    MO: 0,
    DO: 0,
    ORBIT: 0,
    LAINNYA: 0,
  };

  scopedOrders.forEach((o) => {
    if (selSAs.length > 0 && !selSAs.includes(getOrderSA(o))) return;
    const entries = getOrderTeamAnalysisEntries(o, start, end, lookups, todayRoster);
    if (entries.length === 0) return;

    const cat = getOrderCategory(o);
    tabCounts[cat] = (tabCounts[cat] || 0) + 1;
    tabCounts.ALL += 1;
    if (selCat !== 'ALL' && cat !== selCat) return;

    entries.forEach((entry) => {
      let bucket: TeamAnalysisRow | UnassignedBucket = unassigned;
      if (entry.team) {
        if (!statsMap.has(entry.team.id)) statsMap.set(entry.team.id, makeRow(entry.team));
        bucket = statsMap.get(entry.team.id)!;
      }
      bucket.total += 1;
      bucket.byCat[cat] = (bucket.byCat[cat] || 0) + 1;
      if (entry.status === 'OPEN') {
        bucket.open += 1;
        if (getSlaPriority(o).diffDays > 0) bucket.openLate += 1;
      } else if (entry.status === 'OGP') {
        bucket.ogp += 1;
      } else if (entry.status === 'PS') {
        bucket.ps += 1;
        if (entry.allowPsWeight) bucket.bobot += getOrderWeight(o);
      } else if (entry.status === 'KENDALA') {
        bucket.kendala += 1;
      } else if (entry.status === 'CANCELED') {
        bucket.canceled += 1;
      }
    });
  });

  // Compute assist bobot across all orders
  const assistMap = new Map<
    string,
    { bobot: number; psCount: number; byTarget: Map<string, { bobot: number; ps: number }> }
  >();
  const todayKey = getTodayYMD();
  const inRange = (iso?: string | null) => {
    if (!start || !end) return true;
    if (!iso) return false;
    const d = new Date(iso);
    return !isNaN(d.getTime()) && d >= start && d <= end;
  };

  allOrders.forEach((o) => {
    if (selSAs.length > 0 && !selSAs.includes(getOrderSA(o))) return;
    if (getTeamAnalysisStatus(o) !== 'PS') return;
    if (!inRange(getEffectivePsDate(o) || o.date_created)) return;
    const cat = getOrderCategory(o);
    if (selCat !== 'ALL' && cat !== selCat) return;

    const curTeam = getOrderTeam(o, lookups, todayRoster);
    if (!curTeam) return;
    const psYMD = isoToLocalYMD(getEffectivePsDate(o) || o.date_created || o.updated_at) || todayKey;
    const execTechs = getPresentTechniciansForTeamOnDate(
      curTeam.id,
      psYMD,
      o.teknisi_id,
      allTeknisi,
      lookups,
      rosterByDateMap,
    );
    if (!execTechs.length) return;
    const share = getOrderWeight(o) / execTechs.length;

    execTechs.forEach((tek) => {
      const home = lookups.teamByTeknisi.get(tek.id);
      if (!home || home.id === curTeam.id) return;
      if (!assistMap.has(home.id)) {
        assistMap.set(home.id, { bobot: 0, psCount: 0, byTarget: new Map() });
      }
      const entry = assistMap.get(home.id)!;
      entry.bobot += share;
      entry.psCount += 1;
      const tName = curTeam.nama_tim || 'Tim Lain';
      const tgt = entry.byTarget.get(tName) || { bobot: 0, ps: 0 };
      tgt.bobot += share;
      tgt.ps += 1;
      entry.byTarget.set(tName, tgt);
    });
  });

  assistMap.forEach((v) => {
    v.bobot = Math.round(v.bobot * 100) / 100;
    v.byTarget.forEach((t) => {
      t.bobot = Math.round(t.bobot * 100) / 100;
    });
  });

  const hideOffToday = taMode === 'today' && !selRoster.includes('ABSEN');
  let hiddenAbsenCnt = 0;
  const q = search.trim().toLowerCase();

  const rows = Array.from(statsMap.values())
    .filter((r) => {
      if (selSAs.length > 0 && !selSAs.includes(r.area)) return false;
      if (hideOffToday && (r.roster.code === 'ABSEN' || (r.roster.code === 'KOSONG' && r.total === 0))) {
        hiddenAbsenCnt += 1;
        return false;
      }
      if (selRoster.length > 0 && !selRoster.includes(r.roster.code)) return false;
      if (q) {
        const hay = `${r.nama} ${r.area} ${r.sto} ${r.mitra} ${r.members.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((r) => {
      // Period man-days, per-member attendance breakdown, & bantuOut
      let manDays = 0;
      let activeDays = 0;
      let fullDays = 0;
      let singleDays = 0;
      const homeMembers = (lookups.teamMembersMap.get(r.id) || []).filter((m) => m.is_active !== false);
      const homeIds = new Set(homeMembers.map((m) => m.teknisi_id));
      const bantuOut = new Map<string, number>();
      const activeTekById = new Map(
        allTeknisi.filter((t) => t.is_active !== false).map((t) => [t.id, t]),
      );
      const memberDayCounts = new Map<string, number>();
      const bantuInIds = new Set<string>();

      rosterByDateMap.forEach((dateRows, tgl) => {
        if (startYMD && tgl < startYMD) return;
        if (endYMD && tgl > endYMD) return;
        const st = computeTeamRosterStatus(
          r.id,
          dateRows,
          allTeknisi,
          allTeamMembers,
          lookups.teamById,
        );
        if (st.present > 0) {
          manDays += st.present;
          activeDays += 1;
          if (st.present >= 2) fullDays += 1;
          else singleDays += 1;
        }
        dateRows.forEach((rec) => {
          if (!PRESENT_STATUSES.has(normalizeRosterStatus(rec.status_hadir))) return;
          const tek = activeTekById.get(rec.teknisi_id);
          if (!tek) return;
          const homeTeam = lookups.teamByTeknisi.get(rec.teknisi_id);
          const effTeamId = rec.tim_id || homeTeam?.id || null;

          if (effTeamId === r.id) {
            memberDayCounts.set(rec.teknisi_id, (memberDayCounts.get(rec.teknisi_id) || 0) + 1);
            if (!homeIds.has(rec.teknisi_id)) {
              bantuInIds.add(rec.teknisi_id);
            }
          } else if (homeIds.has(rec.teknisi_id) && rec.tim_id && rec.tim_id !== r.id) {
            const tName = lookups.teamById.get(rec.tim_id)?.nama_tim || 'Tim Lain';
            bantuOut.set(tName, (bantuOut.get(tName) || 0) + 1);
          }
        });
      });

      const nameInputs: { id: string; nama: string }[] = [
        ...homeMembers.map((m) => ({ id: m.teknisi_id, nama: m.nama })),
        ...Array.from(bantuInIds).map((id) => ({ id, nama: activeTekById.get(id)?.nama || 'Teknisi' })),
      ];
      const shortNames = buildShortNames(nameInputs);

      const memberBreakdown: PeriodMemberAttendance[] = [
        ...homeMembers.map((m) => ({
          id: m.teknisi_id,
          nama: m.nama,
          shortName: shortNames.get(m.teknisi_id) || m.nama,
          days: memberDayCounts.get(m.teknisi_id) || 0,
          isHome: true,
        })),
        ...Array.from(bantuInIds).map((id) => ({
          id,
          nama: activeTekById.get(id)?.nama || 'Teknisi',
          shortName: shortNames.get(id) || activeTekById.get(id)?.nama || 'Teknisi',
          days: memberDayCounts.get(id) || 0,
          isHome: false,
          fromTeam: lookups.teamByTeknisi.get(id)?.nama_tim || 'Tim Lain',
        })),
      ];

      const hasHomeAbsence = homeMembers.some(
        (m) => (memberDayCounts.get(m.teknisi_id) || 0) < activeDays,
      );
      const hasBantuIn = bantuInIds.size > 0;
      const hasChange = hasHomeAbsence || hasBantuIn;

      const denom = r.ps + r.open + r.ogp + r.kendala;
      const cr = denom > 0 ? Math.round((r.ps / denom) * 100) : -1;
      const bobot = Math.round(r.bobot * 100) / 100;
      let loadDenom = r.roster.present || 0;
      let loadUnit: 'org' | 'hadir' = 'org';
      if (taMode !== 'today' && manDays > 0) {
        loadDenom = manDays;
        loadUnit = 'hadir';
      }
      const load = loadDenom > 0 ? Math.round((bobot / loadDenom) * 100) / 100 : -1;

      return {
        ...r,
        denom,
        cr,
        bobot,
        periodRoster: {
          manDays,
          activeDays,
          fullDays,
          singleDays,
          homeCount: homeMembers.length,
          hasChange,
          hasHomeAbsence,
          memberBreakdown,
          bantuOut,
        },
        assist: assistMap.get(r.id) || { bobot: 0, psCount: 0, byTarget: new Map() },
        loadDenom,
        loadUnit,
        load,
      };
    });

  rows.sort((a, b) => {
    const dir = sortDir === 'asc' ? 1 : -1;
    if (sortCol === 'nama') return a.nama.localeCompare(b.nama) * dir;
    const av = Number((a as unknown as Record<string, unknown>)[sortCol] ?? -1);
    const bv = Number((b as unknown as Record<string, unknown>)[sortCol] ?? -1);
    return (av - bv) * dir;
  });

  unassigned.bobot = Math.round(unassigned.bobot * 100) / 100;
  return { rows, unassigned, tabCounts, hideOffToday, hiddenAbsenCnt };
}

export interface TekAnalysisRow {
  id: string;
  nama: string;
  nik: string;
  homeTeamId: string | null;
  homeTeamName: string;
  area: string;
  days: number;
  absenDays: number;
  bantuDays: number;
  bantuTeams: Map<string, { days: number; bobot: number }>;
  todayStatus: string;
  byCat: CatCounts;
  ps: number;
  bobot: number;
  avg: number;
}

export function buildTeknisiAnalysisData(params: {
  scopedOrders: OrderRecord[];
  scopedTeknisi: TechnicianRecord[];
  allTeknisi: TechnicianRecord[];
  todayRoster: RosterRecord[];
  rosterHistory: RosterRecord[];
  lookups: MasterLookups;
  taMode: TaPeriodMode;
  start: Date | null;
  end: Date | null;
  selSAs: string[];
  selCat: OrderCategoryTab;
  search: string;
  sortCol: string;
  sortDir: 'asc' | 'desc';
}) {
  const {
    scopedOrders,
    scopedTeknisi,
    allTeknisi,
    todayRoster,
    rosterHistory,
    lookups,
    taMode,
    start,
    end,
    selSAs,
    selCat,
    search,
    sortCol,
    sortDir,
  } = params;

  const rosterByDateMap = buildRosterHistoryByDateMap(rosterHistory);
  const startYMD = start ? toLocalYMD(start) : '';
  const endYMD = end ? toLocalYMD(end) : '';
  const todayKey = getTodayYMD();

  const tekStats = new Map<string, TekAnalysisRow>();
  scopedTeknisi
    .filter((t) => t.is_active !== false)
    .forEach((t) => {
      const home = lookups.teamByTeknisi.get(t.id);
      tekStats.set(t.id, {
        id: t.id,
        nama: t.nama,
        nik: t.nik || '',
        homeTeamId: home ? home.id : null,
        homeTeamName: home ? home.nama_tim : '',
        area: getTeknisiSA(t, lookups) || (home ? home.homebase_sa : 'LAINNYA'),
        days: 0,
        absenDays: 0,
        bantuDays: 0,
        bantuTeams: new Map(),
        todayStatus: '',
        byCat: makeEmptyCats(),
        ps: 0,
        bobot: 0,
        avg: -1,
      });
    });

  rosterByDateMap.forEach((dateRows, tgl) => {
    if (startYMD && tgl < startYMD) return;
    if (endYMD && tgl > endYMD) return;
    dateRows.forEach((rec) => {
      const st = tekStats.get(rec.teknisi_id);
      if (!st) return;
      const norm = normalizeRosterStatus(rec.status_hadir);
      if (tgl === todayKey) st.todayStatus = norm;
      if (PRESENT_STATUSES.has(norm)) {
        st.days += 1;
        if (rec.tim_id && st.homeTeamId && rec.tim_id !== st.homeTeamId) {
          st.bantuDays += 1;
          const tName = lookups.teamById.get(rec.tim_id)?.nama_tim || 'Tim Lain';
          const cur = st.bantuTeams.get(tName) || { days: 0, bobot: 0 };
          cur.days += 1;
          st.bantuTeams.set(tName, cur);
        }
      } else {
        st.absenDays += 1;
      }
    });
  });

  const tabCounts: Record<OrderCategoryTab, number> = {
    ALL: 0,
    PSB: 0,
    PDA: 0,
    MO: 0,
    DO: 0,
    ORBIT: 0,
    LAINNYA: 0,
  };
  let kpiAssigned = 0;
  let kpiUnassigned = 0;
  let kpiOpen = 0;
  let kpiOgp = 0;
  let kpiPs = 0;
  let kpiKendala = 0;

  scopedOrders.forEach((o) => {
    if (selSAs.length > 0 && !selSAs.includes(getOrderSA(o))) return;
    const curSt = getTeamAnalysisStatus(o);
    const curTeam = getOrderTeam(o, lookups, todayRoster);
    const cat = getOrderCategory(o);

    const includeOrder =
      isOrderCurrentInTaPeriod(o, curSt, start, end) ||
      (!isOfficialSystemDatedStatus(o, curSt) &&
        (lookups.timHistoryBySc.get(o.sc_normalized) || []).some((h) => {
          const s = String(h.tanggal || '').slice(0, 10);
          return Boolean(s) && (!startYMD || s >= startYMD) && (!endYMD || s <= endYMD);
        }));
    if (!includeOrder) return;

    tabCounts[cat] = (tabCounts[cat] || 0) + 1;
    tabCounts.ALL += 1;
    if (selCat !== 'ALL' && cat !== selCat) return;

    if (curTeam || o.teknisi_id) kpiAssigned += 1;
    else kpiUnassigned += 1;

    if (curSt === 'OPEN') kpiOpen += 1;
    else if (curSt === 'OGP') kpiOgp += 1;
    else if (curSt === 'KENDALA') kpiKendala += 1;
    else if (curSt === 'PS') {
      kpiPs += 1;
      const psYMD = isoToLocalYMD(getEffectivePsDate(o) || o.date_created || o.updated_at) || todayKey;
      const execTechs = getPresentTechniciansForTeamOnDate(
        curTeam ? curTeam.id : null,
        psYMD,
        o.teknisi_id,
        allTeknisi,
        lookups,
        rosterByDateMap,
      );
      if (execTechs.length > 0) {
        const share = getOrderWeight(o) / execTechs.length;
        execTechs.forEach((tek) => {
          const st = tekStats.get(tek.id);
          if (!st) return;
          st.ps += 1;
          st.bobot += share;
          st.byCat[cat] = (st.byCat[cat] || 0) + 1;
          if (curTeam && st.homeTeamId && curTeam.id !== st.homeTeamId) {
            const tName = curTeam.nama_tim;
            const cur = st.bantuTeams.get(tName) || { days: 0, bobot: 0 };
            cur.bobot += share;
            st.bantuTeams.set(tName, cur);
          }
        });
      }
    }
  });

  const q = search.trim().toLowerCase();
  const rows = Array.from(tekStats.values())
    .filter((r) => {
      if (selSAs.length > 0 && !selSAs.includes(r.area)) return false;
      if (taMode === 'today' && r.days === 0 && r.ps === 0 && r.absenDays > 0) return false;
      if (q) {
        const bantuStr = Array.from(r.bantuTeams.keys()).join(' ');
        const hay = `${r.nama} ${r.nik} ${r.homeTeamName} ${r.area} ${bantuStr}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((r) => {
      const bobot = Math.round(r.bobot * 100) / 100;
      const avg = r.days > 0 ? Math.round((bobot / r.days) * 100) / 100 : -1;
      return { ...r, bobot, avg };
    });

  rows.sort((a, b) => {
    const dir = sortDir === 'asc' ? 1 : -1;
    if (sortCol === 'nama') return a.nama.localeCompare(b.nama) * dir;
    const av = Number((a as unknown as Record<string, unknown>)[sortCol] ?? -1);
    const bv = Number((b as unknown as Record<string, unknown>)[sortCol] ?? -1);
    return (av - bv) * dir;
  });

  return {
    rows,
    tabCounts,
    kpiAssigned,
    kpiUnassigned,
    kpiOpen,
    kpiOgp,
    kpiPs,
    kpiKendala,
  };
}
