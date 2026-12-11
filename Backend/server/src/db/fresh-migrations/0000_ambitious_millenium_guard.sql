CREATE TYPE "public"."blockchain_registration_status" AS ENUM('not_submitted', 'submitted', 'confirmed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."blockchain_revocation_status" AS ENUM('not_submitted', 'submitted', 'confirmed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."bulk_document_status" AS ENUM('queued', 'validated', 'issuing', 'issued', 'failed', 'manual_review');--> statement-breakpoint
CREATE TYPE "public"."bulk_import_status" AS ENUM('queued', 'processing', 'completed', 'completed_with_errors', 'failed');--> statement-breakpoint
CREATE TYPE "public"."certificate_status" AS ENUM('pending_registration', 'issued', 'registration_failed', 'revocation_pending', 'revoked', 'expired');--> statement-breakpoint
CREATE TYPE "public"."credential_claim_status" AS ENUM('requested', 'approved', 'claimed', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."credential_visibility" AS ENUM('public', 'unlisted', 'private');--> statement-breakpoint
CREATE TYPE "public"."invitation_delivery_status" AS ENUM('queued', 'sending', 'sent', 'retry', 'failed');--> statement-breakpoint
CREATE TYPE "public"."pdf_download_policy" AS ENUM('private', 'link', 'public');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('admin', 'issuer', 'holder', 'verifier');--> statement-breakpoint
CREATE TABLE "bulk_import_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"job_id" integer NOT NULL,
	"row_number" integer NOT NULL,
	"status" "bulk_document_status" DEFAULT 'queued' NOT NULL,
	"input" jsonb NOT NULL,
	"certificate_row_id" integer,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bulk_import_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"issuer_id" integer NOT NULL,
	"idempotency_key" varchar(128) NOT NULL,
	"status" "bulk_import_status" DEFAULT 'queued' NOT NULL,
	"total_documents" integer DEFAULT 0 NOT NULL,
	"completed_documents" integer DEFAULT 0 NOT NULL,
	"failed_documents" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "certificate_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_id" integer,
	"certificate_row_id" integer,
	"action" varchar(100) NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "certificates" (
	"id" serial PRIMARY KEY NOT NULL,
	"certificate_id" varchar(100) NOT NULL,
	"bulk_import_document_id" integer,
	"certificate_number" varchar(100),
	"issuer_id" integer,
	"recipient_id" integer,
	"student_name" varchar(255) NOT NULL,
	"course" varchar(255) NOT NULL,
	"certificate_type" varchar(40) DEFAULT 'custom' NOT NULL,
	"title" varchar(255) DEFAULT 'Certificate' NOT NULL,
	"grade" varchar(50),
	"issue_date" date,
	"expiry_date" date,
	"status" "certificate_status" DEFAULT 'registration_failed' NOT NULL,
	"storage_key" text,
	"file_mime_type" varchar(100),
	"file_size" integer,
	"certificate_hash" text NOT NULL,
	"qr_token_version" integer DEFAULT 1 NOT NULL,
	"verification_url" text,
	"blockchain_network" varchar(100),
	"contract_address" varchar(255),
	"blockchain_tx_hash" text,
	"blockchain_block_number" text,
	"registration_status" "blockchain_registration_status" DEFAULT 'failed' NOT NULL,
	"revocation_status" "blockchain_revocation_status" DEFAULT 'not_submitted' NOT NULL,
	"revocation_reason" text,
	"revoked_at" timestamp with time zone,
	"issued_at" timestamp DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "certificates_certificate_id_unique" UNIQUE("certificate_id"),
	CONSTRAINT "certificates_certificate_number_unique" UNIQUE("certificate_number")
);
--> statement-breakpoint
CREATE TABLE "credential_claim_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"claim_id" integer NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"recipient_email" varchar(320) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credential_claim_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "credential_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"certificate_row_id" integer NOT NULL,
	"recipient_id" integer,
	"holder_id" integer,
	"status" "credential_claim_status" DEFAULT 'requested' NOT NULL,
	"claim_method" varchar(40) NOT NULL,
	"evidence_category" varchar(100),
	"decision_reason" text,
	"reviewed_by" integer,
	"reviewed_at" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "credential_share_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"claim_id" integer NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"allow_pdf_download" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credential_share_links_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "credential_sharing_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"claim_id" integer NOT NULL,
	"visibility" "credential_visibility" DEFAULT 'unlisted' NOT NULL,
	"pdf_download_policy" "pdf_download_policy" DEFAULT 'private' NOT NULL,
	"show_recipient_name" boolean DEFAULT false NOT NULL,
	"allow_structured_export" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "holder_authenticator_challenges" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"challenge_hash" varchar(64) NOT NULL,
	"purpose" varchar(30) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "holder_authenticator_challenges_challenge_hash_unique" UNIQUE("challenge_hash")
);
--> statement-breakpoint
CREATE TABLE "holder_authenticators" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"credential_id" text NOT NULL,
	"public_key" text NOT NULL,
	"counter" integer DEFAULT 0 NOT NULL,
	"transports" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"device_name" varchar(100),
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "holder_authenticators_credential_id_unique" UNIQUE("credential_id")
);
--> statement-breakpoint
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
CREATE TABLE "invitation_outbox" (
	"id" serial PRIMARY KEY NOT NULL,
	"claim_id" integer NOT NULL,
	"recipient_email" varchar(320) NOT NULL,
	"status" "invitation_delivery_status" DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recipient_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"issuer_id" integer NOT NULL,
	"recipient_name" varchar(255) NOT NULL,
	"institution_reference" varchar(255),
	"email" varchar(320),
	"email_verified_at" timestamp with time zone,
	"academic_details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "structured_credentials" (
	"id" serial PRIMARY KEY NOT NULL,
	"certificate_row_id" integer NOT NULL,
	"credential_json" jsonb NOT NULL,
	"credential_digest" varchar(64) NOT NULL,
	"proof_key_id" varchar(128) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"clerk_id" varchar(255) NOT NULL,
	"email" varchar(320) NOT NULL,
	"first_name" varchar(100) NOT NULL,
	"last_name" varchar(100) NOT NULL,
	"role" "user_role" NOT NULL,
	"institution_name" varchar(255),
	"avatar_data" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_clerk_id_unique" UNIQUE("clerk_id"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "bulk_import_documents" ADD CONSTRAINT "bulk_import_documents_job_id_bulk_import_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."bulk_import_jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_import_documents" ADD CONSTRAINT "bulk_import_documents_certificate_row_id_certificates_id_fk" FOREIGN KEY ("certificate_row_id") REFERENCES "public"."certificates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_import_jobs" ADD CONSTRAINT "bulk_import_jobs_issuer_id_users_id_fk" FOREIGN KEY ("issuer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificate_audit_logs" ADD CONSTRAINT "certificate_audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificate_audit_logs" ADD CONSTRAINT "certificate_audit_logs_certificate_row_id_certificates_id_fk" FOREIGN KEY ("certificate_row_id") REFERENCES "public"."certificates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_issuer_id_users_id_fk" FOREIGN KEY ("issuer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_recipient_id_recipient_records_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."recipient_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credential_claim_tokens" ADD CONSTRAINT "credential_claim_tokens_claim_id_credential_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."credential_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credential_claims" ADD CONSTRAINT "credential_claims_certificate_row_id_certificates_id_fk" FOREIGN KEY ("certificate_row_id") REFERENCES "public"."certificates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credential_claims" ADD CONSTRAINT "credential_claims_recipient_id_recipient_records_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."recipient_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credential_claims" ADD CONSTRAINT "credential_claims_holder_id_users_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credential_claims" ADD CONSTRAINT "credential_claims_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credential_share_links" ADD CONSTRAINT "credential_share_links_claim_id_credential_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."credential_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credential_sharing_settings" ADD CONSTRAINT "credential_sharing_settings_claim_id_credential_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."credential_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holder_authenticator_challenges" ADD CONSTRAINT "holder_authenticator_challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holder_authenticators" ADD CONSTRAINT "holder_authenticators_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holder_email_otps" ADD CONSTRAINT "holder_email_otps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holder_email_otps" ADD CONSTRAINT "holder_email_otps_claim_id_credential_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."credential_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation_outbox" ADD CONSTRAINT "invitation_outbox_claim_id_credential_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."credential_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipient_records" ADD CONSTRAINT "recipient_records_issuer_id_users_id_fk" FOREIGN KEY ("issuer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "structured_credentials" ADD CONSTRAINT "structured_credentials_certificate_row_id_certificates_id_fk" FOREIGN KEY ("certificate_row_id") REFERENCES "public"."certificates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bulk_import_documents_job_row_unique" ON "bulk_import_documents" USING btree ("job_id","row_number");--> statement-breakpoint
CREATE INDEX "bulk_import_documents_job_status_idx" ON "bulk_import_documents" USING btree ("job_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "bulk_import_jobs_issuer_idempotency_unique" ON "bulk_import_jobs" USING btree ("issuer_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "bulk_import_jobs_issuer_status_idx" ON "bulk_import_jobs" USING btree ("issuer_id","status");--> statement-breakpoint
CREATE INDEX "certificate_audit_logs_certificate_created_idx" ON "certificate_audit_logs" USING btree ("certificate_row_id","created_at");--> statement-breakpoint
CREATE INDEX "certificates_issuer_id_idx" ON "certificates" USING btree ("issuer_id");--> statement-breakpoint
CREATE INDEX "certificates_issuer_status_idx" ON "certificates" USING btree ("issuer_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "certificates_bulk_import_document_unique" ON "certificates" USING btree ("bulk_import_document_id");--> statement-breakpoint
CREATE INDEX "credential_claim_tokens_claim_idx" ON "credential_claim_tokens" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "credential_claim_tokens_expiry_idx" ON "credential_claim_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "credential_claims_certificate_unique" ON "credential_claims" USING btree ("certificate_row_id");--> statement-breakpoint
CREATE INDEX "credential_claims_holder_idx" ON "credential_claims" USING btree ("holder_id","status");--> statement-breakpoint
CREATE INDEX "credential_share_links_claim_idx" ON "credential_share_links" USING btree ("claim_id");--> statement-breakpoint
CREATE UNIQUE INDEX "credential_sharing_settings_claim_unique" ON "credential_sharing_settings" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "holder_authenticator_challenges_user_idx" ON "holder_authenticator_challenges" USING btree ("user_id","expires_at");--> statement-breakpoint
CREATE INDEX "holder_authenticators_user_idx" ON "holder_authenticators" USING btree ("user_id","revoked_at");--> statement-breakpoint
CREATE INDEX "holder_email_otps_user_idx" ON "holder_email_otps" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "holder_email_otps_expiry_idx" ON "holder_email_otps" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "holder_email_otps_claim_idx" ON "holder_email_otps" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "invitation_outbox_status_attempt_idx" ON "invitation_outbox" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "recipient_records_issuer_idx" ON "recipient_records" USING btree ("issuer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recipient_records_issuer_reference_unique" ON "recipient_records" USING btree ("issuer_id","institution_reference") WHERE institution_reference IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "structured_credentials_certificate_unique" ON "structured_credentials" USING btree ("certificate_row_id");