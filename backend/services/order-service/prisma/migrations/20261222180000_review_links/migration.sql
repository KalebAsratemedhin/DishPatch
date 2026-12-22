-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "review_token" TEXT;

-- AlterTable
ALTER TABLE "reviews" ADD COLUMN     "courier_rating" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "orders_review_token_key" ON "orders"("review_token");
