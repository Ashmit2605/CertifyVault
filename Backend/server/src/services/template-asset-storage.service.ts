import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Storage } from "@google-cloud/storage";

type StorageProvider = "local" | "gcs";

const storage = new Storage();

function getStorageRoot(): string {
  return path.resolve(
    process.env.TEMPLATE_ASSET_STORAGE_PATH ??
      path.join(process.cwd(), "private-template-assets"),
  );
}

export function validateTemplateAssetStorageKey(storageKey: string): string {
  if (
    !/^templates\/\d+\/\d+\/[0-9a-f-]{36}-[a-zA-Z0-9._-]+$/.test(storageKey) ||
    storageKey.includes("..")
  ) {
    throw new Error("Template asset storage key is invalid.");
  }
  return storageKey;
}

function getFilePath(storageKey: string) {
  validateTemplateAssetStorageKey(storageKey);
  const root = getStorageRoot();
  const filePath = path.resolve(root, storageKey);
  if (!filePath.startsWith(`${root}${path.sep}`)) {
    throw new Error("Template asset storage key is invalid.");
  }
  return { root, filePath };
}

function getStorageProvider(): StorageProvider {
  const provider =
    process.env.TEMPLATE_ASSET_STORAGE_PROVIDER?.trim() ||
    process.env.CERTIFICATE_STORAGE_PROVIDER?.trim() ||
    "local";
  if (provider !== "local" && provider !== "gcs") {
    throw new Error(
      "TEMPLATE_ASSET_STORAGE_PROVIDER must be either 'local' or 'gcs'.",
    );
  }
  return provider;
}

function getGcsBucket() {
  const bucketName = process.env.GCS_BUCKET_NAME?.trim();
  if (!bucketName) {
    throw new Error(
      "GCS_BUCKET_NAME must be configured when template asset storage uses GCS.",
    );
  }
  return storage.bucket(bucketName);
}

function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function isGcsNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  return error.code === 404 || error.code === "404";
}

async function putGcsTemplateAsset(
  storageKey: string,
  bytes: Buffer,
  mimeType: string,
): Promise<void> {
  const file = getGcsBucket().file(storageKey);
  await file.save(bytes, {
    resumable: bytes.byteLength > 5 * 1024 * 1024,
    validation: "crc32c",
    preconditionOpts: { ifGenerationMatch: 0 },
    metadata: {
      contentType: mimeType,
      cacheControl: "private, no-store",
      metadata: { sha256: sha256Hex(bytes) },
    },
  });
}

export async function storeTemplateAssetFile(
  storageKey: string,
  bytes: Buffer,
  mimeType: string,
): Promise<void> {
  validateTemplateAssetStorageKey(storageKey);
  if (getStorageProvider() === "gcs") {
    await putGcsTemplateAsset(storageKey, bytes, mimeType);
    return;
  }

  const { root, filePath } = getFilePath(storageKey);
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await mkdir(root, { recursive: true, mode: 0o700 });
  await writeFile(filePath, bytes, { flag: "wx", mode: 0o600 });
}

export async function readTemplateAssetFile(storageKey: string): Promise<Buffer> {
  validateTemplateAssetStorageKey(storageKey);
  if (getStorageProvider() === "gcs") {
    const [contents] = await getGcsBucket().file(storageKey).download();
    return contents;
  }

  const { filePath } = getFilePath(storageKey);
  return readFile(filePath);
}

export async function removeTemplateAssetFile(storageKey: string): Promise<void> {
  validateTemplateAssetStorageKey(storageKey);
  if (getStorageProvider() === "gcs") {
    await getGcsBucket().file(storageKey).delete({ ignoreNotFound: true });
    return;
  }

  const { filePath } = getFilePath(storageKey);
  await rm(filePath, { force: true });
}

export async function migrateTemplateAssetToGcs(
  storageKey: string,
  bytes: Buffer,
  mimeType: string,
): Promise<"uploaded" | "already_present"> {
  validateTemplateAssetStorageKey(storageKey);
  if (getStorageProvider() !== "gcs") {
    throw new Error(
      "Set CERTIFICATE_STORAGE_PROVIDER=gcs (or TEMPLATE_ASSET_STORAGE_PROVIDER=gcs) before migrating template assets.",
    );
  }

  const file = getGcsBucket().file(storageKey);
  const hash = sha256Hex(bytes);
  try {
    const [metadata] = await file.getMetadata();
    if (Number(metadata.size) !== bytes.length) {
      throw new Error(
        `Existing GCS object size does not match local template asset: ${storageKey}`,
      );
    }
    if (metadata.metadata?.sha256 && metadata.metadata.sha256 !== hash) {
      throw new Error(
        `Existing GCS object hash does not match local template asset: ${storageKey}`,
      );
    }
    const downloaded = await readTemplateAssetFile(storageKey);
    if (sha256Hex(downloaded) !== hash) {
      throw new Error(
        `Existing GCS object failed SHA-256 verification: ${storageKey}`,
      );
    }
    return "already_present";
  } catch (error) {
    if (!isGcsNotFound(error)) {
      throw error;
    }
  }

  await putGcsTemplateAsset(storageKey, bytes, mimeType);
  const downloaded = await readTemplateAssetFile(storageKey);
  if (sha256Hex(downloaded) !== hash) {
    throw new Error(
      `Uploaded GCS template asset failed SHA-256 verification: ${storageKey}`,
    );
  }
  return "uploaded";
}
