import { useState } from 'react';
import * as XLSX from 'xlsx';
import { FileSpreadsheet, Loader2, Upload } from 'lucide-react';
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
import { upsertFfgBundle } from 'src/services/supabase/analytics.service';
import type { KpiFfgncRow, KpiFfgRow } from 'src/types/kawal';

interface FfgUploadModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => Promise<void>;
}

function toIsoDate(v: unknown): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString();
}

const FfgUploadModal = ({ open, onOpenChange, onSuccess }: FfgUploadModalProps) => {
  const [file, setFile] = useState<File | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleUpload = async () => {
    if (!file) {
      setStatusText('Pilih file Excel terlebih dahulu.');
      return;
    }
    setUploading(true);
    setStatusText('Membaca file Excel...');

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const ffgSheet = wb.Sheets['TSEL-FFG'];
      const ncSheet = wb.Sheets['TSEL-FFGNC'];

      if (!ffgSheet || !ncSheet) {
        throw new Error('File harus memiliki dua sheet: TSEL-FFG dan TSEL-FFGNC.');
      }

      const rawFfg = XLSX.utils.sheet_to_json<Record<string, unknown>>(ffgSheet, { defval: null });
      const ffgPayload: KpiFfgRow[] = rawFfg
        .filter((r) => Boolean(r.order_id))
        .map((r) => ({
          order_id: String(r.order_id).trim(),
          org_1: (r.org_1 as string | null) ?? null,
          org_2: (r.org_2 as string | null) ?? null,
          org_3: (r.org_3 as string | null) ?? null,
          org_4: (r.org_4 as string | null) ?? null,
          sto: (r.sto as string | null) ?? null,
          transaksi: (r.transaksi as string | null) ?? null,
          tgl_reg: toIsoDate(r.tgl_reg),
          tgl_pi: toIsoDate(r.tgl_pi),
          tgl_manja_awal: toIsoDate(r.tgl_manja_awal),
          tgl_pc: toIsoDate(r.tgl_pc),
          tgl_ps: toIsoDate(r.tgl_ps),
          no_inet: r.no_inet ? String(r.no_inet) : null,
          kpi_durasi: r.kpi_durasi != null ? Number(r.kpi_durasi) : null,
          kpi_start_tti: toIsoDate(r.kpi_start_tti),
          kpi_start_tti_reff: (r.kpi_start_tti_reff as string | null) ?? null,
          periode_tti: r.periode_tti ? String(r.periode_tti) : null,
          last_update: toIsoDate(r.last_update),
          f_tti: (r.f_tti as string | null) ?? null,
        }));

      const rawNc = XLSX.utils.sheet_to_json<Record<string, unknown>>(ncSheet, { defval: null });
      const ncPayload: KpiFfgncRow[] = rawNc
        .filter((r) => Boolean(r.trouble_no))
        .map((r) => ({
          trouble_no: String(r.trouble_no).trim(),
          order_id: r.order_id ? String(r.order_id).trim() : null,
          org_1: (r.org_1 as string | null) ?? null,
          org_2: (r.org_2 as string | null) ?? null,
          org_3: (r.org_3 as string | null) ?? null,
          org_4: (r.org_4 as string | null) ?? null,
          sto: (r.sto as string | null) ?? null,
          umur_psb_ggn: r.umur_psb_ggn != null ? Number(r.umur_psb_ggn) : null,
          trouble_opentime: toIsoDate(r.trouble_opentime),
          first_cust_assign: toIsoDate(r.first_cust_assign),
          last_cust_assign: toIsoDate(r.last_cust_assign),
          first_cust_assign_ref: (r.first_cust_assign_ref as string | null) ?? null,
          first_cust_assign_wib: toIsoDate(r.first_cust_assign_wib),
          date_close: toIsoDate(r.date_close),
          ttr_open_tclose: r.ttr_open_tclose != null ? Number(r.ttr_open_tclose) : null,
          ttr_first_assign_freeze:
            r.ttr_first_assign_freeze != null ? Number(r.ttr_first_assign_freeze) : null,
          trouble_headline: (r.trouble_headline as string | null) ?? null,
          jenis_ggn_baru: (r.jenis_ggn_baru as string | null) ?? null,
          desc_solution: (r.desc_solution as string | null) ?? null,
          actual_solution_code: (r.actual_solution_code as string | null) ?? null,
          actual_solution: (r.actual_solution as string | null) ?? null,
          is_gamas: Number(r.is_gamas || 0),
          flag_exclude: Number(r.flag_exclude || 0),
          ket_exclude: (r.ket_exclude as string | null) ?? null,
          flag_exclude_all: Number(r.flag_exclude_all || 0),
          f_ttr: (r.f_ttr as string | null) ?? null,
          periode_ttr: r.periode_ttr ? String(r.periode_ttr) : null,
          periode_tti: r.periode_tti ? String(r.periode_tti) : null,
          trouble_no_gamas: (r.trouble_no_gamas as string | null) ?? null,
          incident_domain: (r.incident_domain as string | null) ?? null,
          alpro_info: (r.alpro_info as string | null) ?? null,
          odc: (r.odc as string | null) ?? null,
          channel: (r.channel as string | null) ?? null,
          last_assign_by: (r.last_assign_by as string | null) ?? null,
          tgl_pc: toIsoDate(r.tgl_pc),
          subsegmentasi_id: (r.subsegmentasi_id as string | null) ?? null,
          last_update: toIsoDate(r.last_update),
          ba_rekon_periode: r.ba_rekon_periode ? String(r.ba_rekon_periode) : null,
          ba_rekon_approved_date: toIsoDate(r.ba_rekon_approved_date),
        }));

      setStatusText(`Mengunggah ${ffgPayload.length} baris FFG dan ${ncPayload.length} baris FFGNC...`);
      await upsertFfgBundle(ffgPayload, ncPayload);
      await onSuccess();

      toast.success(`Impor FFG selesai (${ffgPayload.length} FFG, ${ncPayload.length} FFGNC).`);
      setStatusText(`Selesai: ${ffgPayload.length} baris FFG, ${ncPayload.length} baris FFGNC.`);
      setFile(null);
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah file Excel.';
      setStatusText(`Gagal: ${msg}`);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg rounded-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            <span>Impor Data FFG &amp; TTR FFG</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Unggah file Excel (.xlsx / .xls) yang memuat sheet <strong>TSEL-FFG</strong> dan{' '}
            <strong>TSEL-FFGNC</strong> untuk memperbarui perhitungan KPI Provisioning.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/40 hover:border-primary transition-colors p-6 cursor-pointer text-center">
            <div className="w-11 h-11 rounded-xl bg-lightprimary text-primary flex items-center justify-center mb-2">
              <Upload className="h-5 w-5" />
            </div>
            <div className="text-sm font-semibold text-foreground">
              {file ? file.name : 'Pilih File Excel FFG'}
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              Format .xlsx atau .xls (Sheet: TSEL-FFG &amp; TSEL-FFGNC)
            </div>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setStatusText(null);
              }}
              className="hidden"
            />
          </label>

          {statusText && (
            <div className="rounded-lg bg-muted border border-border px-3.5 py-2.5 text-xs text-foreground">
              {statusText}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={uploading}>
            Tutup
          </Button>
          <Button type="button" onClick={() => void handleUpload()} disabled={!file || uploading}>
            {uploading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>Impor ke Supabase</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default FfgUploadModal;
