import { Download, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ExportOrdersDialog from '../components/orders/ExportOrdersDialog';
import OrdersTable from '../components/orders/OrdersTable';
import Pagination from '../components/ui/Pagination';
import { EmptyState, ErrorAlert, PageHeader, Skeleton } from '../components/ui';
import { useDebounced } from '../hooks/useDebounced';
import { useOrders } from '../hooks/queries';
import type { OrderStatus } from '../types';

const STATUS_OPTIONS: Array<'ALL' | OrderStatus> = ['ALL', 'PLACED', 'PACKED', 'SHIPPED', 'CANCELLED'];

export default function Orders() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'ALL' | OrderStatus>('ALL');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [params, setParams] = useSearchParams();
  const customerId = params.get('customerId') ?? undefined;
  const debounced = useDebounced(search.trim());
  useEffect(() => setPage(1), [debounced, status, customerId]);
  const { data, isLoading, error, refetch } = useOrders({ search: debounced, status, customerId, page, limit: 10 });
  const filtered = Boolean(debounced) || status !== 'ALL' || Boolean(customerId);

  return (
    <>
      <PageHeader title="Orders" subtitle="Search, filter and manage fulfilment"
        actions={<button className="btn-secondary" onClick={() => setExporting(true)}><Download size={16} aria-hidden /> Export CSV</button>} />
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-[14rem] flex-1 sm:max-w-sm">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
          <input aria-label="Search orders by reference" placeholder="Search by reference or customer, e.g. ORD-0001" className="input !pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select aria-label="Filter by status" className="input !w-44" value={status} onChange={(e) => setStatus(e.target.value as 'ALL' | OrderStatus)}>
          {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s === 'ALL' ? 'All statuses' : s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
        </select>
        {filtered && <button className="btn-secondary" onClick={() => { setSearch(''); setStatus('ALL'); setParams({}); }}>Clear</button>}
      </div>
      {customerId && <p className="mb-3 text-sm text-slate-600">Showing orders for one customer. <Link to="/customers" className="text-blue-600 hover:underline">Back to customers</Link></p>}
      {error && <ErrorAlert title="Could not load orders" onRetry={() => refetch()}>{error.message}</ErrorAlert>}
      {isLoading && <Skeleton className="h-64" />}
      {data && (
        <div className="card overflow-hidden">
          {data.orders.length ? <OrdersTable orders={data.orders} /> : (
            <EmptyState title={filtered ? 'No orders match your filters' : 'No orders yet'} hint={filtered ? 'Try a different reference or status.' : 'Orders you create will appear here.'} />
          )}
          <Pagination pagination={data.pagination} onPage={setPage} />
        </div>
      )}
      {exporting && <ExportOrdersDialog defaultStatus={status} onClose={() => setExporting(false)} />}
    </>
  );
}
