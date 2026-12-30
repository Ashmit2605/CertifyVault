import { getDefaultFont } from "@pdfme/common";
import PDFDocumentKit from "pdfkit";
import type { BulkFinalStatus } from "./bulk-verification.service.js";
import {
  REPORT_STATUSES,
  type BulkReportRecord,
  type BulkVerificationReport,
} from "./bulk-verification-report-data.service.js";
import { REPORT_LOGO_COLOR, REPORT_LOGO_LIGHT } from "./bulk-verification-report-logo.js";

type Doc = PDFKit.PDFDocument;
type Weight = "regular" | "bold";

const NAVY = "#0B1F4D";
const EMERALD = "#059669";
const INK = "#1E293B";
const MUTED = "#5B6780";
const FAINT = "#94A3B8";
const RULE = "#DDE3EC";
const PANEL = "#F6F8FB";
const MARGIN = 40;
const FOOTER_HEIGHT = 52;
const CONTENT_TOP = 66;

const STATUS: Record<BulkFinalStatus, { label: string; color: string; tint: string; ink: string }> = {
  VERIFIED: { label: "Verified", color: "#059669", tint: "#E3F6EE", ink: "#065F46" },
  INVALID: { label: "Invalid", color: "#DC2626", tint: "#FDE8E8", ink: "#A31616" },
  INCONCLUSIVE: { label: "Inconclusive", color: "#F5B301", tint: "#FEF5D6", ink: "#7A5200" },
  MANUAL_REVIEW: { label: "Manual review", color: "#EA6A0C", tint: "#FFEBDC", ink: "#9A3D06" },
  NOT_FOUND: { label: "Not found", color: "#64748B", tint: "#E9EDF2", ink: "#3B475A" },
  REVOKED: { label: "Revoked", color: "#7F1D1D", tint: "#F3DEDE", ink: "#7F1D1D" },
  EXPIRED: { label: "Expired", color: "#A8A29E", tint: "#F1EFED", ink: "#57534E" },
};

const GOOD = "#059669";
const BAD = "#DC2626";
const WAIT = "#F5B301";
const NEUTRAL = "#94A3B8";

const DATABASE: Record<string, { label: string; color: string; detail: string }> = {
  MATCH: { label: "Match", color: GOOD, detail: "Institutional record located" },
  MISMATCH: { label: "Mismatch", color: BAD, detail: "Differs from the institutional record" },
  NOT_FOUND: { label: "Not found", color: NEUTRAL, detail: "No institutional record located" },
  AMBIGUOUS: { label: "Ambiguous", color: WAIT, detail: "Match needs a reviewer's confirmation" },
  NOT_CHECKED: { label: "Not checked", color: NEUTRAL, detail: "Comparison was not performed" },
};

const BLOCKCHAIN: Record<string, { label: string; color: string; detail: string }> = {
  CONFIRMED: { label: "Confirmed", color: GOOD, detail: "Registration confirmed on the blockchain" },
  UNCONFIRMED: { label: "Pending", color: WAIT, detail: "Registration not yet confirmed" },
  MISMATCH: { label: "Failed", color: BAD, detail: "Blockchain record does not match" },
  REVOKED: { label: "Revoked", color: BAD, detail: "Recorded as revoked" },
  UNAVAILABLE: { label: "Unavailable", color: WAIT, detail: "Blockchain could not be reached" },
  NOT_CHECKED: { label: "Not checked", color: NEUTRAL, detail: "Check was not performed" },
};

// Most urgent first, so readers meet the exceptions before the clean results.
const FINDING_ORDER: BulkFinalStatus[] = [
  "INVALID", "REVOKED", "EXPIRED", "MANUAL_REVIEW", "INCONCLUSIVE", "NOT_FOUND", "VERIFIED",
];

const HELVETICA_ASCENT = 0.718;
const UNSUPPORTED_MARK = "[...]";
// Characters the built-in Helvetica fonts can draw.
const HELVETICA = /^[\x20-\x7e\xa0-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2020\u2022\u2026\u20ac\u2122]*$/;
// Characters beyond Roboto's Latin, Greek and Cyrillic coverage.
const UNSUPPORTED =
  /[^\x20-\x7e\xa0-\u024f\u0370-\u03ff\u0400-\u045f\u1e00-\u1eff\u2013\u2014\u2018-\u201e\u2020-\u2022\u2026\u20ac\u20b9\u2122]+/g;

