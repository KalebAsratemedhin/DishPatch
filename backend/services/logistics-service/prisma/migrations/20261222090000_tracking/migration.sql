-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "tracking";

-- AlterTable
ALTER TABLE "dispatch"."deliveries" ADD COLUMN     "self_delivery" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tracking_expires_at" TIMESTAMPTZ,
ADD COLUMN     "tracking_token" TEXT;

-- CreateTable
CREATE TABLE "tracking"."trail_points" (
    "id" BIGSERIAL NOT NULL,
    "delivery_id" UUID NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "trail_points_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "trail_points_delivery_id_at_idx" ON "tracking"."trail_points"("delivery_id", "at");

-- CreateIndex
CREATE INDEX "trail_points_at_idx" ON "tracking"."trail_points"("at");

-- CreateIndex
CREATE UNIQUE INDEX "deliveries_tracking_token_key" ON "dispatch"."deliveries"("tracking_token");
