CREATE TABLE "klokkylen"."product_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"object_key" text GENERATED ALWAYS AS ('products/' || id::text) STORED UNIQUE,
	"product_id" uuid UNIQUE,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"uploaded_by" uuid,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delete_after" timestamp with time zone DEFAULT now() + interval '1 day',
	CONSTRAINT "product_image_live" CHECK ("product_id" is null or "delete_after" is null)
);
--> statement-breakpoint
ALTER TABLE "klokkylen"."product_images" ADD CONSTRAINT "product_images_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "klokkylen"."products"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "klokkylen"."product_images" ADD CONSTRAINT "product_images_uploaded_by_accounts_id_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "klokkylen"."accounts"("id");