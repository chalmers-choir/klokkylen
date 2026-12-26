CREATE TABLE "klokkylen"."hub_login_consumptions" (
	"digest" text PRIMARY KEY,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."hub_logout_events" (
	"issuer" text,
	"jti" text,
	"subject" text,
	"sid" text,
	"issued_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "hub_logout_events_pkey" PRIMARY KEY("issuer","jti"),
	CONSTRAINT "hub_logout_events_has_identity" CHECK ("subject" is not null or "sid" is not null)
);
--> statement-breakpoint
ALTER TABLE "klokkylen"."sessions" ADD COLUMN "hub_session_id" text;--> statement-breakpoint
ALTER TABLE "klokkylen"."sessions" ADD COLUMN "hub_token_issued_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "hub_login_consumptions_expires_idx" ON "klokkylen"."hub_login_consumptions" ("expires_at");--> statement-breakpoint
CREATE INDEX "hub_logout_events_expires_idx" ON "klokkylen"."hub_logout_events" ("expires_at");