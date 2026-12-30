import assert from "node:assert/strict";
import test from "node:test";
import { getBulkVerificationKey, mapStrictStatus } from "./bulk-verification.service.js";

function report(overrides: Record<string, unknown>) {
  return {
    status: "VERIFIED_MATCH",
    reasons: [],
    disclaimer: "",
    matchedBy: [],
    uploadedDocument: {
      sha256: "a",
      format: "pdf",
      pageCount: 1,
      averageConfidence: 0.95,
      extraction: {},
      warnings: [],
    },
    originalRecord: {
      certificateId: "CV-1",
      certificateNumber: "CERT-1",
      certificateType: "certificate",
      institutionName: "Institution",
      issueDate: null,
      lifecycleStatus: "issued",
    },
    cryptographicVerification: {
      checked: true,
      vcSignature: { status: "VALID" },
      issuerIdentity: { status: "ACTIVE" },
      certificateHash: { status: "MATCH", algorithm: "SHA-256" },
      blockchain: { status: "CONFIRMED" },
      note: "",
    },
    ...overrides,
  } as any;
}

test("bulk strict status mapping never verifies unavailable blockchain results", () => {
  const result = mapStrictStatus(report({
    cryptographicVerification: {
      checked: true,
      vcSignature: { status: "VALID" },
      issuerIdentity: { status: "ACTIVE" },
      certificateHash: { status: "MATCH", algorithm: "SHA-256" },
      blockchain: { status: "UNAVAILABLE" },
      note: "",
    },
  }));
  assert.equal(result.finalStatus, "INCONCLUSIVE");
  assert.equal(result.blockchainResult, "UNAVAILABLE");
});

test("bulk strict status mapping distinguishes revoked, expired and not found", () => {
  assert.equal(mapStrictStatus(report({
    originalRecord: { ...report({}).originalRecord, lifecycleStatus: "revoked" },
  })).finalStatus, "REVOKED");
  assert.equal(mapStrictStatus(report({
    originalRecord: { ...report({}).originalRecord, lifecycleStatus: "expired" },
  })).finalStatus, "EXPIRED");
  assert.equal(mapStrictStatus(report({
    status: "ORIGINAL_NOT_FOUND",
    originalRecord: null,
  })).finalStatus, "NOT_FOUND");
});

test("bulk storage key uses the private bulk-verification namespace", () => {
  assert.equal(getBulkVerificationKey("abc123"), "bulk-verification/batch-abc123.pdf");
});
