import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import CustomerFormDialog from '../components/customers/CustomerFormDialog';
import { ConfirmDialog, EmptyState, ErrorAlert, PageHeader, Skeleton } from '../components/ui';
import Pagination from '../components/ui/Pagination';
import { useCustomerMutations, useCustomers } from '../hooks/queries';
import { useDebounced } from '../hooks/useDebounced';
import type { Customer } from '../types';

export default function Customers() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search.trim());
  useEffect(() => setPage(1), [debounced]);
  const { data, isLoading, error, refetch } = useCustomers({ search: debounced, page, limit: 10 });
  const { create, update, remove } = useCustomerMutations();
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Customer | null>(null);
  const close = () => { setEditing(null); create.reset(); update.reset(); };

  return (
    <>
      <PageHeader title="Customers" subtitle="People you take orders for"
        actions={<button className="btn-primary" onClick={() => setEditing('new')}><Plus size={16} aria-hidden /> Add Customer</button>} />
      <div className="relative mb-4 max-w-sm">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
        <input aria-label="Search customers" placeholder="Search by name, email or phone" className="input !pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {error && <ErrorAlert title="Could not load customers" onRetry={() => refetch()}>{error.message}</ErrorAlert>}
      {isLoading && <Skeleton className="h-64" />}
      {data && (
        <div className="card overflow-hidden">
          {data.customers.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr><th scope="col" className="px-4 py-3">Name</th><th scope="col" className="px-4 py-3">Email</th><th scope="col" className="px-4 py-3">Phone</th><th scope="col" className="px-4 py-3">Location</th><th scope="col" className="px-4 py-3 text-right">Orders</th><th scope="col" className="px-4 py-3 text-right">Actions</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.customers.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50" data-testid="customer-row">
                      <td className="px-4 py-3 font-medium"><Link className="text-slate-900 hover:text-blue-700 hover:underline" to={`/customers/${c.id}`}>{c.name}</Link></td>
                      <td className="px-4 py-3 text-slate-600">{c.email}</td>
                      <td className="px-4 py-3 text-slate-600">{c.phone ?? '—'}</td>
                      <td className="px-4 py-3 text-slate-600">{[c.city, c.state].filter(Boolean).join(', ') || '—'}</td>
                      <td className="px-4 py-3 text-right">{c.orderCount > 0 ? <Link className="font-medium text-blue-600 hover:underline" to={`/orders?customerId=${c.id}`}>{c.orderCount}</Link> : 0}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">
                          <button className="btn-secondary !px-2.5" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}><Pencil size={16} aria-hidden /></button>
                          <button className="btn-secondary !px-2.5 !text-red-700" aria-label={`Delete ${c.name}`} onClick={() => setDeleting(c)}><Trash2 size={16} aria-hidden /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState title={debounced ? 'No customers match your search' : 'No customers yet'} hint={debounced ? undefined : 'Add a customer to link orders to them.'} />}
          <Pagination pagination={data.pagination} onPage={setPage} />
        </div>
      )}

      {editing && (
        <CustomerFormDialog
          customer={editing === 'new' ? undefined : editing} busy={create.isPending || update.isPending} error={create.error ?? update.error} onClose={close}
          onSubmit={(input) => editing === 'new'
            ? create.mutate(input, { onSuccess: close })
            : update.mutate({ id: editing.id, input }, { onSuccess: close })}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)} busy={remove.isPending} title={`Delete ${deleting?.name ?? 'customer'}?`} cancelLabel="Keep customer" confirmLabel="Yes, delete customer"
        message={deleting && deleting.orderCount > 0 ? `${deleting.name} has ${deleting.orderCount} order(s), so the server will refuse to delete them.` : 'This customer will be permanently removed.'}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting.id, { onSettled: () => setDeleting(null) })}
      />
    </>
  );
}
