export type OrderStatus = 'PLACED' | 'PACKED' | 'SHIPPED' | 'CANCELLED';
export type StockStatus = 'OUT_OF_STOCK' | 'LOW_STOCK' | 'IN_STOCK';

export interface ProductImage { id: string; url: string; position: number }
export interface Product {
  id: string; sku: string; name: string; description: string;
  price: string; stockQuantity: number; stockStatus: StockStatus;
  images: ProductImage[]; imageUrl: string | null;
  createdAt: string; updatedAt: string;
}
export interface CustomerRef { id: string; name: string; email: string }
export interface Address {
  addressLine1: string | null; addressLine2: string | null; city: string | null; state: string | null; postalCode: string | null; country: string | null;
}
export interface Customer extends Address { id: string; name: string; email: string; phone: string | null; missingShippingFields: string[]; orderCount: number; totalSpent?: string; createdAt: string; updatedAt: string }
export interface ShippingAddress extends Address { name: string; phone: string | null }
export interface ProductInput { sku: string; name: string; description: string; price: string; stockQuantity: number }
export interface OrderSummary {
  id: string; orderReference: string; status: OrderStatus; totalAmount: string;
  itemCount: number; customer: CustomerRef | null; createdAt: string; updatedAt: string;
}
export interface OrderItem { id: string; productId: string; productName: string; sku: string; unitPrice: string; quantity: number; lineTotal: string }
export interface HistoryEntry { id: string; fromStatus: OrderStatus | null; toStatus: OrderStatus; createdAt: string }
export interface OrderDetail extends OrderSummary {
  packedAt: string | null; shippedAt: string | null; cancelledAt: string | null;
  allowedTransitions: OrderStatus[]; shippingAddress: ShippingAddress | null; items: OrderItem[]; history: HistoryEntry[];
}
export interface Pagination { page: number; limit: number; total: number; totalPages: number }
export interface DashboardSummary {
  totalOrders: number; statusCounts: Record<OrderStatus, number>;
  lowStockCount: number; outOfStockCount: number;
  recentOrders: OrderSummary[]; lowStockProducts: Product[];
}
export interface OrdersQuery { search?: string; status?: OrderStatus | 'ALL'; customerId?: string; from?: string; to?: string; page?: number; limit?: number }
/** Filters for the CSV export: `from`/`to` are ISO date-times (inclusive). */
export interface OrdersExportQuery { status: OrderStatus | 'ALL'; from?: string; to?: string }
export interface CustomerInput { name: string; email: string; phone: string; addressLine1: string; addressLine2: string; city: string; state: string; postalCode: string; country: string }
