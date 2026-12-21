-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "branch_name" TEXT,
ADD COLUMN     "customer_id" UUID,
ADD COLUMN     "restaurant_name" TEXT;

-- CreateIndex
CREATE INDEX "orders_customer_id_created_at_idx" ON "orders"("customer_id", "created_at" DESC);
