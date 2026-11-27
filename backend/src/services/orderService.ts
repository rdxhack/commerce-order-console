import { Prisma, type OrderStatus } from '@prisma/client';
import { prisma } from '../db.js';
import { AppError } from '../utils/errors.js';
import { missingShippingFields, SHIPPING_FIELD_LABELS } from '../utils/customerRules.js';
import { canTransition } from '../utils/orderStatus.js';
import { toOrderDetailDto, toOrderSummaryDto } from '../utils/serializers.js';
import type { CreateOrderInput } from '../validators/schemas.js';

const detailInclude = { items: true, history: true, customer: true } as const;
const TX_OPTIONS = { maxWait: 5_000, timeout: 15_000 } as const;

interface LockedProduct {
  id: string;
  sku: string;
  name: string;
  price: Prisma.Decimal;
  stockQuantity: number;
  archived: boolean;
}

/**
 * Locks the given product rows with SELECT ... FOR UPDATE.
 * ORDER BY id guarantees every transaction acquires locks in the same order, so
 * two multi-product transactions can never deadlock on each other.
 */
async function lockProducts(tx: Prisma.TransactionClient, ids: string[]): Promise<LockedProduct[]> {
  const rows = await tx.$queryRaw<Array<{ id: string; sku: string; name: string; price: Prisma.Decimal | string; stock_quantity: number; archived_at: Date | null }>>`
    SELECT id::text AS id, sku, name, price, stock_quantity, archived_at
    FROM products
    WHERE id = ANY(${ids}::uuid[])
    ORDER BY id
    FOR UPDATE`;
  return rows.map((r) => ({ id: r.id, sku: r.sku, name: r.name, price: new Prisma.Decimal(r.price.toString()), stockQuantity: r.stock_quantity, archived: r.archived_at !== null }));
}

/** Merge duplicate product lines by summing their quantities. */
export function mergeItems(items: CreateOrderInput['items']) {
  const merged = new Map<string, number>();
  for (const { productId, quantity } of items) merged.set(productId, (merged.get(productId) ?? 0) + quantity);
  return [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity })).sort((a, b) => a.productId.localeCompare(b.productId));
}

