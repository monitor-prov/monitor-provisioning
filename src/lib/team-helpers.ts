import type {
  EffectiveStatus,
  OrderRecord,
  OrderTimHistoryRecord,
  RosterRecord,
  TeamMemberRecord,
  TeamRecord,
  TechnicianRecord,
  Workorder,
} from 'src/types/kawal';
import {
  compareWoDesc,
  computeTeamRosterStatus,
  getEffectivePsDate,
  getEffectiveStatus,
  getEffectiveStatusDate,
  getEffectiveStatusInfo,
  getTodayYMD,
  isoToLocalYMD,
  needsWorkfailAttention,
  normalizeSAName,
} from './kawal-logic';

export interface MasterLookups {
  teamById: Map<string, TeamRecord>;
  teamByName: Map<string, TeamRecord>;
  teamByTeknisi: Map<string, TeamRecord>;
  teamMembersMap: Map<string, (TeamMemberRecord & { nama: string; nik?: string | null; is_active: boolean })[]>;
  todayRosterStatusMap: Map<string, ReturnType<typeof computeTeamRosterStatus>>;
  timHistoryBySc: Map<string, OrderTimHistoryRecord[]>;
}

export function buildMasterLookups(
  teams: TeamRecord[],
  teknisi: TechnicianRecord[],
  teamMembers: TeamMemberRecord[],
  todayRoster: RosterRecord[],
  timHistory: OrderTimHistoryRecord[],
): MasterLookups {
  const teamById = new Map<string, TeamRecord>();
  const teamByName = new Map<string, TeamRecord>();
  teams.forEach((t) => {
    teamById.set(t.id, t);
    if (t.nama_tim) teamByName.set(String(t.nama_tim).toUpperCase(), t);
  });

  const tekById = new Map<string, TechnicianRecord>();
  teknisi.forEach((t) => tekById.set(t.id, t));

  const teamByTeknisi = new Map<string, TeamRecord>();
  const teamMembersMap = new Map<
    string,
    (TeamMemberRecord & { nama: string; nik?: string | null; is_active: boolean })[]
  >();

  teamMembers.forEach((m) => {
    const team = teamById.get(m.tim_id);
    if (team && !teamByTeknisi.has(m.teknisi_id)) {
      teamByTeknisi.set(m.teknisi_id, team);
    }
    const tek = tekById.get(m.teknisi_id);
    if (tek) {
      const list = teamMembersMap.get(m.tim_id) || [];
      list.push({ ...m, nama: tek.nama, nik: tek.nik, is_active: tek.is_active });
      teamMembersMap.set(m.tim_id, list);
    }
  });

  teamMembersMap.forEach((list) => {
    list.sort((a, b) => (a.peran === 'LEADER' ? -1 : 1) - (b.peran === 'LEADER' ? -1 : 1));
  });

  const todayRosterStatusMap = new Map<string, ReturnType<typeof computeTeamRosterStatus>>();
  teams.forEach((t) => {
    todayRosterStatusMap.set(
      t.id,
      computeTeamRosterStatus(t.id, todayRoster, teknisi, teamMembers, teamById),
    );
  });

  const timHistoryBySc = new Map<string, OrderTimHistoryRecord[]>();
  timHistory.forEach((h) => {
    if (!h?.sc_normalized) return;
    const sc = String(h.sc_normalized);
    const list = timHistoryBySc.get(sc) || [];
    list.push(h);
    timHistoryBySc.set(sc, list);
  });
  timHistoryBySc.forEach((list) => {
    list.sort((a, b) => String(a.tanggal || '').localeCompare(String(b.tanggal || '')));
  });

  return {
    teamById,
    teamByName,
    teamByTeknisi,
    teamMembersMap,
    todayRosterStatusMap,
    timHistoryBySc,
  };
}

export function getTeknisiSA(tek: TechnicianRecord, lookups: MasterLookups): string {
  if (tek.service_area) return normalizeSAName(tek.service_area);
  const home = lookups.teamByTeknisi.get(tek.id);
  return home ? normalizeSAName(home.homebase_sa) : '';
}

export function getOrderTeam(
  order: OrderRecord,
  lookups: MasterLookups,
  todayRoster: RosterRecord[],
): TeamRecord | null {
  if (order.tim_id) {
    const t = lookups.teamById.get(order.tim_id);
    if (t) return t;
  }
  if (order.tim_nama) {
    const t = lookups.teamByName.get(String(order.tim_nama).toUpperCase());
    if (t) return t;
  }
  if (order.teknisi_id) {
    const daily = todayRoster.find((r) => r.teknisi_id === order.teknisi_id);
    if (daily?.tim_id && lookups.teamById.has(daily.tim_id)) {
      return lookups.teamById.get(daily.tim_id) || null;
    }
    return lookups.teamByTeknisi.get(order.teknisi_id) || null;
  }
  return null;
}

