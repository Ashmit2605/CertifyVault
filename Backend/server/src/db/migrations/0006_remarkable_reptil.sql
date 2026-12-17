CREATE TABLE "holder_email_otps" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"otp_hash" varchar(64) NOT NULL,
	"proof_hash" varchar(64),
	"claim_id" integer,
	"expires_at" timestamp with time zone NOT NULL,
	"proof_expires_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"verified_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_data" text;--> statement-breakpoint
ALTER TABLE "holder_email_otps" ADD CONSTRAINT "holder_email_otps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holder_email_otps" ADD CONSTRAINT "holder_email_otps_claim_id_credential_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."credential_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "holder_email_otps_user_idx" ON "holder_email_otps" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "holder_email_otps_expiry_idx" ON "holder_email_otps" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "holder_email_otps_claim_idx" ON "holder_email_otps" USING btree ("claim_id");