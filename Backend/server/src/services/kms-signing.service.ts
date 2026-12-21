import { createPublicKey } from "node:crypto";
import { KeyManagementServiceClient } from "@google-cloud/kms";

export interface SigningProvider {
  sign(keyVersionResourceName: string, signingInput: Uint8Array): Promise<Uint8Array>;
  getPublicKey(keyVersionResourceName: string): Promise<string>;
}

const kmsClient = new KeyManagementServiceClient();

export function getKmsClient(): KeyManagementServiceClient {
  return kmsClient;
}

export class KmsSigningError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message);
    if (cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = cause;
    }
    this.name = "KmsSigningError";
  }
}

export class KmsSigningProvider implements SigningProvider {
  constructor(private readonly client = getKmsClient()) {}

  async sign(keyVersionResourceName: string, signingInput: Uint8Array): Promise<Uint8Array> {
    if (!keyVersionResourceName) {
      throw new KmsSigningError("KMS key version resource name is required.");
    }
    try {
      const [result] = await this.client.asymmetricSign(
        {
          name: keyVersionResourceName,
          data: Buffer.from(signingInput),
        },
        {
          timeout: 10_000,
          retry: { retryCodes: [1, 4, 14] },
        },
      );
      if (!result.signature) {
        throw new KmsSigningError("KMS returned no Ed25519 signature.");
      }
      const signature = typeof result.signature === "string"
        ? Buffer.from(result.signature, "base64")
        : Buffer.from(result.signature);
      return new Uint8Array(signature);
    } catch (error) {
      if (error instanceof KmsSigningError) throw error;
      throw new KmsSigningError("Google Cloud KMS signing failed.", error);
    }
  }

  async getPublicKey(keyVersionResourceName: string): Promise<string> {
    if (!keyVersionResourceName) {
      throw new KmsSigningError("KMS key version resource name is required.");
    }
    try {
      const [result] = await this.client.getPublicKey({ name: keyVersionResourceName });
      if (!result.pem) {
        throw new KmsSigningError("KMS returned no public key.");
      }
      return result.pem;
    } catch (error) {
      if (error instanceof KmsSigningError) throw error;
      throw new KmsSigningError("Google Cloud KMS public-key retrieval failed.", error);
    }
  }
}

let signingProvider: SigningProvider = new KmsSigningProvider();

export function getSigningProvider(): SigningProvider {
  return signingProvider;
}

export function setSigningProviderForTests(provider: SigningProvider | null): void {
  signingProvider = provider ?? new KmsSigningProvider();
}

export function ed25519PublicKeyToDer(publicKeyPem: string): Buffer {
  return Buffer.from(
    createPublicKey(publicKeyPem).export({ type: "spki", format: "der" }) as Buffer,
  );
}
