import { useMemo, useState } from 'react';
import { Icon } from '@iconify/react';
import { Search, X } from 'lucide-react';
import CardBox from 'src/components/shared/CardBox';
import { Badge } from 'src/components/ui/badge';
import { Input } from 'src/components/ui/input';
import { StatusBadge } from 'src/components/shared/StatusBadge';
import { useAuth } from 'src/context/AuthContext';
import { useKawalData } from 'src/context/KawalDataContext';
import {
  fmtShortDate,
  getEffectiveBookingDate,
  getEffectiveStatus,
  getOrderProductName,
} from 'src/lib/kawal-logic';
import { getOrderTeam } from 'src/lib/team-helpers';

const TeknisiWorkspacePage = () => {
  const { profile, userTeknisiId, userServiceArea, isAdmin } = useAuth();
  const { orders, teknisi, todayRoster, lookups } = useKawalData();

  const [tab, setTab] = useState<'aktif' | 'selesai'>('aktif');
  const [searchText, setSearchText] = useState('');

  const linkedTeknisi = useMemo(
    () => (userTeknisiId ? teknisi.find((t) => String(t.id) === String(userTeknisiId)) || null : null),
    [teknisi, userTeknisiId],
  );

  // Tentukan tim aktif hari ini (prioritas roster_harian hari ini -> fallback tim_anggota)
  const activeTeam = useMemo(() => {
    if (!userTeknisiId) return null;
    const todayRec = todayRoster.find((r) => String(r.teknisi_id) === String(userTeknisiId));
    if (todayRec?.tim_id) {
      return lookups.teamById.get(todayRec.tim_id) || null;
    }
    return lookups.teamByTeknisi.get(String(userTeknisiId)) || null;
  }, [userTeknisiId, todayRoster, lookups]);

  const myOrders = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return orders
      .filter((o) => {
        if (isAdmin && !activeTeam) return true;
        if (!activeTeam) return false;
        const ordTeam = getOrderTeam(o, lookups, todayRoster);
        return ordTeam?.id === activeTeam.id;
      })
      .filter((o) => {
        const st = getEffectiveStatus(o);
        if (tab === 'aktif') return st === 'OPEN' || st === 'OGP' || st === 'KENDALA';
        return st === 'PS' || st === 'CANCELED';
      })
      .filter((o) => {
        if (!q) return true;
        return `${o.sc_normalized} ${o.customer_name || ''} ${o.workzone || ''} ${o.odp_display || ''}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 50);
  }, [orders, isAdmin, activeTeam, lookups, todayRoster, tab, searchText]);

  return (
    <div className="max-w-xl mx-auto space-y-4 pb-8">
      {/* Compact Mobile Header Card */}
      <CardBox className="p-4 bg-lightprimary/60 border-primary/20">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Workspace Teknisi
            </div>
            <h2 className="text-lg font-bold text-foreground truncate mt-0.5">
              {linkedTeknisi?.nama || profile?.full_name || 'Teknisi'}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              {userServiceArea && (
                <Badge variant="lightPrimary" className="text-[10.5px] font-semibold">
                  {userServiceArea}
                </Badge>
              )}
              {activeTeam ? (
                <Badge variant="lightSuccess" className="text-[10.5px] font-semibold">
                  Tim: {activeTeam.nama_tim}
                </Badge>
              ) : (
                <Badge variant="lightWarning" className="text-[10.5px] font-semibold">
                  {isAdmin ? 'Mode Preview Admin' : 'Belum terhubung ke Tim'}
                </Badge>
              )}
            </div>
          </div>
          <div className="w-11 h-11 rounded-xl bg-primary text-white flex items-center justify-center shrink-0">
            <Icon icon="line-md:confirm-circle" width={24} height={24} />
          </div>
        </div>
      </CardBox>

      {/* Mobile Tabs & Search */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-muted border border-border">
          <button
            type="button"
            onClick={() => setTab('aktif')}
            className={`py-2 rounded-lg text-xs font-semibold transition-all ${
              tab === 'aktif'
                ? 'bg-primary text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Tugas Aktif
          </button>
          <button
            type="button"
            onClick={() => setTab('selesai')}
            className={`py-2 rounded-lg text-xs font-semibold transition-all ${
              tab === 'selesai'
                ? 'bg-primary text-white shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Riwayat PS / Batal
          </button>
        </div>

        <div className="relative">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
          <Input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Cari SC, pelanggan, ODP..."
            className="h-10 pl-9 pr-9 text-xs"
          />
          {searchText && (
            <button
              type="button"
              onClick={() => setSearchText('')}
              className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-error"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Order Cards */}
      <div className="space-y-3">
        {myOrders.length === 0 ? (
          <CardBox className="p-8 text-center space-y-1.5">
            <div className="text-sm font-semibold text-foreground">
              Tidak ada order pada daftar ini
            </div>
            <div className="text-xs text-muted-foreground">
              {!activeTeam && !isAdmin
                ? 'Minta Admin menautkan akun Anda ke Master Teknisi dan pastikan sudah masuk Mapping Tim / Roster.'
                : 'Order yang di-assign ke tim Anda akan langsung tampil di sini.'}
            </div>
          </CardBox>
        ) : (
          myOrders.map((o) => {
            const effStatus = getEffectiveStatus(o);
            const firstWo = Array.isArray(o.workorders) ? o.workorders[0] : null;
            return (
              <CardBox key={o.sc_normalized} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-bold text-foreground break-all">
                      {o.sc_normalized}
                    </div>
                    {firstWo?.wo_number && (
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {firstWo.wo_number}
                      </div>
                    )}
                  </div>
                  <StatusBadge status={effStatus} />
                </div>

                <div className="text-xs space-y-1 border-t border-border pt-2">
                  <div className="font-semibold text-foreground">{o.customer_name || '-'}</div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                    <span>STO: <strong className="text-foreground">{o.workzone || '-'}</strong></span>
                    <span>Produk: <strong className="text-foreground">{getOrderProductName(o) || '-'}</strong></span>
                    <span>ODP: <strong className="font-mono text-foreground">{o.odp_display || '-'}</strong></span>
                  </div>
                  <div className="text-[11px] text-muted-foreground font-mono">
                    Manja/Bk: {fmtShortDate(getEffectiveBookingDate(o))}
                  </div>
                </div>

                <div className="pt-1 flex items-center justify-between text-[11px] text-muted-foreground border-t border-border/60">
                  <span>Form Pickup Aktivasi &amp; Kendala tersedia di Fase 3</span>
                </div>
              </CardBox>
            );
          })
        )}
      </div>
    </div>
  );
};

export default TeknisiWorkspacePage;
