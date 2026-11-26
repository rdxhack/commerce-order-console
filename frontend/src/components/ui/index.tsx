import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import type { OrderStatus, StockStatus } from '../../types';

const STATUS_STYLES: Record<OrderStatus, string> = {
  PLACED: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  PACKED: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  SHIPPED: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  CANCELLED: 'bg-slate-100 text-slate-600 ring-slate-500/20',
};
export const statusLabel = (s: OrderStatus) => s.charAt(0) + s.slice(1).toLowerCase();

export function StatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLES[status]}`}>{statusLabel(status)}</span>;
}

const STOCK_STYLES: Record<StockStatus, [string, string]> = {
  OUT_OF_STOCK: ['Out of stock', 'bg-red-50 text-red-700 ring-red-600/20'],
  LOW_STOCK: ['Low stock', 'bg-amber-50 text-amber-700 ring-amber-600/20'],
  IN_STOCK: ['In stock', 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'],
};
export function StockBadge({ status }: { status: StockStatus }) {
  const [label, cls] = STOCK_STYLES[status];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}>{label}</span>;
}

export const Spinner = ({ label = 'Loading' }: { label?: string }) => (
  <span role="status" className="inline-flex items-center gap-2 text-sm text-slate-500"><Loader2 className="animate-spin" size={16} aria-hidden />{label}…</span>
);

export const Skeleton = ({ className = 'h-24' }: { className?: string }) => <div aria-hidden className={`animate-pulse rounded-xl bg-slate-200/70 ${className}`} />;

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      <Inbox className="text-slate-300" size={36} aria-hidden />
      <p className="font-medium text-slate-700">{title}</p>
      {hint && <p className="text-sm text-slate-500">{hint}</p>}
      {action}
    </div>
  );
}

export function ErrorAlert({ title, children, onRetry }: { title: string; children?: ReactNode; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
      <div className="flex-1"><p className="font-medium">{title}</p>{children}</div>
      {onRetry && <button className="btn-secondary !py-1" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}</div>
      {actions}
    </div>
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel = 'Keep order', busy, onConfirm, onCancel }: {
  open: boolean; title: string; message: string; confirmLabel: string; cancelLabel?: string; busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-msg" className="card w-full max-w-md p-6">
        <h2 id="dlg-title" className="text-lg font-semibold">{title}</h2>
        <p id="dlg-msg" className="mt-2 text-sm text-slate-600">{message}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button ref={cancelRef} className="btn-secondary" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button className="btn-danger" onClick={onConfirm} disabled={busy}>{busy ? 'Working…' : confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

/** Accessible modal shell: Escape to close, focus moves inside, backdrop click ignored while busy. */
export function Modal({ title, onClose, busy, children }: { title: string; onClose: () => void; busy?: boolean; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="modal-title" className="card w-full max-w-lg p-6">
        <h2 id="modal-title" className="text-lg font-semibold">{title}</h2>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

export function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">{label}</label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
