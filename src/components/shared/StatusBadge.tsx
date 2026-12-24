import type { EffectiveStatus } from 'src/types/kawal';

const STATUS_STYLES: Record<EffectiveStatus, { wrap: string; dot: string }> = {
  PS: { wrap: 'bg-lightsuccess text-success', dot: 'bg-success' },
  OPEN: { wrap: 'bg-lightprimary text-primary', dot: 'bg-primary' },
  OGP: { wrap: 'bg-lightsecondary text-secondary', dot: 'bg-secondary animate-pulse' },
  KENDALA: { wrap: 'bg-lightwarning text-warning', dot: 'bg-warning' },
  'BELUM PI': { wrap: 'bg-lightinfo text-info', dot: 'bg-info' },
  CANCELED: { wrap: 'bg-muted text-muted-foreground', dot: 'bg-muted-foreground' },
};

export function StatusBadge({ status }: { status: EffectiveStatus }) {
  const st = STATUS_STYLES[status] || STATUS_STYLES.CANCELED;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${st.wrap}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
      {status}
    </span>
  );
}
