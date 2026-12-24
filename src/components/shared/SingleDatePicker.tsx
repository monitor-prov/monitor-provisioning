import { useState } from 'react';
import { Calendar as CalendarIcon } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from 'src/components/ui/popover';
import { Calendar } from 'src/components/ui/calendar';
import { Button } from 'src/components/ui/button';
import { toLocalYMD } from 'src/lib/kawal-logic';
import { cn } from 'src/lib/utils';

interface SingleDatePickerProps {
  valueYmd: string;
  onChangeYmd: (nextYmd: string) => void;
  className?: string;
}

export function SingleDatePicker({ valueYmd, onChangeYmd, className }: SingleDatePickerProps) {
  const [open, setOpen] = useState(false);

  const selectedDate = (() => {
    if (!valueYmd) return new Date();
    const d = new Date(`${valueYmd}T00:00:00`);
    return isNaN(d.getTime()) ? new Date() : d;
  })();

  const formattedLabel = selectedDate.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex items-center justify-between gap-2 h-[38px] px-3 rounded-lg border border-input bg-card text-xs font-semibold text-foreground transition-colors hover:border-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25',
            className,
          )}
        >
          <span className="inline-flex items-center gap-2 truncate">
            <CalendarIcon className="h-3.5 w-3.5 text-primary shrink-0" />
            <span>{formattedLabel}</span>
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0 rounded-xl border border-border shadow-lg">
        <Calendar
          mode="single"
          selected={selectedDate}
          onSelect={(d) => {
            if (!d) return;
            onChangeYmd(toLocalYMD(d));
            setOpen(false);
          }}
          initialFocus
        />
        <div className="px-3 pb-3 pt-1 border-t border-border flex justify-end">
          <Button
            type="button"
            variant="ghostprimary"
            size="sm"
            className="h-7 text-xs"
            onClick={() => {
              onChangeYmd(toLocalYMD(new Date()));
              setOpen(false);
            }}
          >
            Hari Ini
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
