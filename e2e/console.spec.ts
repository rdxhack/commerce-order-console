import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

// Screenshots are opt-in (`npm run test:e2e:screenshots`) so normal runs leave no files behind.
const SHOTS = process.env.E2E_SCREENSHOTS === '1';
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.evaluate(() => window.scrollTo(0, 0)); // start at the top of the page
  await page.waitForTimeout(400); // let CSS transitions and toasts settle so shots are deterministic
  await page.screenshot({ path: `screenshots/${name}.png`, fullPage: false });
};
const card = (page: Page, sku: string) => page.getByTestId(`product-${sku}`);

async function stockOnProductsPage(page: Page, sku: string) {
  await page.goto('/products');
  const text = await card(page, sku).getByText(/\d+ available/).innerText();
  return Number(text.split(' ')[0]);
}

async function addToCart(page: Page, name: string, qty: number) {
  await page.getByLabel(`Quantity for ${name}`, { exact: true }).fill(String(qty));
  await page.getByRole('button', { name: `Add ${name} to order` }).click();
}

let orderRef = '';
const API = 'http://127.0.0.1:4100/api';
const BUYER = { name: 'E2E Buyer', email: 'e2e.buyer@example.com', phone: '+91 90000 22222', addressLine1: '7 Test Lane', city: 'Mumbai', state: 'Maharashtra', postalCode: '400001', country: 'India' };
let buyerId = '';

/** Orders require a customer: choose the pre-created, shippable buyer in the Create Order form. */
async function chooseCustomer(page: Page, email: string) {
  await page.locator('#order-customer').click();
  await page.getByLabel('Search customers').fill(email);
  await page.getByRole('option').filter({ hasText: email }).click();
  await expect(page.getByTestId('customer-summary')).toBeVisible();
}
const pickBuyer = (page: Page) => chooseCustomer(page, BUYER.email);

test('00 setup: a shippable customer exists (every order needs one)', async ({ request }) => {
  const res = await request.post(`${API}/customers`, { data: BUYER });
  expect(res.status()).toBe(201);
  buyerId = (await res.json()).data.id;
});

test('01 catalogue shows seeded products with stock levels', async ({ page }) => {
  await page.goto('/products');
  await expect(card(page, 'PROD-A')).toContainText('5 available');
  await expect(card(page, 'PROD-B')).toContainText('Out of stock');
  await expect(card(page, 'PROD-C')).toContainText('20 available');
  await shot(page, '01-product-catalogue');
});

test('02 create a multi-item order, find it, pack and ship it', async ({ page }) => {
  await page.goto('/create-order');
  await expect(page.getByRole('button', { name: 'Add Mechanical Keyboard to order' })).toBeDisabled();
  await addToCart(page, 'Wireless Mouse', 2);
  await addToCart(page, 'USB-C Charging Cable', 3);
  await expect(page.getByTestId('cart-total')).toHaveText('₹2,795.00');
  await expect(page.getByRole('button', { name: 'Place Order' })).toBeDisabled(); // no customer chosen yet
  await pickBuyer(page);
  await shot(page, '02-cart-with-total');

  await page.getByRole('button', { name: 'Place Order' }).click();
  const banner = page.getByRole('status').filter({ hasText: 'placed successfully' });
  await expect(banner).toBeVisible();
  orderRef = (await banner.locator('strong').innerText()).trim();
  expect(orderRef).toMatch(/^ORD-\d{6}$/);
  await shot(page, '03-order-placed');

  expect(await stockOnProductsPage(page, 'PROD-A')).toBe(3);
  expect(await stockOnProductsPage(page, 'PROD-C')).toBe(17);
  await shot(page, '04-stock-after-order');

  await page.goto('/orders');
  await page.getByLabel('Search orders by reference').fill(orderRef.toLowerCase());
  await expect(page.getByTestId('order-row')).toHaveCount(1);
  await page.getByLabel('Filter by status').selectOption('PACKED');
  await expect(page.getByText('No orders match your filters')).toBeVisible();
  await page.getByLabel('Filter by status').selectOption('PLACED');
  await expect(page.getByTestId('order-row')).toHaveCount(1);
  await shot(page, '05-orders-search-filter');

  await page.getByRole('link', { name: `View details for ${orderRef}` }).click();
  await expect(page.getByRole('heading', { name: orderRef })).toBeVisible();
  await expect(page.getByTestId('grand-total')).toHaveText('₹2,795.00');
  await expect(page.getByRole('button', { name: /Mark as Shipped/ })).toHaveCount(0); // no skipping PLACED -> SHIPPED
  await shot(page, '06-order-details-placed');

  await page.getByRole('button', { name: /Mark as Packed/ }).click();
  await expect(page.getByRole('button', { name: /Mark as Shipped/ })).toBeVisible();
  await shot(page, '07-order-packed');
  await page.getByRole('button', { name: /Mark as Shipped/ }).click();
  await expect(page.getByText(/no further actions are available/)).toBeVisible();
  await expect(page.getByLabel('Fulfilment timeline')).toContainText('Packed → Shipped');
  await shot(page, '08-order-shipped');
});

