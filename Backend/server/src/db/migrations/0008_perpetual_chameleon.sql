CREATE TYPE "public"."issue_priority" AS ENUM('HIGH', 'NORMAL');--> statement-breakpoint
CREATE TYPE "public"."issue_status" AS ENUM('NEW', 'UNDER_REVIEW', 'RESOLVED', 'DECLINED');--> statement-breakpoint
CREATE TYPE "public"."issue_type" AS ENUM('INCORRECT_INFORMATION', 'NAME_CHANGE', 'MISSING_CREDENTIAL_DETAIL', 'CERTIFICATE_NOT_ACCESSIBLE', 'OTHER');--> statement-breakpoint
CREATE SEQUENCE "public"."issue_reference_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 2048 CACHE 1;--> statement-breakpoint
CREATE TABLE "issue_activities" (
	"id" serial PRIMARY KEY NOT NULL,
	"issue_id" integer NOT NULL,
	"label" varchar(120) NOT NULL,
	"note" varchar(500),
	"actor_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "issue_attachments" (
	"id" serial PRIMARY KEY NOT NULL,
	"issue_id" integer NOT NULL,
	"storage_key" text NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"mime_type" varchar(100) NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "issue_attachments_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "issue_attachments_size_check" CHECK ("issue_attachments"."size" > 0 AND "issue_attachments"."size" <= 10485760)
);
--> statement-breakpoint
CREATE TABLE "issues" (
	"id" serial PRIMARY KEY NOT NULL,
	"reference_no" varchar(24) DEFAULT 'ISS-' || lpad(nextval('issue_reference_seq')::text, 4, '0') NOT NULL,
	"certificate_row_id" integer NOT NULL,
	"holder_id" integer NOT NULL,
	"issuer_id" integer NOT NULL,
	"issue_type" "issue_type" NOT NULL,
	"description" varchar(500) NOT NULL,
	"status" "issue_status" DEFAULT 'NEW' NOT NULL,
	"priority" "issue_priority" DEFAULT 'NORMAL' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "issues_reference_no_unique" UNIQUE("reference_no")
);
--> statement-breakpoint
ALTER TABLE "issue_activities" ADD CONSTRAINT "issue_activities_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_activities" ADD CONSTRAINT "issue_activities_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_attachments" ADD CONSTRAINT "issue_attachments_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_certificate_row_id_certificates_id_fk" FOREIGN KEY ("certificate_row_id") REFERENCES "public"."certificates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_holder_id_users_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_issuer_id_users_id_fk" FOREIGN KEY ("issuer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "issue_activities_issue_created_idx" ON "issue_activities" USING btree ("issue_id","created_at");--> statement-breakpoint
CREATE INDEX "issue_attachments_issue_idx" ON "issue_attachments" USING btree ("issue_id");--> statement-breakpoint
CREATE INDEX "issues_holder_created_idx" ON "issues" USING btree ("holder_id","created_at");--> statement-breakpoint
CREATE INDEX "issues_issuer_created_idx" ON "issues" USING btree ("issuer_id","created_at");--> statement-breakpoint
CREATE INDEX "issues_issuer_status_created_idx" ON "issues" USING btree ("issuer_id","status","created_at");--> statement-breakpoint
CREATE INDEX "issues_certificate_type_status_idx" ON "issues" USING btree ("certificate_row_id","issue_type","status");