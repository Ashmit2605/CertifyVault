import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  readCertificatePdf,
  removeCertificatePdf,
  storeCertificatePdf,
} from "./certificate-storage.service.js";

const storageEnvironmentVariables = [
  "CERTIFICATE_STORAGE_PROVIDER",
  "CERTIFICATE_STORAGE_PATH",
  "GCS_BUCKET_NAME",
] as const;

function saveStorageEnvironment(): Map<string, string | undefined> {
  return new Map(
    storageEnvironmentVariables.map((name) => [name, process.env[name]]),
  );
}

function restoreStorageEnvironment(
  original: Map<string, string | undefined>,
): void {
  for (const [name, value] of original) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

test("local certificate storage preserves round-trip integrity and removal", async () => {
  const originalEnvironment = saveStorageEnvironment();
  const storagePath = await mkdtemp(path.join(os.tmpdir(), "certifyvault-"));
  const storageKey = "certificates/CV-2026-TEST00001.pdf";
  const pdf = Buffer.from("%PDF-test");
  const hash = createHash("sha256").update(pdf).digest("hex");
  process.env.CERTIFICATE_STORAGE_PROVIDER = "local";
  process.env.CERTIFICATE_STORAGE_PATH = storagePath;

  try {
    await storeCertificatePdf(storageKey, pdf);
    assert.deepEqual(await readCertificatePdf(storageKey, hash), pdf);
    assert.deepEqual(
      await readFile(
        path.join(storagePath, "certificates", "CV-2026-TEST00001.pdf"),
      ),
      pdf,
    );
    await assert.rejects(
      readCertificatePdf(storageKey, "0".repeat(64)),
      /SHA-256 integrity check/,
    );

    await removeCertificatePdf(storageKey);
    await assert.rejects(readCertificatePdf(storageKey, hash));
  } finally {
    restoreStorageEnvironment(originalEnvironment);
    await rm(storagePath, { recursive: true, force: true });
  }
});

test("GCS mode fails explicitly when the bucket is not configured", async () => {
  const originalEnvironment = saveStorageEnvironment();
  for (const name of storageEnvironmentVariables) {
    delete process.env[name];
  }
  process.env.CERTIFICATE_STORAGE_PROVIDER = "gcs";

  try {
    await assert.rejects(
      storeCertificatePdf(
        "certificates/CV-2026-TEST00002.pdf",
        Buffer.from("%PDF-test"),
      ),
      /GCS_BUCKET_NAME must be configured/,
    );
  } finally {
    restoreStorageEnvironment(originalEnvironment);
  }
});

test("certificate storage rejects keys outside its certificate namespace", async () => {
  const originalEnvironment = saveStorageEnvironment();
  process.env.CERTIFICATE_STORAGE_PROVIDER = "local";

  try {
    await assert.rejects(
      storeCertificatePdf("../CV-2026-TEST00003.pdf", Buffer.from("%PDF-test")),
      /storage key is invalid/,
    );
  } finally {
    restoreStorageEnvironment(originalEnvironment);
  }
});
