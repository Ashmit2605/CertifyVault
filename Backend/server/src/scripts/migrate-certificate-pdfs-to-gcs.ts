import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { migrateCertificatePdfToGcs } from "../services/certificate-storage.service.js";

async function main(): Promise<void> {
  const provider = process.env.CERTIFICATE_STORAGE_PROVIDER?.trim();
  if (provider !== "gcs") {
    throw new Error(
      "Set CERTIFICATE_STORAGE_PROVIDER=gcs before running this migration.",
    );
  }

  const root = path.resolve(
    process.env.CERTIFICATE_STORAGE_PATH ??
      path.join(process.cwd(), "private-certificates"),
  );
  const localDirectory = path.join(root, "certificates");
  const entries = await readdir(localDirectory, { withFileTypes: true });
  let uploaded = 0;
  let alreadyPresent = 0;

  for (const entry of entries) {
    if (!entry.isFile() || !/^CV-[A-Z0-9-]+\.pdf$/.test(entry.name)) {
      throw new Error(
        `Unexpected entry in local certificate storage: ${entry.name}`,
      );
    }

    const storageKey = `certificates/${entry.name}`;
    const pdf = await readFile(path.join(localDirectory, entry.name));
    const result = await migrateCertificatePdfToGcs(storageKey, pdf);
    if (result === "uploaded") {
      uploaded += 1;
    } else {
      alreadyPresent += 1;
    }
  }

  console.info(
    `GCS certificate migration complete: ${uploaded} uploaded, ${alreadyPresent} already verified.`,
  );
}

main().catch((error: unknown) => {
  console.error("GCS certificate migration failed:", error);
  process.exitCode = 1;
});
