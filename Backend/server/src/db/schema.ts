
import {
  boolean,
  check,
  date,
  integer,
  index,
  jsonb,
  pgEnum,
  pgTable,
  pgSequence,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const userRole = pgEnum("user_role", [
  "admin",
  "issuer",
  "holder",
  "verifier",
]);

export const certificateStatus = pgEnum("certificate_status", [
  "pending_registration",
  "issued",
  "registration_failed",
  "revocation_pending",
  "revoked",
  "expired",
]);

export const blockchainRegistrationStatus = pgEnum(
  "blockchain_registration_status",
  ["not_submitted", "submitted", "confirmed", "failed"],
);

export const blockchainRevocationStatus = pgEnum(
  "blockchain_revocation_status",
  ["not_submitted", "submitted", "confirmed", "failed"],
);

export const credentialClaimStatus = pgEnum("credential_claim_status", [
  "requested",
  "approved",
  "claimed",
  "rejected",
]);

export const credentialVisibility = pgEnum("credential_visibility", [
  "public",
  "unlisted",
  "private",
]);

export const pdfDownloadPolicy = pgEnum("pdf_download_policy", [
  "private",
  "link",
  "public",
]);

export const bulkImportStatus = pgEnum("bulk_import_status", [
  "queued",
  "processing",
  "completed",
  "completed_with_errors",
  "failed",
]);

export const bulkDocumentStatus = pgEnum("bulk_document_status", [
  "queued",
  "validated",
  "issuing",
  "issued",
  "failed",
  "manual_review",
]);

export const bulkConsolidationStatus = pgEnum("bulk_consolidation_status", [
  "pending",
  "processing",
  "completed",
  "failed",
]);

export const bulkVerificationStatus = pgEnum("bulk_verification_status", [
  "queued",
  "processing",
  "completed",
  "completed_with_errors",
  "failed",
]);

export const bulkVerificationItemStatus = pgEnum("bulk_verification_item_status", [
  "queued",
  "processing",
  "completed",
  "failed",
]);

export const bulkVerificationFinalStatus = pgEnum("bulk_verification_final_status", [
  "VERIFIED",
  "INVALID",
  "INCONCLUSIVE",
  "MANUAL_REVIEW",
  "NOT_FOUND",
  "REVOKED",
  "EXPIRED",
]);

export const documentTemplateStatus = pgEnum("document_template_status", [
  "draft",
  "active",
  "archived",
]);

export const templateAssetType = pgEnum("template_asset_type", [
  "background",
  "logo",
  "signature",
  "image",
]);

export const issuerSigningKeyStatus = pgEnum("issuer_signing_key_status", [
  "active",
  "rotated",
  "retired",
]);

export const invitationDeliveryStatus = pgEnum("invitation_delivery_status", [
  "queued",
  "sending",
  "sent",
  "retry",
  "failed",
]);

export const issueType = pgEnum("issue_type", [
  "INCORRECT_INFORMATION",
  "NAME_CHANGE",
  "MISSING_CREDENTIAL_DETAIL",
  "CERTIFICATE_NOT_ACCESSIBLE",
  "OTHER",
]);

export const issueStatus = pgEnum("issue_status", [
  "NEW",
  "UNDER_REVIEW",
  "RESOLVED",
  "DECLINED",
]);

export const issuePriority = pgEnum("issue_priority", ["HIGH", "NORMAL"]);

export const issueReferenceSequence = pgSequence("issue_reference_seq", {
  startWith: 2048,
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  clerkId: varchar("clerk_id", { length: 255 }).notNull().unique(),
  email: varchar("email", { length: 320 }).notNull().unique(),
  firstName: varchar("first_name", { length: 100 }).notNull(),
  lastName: varchar("last_name", { length: 100 }).notNull(),
  role: userRole("role").notNull(),
  institutionName: varchar("institution_name", { length: 255 }),
  avatarData: text("avatar_data"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const issuerSigningKeys = pgTable("issuer_signing_keys", {
  id: serial("id").primaryKey(),
  issuerId: integer("issuer_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  keyResourceName: text("key_resource_name").notNull(),
  keyVersionResourceName: text("key_version_resource_name").notNull().unique(),
  algorithm: varchar("algorithm", { length: 64 }).notNull().default("EC_SIGN_ED25519"),
  publicKey: text("public_key"),
  publicKeyMultibase: text("public_key_multibase"),
  keyStatus: issuerSigningKeyStatus("key_status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("issuer_signing_keys_issuer_idx").on(table.issuerId),
  index("issuer_signing_keys_status_idx").on(table.keyStatus),
  uniqueIndex("issuer_signing_keys_one_active_per_issuer_unique")
    .on(table.issuerId)
    .where(sql`key_status = 'active'`),
]);

export const documentTemplates = pgTable("document_templates", {
  id: serial("id").primaryKey(),
  institutionId: integer("institution_id").notNull().references(() => users.id),
  createdBy: integer("created_by").notNull().references(() => users.id),
  templateName: varchar("template_name", { length: 255 }).notNull(),
  description: text("description"),
  documentType: varchar("document_type", { length: 100 }).notNull(),
  pageSize: varchar("page_size", { length: 50 }).notNull(),
  orientation: varchar("orientation", { length: 20 }).notNull(),
  pageWidth: integer("page_width").notNull(),
  pageHeight: integer("page_height").notNull(),
  status: documentTemplateStatus("status").notNull().default("draft"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("document_templates_institution_idx").on(table.institutionId),
  index("document_templates_institution_type_idx").on(table.institutionId, table.documentType),
]);

export const templateVersions = pgTable("template_versions", {
  id: serial("id").primaryKey(),
  templateId: integer("template_id").notNull().references(() => documentTemplates.id, { onDelete: "cascade" }),
  versionNumber: integer("version_number").notNull().default(1),
  layoutJson: jsonb("layout_json").$type<Record<string, unknown>>().notNull(),
  schemaJson: jsonb("schema_json").$type<Record<string, unknown>>().notNull().default({}),
  backgroundAssetId: integer("background_asset_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("template_versions_template_idx").on(table.templateId),
  uniqueIndex("template_versions_template_number_unique").on(table.templateId, table.versionNumber),
]);

export const templateAssets = pgTable("template_assets", {
  id: serial("id").primaryKey(),
  institutionId: integer("institution_id").notNull().references(() => users.id),
  templateId: integer("template_id").notNull().references(() => documentTemplates.id, { onDelete: "cascade" }),
  assetType: templateAssetType("asset_type").notNull(),
  originalFilename: varchar("original_filename", { length: 255 }).notNull(),
  storagePath: text("storage_path").notNull(),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  fileSize: integer("file_size").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("template_assets_template_idx").on(table.templateId),
  index("template_assets_institution_idx").on(table.institutionId),
]);

export const certificates = pgTable("certificates", {
  id: serial("id").primaryKey(),
  certificateId: varchar("certificate_id", { length: 100 }).notNull().unique(),
  bulkImportDocumentId: integer("bulk_import_document_id"),
  templateVersionId: integer("template_version_id").references(() => templateVersions.id),
  certificateNumber: varchar("certificate_number", { length: 100 }).unique(),
  issuerId: integer("issuer_id").references(() => users.id),
  recipientId: integer("recipient_id").references(() => recipientRecords.id),
  studentName: varchar("student_name", { length: 255 }).notNull(),
  course: varchar("course", { length: 255 }).notNull(),
  certificateType: varchar("certificate_type", { length: 40 })
    .notNull()
    .default("custom"),
  title: varchar("title", { length: 255 }).notNull().default("Certificate"),
  grade: varchar("grade", { length: 50 }),
  issueDate: date("issue_date"),
  expiryDate: date("expiry_date"),
  status: certificateStatus("status")
    .notNull()
    .default("registration_failed"),
  storageKey: text("storage_key"),
  fileMimeType: varchar("file_mime_type", { length: 100 }),
  fileSize: integer("file_size"),
  certificateHash: text("certificate_hash").notNull(),
  qrTokenVersion: integer("qr_token_version").notNull().default(1),
  verificationUrl: text("verification_url"),
  blockchainNetwork: varchar("blockchain_network", { length: 100 }),
  contractAddress: varchar("contract_address", { length: 255 }),
  blockchainTxHash: text("blockchain_tx_hash"),
  blockchainBlockNumber: text("blockchain_block_number"),
  registrationStatus: blockchainRegistrationStatus("registration_status")
    .notNull()
    .default("failed"),
  revocationStatus: blockchainRevocationStatus("revocation_status")
    .notNull()
    .default("not_submitted"),
  revocationReason: text("revocation_reason"),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  issuedAt: timestamp("issued_at").defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("certificates_issuer_id_idx").on(table.issuerId),
  index("certificates_issuer_status_idx").on(table.issuerId, table.status),
  uniqueIndex("certificates_bulk_import_document_unique").on(table.bulkImportDocumentId),
]);

export const issues = pgTable("issues", {
  id: serial("id").primaryKey(),
  referenceNo: varchar("reference_no", { length: 24 })
    .notNull()
    .unique()
    .default(sql`'ISS-' || lpad(nextval('issue_reference_seq')::text, 4, '0')`),
  certificateRowId: integer("certificate_row_id")
    .notNull()
    .references(() => certificates.id),
  holderId: integer("holder_id").notNull().references(() => users.id),
  issuerId: integer("issuer_id").notNull().references(() => users.id),
  issueType: issueType("issue_type").notNull(),
  description: varchar("description", { length: 500 }).notNull(),
  status: issueStatus("status").notNull().default("NEW"),
  priority: issuePriority("priority").notNull().default("NORMAL"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("issues_holder_created_idx").on(table.holderId, table.createdAt),
  index("issues_issuer_created_idx").on(table.issuerId, table.createdAt),
  index("issues_issuer_status_created_idx").on(
    table.issuerId,
    table.status,
    table.createdAt,
  ),
  index("issues_certificate_type_status_idx").on(
    table.certificateRowId,
    table.issueType,
    table.status,
  ),
]);

export const issueAttachments = pgTable("issue_attachments", {
  id: serial("id").primaryKey(),
  issueId: integer("issue_id")
    .notNull()
    .references(() => issues.id, { onDelete: "cascade" }),
  storageKey: text("storage_key").notNull().unique(),
  fileName: varchar("file_name", { length: 255 }).notNull(),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  size: integer("size").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("issue_attachments_issue_idx").on(table.issueId),
  check(
    "issue_attachments_size_check",
    sql`${table.size} > 0 AND ${table.size} <= 10485760`,
  ),
]);

export const issueActivities = pgTable("issue_activities", {
  id: serial("id").primaryKey(),
  issueId: integer("issue_id")
    .notNull()
    .references(() => issues.id, { onDelete: "cascade" }),
  label: varchar("label", { length: 120 }).notNull(),
  note: varchar("note", { length: 500 }),
  actorId: integer("actor_id").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("issue_activities_issue_created_idx").on(table.issueId, table.createdAt),
]);

export const recipientRecords = pgTable("recipient_records", {
  id: serial("id").primaryKey(),
  issuerId: integer("issuer_id")
    .notNull()
    .references(() => users.id),
  recipientName: varchar("recipient_name", { length: 255 }).notNull(),
  institutionReference: varchar("institution_reference", { length: 255 }),
  email: varchar("email", { length: 320 }),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  academicDetails: jsonb("academic_details").$type<Record<string, string | number | null>>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("recipient_records_issuer_idx").on(table.issuerId),
  uniqueIndex("recipient_records_issuer_reference_unique")
    .on(table.issuerId, table.institutionReference)
    .where(sql`institution_reference IS NOT NULL`),
]);

export const credentialClaims = pgTable("credential_claims", {
  id: serial("id").primaryKey(),
  certificateRowId: integer("certificate_row_id")
    .notNull()
    .references(() => certificates.id),
  recipientId: integer("recipient_id").references(() => recipientRecords.id),
  holderId: integer("holder_id").references(() => users.id),
  status: credentialClaimStatus("status").notNull().default("requested"),
  claimMethod: varchar("claim_method", { length: 40 }).notNull(),
  evidenceCategory: varchar("evidence_category", { length: 100 }),
  decisionReason: text("decision_reason"),
  reviewedBy: integer("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  uniqueIndex("credential_claims_certificate_unique").on(table.certificateRowId),
  index("credential_claims_holder_idx").on(table.holderId, table.status),
]);

export const claimEvidenceFiles = pgTable("claim_evidence_files", {
  id: serial("id").primaryKey(),
  claimId: integer("claim_id")
    .notNull()
    .references(() => credentialClaims.id, { onDelete: "cascade" }),
  proofType: varchar("proof_type", { length: 40 }).notNull(),
  storageKey: text("storage_key").notNull().unique(),
  fileName: varchar("file_name", { length: 255 }).notNull(),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  size: integer("size").notNull(),
  sha256: varchar("sha256", { length: 64 }).notNull(),
  note: varchar("note", { length: 500 }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("claim_evidence_files_claim_idx").on(table.claimId),
  check(
    "claim_evidence_files_size_check",
    sql`${table.size} > 0 AND ${table.size} <= 10485760`,
  ),
]);

export const credentialClaimTokens = pgTable("credential_claim_tokens", {
  id: serial("id").primaryKey(),
  claimId: integer("claim_id")
    .notNull()
    .references(() => credentialClaims.id),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  claimCodeHash: varchar("claim_code_hash", { length: 64 }),
  recipientEmail: varchar("recipient_email", { length: 320 }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  uniqueIndex("credential_claim_tokens_code_unique")
    .on(table.claimCodeHash)
    .where(sql`claim_code_hash IS NOT NULL`),
  index("credential_claim_tokens_claim_idx").on(table.claimId),
  index("credential_claim_tokens_expiry_idx").on(table.expiresAt),
]);

export const invitationOutbox = pgTable("invitation_outbox", {
  id: serial("id").primaryKey(),
  claimId: integer("claim_id")
    .notNull()
    .references(() => credentialClaims.id),
  recipientEmail: varchar("recipient_email", { length: 320 }).notNull(),
  status: invitationDeliveryStatus("status").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("invitation_outbox_status_attempt_idx").on(
    table.status,
    table.nextAttemptAt,
  ),
]);

export const credentialSharingSettings = pgTable("credential_sharing_settings", {
  id: serial("id").primaryKey(),
  claimId: integer("claim_id")
    .notNull()
    .references(() => credentialClaims.id),
  visibility: credentialVisibility("visibility").notNull().default("unlisted"),
  pdfDownloadPolicy: pdfDownloadPolicy("pdf_download_policy")
    .notNull()
    .default("private"),
  showRecipientName: boolean("show_recipient_name").notNull().default(false),
  allowStructuredExport: boolean("allow_structured_export").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  uniqueIndex("credential_sharing_settings_claim_unique").on(table.claimId),
]);

export const credentialShareLinks = pgTable("credential_share_links", {
  id: serial("id").primaryKey(),
  claimId: integer("claim_id")
    .notNull()
    .references(() => credentialClaims.id),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  allowPdfDownload: boolean("allow_pdf_download").notNull().default(false),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("credential_share_links_claim_idx").on(table.claimId),
]);

export const bulkImportJobs = pgTable("bulk_import_jobs", {
  id: serial("id").primaryKey(),
  issuerId: integer("issuer_id")
    .notNull()
    .references(() => users.id),
  idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull(),
  status: bulkImportStatus("status").notNull().default("queued"),
  totalDocuments: integer("total_documents").notNull().default(0),
  completedDocuments: integer("completed_documents").notNull().default(0),
  failedDocuments: integer("failed_documents").notNull().default(0),
  consolidationStatus: bulkConsolidationStatus("consolidation_status")
    .notNull()
    .default("pending"),
  consolidatedStorageKey: text("consolidated_storage_key"),
  consolidatedFilename: varchar("consolidated_filename", { length: 255 }),
  consolidatedHash: varchar("consolidated_hash", { length: 64 }),
  consolidatedSize: integer("consolidated_size"),
  consolidatedPageCount: integer("consolidated_page_count"),
  consolidationError: text("consolidation_error"),
  consolidationStartedAt: timestamp("consolidation_started_at", {
    withTimezone: true,
  }),
  consolidatedAt: timestamp("consolidated_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  uniqueIndex("bulk_import_jobs_issuer_idempotency_unique").on(
    table.issuerId,
    table.idempotencyKey,
  ),
  index("bulk_import_jobs_issuer_status_idx").on(table.issuerId, table.status),
  index("bulk_import_jobs_consolidation_status_idx").on(
    table.status,
    table.consolidationStatus,
  ),
]);

export const bulkImportDocuments = pgTable("bulk_import_documents", {
  id: serial("id").primaryKey(),
  jobId: integer("job_id")
    .notNull()
    .references(() => bulkImportJobs.id),
  rowNumber: integer("row_number").notNull(),
  status: bulkDocumentStatus("status").notNull().default("queued"),
  input: jsonb("input").$type<Record<string, string | null>>().notNull(),
  certificateRowId: integer("certificate_row_id").references(() => certificates.id),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  uniqueIndex("bulk_import_documents_job_row_unique").on(table.jobId, table.rowNumber),
  index("bulk_import_documents_job_status_idx").on(table.jobId, table.status),
]);

export const bulkVerificationJobs = pgTable("bulk_verification_jobs", {
  id: serial("id").primaryKey(),
  verifierId: integer("verifier_id")
    .notNull()
    .references(() => users.id),
  idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull(),
  originalStorageKey: text("original_storage_key").notNull(),
  originalFilename: varchar("original_filename", { length: 255 }).notNull(),
  originalHash: varchar("original_hash", { length: 64 }).notNull(),
  originalSize: integer("original_size").notNull(),
  totalCount: integer("total_count").notNull().default(0),
  processedCount: integer("processed_count").notNull().default(0),
  verifiedCount: integer("verified_count").notNull().default(0),
  invalidCount: integer("invalid_count").notNull().default(0),
  inconclusiveCount: integer("inconclusive_count").notNull().default(0),
  manualReviewCount: integer("manual_review_count").notNull().default(0),
  notFoundCount: integer("not_found_count").notNull().default(0),
  revokedCount: integer("revoked_count").notNull().default(0),
  expiredCount: integer("expired_count").notNull().default(0),
  status: bulkVerificationStatus("status").notNull().default("queued"),
  failureMessage: text("failure_message"),
  processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("bulk_verification_jobs_verifier_idempotency_unique").on(
    table.verifierId,
    table.idempotencyKey,
  ),
  index("bulk_verification_jobs_verifier_status_idx").on(table.verifierId, table.status),
]);

export const bulkVerificationItems = pgTable("bulk_verification_items", {
  id: serial("id").primaryKey(),
  jobId: integer("job_id")
    .notNull()
    .references(() => bulkVerificationJobs.id),
  pageNumber: integer("page_number").notNull(),
  status: bulkVerificationItemStatus("status").notNull().default("queued"),
  finalStatus: bulkVerificationFinalStatus("final_status"),
  holderName: varchar("holder_name", { length: 255 }),
  certificateNumber: varchar("certificate_number", { length: 255 }),
  issuerName: varchar("issuer_name", { length: 255 }),
  extracted: jsonb("extracted").$type<Record<string, unknown>>().notNull().default({}),
  ocrStatus: varchar("ocr_status", { length: 32 }).notNull().default("pending"),
  ocrConfidence: text("ocr_confidence"),
  databaseResult: varchar("database_result", { length: 32 }),
  blockchainResult: varchar("blockchain_result", { length: 32 }),
  reason: text("reason"),
  error: text("error"),
  processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  processingDurationMs: integer("processing_duration_ms"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("bulk_verification_items_job_page_unique").on(table.jobId, table.pageNumber),
  index("bulk_verification_items_job_status_idx").on(table.jobId, table.status),
]);

export const holderAuthenticators = pgTable("holder_authenticators", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  credentialId: text("credential_id").notNull().unique(),
  publicKey: text("public_key").notNull(),
  counter: integer("counter").notNull().default(0),
  transports: jsonb("transports").$type<string[]>().notNull().default([]),
  deviceName: varchar("device_name", { length: 100 }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("holder_authenticators_user_idx").on(table.userId, table.revokedAt),
]);

export const holderAuthenticatorChallenges = pgTable("holder_authenticator_challenges", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  challengeHash: varchar("challenge_hash", { length: 64 }).notNull().unique(),
  purpose: varchar("purpose", { length: 30 }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("holder_authenticator_challenges_user_idx").on(table.userId, table.expiresAt),
]);

// Email OTP verification for new holder certificate claims.
export const holderEmailOtps = pgTable("holder_email_otps", {
  id: serial("id").primaryKey(),

  userId: integer("user_id")
    .notNull()
    .references(() => users.id),

  otpHash: varchar("otp_hash", { length: 64 }).notNull(),

  proofHash: varchar("proof_hash", { length: 64 }),

  claimId: integer("claim_id")
    .references(() => credentialClaims.id),

  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),

  proofExpiresAt: timestamp("proof_expires_at", { withTimezone: true }),

  attempts: integer("attempts").notNull().default(0),

  verifiedAt: timestamp("verified_at", { withTimezone: true }),

  consumedAt: timestamp("consumed_at", { withTimezone: true }),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("holder_email_otps_user_idx").on(table.userId, table.createdAt),
  index("holder_email_otps_expiry_idx").on(table.expiresAt),
  index("holder_email_otps_claim_idx").on(table.claimId),
]);

export const structuredCredentials = pgTable("structured_credentials", {
  id: serial("id").primaryKey(),
  certificateRowId: integer("certificate_row_id")
    .notNull()
    .references(() => certificates.id),
  credentialJson: jsonb("credential_json").$type<Record<string, unknown>>().notNull(),
  credentialDigest: varchar("credential_digest", { length: 64 }).notNull(),
  proofKeyId: varchar("proof_key_id", { length: 128 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  uniqueIndex("structured_credentials_certificate_unique").on(table.certificateRowId),
]);

export const certificateAuditLogs = pgTable("certificate_audit_logs", {
  id: serial("id").primaryKey(),
  actorId: integer("actor_id").references(() => users.id),
  certificateRowId: integer("certificate_row_id").references(
    () => certificates.id,
  ),
  action: varchar("action", { length: 100 }).notNull(),
  metadata: jsonb("metadata").$type<Record<string, string | number | null>>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("certificate_audit_logs_certificate_created_idx").on(
    table.certificateRowId,
    table.createdAt,
  ),
]);

export const verificationReports = pgTable("verification_reports", {
  id: serial("id").primaryKey(),
  reportRef: varchar("report_ref", { length: 32 }).notNull().unique(),
  verifierId: integer("verifier_id")
    .notNull()
    .references(() => users.id),
  certificateRowId: integer("certificate_row_id").references(() => certificates.id),
  certificateId: varchar("certificate_id", { length: 100 }),
  issuerId: integer("issuer_id").references(() => users.id),
  holderId: integer("holder_id").references(() => users.id),
  verificationMode: varchar("verification_mode", { length: 24 }).notNull(),
  status: varchar("status", { length: 40 }).notNull(),
  overallOutcome: varchar("overall_outcome", { length: 32 }).notNull(),
  authenticityScore: integer("authenticity_score"),
  riskScore: integer("risk_score"),
  studentName: varchar("student_name", { length: 255 }),
  certificateTitle: varchar("certificate_title", { length: 255 }),
  institutionName: varchar("institution_name", { length: 255 }),
  verifierNote: text("verifier_note"),
  reportJson: jsonb("report_json").$type<Record<string, unknown>>().notNull(),
  sentTo: varchar("sent_to", { length: 16 }).notNull().default("none"),
  sentToHolderAt: timestamp("sent_to_holder_at", { withTimezone: true }),
  sentToIssuerAt: timestamp("sent_to_issuer_at", { withTimezone: true }),
  issuerStatus: varchar("issuer_status", { length: 24 }).notNull().default("open"),
  isSaved: boolean("is_saved").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  index("verification_reports_verifier_created_idx").on(table.verifierId, table.createdAt),
  index("verification_reports_verifier_saved_idx").on(table.verifierId, table.isSaved),
  index("verification_reports_issuer_sent_idx").on(table.issuerId, table.sentToIssuerAt),
  index("verification_reports_holder_sent_idx").on(table.holderId, table.sentToHolderAt),
  index("verification_reports_certificate_idx").on(table.certificateRowId),
]);
