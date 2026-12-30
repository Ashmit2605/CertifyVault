import type { Template } from "@pdfme/common";

type FontWeight = "normal" | "bold";
type FontStyle = "normal" | "italic";

const GOOGLE_FONTS_CSS = "https://fonts.googleapis.com/css2";
const fontCache = new Map<string, Promise<Uint8Array | null>>();

function normalizeFamily(raw: string): string {
  const family = raw
    .replace(/^[A-Z]{1,3}\+/u, "")
    .replace(/[-_, ](?:Regular|Bold|Italic|Oblique|Medium|Light|Book|MT)$/iu, "")
    .replace(/(?:Regular|Bold|Italic|Oblique|Medium|Light|Book|MT)$/iu, "")
    .replace(/\s+/gu, " ")
    .trim();
  const aliases: Record<string, string> = {
    Arial: "Open Sans",
    Calibri: "Lato",
    "Times New Roman": "Merriweather",
    Georgia: "Merriweather",
    Helvetica: "Roboto",
    "Helvetica Neue": "Roboto",
  };
  return aliases[family] ?? family;
}

function googleFamilyUrl(family: string): string {
  const encoded = encodeURIComponent(family).replace(/%20/gu, "+");
  return `${GOOGLE_FONTS_CSS}?family=${encoded}:ital,wght@0,400;0,700;1,400;1,700&display=swap`;
}

async function downloadGoogleFont(family: string, weight: FontWeight, style: FontStyle): Promise<Uint8Array | null> {
  const key = `${family}|${weight}|${style}`;
  const cached = fontCache.get(key);
  if (cached) return cached;
  const request = (async () => {
    try {
      const cssResponse = await fetch(googleFamilyUrl(family), {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(5000),
      });
      if (!cssResponse.ok) return null;
      const css = await cssResponse.text();
      const wantedWeight = weight === "bold" ? "700" : "400";
      const wantedStyle = style === "italic" ? "italic" : "normal";
      const block = css.match(new RegExp(`@font-face\\s*\\{[^}]*font-style:\\s*${wantedStyle}[^}]*font-weight:\\s*${wantedWeight}[^}]*\\}`, "iu"));
      const url = block?.[0].match(/url\(([^)]+)\)/iu)?.[1]?.replace(/["']/gu, "");
      if (!url) return null;
      const fontResponse = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!fontResponse.ok) return null;
      return new Uint8Array(await fontResponse.arrayBuffer());
    } catch {
      return null;
    }
  })();
  fontCache.set(key, request);
  return request;
}

function fieldStyle(field: Record<string, unknown>): { family: string; weight: FontWeight; style: FontStyle } | null {
  const rawFamily = typeof field._sourceFontName === "string" ? field._sourceFontName : "";
  if (!rawFamily) return null;
  return {
    family: normalizeFamily(rawFamily),
    weight: field._sourceFontWeight === "bold" ? "bold" : "normal",
    style: field._sourceFontStyle === "italic" ? "italic" : "normal",
  };
}

/** Resolve free Google Fonts for OCR-created fields without making font availability mandatory. */
export async function prepareTemplateFonts(template: Template): Promise<{ template: Template; font: Record<string, { data: Uint8Array; fallback?: boolean }> }> {
  const font: Record<string, { data: Uint8Array; fallback?: boolean }> = {};
  const schemas = template.schemas.map((page) => page.map((schema) => ({ ...schema })));
  const requests = new Map<string, { family: string; weight: FontWeight; style: FontStyle }>();

  for (const page of schemas) {
    for (const schema of page) {
      const style = fieldStyle(schema as Record<string, unknown>);
      if (!style) continue;
      const fontName = `${style.family}-${style.weight}-${style.style}`;
      requests.set(fontName, style);
    }
  }

  const resolved = new Set<string>();
  await Promise.all([...requests.entries()].map(async ([fontName, style]) => {
    const data = await downloadGoogleFont(style.family, style.weight, style.style);
    if (data) {
      font[fontName] = { data };
      resolved.add(fontName);
    }
  }));

  for (const page of schemas) {
    for (const schema of page) {
      const style = fieldStyle(schema as Record<string, unknown>);
      if (!style) continue;
      const fontName = `${style.family}-${style.weight}-${style.style}`;
      if (resolved.has(fontName)) schema.fontName = fontName;
    }
  }

  return { template: { ...template, schemas }, font };
}
