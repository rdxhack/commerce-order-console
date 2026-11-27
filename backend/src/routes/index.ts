import { Router } from 'express';
import multer from 'multer';
import { getDashboardSummary } from '../services/dashboardService.js';
import * as orders from '../services/orderService.js';
import * as customers from '../services/customerService.js';
import * as products from '../services/productService.js';
import * as reports from '../services/reportService.js';
import { MAX_IMAGE_BYTES, MAX_IMAGES_PER_UPLOAD } from '../utils/images.js';
import {
  createCustomerSchema,
  createOrderSchema,
  createProductSchema,
  exportOrdersQuerySchema,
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
  // Must be registered before '/orders/:id', otherwise "export" would be parsed as an order id.
  r.get('/orders/export', async (req, res) => {
    const filters = exportOrdersQuerySchema.parse(req.query);
    const total = await reports.countForExport(filters); // validates size before any bytes are sent
    const day = new Date().toISOString().slice(0, 10);
    res.status(200);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="orders-${filters.status.toLowerCase()}-${day}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Total-Count', String(total));
    try {
      await reports.streamOrdersCsv(filters, reports.responseWriter(res), { isClosed: () => res.destroyed });
      res.end();
    } catch (error) {
      console.error('[export] failed mid-stream', error);
      res.destroy(error as Error); // headers are already sent: abort so the browser reports a failed download instead of saving a truncated file as complete
    }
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
