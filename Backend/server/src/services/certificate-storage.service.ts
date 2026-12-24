import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Storage } from "@google-cloud/storage";

type StorageProvider = "local" | "gcs";

function getStorageRoot(): string {
  return path.resolve(
    process.env.CERTIFICATE_STORAGE_PATH ??
      path.join(process.cwd(), "private-certificates"),
  );
}

function validateStorageKey(storageKey: string): string {
  if (!/^certificates\/CV-[A-Z0-9-]+\.pdf$/.test(storageKey)) {
    throw new Error("Certificate storage key is invalid.");
  }

  return storageKey;
}

function getFilePath(storageKey: string) {
  validateStorageKey(storageKey);
  const root = getStorageRoot();
  const filePath = path.resolve(root, storageKey);
  if (!filePath.startsWith(`${root}${path.sep}`)) {
    throw new Error("Certificate storage key is invalid.");
  }
  return { root, filePath };
}

function getStorageProvider(): StorageProvider {
  const provider = process.env.CERTIFICATE_STORAGE_PROVIDER?.trim() || "local";
  if (provider !== "local" && provider !== "gcs") {
    throw new Error(
      "CERTIFICATE_STORAGE_PROVIDER must be either 'local' or 'gcs'.",
    );
  }
  return provider;
}

function getGcsBucket() {
  const bucketName = process.env.GCS_BUCKET_NAME?.trim();
  if (!bucketName) {
    throw new Error(
      "GCS_BUCKET_NAME must be configured when certificate storage uses GCS.",
    );
  }
  return storage.bucket(bucketName);
}

const storage = new Storage();

function sha256(pdf: Buffer): Buffer {
  return createHash("sha256").update(pdf).digest();
}

function isGcsNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  return error.code === 404 || error.code === "404";
}

async function putGcsCertificatePdf(
  storageKey: string,
  pdf: Buffer,
): Promise<void> {
  const file = getGcsBucket().file(storageKey);
  await file.save(pdf, {
    resumable: false,
    validation: "crc32c",
    preconditionOpts: { ifGenerationMatch: 0 },
    metadata: {
      contentType: "application/pdf",
      cacheControl: "private, no-store",
      metadata: { sha256: sha256(pdf).toString("hex") },
    },
  });
}

export async function storeCertificatePdf(
  storageKey: string,
  pdf: Buffer,
): Promise<void> {
  validateStorageKey(storageKey);
  if (getStorageProvider() === "gcs") {
    await putGcsCertificatePdf(storageKey, pdf);
    return;
  }

  const { root, filePath } = getFilePath(storageKey);
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await mkdir(root, { recursive: true, mode: 0o700 });
  await writeFile(filePath, pdf, { flag: "wx", mode: 0o600 });
}

export async function readCertificatePdf(
  storageKey: string,
  expectedHash: string,
): Promise<Buffer> {
  validateStorageKey(storageKey);
  let pdf: Buffer;
  if (getStorageProvider() === "gcs") {
    const [contents] = await getGcsBucket().file(storageKey).download();
    pdf = contents;
  } else {
    const { filePath } = getFilePath(storageKey);
    pdf = await readFile(filePath);
  }

  const actualHash = sha256(pdf);
  const expected = Buffer.from(expectedHash, "hex");
  if (
    expected.length !== actualHash.length ||
    !timingSafeEqual(actualHash, expected)
  ) {
    throw new Error("Stored certificate failed its SHA-256 integrity check.");
  }
  return pdf;
}

export async function removeCertificatePdf(storageKey: string): Promise<void> {
  validateStorageKey(storageKey);
  if (getStorageProvider() === "gcs") {
    await getGcsBucket().file(storageKey).delete({ ignoreNotFound: true });
    return;
  }

  const { filePath } = getFilePath(storageKey);
  await rm(filePath, { force: true });
}

function validateConsolidatedStorageKey(storageKey: string): string {
  if (
    !/^consolidated\/[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/.test(storageKey) ||
    storageKey.includes("..")
  ) {
    throw new Error("Consolidated certificate storage key is invalid.");
  }

  return storageKey;
}

function getValidatedFilePath(storageKey: string, validator: (key: string) => string) {
  validator(storageKey);
  const root = getStorageRoot();
  const filePath = path.resolve(root, storageKey);
  if (!filePath.startsWith(`${root}${path.sep}`)) {
    throw new Error("Storage key is invalid.");
  }
  return { root, filePath };
}

function isGcsPreconditionFailed(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  return error.code === 412 || error.code === "412";
}

function assertPdfBuffer(pdf: Buffer): void {
  if (pdf.byteLength < 5 || pdf.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("Consolidated file is not a valid PDF document.");
  }
}

export async function storeConsolidatedPdf(
  storageKey: string,
  pdf: Buffer,
): Promise<{ sha256: string; size: number; alreadyPresent: boolean }> {
  validateConsolidatedStorageKey(storageKey);
  assertPdfBuffer(pdf);
  const hash = sha256(pdf).toString("hex");
  const size = pdf.byteLength;

  if (getStorageProvider() === "gcs") {
    const file = getGcsBucket().file(storageKey);
    const saveOptions = {
      resumable: size > 5 * 1024 * 1024,
      validation: "crc32c" as const,
      metadata: {
        contentType: "application/pdf",
        cacheControl: "private, no-store",
        metadata: { sha256: hash },
      },
    };

    try {
      await file.save(pdf, {
        ...saveOptions,
        preconditionOpts: { ifGenerationMatch: 0 },
      });
      return { sha256: hash, size, alreadyPresent: false };
    } catch (error) {
      if (!isGcsPreconditionFailed(error)) {
        throw error;
      }
      // Object already exists (for instance from an earlier attempt whose DB update failed).
      const [metadata] = await file.getMetadata();
      if (
        Number(metadata.size) === size &&
        metadata.metadata?.sha256 === hash
      ) {
        return { sha256: hash, size, alreadyPresent: true };
      }
      const generation = metadata.generation;
      await file.save(pdf, {
        ...saveOptions,
        ...(generation !== undefined
          ? { preconditionOpts: { ifGenerationMatch: generation } }
          : {}),
      });
      return { sha256: hash, size, alreadyPresent: false };
    }
  }

  const { root, filePath } = getValidatedFilePath(
    storageKey,
    validateConsolidatedStorageKey,
  );
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await mkdir(root, { recursive: true, mode: 0o700 });
  try {
    const existing = await readFile(filePath);
    if (existing.byteLength === size && sha256(existing).toString("hex") === hash) {
      return { sha256: hash, size, alreadyPresent: true };
    }
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== "ENOENT"
    ) {
      throw error;
    }
  }

  const tempPath = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tempPath, pdf, { flag: "wx", mode: 0o600 });
    await rename(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true });
    throw error;
  }
  return { sha256: hash, size, alreadyPresent: false };
}

