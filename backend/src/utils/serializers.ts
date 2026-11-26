import type { Customer, Order, OrderItem, OrderStatusHistory, Product, ProductImage } from '@prisma/client';
import { missingShippingFields } from './customerRules.js';
import { imageUrl } from './images.js';
import { TRANSITIONS } from './orderStatus.js';
import { stockStatus } from './stock.js';

export const toProductDto = (p: Product & { images: ProductImage[] }) => {
  const images = [...p.images].sort((a, b) => a.position - b.position).map((i) => ({ id: i.id, url: imageUrl(i.filename), position: i.position }));
  return {
  id: p.id,
  sku: p.sku,
  name: p.name,
  description: p.description,
  price: p.price.toFixed(2),
  stockQuantity: p.stockQuantity,
  stockStatus: stockStatus(p.stockQuantity),
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
  images,
  imageUrl: images[0]?.url ?? null,
  };
};

export interface ShippingAddress {
  name: string; phone: string | null; addressLine1: string | null; addressLine2: string | null;
  city: string | null; state: string | null; postalCode: string | null; country: string | null;
}

export const toCustomerDto = (c: Customer) => ({
  id: c.id, name: c.name, email: c.email, phone: c.phone,
  addressLine1: c.addressLine1, addressLine2: c.addressLine2, city: c.city, state: c.state, postalCode: c.postalCode, country: c.country,
  createdAt: c.createdAt, updatedAt: c.updatedAt,
  missingShippingFields: missingShippingFields(c), // empty = ready to ship to
});

type OrderWithItems = Order & { items: OrderItem[]; customer?: Customer | null };

export const toOrderSummaryDto = (o: OrderWithItems) => ({
  id: o.id,
  orderReference: o.orderReference,
  status: o.status,
  totalAmount: o.totalAmount.toFixed(2),
  itemCount: o.items.reduce((sum, item) => sum + item.quantity, 0),
  customer: o.customer ? { id: o.customer.id, name: o.customer.name, email: o.customer.email } : null,
  createdAt: o.createdAt,
  updatedAt: o.updatedAt,
});

export const toOrderDetailDto = (o: OrderWithItems & { history: OrderStatusHistory[] }) => ({
  ...toOrderSummaryDto(o),
  packedAt: o.packedAt,
  shippedAt: o.shippedAt,
  cancelledAt: o.cancelledAt,
  allowedTransitions: TRANSITIONS[o.status],
  shippingAddress: (o.shippingAddress ?? null) as ShippingAddress | null,
  items: [...o.items]
    .sort((a, b) => a.productName.localeCompare(b.productName))
    .map((i) => ({
      id: i.id,
      productId: i.productId,
      productName: i.productName,
      sku: i.sku,
      unitPrice: i.unitPrice.toFixed(2),
      quantity: i.quantity,
      lineTotal: i.lineTotal.toFixed(2),
    })),
  history: [...o.history]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((h) => ({ id: h.id, fromStatus: h.fromStatus, toStatus: h.toStatus, createdAt: h.createdAt })),
});
