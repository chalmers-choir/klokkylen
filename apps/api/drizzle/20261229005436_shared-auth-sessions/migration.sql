CREATE TABLE "auth_session" (
	"token_digest" text PRIMARY KEY,
	"data" jsonb NOT NULL,
	"issuer" text,
	"subject" text,
	"sid" text,
	"issued_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "auth_session_digest" CHECK ("token_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "auth_session_identity" CHECK (
    ("issuer" is null and "subject" is null and "sid" is null)
    or ("issuer" is not null and "issuer" <> '' and "subject" is not null and "subject" <> '' and ("sid" is null or "sid" <> ''))
  ),
	CONSTRAINT "auth_session_expiry" CHECK ("expires_at" > "issued_at")
);
--> statement-breakpoint
CREATE TABLE "auth_login" (
	"digest" text PRIMARY KEY,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "auth_login_digest" CHECK ("digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "auth_logout" (
	"issuer" text,
	"jti_digest" text,
	"subject" text,
	"sid" text,
	"issued_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "auth_logout_pkey" PRIMARY KEY("issuer","jti_digest"),
	CONSTRAINT "auth_logout_digest" CHECK ("jti_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "auth_logout_identity" CHECK (
    "issuer" <> '' and ("subject" is not null or "sid" is not null)
    and ("subject" is null or "subject" <> '') and ("sid" is null or "sid" <> '')
  ),
	CONSTRAINT "auth_logout_expiry" CHECK ("expires_at" > "issued_at")
);
--> statement-breakpoint
CREATE TABLE "klokkylen"."session_details" (
	"token_digest" text PRIMARY KEY,
	"account_id" uuid NOT NULL,
	"encrypted_hub_token" text,
	"hub_token_expires_at" timestamp with time zone NOT NULL,
	"admin" boolean NOT NULL,
	"admin_checked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
-- Discard old session credentials; accounts and domain/audit records are unchanged.
DROP TABLE "klokkylen"."sessions";--> statement-breakpoint
CREATE INDEX "auth_session_expires" ON "auth_session" ("expires_at");--> statement-breakpoint
CREATE INDEX "auth_session_subject" ON "auth_session" ("issuer","subject","issued_at");--> statement-breakpoint
CREATE INDEX "auth_session_sid" ON "auth_session" ("issuer","sid","issued_at");--> statement-breakpoint
CREATE INDEX "auth_login_expires" ON "auth_login" ("expires_at");--> statement-breakpoint
CREATE INDEX "auth_logout_expires" ON "auth_logout" ("expires_at");--> statement-breakpoint
CREATE INDEX "auth_logout_issuer" ON "auth_logout" ("issuer","issued_at");--> statement-breakpoint
ALTER TABLE "klokkylen"."session_details" ADD CONSTRAINT "session_details_token_digest_auth_session_token_digest_fkey" FOREIGN KEY ("token_digest") REFERENCES "auth_session"("token_digest") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "klokkylen"."session_details" ADD CONSTRAINT "session_details_account_id_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "klokkylen"."accounts"("id") ON DELETE CASCADE;