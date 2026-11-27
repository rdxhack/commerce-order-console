import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { countForExport, ORDER_CSV_HEADERS, streamOrdersCsv } from '../src/services/reportService.js';
import { csvCell, csvRow } from '../src/utils/csv.js';
import { AppError } from '../src/utils/errors.js';
import { api, defaultCustomerId, placeOrder, resetDb } from './helpers.js';

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

/** Minimal RFC 4180 parser, so the tests check what a spreadsheet would actually see. */
function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\r' && t[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const exportCsv = (query = '') => api().get(`/api/orders/export${query}`);
const dataRows = (res: { text: string }) => parseCsv(res.text).slice(1);
const refs = (res: { text: string }) => dataRows(res).map((r) => r[0]);
const place = async (items: Array<{ sku: string; quantity: number }>, at?: string) => {
  const order = (await placeOrder(items)).body.data;
  if (at) await prisma.order.update({ where: { id: order.id }, data: { createdAt: new Date(at) } });
  return order;
};
const setStatus = (id: string, status: string) => api().patch(`/api/orders/${id}/status`).send({ status });

describe('CSV helpers', () => {
  it('quotes cells with commas, quotes and line breaks, and doubles quotes', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(0)).toBe('0');
    expect(csvCell(new Date('2026-01-02T03:04:05.000Z'))).toBe('2026-01-02T03:04:05.000Z');
    expect(csvRow(['a', 'b,c'])).toBe('a,"b,c"\r\n');
  });

  it.each(['=1+1', '+91 98765 43210', '-5', '@SUM(A1)', '\tcmd', '\rcmd'])('neutralises spreadsheet formulas: %j', (v) => {
    expect(csvCell(v).replace(/^"|"$/g, '')).toMatch(/^'/);
  });
});

