import { useEffect, useMemo, useState } from 'react';
import { CheckCheck, Copy, Loader2, Save, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import CardBox from 'src/components/shared/CardBox';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Skeleton } from 'src/components/ui/skeleton';
import { MultiSelectCombobox, type ComboboxOption } from 'src/components/shared/MultiSelectCombobox';
import { SingleDatePicker } from 'src/components/shared/SingleDatePicker';
import { useKawalData } from 'src/context/KawalDataContext';
import { useAuth } from 'src/context/AuthContext';
import {
  computeTeamRosterStatus,
  normalizeRosterStatus,
  PRESENT_STATUSES,
  ROSTER_STATUSES,
  SA_LIST,
} from 'src/lib/kawal-logic';
import { getTeknisiSA } from 'src/lib/team-helpers';
import {
  copyRosterFromPreviousDay,
  fetchRosterByDate,
  insertRosterAssignmentHistory,
  upsertRosterRows,
} from 'src/services/supabase/roster.service';
import { loadSessionFilter, saveSessionFilter } from 'src/lib/filter-session';
import type { RosterRecord, RosterStatus, TeamRosterCode } from 'src/types/kawal';

export interface RosterDraftEntry {
  tim_id: string | null;
  status_hadir: RosterStatus | '';
  catatan: string;
}

interface TeamChangeEntry {
  teknisi_id: string;
  home_team_id: string | null;
  old_team_id: string | null;
  new_team_id: string | null;
}

export interface RosterSummaryCounts {
  hadir: number;
  backup: number;
  off: number;
  full: number;
  solo: number;
  absen: number;
  totalActiveTech: number;
}

interface RosterHarianTabProps {
  selectedDate: string;
  onChangeDate: (ymd: string) => void;
  onSummaryChange: (summary: RosterSummaryCounts) => void;
}

const ATTENDANCE_ACTIVE_CLS: Record<RosterStatus, string> = {
  HADIR: 'bg-success text-[#0a2e28] border-success shadow-xs font-bold',
  BACKUP: 'bg-primary text-white border-primary shadow-xs font-bold',
  IZIN: 'bg-warning text-[#2b1d00] border-warning shadow-xs font-bold',
  SAKIT: 'bg-error text-white border-error shadow-xs font-bold',
  CUTI: 'bg-[#8754ec] text-white border-[#8754ec] shadow-xs font-bold',
  OFF: 'bg-slate-600 text-white border-slate-600 shadow-xs font-bold',
};

const TEAM_BADGE_CLS: Record<TeamRosterCode, string> = {
  FULL: 'bg-lightsuccess text-successemphasis dark:text-success border-success/30',
  SOLO: 'bg-lightwarning text-warningemphasis dark:text-warning border-warning/30',
  ABSEN: 'bg-lighterror text-error border-error/35',
  BELUM: 'bg-muted text-muted-foreground border-border',
  KOSONG: 'bg-muted/60 text-muted-foreground border-border/70',
};

