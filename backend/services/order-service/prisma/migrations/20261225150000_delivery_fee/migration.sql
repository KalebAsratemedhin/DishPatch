-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "delivery_fee_minor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "payment_account_id" TEXT;
