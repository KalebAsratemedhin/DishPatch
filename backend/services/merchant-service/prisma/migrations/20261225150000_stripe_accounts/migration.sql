-- AlterTable
ALTER TABLE "billing"."subscriptions" ADD COLUMN     "account_ready" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "stripe_account_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_stripe_account_id_key" ON "billing"."subscriptions"("stripe_account_id");
