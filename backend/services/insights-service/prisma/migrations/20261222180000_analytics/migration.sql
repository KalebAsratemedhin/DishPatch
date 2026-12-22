-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "analytics";

-- AlterTable
ALTER TABLE "notifications"."orders" ADD COLUMN     "review_token" TEXT;

-- CreateTable
CREATE TABLE "analytics"."branches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "organization_name" TEXT,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics"."zones" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,

    CONSTRAINT "zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytics"."orders" (
    "order_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ,
    "local_date" DATE,
    "local_hour" INTEGER,
    "channel" TEXT,
    "fulfillment" TEXT,
    "currency" TEXT,
    "total_minor" INTEGER,
    "status" TEXT,
    "status_at" TIMESTAMPTZ,
    "accepted_at" TIMESTAMPTZ,
    "promised_ready_at" TIMESTAMPTZ,
    "ready_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "zone_id" UUID,
    "courier_id" UUID,
    "assigned_at" TIMESTAMPTZ,
    "promised_dropoff_at" TIMESTAMPTZ,
    "courier_ended_at" TIMESTAMPTZ,
    "courier_delivered" BOOLEAN NOT NULL DEFAULT false,
    "unassigned" BOOLEAN NOT NULL DEFAULT false,
    "fee_minor" INTEGER,
    "surcharge_minor" INTEGER,
    "rating" INTEGER,
    "rated_at" TIMESTAMPTZ,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("order_id")
);

-- CreateTable
CREATE TABLE "analytics"."shift_work" (
    "shift_id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "zone_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ,
    "ended_at" TIMESTAMPTZ,
    "local_date" DATE,

    CONSTRAINT "shift_work_pkey" PRIMARY KEY ("shift_id","courier_id")
);

-- CreateTable
CREATE TABLE "analytics"."dirty_days" (
    "branch_id" UUID NOT NULL,
    "date" DATE NOT NULL,

    CONSTRAINT "dirty_days_pkey" PRIMARY KEY ("branch_id","date")
);

-- CreateTable
CREATE TABLE "analytics"."hourly_rollups" (
    "branch_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "hour" INTEGER NOT NULL,
    "channel" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "zone_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "orders" INTEGER NOT NULL,
    "completed" INTEGER NOT NULL,
    "rejected" INTEGER NOT NULL,
    "cancelled" INTEGER NOT NULL,
    "failed" INTEGER NOT NULL,
    "revenue_minor" BIGINT NOT NULL,
    "prep_count" INTEGER NOT NULL,
    "prep_seconds" BIGINT NOT NULL,
    "prep_on_time" INTEGER NOT NULL,
    "delivery_count" INTEGER NOT NULL,
    "delivery_seconds" BIGINT NOT NULL,
    "delivery_times" INTEGER[],
    "courier_deliveries" INTEGER NOT NULL,
    "promised" INTEGER NOT NULL,
    "on_time" INTEGER NOT NULL,
    "dispatched" INTEGER NOT NULL,
    "unassigned" INTEGER NOT NULL,
    "busy_seconds" BIGINT NOT NULL,
    "billed" INTEGER NOT NULL,
    "fee_minor" BIGINT NOT NULL,
    "surcharge_minor" BIGINT NOT NULL,
    "ratings" INTEGER NOT NULL,
    "rating_sum" INTEGER NOT NULL,

    CONSTRAINT "hourly_rollups_pkey" PRIMARY KEY ("branch_id","date","hour","channel","currency","zone_id")
);

-- CreateIndex
CREATE INDEX "branches_organization_id_idx" ON "analytics"."branches"("organization_id");

-- CreateIndex
CREATE INDEX "orders_branch_id_local_date_idx" ON "analytics"."orders"("branch_id", "local_date");

-- CreateIndex
CREATE INDEX "shift_work_local_date_idx" ON "analytics"."shift_work"("local_date");

-- CreateIndex
CREATE INDEX "hourly_rollups_organization_id_date_idx" ON "analytics"."hourly_rollups"("organization_id", "date");

-- CreateIndex
CREATE INDEX "hourly_rollups_date_idx" ON "analytics"."hourly_rollups"("date");

