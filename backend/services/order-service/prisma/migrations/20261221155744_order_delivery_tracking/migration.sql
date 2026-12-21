-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "courier_name" TEXT,
ADD COLUMN     "courier_phone" TEXT,
ADD COLUMN     "courier_vehicle" TEXT,
ADD COLUMN     "delivery_status" TEXT,
ADD COLUMN     "delivery_unassignable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "dropoff_eta_at" TIMESTAMPTZ,
ADD COLUMN     "pickup_eta_at" TIMESTAMPTZ;
