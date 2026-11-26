import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api';
import Orders from '../src/pages/Orders';
import OrderDetails from '../src/pages/OrderDetails';
import type { OrderStatus } from '../src/types';
import { orderDetail, renderApp } from './fixtures';

vi.mock('../src/api', () => ({ api: { orders: vi.fn(), order: vi.fn(), updateStatus: vi.fn(), cancelOrder: vi.fn() } }));
const mocked = vi.mocked(api, true);

const summary = { id: 'o1', orderReference: 'ORD-000001', status: 'PLACED' as const, totalAmount: '1598.00', itemCount: 2, customer: null, createdAt: '2026-01-01T10:00:00Z', updatedAt: '2026-01-01T10:00:00Z' };
const page = (orders = [summary]) => ({ orders, pagination: { page: 1, limit: 10, total: orders.length, totalPages: 1 } });

beforeEach(() => {
  vi.resetAllMocks();
  mocked.orders.mockResolvedValue(page());
});

describe('Orders page', () => {
  it('lists orders, then searches by reference and filters by status together', async () => {
    const user = userEvent.setup();
    renderApp(<Orders />);
    expect(await screen.findByText('ORD-000001')).toBeInTheDocument();
    expect(screen.getByText('₹1,598.00')).toBeInTheDocument();
    expect(mocked.orders).toHaveBeenLastCalledWith({ search: '', status: 'ALL', customerId: undefined, page: 1, limit: 10 });

    await user.type(screen.getByLabelText('Search orders by reference'), 'ord-001');
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'PACKED');
    await waitFor(() => expect(mocked.orders).toHaveBeenLastCalledWith({ search: 'ord-001', status: 'PACKED', customerId: undefined, page: 1, limit: 10 }));
  });

  it('shows an empty state when nothing matches, and Clear resets the filters', async () => {
    const user = userEvent.setup();
    mocked.orders.mockResolvedValueOnce(page()).mockResolvedValue(page([]));
    renderApp(<Orders />);
    await screen.findByText('ORD-000001');
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'SHIPPED');
    expect(await screen.findByText('No orders match your filters')).toBeInTheDocument();
    mocked.orders.mockResolvedValue(page());
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(await screen.findByText('ORD-000001')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter by status')).toHaveValue('ALL');
  });
});

describe('Order details actions', () => {
  const renderDetails = () => renderApp(<Routes><Route path="/orders/:id" element={<OrderDetails />} /></Routes>, { route: '/orders/o1' });
  const visible = () => ['Mark as Packed', 'Mark as Shipped', 'Cancel Order'].filter((n) => screen.queryByRole('button', { name: new RegExp(n) }));

  it.each<[OrderStatus, string[]]>([
    ['PLACED', ['Mark as Packed', 'Cancel Order']],
    ['PACKED', ['Mark as Shipped', 'Cancel Order']],
    ['SHIPPED', []],
    ['CANCELLED', []],
  ])('%s order shows only valid actions', async (status, expected) => {
    mocked.order.mockResolvedValue(orderDetail(status));
    renderDetails();
    await screen.findByText('ORD-000001');
    expect(visible()).toEqual(expected);
  });

  it('shows line items, price snapshots and the timeline', async () => {
    mocked.order.mockResolvedValue(orderDetail('PLACED'));
    renderDetails();
    expect(await screen.findByText('Wireless Mouse')).toBeInTheDocument();
    expect(screen.getByTestId('grand-total')).toHaveTextContent('₹1,598.00');
    expect(screen.getByLabelText('Fulfilment timeline')).toHaveTextContent('Order placed');
  });

  it('marks as packed through the API and does not claim success before the server answers', async () => {
    const user = userEvent.setup();
    mocked.order.mockResolvedValueOnce(orderDetail('PLACED')).mockResolvedValue(orderDetail('PACKED'));
    mocked.updateStatus.mockResolvedValue(orderDetail('PACKED'));
    renderDetails();
    await user.click(await screen.findByRole('button', { name: /Mark as Packed/ }));
    expect(mocked.updateStatus).toHaveBeenCalledWith('o1', 'PACKED');
    expect(await screen.findByRole('button', { name: /Mark as Shipped/ })).toBeInTheDocument();
  });

  it('requires confirmation before cancelling', async () => {
    const user = userEvent.setup();
    mocked.order.mockResolvedValue(orderDetail('PLACED'));
    mocked.cancelOrder.mockResolvedValue(orderDetail('CANCELLED'));
    renderDetails();
    await user.click(await screen.findByRole('button', { name: /Cancel Order/ }));
    expect(mocked.cancelOrder).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Cancel ORD-000001?');
    await user.click(screen.getByRole('button', { name: 'Yes, cancel order' }));
    expect(mocked.cancelOrder).toHaveBeenCalledWith('o1');
  });
});
