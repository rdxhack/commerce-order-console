import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api';
import { ApiError } from '../src/api/client';
import CreateOrder from '../src/pages/CreateOrder';
import { CUSTOMER, INCOMPLETE_CUSTOMER, orderDetail, PRODUCTS, productPage, renderApp } from './fixtures';

vi.mock('../src/api', () => ({ api: { products: vi.fn(), createOrder: vi.fn(), customers: vi.fn(), customer: vi.fn(), createCustomer: vi.fn(), updateCustomer: vi.fn() } }));
const mocked = vi.mocked(api, true);

beforeEach(() => {
  vi.resetAllMocks();
  mocked.products.mockResolvedValue(productPage(PRODUCTS));
  mocked.customer.mockImplementation(async (id: string) => [CUSTOMER, INCOMPLETE_CUSTOMER].find((c) => c.id === id)!);
  mocked.customers.mockResolvedValue({ customers: [CUSTOMER, INCOMPLETE_CUSTOMER], pagination: { page: 1, limit: 100, total: 1, totalPages: 1 } });
});

const NAMES: Record<string, RegExp> = { c1: /Asha Rao/, c2: /Bala K/, c9: /New Person/ };
const chooseCustomer = async (user: ReturnType<typeof userEvent.setup>, id = 'c1') => {
  await user.click(await screen.findByRole('combobox', { name: /Customer/ }));
  await user.click(await screen.findByRole('option', { name: NAMES[id] }));
  await waitFor(() => expect(screen.getByTestId('customer-summary')).toBeInTheDocument());
};

const add = async (user: ReturnType<typeof userEvent.setup>, name: string, qty?: number) => {
  if (qty) {
    const input = screen.getByLabelText(`Quantity for ${name}`);
    await user.clear(input);
    await user.type(input, String(qty));
  }
  await user.click(screen.getByRole('button', { name: `Add ${name} to order` }));
};