export async function createOrder(input: CreateOrderInput) {
  const lines = mergeItems(input.items);

  const orderId = await prisma.$transaction(async (tx) => {
    const locked = await lockProducts(tx, lines.map((l) => l.productId));
    const byId = new Map(locked.map((p) => [p.id, p]));

    // Archived (deleted-with-history) products are not orderable.
    const missing = lines.filter((l) => !byId.get(l.productId) || byId.get(l.productId)!.archived).map((l) => l.productId);
    if (missing.length) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'One or more products do not exist or are no longer available', { productIds: missing });

    // Snapshot the customer's contact/shipping details so later profile edits never rewrite past orders.
    const c = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!c) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
    const missingFields = missingShippingFields(c);
    if (missingFields.length) {
      throw new AppError(400, 'CUSTOMER_DETAILS_INCOMPLETE', `${c.name} is missing shipping details: ${missingFields.map((f) => SHIPPING_FIELD_LABELS[f]).join(', ')}`, { customerId: c.id, missing: missingFields });
    }
    const shippingAddress: Prisma.InputJsonValue = {
      name: c.name, phone: c.phone, addressLine1: c.addressLine1, addressLine2: c.addressLine2,
      city: c.city, state: c.state, postalCode: c.postalCode, country: c.country,
    };

    const shortages = lines.flatMap((l) => {
      const p = byId.get(l.productId)!;
      return p.stockQuantity < l.quantity ? [{ productId: p.id, sku: p.sku, name: p.name, requested: l.quantity, available: p.stockQuantity }] : [];
    });
    if (shortages.length) {
      const first = shortages[0]!;
      const message = shortages.length === 1 ? `Insufficient stock for ${first.name}` : `Insufficient stock for ${shortages.map((s) => s.name).join(', ')}`;
      throw new AppError(409, 'INSUFFICIENT_STOCK', message, { sku: first.sku, requested: first.requested, available: first.available, items: shortages });
    }

    const priced = lines.map((l) => {
      const p = byId.get(l.productId)!;
      return { p, quantity: l.quantity, lineTotal: p.price.mul(l.quantity) };
    });
    const total = priced.reduce((sum, l) => sum.add(l.lineTotal), new Prisma.Decimal(0));

    const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('order_reference_sequence') AS n`;
    const order = await tx.order.create({
      data: {
        orderReference: `ORD-${n.toString().padStart(6, '0')}`,
        status: 'PLACED',
        totalAmount: total,
        customerId: input.customerId,
        shippingAddress,
        items: {
          create: priced.map(({ p, quantity, lineTotal }) => ({ productId: p.id, productName: p.name, sku: p.sku, unitPrice: p.price, quantity, lineTotal })),
        },
        history: { create: { fromStatus: null, toStatus: 'PLACED' } },
      },
    });
    for (const { p, quantity } of priced) {
      await tx.product.update({ where: { id: p.id }, data: { stockQuantity: { decrement: quantity } } });
    }
    return order.id;
  }, TX_OPTIONS);

  return getOrder(orderId);
}

export async function getOrder(id: string) {
  const order = await prisma.order.findUnique({ where: { id }, include: detailInclude });
  if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
  return toOrderDetailDto(order);
}

export interface OrderFilters { search?: string; status?: OrderStatus | 'ALL'; customerId?: string; from?: Date; to?: Date }

/** One definition of "which orders match", shared by the list and the CSV export so they always agree. `from`/`to` are inclusive bounds on creation time. */
export function buildOrderWhere(query: OrderFilters): Prisma.OrderWhereInput {
  return {
    ...(query.status && query.status !== 'ALL' ? { status: query.status } : {}),
    ...(query.customerId ? { customerId: query.customerId } : {}),
    ...(query.from || query.to ? { createdAt: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } } : {}),
    ...(query.search
      ? { OR: [{ orderReference: { contains: query.search, mode: 'insensitive' } }, { customer: { name: { contains: query.search, mode: 'insensitive' } } }] }
      : {}),
  };
}

export async function listOrders(query: OrderFilters & { page: number; limit: number }) {
  const where = buildOrderWhere(query);
  const [total, orders] = await prisma.$transaction([
    prisma.order.count({ where }),
    prisma.order.findMany({ where, include: { items: true, customer: true }, orderBy: [{ createdAt: 'desc' }, { orderReference: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit }),
  ]);
  return {
    orders: orders.map(toOrderSummaryDto),
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
  };
}

/**
 * Applies a status change inside one transaction.
 * The order row is locked first, so concurrent requests for the same order are
 * serialised and the persisted status is re-read under the lock. Stock is
 * restored only by the single request that performs the PLACED/PACKED -> CANCELLED
 * transition; any later request sees CANCELLED and is a no-op.
 */
export async function changeStatus(id: string, target: OrderStatus) {
  const changed = await prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<Array<{ status: OrderStatus }>>`SELECT status FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
    if (!row) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    const current = row.status;

    if (current === target) return false; // idempotent repeat: no side effects

    if (!canTransition(current, target)) {
      if (target === 'CANCELLED') throw new AppError(409, 'ORDER_NOT_CANCELLABLE', `Orders in ${current} status cannot be cancelled`, { currentStatus: current });
      throw new AppError(409, 'INVALID_STATUS_TRANSITION', `Cannot change order status from ${current} to ${target}`, { from: current, to: target });
    }

    const now = new Date();
    const stamp = target === 'PACKED' ? { packedAt: now } : target === 'SHIPPED' ? { shippedAt: now } : { cancelledAt: now };
    await tx.order.update({ where: { id }, data: { status: target, ...stamp } });
    await tx.orderStatusHistory.create({ data: { orderId: id, fromStatus: current, toStatus: target, createdAt: now } });

    if (target === 'CANCELLED') {
      const items = await tx.orderItem.findMany({ where: { orderId: id }, orderBy: { productId: 'asc' } });
      await lockProducts(tx, items.map((i) => i.productId)); // deterministic lock order
      for (const item of items) {
        await tx.product.update({ where: { id: item.productId }, data: { stockQuantity: { increment: item.quantity } } });
      }
    }
    return true;
  }, TX_OPTIONS);

  return { order: await getOrder(id), changed };
}
