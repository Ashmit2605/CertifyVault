CREATE TYPE "public"."issuer_signing_key_status" AS ENUM('active', 'rotated', 'retired');--> statement-breakpoint
CREATE TABLE "issuer_signing_keys" (
	"id" serial PRIMARY KEY NOT NULL,
	"issuer_id" integer NOT NULL,
	"key_resource_name" text NOT NULL,
	"key_version_resource_name" text NOT NULL,
	"algorithm" varchar(64) DEFAULT 'EC_SIGN_ED25519' NOT NULL,
	"public_key" text,
	"public_key_multibase" text,
	"key_status" "issuer_signing_key_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "issuer_signing_keys_key_version_resource_name_unique" UNIQUE("key_version_resource_name")
);
--> statement-breakpoint
ALTER TABLE "credential_claim_tokens" ADD COLUMN "claim_code_hash" varchar(64);--> statement-breakpoint
ALTER TABLE "issuer_signing_keys" ADD CONSTRAINT "issuer_signing_keys_issuer_id_users_id_fk" FOREIGN KEY ("issuer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issuer_signing_keys_issuer_idx" ON "issuer_signing_keys" USING btree ("issuer_id");--> statement-breakpoint
CREATE INDEX "issuer_signing_keys_status_idx" ON "issuer_signing_keys" USING btree ("key_status");--> statement-breakpoint
CREATE UNIQUE INDEX "issuer_signing_keys_one_active_per_issuer_unique" ON "issuer_signing_keys" USING btree ("issuer_id") WHERE key_status = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "credential_claim_tokens_code_unique" ON "credential_claim_tokens" USING btree ("claim_code_hash") WHERE claim_code_hash IS NOT NULL;