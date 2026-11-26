import { Pencil, ShoppingBag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Product } from '../../types';
import { formatMoney } from '../../utils/format';
import { StockBadge } from '../ui';
import ProductImage from './ProductImage';
import QuantityInput from '../ui/QuantityInput';

interface Props { product: Product; onAdd?: (product: Product, quantity: number) => void; onEdit?: (product: Product) => void; onDelete?: (product: Product) => void }

export default function ProductCard({ product, onAdd, onEdit, onDelete }: Props) {
  const [qty, setQty] = useState(1);
  const out = product.stockQuantity === 0;
  const qtyId = `qty-${product.id}`;
  return (
    <article className="card flex flex-col gap-3 p-4" data-testid={`product-${product.sku}`}>
      <Link to={`/products/${product.id}`} aria-label={`View ${product.name}`} tabIndex={-1}><ProductImage src={product.imageUrl} alt={product.name} className="h-36" /></Link>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-medium"><Link to={`/products/${product.id}`} className="hover:text-blue-700 hover:underline">{product.name}</Link></h3>
          <p className="text-xs text-slate-500">{product.sku}</p>
        </div>
        <StockBadge status={product.stockStatus} />
      </div>
      <p className="text-sm text-slate-600">{product.description}</p>
      <div className="mt-auto flex items-end justify-between">
        <div>
          <p className="text-lg font-semibold">{formatMoney(product.price)}</p>
          <p className="text-xs text-slate-500">{product.stockQuantity} available</p>
        </div>
        {onAdd && (
          <div className="flex items-center gap-2">
            <QuantityInput id={qtyId} label={`Quantity for ${product.name}`} value={qty} max={product.stockQuantity} disabled={out} onChange={setQty} />
            <button className="btn-primary" disabled={out} onClick={() => { onAdd(product, qty); setQty(1); }} aria-label={`Add ${product.name} to order`}>
              <ShoppingBag size={16} aria-hidden /> Add
            </button>
          </div>
        )}
        {(onEdit || onDelete) && (
          <div className="flex gap-2">
            {onEdit && <button className="btn-secondary !px-2.5" onClick={() => onEdit(product)} aria-label={`Edit ${product.name}`}><Pencil size={16} aria-hidden /> Edit</button>}
            {onDelete && <button className="btn-secondary !px-2.5 !text-red-700" onClick={() => onDelete(product)} aria-label={`Delete ${product.name}`}><Trash2 size={16} aria-hidden /></button>}
          </div>
        )}
      </div>
    </article>
  );
}