test('03 invalid transition and cancelling a shipped order are rejected by the API', async ({ page, request }) => {
  const orders = await (await request.get('http://127.0.0.1:4100/api/orders')).json();
  const shipped = orders.data.find((o: any) => o.orderReference === orderRef);
  const cancel = await request.post(`http://127.0.0.1:4100/api/orders/${shipped.id}/cancel`);
  expect(cancel.status()).toBe(409);

  const products = (await (await request.get('http://127.0.0.1:4100/api/products')).json()).data;
  const mouse = products.find((p: any) => p.sku === 'PROD-A');
  const created = await (await request.post('http://127.0.0.1:4100/api/orders', { data: { customerId: buyerId, items: [{ productId: mouse.id, quantity: 1 }] } })).json();
  const bad = await request.patch(`http://127.0.0.1:4100/api/orders/${created.data.id}/status`, { data: { status: 'SHIPPED' } });
  expect(bad.status()).toBe(409);
  expect((await bad.json()).error.code).toBe('INVALID_STATUS_TRANSITION');
  // clean up so the next test has known stock
  await request.post(`http://127.0.0.1:4100/api/orders/${created.data.id}/cancel`);
});

test('04 create another order, cancel it, and confirm inventory is restored', async ({ page }) => {
  const before = await stockOnProductsPage(page, 'PROD-D');
  await page.goto('/create-order');
  await addToCart(page, 'Laptop Stand', 2);
  await pickBuyer(page);
  await page.getByRole('button', { name: 'Place Order' }).click();
  await page.getByRole('link', { name: 'View order' }).click();
  await expect(page.getByRole('button', { name: /Cancel Order/ })).toBeVisible();
  expect(await stockOnProductsPage(page, 'PROD-D')).toBe(before - 2);

  await page.goBack();
  await page.getByRole('button', { name: /Cancel Order/ }).click();
  await shot(page, '09-cancel-confirmation');
  await page.getByRole('button', { name: 'Yes, cancel order' }).click();
  await expect(page.getByText(/no further actions are available/)).toBeVisible();
  await shot(page, '10-order-cancelled');
  expect(await stockOnProductsPage(page, 'PROD-D')).toBe(before);
  await shot(page, '11-stock-restored');
});

test('05 stale cart is rejected by the server with a clear insufficient-stock message', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const current = await stockOnProductsPage(a, 'PROD-E');
  for (const p of [a, b]) await p.goto('/create-order');
  await addToCart(a, 'Bluetooth Headphones', current);
  await addToCart(b, 'Bluetooth Headphones', current);
  await pickBuyer(a);
  await pickBuyer(b);
  await a.getByRole('button', { name: 'Place Order' }).click();
  await expect(a.getByRole('status').filter({ hasText: 'placed successfully' })).toBeVisible();

  await b.getByRole('button', { name: 'Place Order' }).click();
  const alert = b.getByRole('alert').first();
  await expect(alert).toContainText('Insufficient stock for Bluetooth Headphones');
  await expect(alert).toContainText('only 0 available');
  await shot(b, '12-insufficient-stock');
  await expect(b.getByRole('button', { name: 'Add Bluetooth Headphones to order' })).toBeDisabled(); // catalogue refreshed
});

