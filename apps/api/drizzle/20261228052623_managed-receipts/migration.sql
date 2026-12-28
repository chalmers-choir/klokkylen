CREATE TABLE "storage_file" (
	"id" uuid PRIMARY KEY,
	"digest" text NOT NULL,
	"delete_after" timestamp with time zone,
	"live_id" uuid GENERATED ALWAYS AS (case when delete_after is null then id end) STORED UNIQUE,
	"retry_after" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "klokkylen"."receipt_images" ADD COLUMN "file_id" uuid;--> statement-breakpoint
ALTER TABLE "klokkylen"."receipt_images" ALTER COLUMN "object_key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."receipt_images" ADD CONSTRAINT "receipt_images_file_id_key" UNIQUE("file_id");--> statement-breakpoint
CREATE INDEX "storage_file_due" ON "storage_file" ("delete_after") WHERE "delete_after" is not null;--> statement-breakpoint
ALTER TABLE "klokkylen"."receipt_images" ADD CONSTRAINT "receipt_images_file_id_storage_file_live_id_fkey" FOREIGN KEY ("file_id") REFERENCES "storage_file"("live_id");