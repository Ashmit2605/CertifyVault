import { and, eq, ilike, or } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { db } from "../db/index.js";
import {
  certificates,
  recipientRecords,
  structuredCredentials,
  templateAssets,
  templateVersions,
  users,
} from "../db/schema.js";
import { readCertificatePdf } from "./certificate-storage.service.js";
import type { AcademicExtraction } from "./ocr.service.js";

export interface OriginalCertificateCandidate {
  id: number;
  certificateId: string;
  certificateNumber: string | null;
  certificateType: string;
  title: string;
  course: string;
  grade: string | null;
  studentName: string;
  issueDate: string | null;
  expiryDate: string | null;
  status: string;
  storageKey: string | null;
  fileMimeType: string | null;
  certificateHash: string;
  issuerId: number | null;
  institutionName: string | null;
  issuerActive: boolean | null;
  recipientReference: string | null;
  academicDetails: Record<string, string | number | null> | null;
  verificationUrl: string | null;
  blockchainNetwork: string | null;
  blockchainTxHash: string | null;
  contractAddress: string | null;
  registrationStatus: string;
  templateVersionId?: number | null;
  templateLayout?: Record<string, unknown> | null;
  credentialJson: Record<string, unknown> | null;
  credentialDigest: string | null;
  proofKeyId: string | null;
}

export interface LookupIdentifiers {
  institutionId: number | null;
  institutionName: string | null;
  certificateId: string | null;
  certificateNumber: string | null;
  prn: string | null;
  certificateType: string | null;
  semester: string | null;
  academicYear: string | null;
}

export type OriginalLookupResult =
  | {
      status: "FOUND";
      matchedBy: string[];
      candidate: OriginalCertificateCandidate;
      originalPdf: Buffer;
      referenceSignature?: { content: Buffer; filename: string; mimeType: string } | null;
      referenceStamp?: { content: Buffer; filename: string; mimeType: string } | null;
    }
  | {
      status: "NOT_FOUND";
      matchedBy: string[];
      reason: string;
    }
  | {
      status: "AMBIGUOUS";
      matchedBy: string[];
      matchCount: number;
      candidates: Array<{
        certificateId: string;
        certificateNumber: string | null;
        certificateType: string;
        institutionName: string | null;
        issueDate: string | null;
      }>;
      reason: string;
    }
  | {
      status: "FILE_UNAVAILABLE";
      matchedBy: string[];
      candidate: OriginalCertificateCandidate;
      reason: string;
    };

function stringField(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function normalizeId(value: string | null): string | null {
  if (!value) return null;
  const cleaned = value.trim().toUpperCase().replace(/[\s\-_/]+/g, "");
  return cleaned || null;
}

function normalizeText(value: string | null): string | null {
  if (!value) return null;
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, " ");
  return cleaned || null;
}

function normalizeSemester(value: string | null): string | null {
  if (!value) return null;
  const cleaned = value.trim().toUpperCase();
  const romanMap: Record<string, string> = {
    I: "1",
    II: "2",
    III: "3",
    IV: "4",
    V: "5",
    VI: "6",
    VII: "7",
    VIII: "8",
    IX: "9",
    X: "10",
  };
  const digit = cleaned.match(/\b(\d{1,2})(?:ST|ND|RD|TH)?\b/);
  if (digit?.[1]) return digit[1];
  const roman = cleaned.match(/\b(X|IX|VIII|VII|VI|V|IV|III|II|I)\b/);
  if (roman?.[1]) {
    const mapped = romanMap[roman[1]];
    if (mapped) return mapped;
  }
  return cleaned;
}

function extractAcademicYear(value: string | null): string | null {
  if (!value) return null;
  const match = value.match(/(\d{4})/);
  return match?.[1] ?? null;
}

export function buildLookupIdentifiers(
  extraction: AcademicExtraction,
  hints?: {
    institutionId?: number | null;
    certificateId?: string | null;
    certificateNumber?: string | null;
    prn?: string | null;
  },
): LookupIdentifiers {
  return {
    institutionId: hints?.institutionId ?? null,
    institutionName:
      stringField(extraction.institution_name?.value) ??
      stringField(extraction.university_name?.value),
    certificateId: (
      hints?.certificateId ??
      stringField(extraction.certificate_id?.value)
    )?.toUpperCase() ?? null,
    certificateNumber: (
      hints?.certificateNumber ??
      stringField(extraction.certificate_number?.value)
    )?.toUpperCase() ?? null,
    prn: (
      hints?.prn ?? stringField(extraction.prn?.value)
    )?.toUpperCase() ?? null,
    certificateType:
      stringField(extraction.certificate_type?.value)?.toLowerCase() ?? null,
    semester: stringField(extraction.semester?.value),
    academicYear: stringField(extraction.academic_year?.value),
  };
}

