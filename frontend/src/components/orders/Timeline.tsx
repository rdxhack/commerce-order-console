import type { HistoryEntry } from '../../types';
import { formatDateTime } from '../../utils/format';
import { statusLabel } from '../ui';

export default function Timeline({ history }: { history: HistoryEntry[] }) {
  return (
    <ol className="relative ml-2 space-y-5 border-l border-slate-200 pl-6" aria-label="Fulfilment timeline">
      {history.map((h) => (
        <li key={h.id}>
          <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-blue-600" aria-hidden />
          <p className="text-sm font-medium">{h.fromStatus ? `${statusLabel(h.fromStatus)} → ${statusLabel(h.toStatus)}` : `Order ${statusLabel(h.toStatus).toLowerCase()}`}</p>
          <p className="text-xs text-slate-500">{formatDateTime(h.createdAt)}</p>
        </li>
      ))}
    </ol>
  );
}
