from __future__ import annotations

import json

from fastapi.testclient import TestClient

from tests.synthetic_docs import SyntheticCertificate, build_digital_pdf


def test_end_to_end_analyze_and_compare_exact_match(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    orig_pdf = build_digital_pdf(SyntheticCertificate(), multipage=True)
    up_resp = client.post(
        "/api/v1/ocr/analyze",
        headers=auth_headers,
        files={"file": ("uploaded.pdf", orig_pdf, "application/pdf")},
    )
    orig_resp = client.post(
        "/api/v1/ocr/analyze",
        headers=auth_headers,
        files={"file": ("original.pdf", orig_pdf, "application/pdf")},
    )
    assert up_resp.status_code == 200 and orig_resp.status_code == 200

    cmp_resp = client.post(
        "/api/v1/comparison/compare",
        headers=auth_headers,
        data={
            "uploaded_extraction": json.dumps(up_resp.json()["extraction"]),
            "original_extraction": json.dumps(orig_resp.json()["extraction"]),
            "include_diff_map": "false",
        },
        files={
            "uploaded_file": ("uploaded.pdf", orig_pdf, "application/pdf"),
            "original_file": ("original.pdf", orig_pdf, "application/pdf"),
        },
    )
    assert cmp_resp.status_code == 200
    body = cmp_resp.json()
    assert body["comparison_status"] == "COMPLETED"
    assert body["summary"]["MISMATCH"] == 0
    assert body["visual_analysis"]["overall_ssim_score"] >= 0.99
    assert body["visual_analysis"]["suspicious_regions"] == []


def test_end_to_end_detects_tampered_certificate(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    orig_pdf = build_digital_pdf(SyntheticCertificate(student_name="Rahul Sharma", cgpa="8.45"))
    tampered_pdf = build_digital_pdf(SyntheticCertificate(student_name="Rahul Sharma", cgpa="9.65"))

    up_ext = client.post(
        "/api/v1/ocr/analyze",
        headers=auth_headers,
        files={"file": ("tampered.pdf", tampered_pdf, "application/pdf")},
    ).json()["extraction"]
    orig_ext = client.post(
        "/api/v1/ocr/analyze",
        headers=auth_headers,
        files={"file": ("original.pdf", orig_pdf, "application/pdf")},
    ).json()["extraction"]

    cmp_resp = client.post(
        "/api/v1/comparison/compare",
        headers=auth_headers,
        data={
            "uploaded_extraction": json.dumps(up_ext),
            "original_extraction": json.dumps(orig_ext),
            "include_diff_map": "true",
        },
        files={
            "uploaded_file": ("tampered.pdf", tampered_pdf, "application/pdf"),
            "original_file": ("original.pdf", orig_pdf, "application/pdf"),
        },
    )
    assert cmp_resp.status_code == 200
    body = cmp_resp.json()
    assert body["field_results"]["cgpa"]["status"] == "MISMATCH"
    assert body["field_results"]["student_name"]["status"] == "MATCH"
    assert len(body["visual_analysis"]["suspicious_regions"]) >= 1

