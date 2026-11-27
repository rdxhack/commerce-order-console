# Commerce Order Console

Browser-based order management for store operations teams, replacing spreadsheet tracking: product catalogue management (add/edit/delete, product detail pages, multi-image galleries) with live stock, customer profiles with structured shipping addresses, multi-item order creation (optionally for a customer), searchable/filterable orders, a strict fulfilment state machine, and cancellation that restores stock exactly once. All inventory rules are enforced by the backend inside PostgreSQL transactions.

> **New to the codebase?** Read [docs/LEARNING_GUIDE.md](docs/LEARNING_GUIDE.md): how it fits together, Prisma and `new PrismaClient()` explained, the schema, migrations, seeding, a request walkthrough, and how to add features.

## Screenshots

Real captures of the running app (taken by the Playwright E2E suite).

| | |
|---|---|
| **Dashboard** — live counts by status, recent orders, low-stock products<br>![Dashboard](docs/images/dashboard.png) | **Create order** — catalogue with stock, cart with server-verified total, required customer with shipping details<br>![Create order](docs/images/create-order.png) |
| **Insufficient stock** — the whole order is rejected, the product is named, and nothing changes<br>![Insufficient stock](docs/images/insufficient-stock.png) | **Orders** — search by reference combined with a status filter, paginated<br>![Orders](docs/images/orders-search-filter.png) |
| **Order details** — price snapshots, ship-to address, timeline, and only the actions the server allows<br>![Order details](docs/images/order-details.png) | **Product gallery** — multiple images, primary image, price and stock<br>![Product gallery](docs/images/product-gallery.png) |
| **Export orders** — date range presets, status filter, live count, one-click CSV download<br>![Export orders](docs/images/export-orders.png) | **Customer picker** — searchable, keyboard accessible; flags customers missing shipping details<br>![Customer picker](docs/images/customer-picker.png) |

The product "photos" are plain coloured test images generated during the test run. To regenerate every screen yourself: `npm run test:e2e:screenshots` (writes to the git-ignored `screenshots/`).

## Tech stack
- **Frontend:** React 18, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query, react-hot-toast, lucide-react
- **Backend:** Node.js, Express 5, TypeScript, Zod, Prisma
- **Database:** PostgreSQL 16 (migrations, CHECK constraints, row-level locks)
- **Tests:** Vitest + Supertest (API/integration), React Testing Library (UI), Playwright (E2E)

## Prerequisites
Node.js ≥ 20.12, npm ≥ 10, and either Docker (recommended) or a local PostgreSQL 14+.

## Quick start
```bash
cp .env.example .env            # edit if your Postgres differs
docker compose up -d db         # Postgres on host port 5433; creates dev DB + "_test" DB
npm install
npm run db:migrate              # prisma migrate dev (applies migrations)
npm run db:seed                 # idempotent catalogue seed
npm run dev                     # API on :4000, web on :5173
```
Open http://127.0.0.1:5173. Without Docker, create two databases yourself (`commerce_orders`, `commerce_orders_test`) and point `DATABASE_URL` / `TEST_DATABASE_URL` at them.

Verify seed data: `docker compose exec db psql -U postgres -d commerce_orders -c "select sku,name,price,stock_quantity from products order by sku;"`

The seed only inserts missing SKUs (`upsert` with an empty `update`), so re-running it never resets stock or prices — data persists across restarts.

### Environment variables (`.env.example`)
| Var | Purpose |
|---|---|
| `DATABASE_URL` | Dev database |
| `TEST_DATABASE_URL` | Test/E2E database. Name **must** end in `_test`; test tooling refuses anything else |
| `PORT` | API port (default 4000) |
| `CORS_ORIGIN` | Allowed web origin(s), comma-separated |
| `VITE_API_PROXY_TARGET` | Where the Vite dev server proxies `/api` |

## Tests
```bash
npm run test:backend    # 143 API/integration tests (real Postgres, incl. concurrency, rollback, image uploads)
npm run test:frontend   # 85 component tests
npm run test:e2e        # Playwright; first run: npx playwright install chromium
npm run typecheck       # backend + frontend
npm run db:status       # are all migrations applied?
npm run db:studio       # browse the database in Prisma Studio
```
Backend tests and E2E use `TEST_DATABASE_URL` only. E2E starts its own API (:4100) and web (:5174) servers, so it does not collide with `npm run dev` and never touches dev data. Screenshots are opt-in: `npm run test:e2e:screenshots` writes them to `screenshots/` (git-ignored); normal runs write nothing.

