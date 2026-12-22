-- AlterTable
ALTER TABLE "dispatch"."deliveries" ADD COLUMN     "courier_rated_at" TIMESTAMPTZ,
ADD COLUMN     "courier_rating" INTEGER;
