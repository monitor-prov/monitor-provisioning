import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import CardBox from 'src/components/shared/CardBox';
import { Badge } from 'src/components/ui/badge';
import { Input } from 'src/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from 'src/components/ui/dialog';
import { StatusBadge } from 'src/components/shared/StatusBadge';
import { buildGroupedParetoData, type ParetoSummary } from 'src/lib/analytics-logic';
import {
  fmtShortDate,
  getEffectivePsDate,
  getEffectiveStatusDate,
  getEffectiveStatusInfo,
  getOrderSaUnified,
  SA_ANALYTICS_ORDER,
} from 'src/lib/kawal-logic';
import type { OrderRecord } from 'src/types/kawal';

interface ParetoKendalaSectionProps {
  reOrders: OrderRecord[];
}

const ParetoKendalaSection = ({ reOrders }: ParetoKendalaSectionProps) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [modal, setModal] = useState<{
    open: boolean;
    title: string;
    subtitle: string;
    isSub: boolean;
    search: string;
    rows: OrderRecord[];
  }>({
    open: false,
    title: '',
    subtitle: '',
    isSub: false,
    search: '',
    rows: [],
  });

  const globalPareto = useMemo(() => buildGroupedParetoData(reOrders), [reOrders]);
  const perSaPareto = useMemo(() => {
    const items = SA_ANALYTICS_ORDER.map((sa) => ({
      sa,
      grouped: buildGroupedParetoData(reOrders.filter((o) => getOrderSaUnified(o) === sa)),
    }));
    const unifiedMaxPct = items.reduce((m, x) => Math.max(m, x.grouped.maxPct), 0);
    return { items, unifiedMaxPct };
  }, [reOrders]);

  const openDrilldown = (
    title: string,
    scopeLabel: string,
    isSub: boolean,
    pct: number,
    totalOrders: number,
    orders: OrderRecord[],
  ) => {
    setModal({
      open: true,
      title,
      subtitle: `${scopeLabel} • ${orders.length} order (${pct.toFixed(2)}% dari ${totalOrders} order)`,
      isSub,
      search: '',
      rows: orders,
    });
  };

  const renderTree = (grouped: ParetoSummary, scopeKey: string, scopeLabel: string, scaleMaxPct: number) => {
    if (grouped.groups.length === 0) {
      return (
        <div className="py-10 text-center text-xs text-muted-foreground">
          {grouped.totalOrders > 0 ? 'Tidak ada data kendala pada periode ini.' : 'Tidak ada data.'}
        </div>
      );
    }

    const denom = Math.max(0.01, scaleMaxPct || grouped.maxPct || 1);

    return (
      <div>
        <div className="grid grid-cols-[minmax(140px,42%)_1fr_46px_58px] items-center gap-3 px-5 py-2.5 bg-muted/60 border-b border-border text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          <div>Kendala / Sub-Kendala</div>
          <div />
          <div className="text-right">Jml</div>
          <div className="text-right">%</div>
        </div>
        <div className="divide-y divide-border">
          {grouped.groups.map((g) => {
            const key = `${scopeKey}::${g.name}`;
            const isSingle = g.subs.length === 1 && g.subs[0].count === g.count;
            const expandable = g.subs.length > 0 && !isSingle;
            const isCol = !!collapsed[key];
            const barW = Math.min(100, Math.max(3, (g.pct / denom) * 100));

            return (
              <div key={key}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    openDrilldown(
                      isSingle ? `${g.name} — ${g.subs[0].name}` : g.name,
                      scopeLabel,
                      false,
                      g.pct,
                      grouped.totalOrders,
                      g.orders,
                    )
                  }
                  className="grid grid-cols-[minmax(140px,42%)_1fr_46px_58px] items-center gap-3 px-5 py-2.5 hover:bg-lightprimary/40 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {expandable ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCollapsed((p) => ({ ...p, [key]: !p[key] }));
                          }}
                          className="w-4 h-4 rounded hover:bg-lightprimary text-muted-foreground flex items-center justify-center shrink-0"
                        >
                          {isCol ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        </button>
                      ) : (
                        <span className="w-2 h-2 rounded-full bg-error shrink-0 ml-1" />
                      )}
                      <span className="text-xs font-bold text-foreground truncate">{g.name}</span>
                    </div>
                    {isSingle && (
                      <div className="text-[10.5px] text-muted-foreground truncate pl-5">
                        {g.subs[0].name}
                      </div>
                    )}
                  </div>
                  <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-error transition-all duration-300"
                      style={{ width: `${barW.toFixed(1)}%` }}
                    />
                  </div>
                  <div className="text-right font-mono text-xs font-bold text-foreground tabular-nums">
                    {g.count}
                  </div>
                  <div className="text-right font-mono text-xs font-bold text-foreground tabular-nums">
                    {g.pct.toFixed(2)}%
                  </div>
                </div>

                {expandable && !isCol && (
                  <div className="pb-2">
                    {g.subs.map((s) => {
                      const subW = Math.min(100, Math.max(3, (s.pct / denom) * 100));
                      return (
                        <div
                          key={`${key}::${s.name}`}
                          role="button"
                          tabIndex={0}
                          onClick={() =>
                            openDrilldown(
                              `${g.name} • ${s.name}`,
                              scopeLabel,
                              true,
                              s.pct,
                              grouped.totalOrders,
                              s.orders,
                            )
                          }
                          className="grid grid-cols-[minmax(140px,42%)_1fr_46px_58px] items-center gap-3 px-5 py-1.5 hover:bg-lightprimary/30 transition-colors cursor-pointer"
                        >
                          <div className="pl-6 text-[11px] text-muted-foreground truncate">
                            └ {s.name}
                          </div>
                          <div className="h-2 rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full bg-warning transition-all duration-300"
                              style={{ width: `${subW.toFixed(1)}%` }}
                            />
                          </div>
                          <div className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                            {s.count}
                          </div>
                          <div className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                            {s.pct.toFixed(2)}%
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const filteredModalRows = useMemo(() => {
    const q = modal.search.trim().toLowerCase();
    if (!q) return modal.rows;
    return modal.rows.filter((o) =>
      `${o.sc_normalized} ${o.customer_name || ''} ${o.workzone || ''} ${o.tim_nama || ''} ${o.kpro_suberror_code || ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [modal.rows, modal.search]);

  return (
    <>
      <CardBox className="p-0 overflow-hidden rounded-xl border border-border bg-card">
        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3 className="card-title">Pareto Kendala</h3>
            <Badge variant="gray" className="font-mono text-[11px]">
              {globalPareto.totalKendalaOrders} kendala / {globalPareto.totalOrders} order (
              {globalPareto.kendalaPct}%)
            </Badge>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground font-medium">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-error" />
              Error
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-warning" />
              Sub-Error
            </span>
          </div>
        </div>
        {renderTree(globalPareto, 'GLOBAL', 'Semua Service Area', globalPareto.maxPct)}
      </CardBox>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {perSaPareto.items.map(({ sa, grouped }) => (
          <CardBox key={sa} className="p-0 overflow-hidden rounded-xl border border-border bg-card">
            <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-foreground">Pareto Kendala — {sa}</h4>
              <Badge variant="gray" className="font-mono text-[10.5px]">
                {grouped.totalKendalaOrders} / {grouped.totalOrders} ({grouped.kendalaPct}%)
              </Badge>
            </div>
            {renderTree(grouped, sa, sa, perSaPareto.unifiedMaxPct)}
          </CardBox>
        ))}
      </div>

      <Dialog open={modal.open} onOpenChange={(open) => setModal((p) => ({ ...p, open }))}>
        <DialogContent className="max-w-5xl max-h-[88vh] flex flex-col p-0 gap-0 overflow-hidden rounded-xl">
          <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
            <div className="flex items-center gap-2 pr-8">
              <DialogTitle className="text-base">{modal.title}</DialogTitle>
              <Badge variant={modal.isSub ? 'lightWarning' : 'lightError'}>
                {modal.isSub ? 'Sub-Error' : 'Error'}
              </Badge>
            </div>
            <DialogDescription className="text-xs">{modal.subtitle}</DialogDescription>
          </DialogHeader>
          <div className="px-6 py-3 border-b border-border flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs text-muted-foreground font-medium">
              Menampilkan {filteredModalRows.length} dari {modal.rows.length} order
            </span>
            <div className="relative w-64">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-2.5" />
              <Input
                value={modal.search}
                onChange={(e) => setModal((p) => ({ ...p, search: e.target.value }))}
                placeholder="Cari SC, STO, Tim..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>
          <div className="overflow-auto flex-1">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-muted border-b border-border text-[10.5px] uppercase text-muted-foreground">
                <tr>
                  <th className="py-2.5 px-3 w-10 text-center">No</th>
                  <th className="py-2.5 px-3">SC / Customer</th>
                  <th className="py-2.5 px-3">SA / STO</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Tim</th>
                  <th className="py-2.5 px-3">Error / Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredModalRows.map((o, idx) => {
                  const st = getEffectiveStatusInfo(o);
                  return (
                    <tr key={`${o.sc_normalized}-${idx}`} className="hover:bg-muted/40">
                      <td className="py-2.5 px-3 text-center font-mono text-muted-foreground">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-semibold">{o.sc_normalized}</div>
                        <div className="text-[10.5px] text-muted-foreground truncate max-w-[200px]">
                          {o.customer_name || '-'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{o.workzone || '-'}</div>
                        <div className="text-[10.5px] text-muted-foreground">{getOrderSaUnified(o)}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge status={st.status} />
                        <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                          {fmtShortDate(
                            st.status === 'PS' ? getEffectivePsDate(o) : getEffectiveStatusDate(o),
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold">{o.tim_nama || 'Unassigned'}</td>
                      <td className="py-2.5 px-3">
                        <div className="text-[11px] font-semibold text-warning">
                          {[o.kpro_error_code, o.kpro_suberror_code].filter(Boolean).join(' / ') || '-'}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground truncate max-w-[240px]">
                          {o.catatan_teknisi || o.engineer_memo_short || o.detail_kendala_manual || ''}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ParetoKendalaSection;
