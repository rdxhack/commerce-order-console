import { CheckCircle2, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Cart from '../components/orders/Cart';
import ProductCard from '../components/products/ProductCard';
import { EmptyState, ErrorAlert, PageHeader, Skeleton } from '../components/ui';
import Pagination from '../components/ui/Pagination';
import { ApiError } from '../api/client';
import CustomerFormDialog from '../components/customers/CustomerFormDialog';
import CustomerPicker from '../components/customers/CustomerPicker';
import { errorMessage, useCreateOrder, useCustomer, useCustomerMutations, useProducts } from '../hooks/queries';
import { addressLines } from '../utils/format';
import { useCart } from '../hooks/useCart';
import { useDebounced } from '../hooks/useDebounced';
import type { Customer, OrderDetail } from '../types';

const FIELD_LABELS: Record<string, string> = { phone: 'phone number', addressLine1: 'address line 1', city: 'city', postalCode: 'postal code' };

export default function CreateOrder() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search.trim());
  useEffect(() => setPage(1), [debounced]);
  const { data: catalogue, isLoading, error, refetch } = useProducts({ search: debounced, page, limit: 10 });
  const products = catalogue?.products;
  const cart = useCart();
  const [customerId, setCustomerId] = useState('');
  const { create: createCustomer, update: updateCustomer } = useCustomerMutations();
  const [customerDialog, setCustomerDialog] = useState<Customer | 'new' | null>(null);
  const { data: customer } = useCustomer(customerId); // refetched automatically after the customer is edited
  const incomplete = Boolean(customer && customer.missingShippingFields.length > 0);
  const blockedReason = !customerId ? 'Select a customer to place this order.' : !customer ? 'Loading customer details…' : incomplete ? 'Complete the customer’s shipping details to place this order.' : undefined;
  const create = useCreateOrder();
  const [placed, setPlaced] = useState<OrderDetail | null>(null);

  const place = () => {
    setPlaced(null);
    create.mutate({ items: cart.lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })), customerId }, {
      onSuccess: (order) => { setPlaced(order); cart.clear(); },
    });
  };

  const apiError = create.error instanceof ApiError ? create.error : null;
  const shortages: Array<{ name: string; requested: number; available: number }> = apiError?.code === 'INSUFFICIENT_STOCK' ? apiError.details?.items ?? [] : [];

  return (
    <>
      <PageHeader title="Create Order" subtitle="Pick products, review the cart, then place the order" />
      {placed && (
        <div role="status" className="mb-4 flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 size={18} aria-hidden />
          <span>Order <strong>{placed.orderReference}</strong> placed successfully.</span>
          <Link className="ml-auto font-medium underline" to={`/orders/${placed.id}`}>View order</Link>
        </div>
      )}
      {create.isError && (
        <div className="mb-4">
          <ErrorAlert title={errorMessage(create.error)}>
            {shortages.length > 0 && <ul className="mt-1 list-disc pl-5">{shortages.map((s) => <li key={s.name}>{s.name}: requested {s.requested}, only {s.available} available</li>)}</ul>}
            <p className="mt-1">Nothing was ordered and stock was not changed. Catalogue stock has been refreshed.</p>
          </ErrorAlert>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-5">
        <section className="space-y-4 lg:col-span-3" aria-label="Product catalogue">
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
            <input aria-label="Search products" placeholder="Search by name or SKU" className="input !pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {error && <ErrorAlert title="Could not load products" onRetry={() => refetch()}>{error.message}</ErrorAlert>}
          {isLoading && <div className="grid gap-4 sm:grid-cols-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-40" />)}</div>}
          {products && (products.length ? <div className="grid gap-4 sm:grid-cols-2">{products.map((p) => <ProductCard key={p.id} product={p} onAdd={cart.add} />)}</div> : <div className="card"><EmptyState title="No products match your search" /></div>)}
          {catalogue && catalogue.pagination.total > 0 && <div className="card"><Pagination pagination={catalogue.pagination} onPage={setPage} /></div>}
        </section>
        <div className="lg:col-span-2">
          <div className="space-y-4 lg:sticky lg:top-6">
            <section className="card p-4" aria-label="Customer">
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="order-customer" className="text-sm font-medium text-slate-700">Customer <span className="text-red-600" aria-hidden>*</span></label>
                <button type="button" className="text-sm font-medium text-blue-600 hover:underline" onClick={() => setCustomerDialog('new')}>+ New customer</button>
              </div>
              <CustomerPicker id="order-customer" selected={customer ?? null} onSelect={(c) => setCustomerId(c.id)} disabled={create.isPending} />
              {customer && (
                <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm" data-testid="customer-summary">
                  <p className="font-medium">{customer.name}</p>
                  <p className="text-slate-600">{customer.phone ?? <span className="text-amber-700">No phone</span>}</p>
                  {addressLines(customer).length > 0
                    ? <address className="mt-1 not-italic text-slate-600">{addressLines(customer).map((l) => <p key={l}>{l}</p>)}</address>
                    : <p className="mt-1 text-amber-700">No shipping address</p>}
                  {incomplete && (
                    <div role="alert" className="mt-2 text-amber-800">
                      <p>Missing for shipping: {customer.missingShippingFields.map((f) => FIELD_LABELS[f] ?? f).join(', ')}.</p>
                      <button type="button" className="mt-1 font-medium underline" onClick={() => setCustomerDialog(customer)}>Complete customer details</button>
                    </div>
                  )}
                </div>
              )}
            </section>
            <Cart lines={cart.lines} total={cart.total} busy={create.isPending} blockedReason={blockedReason} onQuantity={cart.setQuantity} onRemove={cart.remove} onPlace={place} />
          </div>
        </div>
      </div>
      {customerDialog && (
        <CustomerFormDialog
          customer={customerDialog === 'new' ? undefined : customerDialog} busy={createCustomer.isPending || updateCustomer.isPending}
          error={createCustomer.error ?? updateCustomer.error} onClose={() => { setCustomerDialog(null); createCustomer.reset(); updateCustomer.reset(); }}
          onSubmit={(input) => customerDialog === 'new'
            ? createCustomer.mutate(input, { onSuccess: (c) => { setCustomerId(c.id); setCustomerDialog(null); } })
            : updateCustomer.mutate({ id: customerDialog.id, input }, { onSuccess: () => setCustomerDialog(null) })}
        />
      )}
    </>
  );
}
