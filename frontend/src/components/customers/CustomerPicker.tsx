import { Check, ChevronDown, Search } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useCustomers } from '../../hooks/queries';
import { useDebounced } from '../../hooks/useDebounced';
import type { Customer } from '../../types';

interface Props {
  id: string;
  selected: Customer | null;
  onSelect: (customer: Customer) => void;
  disabled?: boolean;
}

/**
 * Themed, searchable customer picker (ARIA select-only combobox + listbox) used instead of a native
 * <select>, whose popup is drawn by the OS and cannot be styled. Results come from the server search.
 */
export default function CustomerPicker({ id, selected, onSelect, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = useId();
  const debounced = useDebounced(query.trim(), 200);
  const { data, isLoading, error } = useCustomers({ search: debounced, limit: 20 });
  const options = data?.customers ?? [];

  useEffect(() => { setActive(0); }, [debounced, open]);
  useEffect(() => { if (open) search.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const close = (refocus = true) => { setOpen(false); setQuery(''); if (refocus) trigger.current?.focus(); };
  const choose = (c: Customer) => { onSelect(c); close(); };

  const onTriggerKey = (e: KeyboardEvent) => {
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); setOpen(true); }
  };
  const onSearchKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); const c = options[active]; if (c) choose(c); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') close(false);
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger} id={id} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        disabled={disabled} onClick={() => setOpen((o) => !o)} onKeyDown={onTriggerKey}
        className="input flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60"
      >
        {selected
          ? <span className="min-w-0 truncate"><span className="font-medium">{selected.name}</span> <span className="text-slate-500">— {selected.email}</span></span>
          : <span className="text-slate-400">Select a customer…</span>}
        <ChevronDown size={16} className={`shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>

      {open && (
        <div className="absolute z-30 mt-1.5 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="relative border-b border-slate-100 p-2">
            <Search size={14} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              ref={search} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onSearchKey}
              placeholder="Search name, email or phone" aria-label="Search customers" aria-controls={listId} aria-autocomplete="list"
              aria-activedescendant={options[active] ? `${listId}-${options[active]!.id}` : undefined}
              className="input !py-1.5 !pl-8"
            />
          </div>
          <ul id={listId} role="listbox" aria-label="Customers" className="max-h-64 overflow-y-auto p-1">
            {isLoading && <li className="px-3 py-2 text-sm text-slate-500">Loading…</li>}
            {error && <li role="alert" className="px-3 py-2 text-sm text-red-600">Could not load customers</li>}
            {!isLoading && !error && options.length === 0 && <li className="px-3 py-3 text-center text-sm text-slate-500">No customers match “{debounced}”</li>}
            {options.map((c, i) => {
              const isSelected = c.id === selected?.id;
              return (
                <li
                  key={c.id} id={`${listId}-${c.id}`} role="option" aria-selected={isSelected}
                  onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(c)}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm ${i === active ? 'bg-blue-50' : ''}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate font-medium ${i === active ? 'text-blue-700' : 'text-slate-900'}`}>{c.name}</span>
                    <span className="block truncate text-xs text-slate-500">{c.email}</span>
                  </span>
                  {c.missingShippingFields.length > 0 && <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20">Details missing</span>}
                  {isSelected && <Check size={16} className="shrink-0 text-blue-600" aria-hidden />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
