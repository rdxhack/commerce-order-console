import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api';
import { ApiError, download } from '../src/api/client';
import ExportOrdersDialog from '../src/components/orders/ExportOrdersDialog';
import Orders from '../src/pages/Orders';
import { saveBlob } from '../src/utils/download';
import { endOfLocalDayISO, startOfLocalDayISO, toDateInput } from '../src/utils/format';
import { renderApp } from './fixtures';

vi.mock('../src/api', () => ({ api: { orders: vi.fn(), exportOrders: vi.fn() } }));
vi.mock('../src/utils/download', () => ({ saveBlob: vi.fn() }));
const mocked = vi.mocked(api, true);

const page = (total: number) => ({ orders: [], pagination: { page: 1, limit: 1, total, totalPages: Math.max(1, total) } });
const lastCountQuery = () => mocked.orders.mock.calls.at(-1)![0];
const renderDialog = (props: Partial<Parameters<typeof ExportOrdersDialog>[0]> = {}) => {
  const onClose = vi.fn();
  renderApp(<ExportOrdersDialog onClose={onClose} {...props} />);
  return { onClose };
};
const setDate = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] }); // "today" = 27 Nov 2026, 10:00 IST
  vi.setSystemTime(new Date('2026-11-27T10:00:00+05:30'));
  mocked.orders.mockResolvedValue(page(12));
});
afterEach(() => vi.useRealTimers());

