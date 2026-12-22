-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "notifications";

-- CreateEnum
CREATE TYPE "notifications"."message_kind" AS ENUM ('order_accepted', 'order_ready', 'on_the_way', 'delivered', 'order_problem');

-- CreateEnum
CREATE TYPE "notifications"."message_status" AS ENUM ('queued', 'sending', 'sent', 'delivered', 'bounced', 'failed');

-- CreateTable
CREATE TABLE "notifications"."settings" (
    "organization_id" UUID NOT NULL,
    "settings" JSONB NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "notifications"."orders" (
    "order_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "fulfillment" TEXT NOT NULL,
    "customer_name" TEXT NOT NULL,
    "customer_email" TEXT,
    "ready_at" TIMESTAMPTZ,
    "dropoff_eta_at" TIMESTAMPTZ,
    "tracking_token" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("order_id")
);

-- CreateTable
CREATE TABLE "notifications"."messages" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "kind" "notifications"."message_kind" NOT NULL,
    "recipient" TEXT NOT NULL,
    "status" "notifications"."message_status" NOT NULL DEFAULT 'queued',
    "problem" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ NOT NULL,
    "provider_id" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL,
    "sent_at" TIMESTAMPTZ,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications"."alerts" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "branch_id" UUID,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "order_id" UUID,
    "delivery_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications"."alert_reads" (
    "user_id" UUID NOT NULL,
    "feed" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "alert_reads_pkey" PRIMARY KEY ("user_id","feed")
);

-- CreateIndex
CREATE INDEX "orders_created_at_idx" ON "notifications"."orders"("created_at");

-- CreateIndex
CREATE INDEX "messages_status_next_attempt_at_idx" ON "notifications"."messages"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "messages_organization_id_created_at_idx" ON "notifications"."messages"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "messages_provider_id_idx" ON "notifications"."messages"("provider_id");

-- CreateIndex
CREATE UNIQUE INDEX "messages_order_id_kind_key" ON "notifications"."messages"("order_id", "kind");

-- CreateIndex
CREATE INDEX "alerts_organization_id_created_at_idx" ON "notifications"."alerts"("organization_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "notifications"."messages" ADD CONSTRAINT "messages_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "notifications"."orders"("order_id") ON DELETE CASCADE ON UPDATE CASCADE;

