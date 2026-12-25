CREATE TABLE "claim_evidence_files" (
	"id" serial PRIMARY KEY NOT NULL,
	"claim_id" integer NOT NULL,
	"proof_type" varchar(40) NOT NULL,
	"storage_key" text NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"mime_type" varchar(100) NOT NULL,
	"size" integer NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"note" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claim_evidence_files_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "claim_evidence_files_size_check" CHECK ("claim_evidence_files"."size" > 0 AND "claim_evidence_files"."size" <= 10485760)
);
--> statement-breakpoint
ALTER TABLE "claim_evidence_files" ADD CONSTRAINT "claim_evidence_files_claim_id_credential_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."credential_claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claim_evidence_files_claim_idx" ON "claim_evidence_files" USING btree ("claim_id");