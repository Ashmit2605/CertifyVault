import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Storage } from "@google-cloud/storage";

const MAX_ISSUE_ATTACHMENT_SIZE = 10 * 1024 * 1024;
const storage = new Storage();

export interface DetectedIssueAttachmentType {
  mimeType: "application/pdf" | "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  extension: "pdf" | "png" | "jpg" | "gif" | "webp";
}

export function detectIssueAttachmentType(
  contents: Buffer,
): DetectedIssueAttachmentType | null {
  if (contents.subarray(0, 5).toString("ascii") === "%PDF-") {
    return { mimeType: "application/pdf", extension: "pdf" };
  }
  if (contents.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { mimeType: "image/png", extension: "png" };
  }
  if (
    contents[0] === 0xff &&
    contents[1] === 0xd8 &&
    contents[2] === 0xff
  ) {
    return { mimeType: "image/jpeg", extension: "jpg" };
  }
  const gifHeader = contents.subarray(0, 6).toString("ascii");
  if (gifHeader === "GIF87a" || gifHeader === "GIF89a") {
    return { mimeType: "image/gif", extension: "gif" };
  }
  if (
    contents.subarray(0, 4).toString("ascii") === "RIFF" &&
    contents.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mimeType: "image/webp", extension: "webp" };
  }
  return null;
}

function getStorageRoot(): string {
  return path.resolve(
    process.env.ISSUE_ATTACHMENT_STORAGE_PATH ??
      path.join(process.cwd(), "private-issue-attachments"),
  );
}

function validateStorageKey(storageKey: string): string {
  if (!/^issue-attachments\/[0-9a-f-]{36}\.(pdf|png|jpg|gif|webp)$/.test(storageKey)) {
    throw new Error("Issue attachment storage key is invalid.");
  }
  return storageKey;
}

function getFilePath(storageKey: string) {
  validateStorageKey(storageKey);
  const root = getStorageRoot();
  const filePath = path.resolve(root, storageKey);
  if (!filePath.startsWith(`${root}${path.sep}`)) {
    throw new Error("Issue attachment storage key is invalid.");
  }
  return { root, filePath };
}

function getStorageProvider(): "local" | "gcs" {
  const provider =
    process.env.ISSUE_ATTACHMENT_STORAGE_PROVIDER?.trim() ||
    process.env.CERTIFICATE_STORAGE_PROVIDER?.trim() ||
    "local";
  if (provider !== "local" && provider !== "gcs") {
    throw new Error(
      "ISSUE_ATTACHMENT_STORAGE_PROVIDER must be either 'local' or 'gcs'.",
    );
  }
  return provider;
}

function getGcsBucket() {
  const bucketName = process.env.GCS_BUCKET_NAME?.trim();
  if (!bucketName) {
    throw new Error(
      "GCS_BUCKET_NAME must be configured when issue attachment storage uses GCS.",
    );
  }
  return storage.bucket(bucketName);
}

export async function storeIssueAttachment(
  contents: Buffer,
  mimeType: DetectedIssueAttachmentType["mimeType"],
): Promise<string> {
  if (contents.length === 0 || contents.length > MAX_ISSUE_ATTACHMENT_SIZE) {
    throw new Error("Issue attachment size is invalid.");
  }

  const extension = mimeType.split("/")[1] === "jpeg"
    ? "jpg"
    : mimeType.split("/")[1];
  const storageKey = `issue-attachments/${randomUUID()}.${extension}`;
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

export async function readIssueAttachment(storageKey: string): Promise<Buffer> {
  validateStorageKey(storageKey);
  if (getStorageProvider() === "gcs") {
    const [contents] = await getGcsBucket().file(storageKey).download();
    return contents;
  }
  const { filePath } = getFilePath(storageKey);
  return readFile(filePath);
}

export async function removeIssueAttachment(storageKey: string): Promise<void> {
  validateStorageKey(storageKey);
  if (getStorageProvider() === "gcs") {
    await getGcsBucket().file(storageKey).delete({ ignoreNotFound: true });
    return;
  }
  const { filePath } = getFilePath(storageKey);
  await rm(filePath, { force: true });
}
