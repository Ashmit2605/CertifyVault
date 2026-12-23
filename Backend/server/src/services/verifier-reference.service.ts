import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { certificates, structuredCredentials, users } from "../db/schema.js";
import { getCertificateProofFromChain } from "./blockchain.service.js";
import { readCertificatePdf } from "./certificate-storage.service.js";
import {
  CertificateServiceError,
  verifyCertificateRecord,
} from "./certificate.service.js";
import { verifySignedW3cCredential } from "./w3c-credential.service.js";

export interface ParsedVerificationReference {
  certificateId: string;
  qrToken: string | null;
  shareToken: string | null;
  source: "qr_url" | "credential_url" | "certificate_id";
  requestedVerificationUrl?: string;
}

export interface ReferenceVerificationReport {
  found: boolean;
  valid: boolean;
  ocrPerformed: false;
  status: string;
  certificateId: string;
  qrTokenValid: boolean | null;
  qrTokenError: string | null;
  certificate: {
    certificateId: string;
    certificateNumber: string | null;
    certificateType: string;
    title: string;
    studentName: string;
    course: string;
    grade: string | null;
    issueDate: string | null;
    expiryDate: string | null;
    lifecycleStatus: string;
    institutionName: string | null;
    issuerActive: boolean | null;
    certificateHash: string;
    blockchainNetwork: string | null;
    blockchainTxHash: string | null;
    registrationStatus: string;
    hasOriginalPdf: boolean;
  } | null;
  cryptographicChecks: {
    vcSignature: {
      status: "VALID" | "INVALID" | "NOT_AVAILABLE" | "ERROR";
      detail: string;
    };
    blockchain: {
      status:
        | "CONFIRMED"
        | "REVOKED"
        | "MISMATCH"
        | "UNCONFIRMED"
        | "UNAVAILABLE"
        | "NOT_CHECKED";
      network: string | null;
      txHash: string | null;
    };
    storedPdfHash: {
      algorithm: "SHA-256";
      expectedHash: string | null;
      integrityStatus: "MATCH" | "MISMATCH" | "UNAVAILABLE";
    };
  } | null;
  warnings: string[];
}

export function parseVerificationReferenceInput(
  rawInput: string,
  explicitToken?: string | null,
): ParsedVerificationReference {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new CertificateServiceError(
      "Enter a certificate ID or verification link.",
      400,
    );
  }

  let certificateId = trimmed;
  let qrToken: string | null = explicitToken?.trim() || null;
  let shareToken: string | null = null;
  let source: ParsedVerificationReference["source"] = "certificate_id";
  let requestedVerificationUrl: string | undefined;

  if (/^https?:\/\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new CertificateServiceError(
        "The provided verification link is not a valid URL.",
        400,
      );
    }

    const segments = url.pathname.split("/").filter(Boolean);
    const credIdx = segments.lastIndexOf("credentials");
    const verIdx = segments.lastIndexOf("verification");

    if (verIdx >= 0 && segments[verIdx + 1]) {
      certificateId = decodeURIComponent(segments[verIdx + 1]!);
      qrToken = qrToken ?? (url.searchParams.get("token")?.trim() || null);
      source = "qr_url";
      const cleanUrl = new URL(url.toString());
      cleanUrl.searchParams.delete("token");
      requestedVerificationUrl = cleanUrl.toString();
    } else if (credIdx >= 0 && segments[credIdx + 1]) {
      certificateId = decodeURIComponent(segments[credIdx + 1]!);
      shareToken = url.searchParams.get("share")?.trim() || null;
      source = "credential_url";
    } else {
      throw new CertificateServiceError(
        "Paste a valid CertifyVault verification link, credential URL, or certificate ID.",
        400,
      );
    }
  } else if (qrToken) {
    source = "qr_url";
  }

  certificateId = certificateId.trim().toUpperCase();
  if (!/^[A-Z0-9-]{6,100}$/.test(certificateId)) {
    throw new CertificateServiceError("Certificate ID format is invalid.", 400);
  }

  return {
    certificateId,
    qrToken,
    shareToken,
    source,
    ...(requestedVerificationUrl ? { requestedVerificationUrl } : {}),
  };
}

