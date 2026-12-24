import { useMemo, useState } from 'react';
import { Check, ChevronsUpDown, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from 'src/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from 'src/components/ui/command';
import { Badge } from 'src/components/ui/badge';
import { cn } from 'src/lib/utils';

export interface ComboboxOption {
  value: string;
  label: string;
  group?: string;
}

interface MultiSelectComboboxProps {
  options: ComboboxOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
}

export function MultiSelectCombobox({
  options,
  selected,
  onChange,
  placeholder,
  searchPlaceholder = 'Cari...',
  disabled = false,
  className,
}: MultiSelectComboboxProps) {
  const [open, setOpen] = useState(false);

  const grouped = useMemo(() => {
    const map = new Map<string, ComboboxOption[]>();
    options.forEach((opt) => {
      const g = opt.group || '';
      const list = map.get(g) || [];
      list.push(opt);
      map.set(g, list);
    });
    return Array.from(map.entries());
  }, [options]);

  const labelByValue = useMemo(() => {
    const m = new Map<string, string>();
    options.forEach((o) => m.set(o.value, o.label));
    return m;
  }, [options]);

  const toggle = (val: string) => {
    if (selected.includes(val)) {
      onChange(selected.filter((v) => v !== val));
    } else {
      onChange([...selected, val]);
    }
  };

  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-expanded={open}
          className={cn(
            'flex items-center justify-between gap-1.5 w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-input bg-card text-xs text-left transition-colors hover:border-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 disabled:opacity-65 disabled:cursor-not-allowed disabled:bg-muted',
            selected.length > 0 && 'border-primary/50',
            className,
          )}
        >
          <div className="flex items-center gap-1 flex-wrap min-w-0 flex-1">
            {selected.length === 0 ? (
              <span className="text-muted-foreground truncate">{placeholder}</span>
            ) : selected.length <= 2 ? (
              selected.map((val) => (
                <Badge
                  key={val}
                  variant="lightPrimary"
                  className="text-[10.5px] font-semibold px-1.5 py-0 rounded-md max-w-[115px] truncate"
                >
                  {labelByValue.get(val) || val}
                </Badge>
              ))
            ) : (
              <Badge variant="lightPrimary" className="text-[10.5px] font-semibold px-2 py-0 rounded-md">
                {placeholder}: {selected.length} dipilih
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {selected.length > 0 && !disabled && (
              <span
                role="button"
                tabIndex={-1}
                aria-label={`Hapus filter ${placeholder}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange([]);
                }}
                className="w-4 h-4 rounded-full hover:bg-lighterror hover:text-error text-muted-foreground flex items-center justify-center transition-colors"
              >
                <X className="h-3 w-3" />
              </span>
            )}
            <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground opacity-70" />
          </div>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[260px] p-0 rounded-xl border border-border shadow-lg">
        <Command>
          <CommandInput placeholder={searchPlaceholder} className="h-9 text-xs" />
          <CommandList className="max-h-60">
            <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">
              Tidak ditemukan.
            </CommandEmpty>
            {grouped.map(([groupName, items]) => (
              <CommandGroup key={groupName || '_default'} heading={groupName || undefined}>
                {items.map((opt) => {
                  const isSel = selected.includes(opt.value);
                  return (
                    <CommandItem
                      key={opt.value}
                      value={`${opt.label} ${opt.value} ${opt.group || ''}`}
                      onSelect={() => toggle(opt.value)}
                      className="text-xs py-2 px-2.5 cursor-pointer flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{opt.label}</span>
                      <Check
                        className={cn(
                          'h-3.5 w-3.5 shrink-0 text-primary transition-opacity',
                          isSel ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

interface SearchableSelectProps {
  options: ComboboxOption[];
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  allowClear?: boolean;
  disabled?: boolean;
  className?: string;
}

export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder,
  allowClear = true,
  disabled = false,
  className,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);

  const grouped = useMemo(() => {
    const map = new Map<string, ComboboxOption[]>();
    options.forEach((opt) => {
      const g = opt.group || '';
      const list = map.get(g) || [];
      list.push(opt);
      map.set(g, list);
    });
    return Array.from(map.entries());
  }, [options]);

  const activeLabel = useMemo(
    () => options.find((o) => o.value === value)?.label || '',
    [options, value],
  );

  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-expanded={open}
          className={cn(
            'flex items-center justify-between gap-2 w-full h-10 px-3 rounded-lg border border-input bg-card text-xs text-left transition-colors hover:border-primary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 disabled:opacity-65 disabled:cursor-not-allowed disabled:bg-muted',
            className,
          )}
        >
          <span className={cn('truncate', !activeLabel && 'text-muted-foreground')}>
            {activeLabel || placeholder}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {allowClear && value && !disabled && (
              <span
                role="button"
                tabIndex={-1}
                aria-label="Kosongkan pilihan"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange('');
                }}
                className="w-4 h-4 rounded-full hover:bg-lighterror hover:text-error text-muted-foreground flex items-center justify-center"
              >
                <X className="h-3 w-3" />
              </span>
            )}
            <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground opacity-70" />
          </div>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[320px] p-0 rounded-xl border border-border shadow-lg">
        <Command>
          <CommandInput placeholder="Cari..." className="h-9 text-xs" />
          <CommandList className="max-h-60">
            <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">
              Tidak ditemukan.
            </CommandEmpty>
            {grouped.map(([groupName, items]) => (
              <CommandGroup key={groupName || '_default'} heading={groupName || undefined}>
                {items.map((opt) => {
                  const isSel = value === opt.value;
                  return (
                    <CommandItem
                      key={opt.value}
                      value={`${opt.label} ${opt.value} ${opt.group || ''}`}
                      onSelect={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className="text-xs py-2 px-2.5 cursor-pointer flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{opt.label}</span>
                      <Check
                        className={cn(
                          'h-3.5 w-3.5 shrink-0 text-primary transition-opacity',
                          isSel ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
