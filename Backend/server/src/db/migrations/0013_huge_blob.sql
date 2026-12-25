CREATE TYPE "public"."bulk_verification_final_status" AS ENUM('VERIFIED', 'INVALID', 'INCONCLUSIVE', 'MANUAL_REVIEW', 'NOT_FOUND', 'REVOKED', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."bulk_verification_item_status" AS ENUM('queued', 'processing', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."bulk_verification_status" AS ENUM('queued', 'processing', 'completed', 'completed_with_errors', 'failed');--> statement-breakpoint
CREATE TABLE "bulk_verification_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"job_id" integer NOT NULL,
	"page_number" integer NOT NULL,
	"status" "bulk_verification_item_status" DEFAULT 'queued' NOT NULL,
	"final_status" "bulk_verification_final_status",
	"holder_name" varchar(255),
	"certificate_number" varchar(255),
	"issuer_name" varchar(255),
	"extracted" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ocr_status" varchar(32) DEFAULT 'pending' NOT NULL,
	"ocr_confidence" text,
	"database_result" varchar(32),
	"blockchain_result" varchar(32),
	"reason" text,
	"error" text,
	"processing_started_at" timestamp with time zone,
	"processed_at" timestamp with time zone,
	"processing_duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bulk_verification_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"verifier_id" integer NOT NULL,
	"idempotency_key" varchar(128) NOT NULL,
	"original_storage_key" text NOT NULL,
	"original_filename" varchar(255) NOT NULL,
	"original_hash" varchar(64) NOT NULL,
	"original_size" integer NOT NULL,
	"total_count" integer DEFAULT 0 NOT NULL,
	"processed_count" integer DEFAULT 0 NOT NULL,
	"verified_count" integer DEFAULT 0 NOT NULL,
	"invalid_count" integer DEFAULT 0 NOT NULL,
	"inconclusive_count" integer DEFAULT 0 NOT NULL,
	"manual_review_count" integer DEFAULT 0 NOT NULL,
	"not_found_count" integer DEFAULT 0 NOT NULL,
	"revoked_count" integer DEFAULT 0 NOT NULL,
	"expired_count" integer DEFAULT 0 NOT NULL,
	"status" "bulk_verification_status" DEFAULT 'queued' NOT NULL,
	"failure_message" text,
	"processing_started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification_reports" (
	"id" serial PRIMARY KEY NOT NULL,
	"report_ref" varchar(32) NOT NULL,
	"verifier_id" integer NOT NULL,
	"certificate_row_id" integer,
	"certificate_id" varchar(100),
	"issuer_id" integer,
	"holder_id" integer,
	"verification_mode" varchar(24) NOT NULL,
	"status" varchar(40) NOT NULL,
	"overall_outcome" varchar(32) NOT NULL,
	"authenticity_score" integer,
	"risk_score" integer,
	"student_name" varchar(255),
	"certificate_title" varchar(255),
	"institution_name" varchar(255),
	"verifier_note" text,
	"report_json" jsonb NOT NULL,
	"sent_to" varchar(16) DEFAULT 'none' NOT NULL,
	"sent_to_holder_at" timestamp with time zone,
	"sent_to_issuer_at" timestamp with time zone,
	"issuer_status" varchar(24) DEFAULT 'open' NOT NULL,
	"is_saved" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "verification_reports_report_ref_unique" UNIQUE("report_ref")
);
--> statement-breakpoint
ALTER TABLE "bulk_verification_items" ADD CONSTRAINT "bulk_verification_items_job_id_bulk_verification_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."bulk_verification_jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bulk_verification_jobs" ADD CONSTRAINT "bulk_verification_jobs_verifier_id_users_id_fk" FOREIGN KEY ("verifier_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_verifier_id_users_id_fk" FOREIGN KEY ("verifier_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_certificate_row_id_certificates_id_fk" FOREIGN KEY ("certificate_row_id") REFERENCES "public"."certificates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_issuer_id_users_id_fk" FOREIGN KEY ("issuer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_holder_id_users_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bulk_verification_items_job_page_unique" ON "bulk_verification_items" USING btree ("job_id","page_number");--> statement-breakpoint
CREATE INDEX "bulk_verification_items_job_status_idx" ON "bulk_verification_items" USING btree ("job_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "bulk_verification_jobs_verifier_idempotency_unique" ON "bulk_verification_jobs" USING btree ("verifier_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "bulk_verification_jobs_verifier_status_idx" ON "bulk_verification_jobs" USING btree ("verifier_id","status");--> statement-breakpoint
CREATE INDEX "verification_reports_verifier_created_idx" ON "verification_reports" USING btree ("verifier_id","created_at");--> statement-breakpoint
CREATE INDEX "verification_reports_verifier_saved_idx" ON "verification_reports" USING btree ("verifier_id","is_saved");--> statement-breakpoint
CREATE INDEX "verification_reports_issuer_sent_idx" ON "verification_reports" USING btree ("issuer_id","sent_to_issuer_at");--> statement-breakpoint
CREATE INDEX "verification_reports_holder_sent_idx" ON "verification_reports" USING btree ("holder_id","sent_to_holder_at");--> statement-breakpoint
CREATE INDEX "verification_reports_certificate_idx" ON "verification_reports" USING btree ("certificate_row_id");