describe('Create Order page', () => {
  it('renders the catalogue with price, stock and disables out-of-stock products', async () => {
    renderApp(<CreateOrder />);
    expect(await screen.findByText('Wireless Mouse')).toBeInTheDocument();
    expect(screen.getByText('₹799.00')).toBeInTheDocument();
    expect(screen.getByText('5 available')).toBeInTheDocument();
    expect(screen.getByText('Out of stock')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Mechanical Keyboard to order' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Place Order' })).toBeDisabled();
  });

  it('adds products, merges repeats, caps at stock, and calculates line and order totals', async () => {
    const user = userEvent.setup();
    renderApp(<CreateOrder />);
    await screen.findByText('Wireless Mouse');
    await add(user, 'Wireless Mouse', 2);
    await add(user, 'USB-C Charging Cable', 3);
    expect(screen.getByTestId('cart-total')).toHaveTextContent('₹2,795.00'); // 799x2 + 399x3
    expect(within(screen.getByTestId('cart-line-PROD-A')).getByLabelText('Line total for Wireless Mouse')).toHaveTextContent('₹1,598.00');

    await add(user, 'Wireless Mouse', 4); // 2 + 4 would exceed stock 5
    expect(screen.getByLabelText('Cart quantity for Wireless Mouse')).toHaveValue(5);
    expect(screen.getAllByTestId(/cart-line-/)).toHaveLength(2);
  });

  it('updates quantities and removes lines', async () => {
    const user = userEvent.setup();
    renderApp(<CreateOrder />);
    await screen.findByText('Wireless Mouse');
    await add(user, 'USB-C Charging Cable');
    const qty = screen.getByLabelText('Cart quantity for USB-C Charging Cable');
    await user.clear(qty);
    await user.type(qty, '4');
    expect(screen.getByTestId('cart-total')).toHaveTextContent('₹1,596.00');
    await user.click(screen.getByRole('button', { name: 'Remove USB-C Charging Cable' }));
    expect(screen.getByText('Your cart is empty')).toBeInTheDocument();
    expect(screen.getByTestId('cart-total')).toHaveTextContent('₹0.00');
  });

  it('sends only productId + quantity, then shows success feedback and clears the cart', async () => {
    const user = userEvent.setup();
    mocked.createOrder.mockResolvedValue(orderDetail('PLACED'));
    renderApp(<CreateOrder />);
    await screen.findByText('Wireless Mouse');
    await add(user, 'Wireless Mouse', 2);
    await chooseCustomer(user);
    await user.click(screen.getByRole('button', { name: 'Place Order' }));
    expect(mocked.createOrder.mock.calls[0]?.slice(0, 2)).toEqual([[{ productId: 'id-PROD-A', quantity: 2 }], 'c1']);
    expect(await screen.findAllByText(/ORD-000001/)).not.toHaveLength(0);
    expect(screen.getByRole('link', { name: 'View order' })).toHaveAttribute('href', '/orders/o1');
    expect(screen.getByText('Your cart is empty')).toBeInTheDocument();
  });

  it('sends the selected customer with the order', async () => {
    const user = userEvent.setup();
    mocked.createOrder.mockResolvedValue(orderDetail('PLACED'));
    renderApp(<CreateOrder />);
    await screen.findByText('Wireless Mouse');
    await chooseCustomer(user);
    await add(user, 'Wireless Mouse');
    await user.click(screen.getByRole('button', { name: 'Place Order' }));
    expect(mocked.createOrder.mock.calls[0]?.[1]).toBe('c1');
  });

  it('shows which product lacks stock when the server rejects the order, and keeps the cart', async () => {
    const user = userEvent.setup();
    mocked.createOrder.mockRejectedValue(new ApiError(409, 'INSUFFICIENT_STOCK', 'Insufficient stock for Wireless Mouse', {
      items: [{ name: 'Wireless Mouse', requested: 2, available: 1 }],
    }));
    renderApp(<CreateOrder />);
    await screen.findByText('Wireless Mouse');
    await add(user, 'Wireless Mouse', 2);
    await chooseCustomer(user);
    await user.click(screen.getByRole('button', { name: 'Place Order' }));
    const alert = await screen.findByText('Insufficient stock for Wireless Mouse');
    expect(screen.getByText(/requested 2, only 1 available/)).toBeInTheDocument();
    expect(screen.getByTestId('cart-line-PROD-A')).toBeInTheDocument();
    await waitFor(() => expect(mocked.products.mock.calls.length).toBeGreaterThan(1)); // catalogue refreshed
  });

  it('disables the submit button while the request is in flight', async () => {
    const user = userEvent.setup();
    mocked.createOrder.mockReturnValue(new Promise(() => {}));
    renderApp(<CreateOrder />);
    await screen.findByText('Wireless Mouse');
    await add(user, 'Wireless Mouse');
    await chooseCustomer(user);
    await user.click(screen.getByRole('button', { name: 'Place Order' }));
    expect(await screen.findByRole('button', { name: 'Placing order…' })).toBeDisabled();
  });

  it('will not place an order until a customer is chosen', async () => {
    const user = userEvent.setup();
    renderApp(<CreateOrder />);
    await screen.findByText('Wireless Mouse');
    await add(user, 'Wireless Mouse');
    expect(screen.getByRole('button', { name: 'Place Order' })).toBeDisabled();
    expect(screen.getByText('Select a customer to place this order.')).toBeInTheDocument();
    await chooseCustomer(user);
    expect(screen.getByRole('button', { name: 'Place Order' })).toBeEnabled();
    expect(screen.getByTestId('customer-summary')).toHaveTextContent('12 MG Road');
    expect(mocked.createOrder).not.toHaveBeenCalled();
  });

  it('blocks a customer with missing shipping details and lets you complete them', async () => {
    const user = userEvent.setup();
    renderApp(<CreateOrder />);
    await screen.findByText('Wireless Mouse');
    await add(user, 'Wireless Mouse');
    await chooseCustomer(user, 'c2');
    expect(screen.getByRole('button', { name: 'Place Order' })).toBeDisabled();
    expect(screen.getByText(/Missing for shipping: phone number, address line 1, city, postal code/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Complete customer details' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Edit Bala K');
  });

  it('creating a new customer inline selects them', async () => {
    const user = userEvent.setup();
    const created = { ...CUSTOMER, id: 'c9', name: 'New Person', email: 'new@example.com' };
    mocked.createCustomer.mockResolvedValue(created);
    mocked.customer.mockImplementation(async (id: string) => (id === 'c9' ? created : CUSTOMER));
    mocked.customers.mockResolvedValueOnce({ customers: [CUSTOMER], pagination: { page: 1, limit: 100, total: 1, totalPages: 1 } })
      .mockResolvedValue({ customers: [CUSTOMER, created], pagination: { page: 1, limit: 100, total: 2, totalPages: 1 } });
    renderApp(<CreateOrder />);
    await user.click(await screen.findByRole('button', { name: '+ New customer' }));
    await user.type(screen.getByLabelText('Name'), 'New Person');
    await user.type(screen.getByLabelText('Email'), 'new@example.com');
    await user.click(screen.getByRole('button', { name: 'Add customer' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('customer-summary')).toHaveTextContent('New Person'));
  });

  describe('customer picker', () => {
    it('lists customers in a themed listbox, flags incomplete ones, and filters through the server search', async () => {
      const user = userEvent.setup();
      renderApp(<CreateOrder />);
      await user.click(await screen.findByRole('combobox', { name: /Customer/ }));
      const list = await screen.findByRole('listbox', { name: 'Customers' });
      expect(within(list).getAllByRole('option')).toHaveLength(2);
      expect(within(list).getByText('Details missing')).toBeInTheDocument(); // only Bala
      await user.type(screen.getByLabelText('Search customers'), 'bala');
      await waitFor(() => expect(mocked.customers).toHaveBeenLastCalledWith({ search: 'bala', limit: 20 }));
    });

    it('supports the keyboard: arrows move, Enter selects, Escape closes', async () => {
      const user = userEvent.setup();
      renderApp(<CreateOrder />);
      const combo = await screen.findByRole('combobox', { name: /Customer/ });
      await user.click(combo);
      await screen.findByRole('option', { name: /Asha Rao/ });
      await user.keyboard('{ArrowDown}{Enter}'); // second option: Bala K
      await waitFor(() => expect(combo).toHaveTextContent('Bala K'));
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      await user.click(combo);
      expect(combo).toHaveAttribute('aria-expanded', 'true');
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(combo).toHaveFocus();
    });

    it('closes when clicking outside and marks the selected option', async () => {
      const user = userEvent.setup();
      renderApp(<CreateOrder />);
      await chooseCustomer(user);
      const combo = screen.getByRole('combobox', { name: /Customer/ });
      expect(combo).toHaveTextContent('Asha Rao — asha@example.com');
      await user.click(combo);
      expect(await screen.findByRole('option', { name: /Asha Rao/ })).toHaveAttribute('aria-selected', 'true');
      await user.click(document.body);
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });
  });
});