## API
All responses: `{ "success": true, "data": ..., [pagination|changed] }` or `{ "success": false, "error": { "code", "message", "details?" } }`. Money is a decimal string (`"2795.00"`).

| Method & path | Notes |
|---|---|
| `GET /api/products?search=&page=&limit=` | Paginated like orders and customers (`page` ≥ 1, default 1; `limit` 1–100, default 12; response includes `pagination: {page, limit, total, totalPages}`). Name/SKU search, case-insensitive, applied before paging; ordered by SKU; archived products excluded. Includes `stockStatus` (`OUT_OF_STOCK` =0, `LOW_STOCK` 1–5, `IN_STOCK` >5) |
| `GET /api/products/:id` | 404 `PRODUCT_NOT_FOUND`; 400 for malformed UUID |
| `POST /api/products` | Body `{ sku, name, description?, price, stockQuantity }` → **201**. SKU unique (409 `SKU_ALREADY_EXISTS`); price ≥ 0 with ≤ 2 decimals; stock whole number ≥ 0 |
| `PATCH /api/products/:id` | Any subset of the fields above. `stockQuantity` is an absolute manual adjustment. Existing orders keep their price snapshots |
| `POST /api/products/:id/images` | `multipart/form-data`, field `images` (1–5 files per request). JPEG/PNG/WebP/GIF, ≤ 5 MB each, max 8 per product → **201** with the updated product (`images[]`: `id, url, position`; `imageUrl`: primary or null). All-or-nothing: one bad file stores nothing. Errors: `INVALID_IMAGE` 400, `IMAGE_LIMIT_EXCEEDED` 409 |
| `POST /api/products/:id/images/:imageId/primary` | Moves the image to the front (position 0 = primary / catalogue thumbnail) |
| `DELETE /api/products/:id/images/:imageId` | Removes the row and the file |
| `GET /uploads/<file>` | Serves the stored original (`X-Content-Type-Options: nosniff`, long-lived cache; unique UUID names) |
| `GET /uploads/<file>?w=160\|320\|640\|1280` | The image **resized to that width** (aspect ratio kept, never enlarged) as WebP, EXIF rotation applied and **metadata (e.g. GPS) stripped**. Generated on first request and cached. Other widths → 400. Animated GIFs are served unchanged |
| `DELETE /api/products/:id` | Never-ordered → removed (`result: "DELETED"`, SKU freed). Has order history → archived (`result: "ARCHIVED"`): hidden from catalogue/search/dashboard and rejected for new orders (404), but old orders and stock restoration on cancel keep working |
| `GET /api/customers?search=&page=&limit=` | Search name/email/phone; each row has `orderCount` |
| `GET /api/customers/:id` | Profile (every customer DTO includes `missingShippingFields`: empty = ready to ship to) + `orderCount` + `totalSpent` (excludes cancelled orders). 404 `CUSTOMER_NOT_FOUND` |
| `POST /api/customers` | Body `{ name, email, phone?, addressLine1?, addressLine2?, city?, state?, postalCode?, country? }` → **201**. Email is lower-cased and unique (409 `CUSTOMER_EMAIL_EXISTS`); blank optional fields are stored as null |
| `PATCH /api/customers/:id` | Any subset of the fields above |
| `DELETE /api/customers/:id` | 409 `CUSTOMER_HAS_ORDERS` if the customer has orders |
| `POST /api/orders` | Body `{ customerId, items:[{productId, quantity}] }` → **201**. **`customerId` is required** (400 `VALIDATION_ERROR` if missing). The customer must have phone, address line 1, city and postal code on file, otherwise 400 `CUSTOMER_DETAILS_INCOMPLETE` (`details.missing` lists the fields). Any client price/total is ignored. Unknown customer → 404. Nothing is written on any failure. The customer's name/phone/address is **snapshotted** onto the order as `shippingAddress` |
| `GET /api/orders/export?status=&from=&to=` | **CSV download** of matching orders (`Content-Disposition: attachment`, UTF-8 with BOM so Excel shows ₹/accents correctly, CRLF line endings, `X-Total-Count` header). `status`: `ALL` (default) or one status. `from`/`to`: creation-time bounds, **inclusive**, either `YYYY-MM-DD` (whole UTC day) or an ISO date-time with offset (the UI sends the user's local day boundaries). One row per order, oldest first: reference, status, created (UTC), customer name/email/phone, units, total, items (`2 x Wireless Mouse (PROD-A); …`), ship-to, packed/shipped/cancelled timestamps. Streamed in batches of 500; refuses more than 100,000 rows (`EXPORT_TOO_LARGE`, 400). Bad dates or `from` after `to` → 400 JSON. The Orders list accepts the same `from`/`to`, so the count shown before downloading always equals the file |
| `GET /api/orders?search=&status=&page=&limit=` | Newest first; `search` = partial, case-insensitive reference **or customer name**; `status` = `ALL\|PLACED\|PACKED\|SHIPPED\|CANCELLED`; `customerId` filters to one customer; `limit` ≤ 100 |
| `GET /api/orders/:id` | Items (price snapshots), history, `allowedTransitions` |
| `PATCH /api/orders/:id/status` | Body `{ status }` |
| `POST /api/orders/:id/cancel` | Same code path as `status: CANCELLED` |
| `GET /api/dashboard/summary` | Counts by status, recent orders, low-stock products |

**Error codes:** `CUSTOMER_DETAILS_INCOMPLETE` 400 · `SKU_ALREADY_EXISTS`/`CUSTOMER_EMAIL_EXISTS`/`CUSTOMER_HAS_ORDERS` 409 · `CUSTOMER_NOT_FOUND` 404 · `VALIDATION_ERROR` 400 · `INVALID_JSON` 400 · `NOT_FOUND`/`PRODUCT_NOT_FOUND`/`ORDER_NOT_FOUND` 404 · `INSUFFICIENT_STOCK` 409 (`details`: `sku, requested, available, items[]` listing every short product) · `INVALID_STATUS_TRANSITION` 409 · `ORDER_NOT_CANCELLABLE` 409 (shipped) · `INTERNAL_ERROR` 500 (generic message; details only in server logs).

**Documented no-op:** repeating the current status (including cancelling an already-cancelled order) returns **200** with `"changed": false` and causes no stock or history change.

## Product images

**Best upload size:** 4:3 landscape, **1200 × 900 px** (at least 600 × 450 px), JPEG/PNG/WebP, up to 5 MB. The upload form shows this and gives non-blocking advice for small or oddly shaped files.

**How images are displayed:** every block uses a fixed shape and asks the server for the size it really needs, so large originals are never downloaded into small slots:

| Block | Shape | Size requested | Fit |
|---|---|---|---|
| Catalogue card | 4:3 box | 640 px (srcset 320 / 640 / 1280) | centre-cropped for a uniform grid |
| Product page main image | 4:3 box | 1280 px (srcset 640 / 1280) | whole image visible (letterboxed), never cropped |
| Gallery thumbnails / cart / edit form | square (64 / 40 / 80 px) | 160 px (srcset 160 / 320) | cropped square |

Resizing is done by the API with `sharp` on first request (`GET /uploads/<file>?w=…`) and cached under `<UPLOAD_DIR>/.cache`; deleting an image removes its cached sizes too. Because variants are derived on demand, images uploaded earlier work without any migration.
Files are stored on local disk in `UPLOAD_DIR` (default `backend/uploads`, git-ignored) and referenced from `product_images`; the API serves them under `/uploads`. Uploads are held in memory, validated by **magic bytes** (the client-supplied type/filename is never trusted; SVG is rejected because it can carry scripts), and only then written under a random UUID name. The product row is locked while positions are assigned, so concurrent uploads can't exceed the 8-image limit, and files written before a failure are removed. Hard-deleting a never-ordered product removes its files; archiving keeps them. Back up the upload folder together with the database. For multi-server deployments you would swap this for object storage (S3/GCS) behind the same service functions.

## Architecture
`routes/` (HTTP + Zod parsing) → `services/` (business rules, all DB access, transactions) → Prisma/PostgreSQL. `utils/orderStatus.ts` is the single definition of the state machine; the API returns `allowedTransitions` so the UI never duplicates the rules. The frontend talks only to `/api` (TanStack Query for fetching; every mutation invalidates products/orders/order/dashboard, including on failure, so stale views self-correct). The UI never shows success before the server confirms.

Tables: `products` (`archived_at` for soft delete), `product_images` (file name, position; cascade-deleted with the product), `customers` (structured address), `orders` (nullable `customer_id`, RESTRICT FK — pre-existing and walk-in orders have none), `order_items` (name/SKU/unit price snapshot, `UNIQUE(order_id, product_id)`), `order_status_history`, plus the `order_reference_sequence` Postgres sequence. DB constraints: stock ≥ 0, price ≥ 0, quantity > 0, unique SKU/reference, foreign keys.

## Inventory consistency
- **Create:** one transaction → `SELECT … FOR UPDATE` on all requested products **ordered by id** (deterministic order ⇒ no deadlocks between multi-item orders) → check every line → if any is short, throw (rollback; nothing written) → insert order, items, history → decrement stock. Prices and totals come from the locked rows using `Prisma.Decimal`.
- **Concurrency:** competing orders queue on the row lock; the second one re-reads post-commit stock and is rejected with `INSUFFICIENT_STOCK`. The `CHECK (stock_quantity >= 0)` constraint is a last-resort backstop.
- **Cancel / status change:** the order row is locked `FOR UPDATE` and its persisted status re-read in the transaction. Only the request that performs the PLACED/PACKED → CANCELLED transition restores stock; every later or concurrent request sees `CANCELLED` and is a no-op.
- **References:** `nextval('order_reference_sequence')` → `ORD-000001`. Collision-safe across processes; a rolled-back order can leave a gap in numbering.

## State machine
| From | Allowed |
|---|---|
| PLACED | PACKED, CANCELLED |
| PACKED | SHIPPED, CANCELLED |
| SHIPPED, CANCELLED | none (terminal) |

Everything else is `409` (e.g. PLACED→SHIPPED, SHIPPED→CANCELLED, anything out of CANCELLED).

## Acceptance scenarios → tests
| Scenario | Verified by |
|---|---|
| 1 Successful placement | `backend/tests/orders.test.ts` "Scenario 1…"; E2E 02 |
| 2 Multi-item failure | "Scenario 2 / UC-08…" (stock + zero rows in orders/items/history); frontend insufficient-stock test |
| 3 Fulfilment | "Scenario 3…"; E2E 02 |
| 4 Invalid transition | "Scenario 4…"; E2E 03 |
| 5/6 Cancel placed/packed | "Scenario 5", "Scenario 6"; E2E 04 |
| 7 Repeated cancel | "Scenario 7…" and "concurrent cancellations restore stock exactly once" |
| 8 Cancel shipped | "Scenario 8…"; E2E 03 |
| 9 Concurrent placement | "Scenario 9 / UC-10…", 20-buyer oversell test, deadlock test |
| 10 Restart | "persistence (Scenario 10)" — new Prisma client + new app instance over the same DB, re-seed leaves data intact |

I verified the concurrency tests are meaningful: removing the `FOR UPDATE` clauses makes 5 of them fail.

## Trade-offs / assumptions
- No authentication, payments or deployment (out of scope). Single-currency (INR).
- Order search covers the reference and customer name; product search covers name and SKU.
- Every order requires a customer with shipping details (orders created before this rule keep no customer and display as such). The Create Order customer picker is a themed, keyboard-accessible, search-as-you-type listbox backed by the customers API (no native `<select>`, so it scales past any fixed list size).
- Customers are managed records (no login). There is no authentication/user-account system: anyone who can reach the app can manage data. Deleting a customer with orders is refused rather than anonymising their orders.
- Orders snapshot product name/price **and** the customer's shipping address at placement; the customer name/email in the order header is the current record. Stock edits on a product are absolute overrides, serialised with orders by Postgres row locks.
- A single `services/` layer owns Prisma access instead of a separate repositories folder; the app is small enough that an extra layer would be indirection only.
- The frontend cart is a plain controlled state (no form library); the server is the validation authority, the client checks are UX only.
- Stock shown in the cart/catalogue can be stale; the server re-validates and the UI refreshes and explains any rejection.
- Reference numbers may have gaps (sequence semantics).
- CSV export: times are UTC; cells that start with `= + - @` (or tab/CR) get a leading apostrophe so spreadsheets can't run them as formulas (this also shows a `'` before phone numbers that start with `+`). Orders created before customers were required export with blank customer columns. A hard cap of 100,000 rows keeps one export from loading the database; use a narrower range for more.
- Local-disk image storage with on-demand resizing (no CDN): fine for a single-server store console. The first request for each size pays the resize cost; the original is always kept as uploaded (including its metadata) and is served only if you request it without `?w=`.
- Prisma emits a `package.json#prisma` deprecation warning (Prisma 7 migration to `prisma.config.ts` is future work).