export async function verifyByReference(
  rawReference: string,
  explicitToken?: string | null,
): Promise<ReferenceVerificationReport> {
  const parsed = parseVerificationReferenceInput(rawReference, explicitToken);
  const warnings: string[] = [];

  const [row] = await db
    .select({
      certificateId: certificates.certificateId,
      certificateNumber: certificates.certificateNumber,
      certificateType: certificates.certificateType,
      title: certificates.title,
      studentName: certificates.studentName,
      course: certificates.course,
      grade: certificates.grade,
      issueDate: certificates.issueDate,
      expiryDate: certificates.expiryDate,
      status: certificates.status,
      storageKey: certificates.storageKey,
      certificateHash: certificates.certificateHash,
      institutionName: users.institutionName,
      issuerActive: users.isActive,
      blockchainNetwork: certificates.blockchainNetwork,
      blockchainTxHash: certificates.blockchainTxHash,
      contractAddress: certificates.contractAddress,
      registrationStatus: certificates.registrationStatus,
      credentialJson: structuredCredentials.credentialJson,
      credentialDigest: structuredCredentials.credentialDigest,
    })
    .from(certificates)
    .leftJoin(users, eq(certificates.issuerId, users.id))
    .leftJoin(
      structuredCredentials,
      eq(structuredCredentials.certificateRowId, certificates.id),
    )
    .where(eq(certificates.certificateId, parsed.certificateId))
    .limit(1);

  if (!row) {
    return {
      found: false,
      valid: false,
      ocrPerformed: false,
      status: "not_found",
      certificateId: parsed.certificateId,
      qrTokenValid: parsed.qrToken ? false : null,
      qrTokenError: parsed.qrToken
        ? "No institutional certificate matches this verification token."
        : null,
      certificate: null,
      cryptographicChecks: null,
      warnings: ["No certificate record exists for this reference in CertifyVault."],
    };
  }

  // Validate signed QR/verification token if present (no OCR)
  let qrTokenValid: boolean | null = null;
  let qrTokenError: string | null = null;
  if (parsed.qrToken) {
    try {
      await verifyCertificateRecord(
        row.certificateId,
        parsed.qrToken,
        parsed.requestedVerificationUrl,
      );
      qrTokenValid = true;
    } catch (error) {
      qrTokenValid = false;
      qrTokenError =
        error instanceof Error
          ? error.message
          : "Signed verification token validation failed.";
      warnings.push(qrTokenError);
    }
  }

  // Check stored original PDF SHA-256 integrity
  let integrityStatus: "MATCH" | "MISMATCH" | "UNAVAILABLE" = "UNAVAILABLE";
  if (row.storageKey) {
    try {
      const pdf = await readCertificatePdf(row.storageKey, row.certificateHash);
      const actualHash = createHash("sha256").update(pdf).digest("hex");
      integrityStatus =
        actualHash.toLowerCase() === row.certificateHash.toLowerCase()
          ? "MATCH"
          : "MISMATCH";
    } catch {
      integrityStatus = "MISMATCH";
      warnings.push(
        "The stored original PDF could not be retrieved or failed its SHA-256 integrity check.",
      );
    }
  } else {
    warnings.push("No stored original PDF is attached to this certificate record.");
  }

  // Independent W3C VC signature verification
  let vcSignature: {
    status: "VALID" | "INVALID" | "NOT_AVAILABLE" | "ERROR";
    detail: string;
  } = {
    status: "NOT_AVAILABLE",
    detail: "No signed W3C credential is stored for this record.",
  };
  if (row.credentialJson) {
    try {
      const ok = await verifySignedW3cCredential(
        row.credentialJson,
        row.credentialDigest ?? undefined,
      );
      vcSignature = {
        status: ok ? "VALID" : "INVALID",
        detail: ok
          ? "W3C EdDSA Data Integrity proof verified."
          : "W3C credential signature verification failed.",
      };
    } catch {
      vcSignature = {
        status: "ERROR",
        detail: "Could not evaluate W3C credential signature.",
      };
    }
  }

  // Independent blockchain verification
  let blockchainStatus:
    | "CONFIRMED"
    | "REVOKED"
    | "MISMATCH"
    | "UNCONFIRMED"
    | "UNAVAILABLE"
    | "NOT_CHECKED" = "NOT_CHECKED";
  if (row.status === "revoked") {
    blockchainStatus = "REVOKED";
  } else if (
    row.registrationStatus !== "confirmed" ||
    !row.blockchainNetwork ||
    !row.contractAddress
  ) {
    blockchainStatus = "UNCONFIRMED";
    warnings.push("Blockchain registration is not yet confirmed for this certificate.");
  } else {
    try {
      const proof = await getCertificateProofFromChain(row.certificateId);
      const expectedHash = `0x${row.certificateHash}`.toLowerCase();
      if (proof.revoked) {
        blockchainStatus = "REVOKED";
      } else if (proof.fileHash.toLowerCase() === expectedHash) {
        blockchainStatus = "CONFIRMED";
      } else {
        blockchainStatus = "MISMATCH";
        warnings.push("On-chain hash does not match the institutional certificate hash.");
      }
    } catch {
      blockchainStatus = "UNAVAILABLE";
      warnings.push("Blockchain RPC check is currently unavailable.");
    }
  }

  const isExpired =
    row.status === "expired" ||
    (row.expiryDate !== null &&
      row.expiryDate < new Date().toISOString().slice(0, 10));
  if (isExpired) {
    warnings.push("This certificate has expired.");
  }

  const overallStatus =
    qrTokenValid === false
      ? "qr_invalid"
      : row.status === "revoked" || blockchainStatus === "REVOKED"
        ? "revoked"
        : integrityStatus === "MISMATCH" ||
            blockchainStatus === "MISMATCH" ||
            vcSignature.status === "INVALID"
          ? "integrity_mismatch"
          : isExpired
            ? "expired"
            : row.status !== "issued"
              ? row.status
              : blockchainStatus === "UNCONFIRMED"
                ? "blockchain_unconfirmed"
                : "issued";

  const valid =
    overallStatus === "issued" &&
    qrTokenValid !== false &&
    integrityStatus !== "MISMATCH" &&
    vcSignature.status !== "INVALID";

  return {
    found: true,
    valid,
    ocrPerformed: false,
    status: overallStatus,
    certificateId: row.certificateId,
    qrTokenValid,
    qrTokenError,
    certificate: {
      certificateId: row.certificateId,
      certificateNumber: row.certificateNumber,
      certificateType: row.certificateType,
      title: row.title,
      studentName: row.studentName,
      course: row.course,
      grade: row.grade,
      issueDate: row.issueDate,
      expiryDate: row.expiryDate,
      lifecycleStatus: row.status,
      institutionName: row.institutionName,
      issuerActive: row.issuerActive,
      certificateHash: row.certificateHash,
      blockchainNetwork: row.blockchainNetwork,
      blockchainTxHash: row.blockchainTxHash,
      registrationStatus: row.registrationStatus,
      hasOriginalPdf: Boolean(row.storageKey) && integrityStatus === "MATCH",
    },
    cryptographicChecks: {
      vcSignature,
      blockchain: {
        status: blockchainStatus,
        network: row.blockchainNetwork,
        txHash: row.blockchainTxHash,
      },
      storedPdfHash: {
        algorithm: "SHA-256",
        expectedHash: row.certificateHash,
        integrityStatus,
      },
    },
    warnings,
  };
}

export async function getOriginalCertificatePdfForVerifier(
  certificateIdRaw: string,
): Promise<{ certificateId: string; pdf: Buffer }> {
  const certificateId = certificateIdRaw.trim().toUpperCase();
  if (!/^[A-Z0-9-]{6,100}$/.test(certificateId)) {
    throw new CertificateServiceError("Certificate ID is invalid.", 400);
  }

  const [record] = await db
    .select({
      certificateId: certificates.certificateId,
      storageKey: certificates.storageKey,
      certificateHash: certificates.certificateHash,
    })
    .from(certificates)
    .where(eq(certificates.certificateId, certificateId))
    .limit(1);

  if (!record) {
    throw new CertificateServiceError("Certificate not found.", 404);
  }
  if (!record.storageKey) {
    throw new CertificateServiceError(
      "No original PDF file is stored for this certificate.",
      404,
    );
  }

  try {
    const pdf = await readCertificatePdf(record.storageKey, record.certificateHash);
    return { certificateId: record.certificateId, pdf };
  } catch (error) {
    console.error("Verifier original PDF retrieval failed:", {
      certificateId: record.certificateId,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    throw new CertificateServiceError(
      "The original certificate PDF could not be retrieved or failed integrity verification.",
      503,
    );
  }
}

