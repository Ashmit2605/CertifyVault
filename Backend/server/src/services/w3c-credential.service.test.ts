import assert from "node:assert/strict";
import { test } from "node:test";
import * as Ed25519Multikey from "@digitalbazaar/ed25519-multikey";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  createSignedAcademicCredential,
  verifySignedW3cCredential,
} from "./w3c-credential.service.js";
import { setSigningProviderForTests } from "./kms-signing.service.js";

process.env.NODE_ENV = "test";

test("W3C academic credentials use a verifiable EdDSA RDFc Data Integrity proof", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const jwk = publicKey.export({ format: "jwk" });
  const multikey = await Ed25519Multikey.fromJwk({ jwk, secretKey: false });
  const exported = await multikey.export({ publicKey: true });
  assert.ok(exported.publicKeyMultibase);
  process.env.KMS_TEST_ISSUER_ID = "42";
  process.env.KMS_TEST_KEY_VERSION_RESOURCE_NAME =
    "projects/test/locations/asia-south1/keyRings/test/cryptoKeys/test/cryptoKeyVersions/1";
  setSigningProviderForTests({
    sign: async (_name, data) => sign(null, Buffer.from(data), privateKey),
    getPublicKey: async () => pem,
  });

  try {
    const result = await createSignedAcademicCredential({
      issuerId: 42,
      issuerName: "Example Institute",
      certificateId: "CV-2026-TEST00001",
      certificateNumber: "DEG-2026-1",
      certificateType: "degree",
      title: "Bachelor of Science",
      studentName: "Example Student",
      course: "Computer Science",
      grade: "A",
      issueDate: "2026-06-01",
      expiryDate: null,
      certificateHash: "a".repeat(64),
    });

    assert.equal(result.credential.type instanceof Array, true);
    assert.equal(result.proofKeyId, `did:key:${exported.publicKeyMultibase}#${exported.publicKeyMultibase}`);
    assert.equal(
      await verifySignedW3cCredential(result.credential, result.credentialDigest),
      true,
    );

    const modified = structuredClone(result.credential);
    const subject = modified.credentialSubject;
    assert.equal(typeof subject, "object");
    assert.notEqual(subject, null);
    (subject as Record<string, unknown>).title = "Modified title";
    assert.equal(await verifySignedW3cCredential(modified), false);
  } finally {
    setSigningProviderForTests(null);
    delete process.env.KMS_TEST_ISSUER_ID;
    delete process.env.KMS_TEST_KEY_VERSION_RESOURCE_NAME;
  }
});
