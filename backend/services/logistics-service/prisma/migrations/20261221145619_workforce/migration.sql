-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "workforce";

-- CreateEnum
CREATE TYPE "workforce"."CourierStatus" AS ENUM ('applied', 'screening', 'documents_verified', 'trained', 'active', 'suspended', 'rejected');

-- CreateEnum
CREATE TYPE "workforce"."Vehicle" AS ENUM ('bicycle', 'e_bike', 'scooter', 'motorbike', 'car');

-- CreateEnum
CREATE TYPE "workforce"."Availability" AS ENUM ('offline', 'available', 'on_delivery', 'break');

-- CreateEnum
CREATE TYPE "workforce"."DocumentKind" AS ENUM ('id_document', 'right_to_work', 'driving_licence', 'insurance', 'vehicle_registration');

-- CreateEnum
CREATE TYPE "workforce"."DocumentStatus" AS ENUM ('pending', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "workforce"."ShiftStatus" AS ENUM ('draft', 'published', 'cancelled');

-- CreateEnum
CREATE TYPE "workforce"."AssignmentStatus" AS ENUM ('scheduled', 'clocked_in', 'completed', 'no_show', 'cancelled');

-- CreateEnum
CREATE TYPE "workforce"."AssignmentSource" AS ENUM ('signup', 'assigned');

-- CreateTable
CREATE TABLE "workforce"."zones" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "center_lat" DOUBLE PRECISION NOT NULL,
    "center_lng" DOUBLE PRECISION NOT NULL,
    "radius_km" DOUBLE PRECISION NOT NULL,
    "timezone" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workforce"."couriers" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "status" "workforce"."CourierStatus" NOT NULL DEFAULT 'applied',
    "zone_id" UUID NOT NULL,
    "vehicle" "workforce"."Vehicle" NOT NULL,
    "vehicle_plate" TEXT,
    "about" TEXT,
    "status_note" TEXT,
    "ops_notes" TEXT,
    "availability" "workforce"."Availability" NOT NULL DEFAULT 'offline',
    "availability_changed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rating_average" DOUBLE PRECISION,
    "rating_count" INTEGER NOT NULL DEFAULT 0,
    "applied_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activated_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "couriers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workforce"."courier_documents" (
    "id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "kind" "workforce"."DocumentKind" NOT NULL,
    "status" "workforce"."DocumentStatus" NOT NULL DEFAULT 'pending',
    "public_id" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "resource_type" TEXT NOT NULL DEFAULT 'image',
    "file_name" TEXT,
    "review_note" TEXT,
    "reviewed_by" TEXT,
    "uploaded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ,

    CONSTRAINT "courier_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workforce"."courier_status_changes" (
    "id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "from_status" "workforce"."CourierStatus",
    "to_status" "workforce"."CourierStatus" NOT NULL,
    "note" TEXT,
    "actor_id" TEXT,
    "actor_name" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "courier_status_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workforce"."shift_templates" (
    "id" UUID NOT NULL,
    "zone_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "weekdays" INTEGER[],
    "start" TEXT NOT NULL,
    "end" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workforce"."shifts" (
    "id" UUID NOT NULL,
    "zone_id" UUID NOT NULL,
    "template_id" UUID,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "ends_at" TIMESTAMPTZ NOT NULL,
    "capacity" INTEGER NOT NULL,
    "status" "workforce"."ShiftStatus" NOT NULL DEFAULT 'draft',
    "notes" TEXT,
    "published_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workforce"."shift_assignments" (
    "id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "courier_id" UUID NOT NULL,
    "status" "workforce"."AssignmentStatus" NOT NULL DEFAULT 'scheduled',
    "source" "workforce"."AssignmentSource" NOT NULL,
    "clocked_in_at" TIMESTAMPTZ,
    "clocked_out_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "shift_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "zones_name_key" ON "workforce"."zones"("name");

-- CreateIndex
CREATE UNIQUE INDEX "couriers_user_id_key" ON "workforce"."couriers"("user_id");

-- CreateIndex
CREATE INDEX "couriers_status_applied_at_idx" ON "workforce"."couriers"("status", "applied_at");

-- CreateIndex
CREATE INDEX "couriers_zone_id_status_availability_idx" ON "workforce"."couriers"("zone_id", "status", "availability");

-- CreateIndex
CREATE INDEX "courier_documents_courier_id_kind_idx" ON "workforce"."courier_documents"("courier_id", "kind");

-- CreateIndex
CREATE INDEX "courier_documents_status_idx" ON "workforce"."courier_documents"("status");

-- CreateIndex
CREATE INDEX "courier_status_changes_courier_id_created_at_idx" ON "workforce"."courier_status_changes"("courier_id", "created_at");

-- CreateIndex
CREATE INDEX "shift_templates_zone_id_idx" ON "workforce"."shift_templates"("zone_id");

-- CreateIndex
CREATE INDEX "shifts_zone_id_starts_at_idx" ON "workforce"."shifts"("zone_id", "starts_at");

-- CreateIndex
CREATE INDEX "shifts_status_ends_at_idx" ON "workforce"."shifts"("status", "ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "shifts_template_id_starts_at_key" ON "workforce"."shifts"("template_id", "starts_at");

-- CreateIndex
CREATE INDEX "shift_assignments_courier_id_status_idx" ON "workforce"."shift_assignments"("courier_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "shift_assignments_shift_id_courier_id_key" ON "workforce"."shift_assignments"("shift_id", "courier_id");

-- AddForeignKey
ALTER TABLE "workforce"."couriers" ADD CONSTRAINT "couriers_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "workforce"."zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workforce"."courier_documents" ADD CONSTRAINT "courier_documents_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "workforce"."couriers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workforce"."courier_status_changes" ADD CONSTRAINT "courier_status_changes_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "workforce"."couriers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workforce"."shift_templates" ADD CONSTRAINT "shift_templates_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "workforce"."zones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workforce"."shifts" ADD CONSTRAINT "shifts_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "workforce"."zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workforce"."shifts" ADD CONSTRAINT "shifts_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "workforce"."shift_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workforce"."shift_assignments" ADD CONSTRAINT "shift_assignments_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "workforce"."shifts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workforce"."shift_assignments" ADD CONSTRAINT "shift_assignments_courier_id_fkey" FOREIGN KEY ("courier_id") REFERENCES "workforce"."couriers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
