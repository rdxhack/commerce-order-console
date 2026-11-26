# Walkthrough

A step-by-step tour of the console, in the order the use case describes. Every step below is exercised by the automated tests (backend integration tests and Playwright E2E, which drive the real app against a real PostgreSQL test database).

To capture screenshots of these screens yourself: `npm run test:e2e:screenshots` (writes PNGs to `screenshots/`, git-ignored). The product "photos" in those images are simple coloured test files rendered by the browser during the run.

Start the app: `npm run dev`, then open http://127.0.0.1:5173.

## Core use case

| # | Step | What you should see |
|---|---|---|
| 0 | **Dashboard** | Counts by status (placed / packed / shipped / cancelled), recent orders, low-stock products. All derived from live data. |
| 1 | **Products** | Catalogue with stock levels. Wireless Mouse 5 → *Low stock*; Mechanical Keyboard 0 → *Out of stock* (its Add button is disabled on Create Order). |
| 2 | **Create Order → build a cart** | Add 2 × Wireless Mouse (₹799) and 3 × USB-C Cable (₹399): total **₹2,795.00**. Place Order stays disabled until a customer is chosen. |
| 3 | **Place the order** | Pick a customer (with shipping details), click Place Order: an `ORD-…` reference appears with a link to the order. |
| 4 | **Inventory updated** | Mouse 5 → 3, Cable 20 → 17 on the Products page. |
| 5 | **Orders → search and filter** | Search by reference (case-insensitive, partial) and combine with the status filter; an empty state appears when nothing matches. |
| 6 | **Order details** | Items, quantities, price snapshots, grand total, ship-to address, timeline. Only *Mark as Packed* and *Cancel Order* are offered (no Ship from Placed). |
| 7 | **Mark as Packed** | Status → Packed; *Mark as Shipped* and *Cancel Order* are offered. Stock unchanged. |
| 8 | **Mark as Shipped** | Status → Shipped, terminal: no actions. The timeline shows each transition. |
| 9 | **Cancel an order** | A confirmation dialog appears first. |
| 10 | **Cancelled** | Status → Cancelled; no further actions. |
| 11 | **Stock restored** | Stock returns to the pre-order level, exactly once. |
| 12 | **Insufficient stock** | With two browsers holding the same stale cart, the second Place Order is rejected: the message names the product and shows requested vs available, nothing is ordered, and the catalogue refreshes. |

### 13 — Rejected invalid transition
The UI never offers PLACED → SHIPPED, so this is exercised directly against the API (E2E test 03 and backend "Scenario 4"):

```
PATCH /api/orders/:id/status  {"status":"SHIPPED"}   (order is PLACED)
→ 409 {"success":false,"error":{"code":"INVALID_STATUS_TRANSITION","message":"Cannot change order status from PLACED to SHIPPED","details":{"from":"PLACED","to":"SHIPPED"}}}
```
Status stays `PLACED` and no history row is added.

## Product and customer management

| Step | What you should see |
|---|---|
| **Add product** | Inline validation (SKU, name, price ≤ 2 decimals, stock ≥ 0); the server rejects a duplicate SKU on the SKU field. Images can be chosen here (JPEG/PNG/WebP/GIF, ≤ 5 MB, non-images rejected with a clear message). |
| **Product page** (click a product) | Image gallery with primary image, price, stock, description, dates; add, delete or re-order images. |
| **Edit product** | Edit details **and** images in one form: choose the primary, mark images for removal (with undo), add new ones. Everything is applied on *Save changes*; Cancel sends nothing. |
| **Delete product** | Confirmation. Never-ordered products are removed with their images; products in past orders are archived (hidden, kept in history). |
| **Customers** | Search, add, edit, delete. Structured shipping address (lines, city, state, postal code, country) and phone; emails are normalised to lower case and unique. Customers with orders cannot be deleted. |
| **Customer page** | Contact details, address, order count, total spent (excluding cancelled), order history. |
| **Create Order → customer picker** | Themed, searchable listbox (keyboard accessible); customers missing shipping details are flagged *Details missing* and block the order, with a *Complete customer details* shortcut. *+ New customer* creates and selects one inline. |
| **Order for a customer** | Order details show a **Ship to** snapshot taken at placement; later edits to the customer don't change past orders. |
