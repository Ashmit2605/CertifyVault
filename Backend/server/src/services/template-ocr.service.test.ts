import assert from "node:assert/strict";
import test from "node:test";
import { mapOcrResultToTemplateFields } from "./template-ocr.service.js";
import type { OcrAnalysisResponse } from "./ocr.service.js";

test("mapOcrResultToTemplateFields normalizes text-layer and OCR coordinates and names academic fields", () => {
  const sampleOcr = {
    success: true,
    document: { format: "pdf", page_count: 2 },
    extraction: {
      student_name: { value: "Rahul Sharma", confidence: 0.98 },
      prn: { value: "202401001", confidence: 0.95 },
      institution_name: { value: null, confidence: null },
      university_name: { value: null, confidence: null },
      course: { value: null, confidence: null },
      department: { value: null, confidence: null },
      semester: { value: null, confidence: null },
      examination_name: { value: null, confidence: null },
      academic_year: { value: null, confidence: null },
      issue_date: { value: null, confidence: null },
      certificate_number: { value: null, confidence: null },
      certificate_id: { value: null, confidence: null },
      certificate_type: { value: null, confidence: null },
      subjects: [],
      total_marks: { value: null, confidence: null },
      max_total_marks: { value: null, confidence: null },
      percentage: { value: null, confidence: null },
      sgpa: { value: null, confidence: null },
      cgpa: { value: "8.92", confidence: 0.96 },
      result_status: { value: null, confidence: null },
      authorized_signatory: { value: null, confidence: null },
    },
    raw_text: "Rahul Sharma\nPRN: 202401001\n8.92",
    average_confidence: 0.96,
    pages: [
      {
        page_number: 1,
        width: 595,
        height: 842,
        extraction_method: "text_layer",
        text: "Rahul Sharma\nPRN: 202401001",
        average_confidence: 0.99,
        blocks: [
          {
            text: "Rahul Sharma",
            bbox: [[100, 200], [300, 200], [300, 224], [100, 224]],
            confidence: 0.99,
            source: "text_layer",
          },
          {
            text: "PRN: 202401001",
            bbox: [[100, 260], [260, 260], [260, 280], [100, 280]],
            confidence: 0.99,
            source: "text_layer",
          },
        ],
      },
      {
        page_number: 2,
        width: 1600,
        height: 2200,
        extraction_method: "ocr",
        text: "Rahul Sharma\n8.92",
        average_confidence: 0.94,
        blocks: [
          {
            text: "Rahul Sharma",
            bbox: [[200, 110], [600, 110], [600, 165], [200, 165]],
            confidence: 0.93,
            source: "ocr",
          },
          {
            text: "8.92",
            bbox: [[800, 1100], [960, 1100], [960, 1150], [800, 1150]],
            confidence: 0.95,
            source: "ocr",
          },
        ],
      },
    ],
    qr_codes: [],
    warnings: [],
    extractor: "rule_based_v1",
    processing_ms: 120,
  } as unknown as OcrAnalysisResponse;

  const result = mapOcrResultToTemplateFields(sampleOcr);

  assert.equal(result.pageCount, 2);
  assert.equal(result.fields.length, 4);

  const [f0, f1, f2, f3] = result.fields;
  assert.ok(f0 && f1 && f2 && f3);

  assert.equal(f0.name, "student_name");
  assert.equal(f0.matchedAcademicField, "student_name");
  assert.equal(f0.pageIndex, 0);
  assert.ok(Math.abs(f0.normalizedBbox.x - 100 / 595) < 0.0001);

  assert.equal(f1.name, "prn");
  assert.equal(f1.matchedAcademicField, "prn");

  // Duplicate student_name on page 2 is uniquely suffixed and normalized to pixel dimensions
  assert.equal(f2.name, "student_name_2");
  assert.equal(f2.pageIndex, 1);
  assert.ok(Math.abs(f2.normalizedBbox.x - 200 / 1600) < 0.0001);

  assert.equal(f3.name, "cgpa");
  assert.equal(f3.source, "ocr");
});