function clean(value: string): string {
  return value
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060\ufeff]/g, "")
    .trim()
    .replace(UNSUPPORTED, UNSUPPORTED_MARK)
    .replace(/\[\.\.\.\](?: \[\.\.\.\])+/g, UNSUPPORTED_MARK);
}

function setFont(doc: Doc, value: string, size: number, weight: Weight) {
  if (HELVETICA.test(value)) doc.font(weight === "bold" ? "Helvetica-Bold" : "Helvetica");
  else doc.font("Roboto");
  doc.fontSize(size);
}

/** Wraps without truncating, and breaks words too long for the width. */
function wrap(doc: Doc, raw: string, width: number, size: number, weight: Weight = "regular"): string[] {
  const value = clean(raw);
  setFont(doc, value, size, weight);
  const fits = (candidate: string) => doc.widthOfString(candidate) <= width;
  const lines: string[] = [];
  let line = "";
  for (const word of value.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const character of word) {
      if (line && !fits(line + character)) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  lines.push(line);
  return lines;
}

interface TextOptions {
  size?: number;
  weight?: Weight;
  color?: string;
  align?: "left" | "center" | "right";
  width?: number;
  spacing?: number;
}

/** Draws one line. PDFKit's own wrapping is off, so it never adds a page by itself. */
function put(doc: Doc, raw: string, x: number, y: number, options: TextOptions = {}) {
  const { size = 9, weight = "regular", color = INK, align = "left", width = 0, spacing = 0 } = options;
  const value = clean(raw);
  if (!value) return;
  setFont(doc, value, size, weight);
  const textWidth = doc.widthOfString(value, { characterSpacing: spacing });
  const offset = align === "right" ? width - textWidth : align === "center" ? (width - textWidth) / 2 : 0;
  // Aligning on the baseline keeps Helvetica and Roboto level within a row.
  doc.fillColor(color).text(value, x + offset, y + size * HELVETICA_ASCENT, {
    lineBreak: false, characterSpacing: spacing, baseline: "alphabetic",
  });
}

function putLines(doc: Doc, lines: string[], x: number, y: number, leading: number, options: TextOptions) {
  lines.forEach((line, index) => put(doc, line, x, y + index * leading, options));
}

function rule(doc: Doc, x: number, y: number, width: number, color = RULE) {
  doc.moveTo(x, y).lineTo(x + width, y).lineWidth(0.6).strokeColor(color).stroke();
}

function pageWidth(doc: Doc) {
  return doc.page.width - MARGIN * 2;
}

function pageBottom(doc: Doc) {
  return doc.page.height - FOOTER_HEIGHT - 8;
}

function formatDate(date: Date): string {
  return `${new Intl.DateTimeFormat("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "UTC",
  }).format(date)} UTC`;
}

function formatShare(count: number, total: number): string {
  return `${((count / total) * 100).toFixed(1)}%`;
}

function formatConfidence(value: number | null): string {
  if (value === null) return "Not available";
  const percent = value <= 1 ? value * 100 : value;
  return `${Number(percent.toFixed(1))}%`;
}

function formatType(record: BulkReportRecord): string {
  if (!record.certificateType) return missing(record);
  const words = record.certificateType.replace(/_/g, " ");
  const label = words.charAt(0).toUpperCase() + words.slice(1);
  return record.certificateTypeSource === "registry" ? `${label} \u2020` : label;
}

function missing(record: BulkReportRecord): string {
  return record.ocrCompleted ? "Not extracted" : "Not available";
}

function check(map: typeof DATABASE, value: string | null) {
  if (!value) return { label: "Not recorded", color: NEUTRAL, detail: "No result was recorded" };
  return map[value] ?? { label: value, color: NEUTRAL, detail: "" };
}

function heading(doc: Doc, title: string, y: number, subtitle?: string): number {
  doc.rect(MARGIN, y + 1, 3, 13).fill(EMERALD);
  put(doc, title, MARGIN + 11, y + 1, { size: 13, weight: "bold", color: NAVY });
  if (!subtitle) return y + 26;
  put(doc, subtitle, MARGIN + 11, y + 18, { size: 8.5, color: MUTED });
  return y + 37;
}

function addPage(doc: Doc, layout: "portrait" | "landscape"): number {
  doc.addPage({ size: "A4", layout, margin: 0 });
  return CONTENT_TOP;
}

function statusPill(doc: Doc, status: BulkFinalStatus, x: number, y: number) {
  const { label, color, tint, ink } = STATUS[status];
  setFont(doc, label, 7.5, "bold");
  const width = doc.widthOfString(label) + 20;
  doc.roundedRect(x, y, width, 14, 7).fill(tint);
  doc.circle(x + 8, y + 7, 2.4).fill(color);
  put(doc, label, x + 14, y + 3.6, { size: 7.5, weight: "bold", color: ink });
  return width;
}

function drawCover(doc: Doc, report: BulkVerificationReport): number {
  const width = pageWidth(doc);
  doc.rect(0, 0, doc.page.width, 138).fill(NAVY);
  doc.rect(0, 138, doc.page.width, 4).fill(EMERALD);
  doc.image(REPORT_LOGO_LIGHT, MARGIN, 30, { width: 78, height: 78 });
  const x = MARGIN + 96;
  put(doc, "CERTIFYVAULT", x, 34, { size: 10, weight: "bold", color: "#6EE7B7", spacing: 1.8 });
  put(doc, "BULK CERTIFICATE VERIFICATION REPORT", x, 54, { size: 17, weight: "bold", color: "#FFFFFF" });
  put(doc, "Institutional Certificate Authenticity Assessment", x, 80, { size: 11, color: "#CBD5E1" });

  const unverified = report.total - report.counts.VERIFIED;
  const outcome = unverified === 0
    ? "Completed - all certificates verified"
    : `Completed - ${unverified} of ${report.total} not verified`;

  const facts: Array<[string, string]> = [
    ["Verification job ID", String(report.jobId)],
    ["Overall status", outcome],
    ["Uploaded", formatDate(report.uploadedAt)],
    ["Verification completed", formatDate(report.completedAt)],
    ["Certificate pages uploaded", String(report.total)],
    ["Report generated", formatDate(report.generatedAt)],
  ];

  let y = 160;
  const filename = wrap(doc, report.sourceFilename, width - 28, 10, "bold");
  const panelHeight = 38 + filename.length * 13 + 3 * 33;
  doc.roundedRect(MARGIN, y, width, panelHeight, 6).fillAndStroke(PANEL, RULE);
  y += 13;
  put(doc, "Original file", MARGIN + 14, y, { size: 8, color: MUTED });
  putLines(doc, filename, MARGIN + 14, y + 11, 13, { size: 10, weight: "bold", color: NAVY });
  y += 19 + filename.length * 13;
  facts.forEach(([label, value], index) => {
    const cellX = MARGIN + 14 + (index % 2) * (width / 2);
    const cellY = y + Math.floor(index / 2) * 33;
    put(doc, label, cellX, cellY, { size: 8, color: MUTED });
    const color = label === "Overall status" ? (unverified === 0 ? STATUS.VERIFIED.ink : STATUS.MANUAL_REVIEW.ink) : NAVY;
    put(doc, value, cellX, cellY + 11, { size: 10, weight: "bold", color });
  });
  return 160 + panelHeight + 22;
}

function drawSummary(doc: Doc, report: BulkVerificationReport, top: number): number {
  const gap = 10;
  const cardWidth = (pageWidth(doc) - gap * 3) / 4;
  const cardHeight = 62;
  const y = heading(doc, "Executive summary", top);
  const cards = [
    { label: "Total processed", count: report.total, note: "certificates", color: NAVY },
    ...REPORT_STATUSES.map((status) => ({
      label: status === "MANUAL_REVIEW" ? "Manual review required" : STATUS[status].label,
      count: report.counts[status],
      note: `${formatShare(report.counts[status], report.total)} of total`,
      color: STATUS[status].color,
    })),
  ];
  cards.forEach((card, index) => {
    const x = MARGIN + (index % 4) * (cardWidth + gap);
    const cardY = y + Math.floor(index / 4) * (cardHeight + gap);
    doc.roundedRect(x, cardY, cardWidth, cardHeight, 5).fillAndStroke("#FFFFFF", RULE);
    doc.rect(x + 10, cardY, 26, 3).fill(card.color);
    put(doc, card.label, x + 10, cardY + 11, { size: 8.5, color: MUTED });
    put(doc, String(card.count), x + 10, cardY + 23, {
      size: 19, weight: "bold", color: card.count > 0 ? NAVY : FAINT,
    });
    put(doc, card.note, x + 10, cardY + 46, { size: 7.5, color: MUTED });
  });
  return y + cardHeight * 2 + gap + 24;
}

function drawDonut(doc: Doc, report: BulkVerificationReport, cx: number, cy: number) {
  const outer = 68;
  const inner = 43;
  const present = REPORT_STATUSES.filter((status) => report.counts[status] > 0);
  if (present.length === 1 && present[0]) {
    doc.circle(cx, cy, outer).fill(STATUS[present[0]].color);
    doc.circle(cx, cy, inner).fill("#FFFFFF");
  } else {
    let start = -Math.PI / 2;
    for (const status of present) {
      const end = start + (report.counts[status] / report.total) * Math.PI * 2;
      const large = end - start > Math.PI ? 1 : 0;
      const point = (radius: number, angle: number) =>
        `${(cx + radius * Math.cos(angle)).toFixed(3)} ${(cy + radius * Math.sin(angle)).toFixed(3)}`;
      doc.path(
        `M ${point(outer, start)} A ${outer} ${outer} 0 ${large} 1 ${point(outer, end)} ` +
        `L ${point(inner, end)} A ${inner} ${inner} 0 ${large} 0 ${point(inner, start)} Z`,
      ).lineWidth(1.5).fillAndStroke(STATUS[status].color, "#FFFFFF");
      start = end;
    }
  }
  put(doc, formatShare(report.counts.VERIFIED, report.total), cx - inner, cy - 12, {
    size: 17, weight: "bold", color: NAVY, align: "center", width: inner * 2,
  });
  put(doc, "verified", cx - inner, cy + 8, { size: 8.5, color: MUTED, align: "center", width: inner * 2 });
}

function drawDistribution(doc: Doc, report: BulkVerificationReport, top: number) {
  const height = 208;
  let y = top + height > pageBottom(doc) ? addPage(doc, "portrait") : top;
  y = heading(doc, "Verification distribution", y);
  drawDonut(doc, report, MARGIN + 92, y + 82);

  const x = MARGIN + 205;
  const right = MARGIN + pageWidth(doc);
  put(doc, "Result", x + 14, y + 4, { size: 8, weight: "bold", color: MUTED });
  put(doc, "Certificates", right - 150, y + 4, { size: 8, weight: "bold", color: MUTED, align: "right", width: 70 });
  put(doc, "Share", right - 60, y + 4, { size: 8, weight: "bold", color: MUTED, align: "right", width: 60 });
  rule(doc, x, y + 17, right - x, FAINT);
  let rowY = y + 17;
  for (const status of REPORT_STATUSES) {
    const count = report.counts[status];
    const color = count > 0 ? INK : FAINT;
    doc.roundedRect(x, rowY + 5.5, 8, 8, 2).fill(STATUS[status].color);
    put(doc, STATUS[status].label, x + 14, rowY + 5.5, { size: 9, color });
    put(doc, String(count), right - 150, rowY + 5.5, { size: 9, color, align: "right", width: 70 });
    put(doc, formatShare(count, report.total), right - 60, rowY + 5.5, { size: 9, color, align: "right", width: 60 });
    rowY += 18;
    rule(doc, x, rowY, right - x);
  }
  put(doc, "Total", x + 14, rowY + 5.5, { size: 9, weight: "bold", color: NAVY });
  put(doc, String(report.total), right - 150, rowY + 5.5, { size: 9, weight: "bold", color: NAVY, align: "right", width: 70 });
  put(doc, "100.0%", right - 60, rowY + 5.5, { size: 9, weight: "bold", color: NAVY, align: "right", width: 60 });
}

interface Column {
  title: string;
  width: number;
  align?: "right";
  value: (record: BulkReportRecord) => string;
  dot?: (record: BulkReportRecord) => string;
  muted?: (record: BulkReportRecord) => boolean;
  pill?: boolean;
}

const COLUMNS: Column[] = [
  { title: "Sr. No.", width: 38, align: "right", value: (r) => String(r.serialNumber) },
  { title: "Source page", width: 42, align: "right", value: (r) => String(r.sourcePage) },
  { title: "Holder name", width: 148, value: (r) => r.holderName ?? missing(r), muted: (r) => !r.holderName },
  { title: "Certificate type", width: 84, value: formatType, muted: (r) => !r.certificateType },
  { title: "Issuing institution", width: 148, value: (r) => r.issuingInstitution ?? missing(r), muted: (r) => !r.issuingInstitution },
  { title: "OCR confidence", width: 62, align: "right", value: (r) => formatConfidence(r.ocrConfidence), muted: (r) => r.ocrConfidence === null },
  { title: "Database status", width: 76, value: (r) => check(DATABASE, r.databaseStatus).label, dot: (r) => check(DATABASE, r.databaseStatus).color },
  { title: "Blockchain status", width: 78, value: (r) => check(BLOCKCHAIN, r.blockchainStatus).label, dot: (r) => check(BLOCKCHAIN, r.blockchainStatus).color },
  { title: "Final result", width: 85.89, value: (r) => STATUS[r.finalStatus].label, pill: true },
];

function drawTableHeader(doc: Doc, y: number): number {
  const height = 30;
  doc.rect(MARGIN, y, pageWidth(doc), height).fill(NAVY);
  let x = MARGIN;
  for (const column of COLUMNS) {
    const lines = wrap(doc, column.title, column.width - 12, 8, "bold");
    putLines(doc, lines, x + 6, y + (height - lines.length * 10) / 2 + 1, 10, {
      size: 8, weight: "bold", color: "#FFFFFF", align: column.align ?? "left", width: column.width - 12,
    });
    x += column.width;
  }
  return y + height;
}

function drawTable(doc: Doc, report: BulkVerificationReport) {
  let y = addPage(doc, "landscape");
  y = heading(doc, "Certificate verification details", y,
    `All ${report.total} processed record${report.total === 1 ? "" : "s"}, in source page order.`);
  y = drawTableHeader(doc, y);
  report.records.forEach((record, index) => {
    const cells = COLUMNS.map((column) =>
      wrap(doc, column.value(record), column.width - (column.dot ? 21 : 12), 8.5));
    const height = Math.max(...cells.map((lines) => lines.length)) * 11 + 11;
    if (y + height > pageBottom(doc)) y = drawTableHeader(doc, addPage(doc, "landscape"));
    if (index % 2 === 1) doc.rect(MARGIN, y, pageWidth(doc), height).fill(PANEL);
    let x = MARGIN;
    COLUMNS.forEach((column, cell) => {
      if (column.pill) {
        statusPill(doc, record.finalStatus, x + 4, y + 4);
      } else {
        if (column.dot) doc.circle(x + 9, y + 10.5, 2.4).fill(column.dot(record));
        putLines(doc, cells[cell] ?? [], x + (column.dot ? 15 : 6), y + 6.5, 11, {
          size: 8.5,
          color: column.muted?.(record) ? MUTED : INK,
          align: column.align ?? "left",
          width: column.width - 12,
        });
      }
      x += column.width;
    });
    y += height;
    rule(doc, MARGIN, y, pageWidth(doc));
  });
}

interface Finding {
  first: BulkReportRecord;
  records: BulkReportRecord[];
}

/** Certificates with the same outcome and explanation share one finding. */
function groupFindings(records: BulkReportRecord[]): Finding[] {
  const groups = new Map<string, Finding>();
  for (const record of records) {
    const key = JSON.stringify([record.finalStatus, record.databaseStatus, record.blockchainStatus, record.reason]);
    const group = groups.get(key);
    if (group) group.records.push(record);
    else groups.set(key, { first: record, records: [record] });
  }
  return [...groups.values()].sort((a, b) =>
    FINDING_ORDER.indexOf(a.first.finalStatus) - FINDING_ORDER.indexOf(b.first.finalStatus));
}

const FINDING_COLUMNS = [
  { title: "Page", x: 0, width: 38 },
  { title: "Holder name", x: 44, width: 270 },
  { title: "Certificate ID / number", x: 324, width: 330 },
  { title: "OCR confidence", x: 664, width: 97, align: "right" as const },
];

function drawFindingsHeader(doc: Doc, y: number): number {
  for (const column of FINDING_COLUMNS) {
    put(doc, column.title, MARGIN + column.x, y, {
      size: 7.5, weight: "bold", color: MUTED, align: column.align ?? "left", width: column.width,
    });
  }
  rule(doc, MARGIN, y + 12, pageWidth(doc), FAINT);
  return y + 13;
}

function drawFindings(doc: Doc, report: BulkVerificationReport): number {
  let y = addPage(doc, "landscape");
  y = heading(doc, "Verification findings", y,
    "Certificates with the same outcome and explanation are listed together. Exceptions come first.");

  groupFindings(report.records).forEach(({ first, records }, index) => {
    const width = pageWidth(doc);
    const title = `Finding ${index + 1}`;
    const reason = wrap(doc, first.reason ?? "No explanation was recorded by the verification engine.", width - 110, 9);
    const database = check(DATABASE, first.databaseStatus);
    const blockchain = check(BLOCKCHAIN, first.blockchainStatus);
    const details: Array<[string, string[]]> = [
      ["Explanation", reason],
      ["Database", wrap(doc, [database.label, database.detail].filter(Boolean).join(" - "), width - 110, 9)],
      ["Blockchain", wrap(doc, [blockchain.label, blockchain.detail].filter(Boolean).join(" - "), width - 110, 9)],
    ];
    if (first.manualReviewRequired) {
      details.push(["Recommendation", wrap(doc,
        "Manual review: an authorised reviewer should compare the certificate with the institutional record before it is relied on.",
        width - 110, 9)]);
    }
    const lineCount = details.reduce((sum, [, lines]) => sum + lines.length, 0);
    // Keep the outcome together with its first certificate when a page can hold them.
    const needed = Math.min(24 + lineCount * 12 + details.length * 3 + 50, pageBottom(doc) - CONTENT_TOP);
    if (y + needed > pageBottom(doc)) y = addPage(doc, "landscape");

    doc.rect(MARGIN, y, width, 22).fill(PANEL);
    doc.rect(MARGIN, y, 3, 22).fill(STATUS[first.finalStatus].color);
    put(doc, title, MARGIN + 12, y + 6.5, { size: 10, weight: "bold", color: NAVY });
    statusPill(doc, first.finalStatus, MARGIN + 80, y + 4);
    put(doc, `${records.length} certificate${records.length === 1 ? "" : "s"}`, MARGIN, y + 7, {
      size: 9, color: MUTED, align: "right", width: width - 10,
    });
    y += 30;

    for (const [label, lines] of details) {
      lines.forEach((line, lineIndex) => {
        if (y + 12 > pageBottom(doc)) y = addPage(doc, "landscape");
        if (lineIndex === 0) put(doc, label, MARGIN + 12, y, { size: 9, color: MUTED });
        put(doc, line, MARGIN + 100, y, { size: 9, color: INK });
        y += 12;
      });
      y += 3;
    }
    y += 5;

    if (y + 40 > pageBottom(doc)) y = addPage(doc, "landscape");
    y = drawFindingsHeader(doc, y);
    for (const record of records) {
      const reference = [record.certificateId, record.certificateNumber].filter(Boolean).join(" / ");
      const cells = [
        String(record.sourcePage),
        record.holderName ?? missing(record),
        reference || missing(record),
        formatConfidence(record.ocrConfidence),
      ].map((value, cell) => wrap(doc, value, FINDING_COLUMNS[cell]!.width, 8.5));
      const height = Math.max(...cells.map((lines) => lines.length)) * 11 + 6;
      if (y + height > pageBottom(doc)) {
        y = addPage(doc, "landscape");
        put(doc, `${title} (continued)`, MARGIN, y, { size: 9, weight: "bold", color: NAVY });
        y = drawFindingsHeader(doc, y + 18);
      }
      cells.forEach((lines, cell) => {
        const column = FINDING_COLUMNS[cell]!;
        putLines(doc, lines, MARGIN + column.x, y + 3.5, 11, {
          size: 8.5, color: INK, align: column.align ?? "left", width: column.width,
        });
      });
      y += height;
      rule(doc, MARGIN, y, width);
    }
    y += 20;
  });
  return y;
}

function drawNotes(doc: Doc, report: BulkVerificationReport, top: number) {
  const notes = [
    "Database status shows whether an institutional record was located. A certificate can match a record and still be invalid, for example when a critical field differs.",
    "\"Not extracted\" means OCR ran but did not find the field. \"Not available\" means no value could be obtained. Neither is a negative verification result.",
    "Percentages are rounded to one decimal place, so they may not add up to exactly 100%.",
  ];
  if (report.records.some((record) => record.certificateTypeSource === "registry")) {
    notes.push("\u2020 OCR did not find a certificate type on the page. The type shown is from the institutional record with the same certificate ID or number.");
  }
  const values = [report.sourceFilename, ...report.records.flatMap((record) => [
    record.holderName, record.issuingInstitution, record.certificateType,
    record.certificateId, record.certificateNumber, record.reason,
  ])];
  if (values.some((value) => value && clean(value).includes(UNSUPPORTED_MARK))) {
    notes.push(`${UNSUPPORTED_MARK} marks characters that this PDF's fonts cannot display. The CSV export has the full text.`);
  }
  const wrapped = notes.map((note) => wrap(doc, note, pageWidth(doc) - 24, 8.5));
  const height = 26 + wrapped.reduce((sum, lines) => sum + lines.length * 11 + 4, 0);
  let y = top + height > pageBottom(doc) ? addPage(doc, "landscape") : top;
  y = heading(doc, "How to read this report", y);
  for (const lines of wrapped) {
    doc.circle(MARGIN + 14, y + 4.5, 1.5).fill(EMERALD);
    putLines(doc, lines, MARGIN + 22, y, 11, { size: 8.5, color: INK });
    y += lines.length * 11 + 4;
  }
}

function drawPageFurniture(doc: Doc, report: BulkVerificationReport) {
  const { start, count } = doc.bufferedPageRange();
  for (let index = 0; index < count; index += 1) {
    doc.switchToPage(start + index);
    const width = pageWidth(doc);
    if (index > 0) {
      doc.image(REPORT_LOGO_COLOR, MARGIN, 20, { width: 24, height: 24 });
      put(doc, "CertifyVault", MARGIN + 31, 22, { size: 9.5, weight: "bold", color: NAVY });
      put(doc, "Bulk Certificate Verification Report", MARGIN + 31, 34, { size: 8, color: MUTED });
      put(doc, `Job ID ${report.jobId}`, MARGIN, 28, { size: 9, weight: "bold", color: NAVY, align: "right", width });
      rule(doc, MARGIN, 51, width);
    }
    const y = doc.page.height - FOOTER_HEIGHT;
    rule(doc, MARGIN, y, width);
    put(doc, `CertifyVault  |  Job ID ${report.jobId}  |  Generated ${formatDate(report.generatedAt)}`, MARGIN, y + 8, {
      size: 7.5, weight: "bold", color: NAVY,
    });
    put(doc, `Page ${index + 1} of ${count}`, MARGIN, y + 8, {
      size: 7.5, weight: "bold", color: NAVY, align: "right", width,
    });
    put(doc, "Confidential. Contains personal data; share only with authorised recipients.", MARGIN, y + 20, { size: 7, color: MUTED });
    put(doc, "This report shows the verification results recorded by CertifyVault at the time of generation. It is not itself proof of authenticity.", MARGIN, y + 30, {
      size: 7, color: MUTED,
    });
  }
}

export async function generateBulkVerificationPdf(report: BulkVerificationReport): Promise<Buffer> {
  const doc = new PDFDocumentKit({
    size: "A4",
    margin: 0,
    bufferPages: true,
    info: {
      Title: `CertifyVault Bulk Certificate Verification Report - Job ${report.jobId}`,
      Author: "CertifyVault",
      Subject: "Institutional Certificate Authenticity Assessment",
      CreationDate: report.generatedAt,
    },
  });
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const roboto = getDefaultFont().Roboto?.data;
  if (!roboto || typeof roboto === "string") throw new Error("The report font is not available.");
  doc.registerFont("Roboto", Buffer.from(roboto as Uint8Array));

  drawDistribution(doc, report, drawSummary(doc, report, drawCover(doc, report)));
  drawTable(doc, report);
  drawNotes(doc, report, drawFindings(doc, report));
  drawPageFurniture(doc, report);
  doc.end();
  return finished;
}
