-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "billing";

-- CreateEnum
CREATE TYPE "billing"."subscription_status" AS ENUM ('active', 'past_due', 'unpaid');

-- CreateEnum
CREATE TYPE "billing"."invoice_status" AS ENUM ('open', 'paid');

-- CreateEnum
CREATE TYPE "billing"."payment_status" AS ENUM ('pending', 'succeeded', 'failed');

-- CreateTable
CREATE TABLE "billing"."subscriptions" (
    "organization_id" UUID NOT NULL,
    "plan" TEXT NOT NULL,
    "pending_plan" TEXT,
    "status" "billing"."subscription_status" NOT NULL DEFAULT 'active',
    "period_start" TIMESTAMPTZ NOT NULL,
    "period_end" TIMESTAMPTZ NOT NULL,
    "stripe_customer_id" TEXT,
    "payment_method_id" TEXT,
    "card_brand" TEXT,
    "card_last4" TEXT,
    "card_exp_month" INTEGER,
    "card_exp_year" INTEGER,
    "card_changed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "billing"."plan_periods" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "plan" TEXT NOT NULL,
    "price_minor" INTEGER NOT NULL,
    "included_deliveries" INTEGER NOT NULL,
    "delivery_fee_minor" INTEGER NOT NULL,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "ends_at" TIMESTAMPTZ,

    CONSTRAINT "plan_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."usage_records" (
    "delivery_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "completed_at" TIMESTAMPTZ NOT NULL,
    "distance_km" DOUBLE PRECISION NOT NULL,
    "plan" TEXT NOT NULL,
    "fee_minor" INTEGER NOT NULL,
    "extra_km" INTEGER NOT NULL,
    "distance_surcharge_minor" INTEGER NOT NULL,
    "zone_name" TEXT,
    "zone_surcharge_minor" INTEGER NOT NULL,
    "invoice_id" UUID,

    CONSTRAINT "usage_records_pkey" PRIMARY KEY ("delivery_id")
);

-- CreateTable
CREATE TABLE "billing"."invoices" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "organization_id" UUID NOT NULL,
    "billed_to" TEXT NOT NULL,
    "status" "billing"."invoice_status" NOT NULL DEFAULT 'open',
    "period_start" TIMESTAMPTZ NOT NULL,
    "period_end" TIMESTAMPTZ NOT NULL,
    "currency" TEXT NOT NULL,
    "total_minor" INTEGER NOT NULL,
    "issued_at" TIMESTAMPTZ NOT NULL,
    "paid_at" TIMESTAMPTZ,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ,
    "checkout_session_id" TEXT,
    "checkout_at" TIMESTAMPTZ,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."invoice_lines" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_minor" INTEGER NOT NULL,
    "amount_minor" INTEGER NOT NULL,

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."payments" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "status" "billing"."payment_status" NOT NULL DEFAULT 'pending',
    "payment_method_id" TEXT,
    "card" TEXT,
    "intent_id" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_stripe_customer_id_key" ON "billing"."subscriptions"("stripe_customer_id");

-- CreateIndex
CREATE INDEX "subscriptions_period_end_idx" ON "billing"."subscriptions"("period_end");

-- CreateIndex
CREATE INDEX "plan_periods_organization_id_starts_at_idx" ON "billing"."plan_periods"("organization_id", "starts_at");

-- CreateIndex
CREATE INDEX "usage_records_organization_id_invoice_id_completed_at_idx" ON "billing"."usage_records"("organization_id", "invoice_id", "completed_at");

-- CreateIndex
CREATE INDEX "usage_records_invoice_id_idx" ON "billing"."usage_records"("invoice_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_number_key" ON "billing"."invoices"("number");

-- CreateIndex
CREATE INDEX "invoices_status_next_attempt_at_idx" ON "billing"."invoices"("status", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_organization_id_period_start_key" ON "billing"."invoices"("organization_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_lines_invoice_id_position_key" ON "billing"."invoice_lines"("invoice_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "payments_intent_id_key" ON "billing"."payments"("intent_id");

-- CreateIndex
CREATE INDEX "payments_invoice_id_created_at_idx" ON "billing"."payments"("invoice_id", "created_at");

-- AddForeignKey
ALTER TABLE "billing"."plan_periods" ADD CONSTRAINT "plan_periods_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "billing"."subscriptions"("organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."usage_records" ADD CONSTRAINT "usage_records_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing"."invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing"."invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing"."invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Organizations from before billing start on Starter (no monthly fee) now.
INSERT INTO "billing"."subscriptions"
  ("organization_id", "plan", "period_start", "period_end", "created_at", "updated_at")
SELECT "id", 'starter',
  date_trunc('month', now(), 'UTC'),
  date_trunc('month', now(), 'UTC') + INTERVAL '1 month',
  now(), now()
FROM "organization"."organizations";

INSERT INTO "billing"."plan_periods"
  ("id", "organization_id", "plan", "price_minor", "included_deliveries", "delivery_fee_minor", "starts_at")
SELECT gen_random_uuid(), "id", 'starter', 0, 0, 599, now()
FROM "organization"."organizations";