function candidateMatchesSemester(
  candidate: OriginalCertificateCandidate,
  targetSemester: string,
): boolean {
  const details = candidate.academicDetails;
  if (!details) return false;
  const rawSem =
    stringField(details.semester) ??
    stringField(details.sem) ??
    stringField(details.term);
  if (!rawSem) return false;
  return normalizeSemester(rawSem) === normalizeSemester(targetSemester);
}

function candidateMatchesAcademicYear(
  candidate: OriginalCertificateCandidate,
  targetYear: string,
): boolean {
  const normalizedTarget = extractAcademicYear(targetYear);
  if (!normalizedTarget) return false;
  const details = candidate.academicDetails;
  const detailYear = details
    ? stringField(details.academicYear) ??
      stringField(details.academic_year) ??
      stringField(details.session) ??
      stringField(details.batch)
    : null;
  if (detailYear && extractAcademicYear(detailYear) === normalizedTarget) {
    return true;
  }
  if (candidate.issueDate && candidate.issueDate.startsWith(normalizedTarget)) {
    return true;
  }
  return false;
}

function candidateMatchesCertificateType(
  candidate: OriginalCertificateCandidate,
  targetType: string,
): boolean {
  const normalized = targetType.toLowerCase();
  const certType = candidate.certificateType.toLowerCase();
  const title = candidate.title.toLowerCase();
  if (certType === normalized) return true;
  if (normalized === "marksheet" || normalized === "transcript") {
    return (
      certType.includes("marksheet") ||
      certType.includes("transcript") ||
      title.includes("mark") ||
      title.includes("transcript")
    );
  }
  return title.includes(normalized);
}

function candidateMatchesPrn(
  candidate: OriginalCertificateCandidate,
  targetPrn: string,
): boolean {
  const normalizedTarget = normalizeId(targetPrn);
  if (!normalizedTarget) return false;
  if (normalizeId(candidate.recipientReference) === normalizedTarget) {
    return true;
  }
  const details = candidate.academicDetails;
  if (!details) return false;
  const detailIds = [
    stringField(details.prn),
    stringField(details.registrationNumber),
    stringField(details.registration_number),
    stringField(details.rollNumber),
    stringField(details.roll_number),
    stringField(details.enrollmentNumber),
    stringField(details.enrollment_number),
  ];
  return detailIds.some((id) => normalizeId(id) === normalizedTarget);
}

