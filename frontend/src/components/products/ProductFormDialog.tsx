import { useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import type { Product, ProductInput } from '../../types';
import { ErrorAlert, Field, Modal } from '../ui';
import ImageManager, { NO_IMAGE_CHANGES, type ImageChanges } from './ImageManager';
import ImagePicker from './ImagePicker';

type Errors = Partial<Record<keyof ProductInput, string>>;

export function validateProduct(v: { sku: string; name: string; price: string; stockQuantity: string }): Errors {
  const e: Errors = {};
  if (!v.sku.trim()) e.sku = 'SKU is required';
  else if (!/^[A-Za-z0-9._-]+$/.test(v.sku.trim())) e.sku = 'Use letters, numbers, ".", "_" or "-" only';
  if (!v.name.trim()) e.name = 'Name is required';
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(v.price.trim())) e.price = 'Enter a non-negative price with at most 2 decimals';
  if (!/^\d+$/.test(v.stockQuantity.trim())) e.stockQuantity = 'Enter a whole number, 0 or more';
  return e;
}

interface Props {
  product?: Product; // edit mode when provided
  busy: boolean;
  error?: unknown;
  onSubmit: (input: ProductInput, images: ImageChanges) => void;
  onClose: () => void;
}

export default function ProductFormDialog({ product, busy, error, onSubmit, onClose }: Props) {
  const [v, setV] = useState({
    sku: product?.sku ?? '', name: product?.name ?? '', description: product?.description ?? '',
    price: product?.price ?? '', stockQuantity: String(product?.stockQuantity ?? 0),
  });
  const [errors, setErrors] = useState<Errors>({});
  const [images, setImages] = useState<File[]>([]);
  const firstId = product?.images[0]?.id ?? '';
  const [edit, setEdit] = useState({ files: [] as File[], removeIds: [] as string[], primaryId: firstId });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => {
    setV((p) => ({ ...p, [k]: e.target.value }));
    setErrors((p) => ({ ...p, [k]: undefined })); // clear a field's error as soon as it is edited
  };

  const apiError = error instanceof ApiError ? error : null;
  const skuTaken = apiError?.code === 'SKU_ALREADY_EXISTS';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validateProduct(v);
    setErrors(found);
    if (Object.keys(found).length) return;
    onSubmit({ sku: v.sku.trim(), name: v.name.trim(), description: v.description.trim(), price: v.price.trim(), stockQuantity: Number(v.stockQuantity) },
      product
        ? { files: edit.files, removeIds: edit.removeIds, primaryId: edit.primaryId && edit.primaryId !== firstId ? edit.primaryId : null }
        : { ...NO_IMAGE_CHANGES, files: images });
  };

  return (
    <Modal title={product ? `Edit ${product.name}` : 'Add product'} onClose={onClose} busy={busy}>
      <form onSubmit={submit} noValidate className="space-y-3">
        {apiError && !skuTaken && <ErrorAlert title={apiError.message} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="p-sku" label="SKU" error={errors.sku ?? (skuTaken ? apiError.message : undefined)}>
            <input id="p-sku" className="input" value={v.sku} onChange={set('sku')} aria-invalid={Boolean(errors.sku || skuTaken)} autoFocus />
          </Field>
          <Field id="p-name" label="Name" error={errors.name}>
            <input id="p-name" className="input" value={v.name} onChange={set('name')} aria-invalid={Boolean(errors.name)} />
          </Field>
        </div>
        <Field id="p-desc" label="Description">
          <textarea id="p-desc" className="input" rows={2} value={v.description} onChange={set('description')} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="p-price" label="Price (INR)" error={errors.price}>
            <input id="p-price" className="input" inputMode="decimal" value={v.price} onChange={set('price')} aria-invalid={Boolean(errors.price)} />
          </Field>
          <Field id="p-stock" label="Stock quantity" error={errors.stockQuantity} hint={product ? 'Setting this overrides the current stock.' : undefined}>
            <input id="p-stock" className="input" inputMode="numeric" value={v.stockQuantity} onChange={set('stockQuantity')} aria-invalid={Boolean(errors.stockQuantity)} />
          </Field>
        </div>
        {product
          ? <ImageManager existing={product.images} value={edit} onChange={setEdit} disabled={busy} />
          : <ImagePicker files={images} onChange={setImages} slotsLeft={5} disabled={busy} label="Images (optional)" />}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : product ? 'Save changes' : 'Add product'}</button>
        </div>
      </form>
    </Modal>
  );
}
