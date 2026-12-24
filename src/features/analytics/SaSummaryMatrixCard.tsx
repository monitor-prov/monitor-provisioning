import { useMemo, useState } from 'react';
import { EyeOff, Search } from 'lucide-react';
import CardBox from 'src/components/shared/CardBox';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Badge } from 'src/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from 'src/components/ui/dialog';
import { StatusBadge } from 'src/components/shared/StatusBadge';
import {
  buildSaSummaryMatrix,
  getOrderFalloutDate,
  SA_BUCKET_META,
  SA_BUCKETS_ORDER,
  type SaCellCount,
  type SaMatrixOrderItem,
} from 'src/lib/analytics-logic';
import {
  fmtShortDate,
  getEffectivePsDate,
  getEffectiveStatusDate,
  getEffectiveStatusInfo,
  getOrderProductName,
  getSlaPriority,
  SA_ANALYTICS_ORDER,
} from 'src/lib/kawal-logic';
import type { OrderRecord, PsBucket } from 'src/types/kawal';

interface SaSummaryMatrixCardProps {
  orders: OrderRecord[];
}

type GroupFilter = 'ALL' | 'PSB_UTAMA' | 'NON_PSB';
type MetricType = 'pagi' | 'siang' | 'ps' | 'kdl';

const SaSummaryMatrixCard = ({ orders }: SaSummaryMatrixCardProps) => {
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('ALL');
  const [hideZero, setHideZero] = useState(false);

  const [modalState, setModalState] = useState<{
    open: boolean;
    saKey: string;
    bucketKey: string;
    metric: MetricType;
    subFilter: string;
    search: string;
  }>({
    open: false,
    saKey: 'ALL',
    bucketKey: 'ALL',
    metric: 'pagi',
    subFilter: 'ALL',
    search: '',
  });

  const matrix = useMemo(() => buildSaSummaryMatrix(orders), [orders]);

  const groupBuckets = useMemo(
    () =>
      SA_BUCKETS_ORDER.filter((b) =>
        groupFilter === 'ALL' ? true : SA_BUCKET_META[b].group === groupFilter,
      ),
    [groupFilter],
  );

  const visibleBuckets = useMemo(
    () => (hideZero ? groupBuckets.filter((b) => matrix.grand[b].ord > 0) : groupBuckets),
    [groupBuckets, hideZero, matrix.grand],
  );

  const todayLabel = matrix.todayDate.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const totalColLabel =
    groupFilter === 'PSB_UTAMA'
      ? 'TOTAL PSB'
      : groupFilter === 'NON_PSB'
        ? 'TOTAL NON-PSB'
        : 'TOTAL';
  const totalBucketKey = groupFilter === 'ALL' ? 'ALL' : `GROUP:${groupFilter}`;

  const openModal = (saKey: string, bucketKey: string, metric: MetricType) => {
    setModalState({
      open: true,
      saKey,
      bucketKey,
      metric,
      subFilter: 'ALL',
      search: '',
    });
  };

  const sumCells = (cells: SaCellCount[]): SaCellCount =>
    cells.reduce(
      (acc, c) => ({
        ord: acc.ord + c.ord,
        pagi: acc.pagi + c.pagi,
        siang: acc.siang + c.siang,
        ps: acc.ps + c.ps,
        ogp: acc.ogp + c.ogp,
        kdl: acc.kdl + c.kdl,
      }),
      { ord: 0, pagi: 0, siang: 0, ps: 0, ogp: 0, kdl: 0 },
    );

  const modalRows = useMemo<SaMatrixOrderItem[]>(() => {
    if (!modalState.open) return [];
    const isGroup = modalState.bucketKey.startsWith('GROUP:');
    const grp = isGroup ? modalState.bucketKey.slice(6) : null;
    return matrix.items.filter((item) => {
      if (modalState.saKey !== 'ALL' && item.sa !== modalState.saKey) return false;
      if (isGroup) {
        if (SA_BUCKET_META[item.bucket].group !== grp) return false;
      } else if (modalState.bucketKey !== 'ALL' && item.bucket !== modalState.bucketKey) {
        return false;
      }
      if (modalState.metric === 'pagi') return item.orderShift === 'PAGI';
      if (modalState.metric === 'siang') return item.orderShift === 'SIANG';
      if (modalState.metric === 'ps') return item.dayBucket === 'PS' || item.dayBucket === 'OGP';
      if (modalState.metric === 'kdl') return item.dayBucket === 'KENDALA';
      return true;
    });
  }, [matrix.items, modalState.open, modalState.saKey, modalState.bucketKey, modalState.metric]);

  const filteredModalRows = useMemo(() => {
    const q = modalState.search.trim().toLowerCase();
    return modalRows.filter((item) => {
      if (modalState.subFilter === 'CARRYOVER' && !item.isCarryover) return false;
      if (modalState.subFilter === 'HI_PAGI' && (item.isCarryover || item.orderShift !== 'PAGI')) return false;
      if (
        modalState.subFilter !== 'ALL' &&
        !['CARRYOVER', 'HI_PAGI'].includes(modalState.subFilter) &&
        item.dayBucket !== modalState.subFilter
      ) {
        return false;
      }
      if (!q) return true;
      const o = item.order;
      return [
        o.sc_normalized,
        o.customer_name,
        o.workzone,
        item.sa,
        getOrderProductName(o),
        o.tim_nama,
        o.teknisi_nama,
        o.kpro_suberror_code,
        o.kendala_sub,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [modalRows, modalState.search, modalState.subFilter]);

  const renderMetricCells = (
    c: SaCellCount,
    saKey: string,
    bucketKey: string,
    isTotal = false,
    isAlt = false,
  ) => {
    const altBg = !isTotal && isAlt ? 'bg-muted/40' : isTotal ? 'bg-muted/70' : '';
    const numBtn = (val: number, metric: MetricType, colorCls: string, extra?: React.ReactNode) =>
      val > 0 || extra ? (
        <button
          type="button"
          onClick={() => openModal(saKey, bucketKey, metric)}
          className={`inline-flex items-center justify-center gap-1 min-w-[24px] px-1.5 py-0.5 rounded-md hover:bg-lightprimary font-semibold transition-colors tabular-nums ${colorCls}`}
        >
          <span>{val}</span>
          {extra}
        </button>
      ) : (
        <span className="text-muted-foreground/30 tabular-nums">0</span>
      );

    return (
      <>
        <td className={`px-1.5 py-2.5 text-center border-b border-border ${altBg}`}>
          {numBtn(c.pagi, 'pagi', 'text-foreground')}
        </td>
        <td className={`px-1.5 py-2.5 text-center border-b border-border ${altBg}`}>
          {numBtn(c.siang, 'siang', 'text-secondary')}
        </td>
        <td className={`px-1.5 py-2.5 text-center border-b border-border whitespace-nowrap ${altBg}`}>
          {numBtn(
            c.ps,
            'ps',
            isTotal ? 'text-success font-bold' : 'text-foreground',
            c.ogp > 0 ? (
              <span className="px-1 py-0.5 rounded bg-lightsecondary text-secondary text-[9.5px] font-bold">
                +{c.ogp}
              </span>
            ) : undefined,
          )}
        </td>
        <td
          className={`px-1.5 py-2.5 text-center border-b border-border ${
            isTotal ? '' : 'border-r'
          } ${altBg}`}
        >
          {numBtn(c.kdl, 'kdl', 'text-warning')}
        </td>
      </>
    );
  };

  return (
    <>
      <CardBox className="p-0 overflow-hidden rounded-xl border border-border bg-card">
        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="card-title">Ringkasan Service Area</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Hari berjalan ({todayLabel}) • Pagi: Carryover + &lt;12.00 • Siang: &ge;12.00
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-1 rounded-lg bg-muted border border-border text-xs font-medium">
              {(
                [
                  ['ALL', 'Semua'],
                  ['PSB_UTAMA', 'PSB Utama'],
                  ['NON_PSB', 'Non-PSB'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setGroupFilter(key)}
                  className={`px-3 py-1 rounded-md transition-colors ${
                    groupFilter === key
                      ? 'bg-primary text-white font-semibold shadow-xs'
                      : 'text-muted-foreground hover:text-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant={hideZero ? 'default' : 'outline'}
              size="sm"
              onClick={() => setHideZero((p) => !p)}
              className="h-8 text-xs gap-1.5"
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span>Sembunyikan 0</span>
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse tabular-nums">
            <thead className="bg-muted/70 text-[10.5px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th
                  rowSpan={2}
                  className="sticky left-0 z-10 bg-muted px-5 py-3 text-left font-bold text-foreground border-b border-r border-border min-w-[156px]"
                >
                  Service Area
                </th>
                {visibleBuckets.map((b, idx) => (
                  <th
                    key={b}
                    colSpan={4}
                    style={{ borderTop: `2px solid ${SA_BUCKET_META[b].accent}`, color: SA_BUCKET_META[b].accent }}
                    className={`px-2 py-2 text-center font-bold border-b border-r border-border whitespace-nowrap ${
                      idx % 2 === 1 ? 'bg-muted/90' : ''
                    }`}
                  >
                    {SA_BUCKET_META[b].label}
                  </th>
                ))}
                <th
                  colSpan={4}
                  className="px-2 py-2 text-center font-bold text-foreground border-b border-border border-t-2 border-t-foreground/40 bg-muted whitespace-nowrap"
                >
                  {totalColLabel}
                </th>
              </tr>
              <tr className="text-[10px]">
                {visibleBuckets.map((b, idx) => (
                  <SubHeaders key={b} alt={idx % 2 === 1} />
                ))}
                <th className="px-1.5 py-1.5 text-center font-semibold border-b border-border bg-muted">Pagi</th>
                <th className="px-1.5 py-1.5 text-center font-semibold border-b border-border bg-muted">Siang</th>
                <th className="px-1.5 py-1.5 text-center font-semibold border-b border-border bg-muted">PS</th>
                <th className="px-1.5 py-1.5 text-center font-semibold border-b border-border bg-muted">Kdl</th>
              </tr>
            </thead>
            <tbody>
              {SA_ANALYTICS_ORDER.map((sa) => {
                const rowTot = sumCells(groupBuckets.map((b) => matrix.stats[sa][b]));
                return (
                  <tr key={sa} className="hover:bg-lightprimary/40 transition-colors">
                    <td className="sticky left-0 z-10 bg-card px-5 py-2.5 font-semibold text-foreground border-b border-r border-border whitespace-nowrap">
                      {sa}
                    </td>
                    {visibleBuckets.map((b, idx) => (
                      <CellGroup
                        key={b}
                        node={renderMetricCells(matrix.stats[sa][b], sa, b, false, idx % 2 === 1)}
                      />
                    ))}
                    {renderMetricCells(rowTot, sa, totalBucketKey, true, false)}
                  </tr>
                );
              })}

              {/* TOTAL BRANCH */}
              {(() => {
                const grandTot = sumCells(groupBuckets.map((b) => matrix.grand[b]));
                return (
                  <tr className="bg-muted/70 font-bold">
                    <td className="sticky left-0 z-10 bg-muted px-5 py-3 text-foreground border-t-2 border-b border-r border-border whitespace-nowrap">
                      {groupFilter === 'ALL' ? 'TOTAL BRANCH' : totalColLabel}
                    </td>
                    {visibleBuckets.map((b, idx) => (
                      <CellGroup
                        key={b}
                        node={renderMetricCells(matrix.grand[b], 'ALL', b, false, idx % 2 === 1)}
                      />
                    ))}
                    {renderMetricCells(grandTot, 'ALL', totalBucketKey, true, false)}
                  </tr>
                );
              })()}
            </tbody>
          </table>
        </div>
      </CardBox>

      {/* Drilldown Modal */}
      <Dialog
        open={modalState.open}
        onOpenChange={(open) => setModalState((prev) => ({ ...prev, open }))}
      >
        <DialogContent className="max-w-5xl max-h-[88vh] flex flex-col p-0 gap-0 overflow-hidden rounded-xl">
          <DialogHeader className="px-6 py-4 border-b border-border shrink-0">
            <div className="flex items-center gap-2 flex-wrap pr-8">
              <DialogTitle className="text-base">
                {modalState.saKey === 'ALL' ? 'Semua Service Area' : modalState.saKey} •{' '}
                {modalState.bucketKey === 'ALL'
                  ? 'Semua Kategori'
                  : modalState.bucketKey.startsWith('GROUP:')
                    ? totalColLabel
                    : SA_BUCKET_META[modalState.bucketKey as PsBucket]?.label || modalState.bucketKey}
              </DialogTitle>
              <Badge variant="lightPrimary" className="uppercase text-[10px]">
                {modalState.metric === 'ps'
                  ? 'PS & OGP'
                  : modalState.metric === 'kdl'
                    ? 'Kendala'
                    : modalState.metric === 'pagi'
                      ? 'Order Pagi'
                      : 'Order Siang'}
              </Badge>
            </div>
            <DialogDescription className="text-xs">
              Hari ini ({todayLabel}) • {modalRows.length} order
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap gap-1.5 text-xs">
              {[
                { key: 'ALL', label: `Semua (${modalRows.length})` },
                ...(modalState.metric === 'ps'
                  ? [
                      {
                        key: 'PS',
                        label: `PS (${modalRows.filter((r) => r.dayBucket === 'PS').length})`,
                      },
                      {
                        key: 'OGP',
                        label: `OGP (${modalRows.filter((r) => r.dayBucket === 'OGP').length})`,
                      },
                    ]
                  : modalState.metric === 'pagi'
                    ? [
                        {
                          key: 'CARRYOVER',
                          label: `Carryover (${modalRows.filter((r) => r.isCarryover).length})`,
                        },
                        {
                          key: 'HI_PAGI',
                          label: `HI <12.00 (${modalRows.filter((r) => !r.isCarryover).length})`,
                        },
                      ]
                    : []),
              ].map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setModalState((prev) => ({ ...prev, subFilter: chip.key }))}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    modalState.subFilter === chip.key
                      ? 'bg-primary text-white'
                      : 'bg-muted text-muted-foreground hover:text-primary'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-2.5" />
              <Input
                value={modalState.search}
                onChange={(e) => setModalState((prev) => ({ ...prev, search: e.target.value }))}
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
                  <th className="py-2.5 px-3">SLA</th>
                  <th className="py-2.5 px-3">Produk</th>
                  <th className="py-2.5 px-3">Tim / Teknisi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredModalRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-muted-foreground">
                      Tidak ada order yang cocok.
                    </td>
                  </tr>
                ) : (
                  filteredModalRows.map((item, idx) => {
                    const o = item.order;
                    const st = getEffectiveStatusInfo(o);
                    const sla = getSlaPriority(o);
                    return (
                      <tr key={`${o.sc_normalized}-${idx}`} className="hover:bg-muted/40">
                        <td className="py-2.5 px-3 text-center font-mono text-muted-foreground">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-mono font-semibold text-foreground">{o.sc_normalized}</div>
                          <div className="text-[11px] text-muted-foreground truncate max-w-[200px]">
                            {o.customer_name || '-'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-foreground">{o.workzone || '-'}</div>
                          <div className="text-[10.5px] text-muted-foreground">{item.sa}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusBadge status={st.status} />
                          <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                            {fmtShortDate(
                              st.status === 'PS' ? getEffectivePsDate(o) : st.status === 'CANCELED' && getOrderFalloutDate(o) ? getOrderFalloutDate(o) : getEffectiveStatusDate(o),
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-muted-foreground">
                          {st.status !== 'PS' ? sla.bucket || '-' : 'Selesai'}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-foreground">
                            {getOrderProductName(o) || '-'}
                          </div>
                          <div className="text-[10.5px] text-muted-foreground truncate max-w-[140px]">
                            {o.package_name || '-'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-foreground">
                            {o.tim_nama || 'Unassigned'}
                          </div>
                          {o.teknisi_nama && (
                            <div className="text-[10.5px] text-muted-foreground truncate max-w-[140px]">
                              {o.teknisi_nama}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="px-6 py-3 border-t border-border bg-muted/40 text-xs text-muted-foreground">
            Menampilkan {filteredModalRows.length} dari {modalRows.length} order
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

function SubHeaders({ alt }: { alt: boolean }) {
  const cls = alt ? 'bg-muted/90' : '';
  return (
    <>
      <th className={`px-1.5 py-1.5 text-center font-semibold border-b border-border ${cls}`}>Pagi</th>
      <th className={`px-1.5 py-1.5 text-center font-semibold border-b border-border ${cls}`}>Siang</th>
      <th className={`px-1.5 py-1.5 text-center font-semibold border-b border-border ${cls}`}>PS</th>
      <th className={`px-1.5 py-1.5 text-center font-semibold border-b border-r border-border ${cls}`}>Kdl</th>
    </>
  );
}

function CellGroup({ node }: { node: React.ReactNode }) {
  return <>{node}</>;
}

export default SaSummaryMatrixCard;
