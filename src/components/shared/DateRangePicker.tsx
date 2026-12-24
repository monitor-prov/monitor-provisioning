import { format } from 'date-fns';
import { Calendar as CalendarIcon, X } from 'lucide-react';
import type { DateRange } from 'react-day-picker';
import { Popover, PopoverContent, PopoverTrigger } from 'src/components/ui/popover';
import { Calendar } from 'src/components/ui/calendar';
import { cn } from 'src/lib/utils';

interface DateRangePickerProps {
  value: DateRange | undefined;
  onChange: (next: DateRange | undefined) => void;
  placeholder?: string;
  className?: string;
}

export function DateRangePicker({
  value,
  onChange,
  placeholder = 'Rentang Tanggal',
  className,
}: DateRangePickerProps) {
  const hasVal = Boolean(value?.from);

  const label = value?.from
    ? value.to
      ? `${format(value.from, 'dd MMM yy')} – ${format(value.to, 'dd MMM yy')}`
      : format(value.from, 'dd MMM yyyy')
    : placeholder;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex items-center justify-between gap-2 w-full h-[38px] px-3 rounded-lg border border-input bg-card text-xs text-left transition-colors hover:border-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25',
            hasVal && 'border-primary/50 text-foreground font-medium',
            !hasVal && 'text-muted-foreground',
            className,
          )}
        >
          <span className="inline-flex items-center gap-2 min-w-0 truncate">
            <CalendarIcon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <span className="truncate">{label}</span>
          </span>
          {hasVal && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Hapus rentang tanggal"
              onClick={(e) => {
                e.stopPropagation();
                onChange(undefined);
              }}
              className="w-4 h-4 rounded-full hover:bg-lighterror hover:text-error text-muted-foreground flex items-center justify-center shrink-0"
            >
              <X className="h-3 w-3" />
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0 rounded-xl border border-border shadow-lg">
        <Calendar
          mode="range"
          selected={value}
          onSelect={onChange}
          numberOfMonths={1}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}
