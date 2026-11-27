import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { api } from '../api';
import { ApiError } from '../api/client';
import type { ImageChanges } from '../components/products/ImageManager';
import type { CustomerInput, OrdersQuery, OrderStatus, ProductInput } from '../types';

export const useProducts = (q: { search?: string; page?: number; limit?: number } = {}) => useQuery({ queryKey: ['products', q], queryFn: () => api.products(q), placeholderData: keepPreviousData });
export const useOrders = (q: OrdersQuery, enabled = true) => useQuery({ queryKey: ['orders', q], queryFn: () => api.orders(q), placeholderData: keepPreviousData, enabled });
export const useOrder = (id: string) => useQuery({ queryKey: ['order', id], queryFn: () => api.order(id) });
export const useProduct = (id: string) => useQuery({ queryKey: ['product', id], queryFn: () => api.product(id) });
export const useCustomer = (id: string) => useQuery({ queryKey: ['customer', id], queryFn: () => api.customer(id), enabled: Boolean(id) });
export const useCustomers = (q: { search?: string; page?: number; limit?: number }) => useQuery({ queryKey: ['customers', q], queryFn: () => api.customers(q), placeholderData: keepPreviousData });
export const useDashboard = () => useQuery({ queryKey: ['dashboard'], queryFn: api.dashboard });

/** Refresh everything that can be affected by an order/stock change. */
export function useRefreshAll() {
  const qc = useQueryClient();
  return () => Promise.all(['products', 'product', 'orders', 'order', 'dashboard', 'customers', 'customer'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

export function useCreateOrder() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ items, customerId }: { items: Array<{ productId: string; quantity: number }>; customerId: string }) => api.createOrder(items, customerId),
    onSuccess: (order) => toast.success(`Order ${order.orderReference} placed`),
    onSettled: () => refresh(), // on failure too: stock may have changed under us
  });
}

export function useChangeStatus(id: string) {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (status: OrderStatus | 'CANCEL') => (status === 'CANCEL' ? api.cancelOrder(id) : api.updateStatus(id, status)),
    onSuccess: (order, status) => toast.success(status === 'CANCEL' ? `Order ${order.orderReference} cancelled and stock restored` : `Order ${order.orderReference} marked ${order.status.toLowerCase()}`),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => refresh(),
  });
}

export function useProductMutations() {
  const refresh = useRefreshAll();
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteProduct(id),
    onSuccess: (r) => toast.success(r.result === 'DELETED' ? 'Product deleted' : 'Product archived (kept in order history)'),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => refresh(),
  });
  return { remove };
}

/**
 * Creates or updates a product and applies its image changes in one go:
 * product save -> remove images -> upload new images -> set primary.
 * A failure of the product save itself rejects (the form shows it); image failures are reported
 * separately because the product data has already been saved by then.
 */
export function useSaveProduct() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: async ({ id, input, images }: { id?: string; input: ProductInput; images: ImageChanges }) => {
      const product = id ? await api.updateProduct(id, input) : await api.createProduct(input);
      const failures: string[] = [];
      const attempt = async (work: () => Promise<unknown>) => { try { await work(); } catch (e) { failures.push(errorMessage(e)); } };
      for (const imageId of images.removeIds) await attempt(() => api.deleteProductImage(product.id, imageId));
      if (images.files.length) await attempt(() => api.uploadProductImages(product.id, images.files));
      if (images.primaryId && !images.removeIds.includes(images.primaryId)) await attempt(() => api.setPrimaryImage(product.id, images.primaryId!));
      return { product, created: !id, failures };
    },
    onSuccess: ({ product, created, failures }) => {
      toast.success(`Product ${product.sku} ${created ? 'added' : 'updated'}`);
      if (failures.length) toast.error(`Saved, but some image changes failed: ${[...new Set(failures)].join('; ')}`);
    },
    onSettled: () => refresh(),
  });
}

export function useCustomerMutations() {
  const refresh = useRefreshAll();
  const create = useMutation({
    mutationFn: (input: CustomerInput) => api.createCustomer(input),
    onSuccess: (c) => toast.success(`Customer ${c.name} added`),
    onSettled: () => refresh(),
  });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: string; input: Partial<CustomerInput> }) => api.updateCustomer(id, input),
    onSuccess: (c) => toast.success(`Customer ${c.name} updated`),
    onSettled: () => refresh(),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteCustomer(id),
    onSuccess: () => toast.success('Customer deleted'),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => refresh(),
  });
  return { create, update, remove };
}

export function useImageMutations(productId: string) {
  const refresh = useRefreshAll();
  const upload = useMutation({
    mutationFn: (files: File[]) => api.uploadProductImages(productId, files),
    onSuccess: (_p, files) => toast.success(files.length === 1 ? 'Image uploaded' : `${files.length} images uploaded`),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => refresh(),
  });
  const remove = useMutation({
    mutationFn: (imageId: string) => api.deleteProductImage(productId, imageId),
    onSuccess: () => toast.success('Image removed'),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => refresh(),
  });
  const makePrimary = useMutation({
    mutationFn: (imageId: string) => api.setPrimaryImage(productId, imageId),
    onSuccess: () => toast.success('Primary image updated'),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => refresh(),
  });
  return { upload, remove, makePrimary };
}
