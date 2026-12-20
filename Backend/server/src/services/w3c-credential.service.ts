import { createHash } from "node:crypto";
import * as Ed25519Multikey from "@digitalbazaar/ed25519-multikey";
import multikeyContext from "@digitalbazaar/multikey-context";
import { contexts as credentialContexts } from "@digitalbazaar/credentials-context";
import { DataIntegrityProof } from "@digitalbazaar/data-integrity";
import { cryptosuite as eddsaRdfc2022 } from "@digitalbazaar/eddsa-rdfc-2022-cryptosuite";
import { driver as createDidKeyDriver } from "@digitalbazaar/did-method-key";
import { verifyCredential } from "@digitalbazaar/vc";
import jsigs from "jsonld-signatures";
import securityContext from "@digitalbazaar/security-context";
import { createPublicKey } from "node:crypto";
import { getIssuerSigningKey } from "./issuer-signing-key.service.js";
import { getSigningProvider } from "./kms-signing.service.js";

interface SignedCredentialResult {
  credential: Record<string, unknown>;
  credentialDigest: string;
  proofKeyId: string;
}

interface AcademicCredentialInput {
  issuerId: number;
  issuerName: string;
  certificateId: string;
  certificateNumber: string | null;
  certificateType: string;
  title: string;
  studentName: string;
  course: string;
  grade: string | null;
  issueDate: string;
  expiryDate: string | null;
  certificateHash: string;
}

const didContextUrl = "https://www.w3.org/ns/did/v1";
const didContext = {
  "@context": {
    "@protected": true,
    id: "@id",
    type: "@type",
    assertionMethod: {
      "@id": "https://www.w3.org/ns/did#assertionMethod",
      "@type": "@id",
      "@container": "@set",
    },
    authentication: {
      "@id": "https://www.w3.org/ns/did#authentication",
      "@type": "@id",
      "@container": "@set",
    },
    controller: {
      "@id": "https://www.w3.org/ns/did#controller",
      "@type": "@id",
    },
    verificationMethod: {
      "@id": "https://www.w3.org/ns/did#verificationMethod",
      "@type": "@id",
      "@container": "@set",
    },
  },
};

const contextDocuments = new Map<string, unknown>([
  ...credentialContexts.entries(),
  ...securityContext.contexts.entries(),
  ...multikeyContext.contexts.entries(),
  [didContextUrl, didContext],
]);

const didKeyDriver = createDidKeyDriver();
didKeyDriver.use({
  multibaseMultikeyHeader: "z6Mk",
  fromMultibase: Ed25519Multikey.from,
});

export class W3cCredentialConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "W3cCredentialConfigurationError";
  }
}

async function documentLoader(url: string) {
  const context = contextDocuments.get(url);
  if (context) {
    return { contextUrl: null, documentUrl: url, document: context };
  }
  if (url.startsWith("did:key:")) {
    return {
      contextUrl: null,
      documentUrl: url,
      document: await didKeyDriver.get({ did: url }),
    };
  }
  throw new Error(`Unrecognized JSON-LD document URL: ${url}`);
}

