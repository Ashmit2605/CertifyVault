CREATE TYPE "public"."bulk_consolidation_status" AS ENUM('pending', 'processing', 'completed', 'failed');--> statement-breakpoint
ALTER TABLE "bulk_import_jobs" ADD COLUMN "consolidation_status" "bulk_consolidation_status" DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "bulk_import_jobs" ADD COLUMN "consolidated_storage_key" text;--> statement-breakpoint
ALTER TABLE "bulk_import_jobs" ADD COLUMN "consolidated_filename" varchar(255);--> statement-breakpoint
ALTER TABLE "bulk_import_jobs" ADD COLUMN "consolidated_hash" varchar(64);--> statement-breakpoint
ALTER TABLE "bulk_import_jobs" ADD COLUMN "consolidated_size" integer;--> statement-breakpoint
ALTER TABLE "bulk_import_jobs" ADD COLUMN "consolidated_page_count" integer;--> statement-breakpoint
ALTER TABLE "bulk_import_jobs" ADD COLUMN "consolidation_error" text;--> statement-breakpoint
ALTER TABLE "bulk_import_jobs" ADD COLUMN "consolidation_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bulk_import_jobs" ADD COLUMN "consolidated_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "bulk_import_jobs_consolidation_status_idx" ON "bulk_import_jobs" USING btree ("status","consolidation_status");