import type { Customer } from '@prisma/client';

/** Details a customer must have on file before an order can be shipped to them. Single source of truth (the API also exposes the result to the UI). */
export const SHIPPING_REQUIRED_FIELDS = ['phone', 'addressLine1', 'city', 'postalCode'] as const;
export type ShippingField = (typeof SHIPPING_REQUIRED_FIELDS)[number];

export const SHIPPING_FIELD_LABELS: Record<ShippingField, string> = {
  phone: 'phone number', addressLine1: 'address line 1', city: 'city', postalCode: 'postal code',
};

export const missingShippingFields = (c: Pick<Customer, ShippingField>): ShippingField[] =>
  SHIPPING_REQUIRED_FIELDS.filter((f) => !c[f] || !String(c[f]).trim());
