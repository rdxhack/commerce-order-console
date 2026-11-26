import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { Toaster } from 'react-hot-toast';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactElement } from 'react';
import type { Customer, OrderDetail, OrderStatus, Product } from '../src/types';

export const CUSTOMER: Customer = { id: 'c1', name: 'Asha Rao', email: 'asha@example.com', phone: '+91 98765 43210', addressLine1: '12 MG Road', addressLine2: null, city: 'Pune', state: 'Maharashtra', postalCode: '411001', country: 'India', missingShippingFields: [], orderCount: 0, totalSpent: '0.00', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };

export const INCOMPLETE_CUSTOMER: Customer = { ...CUSTOMER, id: 'c2', name: 'Bala K', email: 'bala@example.com', phone: null, addressLine1: null, city: null, postalCode: null, state: null, country: null, missingShippingFields: ['phone', 'addressLine1', 'city', 'postalCode'] };

export const product = (sku: string, name: string, price: string, stockQuantity: number): Product => ({
  id: `id-${sku}`, sku, name, description: `${name} description`, price, stockQuantity,
  stockStatus: stockQuantity === 0 ? 'OUT_OF_STOCK' : stockQuantity <= 5 ? 'LOW_STOCK' : 'IN_STOCK',
  images: [], imageUrl: null,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
});
export const productPage = (products: Product[], page = 1, limit = 12) => ({ products, pagination: { page, limit, total: products.length, totalPages: Math.max(1, Math.ceil(products.length / limit)) } });

export const PRODUCTS = [
  product('PROD-A', 'Wireless Mouse', '799.00', 5),
  product('PROD-B', 'Mechanical Keyboard', '2499.00', 0),
  product('PROD-C', 'USB-C Charging Cable', '399.00', 20),
];

const NEXT: Record<OrderStatus, OrderStatus[]> = { PLACED: ['PACKED', 'CANCELLED'], PACKED: ['SHIPPED', 'CANCELLED'], SHIPPED: [], CANCELLED: [] };
export const orderDetail = (status: OrderStatus): OrderDetail => ({
  id: 'o1', orderReference: 'ORD-000001', status, totalAmount: '1598.00', itemCount: 2, customer: null,
  createdAt: '2026-01-01T10:00:00Z', updatedAt: '2026-01-01T10:00:00Z', packedAt: null, shippedAt: null, cancelledAt: null,
  allowedTransitions: NEXT[status], shippingAddress: null,
  items: [{ id: 'i1', productId: 'id-PROD-A', productName: 'Wireless Mouse', sku: 'PROD-A', unitPrice: '799.00', quantity: 2, lineTotal: '1598.00' }],
  history: [{ id: 'h1', fromStatus: null, toStatus: 'PLACED', createdAt: '2026-01-01T10:00:00Z' }],
});

export function renderApp(ui: ReactElement, { route = '/', path = '*' } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes><Route path={path} element={ui} /></Routes>
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