export async function readConsolidatedPdf(
  storageKey: string,
  expectedHash: string,
): Promise<Buffer> {
  validateConsolidatedStorageKey(storageKey);
  let pdf: Buffer;
  if (getStorageProvider() === "gcs") {
    const [contents] = await getGcsBucket().file(storageKey).download();
    pdf = contents;
  } else {
    const { filePath } = getValidatedFilePath(
      storageKey,
      validateConsolidatedStorageKey,
    );
    pdf = await readFile(filePath);
  }

  const actualHash = sha256(pdf);
  const expected = Buffer.from(expectedHash, "hex");
  if (
    expected.length !== actualHash.length ||
    !timingSafeEqual(actualHash, expected)
  ) {
    throw new Error("Stored consolidated PDF failed its SHA-256 integrity check.");
  }
  return pdf;
}

export async function removeConsolidatedPdf(storageKey: string): Promise<void> {
  validateConsolidatedStorageKey(storageKey);
  if (getStorageProvider() === "gcs") {
    await getGcsBucket().file(storageKey).delete({ ignoreNotFound: true });
    return;
  }

  const { filePath } = getValidatedFilePath(
    storageKey,
    validateConsolidatedStorageKey,
  );
  await rm(filePath, { force: true });
}

function validateBulkVerificationStorageKey(storageKey: string): string {
  if (
    !/^bulk-verification\/[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/.test(storageKey) ||
    storageKey.includes("..")
  ) {
    throw new Error("Bulk verification storage key is invalid.");
  }
  return storageKey;
}

export async function storeBulkVerificationPdf(
  storageKey: string,
  pdf: Buffer,
): Promise<{ sha256: string; size: number }> {
  validateBulkVerificationStorageKey(storageKey);
  assertPdfBuffer(pdf);
  const hash = sha256(pdf).toString("hex");
  if (getStorageProvider() === "gcs") {
    await getGcsBucket().file(storageKey).save(pdf, {
      resumable: pdf.byteLength > 5 * 1024 * 1024,
      validation: "crc32c",
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: {
        contentType: "application/pdf",
        cacheControl: "private, no-store",
        metadata: { sha256: hash },
      },
    });
  } else {
    const { root, filePath } = getValidatedFilePath(
      storageKey,
      validateBulkVerificationStorageKey,
    );
    await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
    await mkdir(root, { recursive: true, mode: 0o700 });
    await writeFile(filePath, pdf, { flag: "wx", mode: 0o600 });
  }
  return { sha256: hash, size: pdf.byteLength };
}

export async function readBulkVerificationPdf(
  storageKey: string,
  expectedHash: string,
): Promise<Buffer> {
  validateBulkVerificationStorageKey(storageKey);
  let pdf: Buffer;
  if (getStorageProvider() === "gcs") {
    [pdf] = await getGcsBucket().file(storageKey).download();
  } else {
    const { filePath } = getValidatedFilePath(
      storageKey,
      validateBulkVerificationStorageKey,
    );
    pdf = await readFile(filePath);
  }
  const actualHash = sha256(pdf);
  const expected = Buffer.from(expectedHash, "hex");
  if (
    expected.length !== actualHash.length ||
    !timingSafeEqual(actualHash, expected)
  ) {
    throw new Error("Stored bulk verification PDF failed its SHA-256 integrity check.");
  }
  return pdf;
}

export async function migrateCertificatePdfToGcs(
  storageKey: string,
  pdf: Buffer,
): Promise<"uploaded" | "already_present"> {
  validateStorageKey(storageKey);
  if (getStorageProvider() !== "gcs") {
    throw new Error(
      "Set CERTIFICATE_STORAGE_PROVIDER=gcs before migrating certificate PDFs.",
    );
  }

  const file = getGcsBucket().file(storageKey);
  const hash = sha256(pdf).toString("hex");
  try {
    const [metadata] = await file.getMetadata();
    if (
      Number(metadata.size) !== pdf.length ||
      metadata.metadata?.sha256 !== hash
    ) {
      throw new Error(
        `Existing GCS object does not match the local certificate: ${storageKey}`,
      );
    }
    await readCertificatePdf(storageKey, hash);
    return "already_present";
  } catch (error) {
    if (!isGcsNotFound(error)) {
      throw error;
    }
  }

  await putGcsCertificatePdf(storageKey, pdf);
  await readCertificatePdf(storageKey, hash);
  return "uploaded";
}
