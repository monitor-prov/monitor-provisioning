import { useEffect, useMemo, useState } from 'react';
import { Loader2, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import CardBox from 'src/components/shared/CardBox';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import { Badge } from 'src/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'src/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'src/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from 'src/components/ui/alert-dialog';
import {
  MultiSelectCombobox,
  SearchableSelect,
  type ComboboxOption,
} from 'src/components/shared/MultiSelectCombobox';
import { useKawalData } from 'src/context/KawalDataContext';
import { useAuth } from 'src/context/AuthContext';
import { normalizeSAName, SA_LIST } from 'src/lib/kawal-logic';
import { getTeknisiSA } from 'src/lib/team-helpers';
import {
  createTeam,
  deleteTeam,
  saveTeamMembers,
  updateTeam,
} from 'src/services/supabase/teams.service';
import { loadSessionFilter, saveSessionFilter } from 'src/lib/filter-session';
import type { TeamRecord } from 'src/types/kawal';

const MappingTimTab = () => {
  const { teams, teknisi, lookups, reloadMasterData, markLocalWrite } = useKawalData();
  const { canManage, isServiceArea, userServiceArea } = useAuth();

  const [savedMapping] = useState(() =>
    loadSessionFilter<{ selectedSAs: string[]; searchText: string }>('mapping_tim'),
  );
  const [selectedSAs, setSelectedSAs] = useState<string[]>(() =>
    isServiceArea && userServiceArea
      ? [userServiceArea]
      : Array.isArray(savedMapping?.selectedSAs)
        ? savedMapping.selectedSAs
        : [],
  );
  const [searchText, setSearchText] = useState(() => savedMapping?.searchText ?? '');

  useEffect(() => {
    saveSessionFilter('mapping_tim', {
      selectedSAs: isServiceArea ? [] : selectedSAs,
      searchText,
    });
  }, [isServiceArea, selectedSAs, searchText]);

  // Add/Edit Dialog State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editTeam, setEditTeam] = useState<TeamRecord | null>(null);
  const [namaTim, setNamaTim] = useState('');
  const [homebaseSa, setHomebaseSa] = useState<string>('SA TEGAL');
  const [mitra, setMitra] = useState('');
  const [member1, setMember1] = useState('');
  const [member2, setMember2] = useState('');
  const [saving, setSaving] = useState(false);

  // Delete AlertDialog State
  const [deleteTarget, setDeleteTarget] = useState<TeamRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const effectiveSAs = isServiceArea && userServiceArea ? [userServiceArea] : selectedSAs;

  const saOptions = useMemo<ComboboxOption[]>(
    () => SA_LIST.map((sa) => ({ value: sa, label: sa })),
    [],
  );

  const scopedTeams = useMemo(
    () =>
      teams.filter((t) =>
        isServiceArea && userServiceArea ? t.homebase_sa === userServiceArea : true,
      ),
    [teams, isServiceArea, userServiceArea],
  );

  const scopedActiveTechs = useMemo(
    () =>
      teknisi
        .filter((t) => t.is_active !== false)
        .filter((t) =>
          isServiceArea && userServiceArea ? getTeknisiSA(t, lookups) === userServiceArea : true,
        ),
    [teknisi, isServiceArea, userServiceArea, lookups],
  );

  const filteredTeams = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return scopedTeams.filter((t) => {
      if (effectiveSAs.length > 0 && !effectiveSAs.includes(t.homebase_sa)) return false;
      if (!q) return true;
      const membersStr = (lookups.teamMembersMap.get(t.id) || []).map((m) => m.nama).join(' ');
      return `${t.nama_tim} ${t.homebase_sa} ${t.mitra || ''} ${membersStr}`
        .toLowerCase()
        .includes(q);
    });
  }, [scopedTeams, effectiveSAs, searchText, lookups]);

  const tekOptions = useMemo<ComboboxOption[]>(
    () =>
      scopedActiveTechs.map((t) => {
        const owner = lookups.teamByTeknisi.get(t.id);
        const note = owner && owner.id !== editTeam?.id ? ` (${owner.nama_tim})` : '';
        return {
          value: t.id,
          label: `${t.nama}${t.nik ? ` - ${t.nik}` : ''}${note}`,
        };
      }),
    [scopedActiveTechs, lookups, editTeam],
  );

  const openModal = (team: TeamRecord | null) => {
    setEditTeam(team);
    setNamaTim(team?.nama_tim || '');
    setHomebaseSa(
      isServiceArea && userServiceArea
        ? userServiceArea
        : team?.homebase_sa
          ? normalizeSAName(team.homebase_sa)
          : 'SA TEGAL',
    );
    setMitra(team?.mitra || '');
    const members = team ? lookups.teamMembersMap.get(team.id) || [] : [];
    setMember1(members[0]?.teknisi_id || '');
    setMember2(members[1]?.teknisi_id || '');
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanName = namaTim.trim().toUpperCase();
    if (!cleanName) {
      toast.warning('Nama tim wajib diisi.');
      return;
    }
    if (member1 && member2 && member1 === member2) {
      toast.warning('Teknisi 1 dan Teknisi 2 tidak boleh sama.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        nama_tim: cleanName,
        homebase_sa: isServiceArea && userServiceArea ? userServiceArea : homebaseSa,
        mitra: mitra.trim() || null,
        is_active: true,
      };
      const memberIds = [member1, member2].filter(Boolean);

      markLocalWrite();
      let timId = editTeam?.id;
      if (timId) {
        await updateTeam(timId, payload);
      } else {
        const created = await createTeam(payload);
        timId = created.id;
      }
      if (timId) {
        await saveTeamMembers(timId, memberIds);
      }

      setDialogOpen(false);
      await reloadMasterData('teams', true);
      toast.success(`Tim ${cleanName} berhasil disimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan tim.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      markLocalWrite();
      await deleteTeam(deleteTarget.id);
      const deletedName = deleteTarget.nama_tim;
      setDeleteTarget(null);
      await reloadMasterData('teams', true);
      toast.success(`Tim ${deletedName} dihapus dari database.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus tim.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <CardBox className="p-0 overflow-hidden">
        <div className="p-5 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="w-52">
              <MultiSelectCombobox
                options={saOptions}
                selected={effectiveSAs}
                disabled={isServiceArea}
                onChange={setSelectedSAs}
                placeholder="Service Area"
              />
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Cari tim, mitra, teknisi..."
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

          {canManage && (
            <Button
              type="button"
              size="sm"
              onClick={() => openModal(null)}
              className="h-9 text-xs gap-1.5 px-4 shadow-sm"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Tim</span>
            </Button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-muted/70 border-b border-border text-muted-foreground font-bold text-[11px] uppercase tracking-wider">
              <tr>
                <th className="py-3.5 px-4 w-10 text-center">No</th>
                <th className="py-3.5 px-4 min-w-[155px]">Nama Tim</th>
                <th className="py-3.5 px-4 min-w-[120px]">Service Area</th>
                <th className="py-3.5 px-4 min-w-[115px]">Mitra</th>
                <th className="py-3.5 px-4 w-24 text-center">Tipe</th>
                <th className="py-3.5 px-4 min-w-[175px]">Teknisi 1 (Leader)</th>
                <th className="py-3.5 px-4 min-w-[175px]">Teknisi 2 / Lainnya</th>
                <th className="py-3.5 px-4 w-24">Status</th>
                {canManage && <th className="py-3.5 px-4 text-right min-w-[95px]">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredTeams.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 9 : 8} className="py-12 text-center text-muted-foreground">
                    Belum ada mapping tim. Klik Tambah Tim untuk membuat komposisi tim baru.
                  </td>
                </tr>
              ) : (
                filteredTeams.map((t, idx) => {
                  const members = lookups.teamMembersMap.get(t.id) || [];
                  const m1 = members[0] || null;
                  const restMembers = members.slice(1);
                  const tipeBadge =
                    members.length >= 2 ? (
                      <Badge variant="lightPrimary" className="text-[10px] font-bold">
                        {members.length === 2 ? 'PAIR' : `TIM (${members.length})`}
                      </Badge>
                    ) : members.length === 1 ? (
                      <Badge variant="lightWarning" className="text-[10px] font-bold">
                        SINGLE
                      </Badge>
                    ) : (
                      <Badge variant="gray" className="text-[10px] font-bold">
                        KOSONG
                      </Badge>
                    );

                  return (
                    <tr key={t.id} className="hover:bg-lightprimary/35 transition-colors">
                      <td className="py-3 px-4 text-center font-mono text-muted-foreground tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4 font-bold text-foreground">{t.nama_tim}</td>
                      <td className="py-3 px-4 font-semibold text-foreground">{t.homebase_sa}</td>
                      <td className="py-3 px-4 text-muted-foreground">{t.mitra || '—'}</td>
                      <td className="py-3 px-4 text-center">{tipeBadge}</td>
                      <td className="py-3 px-4">
                        {m1 ? (
                          <>
                            <div className="font-semibold text-foreground">{m1.nama}</div>
                            <div className="text-[10.5px] font-mono text-muted-foreground">
                              {m1.nik || '-'}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 space-y-1">
                        {restMembers.length > 0 ? (
                          restMembers.map((rm) => (
                            <div key={rm.teknisi_id}>
                              <div className="font-semibold text-foreground">{rm.nama}</div>
                              <div className="text-[10.5px] font-mono text-muted-foreground">
                                {rm.nik || '-'}
                              </div>
                            </div>
                          ))
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <Badge
                          variant={t.is_active !== false ? 'lightSuccess' : 'gray'}
                          className="text-[10px] font-bold"
                        >
                          {t.is_active !== false ? 'AKTIF' : 'OFF'}
                        </Badge>
                      </td>
                      {canManage && (
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openModal(t)}
                              aria-label={`Edit ${t.nama_tim}`}
                              className="w-7 h-7 rounded-lg border border-border bg-muted text-muted-foreground hover:bg-primary hover:border-primary hover:text-white inline-flex items-center justify-center transition-colors"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(t)}
                              aria-label={`Hapus ${t.nama_tim}`}
                              className="w-7 h-7 rounded-lg border border-border bg-muted text-muted-foreground hover:bg-error hover:border-error hover:text-white inline-flex items-center justify-center transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CardBox>

      {/* Add / Edit Team Modal */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>{editTeam ? 'Edit Tim' : 'Tambah Tim'}</DialogTitle>
            <DialogDescription className="text-xs">
              Atur nama tim, Service Area, mitra, dan komposisi anggota teknisi.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 mt-1">
            <div className="space-y-1.5">
              <Label htmlFor="tmNamaInput" className="text-xs font-semibold">
                Nama Tim
              </Label>
              <Input
                id="tmNamaInput"
                required
                value={namaTim}
                onChange={(e) => setNamaTim(e.target.value)}
                placeholder="TIM TEG 01"
                className="h-10 text-xs uppercase"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Service Area</Label>
              <Select
                value={homebaseSa}
                onValueChange={setHomebaseSa}
                disabled={isServiceArea}
              >
                <SelectTrigger className="w-full h-10 text-xs">
                  <SelectValue placeholder="Pilih Service Area" />
                </SelectTrigger>
                <SelectContent>
                  {SA_LIST.map((sa) => (
                    <SelectItem key={sa} value={sa}>
                      {sa}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tmMitraInput" className="text-xs font-semibold">
                Mitra
              </Label>
              <Input
                id="tmMitraInput"
                value={mitra}
                onChange={(e) => setMitra(e.target.value)}
                placeholder="TA / PT ..."
                className="h-10 text-xs"
              />
            </div>

            <div className="pt-3 border-t border-border space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Teknisi 1 (Leader)</Label>
                <SearchableSelect
                  options={tekOptions}
                  value={member1}
                  onChange={setMember1}
                  placeholder="Pilih Teknisi 1"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Teknisi 2 (Opsional)</Label>
                <SearchableSelect
                  options={tekOptions}
                  value={member2}
                  onChange={setMember2}
                  placeholder="Kosongkan jika Single"
                />
              </div>
            </div>

            <DialogFooter className="pt-3 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saving}
              >
                Batal
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Simpan</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation AlertDialog (No native window.confirm) */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus {deleteTarget?.nama_tim}?</AlertDialogTitle>
            <AlertDialogDescription>
              Relasi anggota pada <code>tim_anggota</code> dan data tim pada <code>master_tim</code>{' '}
              akan dihapus permanen dari database. Order historis tetap tersimpan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
              className="bg-error hover:bg-erroremphasis text-white"
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Ya, Hapus</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default MappingTimTab;
