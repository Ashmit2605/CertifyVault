import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  migrateTemplateAssetToGcs,
  validateTemplateAssetStorageKey,
} from "../services/template-asset-storage.service.js";

function detectAssetMimeType(bytes: Buffer): "application/pdf" | "image/png" | "image/jpeg" {
  if (bytes.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  throw new Error("Unsupported template asset file type detected during migration.");
}

async function walkFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walkFiles(fullPath)));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

async function main(): Promise<void> {
  const provider =
    process.env.TEMPLATE_ASSET_STORAGE_PROVIDER?.trim() ||
    process.env.CERTIFICATE_STORAGE_PROVIDER?.trim();
  if (provider !== "gcs") {
    throw new Error(
      "Set CERTIFICATE_STORAGE_PROVIDER=gcs (or TEMPLATE_ASSET_STORAGE_PROVIDER=gcs) before running this migration.",
    );
  }

  const root = path.resolve(
    process.env.TEMPLATE_ASSET_STORAGE_PATH ??
      path.join(process.cwd(), "private-template-assets"),
  );
  const templatesDir = path.join(root, "templates");
  const files = await walkFiles(templatesDir);
  let uploaded = 0;
  let alreadyPresent = 0;

  for (const fullPath of files) {
    const storageKey = path.relative(root, fullPath).split(path.sep).join("/");
    validateTemplateAssetStorageKey(storageKey);
    const bytes = await readFile(fullPath);
    const mimeType = detectAssetMimeType(bytes);
    const result = await migrateTemplateAssetToGcs(storageKey, bytes, mimeType);
    if (result === "uploaded") {
      uploaded += 1;
    } else {
      alreadyPresent += 1;
    }
    console.info(`[${result}] ${storageKey}`);
  }

  console.info(
    `GCS template asset migration complete: ${uploaded} uploaded, ${alreadyPresent} already verified.`,
  );
}

main().catch((error: unknown) => {
  console.error("GCS template asset migration failed:", error);
  process.exitCode = 1;
});
