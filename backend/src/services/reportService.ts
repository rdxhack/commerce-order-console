import type { Response } from 'express';
import { prisma } from '../db.js';
import { AppError } from '../utils/errors.js';
import { CSV_BOM, csvRow } from '../utils/csv.js';
import type { ShippingAddress } from '../utils/serializers.js';
import { buildOrderWhere, type OrderFilters } from './orderService.js';

export const EXPORT_BATCH_SIZE = 500;
export const EXPORT_MAX_ROWS = 100_000;

export const ORDER_CSV_HEADERS = [
  'Order Reference', 'Status', 'Created At (UTC)', 'Customer Name', 'Customer Email', 'Customer Phone',
  'Units', 'Order Total (INR)', 'Items', 'Ship To', 'Packed At (UTC)', 'Shipped At (UTC)', 'Cancelled At (UTC)',
] as const;

/** How many orders the export will contain; refuses oversized exports up front (before any bytes are sent). */
export async function countForExport(filters: OrderFilters, maxRows = EXPORT_MAX_ROWS) {
  const total = await prisma.order.count({ where: buildOrderWhere(filters) });
  if (total > maxRows) {
    throw new AppError(400, 'EXPORT_TOO_LARGE', `${total} orders match; exports are limited to ${maxRows}. Narrow the date range or status.`, { total, max: maxRows });
  }
  return total;
}

const oneLineAddress = (a: ShippingAddress | null) =>
  a ? [a.addressLine1, a.addressLine2, a.city, [a.state, a.postalCode].filter(Boolean).join(' '), a.country].filter((p) => p && String(p).trim()).join(', ') : '';

/**
 * Streams the matching orders as CSV, oldest first, one row per order. Orders are read in keyset-paged batches
 * so memory stays flat however many orders match. `write` receives text chunks (UTF-8 BOM + header first).
 * Returns the number of rows written.
 */
export async function streamOrdersCsv(
  filters: OrderFilters,
  write: (chunk: string) => Promise<void> | void,
  opts: { batchSize?: number; isClosed?: () => boolean } = {},
): Promise<number> {
  const batchSize = opts.batchSize ?? EXPORT_BATCH_SIZE;
  const where = buildOrderWhere(filters);
  await write(CSV_BOM + csvRow([...ORDER_CSV_HEADERS]));

  let rows = 0;
  let cursor: string | undefined;
  for (;;) {
    if (opts.isClosed?.()) break; // client went away: stop querying
    const batch = await prisma.order.findMany({
      where,
      include: { items: true, customer: true },
      // total order: createdAt then the unique id, so batches never overlap or skip rows
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: batchSize,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (batch.length === 0) break;

    let chunk = '';
    for (const o of batch) {
      const ship = (o.shippingAddress ?? null) as ShippingAddress | null;
      const items = [...o.items].sort((a, b) => a.productName.localeCompare(b.productName));
      chunk += csvRow([
        o.orderReference, o.status, o.createdAt, o.customer?.name, o.customer?.email, ship?.phone ?? o.customer?.phone,
        items.reduce((sum, i) => sum + i.quantity, 0), o.totalAmount.toFixed(2),
        items.map((i) => `${i.quantity} x ${i.productName} (${i.sku})`).join('; '),
        oneLineAddress(ship), o.packedAt, o.shippedAt, o.cancelledAt,
      ]);
    }
    await write(chunk);
    rows += batch.length;
    cursor = batch[batch.length - 1]!.id;
    if (batch.length < batchSize) break;
  }
  return rows;
}

/** Adapts an Express response to the `write` callback with backpressure (waits for 'drain'; gives up if the client disconnects). */
export function responseWriter(res: Response) {
  return (chunk: string) =>
    new Promise<void>((resolve) => {
      if (res.destroyed || res.writableEnded) return resolve();
      if (res.write(chunk)) return resolve();
      const done = () => { res.off('drain', done); res.off('close', done); resolve(); };
      res.once('drain', done);
      res.once('close', done);
    });
}
