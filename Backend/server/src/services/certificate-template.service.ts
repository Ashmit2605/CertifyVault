import { generate } from "@pdfme/generator";
import { text, image, svg, barcodes, table, line, rectangle, ellipse, multiVariableText, list } from "@pdfme/schemas";
import type { Template } from "@pdfme/common";

export interface CertificateDocumentData {
  certificateId: string;
  certificateNumber: string | null;
  certificateType: string;
  title: string;
  studentName: string;
  course: string;
  grade: string | null;
  issueDate: string;
  institutionName: string;
  issuerName: string;
  verificationUrl: string;
  template?: Template;
  inputs?: Record<string, string>;
}

const pdfmePlugins = {
  text,
  image,
  svg,
  ...barcodes,
  table,
  line,
  rectangle,
  ellipse,
  multiVariableText,
  list,
};

export async function renderCertificatePdf(
  data: CertificateDocumentData,
): Promise<Buffer> {
  const fallbackTemplate: Template = {
    basePdf: { width: 842, height: 595, padding: [42, 52, 42, 52] },
    schemas: [[
      { name: "institution_name", type: "text", position: { x: 170, y: 45 }, width: 500, height: 20, content: data.institutionName },
      { name: "certificate_title", type: "text", position: { x: 170, y: 115 }, width: 500, height: 35, content: data.title },
      { name: "student_name", type: "text", position: { x: 170, y: 205 }, width: 500, height: 28, content: data.studentName },
      { name: "course", type: "text", position: { x: 170, y: 280 }, width: 500, height: 22, content: data.course },
      { name: "grade", type: "text", position: { x: 170, y: 330 }, width: 500, height: 20, content: data.grade ?? "" },
      { name: "verification_qr", type: "qrcode", position: { x: 710, y: 430 }, width: 88, height: 88, content: data.verificationUrl },
    ]],
  };
  const template = data.template ?? fallbackTemplate;
  const inputs = [data.inputs ?? {
    institution_name: data.institutionName,
    certificate_title: data.title,
    student_name: data.studentName,
    course: data.course,
    grade: data.grade ?? "",
    verification_qr: data.verificationUrl,
  }];
  const result = await generate({ template, inputs, plugins: pdfmePlugins });
  return Buffer.from(result);
}
