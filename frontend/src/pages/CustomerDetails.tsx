import { ArrowLeft, Mail, MapPin, Pencil, Phone } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import CustomerFormDialog from '../components/customers/CustomerFormDialog';
import OrdersTable from '../components/orders/OrdersTable';
import { EmptyState, ErrorAlert, PageHeader, Skeleton } from '../components/ui';
import { useCustomer, useCustomerMutations, useOrders } from '../hooks/queries';
import { addressLines, formatDateTime, formatMoney } from '../utils/format';

export default function CustomerDetails() {
  const { id = '' } = useParams();
  const { data: customer, isLoading, error, refetch } = useCustomer(id);
  const orders = useOrders({ customerId: id, page: 1, limit: 10 });
  const { update } = useCustomerMutations();
  const [editing, setEditing] = useState(false);

  if (isLoading) return <Skeleton className="h-96" />;
  if (error || !customer) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <>
        <Link to="/customers" className="mb-4 inline-flex items-center gap-1 text-sm text-blue-600"><ArrowLeft size={14} aria-hidden /> Back to customers</Link>
        <ErrorAlert title={notFound ? 'Customer not found' : 'Could not load this customer'} onRetry={notFound ? undefined : () => refetch()}>{error?.message}</ErrorAlert>
      </>
    );
  }
  const lines = addressLines(customer);

  return (
    <>
      <Link to="/customers" className="mb-4 inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"><ArrowLeft size={14} aria-hidden /> Back to customers</Link>
      <PageHeader title={customer.name} subtitle={`Customer since ${formatDateTime(customer.createdAt)}`}
        actions={<button className="btn-secondary" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden /> Edit</button>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card h-fit space-y-4 p-5" aria-label="Customer profile">
          <p className="flex items-center gap-2 text-sm"><Mail size={16} className="text-slate-400" aria-hidden /> {customer.email}</p>
          <p className="flex items-center gap-2 text-sm"><Phone size={16} className="text-slate-400" aria-hidden /> {customer.phone ?? <span className="text-slate-400">No phone</span>}</p>
          <div className="flex gap-2 text-sm">
            <MapPin size={16} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
            {lines.length ? <address className="not-italic text-slate-600">{lines.map((l) => <p key={l}>{l}</p>)}</address> : <span className="text-slate-400">No address on file</span>}
          </div>
          <dl className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-sm">
            <div><dt className="text-slate-500">Orders</dt><dd className="text-xl font-semibold" data-testid="customer-orders">{customer.orderCount}</dd></div>
            <div><dt className="text-slate-500">Total spent</dt><dd className="text-xl font-semibold" data-testid="customer-spent">{formatMoney(customer.totalSpent ?? '0')}</dd></div>
          </dl>
          <p className="text-xs text-slate-500">Total spent excludes cancelled orders.</p>
        </section>
        <section className="card lg:col-span-2" aria-label="Order history">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="font-semibold">Order history</h2>
            <Link to="/create-order" className="text-sm font-medium text-blue-600 hover:underline">New order</Link>
          </div>
          {orders.isLoading ? <Skeleton className="m-4 h-32" /> : orders.data?.orders.length ? <OrdersTable orders={orders.data.orders} /> : <EmptyState title="No orders yet" hint="Select this customer when creating an order." />}
        </section>
      </div>
      {editing && (
        <CustomerFormDialog customer={customer} busy={update.isPending} error={update.error} onClose={() => { setEditing(false); update.reset(); }}
          onSubmit={(input) => update.mutate({ id: customer.id, input }, { onSuccess: () => setEditing(false) })} />
      )}
    </>
  );
}
