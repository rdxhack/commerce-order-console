import { ArrowLeft, PackageCheck, Truck, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Timeline from '../components/orders/Timeline';
import { ApiError } from '../api/client';
import { ConfirmDialog, ErrorAlert, PageHeader, Skeleton, StatusBadge } from '../components/ui';
import { useChangeStatus, useOrder } from '../hooks/queries';
import { addressLines, formatDateTime, formatMoney } from '../utils/format';

export default function OrderDetails() {
  const { id = '' } = useParams();
  const { data: order, isLoading, error, refetch } = useOrder(id);
  const change = useChangeStatus(id);
  const [confirming, setConfirming] = useState(false);

  if (isLoading) return <Skeleton className="h-96" />;
  if (error || !order) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <>
        <Link to="/orders" className="mb-4 inline-flex items-center gap-1 text-sm text-blue-600"><ArrowLeft size={14} aria-hidden /> Back to orders</Link>
        <ErrorAlert title={notFound ? 'Order not found' : 'Could not load this order'} onRetry={notFound ? undefined : () => refetch()}>{error?.message}</ErrorAlert>
      </>
    );
  }

  const can = (s: string) => order.allowedTransitions.includes(s as never);
  const busy = change.isPending;

  return (
    <>
      <Link to="/orders" className="mb-4 inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"><ArrowLeft size={14} aria-hidden /> Back to orders</Link>
      <PageHeader
        title={order.orderReference}
        subtitle={`Placed ${formatDateTime(order.createdAt)} · ${order.customer ? `${order.customer.name} (${order.customer.email})` : 'No customer (placed before customers were required)'}`}
        actions={<StatusBadge status={order.status} />}
      />
      {change.isError && <div className="mb-4"><ErrorAlert title={change.error.message}>The order has been refreshed with its latest state.</ErrorAlert></div>}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="card overflow-x-auto" aria-label="Order items">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr><th scope="col" className="px-4 py-3">Product</th><th scope="col" className="px-4 py-3">SKU</th><th scope="col" className="px-4 py-3 text-right">Qty</th><th scope="col" className="px-4 py-3 text-right">Unit price</th><th scope="col" className="px-4 py-3 text-right">Line total</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {order.items.map((i) => (
                  <tr key={i.id}><td className="px-4 py-3 font-medium">{i.productName}</td><td className="px-4 py-3 text-slate-600">{i.sku}</td><td className="px-4 py-3 text-right">{i.quantity}</td><td className="px-4 py-3 text-right">{formatMoney(i.unitPrice)}</td><td className="px-4 py-3 text-right">{formatMoney(i.lineTotal)}</td></tr>
                ))}
              </tbody>
              <tfoot><tr className="border-t border-slate-200"><td colSpan={4} className="px-4 py-3 text-right font-medium">Grand total</td><td className="px-4 py-3 text-right text-base font-semibold" data-testid="grand-total">{formatMoney(order.totalAmount)}</td></tr></tfoot>
            </table>
          </section>
          <section className="card p-4" aria-label="Actions">
            <h2 className="mb-3 font-semibold">Actions</h2>
            {order.allowedTransitions.length === 0 ? (
              <p className="text-sm text-slate-500">This order is {order.status.toLowerCase()}; no further actions are available.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {can('PACKED') && <button className="btn-primary" disabled={busy} onClick={() => change.mutate('PACKED')}><PackageCheck size={16} aria-hidden /> Mark as Packed</button>}
                {can('SHIPPED') && <button className="btn-primary" disabled={busy} onClick={() => change.mutate('SHIPPED')}><Truck size={16} aria-hidden /> Mark as Shipped</button>}
                {can('CANCELLED') && <button className="btn-secondary !text-red-700" disabled={busy} onClick={() => setConfirming(true)}><XCircle size={16} aria-hidden /> Cancel Order</button>}
              </div>
            )}
          </section>
        </div>
        <div className="space-y-6">
          <section className="card h-fit p-4" aria-label="Ship to">
            <h2 className="mb-2 font-semibold">Ship to</h2>
            {order.shippingAddress ? (
              <address className="text-sm not-italic text-slate-600">
                <p className="font-medium text-slate-900">{order.shippingAddress.name}</p>
                {addressLines(order.shippingAddress).map((l) => <p key={l}>{l}</p>)}
                {order.shippingAddress.phone && <p className="mt-1">Phone: {order.shippingAddress.phone}</p>}
                {addressLines(order.shippingAddress).length === 0 && <p className="text-slate-400">No address on file when this order was placed.</p>}
              </address>
            ) : <p className="text-sm text-slate-500">No shipping address (placed before customers were required).</p>}
          </section>
          <section className="card h-fit p-4" aria-label="Timeline">
            <h2 className="mb-4 font-semibold">Fulfilment timeline</h2>
            <Timeline history={order.history} />
          </section>
        </div>
      </div>
      <ConfirmDialog
        open={confirming} busy={busy} title={`Cancel ${order.orderReference}?`} confirmLabel="Yes, cancel order"
        message="The order will be cancelled and the reserved stock returned to inventory. This cannot be undone."
        onCancel={() => setConfirming(false)}
        onConfirm={() => change.mutate('CANCEL', { onSettled: () => setConfirming(false) })}
      />
    </>
  );
}
