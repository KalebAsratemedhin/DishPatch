-- AlterTable
ALTER TABLE "organization"."organizations" ALTER COLUMN "listed" SET DEFAULT true;

-- The setting shipped off by default only briefly: list every restaurant, as new ones are.
UPDATE "organization"."organizations" SET "listed" = true;
