DO $$ BEGIN
	CREATE TYPE "public"."document_template_status" AS ENUM('draft', 'active', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	CREATE TYPE "public"."template_asset_type" AS ENUM('background', 'logo', 'signature', 'image');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"institution_id" integer NOT NULL,
	"created_by" integer NOT NULL,
	"template_name" varchar(255) NOT NULL,
	"description" text,
	"document_type" varchar(100) NOT NULL,
	"page_size" varchar(50) NOT NULL,
	"orientation" varchar(20) NOT NULL,
	"page_width" integer NOT NULL,
	"page_height" integer NOT NULL,
	"status" "document_template_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "template_assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"institution_id" integer NOT NULL,
	"template_id" integer NOT NULL,
	"asset_type" "template_asset_type" NOT NULL,
	"original_filename" varchar(255) NOT NULL,
	"storage_path" text NOT NULL,
	"mime_type" varchar(100) NOT NULL,
	"file_size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "template_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"template_id" integer NOT NULL,
	"version_number" integer DEFAULT 1 NOT NULL,
	"layout_json" jsonb NOT NULL,
	"schema_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"background_asset_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "document_templates" ADD CONSTRAINT "document_templates_institution_id_users_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "document_templates" ADD CONSTRAINT "document_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "template_assets" ADD CONSTRAINT "template_assets_institution_id_users_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."users"("id");
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "template_assets" ADD CONSTRAINT "template_assets_template_id_document_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."document_templates"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "template_versions" ADD CONSTRAINT "template_versions_template_id_document_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."document_templates"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_templates_institution_idx" ON "document_templates" USING btree ("institution_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_templates_institution_type_idx" ON "document_templates" USING btree ("institution_id","document_type");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "template_assets_template_idx" ON "template_assets" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "template_assets_institution_idx" ON "template_assets" USING btree ("institution_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "template_versions_template_idx" ON "template_versions" USING btree ("template_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "template_versions_template_number_unique" ON "template_versions" USING btree ("template_id","version_number");