test('06 dashboard reflects live counts', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('stat-Total Orders')).not.toContainText(/^Total Orders\s*0$/);
  await expect(page.getByTestId('stat-Shipped')).toContainText('1');
  await expect(page.getByTestId('stat-Cancelled')).toContainText('2');
  await shot(page, '00-dashboard');
});

test('07 add, edit and delete a product through the UI', async ({ page }) => {
  await page.goto('/products');
  await page.getByRole('button', { name: /Add Product/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Add product' }).click(); // empty submit -> validation
  await expect(page.getByText('SKU is required')).toBeVisible();
  await page.getByLabel('SKU').fill('PROD-G');
  await page.getByLabel('Name').fill('Webcam HD');
  await page.getByLabel('Description').fill('1080p USB webcam');
  await page.getByLabel('Price (INR)').fill('2999.50');
  await page.getByLabel('Stock quantity').fill('7');
  await shot(page, '13-add-product-form');
  await page.getByRole('dialog').getByRole('button', { name: 'Add product' }).click();
  await expect(card(page, 'PROD-G')).toContainText('₹2,999.50');
  await expect(card(page, 'PROD-G')).toContainText('7 available');

  // duplicate SKU is rejected by the server and shown on the field
  await page.getByRole('button', { name: /Add Product/ }).click();
  await page.getByLabel('SKU').fill('PROD-G');
  await page.getByLabel('Name').fill('Dup');
  await page.getByLabel('Price (INR)').fill('10');
  await page.getByRole('dialog').getByRole('button', { name: 'Add product' }).click();
  await expect(page.getByText(/already exists/)).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

  // edit price + stock; it is immediately orderable at the new price
  await page.getByRole('button', { name: 'Edit Webcam HD' }).click();
  await page.getByLabel('Price (INR)').fill('2500');
  await page.getByLabel('Stock quantity').fill('3');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(card(page, 'PROD-G')).toContainText('₹2,500.00');
  await expect(card(page, 'PROD-G')).toContainText('3 available');
  await expect(card(page, 'PROD-G')).toContainText('Low stock');

  await page.getByRole('button', { name: 'Delete Webcam HD' }).click();
  await shot(page, '14-delete-product-confirmation');
  await page.getByRole('button', { name: 'Yes, delete product' }).click();
  await expect(card(page, 'PROD-G')).toHaveCount(0);
});

test('08 a product with order history is archived, not destroyed', async ({ page }) => {
  await page.goto('/products');
  // PROD-F (Laptop Backpack) gets ordered, then deleted -> archived
  await page.goto('/create-order');
  await addToCart(page, 'Laptop Backpack', 1);
  await pickBuyer(page);
  await page.getByRole('button', { name: 'Place Order' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'placed successfully' })).toBeVisible();
  await page.goto('/products');
  await page.getByRole('button', { name: 'Delete Laptop Backpack' }).click();
  await page.getByRole('button', { name: 'Yes, delete product' }).click();
  await expect(page.getByText(/archived \(kept in order history\)/)).toBeVisible();
  await expect(card(page, 'PROD-F')).toHaveCount(0);
  await page.goto('/create-order');
  await expect(card(page, 'PROD-F')).toHaveCount(0); // no longer orderable
});

test('09 customers: add, edit, order for a customer, filter orders, delete rules', async ({ page }) => {
  await page.goto('/customers');
  await expect(page.getByTestId('customer-row').filter({ hasText: BUYER.email })).toHaveCount(1); // the setup buyer
  await page.getByRole('button', { name: /Add Customer/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByText('Name is required')).toBeVisible();
  await page.getByLabel('Name').fill('Asha Rao');
  await page.getByLabel('Email').fill('Asha@Example.com');
  await page.getByLabel('Phone (optional)').fill('+91 98765 43210');
  await page.getByLabel('Address line 1').fill('12 MG Road');
  await page.getByLabel('Address line 2').fill('Flat 4B');
  await page.getByLabel('City').fill('Pune');
  await page.getByLabel('State').fill('Maharashtra');
  await page.getByLabel('Postal code').fill('411001');
  await shot(page, '15b-add-customer-form');
  await page.getByRole('dialog').getByRole('button', { name: 'Add customer' }).click();
  const asha = page.getByTestId('customer-row').filter({ hasText: 'asha@example.com' }); // email normalised to lower case
  await expect(asha).toHaveCount(1);
  await page.getByRole('button', { name: 'Edit Asha Rao' }).click();
  await page.getByLabel('Name').fill('Asha R. Rao');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(asha).toContainText('Asha R. Rao');
  await shot(page, '16-customers-list');

  // a customer without orders can be deleted; create + delete a throwaway
  await page.getByRole('button', { name: /Add Customer/ }).click();
  await page.getByLabel('Name').fill('Temp User');
  await page.getByLabel('Email').fill('temp@example.com');
  await page.getByRole('dialog').getByRole('button', { name: 'Add customer' }).click();
  await page.getByRole('button', { name: 'Delete Temp User' }).click();
  await page.getByRole('button', { name: 'Yes, delete customer' }).click();
  await expect(page.getByText('Temp User')).toHaveCount(0);

  // place an order for Asha
  await page.goto('/create-order');
  await chooseCustomer(page, 'asha@example.com');
  await addToCart(page, 'USB-C Charging Cable', 1);
  await page.getByRole('button', { name: 'Place Order' }).click();
  await page.getByRole('link', { name: 'View order' }).click();
  await expect(page.getByText(/Asha R\. Rao \(asha@example\.com\)/)).toBeVisible();
  const ship = page.getByLabel('Ship to');
  await expect(ship).toContainText('12 MG Road');
  await expect(ship).toContainText('Pune, Maharashtra 411001');
  await expect(ship).toContainText('India');
  await shot(page, '17-order-with-customer');

  // customers page shows the order count linking to the filtered orders list
  await page.goto('/customers');
  await page.getByTestId('customer-row').filter({ hasText: 'asha@example.com' }).getByRole('link', { name: '1', exact: true }).click();
  await expect(page.getByTestId('order-row')).toHaveCount(1);
  await expect(page.getByTestId('order-row')).toContainText('Asha R. Rao');

  // deletion is refused once they have orders
  await page.goto('/customers');
  await page.getByRole('button', { name: 'Delete Asha R. Rao' }).click();
  await page.getByRole('button', { name: 'Yes, delete customer' }).click();
  await expect(page.getByText(/cannot be deleted/)).toBeVisible();
  await expect(page.getByTestId('customer-row').filter({ hasText: 'asha@example.com' })).toHaveCount(1);
});

/** Renders real PNG fixtures (coloured product "photos") using the browser itself, so no binary files are committed. */
async function makePngs(browser: import('@playwright/test').Browser, labels: Array<[string, string] | [string, string, number, number]>) {
  const files = [];
  for (const [label, color, w = 640, h = 480] of labels) {
    const p = await browser.newPage({ viewport: { width: w, height: h } });
    await p.setContent(`<body style="margin:0;display:grid;place-items:center;height:${h}px;background:${color};font:700 48px sans-serif;color:white">${label}</body>`);
    files.push({ name: `${label.toLowerCase().replace(/\W+/g, '-')}.png`, mimeType: 'image/png', buffer: await p.screenshot({ type: 'png' }) });
    await p.close();
  }
  return files;
}

test('10 product images: upload at creation, view details, add more, set primary, delete', async ({ page, browser }) => {
  const [front, side, back, box] = await makePngs(browser, [['Front', '#2563eb'], ['Tall', '#059669', 480, 640], ['Wide', '#d97706', 900, 360], ['Box', '#7c3aed']]);
  await page.goto('/products');
  await page.getByRole('button', { name: /Add Product/ }).click();
  await page.getByLabel('SKU').fill('PROD-H');
  await page.getByLabel('Name').fill('Studio Speaker');
  await page.getByLabel('Description').fill('Compact 2.1 studio speaker system with warm, detailed sound.');
  await page.getByLabel('Price (INR)').fill('4500');
  await page.getByLabel('Stock quantity').fill('12');

  // client-side validation: a non-image is rejected with a clear message
  await page.getByLabel('Images (optional) file input').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('"notes.txt" is not a JPEG, PNG, WebP or GIF image');
  await page.getByLabel('Images (optional) file input').setInputFiles([front!, side!]);
  await expect(page.getByLabel('Selected images').locator('img')).toHaveCount(2);
  await shot(page, '18-add-product-with-images');
  await page.getByRole('dialog').getByRole('button', { name: 'Add product' }).click();

  // the catalogue card now shows the primary image and links to the details page
  await expect(card(page, 'PROD-H').locator('img')).toHaveAttribute('src', /\/uploads\/.+\.png\?w=640$/); // card-sized variant
  await page.getByRole('link', { name: 'Studio Speaker', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Studio Speaker' })).toBeVisible();
  await expect(page.getByTestId('product-price')).toHaveText('₹4,500.00');
  await expect(page.getByTestId('product-stock')).toHaveText('12');
  await expect(page.getByLabel('Image thumbnails').getByRole('listitem')).toHaveCount(2);
  const big = page.getByLabel('Product images').locator('img').first();
  await expect(big).toHaveJSProperty('complete', true);
  expect(await big.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(100); // the file is really served and decodes

  // the browser really receives resized WebP variants (never the original) for each block
  const base = (await big.getAttribute('src'))!.split('?')[0]!;
  for (const w of [160, 640]) {
    const res = await page.request.get(`${base}?w=${w}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('image/webp');
  }
  expect((await page.request.get(`${base}?w=777`)).status()).toBe(400);
  // a 64px thumbnail gets a small variant (160px, or the 320px one the browser already cached from the catalogue card) -
  // never the full-size file; the main viewer gets a large one
  const picked = await page.getByLabel('Image thumbnails').locator('img').first().evaluate((el: HTMLImageElement) => el.currentSrc);
  expect(picked).toMatch(/\?w=(160|320)$/);
  expect(await big.evaluate((el: HTMLImageElement) => el.currentSrc)).toMatch(/\?w=(640|1280)$/);
  await expect(page.getByTestId('image-size-guide')).toContainText('1200 × 900');

  // add two more images
  await page.getByLabel('Add images file input').setInputFiles([back!, box!]);
  await page.getByRole('button', { name: 'Upload 2 images' }).click();
  await expect(page.getByLabel('Image thumbnails').getByRole('listitem')).toHaveCount(4);

  // make the 3rd image primary; it moves to the front
  const thumbs = page.getByLabel('Image thumbnails').locator('img');
  const before = await thumbs.evaluateAll((els) => els.map((e) => (e as HTMLImageElement).getAttribute('src')));
  await page.getByRole('button', { name: 'Make image 3 primary' }).click();
  await expect.poll(async () => thumbs.evaluateAll((els) => els.map((e) => (e as HTMLImageElement).getAttribute('src'))))
    .toEqual([before[2], before[0], before[1], before[3]]); // the 3rd file is now first; the rest keep their relative order
  const baseOf = (src: string | null) => (src ?? '').split('?')[0]; // main viewer and thumbnails use different sizes of the same file
  await expect(page.getByLabel('Product images').locator('img').first()).toHaveAttribute('src', new RegExp(`^${baseOf(before[2]!)}\\?w=1280$`)); // main viewer shows it
  await shot(page, '19-product-details-gallery');

  // delete one
  await page.getByRole('button', { name: 'Delete image 4' }).click();
  await expect(page.getByLabel('Image thumbnails').getByRole('listitem')).toHaveCount(3);
  await page.reload();
  await expect(page.getByLabel('Image thumbnails').getByRole('listitem')).toHaveCount(3); // persisted
});

test('11 edit a product from its page: change details and manage images in the same form', async ({ page, browser }) => {
  const [extra] = await makePngs(browser, [['Extra', '#dc2626']]);
  await page.goto('/products');
  await page.getByRole('link', { name: 'Studio Speaker', exact: true }).click();
  const thumbs = page.getByLabel('Image thumbnails').locator('img');
  await expect(thumbs).toHaveCount(3);
  const srcs = await thumbs.evaluateAll((els) => els.map((e) => (e as HTMLImageElement).getAttribute('src')));

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Price (INR)').fill('4200');
  await expect(page.getByTestId('existing-image')).toHaveCount(3);
  await page.getByRole('radio', { name: 'Make image 3 primary' }).check();
  await page.getByRole('button', { name: 'Remove image 2' }).click();
  await page.getByLabel('Add more images file input').setInputFiles([extra!]);
  await expect(page.getByLabel('Selected images').locator('img')).toHaveCount(1);
  await shot(page, '21-edit-product-images');
  await page.getByRole('button', { name: 'Save changes' }).click();

  await expect(page.getByTestId('product-price')).toHaveText('₹4,200.00');
  // result: [old 3rd (now primary), old 1st, new upload]; old 2nd is gone
  await expect.poll(async () => thumbs.count()).toBe(3);
  const after = await thumbs.evaluateAll((els) => els.map((e) => (e as HTMLImageElement).getAttribute('src')));
  expect(after[0]).toBe(srcs[2]);
  expect(after[1]).toBe(srcs[0]);
  expect(srcs).not.toContain(after[2]);
  expect(after).not.toContain(srcs[1]);

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, delete product' }).click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(card(page, 'PROD-H')).toHaveCount(0);
});

test('12 an order needs a customer with shipping details', async ({ page, request }) => {
  // a customer with no phone/address, created through the API
  const res = await request.post(`${API}/customers`, { data: { name: 'Half Done', email: 'half@example.com' } });
  expect(res.status()).toBe(201);

  await page.goto('/create-order');
  await addToCart(page, 'USB-C Charging Cable', 1);
  const place = page.getByRole('button', { name: 'Place Order' });
  await expect(place).toBeDisabled();
  await expect(page.getByText('Select a customer to place this order.')).toBeVisible();
  await shot(page, '20-order-requires-customer');

  await page.locator('#order-customer').click();
  await expect(page.getByRole('option')).not.toHaveCount(0);
  await shot(page, '22-customer-picker');
  await page.keyboard.press('Escape');
  await chooseCustomer(page, 'half@example.com');
  await expect(place).toBeDisabled();
  await expect(page.getByRole('alert').filter({ hasText: 'Missing for shipping' })).toContainText('phone number, address line 1, city, postal code');

  // the server enforces it too, independently of the UI
  const products = (await (await request.get(`${API}/products`)).json()).data;
  const cable = products.find((p: any) => p.sku === 'PROD-C');
  const half = (await (await request.get(`${API}/customers?search=half@example.com`)).json()).data[0];
  const direct = await request.post(`${API}/orders`, { data: { customerId: half.id, items: [{ productId: cable.id, quantity: 1 }] } });
  expect(direct.status()).toBe(400);
  expect((await direct.json()).error.code).toBe('CUSTOMER_DETAILS_INCOMPLETE');
  const noCustomer = await request.post(`${API}/orders`, { data: { items: [{ productId: cable.id, quantity: 1 }] } });
  expect(noCustomer.status()).toBe(400);

  // complete the details right here, then the order can be placed
  await page.getByRole('button', { name: 'Complete customer details' }).click();
  await page.getByLabel('Phone (optional)').fill('+91 98000 00000');
  await page.getByLabel('Address line 1').fill('3 Park Street');
  await page.getByLabel('City').fill('Kolkata');
  await page.getByLabel('Postal code').fill('700016');
  await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click();
  await expect(place).toBeEnabled();
  await place.click();
  await page.getByRole('link', { name: 'View order' }).click();
  await expect(page.getByLabel('Ship to')).toContainText('3 Park Street');
  await expect(page.getByLabel('Ship to')).toContainText('Kolkata');
});

test('13 create a customer on the fly from the order form and use it immediately', async ({ page }) => {
  await page.goto('/create-order');
  await addToCart(page, 'USB-C Charging Cable', 1);
  await page.getByRole('button', { name: '+ New customer' }).click();
  await page.getByLabel('Name').fill('Quick Buyer');
  await page.getByLabel('Email').fill('quick@example.com');
  await page.getByLabel('Phone (optional)').fill('+91 97000 00000');
  await page.getByLabel('Address line 1').fill('9 Lake Road');
  await page.getByLabel('City').fill('Chennai');
  await page.getByLabel('Postal code').fill('600001');
  await page.getByRole('dialog').getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByTestId('customer-summary')).toContainText('Quick Buyer');
  await page.getByRole('button', { name: 'Place Order' }).click();
  await page.getByRole('link', { name: 'View order' }).click();
  await expect(page.getByLabel('Ship to')).toContainText('9 Lake Road');
});

test('14 the product catalogue is paginated (API and both product screens)', async ({ page, request }) => {
  // 14 extra products on top of the seed => more than one page of 12
  const created: string[] = [];
  for (let i = 1; i <= 14; i++) {
    const res = await request.post(`${API}/products`, { data: { sku: `PAGE-${String(i).padStart(2, '0')}`, name: `Paged Item ${i}`, price: '10', stockQuantity: 5 } });
    expect(res.status()).toBe(201);
    created.push((await res.json()).data.id);
  }
  try {
    // API contract
    const first = await (await request.get(`${API}/products?page=1&limit=12`)).json();
    expect(first.data).toHaveLength(12);
    expect(first.pagination).toMatchObject({ page: 1, limit: 12, totalPages: 2 });
    expect(first.pagination.total).toBeGreaterThanOrEqual(14);
    expect((await request.get(`${API}/products?limit=500`)).status()).toBe(400);

    // Products page
    await page.goto('/products');
    await expect(page.getByRole('article')).toHaveCount(12);
    await expect(page.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByText(/Page 2 of 2/)).toBeVisible();
    const onPage2 = await page.getByRole('article').count();
    expect(onPage2).toBeGreaterThan(0);
    expect(onPage2).toBeLessThan(12);
    await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();

    // searching narrows the results and returns to page 1
    await page.getByLabel('Search products').fill('Paged Item 1');
    await expect(page.getByText(/Page 1 of 1/)).toBeVisible();
    await expect(page.getByRole('article').first()).toContainText('Paged Item 1');

    // Create Order page pages too (10 per page)
    await page.goto('/create-order');
    await expect(page.getByRole('article')).toHaveCount(10);
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByText(/Page 2 of/)).toBeVisible();
  } finally {
    for (const id of created) await request.delete(`${API}/products/${id}`); // never ordered => removed
  }
});

/** Same RFC 4180 reading a spreadsheet would do. */
function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (quoted) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\r' && t[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

test('15 export orders as CSV: filter by date and status, and the file downloads to disk', async ({ page, request }) => {
  const readDownload = async (download: import('@playwright/test').Download) => {
    const path = await download.path();
    const { readFile } = await import('node:fs/promises');
    return readFile(path!, 'utf8');
  };
  const apiTotal = async (q: string) => (await (await request.get(`${API}/orders?limit=1${q}`)).json()).pagination.total as number;

  // own data, so this test also passes when run on its own: one shipped and one cancelled order for a dedicated customer
  const buyer = (await (await request.post(`${API}/customers`, { data: { ...BUYER, name: 'Export Buyer', email: `export.${Date.now()}@example.com` } })).json()).data;
  const cable = (await (await request.get(`${API}/products?search=PROD-C`)).json()).data[0];
  const place = async () => (await (await request.post(`${API}/orders`, { data: { customerId: buyer.id, items: [{ productId: cable.id, quantity: 1 }] } })).json()).data.id as string;
  const shippedId = await place();
  for (const next of ['PACKED', 'SHIPPED']) expect((await request.patch(`${API}/orders/${shippedId}/status`, { data: { status: next } })).status()).toBe(200);
  expect((await request.post(`${API}/orders/${await place()}/cancel`)).status()).toBe(200);

  await page.goto('/orders');
  await page.getByRole('button', { name: /Export CSV/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Export orders to CSV' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true');
  await shot(page, '23-export-orders-dialog');

  // 1) status = Shipped (default range: last 30 days). The announced count equals the API, the file equals the count.
  await dialog.getByRole('radio', { name: 'Shipped' }).click();
  const shippedTotal = await apiTotal('&status=SHIPPED');
  expect(shippedTotal).toBeGreaterThan(0);
  await expect(dialog.getByTestId('export-summary')).toContainText(`${shippedTotal} order${shippedTotal === 1 ? '' : 's'} will be exported`);
  const [shipped] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /Download CSV/ }).click()]);
  expect(shipped.suggestedFilename()).toMatch(/^orders_\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}_shipped\.csv$/);
  const shippedText = await readDownload(shipped);
  expect(shippedText.startsWith('﻿')).toBe(true);
  const shippedRows = parseCsv(shippedText);
  expect(shippedRows[0]).toEqual(expect.arrayContaining(['Order Reference', 'Status', 'Customer Name', 'Order Total (INR)', 'Items']));
  expect(shippedRows.length - 1).toBe(shippedTotal);
  const status = shippedRows[0]!.indexOf('Status');
  expect(shippedRows.slice(1).every((r) => r[status] === 'SHIPPED')).toBe(true);
  expect(shippedRows.slice(1).some((r) => r.includes('Export Buyer'))).toBe(true);
  await expect(page.getByRole('dialog')).toHaveCount(0); // closes after a successful download
  await expect(page.getByText(/Downloaded \d+ orders? as CSV/)).toBeVisible();

  // 2) all time + all statuses = every order in the system
  await page.getByRole('button', { name: /Export CSV/ }).click();
  await dialog.getByRole('button', { name: 'All time' }).click();
  await dialog.getByRole('radio', { name: 'All statuses' }).click();
  const everything = await apiTotal('');
  await expect(dialog.getByTestId('export-summary')).toContainText(`${everything} orders will be exported`);
  const [all] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /Download CSV/ }).click()]);
  expect(all.suggestedFilename()).toBe('orders_all-time_all.csv');
  const allRows = parseCsv(await readDownload(all));
  expect(allRows.length - 1).toBe(everything);
  const refs = allRows.slice(1).map((r) => r[0]);
  expect(new Set(refs).size).toBe(refs.length); // no duplicates
  expect(new Set(allRows.slice(1).map((r) => r[status])).size).toBeGreaterThan(1); // several statuses present

  // 3) the dialog explains and blocks an empty or backwards selection
  await page.getByRole('button', { name: /Export CSV/ }).click();
  await dialog.getByLabel('From').fill('2020-01-01');
  await dialog.getByLabel('To').fill('2020-01-02');
  await expect(dialog.getByText('No orders match these filters.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Download CSV/ })).toBeDisabled();
  await dialog.getByLabel('From').fill('2026-12-31');
  await dialog.getByLabel('To').fill('2026-01-01');
  await expect(dialog.getByText('The start date must be on or before the end date.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Download CSV/ })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // 4) the endpoint itself: a direct request returns a CSV attachment, bad input returns a JSON error
  const direct = await request.get(`${API}/orders/export?status=CANCELLED`);
  expect(direct.status()).toBe(200);
  expect(direct.headers()['content-type']).toContain('text/csv');
  expect(direct.headers()['content-disposition']).toContain('attachment');
  expect((await request.get(`${API}/orders/export?from=2026-02-31`)).status()).toBe(400);
});
