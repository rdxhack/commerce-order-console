# Learning Guide — Commerce Order Console

A guided tour of how this project works, where each kind of code lives, and how to build and change it yourself. It is written for a developer who knows basic JavaScript/TypeScript and wants to understand a full-stack app with **React + Express + Prisma + PostgreSQL**.

**Contents**
1. [The big picture](#1-the-big-picture)
2. [Where the code lives](#2-where-the-code-lives)
3. [Run it from scratch](#3-run-it-from-scratch)
4. [Prisma, explained](#4-prisma-explained) — including `export const prisma = new PrismaClient();`
5. [The database schema, line by line](#5-the-database-schema-line-by-line)
6. [Migrations: how the schema changes safely](#6-migrations-how-the-schema-changes-safely)
7. [Seeding the database](#7-seeding-the-database)
8. [Following one request end to end](#8-following-one-request-end-to-end-placing-an-order)
9. [How to add a new feature (worked example)](#9-how-to-add-a-new-feature-worked-example)
10. [How the tests work](#10-how-the-tests-work)
11. [The frontend in 5 minutes](#11-the-frontend-in-5-minutes)
12. [Troubleshooting](#12-troubleshooting)
13. [Glossary and practice exercises](#13-glossary-and-practice-exercises)

---

## 1. The big picture

```
 Browser (React, :5173)
   │  fetch('/api/orders')          Vite dev server proxies /api and /uploads
   ▼
 Express API (:4000)
   routes/  →  validators/  →  services/  →  Prisma Client  →  PostgreSQL (:5433)
   (HTTP)      (Zod checks)    (business      (generated        (tables, locks,
                                rules,          from the          constraints)
                                transactions)   schema)
```

The most important idea: **the server is the source of truth.** The UI hides invalid actions to be friendly, but every rule (enough stock, valid status change, customer required, price calculation) is enforced again on the server, inside a database transaction. If you only remember one thing from this project, remember that.

| Layer | Technology | Job |
|---|---|---|
| Frontend | React, Vite, Tailwind, React Router, TanStack Query | Screens, forms, calling the API |
| API | Node.js, Express 5, TypeScript, Zod | HTTP endpoints, input validation, error format |
| Business logic | `backend/src/services/*` | Rules + transactions (stock, state machine, images) |
| Data access | Prisma ORM | Type-safe queries; migrations |
| Database | PostgreSQL 16 | Durable storage, constraints, row locks |
| Tests | Vitest, Supertest, React Testing Library, Playwright | Prove it works |

---

## 2. Where the code lives

```
commerce-order-console/
├── package.json            ← root: npm workspaces + convenience scripts
├── .env / .env.example     ← DATABASE_URL, TEST_DATABASE_URL, PORT, ...
├── docker-compose.yml      ← PostgreSQL (+ creates the *_test database)
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma   ← THE database model (edit this to change tables)
│   │   ├── migrations/     ← SQL history of every schema change
│   │   └── seed.ts         ← sample products (idempotent)
│   ├── src/
│   │   ├── db.ts           ← the shared PrismaClient   ← you asked about this
│   │   ├── app.ts          ← builds the Express app (CORS, JSON, /uploads, routes, errors)
│   │   ├── server.ts       ← starts listening on PORT; graceful shutdown
│   │   ├── routes/index.ts ← every endpoint: URL + method → service call
│   │   ├── validators/     ← Zod schemas for request bodies/queries/params
│   │   ├── services/       ← business rules and ALL database access
│   │   │   ├── orderService.ts      create order, change status, cancel, list
│   │   │   ├── productService.ts    CRUD, delete-vs-archive, images
│   │   │   ├── customerService.ts   CRUD, delete rules
│   │   │   └── dashboardService.ts  counts + low stock
│   │   ├── middleware/errorHandler.ts  one place that formats every error
│   │   └── utils/          ← state machine, errors, image checks, serializers
│   └── tests/              ← API/integration tests against a real test DB
├── frontend/
│   ├── src/
│   │   ├── main.tsx        ← mounts React, router, React Query, toasts
│   │   ├── App.tsx         ← route table (which URL shows which page)
│   │   ├── pages/          ← one file per screen
│   │   ├── components/     ← reusable pieces (cart, picker, dialogs, ...)
│   │   ├── api/            ← fetch wrapper + one function per endpoint
│   │   ├── hooks/queries.ts← React Query hooks (data fetching + mutations)
│   │   └── types/          ← TypeScript shapes of API data
│   └── tests/              ← component tests
├── e2e/                    ← Playwright browser tests
└── docs/LEARNING_GUIDE.md  ← this file
```

**Rule of thumb for "where do I write this?"**

| I want to… | Edit |
|---|---|
| Add/change a table or column | `backend/prisma/schema.prisma` + a migration |
| Add an endpoint | `routes/index.ts` (+ a service function, + a Zod schema) |
| Add a business rule | the matching file in `services/` |
| Change what the API returns | `utils/serializers.ts` |
| Add a screen | `frontend/src/pages/` + a route in `App.tsx` |
| Call a new endpoint from the UI | `frontend/src/api/index.ts` + a hook in `hooks/queries.ts` |
| Change sample data | `backend/prisma/seed.ts` |

**Why a `services/` layer?** Routes should stay thin (parse input → call a service → send the response). Services hold the rules, so they can be tested and reused without HTTP.

---

## 3. Run it from scratch

Prerequisites: Node.js ≥ 20.12, Docker (or a local PostgreSQL).

```bash
cp .env.example .env              # 1. configuration
docker compose up -d db           # 2. PostgreSQL on port 5433 (also creates the _test DB)
npm install                       # 3. installs backend + frontend (npm workspaces); also runs `prisma generate`
npm run db:migrate                # 4. creates the tables from backend/prisma/migrations
npm run db:seed                   # 5. inserts the 6 sample products
npm run dev                       # 6. API on :4000 and web on :5173
```

Open http://127.0.0.1:5173.

Useful commands:

| Command | What it does |
|---|---|
| `npm run db:status` | Are all migrations applied? |
| `npm run db:studio` | Opens Prisma Studio, a web UI to browse/edit rows |
| `npm test` | Backend + frontend tests (backend uses the `_test` database) |
| `npm run test:e2e` | Browser tests (own servers on :4100/:5174, test database) |
| `npm run typecheck` | TypeScript check for both apps |

The `.env` file lives at the **repository root**. Scripts load it explicitly (`node --env-file=../.env …`), because Prisma by itself only looks for `.env` next to the schema. If you ever see *"Environment variable not found: DATABASE_URL"*, that is the cause.

---

## 4. Prisma, explained

Prisma has three parts that work together:

| Part | File / command | Purpose |
|---|---|---|
| **Schema** | `backend/prisma/schema.prisma` | You describe your tables in a readable language |
| **Client** | `prisma generate` → code in `node_modules/@prisma/client` | Auto-generated, fully typed query functions for *your* models |
| **Migrate** | `prisma migrate dev / deploy` | Turns schema changes into SQL files and applies them |

### What does `export const prisma = new PrismaClient();` mean?

That one line is all of `backend/src/db.ts`:

```ts
import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();
```

Line by line:

1. `import { PrismaClient } from '@prisma/client'` — `@prisma/client` is a package whose contents are **generated from your schema** when you run `prisma generate` (this happens automatically on `npm install` via the `postinstall` script, and after `db:migrate`). Because it is generated, `prisma.product`, `prisma.order`, `prisma.customer` exist and TypeScript knows every field. If you rename a column and regenerate, the compiler shows you every place that breaks.

2. `new PrismaClient()` — creates a client object. On first use it:
   - reads `DATABASE_URL` from the environment (that is the `url = env("DATABASE_URL")` line in `schema.prisma`),
   - opens a **pool of database connections** (a handful of reusable connections, not one per query).

3. `export const prisma` — we create it **once** in this file and import it everywhere (`import { prisma } from '../db.js'`). Node caches modules, so every file gets the *same* instance. This matters: if each request created its own `new PrismaClient()`, you would open a new connection pool each time and quickly exhaust PostgreSQL's connection limit. One shared instance per process is the standard pattern.

4. `server.ts` calls `prisma.$disconnect()` on shutdown (SIGINT/SIGTERM) so connections close cleanly.

**Using it** (always inside `services/`, not in routes):

```ts
// read
const products = await prisma.product.findMany({
  where: { archivedAt: null, name: { contains: 'mouse', mode: 'insensitive' } },
  orderBy: { sku: 'asc' },
  include: { images: true },                 // join the related rows
});

// create
const customer = await prisma.customer.create({ data: { name: 'Asha', email: 'asha@example.com' } });

// update / delete
await prisma.product.update({ where: { id }, data: { stockQuantity: { decrement: 2 } } });
await prisma.product.delete({ where: { id } });

// several statements as one all-or-nothing unit (a transaction)
await prisma.$transaction(async (tx) => {
  // `tx` has the same API as `prisma`; everything succeeds or everything rolls back
});

// raw SQL when Prisma has no equivalent (parameterised: safe from SQL injection)
await tx.$queryRaw`SELECT id FROM products WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
```

> **Never build SQL by joining strings.** The `$queryRaw` tagged template (backticks) sends `${...}` values as parameters. Using `$queryRawUnsafe` with user input would be an injection hole.

**Where is Prisma used in this project?**

| File | Use |
|---|---|
| `src/services/*.ts` | all queries and transactions |
| `prisma/seed.ts` | its own client (a separate process) to insert sample data |
| `tests/*.ts` | the same shared client, pointed at the test database |

**Tests and the client:** `DATABASE_URL` is just an environment variable. Tests set it to `TEST_DATABASE_URL` *before* the client is created, so the same `db.ts` transparently talks to a different database.

---

## 5. The database schema, line by line

Open `backend/prisma/schema.prisma`. The top has two blocks you rarely change:

```prisma
generator client { provider = "prisma-client-js" }       // "generate the JS client"
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")                         // read the connection string from .env
}
```

Then **models** (one per table) and **enums**. A real excerpt, annotated:

```prisma
enum OrderStatus { PLACED PACKED SHIPPED CANCELLED }     // a PostgreSQL enum type

model Product {
  id            String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  sku           String   @unique                          // no two products share a SKU
  name          String
  description   String
  price         Decimal  @db.Decimal(12, 2)               // exact money maths, never Float
  stockQuantity Int      @default(0) @map("stock_quantity")
  archivedAt    DateTime? @map("archived_at")             // ? = nullable (soft delete)
  createdAt     DateTime @default(now()) @map("created_at")
  updatedAt     DateTime @updatedAt @map("updated_at")    // Prisma maintains it
  orderItems    OrderItem[]                                // relation: many order lines
  images        ProductImage[]                             // relation: many images

  @@map("products")                                        // real table name
}
```

How to read the symbols:

| Syntax | Meaning |
|---|---|
| `String`, `Int`, `Decimal`, `DateTime`, `Json` | column types |
| `String?` | nullable column |
| `@id` | primary key |
| `@default(...)` | default value (`now()`, a DB function via `dbgenerated`, a literal) |
| `@unique` / `@@unique([a, b])` | unique constraint (single / combined columns) |
| `@@index([a, b])` | speeds up queries filtering/sorting on those columns |
| `@map("snake_case")` / `@@map("table")` | the SQL name differs from the TypeScript name |
| `@db.Uuid`, `@db.Decimal(12, 2)` | the exact PostgreSQL type |
| `@relation(fields: [orderId], references: [id], onDelete: Cascade)` | foreign key + what happens on delete |

**Why camelCase in code but snake_case in SQL?** TypeScript convention vs. SQL convention. `@map` bridges them: you write `stockQuantity`, PostgreSQL stores `stock_quantity`.

### The tables in this project

| Model → table | Notes |
|---|---|
| `Product` → `products` | price, stock, `archivedAt` (soft delete when the product is in order history) |
| `ProductImage` → `product_images` | file name, `position` (0 = primary); deleted with the product (`Cascade`) |
| `Customer` → `customers` | unique email, phone, structured address |
| `Order` → `orders` | `status` enum, `totalAmount`, `shippingAddress` (JSON **snapshot**), nullable `customerId` |
| `OrderItem` → `order_items` | **snapshots** of product name/SKU/unit price; `@@unique([orderId, productId])` |
| `OrderStatusHistory` → `order_status_history` | one row per status change (audit trail / timeline) |

Relationships: Customer 1—∞ Order 1—∞ OrderItem ∞—1 Product; Order 1—∞ OrderStatusHistory; Product 1—∞ ProductImage.

**Why snapshots?** `OrderItem` copies the product's name and price at purchase time, and `Order.shippingAddress` copies the customer's address. Editing a product's price or a customer's address later must not rewrite history.

### Things the Prisma schema *can't* express (done in migration SQL)

| Feature | Where | Why it matters |
|---|---|---|
| `CHECK (stock_quantity >= 0)` and similar | migration SQL | The database itself refuses negative stock, even if app code has a bug |
| `CREATE SEQUENCE order_reference_sequence` | migration SQL | Collision-safe order numbers (`ORD-000001`) across any number of servers |
| `SELECT … FOR UPDATE` row locks | `$queryRaw` in services | Stops two simultaneous orders from overselling |

---

## 6. Migrations: how the schema changes safely

A **migration** is a SQL file describing one schema change. They are applied in order, and PostgreSQL remembers which ran (table `_prisma_migrations`). The folder is your schema's version history, like git for tables:

```
backend/prisma/migrations/
├── 20261126000000_init/                                   creates all original tables, CHECKs, sequence
├── 20261127000000_products_archive_and_customers/         adds archived_at, customers, orders.customer_id
├── 20261128000000_product_images_customer_address/        adds product_images, structured address, shipping snapshot
└── migration_lock.toml                                    "this project uses postgresql"
```

### Two commands you need

| Command | When | What it does |
|---|---|---|
| `npm run db:migrate` (`prisma migrate dev`) | **Development**, after editing `schema.prisma` | Compares the schema to the database, writes a new migration SQL file, applies it, regenerates the client. May ask for a migration name. |
| `npm run db:deploy --workspace backend` (`prisma migrate deploy`) | **Tests / CI / production** | Only applies existing migration files. Never creates new ones, never asks questions, never resets. |

Fresh machine? Just run `npm run db:migrate` (or `db:deploy`): it applies all three migrations in order and you get the full schema.

### Workflow: changing the schema

1. **Edit `backend/prisma/schema.prisma`** (e.g. add `notes String?` to `Order`).
2. **Create the migration:**
   ```bash
   npm run db:migrate -w backend -- --name add_order_notes
   ```
   Prisma writes `migrations/<timestamp>_add_order_notes/migration.sql`, runs it on your dev database, and regenerates the client.
3. **Read the generated SQL.** Always. It is just a few lines (`ALTER TABLE "orders" ADD COLUMN "notes" TEXT;`).
4. **Use the new field** in services/validators/serializers and the frontend (see [section 9](#9-how-to-add-a-new-feature-worked-example)).
5. **Commit** the schema change *and* the new migration folder together.

### When you need hand-written SQL (CHECK constraints, sequences, data copying)

```bash
npm run db:migrate -w backend -- --create-only --name add_stock_check
```
`--create-only` writes the migration file **without applying it**. Open it, add your SQL (for example `ALTER TABLE "products" ADD CONSTRAINT … CHECK (…);`), then run `npm run db:migrate` again to apply. The third migration in this repo shows a data-preserving change: it adds the new address columns, copies `address` into `address_line1`, and only then drops the old column.

### Golden rules

- **Never edit a migration that has already been applied** (anywhere). Prisma stores a checksum; changing it triggers "migration was modified" errors. Make a *new* migration instead.
- **`prisma migrate reset` deletes all data** in the database (dev only, never run it on data you care about). It drops everything, re-applies all migrations, and re-runs the seed.
- **Keep the schema file and the migrations in sync.** If you add a column in SQL but not in `schema.prisma` (or vice versa), Prisma sees *drift* and `migrate dev` tries to "fix" it by generating another migration. Check for drift any time with:
  ```bash
  cd backend
  node --env-file=../.env ../node_modules/prisma/build/index.js migrate diff \
    --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code
  # prints "No difference detected." when everything matches
  ```
- Adding a **non-nullable column to a table that already has rows** needs a default (or a nullable column + backfill + later tighten). Otherwise PostgreSQL rejects the migration.

---

## 7. Seeding the database

*Seeding* = inserting starter data so the app is usable straight away. Here that is the 6-product catalogue from the task (including one out-of-stock item).

**Where:** `backend/prisma/seed.ts`. **Run:** `npm run db:seed`.

```ts
export const SEED_PRODUCTS = [
  { sku: 'PROD-A', name: 'Wireless Mouse', price: '799.00', stockQuantity: 5, description: '…' },
  { sku: 'PROD-B', name: 'Mechanical Keyboard', price: '2499.00', stockQuantity: 0, description: '…' },
  // …PROD-C to PROD-F
];

export async function seedCatalogue(client = prisma) {
  for (const product of SEED_PRODUCTS) {
    await client.product.upsert({ where: { sku: product.sku }, update: {}, create: product });
  }
}
```

The important detail is **`upsert` with an empty `update: {}`**:

- If the SKU doesn't exist → it is **created**.
- If it exists → **nothing changes** (`update` is empty).

That makes the seed **idempotent**: you can run it as many times as you like and it never resets live stock or prices. This is what the task means by "orders and stock must survive an app restart / seed scripts must not reset existing data". Contrast with `deleteMany()` + `createMany()`, which would wipe your data every run.

**Seeding is separate from migrating.** Migrations create the *structure* (empty tables); the seed adds *rows*. Run migrate first, seed second.

**Add your own sample product:** add an object to `SEED_PRODUCTS` (with a new unique `sku`) and run `npm run db:seed`. Existing products are untouched; only the new one appears.

**Check what is in the database:**
```bash
npm run db:studio                                   # browser UI
docker compose exec db psql -U postgres -d commerce_orders \
  -c "select sku, name, price, stock_quantity from products order by sku;"
```

**Seeding in tests:** every backend test starts with `resetDb()` (in `backend/tests/helpers.ts`): truncate all tables in the *test* database, restart the order-number sequence, call `seedCatalogue()`. It refuses to run unless the database name ends in `_test`, so tests can never wipe your dev data.

---

## 8. Following one request end to end: placing an order

Clicking **Place Order** triggers this chain. Reading the files in this order is the best way to learn the codebase.

1. **UI** — `frontend/src/pages/CreateOrder.tsx` calls `create.mutate({ items, customerId })`.
2. **Hook** — `hooks/queries.ts → useCreateOrder` runs `api.createOrder(...)` and, when done, refreshes products/orders/dashboard.
3. **API client** — `api/index.ts` sends `POST /api/orders` with JSON (`api/client.ts` unwraps `{success, data}` or throws an `ApiError`).
4. **Route** — `backend/src/routes/index.ts`: `createOrderSchema.parse(req.body)` then `orders.createOrder(input)`.
5. **Validator** — `validators/schemas.ts → createOrderSchema` (Zod): customer must be a UUID, items non-empty, quantities positive integers. Anything else in the body (like a client-sent price) is ignored.
6. **Service** — `services/orderService.ts → createOrder`. Inside **one transaction**:
   1. merge duplicate product lines;
   2. `SELECT … FROM products WHERE id = ANY(...) ORDER BY id FOR UPDATE` — **lock** those product rows, always in id order (so two orders can never deadlock);
   3. reject unknown/archived products (404);
   4. load the customer; reject if missing shipping details (400) and take an address **snapshot**;
   5. check stock for **every** line; if any is short, throw — the whole transaction rolls back and nothing was written;
   6. compute the total from the **database** prices with `Decimal` maths;
   7. `nextval('order_reference_sequence')` → `ORD-000001`;
   8. insert the order, items and first history row; decrement stock;
   9. commit.
7. **Errors** — anything thrown is turned into `{ success:false, error:{ code, message, details } }` by `middleware/errorHandler.ts`.
8. **Response** — `utils/serializers.ts` shapes the order (money as strings like `"2795.00"`); `201 Created`.
9. **UI** — success banner, cart cleared, queries refreshed; on `INSUFFICIENT_STOCK` the page lists which products are short.

**Why the row lock matters.** Two staff each order 4 and 3 units of a product with 5 in stock. The first transaction locks the row; the second *waits* at step 2. When the first commits (stock 1), the second wakes up, reads the new value, sees 1 < 3, and fails cleanly. Without the lock both would read "5" and both succeed.

**Cancelling** (`changeStatus`) uses the same idea: lock the *order* row, re-read its status inside the transaction, and restore stock only if *this* request performed the change to `CANCELLED`. A second or simultaneous cancel sees `CANCELLED` and does nothing, which gives "restore exactly once".

**The state machine** is a single object in `utils/orderStatus.ts`:

```ts
PLACED:    ['PACKED', 'CANCELLED'],
PACKED:    ['SHIPPED', 'CANCELLED'],
SHIPPED:   [],
CANCELLED: [],
```
The API also returns `allowedTransitions` for each order, so the UI shows exactly the buttons the server would accept and never needs its own copy of the rules.

---

## 9. How to add a new feature (worked example)

**Goal:** add an optional *internal note* to each order (e.g. "customer asked for gift wrap"). Walk through every layer in order.

### Backend

1. **Schema** — `backend/prisma/schema.prisma`, in `model Order`:
   ```prisma
   notes String? @db.VarChar(500)
   ```
2. **Migration** — `npm run db:migrate -w backend -- --name add_order_notes`; read the generated `ALTER TABLE` SQL.
3. **Validator** — `validators/schemas.ts`, in `createOrderSchema`:
   ```ts
   notes: z.string().trim().max(500).optional(),
   ```
4. **Service** — `services/orderService.ts`, in the `tx.order.create({ data: { … } })` call add `notes: input.notes ?? null`.
5. **Serializer** — `utils/serializers.ts`, in `toOrderDetailDto` add `notes: o.notes`.

### Frontend

6. **Type** — `frontend/src/types/index.ts`: add `notes: string | null` to `OrderDetail`.
7. **API** — `frontend/src/api/index.ts`: send `notes` in `createOrder`.
8. **UI** — add a `<textarea>` in `pages/CreateOrder.tsx`; show the note in `pages/OrderDetails.tsx`.

### Tests (never skip)

9. **Backend** — in `backend/tests/orders.test.ts` add a test: create an order with `notes`, read it back, and check a 501-character note gives `400`.
10. Run `npm run typecheck && npm test`. TypeScript will point at anything you forgot, because the generated Prisma types changed.

**The pattern is always the same:** schema → migration → validator → service → serializer → frontend type → api → UI → test.

### Adding a whole new entity (e.g. `Category`)

Add a `model Category` (and `categoryId` on `Product` with `@relation`), create the migration, then follow the `customerService.ts` + `routes/index.ts` + `pages/Customers.tsx` files as a template — customers are the smallest complete example of list/search/create/edit/delete.

---

## 10. How the tests work

| Kind | Tool | Where | Database |
|---|---|---|---|
| API/integration | Vitest + Supertest | `backend/tests` | real PostgreSQL `commerce_orders_test` |
| Component | Vitest + React Testing Library | `frontend/tests` | none (API mocked) |
| End-to-end | Playwright | `e2e/` | `commerce_orders_test`, own servers on :4100/:5174 |

Key ideas:

- **Test database safety:** `backend/tests/globalSetup.ts`, `helpers.ts` and `e2e/global-setup.ts` all refuse to run unless the DB name ends with `_test`.
- **Real database on purpose:** transactions, row locks and constraints are the point of this project, so mocks would prove nothing. `backend/tests/orders.test.ts` includes concurrency tests (20 parallel buyers vs. 5 units of stock; 8 simultaneous cancels).
- **Supertest** calls the Express `app` in-process (`api().post('/api/orders').send({...})`), no server port needed.
- **Prove a test can fail:** temporarily remove `FOR UPDATE` from the locking query and re-run — the concurrency tests fail. That is how you know they test something real.
- **Uploads in tests** go to a temporary folder (`UPLOAD_DIR` is set by `vitest.config.ts` / `playwright.config.ts`), never `backend/uploads`.
- **Screenshots** are opt-in: `npm run test:e2e:screenshots`.

---

## 11. The frontend in 5 minutes

- **Routing** — `App.tsx` maps URLs to pages (`/orders/:id` → `OrderDetails`). `Layout.tsx` is the sidebar shell.
- **Server data** — **TanStack Query** (`hooks/queries.ts`). `useQuery` fetches and caches (`useOrders`, `useProducts`); `useMutation` changes data. After any change we **invalidate** the related queries so every screen refetches and stays consistent. We never show success before the server confirms.
- **Cart** — `hooks/useCart.ts`, plain React state. Totals shown in the UI use integer paise for display only; the **server recomputes** the real total.
- **Forms** — plain controlled inputs with small validators for friendly messages; the server is still the authority, and its errors (duplicate SKU, duplicate email) are shown on the relevant field.
- **API errors** — `api/client.ts` throws `ApiError` (with `code`, `message`, `details`); pages translate those into alerts and toasts.
- **Styling** — Tailwind utility classes; shared button/card/input classes live in `styles.css`.
- **Accessibility** — labelled inputs, `role="alertdialog"` confirmations, an ARIA combobox for the customer picker, keyboard support.

---

## 12. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Environment variable not found: DATABASE_URL` | `.env` must be at the repo root and be loaded; use the `npm run db:*` scripts (they pass `--env-file=../.env`) |
| `npm run db:migrate` seems to hang | Prisma is asking for a migration name or a reset confirmation. Run with `-- --name my_change` in a real terminal; if it reports **drift**, schema and migrations disagree (see section 6) |
| `P1001: Can't reach database server` | Postgres isn't running: `docker compose up -d db`; check the port (5433) in `.env` |
| `Port 4000 is already in use` / UI says "Unexpected server response" | An old server is still running. Find it: `lsof -nP -iTCP:4000 -sTCP:LISTEN`, then stop it |
| `Refusing to run tests against non-test database` | `TEST_DATABASE_URL` must point at a database whose name ends with `_test` |
| `P2002 Unique constraint failed` | Duplicate SKU/email. The API turns it into a 409 with a clear code |
| TypeScript errors after a schema change | Run `npm run db:generate -w backend` to regenerate the client |
| Images don't show after upload | Ensure the API is running and `/uploads` is proxied (Vite config) |
| Images look cropped or blurry | Cards crop to 4:3 and the product page letterboxes; upload 4:3 images of at least 600 × 450 px (best 1200 × 900). Sizes are served by `GET /uploads/<file>?w=` (160, 320, 640, 1280) |
| `Insufficient stock` when ordering | Working as intended — check the product's stock on the Products page |

---

## 13. Glossary and practice exercises

**Glossary**

- **ORM** — maps database tables to objects/functions (Prisma).
- **Migration** — a versioned SQL change to the schema.
- **Seed** — starter rows inserted after migrating.
- **Transaction** — a group of statements that all succeed or all roll back.
- **Row lock (`FOR UPDATE`)** — other transactions wait until you commit before touching that row.
- **Idempotent** — running it twice has the same effect as once (the seed, repeat cancel).
- **Snapshot** — copying data (price, address) onto an order so later edits don't rewrite history.
- **Soft delete (archive)** — mark a row hidden instead of deleting it (products that appear in orders).
- **DTO / serializer** — the shape sent to the client, decoupled from the table shape.
- **Drift** — the live database no longer matches the migration history.

**Practice exercises** (in rough order of difficulty)

1. Add a 7th product to `SEED_PRODUCTS`, run `npm run db:seed`, and confirm the other products' stock didn't change.
2. Open `npm run db:studio`, place an order in the UI, and find its rows in `orders`, `order_items` and `order_status_history`.
3. Implement the *order notes* feature from section 9, including a test.
4. Add a `phone`-based search to the Orders page by extending `listOrders` in `orderService.ts`.
5. Add a `Category` model, link products to it, and show the category on the product card.
6. Make a **new migration by hand** (`--create-only`) that adds `CHECK (price <= 1000000)` to `products`, then write a test that proves the database rejects a bigger price.
7. In `orderService.createOrder`, temporarily remove `ORDER BY id` from the lock query and try to provoke a deadlock with the opposite-order test; then restore it and explain why it fixes it.
