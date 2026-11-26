import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { api } from '../src/api';
import CustomerDetails from '../src/pages/CustomerDetails';
import OrderDetails from '../src/pages/OrderDetails';
import { CUSTOMER, orderDetail, renderApp } from './fixtures';

vi.mock('../src/api', () => ({ api: { customer: vi.fn(), orders: vi.fn(), order: vi.fn(), updateCustomer: vi.fn() } }));
const mocked = vi.mocked(api, true);
beforeEach(() => vi.resetAllMocks());

it('shows contact details, the structured address, spend and order history', async () => {
  mocked.customer.mockResolvedValue({ ...CUSTOMER, orderCount: 1, totalSpent: '1598.00' });
  mocked.orders.mockResolvedValue({ orders: [{ ...orderDetail('PLACED'), customer: { id: 'c1', name: 'Asha Rao', email: 'asha@example.com' } }], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } });
  renderApp(<Routes><Route path="/customers/:id" element={<CustomerDetails />} /></Routes>, { route: '/customers/c1' });
  expect(await screen.findByRole('heading', { name: 'Asha Rao' })).toBeInTheDocument();
  expect(screen.getByText('asha@example.com')).toBeInTheDocument();
  expect(screen.getByText('+91 98765 43210')).toBeInTheDocument();
  const profile = screen.getByLabelText('Customer profile');
  expect(profile).toHaveTextContent('12 MG Road');
  expect(profile).toHaveTextContent('Pune, Maharashtra 411001');
  expect(profile).toHaveTextContent('India');
  expect(screen.getByTestId('customer-spent')).toHaveTextContent('₹1,598.00');
  expect(await screen.findByText('ORD-000001')).toBeInTheDocument();
  expect(mocked.orders).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'c1' }));
});

it('prefills the structured address when editing', async () => {
  const user = userEvent.setup();
  mocked.customer.mockResolvedValue(CUSTOMER);
  mocked.orders.mockResolvedValue({ orders: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } });
  mocked.updateCustomer.mockResolvedValue(CUSTOMER);
  renderApp(<Routes><Route path="/customers/:id" element={<CustomerDetails />} /></Routes>, { route: '/customers/c1' });
  await user.click(await screen.findByRole('button', { name: /Edit/ }));
  expect(screen.getByLabelText('Address line 1')).toHaveValue('12 MG Road');
  expect(screen.getByLabelText('City')).toHaveValue('Pune');
  expect(screen.getByLabelText('Postal code')).toHaveValue('411001');
  await user.clear(screen.getByLabelText('Postal code'));
  await user.type(screen.getByLabelText('Postal code'), '!!');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Enter a valid postal code')).toBeInTheDocument();
  expect(mocked.updateCustomer).not.toHaveBeenCalled();
});

it('order details show the shipping address snapshot, or a note for legacy orders without a customer', async () => {
  mocked.order.mockResolvedValueOnce({ ...orderDetail('PLACED'), shippingAddress: { name: 'Asha Rao', phone: '+91 98765 43210', addressLine1: '12 MG Road', addressLine2: null, city: 'Pune', state: 'Maharashtra', postalCode: '411001', country: 'India' } });
  const { unmount } = renderApp(<Routes><Route path="/orders/:id" element={<OrderDetails />} /></Routes>, { route: '/orders/o1' });
  const ship = await screen.findByLabelText('Ship to');
  expect(ship).toHaveTextContent('Asha Rao');
  expect(ship).toHaveTextContent('12 MG Road');
  expect(ship).toHaveTextContent('Pune, Maharashtra 411001');
  unmount();
  mocked.order.mockResolvedValueOnce(orderDetail('PLACED'));
  renderApp(<Routes><Route path="/orders/:id" element={<OrderDetails />} /></Routes>, { route: '/orders/o1' });
  expect(await screen.findByLabelText('Ship to')).toHaveTextContent('placed before customers were required');
});
