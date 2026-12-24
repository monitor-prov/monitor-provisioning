import { sbClient } from './client';
import type { KpiFfgncRow, KpiFfgRow } from 'src/types/kawal';

function maxDateIso(rows: { last_update?: string | null }[]): string {
  const vals = rows
    .map((r) => r.last_update)
    .filter((v): v is string => Boolean(v))
    .map((v) => new Date(v))
    .filter((d) => !isNaN(d.getTime()));
  return vals.length
    ? new Date(Math.max(...vals.map((d) => d.getTime()))).toISOString()
    : new Date().toISOString();
}

export async function upsertFfgBundle(ffgRows: KpiFfgRow[], ffgncRows: KpiFfgncRow[]): Promise<void> {
  if (ffgRows.length > 0) {
    const { error } = await sbClient.from('kpi_ffg').upsert(ffgRows, { onConflict: 'order_id' });
    if (error) throw new Error(error.message);
    await sbClient
      .from('sync_metadata')
      .upsert(
        { source: 'FFG', last_data_date: maxDateIso(ffgRows), row_count: ffgRows.length },
        { onConflict: 'source' },
      );
  }
  if (ffgncRows.length > 0) {
    const { error } = await sbClient
      .from('kpi_ffgnc')
      .upsert(ffgncRows, { onConflict: 'trouble_no' });
    if (error) throw new Error(error.message);
    await sbClient
      .from('sync_metadata')
      .upsert(
        { source: 'FFGNC', last_data_date: maxDateIso(ffgncRows), row_count: ffgncRows.length },
        { onConflict: 'source' },
      );
  }
}
