export interface CredentialReference {
  certificateId: string;
  shareToken?: string;
}

export function parseCredentialReference(value: string): CredentialReference {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("Enter a certificate ID or paste its credential QR link.");
  }

  let certificateId = trimmed;
  let shareToken: string | undefined;

  if (/^https?:\/\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new Error("The credential link is not a valid URL.");
    }

    const segments = url.pathname.split("/").filter(Boolean);
    const credentialIndex = segments.lastIndexOf("credentials");
    if (credentialIndex < 0 || !segments[credentialIndex + 1]) {
      throw new Error("Paste a CertifyVault credential link or enter its certificate ID.");
    }
    certificateId = decodeURIComponent(segments[credentialIndex + 1]);
    shareToken = url.searchParams.get("share") ?? undefined;
  }

  certificateId = certificateId.trim().toUpperCase();
  if (!/^[A-Z0-9-]{8,100}$/.test(certificateId)) {
    throw new Error("Enter a valid certificate ID or paste its credential link.");
  }

  return { certificateId, shareToken };
}
