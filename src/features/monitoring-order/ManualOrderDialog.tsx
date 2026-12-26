import { useState } from 'react';
import { Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'src/components/ui/dialog';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'src/components/ui/select';
import { useAuth } from 'src/context/AuthContext';
import { useKawalData } from 'src/context/KawalDataContext';
import { createManualOrder } from 'src/services/supabase/orders.service';

const STO_OPTIONS = [
  'BRB', 'BKA', 'BMU', 'KTM', 'TTL',
  'ADW', 'BLU', 'SLW', 'TEG', 'MGN',
  'PKL', 'BTG', 'SBA', 'BDY',
  'KDW', 'KJE', 'PML', 'RDD', 'CMA',
];

interface ManualOrderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ManualOrderDialog = ({ open, onOpenChange }: ManualOrderDialogProps) => {
  const { profile, role } = useAuth();
  const { reloadDashboard } = useKawalData();

  const [sc, setSc] = useState('');
  const [workzone, setWorkzone] = useState('TEG');
  const [customerName, setCustomerName] = useState('');
  const [productName, setProductName] = useState('INDIHOME');
  const [crmType, setCrmType] = useState('CREATE');
  const [serviceNo, setServiceNo] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [odpSystem, setOdpSystem] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setSc('');
    setCustomerName('');
    setServiceNo('');
    setContactNumber('');
    setOdpSystem('');
    setAddress('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sc.trim() || !customerName.trim()) {
      toast.warning('Nomor SC dan Nama Pelanggan wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      await createManualOrder({
        sc_normalized: sc.trim(),
        workzone,
        customer_name: customerName.trim(),
        product_name: productName,
        crm_order_type: crmType,
        service_no: serviceNo.trim() || null,
        contact_number: contactNumber.trim() || null,
        odp_system: odpSystem.trim() || null,
        address: address.trim() || null,
        actorName: profile?.full_name || role.toUpperCase(),
        actorRole: role,
      });
      toast.success(`SC ${sc.trim()} ditambahkan. SA/Admin dapat langsung assign ke tim.`);
      reset();
      onOpenChange(false);
      await reloadDashboard(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menambah SC manual.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Tambah SC Manual</DialogTitle>
          <DialogDescription className="text-xs">
            Untuk SC baru hasil Revoke sebelum file BIMA/KPRO/XPRO terunggah. Assign tim tetap dilakukan oleh SA/Admin.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Nomor SC *</Label>
              <Input
                value={sc}
                onChange={(e) => setSc(e.target.value)}
                placeholder="Contoh: AOi4261226..."
                className="h-9 text-xs font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">STO / Workzone *</Label>
              <Select value={workzone} onValueChange={setWorkzone}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STO_OPTIONS.map((sto) => (
                    <SelectItem key={sto} value={sto}>
                      {sto}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-semibold">Nama Pelanggan *</Label>
            <Input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Nama pelanggan"
              className="h-9 text-xs"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Produk</Label>
              <Select value={productName} onValueChange={setProductName}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="INDIHOME">INDIHOME</SelectItem>
                  <SelectItem value="HSI">HSI</SelectItem>
                  <SelectItem value="ORBIT">ORBIT</SelectItem>
                  <SelectItem value="DATIN">DATIN</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Order Type</Label>
              <Select value={crmType} onValueChange={setCrmType}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CREATE">CREATE (PSB)</SelectItem>
                  <SelectItem value="MODIFY">MODIFY (MO)</SelectItem>
                  <SelectItem value="MIGRATE">MIGRATE (PDA)</SelectItem>
                  <SelectItem value="DISCONNECT">DISCONNECT (DO)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">No Inet</Label>
              <Input
                value={serviceNo}
                onChange={(e) => setServiceNo(e.target.value)}
                placeholder="Opsional"
                className="h-9 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Contact Number</Label>
              <Input
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
                placeholder="08..."
                className="h-9 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">ODP</Label>
              <Input
                value={odpSystem}
                onChange={(e) => setOdpSystem(e.target.value)}
                placeholder="ODP-..."
                className="h-9 text-xs font-mono"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-semibold">Alamat</Label>
            <Input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Alamat instalasi"
              className="h-9 text-xs"
            />
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={saving} className="gap-1.5">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              <span>Simpan SC Manual</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ManualOrderDialog;
