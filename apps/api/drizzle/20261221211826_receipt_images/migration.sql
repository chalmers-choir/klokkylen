CREATE TABLE "klokkylen"."receipt_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"purchase_id" uuid,
	"object_key" text NOT NULL UNIQUE,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"position" integer,
	"replaces" uuid,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"uploaded_at" timestamp with time zone,
	"staging_deleted" boolean DEFAULT false NOT NULL,
	"object_deleted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "klokkylen"."receipt_images" ADD CONSTRAINT "receipt_images_purchase_id_purchase_receipts_record_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "klokkylen"."purchase_receipts"("record_id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."receipt_images" ADD CONSTRAINT "receipt_images_uploaded_by_accounts_id_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "klokkylen"."accounts"("id");