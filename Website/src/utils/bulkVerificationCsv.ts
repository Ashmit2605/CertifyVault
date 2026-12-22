export const MAX_BULK_VERIFICATIONS = 50;
export const MAX_BULK_CSV_BYTES = 1024 * 1024;

export interface BulkCredentialReference {
  lineNumber: number;
  value: string;
}

function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];

    if (inQuotes) {
      if (character === '"' && csv[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        inQuotes = false;
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"' && field.length === 0) {
      inQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      row.push(field);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      field = "";
      if (character === "\r" && csv[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
  }

  if (inQuotes) {
    throw new Error("The CSV contains an unclosed quoted field.");
  }

  row.push(field);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function normalizeHeader(value: string) {
  return value.replace(/^\uFEFF/, "").trim().toLowerCase().replace(/[\s-]/g, "_");
}

export function parseBulkCredentialCsv(csv: string): BulkCredentialReference[] {
  const rows = parseCsvRows(csv.replace(/^\uFEFF/, ""));
  if (rows.length === 0) {
    throw new Error("The CSV is empty.");
  }

  const headers = rows[0].map(normalizeHeader);
  const idColumn = headers.findIndex((header) =>
    ["certificate_id", "certificateid", "credential_id", "credentialid", "id"].includes(header),
  );
  const urlColumn = headers.findIndex((header) =>
    ["credential_url", "credentialurl", "qr_url", "qrurl", "url", "link"].includes(header),
  );
  const hasHeader = idColumn >= 0 || urlColumn >= 0;
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const references = dataRows.flatMap((values, index) => {
    const idValue = idColumn >= 0 ? values[idColumn]?.trim() ?? "" : "";
    const urlValue = urlColumn >= 0 ? values[urlColumn]?.trim() ?? "" : "";
    const value = hasHeader ? urlValue || idValue : values[0]?.trim() ?? "";

    return value ? [{ lineNumber: hasHeader ? index + 2 : index + 1, value }] : [];
  });

  if (references.length === 0) {
    throw new Error("No certificate IDs or credential URLs were found in the CSV.");
  }
  if (references.length > MAX_BULK_VERIFICATIONS) {
    throw new Error(`A batch can contain at most ${MAX_BULK_VERIFICATIONS} credentials.`);
  }

  return references;
}
