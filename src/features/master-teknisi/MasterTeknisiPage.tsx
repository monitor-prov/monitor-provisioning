import { useEffect, useMemo, useState } from 'react';
import { Loader2, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import BreadcrumbComp from 'src/layouts/full/shared/breadcrumb/BreadcrumbComp';
import CardBox from 'src/components/shared/CardBox';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import { Badge } from 'src/components/ui/badge';
import { Switch } from 'src/components/ui/switch';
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
import { useKawalData } from 'src/context/KawalDataContext';
import { useAuth } from 'src/context/AuthContext';
import { SA_LIST } from 'src/lib/kawal-logic';
import { getTeknisiSA } from 'src/lib/team-helpers';
import {
  createTechnician,
  deleteTechnician,
  updateTechnician,
} from 'src/services/supabase/technicians.service';
import { loadSessionFilter, saveSessionFilter } from 'src/lib/filter-session';
import type { TechnicianRecord } from 'src/types/kawal';

const MasterTeknisiPage = () => {
  const { teknisi, teamMembers, lookups, reloadMasterData, markLocalWrite } = useKawalData();
  const { canManage, isServiceArea, userServiceArea } = useAuth();

  const [savedTek] = useState(() => loadSessionFilter<{ searchText: string }>('master_teknisi'));
  const [searchText, setSearchText] = useState(() => savedTek?.searchText ?? '');

  useEffect(() => {
    saveSessionFilter('master_teknisi', { searchText });
  }, [searchText]);

  // Form Dialog State
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editTek, setEditTek] = useState<TechnicianRecord | null>(null);
  const [nik, setNik] = useState('');
  const [nama, setNama] = useState('');
  const [serviceArea, setServiceArea] = useState('SA TEGAL');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Delete AlertDialog State
  const [deleteTarget, setDeleteTarget] = useState<TechnicianRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const scopedTeknisi = useMemo(
    () =>
      teknisi.filter((t) =>
        isServiceArea && userServiceArea ? getTeknisiSA(t, lookups) === userServiceArea : true,
      ),
    [teknisi, isServiceArea, userServiceArea, lookups],
  );

  const filteredList = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return scopedTeknisi;
    return scopedTeknisi.filter((t) => {
      const tim = lookups.teamByTeknisi.get(t.id);
      const hay = `${t.nik || ''} ${t.nama || ''} ${getTeknisiSA(t, lookups)} ${tim?.nama_tim || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [scopedTeknisi, searchText, lookups]);

  const openModal = (tek: TechnicianRecord | null) => {
    setEditTek(tek);
    setNik(tek?.nik || '');
    setNama(tek?.nama || '');
    setServiceArea(
      isServiceArea && userServiceArea
        ? userServiceArea
        : tek
          ? getTeknisiSA(tek, lookups) || 'SA TEGAL'
          : 'SA TEGAL',
    );
    setIsActive(tek ? tek.is_active !== false : true);
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanName = nama.trim().toUpperCase();
    if (!cleanName) {
      toast.warning('Nama teknisi wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        nik: nik.trim() || null,
        nama: cleanName,
        service_area: isServiceArea && userServiceArea ? userServiceArea : serviceArea,
        is_active: isActive,
      };
      markLocalWrite();
      if (editTek) {
        await updateTechnician(editTek.id, payload);
      } else {
        await createTechnician(payload);
      }
      setDialogOpen(false);
      await reloadMasterData('teknisi', true);
      toast.success(`Data teknisi ${cleanName} tersimpan.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan teknisi.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      markLocalWrite();
      await deleteTechnician(deleteTarget.id);
      const deletedName = deleteTarget.nama;
      setDeleteTarget(null);
      await reloadMasterData('teknisi', true);
      toast.success(`Teknisi ${deletedName} dihapus.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus teknisi.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      <BreadcrumbComp
        title="Master Teknisi"
        subtitle="Kelola master data teknisi, NIK, Service Area, tim penugasan, dan status keaktifan."
        items={[{ title: 'Home', to: '/' }, { title: 'Teknisi' }]}
      />

      <CardBox className="p-0 overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="card-title">Daftar Teknisi</h3>
              <Badge variant="lightPrimary" className="font-mono text-xs tabular-nums">
                {filteredList.length}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Daftar teknisi beserta Service Area dan tim penugasan aktif
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-none sm:w-64">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Cari NIK, nama, SA, tim..."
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
            {canManage && (
              <Button
                type="button"
                size="sm"
                onClick={() => openModal(null)}
                className="h-[38px] px-4 text-xs gap-1.5 shadow-sm shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>Tambah Teknisi</span>
              </Button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-muted/70 border-b border-border text-muted-foreground font-bold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="py-3.5 px-4 w-12 text-center">No</th>
                <th className="py-3.5 px-4">NIK</th>
                <th className="py-3.5 px-4">Nama Teknisi</th>
                <th className="py-3.5 px-4">Service Area</th>
                <th className="py-3.5 px-4">Tim</th>
                <th className="py-3.5 px-4">Status</th>
                {canManage && <th className="py-3.5 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredList.length === 0 ? (
                <tr>
                  <td
                    colSpan={canManage ? 7 : 6}
                    className="py-12 text-center text-muted-foreground"
                  >
                    {searchText
                      ? 'Teknisi tidak ditemukan.'
                      : 'Belum ada data teknisi terdaftar.'}
                  </td>
                </tr>
              ) : (
                filteredList.map((t, idx) => {
                  const tim = lookups.teamByTeknisi.get(t.id);
                  const rel = teamMembers.find((m) => m.teknisi_id === t.id);
                  const saName = getTeknisiSA(t, lookups);
                  return (
                    <tr key={t.id} className="hover:bg-lightprimary/35 transition-colors">
                      <td className="py-3 px-4 text-center font-mono text-muted-foreground tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4 font-mono text-muted-foreground">{t.nik || '-'}</td>
                      <td className="py-3 px-4 font-semibold text-foreground">{t.nama}</td>
                      <td className="py-3 px-4 font-medium text-foreground">{saName || '—'}</td>
                      <td className="py-3 px-4">
                        {tim ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Badge variant="lightPrimary" className="text-[10.5px] font-bold">
                              {tim.nama_tim}
                            </Badge>
                            {rel?.peran && (
                              <span className="text-[10px] text-muted-foreground">{rel.peran}</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <Badge
                          variant={t.is_active !== false ? 'lightSuccess' : 'gray'}
                          className="text-[10px] font-bold"
                        >
                          {t.is_active !== false ? 'AKTIF' : 'NONAKTIF'}
                        </Badge>
                      </td>
                      {canManage && (
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openModal(t)}
                              aria-label={`Edit ${t.nama}`}
                              className="w-7 h-7 rounded-lg border border-border bg-muted text-muted-foreground hover:bg-primary hover:border-primary hover:text-white inline-flex items-center justify-center transition-colors"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(t)}
                              aria-label={`Hapus ${t.nama}`}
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

      {/* Add / Edit Technician Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>{editTek ? 'Edit Teknisi' : 'Tambah Teknisi'}</DialogTitle>
            <DialogDescription className="text-xs">
              Lengkapi identitas NIK, nama teknisi, dan penempatan Service Area.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 mt-1">
            <div className="space-y-1.5">
              <Label htmlFor="tekNik" className="text-xs font-semibold">
                NIK
              </Label>
              <Input
                id="tekNik"
                value={nik}
                onChange={(e) => setNik(e.target.value)}
                placeholder="16001983"
                className="h-10 text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tekNama" className="text-xs font-semibold">
                Nama Teknisi
              </Label>
              <Input
                id="tekNama"
                required
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                placeholder="NAMA LENGKAP"
                className="h-10 text-xs uppercase"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Service Area</Label>
              <Select
                value={serviceArea}
                onValueChange={setServiceArea}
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

            {editTek && (
              <div className="flex items-center justify-between rounded-lg bg-muted/60 border border-border px-3.5 py-2.5">
                <div>
                  <div className="text-xs font-semibold text-foreground">Status Aktif</div>
                  <div className="text-[11px] text-muted-foreground">
                    Teknisi nonaktif tidak muncul pada roster harian
                  </div>
                </div>
                <Switch checked={isActive} onCheckedChange={setIsActive} />
              </div>
            )}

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

      {/* Delete Technician AlertDialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus {deleteTarget?.nama}?</AlertDialogTitle>
            <AlertDialogDescription>
              Data teknisi akan dihapus dari <code>master_teknisi</code>. Order historis tetap
              tersimpan aman.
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
    </div>
  );
};

export default MasterTeknisiPage;