describe('GET /api/orders/export', () => {
  it('returns a downloadable UTF-8 CSV with the right headers and a header row', async () => {
    await place([{ sku: 'PROD-A', quantity: 1 }]);
    const res = await exportCsv();
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="orders-all-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-total-count']).toBe('1');
    expect(res.text.startsWith('﻿')).toBe(true); // BOM so Excel reads UTF-8
    expect(res.text).toContain('\r\n');
    expect(parseCsv(res.text)[0]).toEqual([...ORDER_CSV_HEADERS]);
  });

  it('writes one row per order with correct, spreadsheet-friendly values', async () => {
    const order = await place([{ sku: 'PROD-A', quantity: 2 }, { sku: 'PROD-C', quantity: 3 }]);
    await setStatus(order.id, 'PACKED');
    const [row] = dataRows(await exportCsv());
    const col = (name: string) => row![ORDER_CSV_HEADERS.indexOf(name as never)];
    expect(col('Order Reference')).toBe('ORD-000001');
    expect(col('Status')).toBe('PACKED');
    expect(col('Created At (UTC)')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(col('Customer Name')).toBe('Test Buyer');
    expect(col('Customer Email')).toBe('buyer@example.com');
    expect(col('Customer Phone')).toBe("'+91 90000 11111"); // leading + is neutralised against formula injection
    expect(col('Units')).toBe('5');
    expect(col('Order Total (INR)')).toBe('2795.00'); // plain number: sums/sorts correctly in a spreadsheet
    expect(col('Items')).toBe('3 x USB-C Charging Cable (PROD-C); 2 x Wireless Mouse (PROD-A)');
    expect(col('Ship To')).toBe('1 Test Street, Pune, Maharashtra 411001, India');
    expect(col('Packed At (UTC)')).toMatch(/^\d{4}-/);
    expect(col('Shipped At (UTC)')).toBe('');
    expect(col('Cancelled At (UTC)')).toBe('');
    expect(row).toHaveLength(ORDER_CSV_HEADERS.length);
  });

  it('lists orders oldest first', async () => {
    await place([{ sku: 'PROD-C', quantity: 1 }], '2026-03-01T00:00:00Z');
    await place([{ sku: 'PROD-C', quantity: 1 }], '2026-01-01T00:00:00Z');
    await place([{ sku: 'PROD-C', quantity: 1 }], '2026-02-01T00:00:00Z');
    expect(refs(await exportCsv())).toEqual(['ORD-000002', 'ORD-000003', 'ORD-000001']);
  });

  describe('status filter', () => {
    beforeEach(async () => {
      const a = await place([{ sku: 'PROD-C', quantity: 1 }]);                       // PLACED
      const b = await place([{ sku: 'PROD-C', quantity: 1 }]); await setStatus(b.id, 'PACKED');
      const c = await place([{ sku: 'PROD-C', quantity: 1 }]); await setStatus(c.id, 'PACKED'); await setStatus(c.id, 'SHIPPED');
      const d = await place([{ sku: 'PROD-C', quantity: 1 }]); await api().post(`/api/orders/${d.id}/cancel`);
      void a;
    });

    it.each([['PLACED', ['ORD-000001']], ['PACKED', ['ORD-000002']], ['SHIPPED', ['ORD-000003']], ['CANCELLED', ['ORD-000004']]])('exports only %s orders', async (status, expected) => {
      const res = await exportCsv(`?status=${status}`);
      expect(refs(res)).toEqual(expected);
      expect(res.headers['content-disposition']).toContain(`orders-${status.toLowerCase()}-`);
      expect(res.headers['x-total-count']).toBe('1');
    });

    it('treats ALL and a missing status the same: every order', async () => {
      expect(refs(await exportCsv('?status=ALL'))).toHaveLength(4);
      expect(refs(await exportCsv())).toHaveLength(4);
    });
  });

  describe('date filter', () => {
    beforeEach(async () => {
      await place([{ sku: 'PROD-C', quantity: 1 }], '2026-01-10T10:00:00.000Z');     // ORD-1
      await place([{ sku: 'PROD-C', quantity: 1 }], '2026-01-15T00:00:00.000Z');     // ORD-2 first instant of the 15th
      await place([{ sku: 'PROD-C', quantity: 1 }], '2026-01-20T23:59:59.999Z');     // ORD-3 last instant of the 20th
      await place([{ sku: 'PROD-C', quantity: 1 }], '2026-02-01T00:00:00.000Z');     // ORD-4
    });

    it('date-only bounds are whole UTC days and inclusive at both ends', async () => {
      expect(refs(await exportCsv('?from=2026-01-15&to=2026-01-20'))).toEqual(['ORD-000002', 'ORD-000003']);
    });

    it('supports only "from" or only "to"', async () => {
      expect(refs(await exportCsv('?from=2026-01-20'))).toEqual(['ORD-000003', 'ORD-000004']);
      expect(refs(await exportCsv('?to=2026-01-14'))).toEqual(['ORD-000001']);
    });

    it('accepts ISO date-times with an offset, so the browser can send the user\'s local day', async () => {
      // 2026-01-15 00:00 in IST (+05:30) is 2026-01-14T18:30Z: includes the 15th-00:00Z order and excludes the 10th
      const from = encodeURIComponent('2026-01-15T00:00:00+05:30');
      const to = encodeURIComponent('2026-01-21T05:29:59.999+05:30'); // = 2026-01-20T23:59:59.999Z
      expect(refs(await exportCsv(`?from=${from}&to=${to}`))).toEqual(['ORD-000002', 'ORD-000003']);
    });

    it('a single day', async () => {
      expect(refs(await exportCsv('?from=2026-01-10&to=2026-01-10'))).toEqual(['ORD-000001']);
    });

    it('combines with the status filter', async () => {
      const [ , second] = (await prisma.order.findMany({ orderBy: { orderReference: 'asc' } }));
      await setStatus(second!.id, 'PACKED');
      expect(refs(await exportCsv('?from=2026-01-01&to=2026-01-31&status=PACKED'))).toEqual(['ORD-000002']);
      expect(refs(await exportCsv('?from=2026-02-01&to=2026-02-28&status=PACKED'))).toEqual([]);
    });

    it('matches exactly what the Orders list shows for the same filters', async () => {
      const q = '?from=2026-01-15&to=2026-01-31';
      const list = await api().get(`/api/orders${q}&limit=100`);
      const exported = await exportCsv(q);
      expect(list.body.pagination.total).toBe(2); // the 15th and the 20th; the 1 Feb order is out of range
      expect(refs(exported).sort()).toEqual(list.body.data.map((o: any) => o.orderReference).sort());
      expect(exported.headers['x-total-count']).toBe(String(list.body.pagination.total));
    });
  });

  it('returns a header-only CSV (200) when nothing matches', async () => {
    await place([{ sku: 'PROD-C', quantity: 1 }]);
    const res = await exportCsv('?status=SHIPPED');
    expect(res.status).toBe(200);
    expect(res.headers['x-total-count']).toBe('0');
    expect(parseCsv(res.text)).toEqual([[...ORDER_CSV_HEADERS]]);
  });

  it.each([
    ['not a date', '?from=banana'], ['impossible day', '?from=2026-02-31'], ['impossible month', '?to=2026-13-01'],
    ['wrong format', '?from=15/01/2026'], ['unknown status', '?status=BOGUS'], ['lowercase status', '?status=placed'],
    ['from after to', '?from=2026-02-01&to=2026-01-01'],
  ])('rejects %s with a JSON 400 (and no CSV)', async (_label, q) => {
    const res = await exportCsv(q);
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('makes cell values safe: quotes/commas/newlines round-trip and formulas are neutralised', async () => {
    const tricky = [
      { name: '=HYPERLINK("http://evil.example","click")', email: 'formula@example.com' },
      { name: 'Smith, "Bob"\nJr', email: 'tricky@example.com' },
    ];
    for (const [i, c] of tricky.entries()) {
      const customer = (await api().post('/api/customers').send({ ...c, phone: '9876543210', addressLine1: '=1+1, Main "St"', city: 'Pune', postalCode: '411001' })).body.data;
      const order = await placeOrder([{ sku: 'PROD-C', quantity: 1 }], customer.id);
      expect(order.status, `order ${i}`).toBe(201);
    }
    const rows = dataRows(await exportCsv());
    const byEmail = Object.fromEntries(rows.map((r) => [r[4], r]));
    const name = ORDER_CSV_HEADERS.indexOf('Customer Name');
    const ship = ORDER_CSV_HEADERS.indexOf('Ship To');
    expect(byEmail['formula@example.com']![name]).toBe('\'=HYPERLINK("http://evil.example","click")');
    expect(byEmail['formula@example.com']![ship]).toBe('\'=1+1, Main "St", Pune, 411001'); // address snapshot also neutralised (no state on file)
    expect(byEmail['tricky@example.com']![name]).toBe('Smith, "Bob"\nJr'); // intact after quoting
    expect(rows.every((r) => r.length === ORDER_CSV_HEADERS.length)).toBe(true); // no row broke the column count
  });

  it('handles legacy orders that have no customer or shipping snapshot', async () => {
    await prisma.order.create({ data: { orderReference: 'ORD-LEGACY', totalAmount: '10.00' } });
    const [row] = dataRows(await exportCsv());
    expect(row![0]).toBe('ORD-LEGACY');
    expect(row!.slice(3, 6)).toEqual(['', '', '']);
    expect(row![ORDER_CSV_HEADERS.indexOf('Ship To')]).toBe('');
    expect(row).toHaveLength(ORDER_CSV_HEADERS.length);
  });
});

describe('streaming and limits', () => {
  it('pages through batches without duplicating or skipping orders (including exact multiples)', async () => {
    for (let i = 0; i < 5; i++) await place([{ sku: 'PROD-C', quantity: 1 }], `2026-01-0${i + 1}T00:00:00Z`);
    for (const batchSize of [1, 2, 5, 6]) {
      const chunks: string[] = [];
      const rows = await streamOrdersCsv({}, (c) => { chunks.push(c); }, { batchSize });
      const parsed = parseCsv(chunks.join('')).slice(1).map((r) => r[0]);
      expect(rows, `batch ${batchSize}`).toBe(5);
      expect(parsed, `batch ${batchSize}`).toEqual(['ORD-000001', 'ORD-000002', 'ORD-000003', 'ORD-000004', 'ORD-000005']);
      if (batchSize === 2) expect(chunks.length).toBeGreaterThan(3); // header + several batches: really streamed
    }
  });

  it('keeps paging correctly when many orders share the same timestamp', async () => {
    const same = new Date('2026-05-05T05:05:05.000Z');
    for (let i = 0; i < 5; i++) await place([{ sku: 'PROD-C', quantity: 1 }]);
    await prisma.order.updateMany({ data: { createdAt: same } });
    const out: string[] = [];
    await streamOrdersCsv({}, (c) => { out.push(c); }, { batchSize: 2 });
    const parsed = parseCsv(out.join('')).slice(1).map((r) => r[0]);
    expect(new Set(parsed).size).toBe(5);
  });

  it('stops reading when the client disconnects', async () => {
    for (let i = 0; i < 4; i++) await place([{ sku: 'PROD-C', quantity: 1 }]);
    let closed = false;
    const rows = await streamOrdersCsv({}, () => { closed = true; }, { batchSize: 1, isClosed: () => closed });
    expect(rows).toBe(0); // closed right after the header, so no order batches were fetched
  });

  it('refuses an export larger than the limit before sending anything', async () => {
    for (let i = 0; i < 3; i++) await place([{ sku: 'PROD-C', quantity: 1 }]);
    await expect(countForExport({}, 2)).rejects.toMatchObject({ code: 'EXPORT_TOO_LARGE', status: 400 });
    await expect(countForExport({}, 2)).rejects.toBeInstanceOf(AppError);
    expect(await countForExport({}, 3)).toBe(3);
  });
});

describe('route is not shadowed by /orders/:id', () => {
  it('"export" is not treated as an order id, and real order ids still work', async () => {
    const order = await place([{ sku: 'PROD-C', quantity: 1 }]);
    expect((await exportCsv()).status).toBe(200);
    expect((await api().get(`/api/orders/${order.id}`)).status).toBe(200);
    expect((await api().get('/api/orders/not-a-uuid')).status).toBe(400);
    void defaultCustomerId;
  });
});

describe('list endpoint date filters', () => {
  it('validates from/to like the export does', async () => {
    expect((await api().get('/api/orders?from=banana')).status).toBe(400);
    expect((await api().get('/api/orders?from=2026-02-01&to=2026-01-01')).status).toBe(400);
  });
});
