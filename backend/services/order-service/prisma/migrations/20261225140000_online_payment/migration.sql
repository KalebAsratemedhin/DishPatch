-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('none', 'pending', 'paid', 'refunding', 'refunded', 'expired');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "checkout_session_id" TEXT,
ADD COLUMN     "payment_check_at" TIMESTAMPTZ,
ADD COLUMN     "payment_intent_id" TEXT,
ADD COLUMN     "payment_status" "PaymentStatus" NOT NULL DEFAULT 'none',
ADD COLUMN     "payment_token" TEXT,
ADD COLUMN     "payment_url" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "orders_payment_token_key" ON "orders"("payment_token");

-- CreateIndex
CREATE INDEX "orders_payment_status_payment_check_at_idx" ON "orders"("payment_status", "payment_check_at");