export function getOrderTeamName(
  order: OrderRecord,
  lookups: MasterLookups,
  todayRoster: RosterRecord[],
): string {
  const t = getOrderTeam(order, lookups, todayRoster);
  if (t) return t.nama_tim;
  if (order.tim_nama) return order.tim_nama;
  if (order.tim_display) return order.tim_display;
  return '';
}

export function getEffectiveTeamMembersList(
  timId: string,
  allTeknisi: TechnicianRecord[],
  lookups: MasterLookups,
  rosterSource: RosterRecord[],
): (TechnicianRecord & { peran: string })[] {
  const rosterByTek = new Map(rosterSource.map((r) => [r.teknisi_id, r]));
  return allTeknisi
    .filter((t) => t.is_active !== false)
    .filter((t) => {
      const rec = rosterByTek.get(t.id);
      const home = lookups.teamByTeknisi.get(t.id);
      const teamId = rec?.tim_id || home?.id || null;
      return teamId === timId;
    })
    .map((t) => {
      const home = lookups.teamByTeknisi.get(t.id);
      const homeMem = home
        ? (lookups.teamMembersMap.get(home.id) || []).find((m) => m.teknisi_id === t.id)
        : null;
      return { ...t, peran: homeMem?.peran || 'ANGGOTA' };
    });
}

export function getTeamAnalysisStatus(order: OrderRecord): EffectiveStatus {
  const rawSt = getEffectiveStatus(order);
  if (rawSt === 'PS' || rawSt === 'CANCELED') return rawSt;
  if (rawSt === 'KENDALA' || needsWorkfailAttention(order)) return 'KENDALA';
  if (rawSt === 'BELUM PI') return 'OPEN';
  return rawSt;
}

export function getOrderKendalaLabel(order: OrderRecord): string {
  return order.kpro_suberror_code || order.xpro_suberror || order.kendala_sub || 'BELUM DIISI';
}

export function compareWoAsc(a: Pick<Workorder, 'wo_number'>, b: Pick<Workorder, 'wo_number'>): number {
  return compareWoDesc(b, a);
}

export function resolveHistoryTeam(
  h: OrderTimHistoryRecord,
  lookups: MasterLookups,
): TeamRecord | null {
  if (h.tim_id && lookups.teamById.has(h.tim_id)) return lookups.teamById.get(h.tim_id) || null;
  if (h.tim_nama && lookups.teamByName.has(String(h.tim_nama).toUpperCase())) {
    return lookups.teamByName.get(String(h.tim_nama).toUpperCase()) || null;
  }
  if (h.teknisi_id && lookups.teamByTeknisi.has(h.teknisi_id)) {
    return lookups.teamByTeknisi.get(h.teknisi_id) || null;
  }
  return null;
}

export function resolveHistoryTeamName(h: OrderTimHistoryRecord, lookups: MasterLookups): string {
  const t = resolveHistoryTeam(h, lookups);
  if (t) return t.nama_tim;
  return h.tim_nama || '';
}

export function buildTodayHistoryEntry(
  orderObj: OrderRecord,
  lookups: MasterLookups,
  todayRoster: RosterRecord[],
): OrderTimHistoryRecord {
  const team = getOrderTeam(orderObj, lookups, todayRoster);
  const timId = orderObj.tim_id || (team ? team.id : null);
  const timNama = orderObj.tim_nama || (team ? team.nama_tim : null);
  const tekId = orderObj.teknisi_id || null;
  const tekNama = orderObj.teknisi_nama || null;
  const hasAssignee = Boolean(timId || timNama || tekId || tekNama);
  const effInfo = getEffectiveStatusInfo(orderObj);

  let tanggal = getTodayYMD();
  if (effInfo.status === 'PS' && effInfo.source !== 'Manual') {
    tanggal = isoToLocalYMD(getEffectivePsDate(orderObj)) || tanggal;
  } else if ((effInfo.status === 'KENDALA' || effInfo.status === 'CANCELED') && effInfo.source !== 'Manual') {
    tanggal = isoToLocalYMD(getEffectiveStatusDate(orderObj)) || tanggal;
  }

  if (!hasAssignee) {
    return {
      tanggal,
      sc_normalized: orderObj.sc_normalized,
      tim_id: null,
      tim_nama: null,
      teknisi_id: null,
      teknisi_nama: null,
      status_snapshot: 'OPEN',
      kendala_sub: null,
      keterangan: null,
      unassign: true,
    };
  }

  return {
    tanggal,
    sc_normalized: orderObj.sc_normalized,
    tim_id: timId,
    tim_nama: timNama,
    teknisi_id: tekId,
    teknisi_nama: tekNama,
    status_snapshot: getTeamAnalysisStatus(orderObj),
    kendala_sub: orderObj.kendala_sub || null,
    keterangan: orderObj.keterangan_manual || orderObj.detail_kendala_manual || null,
  };
}
