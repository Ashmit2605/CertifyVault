CREATE TABLE "verification_reports" (
	"id" serial PRIMARY KEY NOT NULL,
	"report_ref" varchar(32) NOT NULL UNIQUE,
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
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_verifier_id_users_id_fk" FOREIGN KEY ("verifier_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_certificate_row_id_certificates_id_fk" FOREIGN KEY ("certificate_row_id") REFERENCES "public"."certificates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_issuer_id_users_id_fk" FOREIGN KEY ("issuer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_reports" ADD CONSTRAINT "verification_reports_holder_id_users_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "verification_reports_verifier_created_idx" ON "verification_reports" USING btree ("verifier_id","created_at");--> statement-breakpoint
CREATE INDEX "verification_reports_verifier_saved_idx" ON "verification_reports" USING btree ("verifier_id","is_saved");--> statement-breakpoint
CREATE INDEX "verification_reports_issuer_sent_idx" ON "verification_reports" USING btree ("issuer_id","sent_to_issuer_at");--> statement-breakpoint
CREATE INDEX "verification_reports_holder_sent_idx" ON "verification_reports" USING btree ("holder_id","sent_to_holder_at");--> statement-breakpoint
CREATE INDEX "verification_reports_certificate_idx" ON "verification_reports" USING btree ("certificate_row_id");

