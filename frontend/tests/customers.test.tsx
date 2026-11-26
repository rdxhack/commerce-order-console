import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api';
import { ApiError } from '../src/api/client';
import Customers from '../src/pages/Customers';
import { CUSTOMER, renderApp } from './fixtures';

vi.mock('../src/api', () => ({ api: { customers: vi.fn(), createCustomer: vi.fn(), updateCustomer: vi.fn(), deleteCustomer: vi.fn() } }));
const mocked = vi.mocked(api, true);
const page = (customers = [CUSTOMER]) => ({ customers, pagination: { page: 1, limit: 10, total: customers.length, totalPages: 1 } });

beforeEach(() => {
  vi.resetAllMocks();
  mocked.customers.mockResolvedValue(page());
});

describe('Customers page', () => {
  it('lists customers and searches via the API', async () => {
    const user = userEvent.setup();
    renderApp(<Customers />);
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByText('asha@example.com')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Search customers'), 'asha');
    await waitFor(() => expect(mocked.customers).toHaveBeenLastCalledWith({ search: 'asha', page: 1, limit: 10 }));
  });

  it('shows an empty state', async () => {
    mocked.customers.mockResolvedValue(page([]));
    renderApp(<Customers />);
    expect(await screen.findByText('No customers yet')).toBeInTheDocument();
  });

  it('validates the form, then creates a customer', async () => {
    const user = userEvent.setup();
    mocked.createCustomer.mockResolvedValue(CUSTOMER);
    renderApp(<Customers />);
    await screen.findByText('Asha Rao');
    await user.click(screen.getByRole('button', { name: /Add Customer/ }));
    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Add customer' }));
    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid email address')).toBeInTheDocument();
    expect(mocked.createCustomer).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Name'), 'Bala K');
    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'bala@example.com');
    await user.click(screen.getByRole('button', { name: 'Add customer' }));
    await waitFor(() => expect(mocked.createCustomer).toHaveBeenCalled());
    expect(mocked.createCustomer.mock.calls[0]?.[0]).toEqual({ name: 'Bala K', email: 'bala@example.com', phone: '', addressLine1: '', addressLine2: '', city: '', state: '', postalCode: '', country: 'India' });
  });

  it('shows the duplicate-email error from the server on the email field', async () => {
    const user = userEvent.setup();
    mocked.createCustomer.mockRejectedValue(new ApiError(409, 'CUSTOMER_EMAIL_EXISTS', 'A customer with this email already exists'));
    renderApp(<Customers />);
    await screen.findByText('Asha Rao');
    await user.click(screen.getByRole('button', { name: /Add Customer/ }));
    await user.type(screen.getByLabelText('Name'), 'Dup');
    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.click(screen.getByRole('button', { name: 'Add customer' }));
    expect(await screen.findByText('A customer with this email already exists')).toBeInTheDocument();
  });

  it('edits a customer', async () => {
    const user = userEvent.setup();
    mocked.updateCustomer.mockResolvedValue(CUSTOMER);
    renderApp(<Customers />);
    await user.click(await screen.findByRole('button', { name: 'Edit Asha Rao' }));
    expect(screen.getByLabelText('Email')).toHaveValue('asha@example.com');
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Asha R.');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(mocked.updateCustomer).toHaveBeenCalled());
    expect(mocked.updateCustomer.mock.calls[0]?.slice(0, 2)).toEqual(['c1', expect.objectContaining({ name: 'Asha R.' })]);
  });

  it('confirms before deleting', async () => {
    const user = userEvent.setup();
    mocked.deleteCustomer.mockResolvedValue({ id: 'c1' });
    renderApp(<Customers />);
    await user.click(await screen.findByRole('button', { name: 'Delete Asha Rao' }));
    expect(mocked.deleteCustomer).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Yes, delete customer' }));
    await waitFor(() => expect(mocked.deleteCustomer).toHaveBeenCalled());
    expect(mocked.deleteCustomer.mock.calls[0]?.[0]).toBe('c1');
  });
});
