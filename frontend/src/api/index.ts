import type { Customer, CustomerInput, DashboardSummary, ProductInput, OrderDetail, OrdersExportQuery, OrdersQuery, OrderStatus, OrderSummary, Pagination, Product } from '../types';
import { download, request } from './client';

export const api = {
  products: async (q: { search?: string; page?: number; limit?: number } = {}) => {
    const params = new URLSearchParams();
    if (q.search) params.set('search', q.search);
    params.set('page', String(q.page ?? 1));
    params.set('limit', String(q.limit ?? 12));
    const { data, meta } = await request<Product[]>(`/products?${params}`);
    return { products: data, pagination: meta.pagination as Pagination };
  },
  orders: async (q: OrdersQuery = {}) => {
    const params = new URLSearchParams();
    if (q.search) params.set('search', q.search);
    if (q.status && q.status !== 'ALL') params.set('status', q.status);
    if (q.customerId) params.set('customerId', q.customerId);
    if (q.from) params.set('from', q.from);
    if (q.to) params.set('to', q.to);
    params.set('page', String(q.page ?? 1));
    params.set('limit', String(q.limit ?? 10));
    const { data, meta } = await request<OrderSummary[]>(`/orders?${params}`);
    return { orders: data, pagination: meta.pagination as Pagination };
  },
  exportOrders: async (q: OrdersExportQuery) => {
    const params = new URLSearchParams({ status: q.status });
    if (q.from) params.set('from', q.from);
    if (q.to) params.set('to', q.to);
    return download(`/orders/export?${params}`);
  },
  order: async (id: string) => (await request<OrderDetail>(`/orders/${id}`)).data,
  createOrder: async (items: Array<{ productId: string; quantity: number }>, customerId: string) =>
    (await request<OrderDetail>('/orders', { method: 'POST', body: JSON.stringify({ items, customerId }) })).data,
  createProduct: async (input: ProductInput) => (await request<Product>('/products', { method: 'POST', body: JSON.stringify(input) })).data,
  updateProduct: async (id: string, input: Partial<ProductInput>) => (await request<Product>(`/products/${id}`, { method: 'PATCH', body: JSON.stringify(input) })).data,
  deleteProduct: async (id: string) => (await request<{ id: string; result: 'DELETED' | 'ARCHIVED' }>(`/products/${id}`, { method: 'DELETE' })).data,
  product: async (id: string) => (await request<Product>(`/products/${id}`)).data,
  uploadProductImages: async (id: string, files: File[]) => {
    const form = new FormData();
    files.forEach((f) => form.append('images', f));
    return (await request<Product>(`/products/${id}/images`, { method: 'POST', body: form })).data;
  },
  deleteProductImage: async (id: string, imageId: string) => (await request<Product>(`/products/${id}/images/${imageId}`, { method: 'DELETE' })).data,
  setPrimaryImage: async (id: string, imageId: string) => (await request<Product>(`/products/${id}/images/${imageId}/primary`, { method: 'POST' })).data,
  customer: async (id: string) => (await request<Customer>(`/customers/${id}`)).data,
  customers: async (q: { search?: string; page?: number; limit?: number } = {}) => {
    const params = new URLSearchParams();
    if (q.search) params.set('search', q.search);
    params.set('page', String(q.page ?? 1));
    params.set('limit', String(q.limit ?? 10));
    const { data, meta } = await request<Customer[]>(`/customers?${params}`);
    return { customers: data, pagination: meta.pagination as Pagination };
  },
  createCustomer: async (input: CustomerInput) => (await request<Customer>('/customers', { method: 'POST', body: JSON.stringify(input) })).data,
  updateCustomer: async (id: string, input: Partial<CustomerInput>) => (await request<Customer>(`/customers/${id}`, { method: 'PATCH', body: JSON.stringify(input) })).data,
  deleteCustomer: async (id: string) => (await request<{ id: string }>(`/customers/${id}`, { method: 'DELETE' })).data,
  updateStatus: async (id: string, status: OrderStatus) =>
    (await request<OrderDetail>(`/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })).data,
  cancelOrder: async (id: string) => (await request<OrderDetail>(`/orders/${id}/cancel`, { method: 'POST' })).data,
  dashboard: async () => (await request<DashboardSummary>('/dashboard/summary')).data,
};
