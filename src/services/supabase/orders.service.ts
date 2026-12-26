import { sbClient } from './client';
import { getTodayYMD } from 'src/lib/kawal-logic';
import type { OrderTimHistoryRecord } from 'src/types/kawal';

export interface ManualOrderUpdatePayload {
  status_manual?: string | null;
  ps_date_manual?: string | null;
  crm_order_type_manual?: string | null;
  odp_manual?: string | null;
  tim_id?: string | null;
  tim_nama?: string | null;
  teknisi_id?: string | null;
  teknisi_nama?: string | null;
  kendala_kategori?: string | null;
  kendala_sub?: string | null;
  keterangan_manual?: string | null;
  detail_kendala_manual?: string | null;
  updated_by_name?: string | null;
  updated_by_role?: string | null;
}

export async function syncOrderTimHistory(
  scNormalized: string,
  histEntry: OrderTimHistoryRecord | null,
): Promise<void> {
  if (!scNormalized || !histEntry) return;
  const tanggal = histEntry.tanggal || getTodayYMD();

  if (histEntry.unassign) {
    const { error } = await sbClient
      .from('order_tim_history')
      .delete()
      .eq('tanggal', tanggal)
      .eq('sc_normalized', scNormalized);
    if (error) console.warn('order_tim_history delete:', error.message);
    return;
  }

  const { error } = await sbClient.from('order_tim_history').upsert(
    {
      tanggal,
      sc_normalized: scNormalized,
      tim_id: histEntry.tim_id || null,
      tim_nama: histEntry.tim_nama || null,
      teknisi_id: histEntry.teknisi_id || null,
      teknisi_nama: histEntry.teknisi_nama || null,
      status_snapshot: histEntry.status_snapshot || 'OPEN',
      kendala_sub: histEntry.kendala_sub || null,
      keterangan: histEntry.keterangan || null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'tanggal,sc_normalized' },
  );
  if (error) console.warn('order_tim_history upsert:', error.message);
}

export async function updateOrderManual(
  scNormalized: string,
  payload: ManualOrderUpdatePayload,
  historyEntry?: OrderTimHistoryRecord | null,
): Promise<void> {
  const { error } = await sbClient
    .from('orders')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('sc_normalized', scNormalized);
  if (error) throw new Error(error.message);

  if (historyEntry) {
    await syncOrderTimHistory(scNormalized, historyEntry);
  }
}
