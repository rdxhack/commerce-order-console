import { Trash2 } from 'lucide-react';
import type { CartLine } from '../../hooks/useCart';
import { formatMoney, fromPaise, toPaise } from '../../utils/format';
import { EmptyState } from '../ui';
import QuantityInput from '../ui/QuantityInput';
import ProductImage from '../products/ProductImage';

interface Props {
  lines: CartLine[]; total: string; busy: boolean; blockedReason?: string;
  onQuantity: (productId: string, quantity: number) => void; onRemove: (productId: string) => void; onPlace: () => void;
}

export default function Cart({ lines, total, busy, blockedReason, onQuantity, onRemove, onPlace }: Props) {
  return (
    <section aria-label="Order cart" className="card">
      <h2 className="border-b border-slate-200 px-4 py-3 font-semibold">Order cart</h2>
      {lines.length === 0 ? <EmptyState title="Your cart is empty" hint="Add products from the catalogue to start an order." /> : (
        <ul className="divide-y divide-slate-100">
          {lines.map(({ product, quantity }) => (
            <li key={product.id} className="flex items-center gap-2 px-4 py-3" data-testid={`cart-line-${product.sku}`}>
              <ProductImage src={product.imageUrl} alt={product.name} variant="thumb" displayPx={40} className="h-10 w-10 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{product.name}</p>
                <p className="text-xs text-slate-500">{product.sku} · {formatMoney(product.price)} each</p>
              </div>
              <QuantityInput id={`cart-qty-${product.id}`} label={`Cart quantity for ${product.name}`} value={quantity} max={product.stockQuantity} disabled={busy} onChange={(q) => onQuantity(product.id, q)} />
              <span className="w-24 shrink-0 text-right text-sm font-medium" aria-label={`Line total for ${product.name}`}>{formatMoney(fromPaise(toPaise(product.price) * quantity))}</span>
              <button className="btn-secondary !px-2" onClick={() => onRemove(product.id)} disabled={busy} aria-label={`Remove ${product.name}`}><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3">
        <span className="text-sm text-slate-600">Order total</span>
        <span className="text-xl font-semibold" data-testid="cart-total">{formatMoney(total)}</span>
      </div>
      <div className="px-4 pb-4">
        <button className="btn-primary w-full" disabled={lines.length === 0 || busy || Boolean(blockedReason)} aria-describedby="place-hint" onClick={onPlace}>{busy ? 'Placing order…' : 'Place Order'}</button>
        <p id="place-hint" className={`mt-2 text-xs ${blockedReason ? 'text-amber-700' : 'text-slate-500'}`}>{blockedReason ?? 'Final prices and stock are verified by the server when the order is placed.'}</p>
      </div>
    </section>
  );
}
