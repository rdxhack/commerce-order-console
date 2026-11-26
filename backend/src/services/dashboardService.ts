import { prisma } from '../db.js';
import { LOW_STOCK_THRESHOLD } from '../utils/stock.js';
import { toOrderSummaryDto, toProductDto } from '../utils/serializers.js';

export async function getDashboardSummary() {
  const [grouped, recent, lowStock, outOfStockCount] = await Promise.all([
    prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.order.findMany({ include: { items: true, customer: true }, orderBy: [{ createdAt: 'desc' }, { orderReference: 'desc' }], take: 5 }),
    prisma.product.findMany({ where: { archivedAt: null, stockQuantity: { gte: 1, lte: LOW_STOCK_THRESHOLD } }, include: { images: true }, orderBy: [{ stockQuantity: 'asc' }, { sku: 'asc' }] }),
    prisma.product.count({ where: { archivedAt: null, stockQuantity: 0 } }),
  ]);
  const counts = { PLACED: 0, PACKED: 0, SHIPPED: 0, CANCELLED: 0 };
  for (const g of grouped) counts[g.status] = g._count._all;
  return {
    totalOrders: counts.PLACED + counts.PACKED + counts.SHIPPED + counts.CANCELLED,
    statusCounts: counts,
    lowStockCount: lowStock.length,
    outOfStockCount,
    recentOrders: recent.map(toOrderSummaryDto),
    lowStockProducts: lowStock.map(toProductDto),
  };
}
