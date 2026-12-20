import { createPublicKey } from "node:crypto";
import * as Ed25519Multikey from "@digitalbazaar/ed25519-multikey";
import { and, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { issuerSigningKeys } from "../db/schema.js";
import {
  getKmsClient,
  getSigningProvider,
  KmsSigningError,
} from "./kms-signing.service.js";

export interface IssuerSigningKey {
  issuerId: number;
  keyResourceName: string;
  keyVersionResourceName: string;
  algorithm: string;
  publicKey: string | null;
  publicKeyMultibase: string | null;
  keyStatus: "active" | "rotated" | "retired";
}

function isKmsCode(error: unknown, code: number, name: string): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  return error.code === code || error.code === name;
}

function testKeyForIssuer(issuerId: number): IssuerSigningKey | null {
  if (process.env.NODE_ENV !== "test") return null;
  const testIssuerId = Number(process.env.KMS_TEST_ISSUER_ID);
  const testKeyVersion = process.env.KMS_TEST_KEY_VERSION_RESOURCE_NAME?.trim();
  if (
    Number.isSafeInteger(testIssuerId) &&
    testIssuerId === issuerId &&
    testKeyVersion
  ) {
    return {
      issuerId,
      keyResourceName: testKeyVersion.replace(/\/cryptoKeyVersions\/[^/]+$/, ""),
      keyVersionResourceName: testKeyVersion,
      algorithm: "EC_SIGN_ED25519",
      publicKey: null,
      publicKeyMultibase: null,
      keyStatus: "active",
    };
  }
  return null;
}

async function getActiveKey(issuerId: number): Promise<IssuerSigningKey | null> {
  const [key] = await db
    .select()
    .from(issuerSigningKeys)
    .where(and(
      eq(issuerSigningKeys.issuerId, issuerId),
      eq(issuerSigningKeys.keyStatus, "active"),
    ))
    .limit(1);
  return key ?? null;
}

function getResourceConfig() {
  const location = process.env.GOOGLE_CLOUD_LOCATION?.trim() || "asia-south1";
  const keyRing = process.env.GOOGLE_CLOUD_KEY_RING?.trim() || "certifyvault-keyring";
  if (!/^[a-z0-9-]+$/.test(location) || !/^[a-zA-Z0-9_-]{1,63}$/.test(keyRing)) {
    throw new KmsSigningError("Google Cloud KMS location or key ring configuration is invalid.");
  }
  return { location, keyRing };
}

async function getOrCreateCryptoKey(
  parent: string,
  cryptoKeyId: string,
) {
  const client = getKmsClient();
  let cryptoKey;
  try {
    [cryptoKey] = await client.getCryptoKey(
      { name: `${parent}/cryptoKeys/${cryptoKeyId}` },
      { timeout: 10_000 },
    );
  } catch (error) {
    if (!isKmsCode(error, 5, "NOT_FOUND")) {
      throw new KmsSigningError("Could not read the issuer's KMS key.", error);
    }
    try {
      await client.createCryptoKey(
        {
          parent,
          cryptoKeyId,
          cryptoKey: {
            purpose: "ASYMMETRIC_SIGN",
            versionTemplate: {
              protectionLevel: "SOFTWARE",
              algorithm: "EC_SIGN_ED25519",
            },
            labels: { application: "certifyvault", issuer_id: cryptoKeyId.slice(7, -8) },
          },
          skipInitialVersionCreation: false,
        },
        { timeout: 30_000 },
      );
    } catch (createError) {
      if (!isKmsCode(createError, 6, "ALREADY_EXISTS")) {
        throw new KmsSigningError("Could not create the issuer's KMS key.", createError);
      }
    }
    try {
      [cryptoKey] = await client.getCryptoKey(
        { name: `${parent}/cryptoKeys/${cryptoKeyId}` },
        { timeout: 10_000 },
      );
    } catch (error) {
      throw new KmsSigningError("Could not read the created issuer KMS key.", error);
    }
  }

  if (
    (cryptoKey.purpose !== "ASYMMETRIC_SIGN" && cryptoKey.purpose !== 5) ||
    (cryptoKey.versionTemplate?.algorithm !== "EC_SIGN_ED25519" &&
      cryptoKey.versionTemplate?.algorithm !== 40)
  ) {
    throw new KmsSigningError("The issuer KMS key has an incompatible purpose or algorithm.");
  }

  const keyResourceName = `${parent}/cryptoKeys/${cryptoKeyId}`;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let versions;
    try {
      [versions] = await client.listCryptoKeyVersions(
        { parent: keyResourceName },
        { timeout: 10_000 },
      );
    } catch (error) {
      throw new KmsSigningError("Could not list issuer KMS key versions.", error);
    }
    const enabledVersion = versions
      .filter((version) =>
        version.name &&
        (version.state === "ENABLED" || version.state === 1),
      )
      .sort((left, right) => {
        const leftId = Number(left.name?.split("/").pop());
        const rightId = Number(right.name?.split("/").pop());
        return rightId - leftId;
      })[0];
    if (enabledVersion?.name) return enabledVersion.name;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new KmsSigningError("No enabled issuer KMS key version became available in time.");
}

