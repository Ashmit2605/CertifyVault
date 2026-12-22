CREATE TYPE "public"."issuer_signing_key_status" AS ENUM('active', 'rotated', 'retired');
--> statement-breakpoint
CREATE TABLE "issuer_signing_keys" (
	"id" serial PRIMARY KEY NOT NULL,
	"issuer_id" integer NOT NULL,
	"key_resource_name" text NOT NULL,
	"key_version_resource_name" text NOT NULL,
	"algorithm" varchar(64) DEFAULT 'EC_SIGN_ED25519' NOT NULL,
	"public_key" text,
	"key_status" "issuer_signing_key_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issuer_signing_keys" ADD CONSTRAINT "issuer_signing_keys_issuer_id_users_id_fk" FOREIGN KEY ("issuer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "issuer_signing_keys_issuer_idx" ON "issuer_signing_keys" USING btree ("issuer_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "issuer_signing_keys_key_version_resource_name_unique" ON "issuer_signing_keys" USING btree ("key_version_resource_name");
--> statement-breakpoint
CREATE INDEX "issuer_signing_keys_status_idx" ON "issuer_signing_keys" USING btree ("key_status");
--> statement-breakpoint
