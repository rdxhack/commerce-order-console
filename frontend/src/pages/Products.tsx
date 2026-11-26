import { Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import ProductCard from '../components/products/ProductCard';
import ProductFormDialog from '../components/products/ProductFormDialog';
import { ConfirmDialog, EmptyState, ErrorAlert, PageHeader, Skeleton } from '../components/ui';
import Pagination from '../components/ui/Pagination';
import { useDebounced } from '../hooks/useDebounced';
import { useProductMutations, useProducts, useSaveProduct } from '../hooks/queries';
import type { Product } from '../types';

export default function Products() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search.trim());
  useEffect(() => setPage(1), [debounced]);
  const { data, isLoading, error, refetch } = useProducts({ search: debounced, page, limit: 12 });
  // if the last item on a page was deleted, step back instead of showing an empty page
  useEffect(() => { if (data && data.products.length === 0 && page > 1) setPage(data.pagination.totalPages); }, [data, page]);
  const { remove } = useProductMutations();
  const save = useSaveProduct();
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);

  const close = () => { setEditing(null); save.reset(); };

  return (
    <>
      <PageHeader title="Products" subtitle="Manage the catalogue and live stock levels"
        actions={<button className="btn-primary" onClick={() => setEditing('new')}><Plus size={16} aria-hidden /> Add Product</button>} />
      <div className="relative mb-4 max-w-sm">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
        <input aria-label="Search products" placeholder="Search by name or SKU" className="input !pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {error && <ErrorAlert title="Could not load products" onRetry={() => refetch()}>{error.message}</ErrorAlert>}
      {isLoading && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-40" />)}</div>}
      {data && (data.products.length
        ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.products.map((p) => <ProductCard key={p.id} product={p} onEdit={setEditing} onDelete={setDeleting} />)}</div>
        : <div className="card"><EmptyState title={debounced ? 'No products match your search' : 'No products yet'} hint={debounced ? undefined : 'Add your first product to start taking orders.'} /></div>)}
      {data && data.pagination.total > 0 && <div className="card mt-4"><Pagination pagination={data.pagination} onPage={setPage} /></div>}

      {editing && (
        <ProductFormDialog
          product={editing === 'new' ? undefined : editing} busy={save.isPending} error={save.error} onClose={close}
          onSubmit={(input, images) => save.mutate({ id: editing === 'new' ? undefined : editing.id, input, images }, { onSuccess: close })}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)} busy={remove.isPending} title={`Delete ${deleting?.name ?? 'product'}?`} cancelLabel="Keep product" confirmLabel="Yes, delete product"
        message="Products that were never ordered are removed. Products that appear in past orders are archived: hidden from the catalogue and from new orders, while order history stays intact."
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting.id, { onSettled: () => setDeleting(null) })}
      />
    </>
  );
}