async function provisionIssuerSigningKey(issuerId: number): Promise<IssuerSigningKey> {
  const existing = await getActiveKey(issuerId);
  if (existing) return existing;

  const client = getKmsClient();
  const projectId = process.env.GOOGLE_CLOUD_PROJECT?.trim() || await client.getProjectId();
  const { location, keyRing } = getResourceConfig();
  const parent = `projects/${projectId}/locations/${location}/keyRings/${keyRing}`;
  const cryptoKeyId = `issuer-${issuerId}-signing`;
  const keyResourceName = `${parent}/cryptoKeys/${cryptoKeyId}`;
  const keyVersionResourceName = await getOrCreateCryptoKey(parent, cryptoKeyId);
  const publicKey = await getSigningProvider().getPublicKey(keyVersionResourceName);
  const publicKeyObject = createPublicKey(publicKey);
  if (publicKeyObject.asymmetricKeyType !== "ed25519") {
    throw new KmsSigningError("The issuer KMS key did not return an Ed25519 public key.");
  }
  const multikey = await Ed25519Multikey.fromJwk({
    jwk: publicKeyObject.export({ format: "jwk" }),
    secretKey: false,
  });
  const exported = await multikey.export({ publicKey: true });
  if (!exported.publicKeyMultibase) {
    throw new KmsSigningError("The issuer KMS public key could not be converted to Multikey.");
  }

  const [created] = await db
    .insert(issuerSigningKeys)
    .values({
      issuerId,
      keyResourceName,
      keyVersionResourceName,
      algorithm: "EC_SIGN_ED25519",
      publicKey,
      publicKeyMultibase: exported.publicKeyMultibase,
      keyStatus: "active",
      updatedAt: new Date(),
    })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const raced = await getActiveKey(issuerId);
  if (raced) return raced;
  throw new KmsSigningError("Issuer KMS key metadata could not be activated.");
}

export async function getIssuerSigningKey(issuerId: number): Promise<IssuerSigningKey> {
  const testKey = testKeyForIssuer(issuerId);
  if (testKey) return testKey;
  const existing = await getActiveKey(issuerId);
  if (existing) return existing;
  return provisionIssuerSigningKey(issuerId);
}

export async function getIssuerSigningKeyByVersion(
  keyVersionResourceName: string,
): Promise<IssuerSigningKey | null> {
  if (process.env.NODE_ENV === "test") {
    const testKey = testKeyForIssuer(Number(process.env.KMS_TEST_ISSUER_ID));
    if (testKey?.keyVersionResourceName === keyVersionResourceName) return testKey;
  }
  const [key] = await db
    .select()
    .from(issuerSigningKeys)
    .where(eq(issuerSigningKeys.keyVersionResourceName, keyVersionResourceName))
    .limit(1);
  return key ?? null;
}
