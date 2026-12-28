CREATE TABLE "klokkylen"."receipt_attachments" (
	"id" uuid PRIMARY KEY,
	"purchase_id" uuid,
	"file_id" uuid UNIQUE,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"position" integer,
	"replaces" uuid,
	"uploaded_by" uuid NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone,
	CONSTRAINT "receipt_attachment_live_file" CHECK ("position" is null or "file_id" is not null)
);
--> statement-breakpoint
-- Stop concurrent writes while preserving the already-managed attachments.
LOCK TABLE "klokkylen"."receipt_images" IN ACCESS EXCLUSIVE MODE;--> statement-breakpoint
INSERT INTO "klokkylen"."receipt_attachments" (
  "id", "purchase_id", "file_id", "content_type", "size", "position", "replaces", "uploaded_by", "uploaded_at", "retired_at"
)
SELECT "id", "purchase_id", "file_id", "content_type", "size", "position", "replaces", "uploaded_by", "uploaded_at", "retired_at"
FROM "klokkylen"."receipt_images"
WHERE "object_key" IS NULL AND "uploaded_at" IS NOT NULL;--> statement-breakpoint
DROP TABLE "klokkylen"."receipt_images";--> statement-breakpoint
ALTER TABLE "klokkylen"."receipt_attachments" ADD CONSTRAINT "receipt_attachments_qQCIAKHVcEdr_fkey" FOREIGN KEY ("purchase_id") REFERENCES "klokkylen"."purchase_receipts"("record_id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."receipt_attachments" ADD CONSTRAINT "receipt_attachments_file_id_storage_file_live_id_fkey" FOREIGN KEY ("file_id") REFERENCES "storage_file"("live_id");--> statement-breakpoint
ALTER TABLE "klokkylen"."receipt_attachments" ADD CONSTRAINT "receipt_attachments_uploaded_by_accounts_id_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "klokkylen"."accounts"("id");