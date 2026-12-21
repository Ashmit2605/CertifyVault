ALTER TABLE "issuer_signing_keys" ADD COLUMN "public_key_multibase" text;
--> statement-breakpoint
CREATE UNIQUE INDEX "issuer_signing_keys_one_active_per_issuer_unique" ON "issuer_signing_keys" USING btree ("issuer_id") WHERE key_status = 'active';
