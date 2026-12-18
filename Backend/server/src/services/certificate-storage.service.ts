import { createHash, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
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
