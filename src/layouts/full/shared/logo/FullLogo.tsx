import { KAWAL_LOGO_URL } from 'src/lib/kawal-logic';

interface FullLogoProps {
  compact?: boolean;
}

const FullLogo = ({ compact = false }: FullLogoProps) => {
  return (
    <div className="flex items-center gap-3 select-none">
      <img
        src={KAWAL_LOGO_URL}
        alt="KAWAL"
        className="w-9 h-9 rounded-xl object-cover shrink-0 border border-border shadow-xs"
      />
      {!compact && (
        <div className="leading-tight min-w-0">
          <div className="font-display font-extrabold text-[17px] tracking-tight text-foreground leading-none">
            KAWAL
          </div>
          <div className="text-[11px] text-muted-foreground font-medium truncate mt-0.5">
            Provisioning Ops
          </div>
        </div>
      )}
    </div>
  );
};

export default FullLogo;
