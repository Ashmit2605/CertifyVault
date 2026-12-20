CREATE TYPE "issue_type" AS ENUM (
  'INCORRECT_INFORMATION',
  'NAME_CHANGE',
  'MISSING_CREDENTIAL_DETAIL',
  'CERTIFICATE_NOT_ACCESSIBLE',
  'OTHER'
);
--> statement-breakpoint
CREATE TYPE "issue_status" AS ENUM ('NEW', 'UNDER_REVIEW', 'RESOLVED', 'DECLINED');
--> statement-breakpoint
CREATE TYPE "issue_priority" AS ENUM ('HIGH', 'NORMAL');
--> statement-breakpoint
CREATE SEQUENCE "issue_reference_seq" START WITH 2048 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;
--> statement-breakpoint
CREATE TABLE "issues" (
  "id" serial PRIMARY KEY NOT NULL,
  "reference_no" varchar(24) DEFAULT 'ISS-' || lpad(nextval('issue_reference_seq')::text, 4, '0') NOT NULL,
  "certificate_row_id" integer NOT NULL REFERENCES "certificates"("id"),
  "holder_id" integer NOT NULL REFERENCES "users"("id"),
  "issuer_id" integer NOT NULL REFERENCES "users"("id"),
  "issue_type" "issue_type" NOT NULL,
  "description" varchar(500) NOT NULL,
  "status" "issue_status" DEFAULT 'NEW' NOT NULL,
  "priority" "issue_priority" DEFAULT 'NORMAL' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "issues_reference_no_unique" UNIQUE ("reference_no")
);
--> statement-breakpoint
CREATE TABLE "issue_attachments" (
  "id" serial PRIMARY KEY NOT NULL,
  "issue_id" integer NOT NULL REFERENCES "issues"("id") ON DELETE CASCADE,
  "storage_key" text NOT NULL,
  "file_name" varchar(255) NOT NULL,
  "mime_type" varchar(100) NOT NULL,
  "size" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "issue_attachments_storage_key_unique" UNIQUE ("storage_key"),
  CONSTRAINT "issue_attachments_size_check" CHECK ("size" > 0 AND "size" <= 10485760)
);
--> statement-breakpoint
CREATE TABLE "issue_activities" (
  "id" serial PRIMARY KEY NOT NULL,
  "issue_id" integer NOT NULL REFERENCES "issues"("id") ON DELETE CASCADE,
  "label" varchar(120) NOT NULL,
  "note" varchar(500),
  "actor_id" integer NOT NULL REFERENCES "users"("id"),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "issues_holder_created_idx" ON "issues" ("holder_id", "created_at");
--> statement-breakpoint
CREATE INDEX "issues_issuer_created_idx" ON "issues" ("issuer_id", "created_at");
--> statement-breakpoint
CREATE INDEX "issues_issuer_status_created_idx" ON "issues" ("issuer_id", "status", "created_at");
--> statement-breakpoint
CREATE INDEX "issues_certificate_type_status_idx" ON "issues" ("certificate_row_id", "issue_type", "status");
--> statement-breakpoint
CREATE INDEX "issue_attachments_issue_idx" ON "issue_attachments" ("issue_id");
--> statement-breakpoint
CREATE INDEX "issue_activities_issue_created_idx" ON "issue_activities" ("issue_id", "created_at");