function credentialDigest(credential: Record<string, unknown>) {
  const canonicalize = (value: unknown): string => {
    if (Array.isArray(value)) {
      return `[${value.map(canonicalize).join(",")}]`;
    }
    if (typeof value === "object" && value !== null) {
      return `{${Object.keys(value)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${canonicalize((value as Record<string, unknown>)[key])}`)
        .join(",")}}`;
    }
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new Error("Credential cannot be canonically serialized.");
    return encoded;
  };
  return createHash("sha256")
    .update(canonicalize(credential))
    .digest("hex");
}

export async function createSignedAcademicCredential(
  input: AcademicCredentialInput,
): Promise<SignedCredentialResult> {
  const signingKey = await getIssuerSigningKey(input.issuerId);
  if (signingKey.algorithm !== "EC_SIGN_ED25519") {
    throw new W3cCredentialConfigurationError("Issuer KMS key is not Ed25519.");
  }
  const pem =
    signingKey.publicKey ??
    await getSigningProvider().getPublicKey(signingKey.keyVersionResourceName);
  const publicKeyObject = createPublicKey(pem);
  if (publicKeyObject.asymmetricKeyType !== "ed25519") {
    throw new W3cCredentialConfigurationError("Issuer KMS public key is not Ed25519.");
  }
  const publicKeyJwk = publicKeyObject.export({ format: "jwk" });
  const publicKeyPair = await Ed25519Multikey.fromJwk({
    jwk: publicKeyJwk,
    secretKey: false,
  });
  const exportedPublicKey = await publicKeyPair.export({ publicKey: true });
  if (typeof exportedPublicKey.publicKeyMultibase !== "string") {
    throw new W3cCredentialConfigurationError("Issuer KMS public key is invalid.");
  }
  const publicKeyMultibase =
    signingKey.publicKeyMultibase ?? exportedPublicKey.publicKeyMultibase;
  const issuerDid = `did:key:${publicKeyMultibase}`;
  const proofKeyId = `${issuerDid}#${publicKeyMultibase}`;

  const issuedDate = new Date(`${input.issueDate}T00:00:00.000Z`);
  const credential: Record<string, unknown> = {
    "@context": [
      "https://www.w3.org/ns/credentials/v2",
      {
        cv: "urn:certifyvault:credentials#",
        AcademicCredential: "cv:AcademicCredential",
        certificateId: "cv:certificateId",
        certificateNumber: "cv:certificateNumber",
        certificateType: "cv:certificateType",
        course: "cv:course",
        grade: "cv:grade",
        title: "cv:title",
        certificateHash: "cv:certificateHash",
        name: "https://schema.org/name",
      },
    ],
    id: `urn:uuid:${crypto.randomUUID()}`,
    type: ["VerifiableCredential", "AcademicCredential"],
    issuer: { id: issuerDid, name: input.issuerName },
    validFrom: issuedDate.toISOString(),
    credentialSubject: {
      certificateId: input.certificateId,
      ...(input.certificateNumber ? { certificateNumber: input.certificateNumber } : {}),
      certificateType: input.certificateType,
      title: input.title,
      name: input.studentName,
      course: input.course,
      ...(input.grade ? { grade: input.grade } : {}),
      certificateHash: input.certificateHash,
    },
  };
  if (input.expiryDate) {
    credential.validUntil = new Date(`${input.expiryDate}T23:59:59.000Z`).toISOString();
  }

  const kmsSigner = {
    id: proofKeyId,
    algorithm: "Ed25519",
    sign: async ({ data }: { data: Uint8Array }) =>
      getSigningProvider().sign(signingKey.keyVersionResourceName, data),
  };
  const suite = new DataIntegrityProof({
    signer: kmsSigner,
    cryptosuite: eddsaRdfc2022,
  });
  const signed = await jsigs.sign(credential, {
    suite,
    purpose: new jsigs.purposes.AssertionProofPurpose(),
    documentLoader,
  });
  const signedCredential = signed as Record<string, unknown>;
  const proof = signedCredential.proof;
  if (
    typeof proof !== "object" ||
    proof === null ||
    !("verificationMethod" in proof) ||
    typeof proof.verificationMethod !== "string"
  ) {
    throw new Error("W3C credential signing returned an invalid proof.");
  }
  return {
    credential: signedCredential,
    credentialDigest: credentialDigest(signedCredential),
    proofKeyId: proof.verificationMethod,
  };
}

export async function verifySignedW3cCredential(
  credential: Record<string, unknown>,
  expectedDigest?: string,
) {
  if (expectedDigest && credentialDigest(credential) !== expectedDigest) {
    return false;
  }
  const suite = new DataIntegrityProof({ cryptosuite: eddsaRdfc2022 });
  const result = await verifyCredential({
    credential,
    suite,
    documentLoader,
  });
  return result.verified === true;
}
