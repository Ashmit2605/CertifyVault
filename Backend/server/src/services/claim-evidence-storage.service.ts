import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Storage } from "@google-cloud/storage";
import {
  detectIssueAttachmentType,
  type DetectedIssueAttachmentType,
} from "./issue-attachment-storage.service.js";

export const MAX_CLAIM_EVIDENCE_SIZE = 10 * 1024 * 1024;
const storage = new Storage();

export { detectIssueAttachmentType, type DetectedIssueAttachmentType };

function getStorageRoot(): string {
  return path.resolve(
    process.env.CLAIM_EVIDENCE_STORAGE_PATH ??
      path.join(process.cwd(), "private-claim-evidence"),
  );
}

function validateStorageKey(storageKey: string): string {
  if (!/^claim-evidence\/[0-9a-f-]{36}\.(pdf|png|jpg|gif|webp)$/.test(storageKey)) {
    throw new Error("Claim evidence storage key is invalid.");
  }
  return storageKey;
}

function getFilePath(storageKey: string) {
  validateStorageKey(storageKey);
  const root = getStorageRoot();
  const filePath = path.resolve(root, storageKey);
  if (!filePath.startsWith(`${root}${path.sep}`)) {
    throw new Error("Claim evidence storage key is invalid.");
  }
  return { root, filePath };
}

function getStorageProvider(): "local" | "gcs" {
  const provider =
    process.env.CLAIM_EVIDENCE_STORAGE_PROVIDER?.trim() ||
    process.env.CERTIFICATE_STORAGE_PROVIDER?.trim() ||
    "local";
  if (provider !== "local" && provider !== "gcs") {
    throw new Error(
      "CLAIM_EVIDENCE_STORAGE_PROVIDER must be either 'local' or 'gcs'.",
    );
  }
  return provider;
}

function getGcsBucket() {
  const bucketName = process.env.GCS_BUCKET_NAME?.trim();
  if (!bucketName) {
    throw new Error(
      "GCS_BUCKET_NAME must be configured when claim evidence storage uses GCS.",
    );
  }
  return storage.bucket(bucketName);
}

export async function storeClaimEvidence(
  contents: Buffer,
  mimeType: DetectedIssueAttachmentType["mimeType"],
): Promise<string> {
  if (contents.length === 0 || contents.length > MAX_CLAIM_EVIDENCE_SIZE) {
    throw new Error("Claim evidence size is invalid.");
  }

  const extension = mimeType.split("/")[1] === "jpeg"
    ? "jpg"
    : mimeType.split("/")[1];
  const storageKey = `claim-evidence/${randomUUID()}.${extension}`;
  validateStorageKey(storageKey);

  if (getStorageProvider() === "gcs") {
    await getGcsBucket().file(storageKey).save(contents, {
      resumable: false,
      validation: "crc32c",
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: {
        contentType: mimeType,
        cacheControl: "private, no-store",
      },
    });
    return storageKey;
  }

  const { root, filePath } = getFilePath(storageKey);
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await mkdir(root, { recursive: true, mode: 0o700 });
  await writeFile(filePath, contents, { flag: "wx", mode: 0o600 });
  return storageKey;
}

export async function readClaimEvidence(storageKey: string): Promise<Buffer> {
  validateStorageKey(storageKey);
  if (getStorageProvider() === "gcs") {
    const [contents] = await getGcsBucket().file(storageKey).download();
    return contents;
  }
  const { filePath } = getFilePath(storageKey);
  return readFile(filePath);
}

export async function removeClaimEvidence(storageKey: string): Promise<void> {
  validateStorageKey(storageKey);
  if (getStorageProvider() === "gcs") {
    await getGcsBucket().file(storageKey).delete({ ignoreNotFound: true });
    return;
  }
  const { filePath } = getFilePath(storageKey);
  await rm(filePath, { force: true });
}
