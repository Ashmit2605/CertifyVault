import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import {
  createCertificateQrToken,
  verifyCertificateQrToken,
} from "./qr-token.service.js";
import { setSigningProviderForTests } from "./kms-signing.service.js";

process.env.NODE_ENV = "test";

test("certificate QR tokens bind the certificate and issuer to an Ed25519 signature", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const keyVersion = "projects/test/locations/asia-south1/keyRings/test/cryptoKeys/test/cryptoKeyVersions/1";
  process.env.KMS_TEST_ISSUER_ID = "42";
  process.env.KMS_TEST_KEY_VERSION_RESOURCE_NAME = keyVersion;
  setSigningProviderForTests({
    sign: async (_name, data) => sign(null, Buffer.from(data), privateKey),
    getPublicKey: async () => publicKey.export({ type: "spki", format: "pem" }).toString(),
  });

  const token = await createCertificateQrToken("CV-2026-0123456789ABCDEF", 42, "https://verify.test/CV-2026-0123456789ABCDEF");
  const payload = await verifyCertificateQrToken(token);
  assert.equal(payload.certificateId, "CV-2026-0123456789ABCDEF");
  assert.equal(payload.issuerId, 42);
  assert.equal(payload.version, 1);
  assert.equal(payload.verificationUrl, "https://verify.test/CV-2026-0123456789ABCDEF");
  await assert.rejects(() =>
    verifyCertificateQrToken(
      token,
      "https://tampered.test/CV-2026-0123456789ABCDEF",
    ),
  );

  const [encodedPayload, signature] = token.split(".");
  const changedPayload = Buffer.from(
    JSON.stringify({
      ...payload,
      verificationUrl: "https://tampered.test/CV-2026-0123456789ABCDEF",
    }),
  ).toString("base64url");
  await assert.rejects(() =>
    verifyCertificateQrToken(`${changedPayload}.${signature}`),
  );
  await assert.rejects(() =>
    verifyCertificateQrToken(`${encodedPayload}.${"A".repeat(80)}`),
  );
  setSigningProviderForTests(null);
  delete process.env.KMS_TEST_ISSUER_ID;
  delete process.env.KMS_TEST_KEY_VERSION_RESOURCE_NAME;
});
