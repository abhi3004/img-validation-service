ALTER TABLE "ImageUpload" ADD COLUMN "perceptualHash" TEXT;

CREATE INDEX "ImageUpload_status_perceptualHash_idx" ON "ImageUpload"("status", "perceptualHash");
