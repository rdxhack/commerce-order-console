import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Pagination as P } from '../../types';

export default function Pagination({ pagination, onPage }: { pagination: P; onPage: (page: number) => void }) {
  const { page, totalPages, total, limit } = pagination;
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
      <span>{from}–{to} of {total}</span>
      <div className="flex items-center gap-2">
        <button className="btn-secondary !px-2" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} /></button>
        <span>Page {page} of {totalPages}</span>
        <button className="btn-secondary !px-2" aria-label="Next page" disabled={page >= totalPages} onClick={() => onPage(page + 1)}><ChevronRight size={16} /></button>
      </div>
    </nav>
  );
}
