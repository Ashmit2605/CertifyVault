import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { renderCertificatePdf } from "./certificate-template.service.js";
import {
  readCertificatePdf,
  readConsolidatedPdf,
  removeConsolidatedPdf,
  storeCertificatePdf,
  storeConsolidatedPdf,
} from "./certificate-storage.service.js";
import {
  getConsolidatedFilename,
  getConsolidatedStorageKey,
  mergeCertificatePdfs,
  toBatchConsolidationSummary,
} from "./pdf-consolidation.service.js";

const storageEnvVars = [
  "CERTIFICATE_STORAGE_PROVIDER",
  "CERTIFICATE_STORAGE_PATH",
  "GCS_BUCKET_NAME",
] as const;

function saveEnv() {
  return new Map(storageEnvVars.map((k) => [k, process.env[k]]));
}

function restoreEnv(original: Map<string, string | undefined>) {
  for (const [k, v] of original) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

async function createSampleCertificate(
  studentName: string,
  certificateId: string,
) {
  const pdf = await renderCertificatePdf({
    certificateId,
    certificateNumber: `NUM-${certificateId}`,
    certificateType: "degree",
    title: "Bachelor of Technology",
    studentName,
    course: "Computer Science",
    grade: "9.1",
    issueDate: "2026-12-24",
    institutionName: "CertifyVault Test University",
    issuerName: "Test Registrar",
    verificationUrl: `https://example.test/credentials/${certificateId}`,
  });
  const certificateHash = createHash("sha256").update(pdf).digest("hex");
  const storageKey = `certificates/${certificateId}.pdf`;
  return { certificateId, storageKey, certificateHash, pdf };
}

test("consolidates a single pdfme certificate and preserves dimensions", async () => {
  const originalEnv = saveEnv();
  const storagePath = await mkdtemp(path.join(os.tmpdir(), "cv-consolidate-1-"));
  process.env.CERTIFICATE_STORAGE_PROVIDER = "local";
  process.env.CERTIFICATE_STORAGE_PATH = storagePath;

  try {
    const sample = await createSampleCertificate("Alice Single", "CV-2026-SINGLE01");
    await storeCertificatePdf(sample.storageKey, sample.pdf);

    const srcDoc = await PDFDocument.load(sample.pdf);
    const srcSize = srcDoc.getPage(0).getSize();

    const { pdf, pageCount } = await mergeCertificatePdfs(
      [
        {
          certificateId: sample.certificateId,
          storageKey: sample.storageKey,
          certificateHash: sample.certificateHash,
        },
      ],
      { metadataDate: new Date("2026-12-24T00:00:00.000Z"), title: "Batch #1" },
    );

    assert.equal(pageCount, 1);
    const mergedDoc = await PDFDocument.load(pdf);
    assert.equal(mergedDoc.getPageCount(), 1);
    assert.deepEqual(mergedDoc.getPage(0).getSize(), srcSize);

    // Individual certificate stays untouched and readable.
    assert.deepEqual(
      await readCertificatePdf(sample.storageKey, sample.certificateHash),
      sample.pdf,
    );
  } finally {
    restoreEnv(originalEnv);
    await rm(storagePath, { recursive: true, force: true });
  }
});

test("merges multiple certificates in order with one page per certificate and mixed dimensions", async () => {
  const certA = await createSampleCertificate("Alice First", "CV-2026-ORDER001");
  const certB = await createSampleCertificate("Bob Second", "CV-2026-ORDER002");

  // Create a portrait PDF to verify mixed dimensions are preserved.
  const portraitDoc = await PDFDocument.create();
  portraitDoc.addPage([595, 842]);
  const portraitBytes = Buffer.from(await portraitDoc.save());
  const portraitHash = createHash("sha256").update(portraitBytes).digest("hex");

  const map = new Map<string, Buffer>([
    [certA.storageKey, certA.pdf],
    ["certificates/CV-2026-ORDER003.pdf", portraitBytes],
    [certB.storageKey, certB.pdf],
  ]);

  const { pdf, pageCount } = await mergeCertificatePdfs(
    [
      {
        certificateId: certA.certificateId,
        storageKey: certA.storageKey,
        certificateHash: certA.certificateHash,
      },
      {
        certificateId: "CV-2026-ORDER003",
        storageKey: "certificates/CV-2026-ORDER003.pdf",
        certificateHash: portraitHash,
      },
      {
        certificateId: certB.certificateId,
        storageKey: certB.storageKey,
        certificateHash: certB.certificateHash,
      },
    ],
    {
      readPdf: async (key) => {
        const bytes = map.get(key);
        if (!bytes) throw new Error(`Missing ${key}`);
        return bytes;
      },
      metadataDate: new Date("2026-12-24T00:00:00.000Z"),
    },
  );

  assert.equal(pageCount, 3);
  const merged = await PDFDocument.load(pdf);
  assert.equal(merged.getPageCount(), 3);

  const srcASize = (await PDFDocument.load(certA.pdf)).getPage(0).getSize();
  const srcBSize = (await PDFDocument.load(certB.pdf)).getPage(0).getSize();

  assert.deepEqual(merged.getPage(0).getSize(), srcASize);
  assert.deepEqual(merged.getPage(1).getSize(), { width: 595, height: 842 });
  assert.deepEqual(merged.getPage(2).getSize(), srcBSize);
});

test("rejects missing, corrupted, or empty PDFs clearly", async () => {
  await assert.rejects(mergeCertificatePdfs([]), /No certificates/);

  await assert.rejects(
    mergeCertificatePdfs(
      [
        {
          certificateId: "CV-2026-MISSING1",
          storageKey: "certificates/CV-2026-MISSING1.pdf",
          certificateHash: "0".repeat(64),
        },
      ],
      {
        readPdf: async () => {
          throw new Error("ENOENT");
        },
      },
    ),
    /CV-2026-MISSING1/,
  );

  await assert.rejects(
    mergeCertificatePdfs(
      [
        {
          certificateId: "CV-2026-INVALID1",
          storageKey: "certificates/CV-2026-INVALID1.pdf",
          certificateHash: "0".repeat(64),
        },
      ],
      {
        readPdf: async () => Buffer.from("not a pdf"),
      },
    ),
    /valid PDF header/,
  );

  await assert.rejects(
    mergeCertificatePdfs(
      [
        {
          certificateId: "CV-2026-CORRUPT1",
          storageKey: "certificates/CV-2026-CORRUPT1.pdf",
          certificateHash: "0".repeat(64),
        },
      ],
      {
        readPdf: async () => Buffer.from("%PDF-1.7\ncorrupted-body"),
      },
    ),
    /corrupted or unreadable/,
  );
});

test("consolidated storage validates consolidated/ prefix, deduplicates identical retries, and verifies SHA-256", async () => {
  const originalEnv = saveEnv();
  const storagePath = await mkdtemp(path.join(os.tmpdir(), "cv-consolidated-"));
  process.env.CERTIFICATE_STORAGE_PROVIDER = "local";
  process.env.CERTIFICATE_STORAGE_PATH = storagePath;

  try {
    const sample = await createSampleCertificate("Storage Test", "CV-2026-STORE001");
    const storageKey = getConsolidatedStorageKey(42);
    assert.equal(storageKey, "consolidated/batch-42.pdf");
    assert.equal(getConsolidatedFilename(42), "certifyvault-batch-42.pdf");

    const first = await storeConsolidatedPdf(storageKey, sample.pdf);
    assert.equal(first.alreadyPresent, false);
    assert.equal(first.size, sample.pdf.byteLength);

    // Repeating with identical bytes does not rewrite or duplicate.
    const second = await storeConsolidatedPdf(storageKey, sample.pdf);
    assert.equal(second.alreadyPresent, true);
    assert.equal(second.sha256, first.sha256);

    // Stored under consolidated/ subdirectory.
    assert.deepEqual(
      await readFile(path.join(storagePath, "consolidated", "batch-42.pdf")),
      sample.pdf,
    );

    // Round-trip integrity check passes, wrong hash fails.
    assert.deepEqual(await readConsolidatedPdf(storageKey, first.sha256), sample.pdf);
    await assert.rejects(
      readConsolidatedPdf(storageKey, "0".repeat(64)),
      /SHA-256 integrity check/,
    );

    // Rejects invalid keys outside consolidated/ prefix.
    await assert.rejects(
      storeConsolidatedPdf("certificates/CV-2026-STORE001.pdf", sample.pdf),
      /storage key is invalid/,
    );
    await assert.rejects(
      storeConsolidatedPdf("consolidated/../evil.pdf", sample.pdf),
      /storage key is invalid/,
    );

    await removeConsolidatedPdf(storageKey);
    await assert.rejects(readConsolidatedPdf(storageKey, first.sha256));
  } finally {
    restoreEnv(originalEnv);
    await rm(storagePath, { recursive: true, force: true });
  }
});

test("consolidated GCS mode fails explicitly when bucket is missing", async () => {
  const originalEnv = saveEnv();
  for (const k of storageEnvVars) delete process.env[k];
  process.env.CERTIFICATE_STORAGE_PROVIDER = "gcs";

  try {
    await assert.rejects(
      storeConsolidatedPdf("consolidated/batch-7.pdf", Buffer.from("%PDF-1.7")),
      /GCS_BUCKET_NAME must be configured/,
    );
  } finally {
    restoreEnv(originalEnv);
  }
});

test("batch consolidation summary hides storage key and gates download/retry accurately", () => {
  const now = new Date("2026-12-24T00:00:00.000Z");
  const base = {
    id: 9,
    issuerId: 3,
    idempotencyKey: "key-12345678",
    status: "completed" as const,
    totalDocuments: 5,
    completedDocuments: 5,
    failedDocuments: 0,
    consolidationStatus: "completed" as const,
    consolidatedStorageKey: "consolidated/batch-9.pdf",
    consolidatedFilename: "certifyvault-batch-9.pdf",
    consolidatedHash: "a".repeat(64),
    consolidatedSize: 12345,
    consolidatedPageCount: 5,
    consolidationError: null,
    consolidationStartedAt: null,
    consolidatedAt: now,
    createdAt: now,
    updatedAt: now,
  };

  const completed = toBatchConsolidationSummary(base);
  assert.equal("consolidatedStorageKey" in completed, false);
  assert.equal(completed.canDownload, true);
  assert.equal(completed.canRetry, false);

  const failedCompleteBatch = toBatchConsolidationSummary({
    ...base,
    consolidationStatus: "failed",
    consolidatedStorageKey: null,
    consolidatedHash: null,
    consolidationError: "GCS upload failed",
  });
  assert.equal(failedCompleteBatch.canDownload, false);
  assert.equal(failedCompleteBatch.canRetry, true);

  const partialBatch = toBatchConsolidationSummary({
    ...base,
    status: "completed_with_errors",
    failedDocuments: 1,
    consolidationStatus: "failed",
    consolidatedStorageKey: null,
    consolidatedHash: null,
  });
  assert.equal(partialBatch.canDownload, false);
  assert.equal(partialBatch.canRetry, false);
});
