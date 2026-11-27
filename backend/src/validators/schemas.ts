import { z } from 'zod';

const uuid = z.string().uuid('Must be a valid UUID');

export const createOrderSchema = z.object({
  customerId: z.string({ required_error: 'Select a customer for this order', invalid_type_error: 'Select a customer for this order' }).uuid('Select a valid customer'),
  items: z
    .array(
      z.object({
        productId: uuid,
        quantity: z.number({ invalid_type_error: 'Quantity must be a number' }).int('Quantity must be a whole number').min(1, 'Quantity must be at least 1').max(10_000),
      }),
    )
    .min(1, 'At least one item is required')
    .max(100),
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const idParamSchema = z.object({ id: uuid });

export const updateStatusSchema = z.object({ status: z.enum(['PLACED', 'PACKED', 'SHIPPED', 'CANCELLED']) });

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/**
 * A date filter bound: either a calendar date (YYYY-MM-DD, taken as that whole UTC day) or a full ISO date-time
 * with offset (what the browser sends, so "today" means the user's local day). Impossible dates are rejected
 * (JavaScript would silently turn 2026-02-31 into 2026-03-03).
 */
const dateBound = (endOfDay: boolean) =>
  z.string().trim()
    .refine((v) => {
      if (!DATE_ONLY.test(v)) return z.string().datetime({ offset: true }).safeParse(v).success;
      const d = new Date(`${v}T00:00:00.000Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
    }, 'Use a real date as YYYY-MM-DD, or an ISO date-time')
    .transform((v) => (DATE_ONLY.test(v) ? new Date(`${v}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`) : new Date(v)));

const fromBeforeTo = (v: { from?: Date; to?: Date }) => !v.from || !v.to || v.from.getTime() <= v.to.getTime();
const FROM_BEFORE_TO = { message: '"from" must be on or before "to"', path: ['from'] };
const ORDER_STATUS_FILTER = z.enum(['ALL', 'PLACED', 'PACKED', 'SHIPPED', 'CANCELLED']);

export const listOrdersQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: ORDER_STATUS_FILTER.optional(),
  customerId: uuid.optional(),
  from: dateBound(false).optional(),
  to: dateBound(true).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
}).refine(fromBeforeTo, FROM_BEFORE_TO);

/** GET /api/orders/export: same filters as the list (status + created-at range), no paging. */
export const exportOrdersQuerySchema = z.object({
  status: ORDER_STATUS_FILTER.default('ALL'),
  from: dateBound(false).optional(),
  to: dateBound(true).optional(),
}).refine(fromBeforeTo, FROM_BEFORE_TO);

export const listProductsQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
});

// ---- Products ----
const priceSchema = z
  .union([z.string(), z.number()], { invalid_type_error: 'Price must be a number' })
  .transform((v) => String(v).trim())
  .refine((v) => /^\d{1,10}(\.\d{1,2})?$/.test(v), 'Price must be a non-negative amount with at most 2 decimals');

const productFields = {
  sku: z.string().trim().min(1, 'SKU is required').max(50).regex(/^[A-Za-z0-9._-]+$/, 'SKU may only contain letters, numbers, ".", "_" and "-"'),
  name: z.string().trim().min(1, 'Name is required').max(120),
  description: z.string().trim().max(1000).default(''),
  price: priceSchema,
  stockQuantity: z.number({ invalid_type_error: 'Stock must be a number' }).int('Stock must be a whole number').min(0, 'Stock cannot be negative').max(1_000_000),
};
export const createProductSchema = z.object(productFields);
export const updateProductSchema = z
  .object({ sku: productFields.sku, name: productFields.name, description: z.string().trim().max(1000), price: priceSchema, stockQuantity: productFields.stockQuantity })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

// ---- Customers ----
/** Optional text field: '' / whitespace / null / undefined all normalise to null. */
const emptyToNull = (schema: z.ZodString) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), schema.nullish());
const optionalText = (max: number, message?: string) => emptyToNull(message ? z.string().trim().max(max, message) : z.string().trim().max(max));
const customerFields = {
  name: z.string().trim().min(1, 'Name is required').max(100),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(200),
  phone: emptyToNull(z.string().trim().regex(/^\+?[\d\s-]{7,20}$/, 'Enter a valid phone number')),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(100),
  state: optionalText(100),
  postalCode: emptyToNull(z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9 -]{2,9}$/, 'Enter a valid postal code')),
  country: optionalText(100),
};
export const createCustomerSchema = z.object(customerFields);
export const updateCustomerSchema = z.object(customerFields).partial().refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');
export const listCustomersQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export const imageParamSchema = z.object({ id: uuid, imageId: uuid });
