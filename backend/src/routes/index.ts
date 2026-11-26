import { Router } from 'express';
import multer from 'multer';
import { getDashboardSummary } from '../services/dashboardService.js';
import * as orders from '../services/orderService.js';
import * as customers from '../services/customerService.js';
import * as products from '../services/productService.js';
import { MAX_IMAGE_BYTES, MAX_IMAGES_PER_UPLOAD } from '../utils/images.js';
import {
  createCustomerSchema,
  createOrderSchema,
  createProductSchema,
  idParamSchema,
  imageParamSchema,
  listCustomersQuerySchema,
  listOrdersQuerySchema,
  listProductsQuerySchema,
  updateCustomerSchema,
  updateProductSchema,
  updateStatusSchema,
} from '../validators/schemas.js';

// Memory storage: files are validated (magic bytes) before anything touches disk.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: MAX_IMAGES_PER_UPLOAD } });

const ok = <T>(data: T, extra: object = {}) => ({ success: true as const, data, ...extra });

export function createApiRouter() {
  const r = Router();

  r.get('/health', (_req, res) => res.json(ok({ status: 'ok' })));

  r.get('/products', async (req, res) => {
    const { products: data, pagination } = await products.listProducts(listProductsQuerySchema.parse(req.query));
    res.json(ok(data, { pagination }));
  });
  r.get('/products/:id', async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json(ok(await products.getProduct(id)));
  });

  r.post('/products', async (req, res) => {
    res.status(201).json(ok(await products.createProduct(createProductSchema.parse(req.body))));
  });
  r.patch('/products/:id', async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json(ok(await products.updateProduct(id, updateProductSchema.parse(req.body))));
  });
  r.delete('/products/:id', async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json(ok(await products.deleteProduct(id)));
  });

  r.post('/products/:id/images', upload.array('images', MAX_IMAGES_PER_UPLOAD), async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const files = ((req.files as Express.Multer.File[] | undefined) ?? []).map((f) => ({ buffer: f.buffer, originalname: f.originalname }));
    res.status(201).json(ok(await products.addProductImages(id, files)));
  });
  r.post('/products/:id/images/:imageId/primary', async (req, res) => {
    const { id, imageId } = imageParamSchema.parse(req.params);
    res.json(ok(await products.setPrimaryImage(id, imageId)));
  });
  r.delete('/products/:id/images/:imageId', async (req, res) => {
    const { id, imageId } = imageParamSchema.parse(req.params);
    res.json(ok(await products.deleteProductImage(id, imageId)));
  });

  r.get('/customers', async (req, res) => {
    const { customers: data, pagination } = await customers.listCustomers(listCustomersQuerySchema.parse(req.query));
    res.json(ok(data, { pagination }));
  });
  r.get('/customers/:id', async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json(ok(await customers.getCustomer(id)));
  });
  r.post('/customers', async (req, res) => {
    res.status(201).json(ok(await customers.createCustomer(createCustomerSchema.parse(req.body))));
  });
  r.patch('/customers/:id', async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json(ok(await customers.updateCustomer(id, updateCustomerSchema.parse(req.body))));
  });
  r.delete('/customers/:id', async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json(ok(await customers.deleteCustomer(id)));
  });

  r.post('/orders', async (req, res) => {
    // Only productId + quantity are read; any client-supplied price/total is stripped by the schema.
    const input = createOrderSchema.parse(req.body);
    res.status(201).json(ok(await orders.createOrder(input)));
  });
  r.get('/orders', async (req, res) => {
    const { orders: data, pagination } = await orders.listOrders(listOrdersQuerySchema.parse(req.query));
    res.json(ok(data, { pagination }));
  });
  r.get('/orders/:id', async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    res.json(ok(await orders.getOrder(id)));
  });
  r.patch('/orders/:id/status', async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const { status } = updateStatusSchema.parse(req.body);
    const { order, changed } = await orders.changeStatus(id, status);
    res.json(ok(order, { changed }));
  });
  r.post('/orders/:id/cancel', async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const { order, changed } = await orders.changeStatus(id, 'CANCELLED');
    res.json(ok(order, { changed }));
  });

  r.get('/dashboard/summary', async (_req, res) => res.json(ok(await getDashboardSummary())));

  return r;
}
