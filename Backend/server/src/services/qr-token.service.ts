import { createPublicKey, verify } from "node:crypto";
import {
  getIssuerSigningKey,
  getIssuerSigningKeyByVersion,
} from "./issuer-signing-key.service.js";
import { getSigningProvider } from "./kms-signing.service.js";

export const QR_DOMAIN = "CERTIFYVAULT-QR-V1";

export interface CertificateQrPayload {
  certificateId: string;
  issuerId: number;
  version: 1;
  issuedAt: number;
  keyId: string;
  verificationUrl: string;
}

export class QrTokenConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QrTokenConfigurationError";
  }
}

function canonicalQrPayload(payload: CertificateQrPayload): Buffer {
  const canonical = {
    certificateId: payload.certificateId,
    issuerId: payload.issuerId,
    issuedAt: payload.issuedAt,
    keyId: payload.keyId,
    verificationUrl: payload.verificationUrl,
    version: payload.version,
  };
  return Buffer.from(`${QR_DOMAIN}\n${JSON.stringify(canonical)}`, "utf8");
}

export function normalizeVerificationUrl(value: string): string {
  const url = new URL(value);
  url.searchParams.delete("token");
  url.hash = "";
  return url.toString();
}

export async function createCertificateQrToken(
  certificateId: string,
  issuerId: number,
  verificationUrl: string,
): Promise<string> {
  const signingKey = await getIssuerSigningKey(issuerId);
  if (signingKey.algorithm !== "EC_SIGN_ED25519") {
    throw new QrTokenConfigurationError("Issuer QR signing key is not Ed25519.");
  }
  const payload: CertificateQrPayload = {
    certificateId,
    issuerId,
    version: 1,
    issuedAt: Date.now(),
    keyId: signingKey.keyVersionResourceName,
    verificationUrl,
  };
  const signingInput = canonicalQrPayload(payload);
  const signature = await getSigningProvider().sign(
    signingKey.keyVersionResourceName,
    signingInput,
  );
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encodedPayload}.${Buffer.from(signature).toString("base64url")}`;
}

export async function verifyCertificateQrToken(
  token: string,
  expectedVerificationUrl?: string,
): Promise<CertificateQrPayload> {
  if (token.length > 4096) throw new Error("Certificate QR token is invalid.");
  const [encodedPayload, encodedSignature, ...rest] = token.split(".");
  if (!encodedPayload || !encodedSignature || rest.length > 0) {
    throw new Error("Certificate QR token is invalid.");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    throw new Error("Certificate QR token is invalid.");
  }

  if (
    typeof payload !== "object" ||
    payload === null ||
    !("certificateId" in payload) ||
    typeof payload.certificateId !== "string" ||
    !/^[A-Z0-9-]{8,100}$/.test(payload.certificateId) ||
    !("issuerId" in payload) ||
    typeof payload.issuerId !== "number" ||
    !Number.isSafeInteger(payload.issuerId) ||
    payload.issuerId < 1 ||
    !("version" in payload) ||
    payload.version !== 1 ||
    !("issuedAt" in payload) ||
    typeof payload.issuedAt !== "number" ||
    !Number.isSafeInteger(payload.issuedAt) ||
    !("keyId" in payload) ||
    typeof payload.keyId !== "string" ||
    payload.keyId.length < 1 ||
    payload.keyId.length > 512 ||
    !("verificationUrl" in payload) ||
    typeof payload.verificationUrl !== "string"
  ) {
    throw new Error("Certificate QR token payload is invalid.");
  }

  const qrPayload = payload as CertificateQrPayload;
  const mappedKey = await getIssuerSigningKeyByVersion(qrPayload.keyId);
  if (!mappedKey || mappedKey.issuerId !== qrPayload.issuerId) {
    throw new Error("Certificate QR signing key is not recognized.");
  }
  const pem =
    mappedKey.publicKey ??
    await getSigningProvider().getPublicKey(qrPayload.keyId);
  const publicKey = createPublicKey(pem);
  if (publicKey.asymmetricKeyType !== "ed25519") {
    throw new QrTokenConfigurationError("Certificate QR verification key is not Ed25519.");
  }
  const validSignature = verify(
    null,
    canonicalQrPayload(qrPayload),
    publicKey,
    Buffer.from(encodedSignature, "base64url"),
  );
  if (!validSignature) {
    throw new Error("Certificate QR token signature is invalid.");
  }
  if (
    expectedVerificationUrl &&
    normalizeVerificationUrl(qrPayload.verificationUrl) !==
      normalizeVerificationUrl(expectedVerificationUrl)
  ) {
    throw new Error("Certificate QR verification URL does not match.");
  }
  return qrPayload;
}
