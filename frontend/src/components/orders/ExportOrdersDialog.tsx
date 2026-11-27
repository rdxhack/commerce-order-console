import { Download } from 'lucide-react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../api';
import { useOrders, errorMessage } from '../../hooks/queries';
import type { OrderStatus } from '../../types';
import { endOfLocalDayISO, startOfLocalDayISO, toDateInput } from '../../utils/format';
import { saveBlob } from '../../utils/download';
import { ErrorAlert, Field, Modal, statusLabel } from '../ui';

type StatusFilter = 'ALL' | OrderStatus;
const STATUSES: StatusFilter[] = ['ALL', 'PLACED', 'PACKED', 'SHIPPED', 'CANCELLED'];

const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return toDateInput(d); };
const today = () => toDateInput(new Date());
const PRESETS: Array<{ label: string; range: () => { from: string; to: string } }> = [
  { label: 'Today', range: () => ({ from: today(), to: today() }) },
  { label: 'Last 7 days', range: () => ({ from: daysAgo(6), to: today() }) },
  { label: 'Last 30 days', range: () => ({ from: daysAgo(29), to: today() }) },
  { label: 'This month', range: () => { const n = new Date(); return { from: toDateInput(new Date(n.getFullYear(), n.getMonth(), 1)), to: today() }; } },
  { label: 'All time', range: () => ({ from: '', to: '' }) },
];

const fileName = (from: string, to: string, status: StatusFilter) => {
  const range = from && to ? `${from}_to_${to}` : from ? `from-${from}` : to ? `until-${to}` : 'all-time';
  return `orders_${range}_${status.toLowerCase()}.csv`;
};

interface Props { defaultStatus?: StatusFilter; onClose: () => void }

export default function ExportOrdersDialog({ defaultStatus = 'ALL', onClose }: Props) {
  const initial = PRESETS[2]!.range();
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [status, setStatus] = useState<StatusFilter>(defaultStatus);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const invalidRange = Boolean(from && to && from > to);
  const range = { from: from ? startOfLocalDayISO(from) : undefined, to: to ? endOfLocalDayISO(to) : undefined };
  // live "how many orders match" using the same filters (and the same server-side definition) as the export itself
  const count = useOrders({ status, ...range, page: 1, limit: 1 }, !invalidRange);
  const total = invalidRange ? undefined : count.data?.pagination.total;
  const blockedReason = invalidRange ? 'The start date must be on or before the end date.' : total === 0 ? 'No orders match these filters.' : undefined;

  const applyPreset = (r: { from: string; to: string }) => { setFrom(r.from); setTo(r.to); setError(null); };
  const activePreset = PRESETS.find((p) => { const r = p.range(); return r.from === from && r.to === to; })?.label;

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const { blob, total: exported } = await api.exportOrders({ status, ...range });
      saveBlob(blob, fileName(from, to, status));
      toast.success(`Downloaded ${exported ?? total ?? ''} order${(exported ?? total) === 1 ? '' : 's'} as CSV`.replace('  ', ' '));
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Export orders to CSV" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        {error != null && <ErrorAlert title="Could not export orders">{errorMessage(error)}</ErrorAlert>}

        <div>
          <span className="mb-1 block text-sm font-medium text-slate-700">Created between</span>
          <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Date range presets">
            {PRESETS.map((p) => (
              <button key={p.label} type="button" onClick={() => applyPreset(p.range())} aria-pressed={activePreset === p.label}
                className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition ${activePreset === p.label ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50'}`}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="export-from" label="From" error={invalidRange ? 'Must be on or before the end date' : undefined}>
              <input id="export-from" type="date" className="input" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setError(null); }} aria-invalid={invalidRange} />
            </Field>
            <Field id="export-to" label="To">
              <input id="export-to" type="date" className="input" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setError(null); }} />
            </Field>
          </div>
          <p className="mt-1 text-xs text-slate-500">Both days are included, in your local time. Leave a date empty for no limit.</p>
        </div>

        <div role="radiogroup" aria-label="Order status">
          <span className="mb-1 block text-sm font-medium text-slate-700">Status</span>
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={status === s} onClick={() => { setStatus(s); setError(null); }}
                className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition ${status === s ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50'}`}>
                {s === 'ALL' ? 'All statuses' : statusLabel(s)}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 p-3 text-sm" aria-live="polite" data-testid="export-summary">
          {blockedReason
            ? <span className="text-amber-700">{blockedReason}</span>
            : total === undefined ? <span className="text-slate-500">Counting matching orders…</span>
            : <span><strong>{total}</strong> order{total === 1 ? '' : 's'} will be exported.</span>}
          <p className="mt-1 text-xs text-slate-500">One row per order: reference, status, dates, customer, items, total and ship-to address. Times are in UTC.</p>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="btn-primary" onClick={submit} disabled={busy || Boolean(blockedReason) || total === undefined}>
            <Download size={16} aria-hidden /> {busy ? 'Preparing…' : 'Download CSV'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
