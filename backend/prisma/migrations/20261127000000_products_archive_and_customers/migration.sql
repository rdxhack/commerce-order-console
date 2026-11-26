-- Soft-delete support for products that already appear in order history.
ALTER TABLE "products" ADD COLUMN "archived_at" TIMESTAMP(3);

CREATE TABLE "customers" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "phone" TEXT,
  "address" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "customers_email_key" ON "customers"("email");

-- Existing orders keep customer_id = NULL (walk-in / unassigned).
ALTER TABLE "orders" ADD COLUMN "customer_id" UUID;
CREATE INDEX "orders_customer_id_idx" ON "orders"("customer_id");
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
