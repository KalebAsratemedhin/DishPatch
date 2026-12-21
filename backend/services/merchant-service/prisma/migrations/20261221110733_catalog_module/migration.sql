-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "catalog";

-- CreateTable
CREATE TABLE "catalog"."catalogs" (
    "organization_id" UUID NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "version" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "catalogs_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "catalog"."categories" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "position" INTEGER NOT NULL,
    "schedule" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price_minor" INTEGER NOT NULL,
    "prep_time_minutes" INTEGER NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "schedule" JSONB,
    "image_public_id" TEXT,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."modifier_groups" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "min_select" INTEGER NOT NULL,
    "max_select" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "modifier_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."modifier_options" (
    "id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "price_delta_minor" INTEGER NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL,

    CONSTRAINT "modifier_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."item_modifier_groups" (
    "item_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "item_modifier_groups_pkey" PRIMARY KEY ("item_id","group_id")
);

-- CreateTable
CREATE TABLE "catalog"."branch_item_states" (
    "branch_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "unavailable_until" TIMESTAMPTZ,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "price_minor" INTEGER,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "branch_item_states_pkey" PRIMARY KEY ("branch_id","item_id")
);

-- CreateIndex
CREATE INDEX "categories_organization_id_position_idx" ON "catalog"."categories"("organization_id", "position");

-- CreateIndex
CREATE INDEX "items_organization_id_idx" ON "catalog"."items"("organization_id");

-- CreateIndex
CREATE INDEX "items_category_id_position_idx" ON "catalog"."items"("category_id", "position");

-- CreateIndex
CREATE INDEX "modifier_groups_organization_id_idx" ON "catalog"."modifier_groups"("organization_id");

-- CreateIndex
CREATE INDEX "modifier_options_group_id_position_idx" ON "catalog"."modifier_options"("group_id", "position");

-- CreateIndex
CREATE INDEX "item_modifier_groups_group_id_idx" ON "catalog"."item_modifier_groups"("group_id");

-- CreateIndex
CREATE INDEX "branch_item_states_organization_id_idx" ON "catalog"."branch_item_states"("organization_id");

-- AddForeignKey
ALTER TABLE "catalog"."items" ADD CONSTRAINT "items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "catalog"."categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."modifier_options" ADD CONSTRAINT "modifier_options_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "catalog"."modifier_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."item_modifier_groups" ADD CONSTRAINT "item_modifier_groups_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "catalog"."items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."item_modifier_groups" ADD CONSTRAINT "item_modifier_groups_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "catalog"."modifier_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."branch_item_states" ADD CONSTRAINT "branch_item_states_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "catalog"."items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
