# CertifyVault AI OCR & Document Comparison Microservice

Independent Python microservice providing:

- **Hybrid PDF & image OCR** (PyMuPDF text-layer fast path + PaddleOCR 3.x fallback for scanned pages/images)
- **Rule-based academic field extraction** (extensible `FieldExtractor` architecture)
- **Structured field & subject-wise marks comparison** with careful normalization
- **Visual document alignment & SSIM comparison** (OpenCV ORB/ECC + scikit-image)

> **Security boundary:** This service never connects to PostgreSQL and is never exposed directly to the frontend. Only the authenticated CertifyVault Node.js backend should call it using `OCR_SERVICE_TOKEN`.

## Local Setup (Python 3.11)

```powershell
cd ai-service
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit .env and set a strong OCR_SERVICE_TOKEN
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Configure the matching values in `Backend/server/.env`:

```env
OCR_SERVICE_URL=http://localhost:8000
OCR_SERVICE_TOKEN=<same-token-as-ai-service>
OCR_REQUEST_TIMEOUT_MS=60000
```

## Endpoints

- `GET /api/v1/health` — service status, OCR engine initialization status, model availability.
- `POST /api/v1/ocr/analyze` — authenticated `multipart/form-data` (`file`) upload; returns standardized extraction JSON, page-wise text blocks, bounding boxes, confidences, and warnings.
- `POST /api/v1/comparison/fields` — authenticated JSON comparison of two standardized `AcademicExtraction` payloads.
- `POST /api/v1/comparison/visual` — authenticated `multipart/form-data` (`uploaded_file`, `original_file`, optional `include_diff_map`) visual alignment and SSIM diff report.
- `POST /api/v1/comparison/compare` — authenticated combined field + visual comparison endpoint used by Node.js.

Authentication accepts either `Authorization: Bearer <OCR_SERVICE_TOKEN>` or `X-Service-Token: <OCR_SERVICE_TOKEN>`.

## Docker Deployment

```bash
docker build -t certifyvault-ai-service ./ai-service
docker run --rm -p 8000:8000 \
  -e OCR_SERVICE_TOKEN="replace-with-strong-secret" \
  -e OCR_ENVIRONMENT=production \
  -v cv_ocr_models:/app/models \
  certifyvault-ai-service
```

> Use `--workers 1` per container so the PaddleOCR model is initialized once in memory per process. Scale horizontally with multiple container replicas or enable `OCR_DEVICE=gpu` on CUDA-enabled infrastructure.

## Running Tests

```powershell
.\.venv\Scripts\pytest.exe -v
```

## Known Phase 1 Limitations

- Extraction is rule-based; highly stylized/handwritten layouts or non-English scripts may return `null` or `INCONCLUSIVE` fields until a fine-tuned layout/VLM extractor is plugged in.
- Visual comparison highlights structural differences after alignment and is an **indicator for manual review**, not a standalone fraud verdict.
- Signature forensics, tampering/ELA analysis, and AI risk scoring are intentionally deferred to a later phase.
- The first PaddleOCR startup downloads OCR models (~100–200 MB) if `OCR_MODEL_CACHE_DIR` is empty.

