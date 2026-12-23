from __future__ import annotations

import io
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from app.core.config import Settings
from app.modules.ocr.schemas import PdfDigitalSignatureInfo

logger = logging.getLogger(__name__)

OverallSigStatus = Literal[
    "VALID",
    "INVALID",
    "UNTRUSTED",
    "EXPIRED_OR_REVOKED",
    "UNSIGNED",
    "VALIDATION_UNAVAILABLE",
]


def _load_trust_roots(trust_dir: str | None) -> list:
    if not trust_dir:
        return []
    path = Path(trust_dir)
    if not path.is_dir():
        return []
    roots: list = []
    try:
        from asn1crypto import pem, x509  # type: ignore[import-untyped]

        for entry in sorted(path.glob("*")):
            if entry.suffix.lower() not in {".pem", ".crt", ".cer", ".der"}:
                continue
            data = entry.read_bytes()
            if pem.detect(data):
                for _t, _h, der_bytes in pem.unarmor(data, multiple=True):
                    roots.append(x509.Certificate.load(der_bytes))
            else:
                roots.append(x509.Certificate.load(data))
    except Exception as exc:
        logger.warning("Failed loading PDF signature trust anchors: %s", type(exc).__name__)
    return roots


def validate_pdf_digital_signatures(
    pdf_bytes: bytes,
    settings: Settings,
) -> tuple[list[PdfDigitalSignatureInfo], OverallSigStatus, list[str]]:
    """Validate embedded cryptographic PDF signatures using pyHanko.

    Distinguishes valid, invalid, untrusted, expired/revoked, modified-after-signing,
    unsigned, and validation-unavailable without flagging unsigned scans as fraudulent.
    """
    notes: list[str] = []
    try:
        from pyhanko.pdf_utils.reader import PdfFileReader  # type: ignore[import-untyped]
        from pyhanko.sign.validation import validate_pdf_signature  # type: ignore[import-untyped]
        from pyhanko_certvalidator import ValidationContext  # type: ignore[import-untyped]
    except Exception as exc:
        logger.warning("pyHanko unavailable: %s", type(exc).__name__)
        return [], "VALIDATION_UNAVAILABLE", ["pyHanko cryptographic signature validator is unavailable."]

    try:
        reader = PdfFileReader(io.BytesIO(pdf_bytes), strict=False)
        embedded_sigs = list(reader.embedded_signatures)
    except Exception as exc:
        logger.warning("pyHanko could not parse PDF structure: %s", type(exc).__name__)
        return [], "VALIDATION_UNAVAILABLE", ["Could not parse PDF for embedded cryptographic signatures."]

    if not embedded_sigs:
        return [], "UNSIGNED", []

    trust_roots = _load_trust_roots(settings.pdf_sig_trust_anchors_dir)
    vc_kwargs: dict = {
        "allow_fetching": bool(settings.pdf_sig_check_revocation),
    }
    if trust_roots:
        vc_kwargs["trust_roots"] = trust_roots
    vc = ValidationContext(**vc_kwargs)

    now = datetime.now(timezone.utc)
    results: list[PdfDigitalSignatureInfo] = []

    for sig in embedded_sigs:
        field_name = getattr(sig, "field_name", None)
        signer_name: str | None = None
        issuer_name: str | None = None
        valid_from: str | None = None
        valid_to: str | None = None
        signing_time: str | None = None
        subfilter: str | None = None
        reason: str | None = None

        try:
            sig_obj = sig.sig_object
            raw_sub = sig_obj.get("/SubFilter")
            subfilter = str(raw_sub).lstrip("/") if raw_sub else None
            raw_reason = sig_obj.get("/Reason")
            reason = str(raw_reason) if raw_reason else None
            raw_name = sig_obj.get("/Name")
            signer_name = str(raw_name) if raw_name else None
        except Exception:
            pass

        try:
            status = validate_pdf_signature(sig, signer_validation_context=vc)
            intact = bool(status.intact)
            valid_sig = bool(status.valid)
            trusted = bool(status.trusted)
            bottom_line = bool(status.bottom_line)
            covers_whole = bool(status.coverage.name == "ENTIRE_FILE") if hasattr(status.coverage, "name") else bool(status.md_algorithm)
            modified_after = not covers_whole or bool(
                getattr(status, "modification_level", None)
                and str(status.modification_level).endswith("OTHER")
            )

            cert = getattr(status, "signing_cert", None)
            if cert is not None:
                try:
                    signer_name = signer_name or cert.subject.human_friendly
                    issuer_name = cert.issuer.human_friendly
                    not_before = cert["tbs_certificate"]["validity"]["not_before"].native
                    not_after = cert["tbs_certificate"]["validity"]["not_after"].native
                    valid_from = not_before.isoformat() if not_before else None
                    valid_to = not_after.isoformat() if not_after else None
                except Exception:
                    pass

            if getattr(status, "signer_reported_dt", None):
                signing_time = status.signer_reported_dt.isoformat()

            revoked = getattr(status, "revoked", None)
            revocation_str = (
                "REVOKED"
                if revoked is True
                else ("GOOD" if revoked is False else "NOT_CHECKED")
            )

            expired = False
            if cert is not None and valid_to:
                try:
                    exp_dt = datetime.fromisoformat(valid_to)
                    if exp_dt.tzinfo is None:
                        exp_dt = exp_dt.replace(tzinfo=timezone.utc)
                    expired = exp_dt < now
                except Exception:
                    pass

            if not intact or not valid_sig:
                val_status = "INVALID_SIGNATURE"
                summary = "Cryptographic PDF signature verification failed (bytes do not match signature)."
            elif revoked is True or expired:
                val_status = "EXPIRED_OR_REVOKED"
                summary = (
                    "Signing certificate has been revoked."
                    if revoked is True
                    else "Signing certificate validity period has expired."
                )
            elif modified_after:
                val_status = "MODIFIED_AFTER_SIGNING"
                summary = "PDF was modified after the cryptographic signature was applied."
            elif not trusted and not bottom_line:
                val_status = "UNTRUSTED_CERT"
                summary = (
                    "Signature bytes are intact, but the signer certificate is not anchored in a configured trust store."
                )
            else:
                val_status = "VALID"
                summary = "Cryptographic PDF signature is valid, intact, and covers the full document."

            results.append(
                PdfDigitalSignatureInfo(
                    field_name=field_name,
                    subfilter=subfilter,
                    signer_name=signer_name,
                    issuer_name=issuer_name,
                    reason=reason,
                    signing_time=signing_time,
                    valid_from=valid_from,
                    valid_to=valid_to,
                    cryptographically_intact=intact and valid_sig,
                    chain_trusted=trusted,
                    revocation_status=revocation_str,
                    covers_full_document=covers_whole,
                    modified_after_signing=modified_after,
                    validation_status=val_status,
                    summary=summary,
                )
            )
            notes.append(f"Signature '{field_name or 'unnamed'}': {val_status}.")
        except Exception as exc:
            logger.warning("pyHanko validation failed for signature %s: %s", field_name, type(exc).__name__)
            results.append(
                PdfDigitalSignatureInfo(
                    field_name=field_name,
                    subfilter=subfilter,
                    signer_name=signer_name,
                    reason=reason,
                    covers_full_document=False,
                    modified_after_signing=False,
                    validation_status="VALIDATION_UNAVAILABLE",
                    summary=f"Could not complete cryptographic validation ({type(exc).__name__}).",
                )
            )

    statuses = {r.validation_status for r in results}
    if "INVALID_SIGNATURE" in statuses or "MODIFIED_AFTER_SIGNING" in statuses:
        overall: OverallSigStatus = "INVALID"
    elif "EXPIRED_OR_REVOKED" in statuses:
        overall = "EXPIRED_OR_REVOKED"
    elif "UNTRUSTED_CERT" in statuses:
        overall = "UNTRUSTED"
    elif "VALID" in statuses:
        overall = "VALID"
    else:
        overall = "VALIDATION_UNAVAILABLE"

    return results, overall, notes