describe('Export orders dialog', () => {
  it('defaults to the last 30 days (in local time) and shows how many orders will be exported', async () => {
    renderDialog();
    expect(screen.getByLabelText('From')).toHaveValue('2026-10-29');
    expect(screen.getByLabelText('To')).toHaveValue('2026-11-27');
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText(/will be exported/)).toHaveTextContent('12 orders will be exported');
    // local-day boundaries converted to exact instants (IST = UTC+05:30)
    expect(lastCountQuery()).toEqual({ status: 'ALL', from: '2026-10-28T18:30:00.000Z', to: '2026-11-27T18:29:59.999Z', page: 1, limit: 1 });
  });

  it('presets fill the dates', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByLabelText('From')).toHaveValue('2026-11-27');
    expect(screen.getByLabelText('To')).toHaveValue('2026-11-27');
    await user.click(screen.getByRole('button', { name: 'Last 7 days' }));
    expect(screen.getByLabelText('From')).toHaveValue('2026-11-21');
    await user.click(screen.getByRole('button', { name: 'This month' }));
    expect(screen.getByLabelText('From')).toHaveValue('2026-11-01');
    await user.click(screen.getByRole('button', { name: 'All time' }));
    expect(screen.getByLabelText('From')).toHaveValue('');
    expect(screen.getByLabelText('To')).toHaveValue('');
    await waitFor(() => expect(lastCountQuery()).toEqual({ status: 'ALL', from: undefined, to: undefined, page: 1, limit: 1 }));
  });

  it('picking a status filters the count; the status from the Orders page is preselected', async () => {
    const user = userEvent.setup();
    renderDialog({ defaultStatus: 'PACKED' });
    expect(screen.getByRole('radio', { name: 'Packed' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('radio', { name: 'Shipped' }));
    expect(screen.getByRole('radio', { name: 'Shipped' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Packed' })).toHaveAttribute('aria-checked', 'false');
    await waitFor(() => expect(lastCountQuery()).toMatchObject({ status: 'SHIPPED' }));
  });

  it('custom dates are converted to the local start/end of day', async () => {
    renderDialog();
    setDate('From', '2026-01-05');
    setDate('To', '2026-01-09');
    await waitFor(() => expect(lastCountQuery()).toMatchObject({ from: '2026-01-04T18:30:00.000Z', to: '2026-01-09T18:29:59.999Z' }));
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('downloads with the chosen filters, saves a descriptively named file, confirms, and closes', async () => {
    const user = userEvent.setup();
    const blob = new Blob(['csv']);
    mocked.exportOrders.mockResolvedValue({ blob, filename: 'server-name.csv', total: 12 });
    const { onClose } = renderDialog();
    await user.click(screen.getByRole('radio', { name: 'Shipped' }));
    await screen.findByText(/will be exported/);
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    await waitFor(() => expect(mocked.exportOrders).toHaveBeenCalled());
    expect(mocked.exportOrders).toHaveBeenCalledWith({ status: 'SHIPPED', from: '2026-10-28T18:30:00.000Z', to: '2026-11-27T18:29:59.999Z' });
    expect(saveBlob).toHaveBeenCalledWith(blob, 'orders_2026-10-29_to_2026-11-27_shipped.csv');
    expect(await screen.findByText('Downloaded 12 orders as CSV')).toBeInTheDocument();
    expect(onClose).toHaveBeenCalled();
  });

  it.each([
    ['', '', 'orders_all-time_all.csv'],
    ['2026-02-01', '', 'orders_from-2026-02-01_all.csv'],
    ['', '2026-02-28', 'orders_until-2026-02-28_all.csv'],
  ])('names the file sensibly for open-ended ranges (%j – %j)', async (from, to, expected) => {
    const user = userEvent.setup();
    mocked.exportOrders.mockResolvedValue({ blob: new Blob(['x']), filename: null, total: 12 });
    renderDialog();
    setDate('From', from); setDate('To', to);
    await screen.findByText(/will be exported/);
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    await waitFor(() => expect(saveBlob).toHaveBeenCalled());
    expect(vi.mocked(saveBlob).mock.calls[0]![1]).toBe(expected);
  });

  it('refuses a backwards date range and does not query or download', async () => {
    renderDialog();
    await screen.findByText(/will be exported/);
    mocked.orders.mockClear();
    setDate('From', '2026-12-01');
    setDate('To', '2026-11-01');
    expect(await screen.findByText('Must be on or before the end date')).toBeInTheDocument();
    expect(screen.getByText('The start date must be on or before the end date.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download CSV/ })).toBeDisabled();
    expect(mocked.orders).not.toHaveBeenCalled();
  });

  it('disables the download when no orders match, with a clear message', async () => {
    mocked.orders.mockResolvedValue(page(0));
    renderDialog();
    expect(await screen.findByText('No orders match these filters.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download CSV/ })).toBeDisabled();
  });

  it('uses singular wording for one order', async () => {
    mocked.orders.mockResolvedValue(page(1));
    renderDialog();
    await waitFor(() => expect(screen.getByTestId('export-summary')).toHaveTextContent('1 order will be exported'));
  });

  it('shows the server error inside the dialog and lets you try again', async () => {
    const user = userEvent.setup();
    mocked.exportOrders.mockRejectedValueOnce(new ApiError(400, 'EXPORT_TOO_LARGE', '120000 orders match; exports are limited to 100000. Narrow the date range or status.'));
    const { onClose } = renderDialog();
    await screen.findByText(/will be exported/);
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('exports are limited to 100000');
    expect(onClose).not.toHaveBeenCalled();
    expect(saveBlob).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Download CSV/ })).toBeEnabled();
  });

  it('shows progress and locks the controls while preparing the file', async () => {
    const user = userEvent.setup();
    mocked.exportOrders.mockReturnValue(new Promise(() => {}));
    renderDialog();
    await screen.findByText(/will be exported/);
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    expect(await screen.findByRole('button', { name: /Preparing/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });
});

describe('Orders page integration', () => {
  it('has an Export CSV button that opens the dialog with the page\'s current status filter', async () => {
    const user = userEvent.setup();
    mocked.orders.mockResolvedValue({ orders: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } });
    renderApp(<Orders />);
    await user.selectOptions(await screen.findByLabelText('Filter by status'), 'CANCELLED');
    await user.click(screen.getByRole('button', { name: /Export CSV/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Export orders to CSV' });
    expect(within(dialog).getByRole('radio', { name: 'Cancelled' })).toHaveAttribute('aria-checked', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('download() client helper', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns the blob, the server filename and the row count', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('a,b\r\n', { status: 200, headers: { 'Content-Disposition': 'attachment; filename="orders-all-2026-11-27.csv"', 'X-Total-Count': '7' } })));
    const out = await download('/orders/export?status=ALL');
    expect(out.filename).toBe('orders-all-2026-11-27.csv');
    expect(out.total).toBe(7);
    expect(await out.blob.text()).toBe('a,b\r\n');
  });

  it('turns the API JSON error into an ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: false, error: { code: 'VALIDATION_ERROR', message: 'bad date' } }), { status: 400 })));
    await expect(download('/orders/export?from=x')).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR', message: 'bad date' });
  });

  it('reports a network failure clearly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(download('/orders/export')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });

  it('copes with a non-JSON error body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>502</html>', { status: 502 })));
    await expect(download('/orders/export')).rejects.toMatchObject({ status: 502, code: 'UNKNOWN' });
  });
});

describe('local day helpers', () => {
  it('uses the local calendar day, not the UTC day', () => {
    expect(toDateInput(new Date('2026-11-27T01:00:00+05:30'))).toBe('2026-11-27'); // 26 Nov in UTC
    expect(startOfLocalDayISO('2026-11-27')).toBe('2026-11-26T18:30:00.000Z');
    expect(endOfLocalDayISO('2026-11-27')).toBe('2026-11-27T18:29:59.999Z');
  });
});