export function selectMatchingCandidate(
  candidates: OriginalCertificateCandidate[],
  identifiers: LookupIdentifiers,
):
  | { kind: "found"; candidate: OriginalCertificateCandidate; matchedBy: string[] }
  | { kind: "not_found"; matchedBy: string[]; reason: string }
  | {
      kind: "ambiguous";
      matchedBy: string[];
      candidates: OriginalCertificateCandidate[];
      reason: string;
    } {
  // Never match using student name alone.
  const hasStrongIdentifier = Boolean(
    identifiers.certificateId || identifiers.certificateNumber || identifiers.prn,
  );
  if (!hasStrongIdentifier) {
    return {
      kind: "not_found",
      matchedBy: [],
      reason:
        "No reliable identifier (certificate ID, certificate number, or PRN/registration number) was extracted. Matching by student name alone is not permitted.",
    };
  }

  let pool = [...candidates];
  const matchedBy: string[] = [];

  // 1. Institution ID filter (highest scoping priority)
  if (identifiers.institutionId !== null) {
    const scoped = pool.filter(
      (item) => item.issuerId === identifiers.institutionId,
    );
    pool = scoped;
    matchedBy.push("institution_id");
  } else if (identifiers.institutionName) {
    const targetInst = normalizeText(identifiers.institutionName);
    const scoped = pool.filter((item) => {
      const candidateInst = normalizeText(item.institutionName);
      return (
        candidateInst !== null &&
        targetInst !== null &&
        (candidateInst === targetInst ||
          candidateInst.includes(targetInst) ||
          targetInst.includes(candidateInst))
      );
    });
    if (scoped.length > 0) {
      pool = scoped;
      matchedBy.push("institution_name");
    }
  }

  if (pool.length === 0) {
    return {
      kind: "not_found",
      matchedBy,
      reason: "No institutional certificate record matched the extracted identifiers.",
    };
  }

  // 2. Certificate ID exact match
  if (identifiers.certificateId) {
    const targetCertId = identifiers.certificateId.toUpperCase();
    const byId = pool.filter(
      (item) => item.certificateId.toUpperCase() === targetCertId,
    );
    if (byId.length === 1 && byId[0]) {
      return {
        kind: "found",
        candidate: byId[0],
        matchedBy: [...matchedBy, "certificate_id"],
      };
    }
    if (byId.length > 1) {
      return {
        kind: "ambiguous",
        matchedBy: [...matchedBy, "certificate_id"],
        candidates: byId,
        reason: "Multiple institutional records matched the certificate ID.",
      };
    }
    pool = byId;
  }

  // 3. Certificate number exact match
  if (pool.length === 0 && identifiers.certificateNumber) {
    pool = candidates.filter((item) =>
      identifiers.institutionId !== null
        ? item.issuerId === identifiers.institutionId
        : true,
    );
  }
  if (identifiers.certificateNumber) {
    const targetNum = normalizeId(identifiers.certificateNumber);
    const byNumber = pool.filter(
      (item) =>
        targetNum !== null &&
        normalizeId(item.certificateNumber) === targetNum,
    );
    if (byNumber.length > 0) {
      pool = byNumber;
      matchedBy.push("certificate_number");
    } else if (!identifiers.prn) {
      return {
        kind: "not_found",
        matchedBy,
        reason: "No institutional record matched the extracted certificate number.",
      };
    }
  }

  // 4. PRN / Registration number
  if (identifiers.prn && pool.length > 0) {
    const byPrn = pool.filter((item) =>
      candidateMatchesPrn(item, identifiers.prn!),
    );
    if (byPrn.length > 0) {
      pool = byPrn;
      matchedBy.push("prn");
    } else if (!matchedBy.includes("certificate_number")) {
      return {
        kind: "not_found",
        matchedBy,
        reason: "No institutional record matched the extracted PRN/registration number.",
      };
    }
  }

  if (pool.length === 0) {
    return {
      kind: "not_found",
      matchedBy,
      reason: "No matching institutional certificate record was found.",
    };
  }

  if (pool.length === 1 && pool[0]) {
    return { kind: "found", candidate: pool[0], matchedBy };
  }

  // 5. Disambiguate using certificate type, semester, academic year
  if (identifiers.certificateType) {
    const narrowed = pool.filter((item) =>
      candidateMatchesCertificateType(item, identifiers.certificateType!),
    );
    if (narrowed.length > 0) {
      pool = narrowed;
      matchedBy.push("certificate_type");
    }
  }
  if (pool.length > 1 && identifiers.semester) {
    const narrowed = pool.filter((item) =>
      candidateMatchesSemester(item, identifiers.semester!),
    );
    if (narrowed.length > 0) {
      pool = narrowed;
      matchedBy.push("semester");
    }
  }
  if (pool.length > 1 && identifiers.academicYear) {
    const narrowed = pool.filter((item) =>
      candidateMatchesAcademicYear(item, identifiers.academicYear!),
    );
    if (narrowed.length > 0) {
      pool = narrowed;
      matchedBy.push("academic_year");
    }
  }

  if (pool.length === 1 && pool[0]) {
    return { kind: "found", candidate: pool[0], matchedBy };
  }

  return {
    kind: "ambiguous",
    matchedBy,
    candidates: pool,
    reason: `Found ${pool.length} matching institutional records for the extracted identifiers. Manual selection or additional identifiers (certificate number, semester, academic year) are required.`,
  };
}

