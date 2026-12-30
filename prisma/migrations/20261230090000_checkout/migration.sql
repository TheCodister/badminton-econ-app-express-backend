-- AlterTable
ALTER TABLE "cart_items" ADD COLUMN     "option" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "quoteId" TEXT,
ADD COLUMN     "receipt" JSONB,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'PLACED',
ADD COLUMN     "tracking" TEXT;

-- CreateTable
CREATE TABLE "Variant" (
    "productId" TEXT NOT NULL,
    "option" TEXT NOT NULL,
    "stock" INTEGER NOT NULL,

    CONSTRAINT "Variant_pkey" PRIMARY KEY ("productId","option")
);

-- CreateTable
CREATE TABLE "CheckoutQuote" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "CheckoutQuote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CheckoutQuote_expiresAt_idx" ON "CheckoutQuote"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "orders_quoteId_key" ON "orders"("quoteId");

-- AddForeignKey
ALTER TABLE "Variant" ADD CONSTRAINT "Variant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutQuote" ADD CONSTRAINT "CheckoutQuote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;
