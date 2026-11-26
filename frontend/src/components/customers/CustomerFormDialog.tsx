import { useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import type { Customer, CustomerInput } from '../../types';
import { ErrorAlert, Field, Modal } from '../ui';

type Errors = Partial<Record<keyof CustomerInput, string>>;

export function validateCustomer(v: CustomerInput): Errors {
  const e: Errors = {};
  if (!v.name.trim()) e.name = 'Name is required';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) e.email = 'Enter a valid email address';
  if (v.phone.trim() && !/^\+?[\d\s-]{7,20}$/.test(v.phone.trim())) e.phone = 'Enter a valid phone number';
  if (v.postalCode.trim() && !/^[A-Za-z0-9][A-Za-z0-9 -]{2,9}$/.test(v.postalCode.trim())) e.postalCode = 'Enter a valid postal code';
  return e;
}

interface Props { customer?: Customer; busy: boolean; error?: unknown; onSubmit: (input: CustomerInput) => void; onClose: () => void }

export default function CustomerFormDialog({ customer, busy, error, onSubmit, onClose }: Props) {
  const [v, setV] = useState<CustomerInput>({
    name: customer?.name ?? '', email: customer?.email ?? '', phone: customer?.phone ?? '',
    addressLine1: customer?.addressLine1 ?? '', addressLine2: customer?.addressLine2 ?? '', city: customer?.city ?? '',
    state: customer?.state ?? '', postalCode: customer?.postalCode ?? '', country: customer?.country ?? (customer ? '' : 'India'),
  });
  const [errors, setErrors] = useState<Errors>({});
  const set = (k: keyof CustomerInput) => (e: { target: { value: string } }) => {
    setV((p) => ({ ...p, [k]: e.target.value }));
    setErrors((p) => ({ ...p, [k]: undefined }));
  };
  const apiError = error instanceof ApiError ? error : null;
  const emailTaken = apiError?.code === 'CUSTOMER_EMAIL_EXISTS';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validateCustomer(v);
    setErrors(found);
    if (Object.keys(found).length) return;
    onSubmit(Object.fromEntries(Object.entries(v).map(([k, val]) => [k, val.trim()])) as unknown as CustomerInput);
  };

  const text = (id: string, key: keyof CustomerInput, label: string, extra: { type?: string; autoFocus?: boolean } = {}) => (
    <Field id={id} label={label} error={errors[key] ?? (key === 'email' && emailTaken ? apiError?.message : undefined)}>
      <input id={id} className="input" type={extra.type ?? 'text'} value={v[key]} onChange={set(key)} aria-invalid={Boolean(errors[key] || (key === 'email' && emailTaken))} autoFocus={extra.autoFocus} />
    </Field>
  );

  return (
    <Modal title={customer ? `Edit ${customer.name}` : 'Add customer'} onClose={onClose} busy={busy}>
      <form onSubmit={submit} noValidate className="space-y-3">
        {apiError && !emailTaken && <ErrorAlert title={apiError.message} />}
        <div className="grid gap-3 sm:grid-cols-2">
          {text('c-name', 'name', 'Name', { autoFocus: true })}
          {text('c-email', 'email', 'Email', { type: 'email' })}
        </div>
        {text('c-phone', 'phone', 'Phone (optional)', { type: 'tel' })}
        <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-sm font-medium text-slate-700">Shipping address (optional)</legend>
          {text('c-line1', 'addressLine1', 'Address line 1')}
          {text('c-line2', 'addressLine2', 'Address line 2')}
          <div className="grid gap-3 sm:grid-cols-2">
            {text('c-city', 'city', 'City')}
            {text('c-state', 'state', 'State')}
            {text('c-postal', 'postalCode', 'Postal code')}
            {text('c-country', 'country', 'Country')}
          </div>
        </fieldset>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : customer ? 'Save changes' : 'Add customer'}</button>
        </div>
      </form>
    </Modal>
  );
}
