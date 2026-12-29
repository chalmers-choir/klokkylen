-- Existing sessions do not have a role snapshot; members must sign in again.
DELETE FROM "auth_session";--> statement-breakpoint
DROP TABLE "klokkylen"."session_details";
