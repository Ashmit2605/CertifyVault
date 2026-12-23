"""Helpers to generate synthetic academic certificates and marksheets for tests."""
from __future__ import annotations

import io
from dataclasses import dataclass, field

import cv2
import pymupdf as fitz  # PyMuPDF
import numpy as np
from PIL import Image


@dataclass
class SyntheticCertificate:
    university_name: str = "State Technical University"
    institution_name: str = "ABC College of Engineering"
    certificate_id: str = "CV-2026-TEST0001"
    certificate_number: str = "CERT-2026-9001"
    student_name: str = "Rahul Sharma"
    prn: str = "PRN202612345"
    course: str = "B.Tech Computer Engineering"
    department: str = "Computer Engineering"
    semester: str = "6"
    examination_name: str = "Summer 2026 Examination"
    academic_year: str = "2025-2026"
    issue_date: str = "2026-06-15"
    total_marks: str = "425/500"
    percentage: str = "85.00%"
    sgpa: str = "8.60"
    cgpa: str = "8.45"
    result_status: str = "PASS"
    authorized_signatory: str = "Dr. Meera Kulkarni"
    subjects: list[tuple[str, str, int, int, str]] = field(
        default_factory=lambda: [
            ("CS601", "Operating Systems", 85, 100, "A+"),
            ("CS602", "Computer Networks", 82, 100, "A"),
            ("CS603", "Database Systems", 88, 100, "A+"),
            ("CS604", "Software Engineering", 80, 100, "A"),
            ("CS605", "Distributed Systems", 90, 100, "O"),
        ]
    )


def _page1_lines(cert: SyntheticCertificate) -> list[str]:
    return [
        cert.university_name,
        f"Institution: {cert.institution_name}",
        "STATEMENT OF MARKS",
        f"Certificate ID: {cert.certificate_id}",
        f"Certificate Number: {cert.certificate_number}",
        f"Student Name: {cert.student_name}",
        f"PRN: {cert.prn}",
        f"Course: {cert.course}",
        f"Department: {cert.department}",
        f"Semester: {cert.semester}",
        f"Examination: {cert.examination_name}",
        f"Academic Year: {cert.academic_year}",
        f"Issue Date: {cert.issue_date}",
    ]


def _page2_lines(cert: SyntheticCertificate) -> list[str]:
    lines = ["Code   Subject Name                  Marks   Max   Grade"]
    for code, name, obtained, max_m, grade in cert.subjects:
        lines.append(f"{code}   {name}   {obtained}/{max_m}   {grade}")
    lines.extend(
        [
            f"Total Marks: {cert.total_marks}",
            f"Percentage: {cert.percentage}",
            f"SGPA: {cert.sgpa}",
            f"CGPA: {cert.cgpa}",
            f"Result Status: {cert.result_status}",
            f"Authorized Signatory: {cert.authorized_signatory}",
        ]
    )
    return lines


def build_digital_pdf(
    cert: SyntheticCertificate | None = None,
    multipage: bool = False,
) -> bytes:
    """Create a digitally generated PDF with an embedded text layer."""
    data = cert or SyntheticCertificate()
    doc = fitz.open()
    try:
        page1 = doc.new_page(width=595, height=842)
        # Decorative border so ORB alignment has rich features
        page1.draw_rect(fitz.Rect(24, 24, 571, 818), color=(0.1, 0.2, 0.5), width=2)
        page1.draw_rect(fitz.Rect(30, 30, 565, 812), color=(0.3, 0.4, 0.7), width=0.8)

        y = 70
        for idx, line in enumerate(_page1_lines(data)):
            size = 16 if idx == 0 else (14 if idx == 2 else 11)
            page1.insert_text((50, y), line, fontsize=size, color=(0.05, 0.05, 0.15))
            y += 28 if idx < 3 else 22

        if multipage:
            page2 = doc.new_page(width=595, height=842)
            page2.draw_rect(fitz.Rect(24, 24, 571, 818), color=(0.1, 0.2, 0.5), width=2)
            y = 70
            for line in _page2_lines(data):
                page2.insert_text((50, y), line, fontsize=11, color=(0.05, 0.05, 0.15))
                y += 24
        else:
            y += 12
            for line in _page2_lines(data):
                page1.insert_text((50, y), line, fontsize=10.5, color=(0.05, 0.05, 0.15))
                y += 20

        return doc.tobytes(garbage=4, deflate=True)
    finally:
        doc.close()


def render_pdf_to_png(pdf_bytes: bytes, page_index: int = 0, dpi: int = 150) -> bytes:
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    try:
        page = doc[page_index]
        pix = page.get_pixmap(dpi=dpi, colorspace=fitz.csRGB, alpha=False)
        return pix.tobytes("png")
    finally:
        doc.close()


def build_scanned_pdf_from_digital(
    pdf_bytes: bytes,
    dpi: int = 130,
    jpeg_quality: int = 55,
    blur_ksize: int = 0,
    rotate_deg: float = 0.0,
    crop_ratio: float = 0.0,
) -> bytes:
    """Rasterize a PDF to simulate scanning, compression, blur, rotation, or cropping."""
    src = fitz.open(stream=pdf_bytes, filetype="pdf")
    out = fitz.open()
    try:
        for i in range(src.page_count):
            pix = src[i].get_pixmap(dpi=dpi, colorspace=fitz.csRGB, alpha=False)
            arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(
                pix.height, pix.width, pix.n
            )
            bgr = cv2.cvtColor(arr, cv2.COLOR_RGB2BGR)

            if crop_ratio > 0:
                h, w = bgr.shape[:2]
                dx = int(w * crop_ratio)
                dy = int(h * crop_ratio)
                bgr = bgr[dy : h - dy, dx : w - dx]

            if rotate_deg:
                h, w = bgr.shape[:2]
                mat = cv2.getRotationMatrix2D((w / 2, h / 2), rotate_deg, 1.0)
                bgr = cv2.warpAffine(
                    bgr, mat, (w, h), borderMode=cv2.BORDER_CONSTANT, borderValue=(255, 255, 255)
                )

            if blur_ksize >= 3 and blur_ksize % 2 == 1:
                bgr = cv2.GaussianBlur(bgr, (blur_ksize, blur_ksize), 0)

            # Compress as JPEG to mimic scanned/compressed PDF
            ok, jpg_buf = cv2.imencode(
                ".jpg", bgr, [int(cv2.IMWRITE_JPEG_QUALITY), jpeg_quality]
            )
            assert ok
            jpg_bytes = jpg_buf.tobytes()

            pil_img = Image.open(io.BytesIO(jpg_bytes))
            page = out.new_page(width=src[i].rect.width, height=src[i].rect.height)
            page.insert_image(page.rect, stream=jpg_bytes)
            pil_img.close()

        return out.tobytes(deflate=True)
    finally:
        src.close()
        out.close()

