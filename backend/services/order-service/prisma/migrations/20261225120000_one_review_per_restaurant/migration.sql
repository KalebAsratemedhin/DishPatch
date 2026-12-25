-- A courier's rating belongs to the order they brought, not to the review of the restaurant.
ALTER TABLE "orders" ADD COLUMN     "courier_rating" INTEGER;

UPDATE "orders" o
SET "courier_rating" = r."courier_rating"
FROM "reviews" r
WHERE r."order_id" = o."id" AND r."courier_rating" IS NOT NULL;

ALTER TABLE "reviews" DROP COLUMN "courier_rating";

-- One review per customer and restaurant: the one changed last stays, and takes over the ratings
-- of dishes only the earlier ones had (the latest rating of each dish).
CREATE TEMPORARY TABLE "ranked_reviews" AS
SELECT "id",
       first_value("id") OVER w AS "kept_id",
       row_number() OVER w AS "position"
FROM "reviews"
WHERE "customer_id" IS NOT NULL
WINDOW w AS (PARTITION BY "customer_id", "organization_id" ORDER BY "updated_at" DESC, "id" DESC);

INSERT INTO "dish_ratings" ("review_id", "item_id", "organization_id", "name", "rating")
SELECT DISTINCT ON (k."kept_id", d."item_id")
       k."kept_id", d."item_id", d."organization_id", d."name", d."rating"
FROM "dish_ratings" d
JOIN "ranked_reviews" k ON k."id" = d."review_id"
WHERE k."position" > 1
ORDER BY k."kept_id", d."item_id", k."position"
ON CONFLICT DO NOTHING;

DELETE FROM "reviews" r
USING "ranked_reviews" k
WHERE k."id" = r."id" AND k."position" > 1;

DROP TABLE "ranked_reviews";

-- DropIndex
DROP INDEX "reviews_customer_id_idx";

-- CreateIndex
CREATE UNIQUE INDEX "reviews_customer_id_organization_id_key" ON "reviews"("customer_id", "organization_id");
