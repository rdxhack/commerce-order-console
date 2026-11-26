import { ArrowLeft, Pencil, Star, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import ImagePicker from '../components/products/ImagePicker';
import ProductFormDialog from '../components/products/ProductFormDialog';
import ProductImage from '../components/products/ProductImage';
import { ConfirmDialog, ErrorAlert, PageHeader, Skeleton, StockBadge } from '../components/ui';
import { useImageMutations, useProduct, useProductMutations, useSaveProduct } from '../hooks/queries';
import { formatDateTime, formatMoney } from '../utils/format';

const MAX_IMAGES = 8;

export default function ProductDetails() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data: product, isLoading, error, refetch } = useProduct(id);
  const { remove } = useProductMutations();
  const save = useSaveProduct();
  const images = useImageMutations(id);
  const [selected, setSelected] = useState(0);
  const [pending, setPending] = useState<File[]>([]);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (isLoading) return <Skeleton className="h-96" />;
  if (error || !product) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <>
        <Link to="/products" className="mb-4 inline-flex items-center gap-1 text-sm text-blue-600"><ArrowLeft size={14} aria-hidden /> Back to products</Link>
        <ErrorAlert title={notFound ? 'Product not found' : 'Could not load this product'} onRetry={notFound ? undefined : () => refetch()}>{error?.message}</ErrorAlert>
      </>
    );
  }

  const gallery = product.images;
  const current = gallery[Math.min(selected, gallery.length - 1)];
  const slotsLeft = MAX_IMAGES - gallery.length;

  return (
    <>
      <Link to="/products" className="mb-4 inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"><ArrowLeft size={14} aria-hidden /> Back to products</Link>
      <PageHeader title={product.name} subtitle={`SKU ${product.sku}`}
        actions={
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden /> Edit</button>
            <button className="btn-secondary !text-red-700" onClick={() => setDeleting(true)}><Trash2 size={16} aria-hidden /> Delete</button>
          </div>
        } />
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-label="Product images" className="card p-4">
          <ProductImage src={current?.url ?? null} alt={product.name} variant="main" />
          {gallery.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Image thumbnails">
              {gallery.map((img, i) => (
                <li key={img.id} className="group relative">
                  <button type="button" onClick={() => setSelected(i)} aria-label={`Show image ${i + 1}`} aria-current={i === selected}
                    className={`block overflow-hidden rounded-lg border-2 ${i === selected ? 'border-blue-600' : 'border-transparent'}`}>
                    <ProductImage src={img.url} alt={`${product.name} thumbnail ${i + 1}`} variant="thumb" displayPx={64} className="h-16 w-16 !rounded-none" />
                  </button>
                  {i === 0 && <span className="absolute left-1 top-1 rounded bg-blue-600 px-1 text-[10px] font-medium text-white">Primary</span>}
                  <div className="mt-1 flex justify-center gap-1">
                    {i !== 0 && <button className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label={`Make image ${i + 1} primary`} disabled={images.makePrimary.isPending}
                      onClick={() => { images.makePrimary.mutate(img.id); setSelected(0); }}><Star size={14} /></button>}
                    <button className="rounded p-1 text-red-600 hover:bg-red-50" aria-label={`Delete image ${i + 1}`} disabled={images.remove.isPending}
                      onClick={() => { images.remove.mutate(img.id); setSelected(0); }}><Trash2 size={14} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 border-t border-slate-100 pt-4">
            {slotsLeft > 0 ? (
              <>
                <ImagePicker files={pending} onChange={setPending} slotsLeft={slotsLeft} disabled={images.upload.isPending} label="Add images" />
                {pending.length > 0 && (
                  <button className="btn-primary mt-3" disabled={images.upload.isPending} onClick={() => images.upload.mutate(pending, { onSuccess: () => setPending([]) })}>
                    <Upload size={16} aria-hidden /> {images.upload.isPending ? 'Uploading…' : `Upload ${pending.length} image${pending.length === 1 ? '' : 's'}`}
                  </button>
                )}
              </>
            ) : <p className="text-sm text-slate-500">This product has the maximum of {MAX_IMAGES} images. Delete one to add another.</p>}
          </div>
        </section>

        <section aria-label="Product information" className="card h-fit space-y-4 p-5">
          <div className="flex items-center justify-between">
            <p className="text-3xl font-semibold" data-testid="product-price">{formatMoney(product.price)}</p>
            <StockBadge status={product.stockStatus} />
          </div>
          <dl className="grid grid-cols-2 gap-y-3 text-sm">
            <dt className="text-slate-500">Available stock</dt><dd className="font-medium" data-testid="product-stock">{product.stockQuantity}</dd>
            <dt className="text-slate-500">SKU</dt><dd className="font-medium">{product.sku}</dd>
            <dt className="text-slate-500">Added</dt><dd>{formatDateTime(product.createdAt)}</dd>
            <dt className="text-slate-500">Last updated</dt><dd>{formatDateTime(product.updatedAt)}</dd>
          </dl>
          <div>
            <h2 className="mb-1 text-sm font-semibold">Description</h2>
            <p className="whitespace-pre-line text-sm text-slate-600">{product.description || 'No description yet.'}</p>
          </div>
          <Link to="/create-order" className="btn-primary w-full">Create an order</Link>
        </section>
      </div>

      {editing && (
        <ProductFormDialog product={product} busy={save.isPending} error={save.error} onClose={() => { setEditing(false); save.reset(); }}
          onSubmit={(input, imageChanges) => save.mutate({ id: product.id, input, images: imageChanges }, { onSuccess: () => setEditing(false) })} />
      )}
      <ConfirmDialog
        open={deleting} busy={remove.isPending} title={`Delete ${product.name}?`} cancelLabel="Keep product" confirmLabel="Yes, delete product"
        message="Products that were never ordered are removed with their images. Products that appear in past orders are archived: hidden from the catalogue and new orders, with order history intact."
        onCancel={() => setDeleting(false)}
        onConfirm={() => remove.mutate(product.id, { onSuccess: () => navigate('/products'), onSettled: () => setDeleting(false) })}
      />
    </>
  );
}