const RosterHarianTab = ({
  selectedDate,
  onChangeDate,
  onSummaryChange,
}: RosterHarianTabProps) => {
  const {
    teams,
    teknisi,
    teamMembers,
    rosterHistory,
    lookups,
    markLocalWrite,
    upsertLocalRosterForDate,
  } = useKawalData();
  const { session, canManage, isServiceArea, userServiceArea } = useAuth();

  // STRICT PER-DATE & PER-TECHNICIAN STATE: attendanceByDate[tanggal][teknisiId]
  // Memastikan perubahan status 1 teknisi TIDAK PERNAH mempengaruhi teknisi lain atau tanggal lain.
  const [attendanceByDate, setAttendanceByDate] = useState<
    Record<string, Record<string, RosterDraftEntry>>
  >({});
  const [teamChangesByDate, setTeamChangesByDate] = useState<
    Record<string, Record<string, TeamChangeEntry>>
  >({});

  const [savedRosterTab] = useState(() =>
    loadSessionFilter<{ selectedSAs: string[]; searchText: string }>('roster_harian'),
  );
  const [selectedSAs, setSelectedSAs] = useState<string[]>(() =>
    isServiceArea && userServiceArea
      ? [userServiceArea]
      : Array.isArray(savedRosterTab?.selectedSAs)
        ? savedRosterTab.selectedSAs
        : [],
  );
  const [searchText, setSearchText] = useState(() => savedRosterTab?.searchText ?? '');

  useEffect(() => {
    saveSessionFilter('roster_harian', {
      selectedSAs: isServiceArea ? [] : selectedSAs,
      searchText,
    });
  }, [isServiceArea, selectedSAs, searchText]);
  const [loadingDate, setLoadingDate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);

  useEffect(() => {
    if (isServiceArea && userServiceArea) setSelectedSAs([userServiceArea]);
  }, [isServiceArea, userServiceArea]);

  const seedDraftForDate = (dateStr: string, rows: RosterRecord[]) => {
    const map: Record<string, RosterDraftEntry> = {};
    rows.forEach((r) => {
      if (!r.teknisi_id) return;
      map[r.teknisi_id] = {
        tim_id: r.tim_id || null,
        status_hadir: normalizeRosterStatus(r.status_hadir),
        catatan: r.catatan || '',
      };
    });
    setAttendanceByDate((prev) => ({ ...prev, [dateStr]: map }));
    setTeamChangesByDate((prev) => ({ ...prev, [dateStr]: {} }));
  };

  // Load roster from Supabase whenever selectedDate changes (or initial hydrate from rosterHistory)
  useEffect(() => {
    let active = true;
    const cached = rosterHistory.filter((r) => String(r.tanggal || '').slice(0, 10) === selectedDate);
    if (cached.length > 0 && !attendanceByDate[selectedDate]) {
      seedDraftForDate(selectedDate, cached);
    }

    setLoadingDate(true);
    fetchRosterByDate(selectedDate)
      .then((rows) => {
        if (!active) return;
        seedDraftForDate(selectedDate, rows);
        upsertLocalRosterForDate(selectedDate, rows);
      })
      .catch((err) => {
        if (!active) return;
        toast.error(err instanceof Error ? err.message : 'Gagal memuat roster tanggal terpilih.');
      })
      .finally(() => {
        if (active) setLoadingDate(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  const currentDateDraft = useMemo(
    () => attendanceByDate[selectedDate] || {},
    [attendanceByDate, selectedDate],
  );

  const effectiveSAs = useMemo(
    () => (isServiceArea && userServiceArea ? [userServiceArea] : selectedSAs),
    [isServiceArea, userServiceArea, selectedSAs],
  );

  const scopedTeams = useMemo(
    () =>
      teams
        .filter((t) => t.is_active !== false)
        .filter((t) => (!isServiceArea ? true : t.homebase_sa === userServiceArea)),
    [teams, isServiceArea, userServiceArea],
  );

  const scopedActiveTechs = useMemo(
    () =>
      teknisi
        .filter((t) => t.is_active !== false)
        .filter((t) => (!isServiceArea ? true : getTeknisiSA(t, lookups) === userServiceArea)),
    [teknisi, isServiceArea, userServiceArea, lookups],
  );

  const draftRosterArray = useMemo<RosterRecord[]>(() => {
    const out: RosterRecord[] = [];
    Object.entries(currentDateDraft).forEach(([teknisi_id, entry]) => {
      if (!entry.status_hadir) return;
      out.push({
        tanggal: selectedDate,
        teknisi_id,
        tim_id: entry.tim_id,
        status_hadir: entry.status_hadir,
        catatan: entry.catatan || null,
      });
    });
    return out;
  }, [currentDateDraft, selectedDate]);

  // Compute live summary metrics for selected date
  const summaryCounts = useMemo<RosterSummaryCounts>(() => {
    let hadir = 0;
    let backup = 0;
    let off = 0;
    scopedActiveTechs.forEach((t) => {
      const entry = currentDateDraft[t.id];
      if (!entry?.status_hadir) return;
      if (entry.status_hadir === 'HADIR') hadir += 1;
      else if (entry.status_hadir === 'BACKUP') backup += 1;
      else off += 1;
    });

    let full = 0;
    let solo = 0;
    let absen = 0;
    scopedTeams.forEach((team) => {
      const st = computeTeamRosterStatus(
        team.id,
        draftRosterArray,
        teknisi,
        teamMembers,
        lookups.teamById,
      );
      if (st.code === 'FULL') full += 1;
      else if (st.code === 'SOLO') solo += 1;
      else if (st.code === 'ABSEN') absen += 1;
    });

    return { hadir, backup, off, full, solo, absen, totalActiveTech: scopedActiveTechs.length };
  }, [scopedActiveTechs, scopedTeams, currentDateDraft, draftRosterArray, teknisi, teamMembers, lookups.teamById]);

  useEffect(() => {
    onSummaryChange(summaryCounts);
  }, [summaryCounts, onSummaryChange]);

  // Per-technician isolated update handlers
  const handleSetStatus = (tekId: string, defaultTimId: string | null, status: RosterStatus) => {
    if (!canManage) return;
    setAttendanceByDate((prev) => {
      const dateMap = { ...(prev[selectedDate] || {}) };
      const existing = dateMap[tekId] || {
        tim_id: defaultTimId,
        status_hadir: '',
        catatan: '',
      };
      dateMap[tekId] = {
        ...existing,
        tim_id: existing.tim_id ?? defaultTimId,
        status_hadir: status,
      };
      return { ...prev, [selectedDate]: dateMap };
    });
  };

  const handleSetNote = (tekId: string, defaultTimId: string | null, note: string) => {
    if (!canManage) return;
    setAttendanceByDate((prev) => {
      const dateMap = { ...(prev[selectedDate] || {}) };
      const existing = dateMap[tekId] || {
        tim_id: defaultTimId,
        status_hadir: 'HADIR' as RosterStatus,
        catatan: '',
      };
      dateMap[tekId] = {
        ...existing,
        tim_id: existing.tim_id ?? defaultTimId,
        catatan: note,
      };
      return { ...prev, [selectedDate]: dateMap };
    });
  };

  const handleSetTeam = (tekId: string, newTimIdRaw: string) => {
    if (!canManage) return;
    const home = lookups.teamByTeknisi.get(tekId) || null;
    const existing = currentDateDraft[tekId];
    const previousTeamId = existing?.tim_id || home?.id || null;
    const nextTeamId = newTimIdRaw || null;

    setTeamChangesByDate((prev) => {
      const dateChanges = { ...(prev[selectedDate] || {}) };
      if (previousTeamId !== nextTeamId) {
        const prior = dateChanges[tekId];
        dateChanges[tekId] = {
          teknisi_id: tekId,
          home_team_id: home?.id || null,
          old_team_id: prior ? prior.old_team_id : previousTeamId,
          new_team_id: nextTeamId,
        };
      } else {
        delete dateChanges[tekId];
      }
      return { ...prev, [selectedDate]: dateChanges };
    });

    setAttendanceByDate((prev) => {
      const dateMap = { ...(prev[selectedDate] || {}) };
      const cur = dateMap[tekId] || {
        tim_id: home?.id || null,
        status_hadir: 'HADIR' as RosterStatus,
        catatan: '',
      };
      dateMap[tekId] = {
        ...cur,
        tim_id: nextTeamId,
      };
      return { ...prev, [selectedDate]: dateMap };
    });
  };

  const handleMarkAllPresent = () => {
    if (!canManage) return;
    setAttendanceByDate((prev) => {
      const dateMap = { ...(prev[selectedDate] || {}) };
      scopedActiveTechs.forEach((t) => {
        const home = lookups.teamByTeknisi.get(t.id);
        const existing = dateMap[t.id];
        dateMap[t.id] = {
          tim_id: existing?.tim_id || home?.id || null,
          status_hadir: 'HADIR',
          catatan: existing?.catatan || '',
        };
      });
      return { ...prev, [selectedDate]: dateMap };
    });
    toast.info(`Semua ${scopedActiveTechs.length} teknisi ditandai HADIR (klik Simpan Roster untuk menyimpan).`);
  };

  const handleCopyPrevDay = async () => {
    if (!canManage) return;
    setCopying(true);
    try {
      markLocalWrite();
      const res = await copyRosterFromPreviousDay(selectedDate);
      if (!res.sourceDate) {
        toast.info('Belum ada data roster pada tanggal sebelumnya.');
        return;
      }
      const refreshed = await fetchRosterByDate(selectedDate);
      seedDraftForDate(selectedDate, refreshed);
      upsertLocalRosterForDate(selectedDate, refreshed, true);
      toast.success(`Berhasil menyalin ${res.copied} data dari ${res.sourceDate}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyalin roster H-1.');
    } finally {
      setCopying(false);
    }
  };

  const handleSaveRoster = async () => {
    if (!canManage) return;
    const rowsToSave: Omit<RosterRecord, 'id' | 'tanggal'>[] = [];
    scopedActiveTechs.forEach((t) => {
      const draft = currentDateDraft[t.id];
      if (!draft || !draft.status_hadir) return;
      const home = lookups.teamByTeknisi.get(t.id);
      rowsToSave.push({
        teknisi_id: t.id,
        tim_id: draft.tim_id || home?.id || null,
        status_hadir: draft.status_hadir,
        catatan: draft.catatan.trim() || null,
      });
    });

    if (rowsToSave.length === 0) {
      toast.warning('Pilih status kehadiran minimal 1 teknisi terlebih dahulu.');
      return;
    }

    setSaving(true);
    try {
      markLocalWrite();
      await upsertRosterRows(selectedDate, rowsToSave);

      const dateChanges = Object.values(teamChangesByDate[selectedDate] || {}).filter(
        (c) => c.old_team_id !== c.new_team_id,
      );
      if (dateChanges.length > 0) {
        await insertRosterAssignmentHistory(
          dateChanges.map((c) => ({
            tanggal: selectedDate,
            teknisi_id: String(c.teknisi_id),
            home_team_id: c.home_team_id ? String(c.home_team_id) : null,
            old_team_id: c.old_team_id ? String(c.old_team_id) : null,
            new_team_id: c.new_team_id ? String(c.new_team_id) : null,
            changed_by: session?.user?.id ? String(session.user.id) : null,
          })),
        );
      }

      setTeamChangesByDate((prev) => ({ ...prev, [selectedDate]: {} }));
      upsertLocalRosterForDate(
        selectedDate,
        rowsToSave.map((r) => ({ ...r, tanggal: selectedDate })),
        true,
      );
      toast.success(`Roster ${selectedDate} berhasil disimpan (${rowsToSave.length} teknisi).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan roster.');
    } finally {
      setSaving(false);
    }
  };

  const saOptions = useMemo<ComboboxOption[]>(
    () => SA_LIST.map((sa) => ({ value: sa, label: sa })),
    [],
  );

  // Build grouped team rows + unmapped technicians
  const groupedTeams = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return scopedTeams
      .filter((tim) => effectiveSAs.length === 0 || effectiveSAs.includes(tim.homebase_sa))
      .map((tim) => {
        const members = scopedActiveTechs
          .filter((t) => {
            const draft = currentDateDraft[t.id];
            const effTimId = draft?.tim_id || lookups.teamByTeknisi.get(t.id)?.id || null;
            return effTimId === tim.id;
          })
          .map((t) => {
            const home = lookups.teamByTeknisi.get(t.id);
            const homeMem = home
              ? (lookups.teamMembersMap.get(home.id) || []).find((m) => m.teknisi_id === t.id)
              : null;
            return {
              ...t,
              peran: homeMem?.peran || 'ANGGOTA',
              homeTeamName: home?.nama_tim || 'Tanpa Tim',
            };
          });

        const homeMembers = (lookups.teamMembersMap.get(tim.id) || []).filter(
          (m) => m.is_active !== false,
        );
        const status = computeTeamRosterStatus(
          tim.id,
          draftRosterArray,
          teknisi,
          teamMembers,
          lookups.teamById,
        );

        return { tim, members, homeMembers, status };
      })
      .filter(({ tim, members }) => {
        if (!q) return true;
        return (
          tim.nama_tim.toLowerCase().includes(q) ||
          members.some(
            (m) =>
              m.nama.toLowerCase().includes(q) || String(m.nik || '').toLowerCase().includes(q),
          )
        );
      });
  }, [
    scopedTeams,
    effectiveSAs,
    searchText,
    scopedActiveTechs,
    currentDateDraft,
    lookups,
    draftRosterArray,
    teknisi,
    teamMembers,
  ]);

  const unmappedTechs = useMemo(() => {
    if (effectiveSAs.length > 0 && !isServiceArea) return [];
    const q = searchText.trim().toLowerCase();
    const mappedIds = new Set(teamMembers.map((m) => m.teknisi_id));
    return scopedActiveTechs
      .filter((t) => !mappedIds.has(t.id) && !currentDateDraft[t.id]?.tim_id)
      .filter(
        (t) =>
          !q ||
          t.nama.toLowerCase().includes(q) ||
          String(t.nik || '').toLowerCase().includes(q),
      );
  }, [effectiveSAs, isServiceArea, searchText, teamMembers, scopedActiveTechs, currentDateDraft]);

  return (
    <CardBox className="p-0 overflow-hidden">
      {/* Toolbar: Date Picker, SA Filter, Action Buttons */}
      <div className="p-5 border-b border-border flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <SingleDatePicker
            valueYmd={selectedDate}
            onChangeYmd={onChangeDate}
            className="w-44"
          />
          <div className="w-52">
            <MultiSelectCombobox
              options={saOptions}
              selected={effectiveSAs}
              disabled={isServiceArea}
              onChange={setSelectedSAs}
              placeholder="Service Area"
            />
          </div>
          {loadingDate && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              <span>Memuat...</span>
            </span>
          )}
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={copying || saving}
              onClick={() => void handleCopyPrevDay()}
              className="h-9 text-xs gap-1.5 border-input text-foreground hover:bg-lightprimary hover:text-primary"
            >
              {copying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />}
              <span>Salin H-1</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={handleMarkAllPresent}
              className="h-9 text-xs gap-1.5 border-input text-foreground hover:bg-lightsuccess hover:text-successemphasis"
            >
              <CheckCheck className="h-3.5 w-3.5 text-success" />
              <span>Semua Hadir</span>
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={() => void handleSaveRoster()}
              className="h-9 text-xs gap-1.5 px-4 shadow-sm"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>Simpan Roster</span>
            </Button>
          </div>
        )}
      </div>

      {/* Table Sub-header: Title + Search */}
      <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h3 className="card-title">Daftar Kehadiran Tim</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Status &amp; warna kehadiran tersimpan per teknisi dan per tanggal secara independen.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
          <Input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Cari tim / teknisi / NIK..."
            className="h-[38px] pl-8 pr-8 text-xs"
          />
          {searchText && (
            <button
              type="button"
              aria-label="Hapus pencarian"
              onClick={() => setSearchText('')}
              className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-error"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Roster Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-muted/70 border-b border-border text-muted-foreground font-bold text-[11px] uppercase tracking-wider">
            <tr>
              <th className="py-3.5 px-4 min-w-[165px]">Tim &amp; Status</th>
              <th className="py-3.5 px-4 min-w-[115px]">Service Area</th>
              <th className="py-3.5 px-4 min-w-[210px]">Teknisi &amp; Penugasan Harian</th>
              <th className="py-3.5 px-4 min-w-[350px]">Kehadiran</th>
              <th className="py-3.5 px-4 min-w-[185px]">Catatan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loadingDate && groupedTeams.length === 0 ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  {Array.from({ length: 5 }).map((__, c) => (
                    <td key={c} className="py-3.5 px-4">
                      <Skeleton className="h-4 w-full" />
                    </td>
                  ))}
                </tr>
              ))
            ) : groupedTeams.length === 0 && unmappedTechs.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-muted-foreground">
                  Belum ada data tim atau teknisi yang cocok.
                </td>
              </tr>
            ) : (
              <>
                {groupedTeams.map(({ tim, members, homeMembers, status }) => {
                  if (members.length === 0) {
                    const movedLabels = homeMembers.map((hm) => {
                      const targetId = currentDateDraft[hm.teknisi_id]?.tim_id;
                      const targetTeam = targetId ? lookups.teamById.get(targetId)?.nama_tim : null;
                      return targetTeam ? `${hm.nama} → ${targetTeam}` : hm.nama;
                    });
                    const isMoved = homeMembers.length > 0;
                    return (
                      <tr key={tim.id} className="bg-muted/20 opacity-85 border-t-2 border-border">
                        <td className="py-3 px-4">
                          <div className="font-bold text-foreground">{tim.nama_tim}</div>
                          <span
                            className={`mt-1 inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              isMoved
                                ? 'bg-lightprimary text-primary border-primary/30'
                                : TEAM_BADGE_CLS[status.code]
                            }`}
                          >
                            {isMoved ? 'DIPINDAH' : status.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-semibold text-foreground">{tim.homebase_sa}</td>
                        <td colSpan={3} className="py-3 px-4 text-muted-foreground text-[11.5px]">
                          {isMoved ? (
                            <span>
                              Dipindahkan hari ini:{' '}
                              <strong className="text-foreground">{movedLabels.join(', ')}</strong>
                            </span>
                          ) : (
                            'Belum ada teknisi yang dipetakan.'
                          )}
                        </td>
                      </tr>
                    );
                  }

                  return members.map((m, idx) => {
                    const draft = currentDateDraft[m.id] || {
                      tim_id: null,
                      status_hadir: '' as const,
                      catatan: '',
                    };
                    const activeStatus = draft.status_hadir;
                    const homeId = lookups.teamByTeknisi.get(m.id)?.id || '';
                    const effectiveTimVal = draft.tim_id || homeId;

                    return (
                      <tr
                        key={`${tim.id}-${m.id}`}
                        className={`hover:bg-lightprimary/35 transition-colors ${
                          idx === 0 ? 'border-t-2 border-border' : ''
                        }`}
                      >
                        <td className="py-3 px-4 align-middle">
                          {idx === 0 ? (
                            <>
                              <div className="font-bold text-foreground">{tim.nama_tim}</div>
                              <span
                                className={`mt-1 inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${TEAM_BADGE_CLS[status.code]}`}
                              >
                                {status.label}
                              </span>
                            </>
                          ) : (
                            <span className="text-[11px] text-muted-foreground pl-2">
                              ↳ {tim.nama_tim}
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-4 align-middle">
                          {idx === 0 && (
                            <div className="font-semibold text-foreground">{tim.homebase_sa}</div>
                          )}
                        </td>

                        <td className="py-3 px-4 align-middle">
                          <div className="font-semibold text-foreground">{m.nama}</div>
                          <div className="text-[10.5px] text-muted-foreground font-mono">
                            {m.nik || '-'} • {m.peran}
                            {m.homeTeamName !== tim.nama_tim && ` • Home: ${m.homeTeamName}`}
                          </div>
                          <select
                            disabled={!canManage}
                            value={effectiveTimVal}
                            aria-label={`Penugasan tim harian ${m.nama}`}
                            onChange={(e) => handleSetTeam(m.id, e.target.value)}
                            className="mt-1.5 w-full max-w-[195px] h-7 px-2 pr-7 rounded-md border border-input bg-card text-[11px] text-foreground focus:border-primary focus:outline-none disabled:opacity-60"
                          >
                            <option value="">Ikuti Mapping Tim</option>
                            {scopedTeams.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.nama_tim}
                              </option>
                            ))}
                          </select>
                        </td>

                        <td className="py-3 px-4 align-middle">
                          <div
                            className="flex flex-wrap gap-1.5"
                            role="group"
                            aria-label={`Status kehadiran ${m.nama}`}
                          >
                            {ROSTER_STATUSES.map((sv) => {
                              const isSelected = activeStatus === sv;
                              return (
                                <button
                                  key={sv}
                                  type="button"
                                  disabled={!canManage}
                                  aria-pressed={isSelected}
                                  onClick={() => handleSetStatus(m.id, tim.id, sv)}
                                  className={`px-2.5 py-1.5 rounded-lg text-[10.5px] border transition-all disabled:opacity-60 disabled:cursor-not-allowed ${
                                    isSelected
                                      ? ATTENDANCE_ACTIVE_CLS[sv]
                                      : 'bg-card text-muted-foreground border-border hover:border-primary/60 hover:text-primary font-medium'
                                  }`}
                                >
                                  {sv}
                                </button>
                              );
                            })}
                          </div>
                        </td>

                        <td className="py-3 px-4 align-middle">
                          <Input
                            disabled={!canManage}
                            value={draft.catatan}
                            onChange={(e) => handleSetNote(m.id, tim.id, e.target.value)}
                            placeholder="Catatan..."
                            className="h-8 text-xs"
                          />
                        </td>
                      </tr>
                    );
                  });
                })}

                {/* Teknisi tanpa tim */}
                {unmappedTechs.map((t, idx) => {
                  const draft = currentDateDraft[t.id] || {
                    tim_id: null,
                    status_hadir: '' as const,
                    catatan: '',
                  };
                  const activeStatus = draft.status_hadir;
                  return (
                    <tr
                      key={`unmapped-${t.id}`}
                      className={`hover:bg-lightprimary/35 transition-colors ${
                        idx === 0 ? 'border-t-2 border-border' : ''
                      }`}
                    >
                      <td className="py-3 px-4 align-middle">
                        {idx === 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-muted border border-border text-[10px] font-bold text-muted-foreground">
                            TANPA TIM
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 align-middle text-muted-foreground">
                        {getTeknisiSA(t, lookups) || '—'}
                      </td>
                      <td className="py-3 px-4 align-middle">
                        <div className="font-semibold text-foreground">{t.nama}</div>
                        <div className="text-[10.5px] text-muted-foreground font-mono">
                          {t.nik || '-'}
                        </div>
                        <select
                          disabled={!canManage}
                          value={draft.tim_id || ''}
                          aria-label={`Penugasan tim harian ${t.nama}`}
                          onChange={(e) => handleSetTeam(t.id, e.target.value)}
                          className="mt-1.5 w-full max-w-[195px] h-7 px-2 pr-7 rounded-md border border-input bg-card text-[11px] text-foreground focus:border-primary focus:outline-none disabled:opacity-60"
                        >
                          <option value="">Tanpa Tim</option>
                          {scopedTeams.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.nama_tim}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4 align-middle">
                        <div className="flex flex-wrap gap-1.5">
                          {ROSTER_STATUSES.map((sv) => {
                            const isSelected = activeStatus === sv;
                            return (
                              <button
                                key={sv}
                                type="button"
                                disabled={!canManage}
                                aria-pressed={isSelected}
                                onClick={() => handleSetStatus(t.id, null, sv)}
                                className={`px-2.5 py-1.5 rounded-lg text-[10.5px] border transition-all disabled:opacity-60 disabled:cursor-not-allowed ${
                                  isSelected
                                    ? ATTENDANCE_ACTIVE_CLS[sv]
                                    : 'bg-card text-muted-foreground border-border hover:border-primary/60 hover:text-primary font-medium'
                                }`}
                              >
                                {sv}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-middle">
                        <Input
                          disabled={!canManage}
                          value={draft.catatan}
                          onChange={(e) => handleSetNote(t.id, null, e.target.value)}
                          placeholder="Catatan..."
                          className="h-8 text-xs"
                        />
                      </td>
                    </tr>
                  );
                })}
              </>
            )}
          </tbody>
        </table>
      </div>
    </CardBox>
  );
};

export function isPresentStatus(st: RosterStatus | ''): boolean {
  return Boolean(st && PRESENT_STATUSES.has(st));
}

export default RosterHarianTab;
