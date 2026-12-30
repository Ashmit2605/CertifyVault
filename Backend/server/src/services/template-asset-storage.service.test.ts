import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  readTemplateAssetFile,
  removeTemplateAssetFile,
  storeTemplateAssetFile,
  validateTemplateAssetStorageKey,
} from "./template-asset-storage.service.js";

const SAMPLE_KEY = "templates/2/10/7071a7e3-4af0-40a5-a5aa-ca606104d231-1sem.pdf";

test("template asset storage rejects invalid keys outside templates/ namespace", () => {
  assert.throws(() => validateTemplateAssetStorageKey("../secret.pdf"));
  assert.throws(() => validateTemplateAssetStorageKey("certificates/CV-123.pdf"));
  assert.equal(validateTemplateAssetStorageKey(SAMPLE_KEY), SAMPLE_KEY);
});

test("local template asset storage preserves round-trip integrity and removal", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "cv-tpl-assets-"));
  const prevProvider = process.env.TEMPLATE_ASSET_STORAGE_PROVIDER;
  const prevCertProvider = process.env.CERTIFICATE_STORAGE_PROVIDER;
  const prevPath = process.env.TEMPLATE_ASSET_STORAGE_PATH;
  process.env.TEMPLATE_ASSET_STORAGE_PROVIDER = "local";
  process.env.TEMPLATE_ASSET_STORAGE_PATH = tempRoot;
  try {
    const payload = Buffer.from("%PDF-1.7\nsynthetic template\n", "ascii");
    await storeTemplateAssetFile(SAMPLE_KEY, payload, "application/pdf");
    const loaded = await readTemplateAssetFile(SAMPLE_KEY);
    assert.deepEqual(loaded, payload);
    await removeTemplateAssetFile(SAMPLE_KEY);
    await assert.rejects(() => readTemplateAssetFile(SAMPLE_KEY));
  } finally {
    if (prevProvider === undefined) delete process.env.TEMPLATE_ASSET_STORAGE_PROVIDER;
    else process.env.TEMPLATE_ASSET_STORAGE_PROVIDER = prevProvider;
    if (prevCertProvider === undefined) delete process.env.CERTIFICATE_STORAGE_PROVIDER;
    else process.env.CERTIFICATE_STORAGE_PROVIDER = prevCertProvider;
    if (prevPath === undefined) delete process.env.TEMPLATE_ASSET_STORAGE_PATH;
    else process.env.TEMPLATE_ASSET_STORAGE_PATH = prevPath;
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test("template asset GCS mode fails explicitly when bucket is not configured", async () => {
  const prevProvider = process.env.TEMPLATE_ASSET_STORAGE_PROVIDER;
  const prevBucket = process.env.GCS_BUCKET_NAME;
  process.env.TEMPLATE_ASSET_STORAGE_PROVIDER = "gcs";
  delete process.env.GCS_BUCKET_NAME;
  try {
    await assert.rejects(
      () => storeTemplateAssetFile(SAMPLE_KEY, Buffer.from("%PDF-1.4"), "application/pdf"),
      /GCS_BUCKET_NAME/,
    );
  } finally {
    if (prevProvider === undefined) delete process.env.TEMPLATE_ASSET_STORAGE_PROVIDER;
    else process.env.TEMPLATE_ASSET_STORAGE_PROVIDER = prevProvider;
    if (prevBucket === undefined) delete process.env.GCS_BUCKET_NAME;
    else process.env.GCS_BUCKET_NAME = prevBucket;
  }
});
