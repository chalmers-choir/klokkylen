DELETE FROM "klokkylen"."sessions" AS s
USING "klokkylen"."accounts" AS a
WHERE s."account_id" = a."id" AND a."issuer" <> 'klokkylen:local-development';--> statement-breakpoint
ALTER TABLE "klokkylen"."sessions" ADD COLUMN "encrypted_hub_token" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."sessions" DROP COLUMN "hub_access_token";
