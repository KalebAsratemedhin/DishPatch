-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "dispatch";

-- CreateEnum
CREATE TYPE "dispatch"."DeliveryStatus" AS ENUM ('pending_assignment', 'assigned', 'courier_at_pickup', 'picked_up', 'courier_at_dropoff', 'delivered', 'failed', 'cancelled');

-- CreateEnum
CREATE TYPE "dispatch"."OfferStatus" AS ENUM ('pending', 'accepted', 'declined', 'expired', 'withdrawn');

-- CreateTable
CREATE TABLE "dispatch"."deliveries" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "order_number" INTEGER NOT NULL,
    "status" "dispatch"."DeliveryStatus" NOT NULL DEFAULT 'pending_assignment',
    "zone_id" UUID,
    "restaurant_name" TEXT NOT NULL,
    "pickup" JSONB NOT NULL,
    "pickup_lat" DOUBLE PRECISION NOT NULL,
    "pickup_lng" DOUBLE PRECISION NOT NULL,
    "dropoff" JSONB NOT NULL,
    "dropoff_lat" DOUBLE PRECISION NOT NULL,
    "dropoff_lng" DOUBLE PRECISION NOT NULL,
    "item_count" INTEGER NOT NULL,
    "distance_km" DOUBLE PRECISION NOT NULL,
    "ready_at" TIMESTAMPTZ NOT NULL,
    "dispatch_from" TIMESTAMPTZ NOT NULL,
    "courier_id" UUID,
    "pickup_eta_at" TIMESTAMPTZ,
    "dropoff_eta_at" TIMESTAMPTZ,
    "trip_base_seconds" INTEGER,
    "assigned_at" TIMESTAMPTZ,
    "arrived_pickup_at" TIMESTAMPTZ,
    "picked_up_at" TIMESTAMPTZ,
    "arrived_dropoff_at" TIMESTAMPTZ,
    "delivered_at" TIMESTAMPTZ,
    "unassignable_at" TIMESTAMPTZ,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "failure_reason" TEXT,
    "failure_note" TEXT,
    "proof_public_id" TEXT,
    "proof_format" TEXT,
    "proof_resource_type" TEXT,
    "completion_note" TEXT,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatch"."delivery_offers" (
    "id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "status" "dispatch"."OfferStatus" NOT NULL DEFAULT 'pending',
    "score" DOUBLE PRECISION NOT NULL,
    "eta_seconds" INTEGER,
    "distance_km" DOUBLE PRECISION,
    "offered_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "responded_at" TIMESTAMPTZ,

    CONSTRAINT "delivery_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatch"."delivery_status_changes" (
    "id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "from_status" "dispatch"."DeliveryStatus",
    "to_status" "dispatch"."DeliveryStatus" NOT NULL,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "note" TEXT,

    CONSTRAINT "delivery_status_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatch"."dispatch_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "settings" JSONB NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "dispatch_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatch"."eta_factors" (
    "zone_id" UUID NOT NULL,
    "hour" INTEGER NOT NULL,
    "factor" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "samples" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "eta_factors_pkey" PRIMARY KEY ("zone_id","hour")
);

-- CreateIndex
CREATE UNIQUE INDEX "deliveries_order_id_key" ON "dispatch"."deliveries"("order_id");

-- CreateIndex
CREATE INDEX "deliveries_status_dispatch_from_idx" ON "dispatch"."deliveries"("status", "dispatch_from");

-- CreateIndex
CREATE INDEX "deliveries_courier_id_status_idx" ON "dispatch"."deliveries"("courier_id", "status");

-- CreateIndex
CREATE INDEX "deliveries_status_updated_at_idx" ON "dispatch"."deliveries"("status", "updated_at");

-- CreateIndex
CREATE INDEX "delivery_offers_status_expires_at_idx" ON "dispatch"."delivery_offers"("status", "expires_at");

-- CreateIndex
CREATE INDEX "delivery_offers_courier_id_status_idx" ON "dispatch"."delivery_offers"("courier_id", "status");

-- CreateIndex
CREATE INDEX "delivery_offers_delivery_id_idx" ON "dispatch"."delivery_offers"("delivery_id");

-- CreateIndex
CREATE INDEX "delivery_status_changes_delivery_id_at_idx" ON "dispatch"."delivery_status_changes"("delivery_id", "at");

-- AddForeignKey
ALTER TABLE "dispatch"."deliveries" ADD CONSTRAINT "deliveries_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "workforce"."zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch"."deliveries" ADD CONSTRAINT "deliveries_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "workforce"."couriers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch"."delivery_offers" ADD CONSTRAINT "delivery_offers_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "dispatch"."deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch"."delivery_offers" ADD CONSTRAINT "delivery_offers_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "workforce"."couriers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch"."delivery_status_changes" ADD CONSTRAINT "delivery_status_changes_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "dispatch"."deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch"."eta_factors" ADD CONSTRAINT "eta_factors_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "workforce"."zones"("id") ON DELETE CASCADE ON UPDATE CASCADE;