export async function lookupOriginalCertificate(
  extraction: AcademicExtraction,
  hints?: {
    institutionId?: number | null;
    certificateId?: string | null;
    certificateNumber?: string | null;
    prn?: string | null;
  },
): Promise<OriginalLookupResult> {
  const identifiers = buildLookupIdentifiers(extraction, hints);
  const hasStrongIdentifier = Boolean(
    identifiers.certificateId || identifiers.certificateNumber || identifiers.prn,
  );
  if (!hasStrongIdentifier) {
    return {
      status: "NOT_FOUND",
      matchedBy: [],
      reason:
        "No reliable identifier (certificate ID, certificate number, or PRN/registration number) was extracted. Matching by student name alone is not permitted.",
    };
  }

  // Query existing institutional records in PostgreSQL (reusing existing tables)
  const idFilters = [];
  if (identifiers.certificateId) {
    idFilters.push(eq(certificates.certificateId, identifiers.certificateId));
  }
  if (identifiers.certificateNumber) {
    idFilters.push(
      eq(certificates.certificateNumber, identifiers.certificateNumber),
    );
  }
  if (identifiers.prn) {
    idFilters.push(
      ilike(recipientRecords.institutionReference, identifiers.prn),
    );
  }

  const whereClause =
    identifiers.institutionId !== null
      ? and(eq(certificates.issuerId, identifiers.institutionId), or(...idFilters)!)
      : or(...idFilters)!;

  const rows = await db
    .select({
      id: certificates.id,
      certificateId: certificates.certificateId,
      certificateNumber: certificates.certificateNumber,
      certificateType: certificates.certificateType,
      title: certificates.title,
      course: certificates.course,
      grade: certificates.grade,
      studentName: certificates.studentName,
      issueDate: certificates.issueDate,
      expiryDate: certificates.expiryDate,
      status: certificates.status,
      storageKey: certificates.storageKey,
      fileMimeType: certificates.fileMimeType,
      certificateHash: certificates.certificateHash,
      issuerId: certificates.issuerId,
      institutionName: users.institutionName,
      issuerActive: users.isActive,
      recipientReference: recipientRecords.institutionReference,
      academicDetails: recipientRecords.academicDetails,
      verificationUrl: certificates.verificationUrl,
      blockchainNetwork: certificates.blockchainNetwork,
      blockchainTxHash: certificates.blockchainTxHash,
      contractAddress: certificates.contractAddress,
      registrationStatus: certificates.registrationStatus,
      templateVersionId: certificates.templateVersionId,
      templateLayout: templateVersions.layoutJson,
      credentialJson: structuredCredentials.credentialJson,
      credentialDigest: structuredCredentials.credentialDigest,
      proofKeyId: structuredCredentials.proofKeyId,
    })
    .from(certificates)
    .leftJoin(users, eq(certificates.issuerId, users.id))
    .leftJoin(recipientRecords, eq(certificates.recipientId, recipientRecords.id))
    .leftJoin(
      templateVersions,
      eq(templateVersions.id, certificates.templateVersionId),
    )
    .leftJoin(
      structuredCredentials,
      eq(structuredCredentials.certificateRowId, certificates.id),
    )
    .where(whereClause)
    .limit(25);

  const selection = selectMatchingCandidate(rows, identifiers);
  if (selection.kind === "not_found") {
    return {
      status: "NOT_FOUND",
      matchedBy: selection.matchedBy,
      reason: selection.reason,
    };
  }
  if (selection.kind === "ambiguous") {
    return {
      status: "AMBIGUOUS",
      matchedBy: selection.matchedBy,
      matchCount: selection.candidates.length,
      candidates: selection.candidates.map((item) => ({
        certificateId: item.certificateId,
        certificateNumber: item.certificateNumber,
        certificateType: item.certificateType,
        institutionName: item.institutionName,
        issueDate: item.issueDate,
      })),
      reason: selection.reason,
    };
  }

  const candidate = selection.candidate;
  if (!candidate.storageKey) {
    return {
      status: "FILE_UNAVAILABLE",
      matchedBy: selection.matchedBy,
      candidate,
      reason:
        "Institutional certificate record exists, but no original PDF storage reference is available.",
    };
  }

  // Reuse existing certificate storage retrieval & SHA-256 integrity verification
  try {
    const originalPdf = await readCertificatePdf(
      candidate.storageKey,
      candidate.certificateHash,
    );

    // Reuse existing templateAssets (signature / stamp-named image) if linked to a templateVersion
    let referenceSignature: { content: Buffer; filename: string; mimeType: string } | null = null;
    let referenceStamp: { content: Buffer; filename: string; mimeType: string } | null = null;
    if (candidate.templateVersionId) {
      try {
        const [tv] = await db
          .select({ templateId: templateVersions.templateId })
          .from(templateVersions)
          .where(eq(templateVersions.id, candidate.templateVersionId))
          .limit(1);
        if (tv) {
          const assets = await db
            .select()
            .from(templateAssets)
            .where(eq(templateAssets.templateId, tv.templateId));
          const root = path.resolve(
            process.env.TEMPLATE_ASSET_STORAGE_PATH ??
              path.join(process.cwd(), "private-template-assets"),
          );
          for (const asset of assets) {
            if (!asset.mimeType.startsWith("image/")) continue;
            const filePath = path.resolve(root, asset.storagePath);
            if (!filePath.startsWith(`${root}${path.sep}`)) continue;
            const lowerName = asset.originalFilename.toLowerCase();
            if (!referenceSignature && asset.assetType === "signature") {
              referenceSignature = {
                content: await readFile(filePath),
                filename: asset.originalFilename,
                mimeType: asset.mimeType,
              };
            } else if (
              !referenceStamp &&
              (lowerName.includes("stamp") || lowerName.includes("seal"))
            ) {
              referenceStamp = {
                content: await readFile(filePath),
                filename: asset.originalFilename,
                mimeType: asset.mimeType,
              };
            }
          }
        }
      } catch {
        // Optional reference asset lookup never blocks verification
      }
    }

    return {
      status: "FOUND",
      matchedBy: selection.matchedBy,
      candidate,
      originalPdf,
      referenceSignature,
      referenceStamp,
    };
  } catch (error) {
    console.error("Failed to retrieve original certificate PDF from storage:", {
      certificateId: candidate.certificateId,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return {
      status: "FILE_UNAVAILABLE",
      matchedBy: selection.matchedBy,
      candidate,
      reason:
        "Institutional certificate record exists, but its original document could not be retrieved or failed integrity verification.",
    };
  }
}
