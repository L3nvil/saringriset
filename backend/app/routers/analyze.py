"""Upload, extractive analysis, sample demo, models/benchmarks, exports, and UU PDP endpoints."""
from __future__ import annotations

import json
import re
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.concurrency import run_in_threadpool

from .. import database
from ..config import settings
from ..deps import error_detail, get_session_id, paywall_payload
from ..exporter import build_bibtex, build_docx, build_ris, build_xlsx, export_filename
from ..inference import ROLES, get_engine
from ..pdf_parser import PDFParseError, parse_pdf_bytes
from ..rate_limit import analyze_limiter, client_ip
from .auth import get_optional_user

router = APIRouter(prefix="/api", tags=["analyze"])
_JOB_ID_RE = re.compile(r"^[0-9a-fA-F-]{32,40}$")
_SAMPLES_DIR = Path(__file__).resolve().parent.parent / "samples"
_EXPORT_FMT = Literal["xlsx", "docx", "bib", "ris"]
_PUBLIC_CM_FILES = {
    "confusion_pubmed_scibert_doc.png",
    "confusion_pubmed_tfidf_svm.png",
    "confusion_pubmed_scibert.png",
    "confusion_pubmed_tfidf_rf.png",
    "confusion_csabstruct_ensemble.png",
    "confusion_csabstruct_scibert_doc_csabstruct.png",
    "confusion_csabstruct_deberta_v3_large_doc_csabstruct.png",
    "confusion_csabstruct_tfidf_svm.png",
}

_BENCHMARK_LABELS: dict[tuple[str, str], tuple[str, str]] = {
    ("pubmed", "scibert-doc"): ("SciBERT-doc (BiGRU, L4 BF16)", "Best"),
    ("pubmed", "tfidf-svm"): ("TF-IDF + LinearSVM", "Cloud API · 2 ms"),
    ("pubmed", "scibert"): ("SciBERT INT8 ONNX", "Docker Tier-1"),
    ("pubmed", "tfidf-rf"): ("TF-IDF + RandomForest", "Tree baseline"),
    ("csabstruct", "ensemble-seq-doc"): ("7-Backbone Calibrated Ensemble", "+1.7 pts vs SOTA"),
    ("csabstruct", "ensemble-seq-doc-oof"): ("5-Fold OOF Calibrated Ensemble", "OOF verified"),
    ("csabstruct", "scibert_doc_csabstruct"): ("SciBERT-doc (110M, single)", "Best single"),
    ("csabstruct", "deberta_v3_large_doc_csabstruct"): ("DeBERTa-v3-large-doc", "Best Macro-F1"),
    ("csabstruct", "roberta_large_doc_csabstruct"): ("RoBERTa-large-doc", "Encoder"),
    ("csabstruct", "scideberta_doc_csabstruct"): ("SciDeBERTa-doc", "Encoder"),
    ("csabstruct", "specter2_doc_csabstruct"): ("SPECTER2-doc", "Scientific"),
    ("csabstruct", "electra_large_doc_csabstruct"): ("ELECTRA-large-doc", "Encoder"),
    ("csabstruct", "tfidf-svm"): ("TF-IDF + LinearSVM", "CPU baseline"),
}


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class MatrixCell(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text: str = Field(min_length=1, max_length=5000)
    page: int = Field(ge=1, le=10_000)
    confidence: float = Field(ge=0.0, le=1.0)
    sentence_index: int | None = None
    all_scores: dict[str, float] | None = None


class MatrixPaper(BaseModel):
    model_config = ConfigDict(extra="ignore")

    filename: str = Field(min_length=1, max_length=300)
    title: str = Field(default="", max_length=500)
    authors: str = Field(default="", max_length=500)
    year: str = Field(default="", max_length=8)
    doi: str = Field(default="", max_length=200)
    page_count: int = Field(default=0, ge=0, le=10_000)
    word_count: int = Field(default=0, ge=0, le=2_000_000)
    language: str = Field(default="en", max_length=8)
    language_label: str | None = Field(default=None, max_length=20)
    language_confidence: float | None = None
    source_sha256: str | None = Field(default=None, max_length=64)
    page_hashes: list[str] = Field(default_factory=list, max_length=100)
    engine: str | None = Field(default=None, max_length=80)
    roles: dict[str, list[MatrixCell]]

    @field_validator("roles")
    @classmethod
    def valid_roles(cls, value: dict[str, list[MatrixCell]]) -> dict[str, list[MatrixCell]]:
        cleaned: dict[str, list[MatrixCell]] = {}
        for role, cells in value.items():
            if role not in ROLES:
                continue
            cleaned[role] = cells[: settings.top_sentences_per_role * 2]
        if not any(cleaned.values()):
            raise ValueError("Matriks tidak memiliki sel yang dapat diekspor.")
        return cleaned


class ExportRequest(BaseModel):
    papers: list[MatrixPaper] = Field(min_length=1, max_length=settings.max_export_papers)


class RedeemRequest(BaseModel):
    code: str = Field(min_length=4, max_length=40)


class LoginRequest(BaseModel):
    password: str = Field(min_length=1, max_length=200)


class SampleAnalyzeRequest(BaseModel):
    lang: Literal["both", "en", "id"] = "both"
    model_id: str = Field(default="auto", max_length=40)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _clean_filename(name: str | None) -> str:
    raw = (name or "paper.pdf").replace("\\", "/")
    base = PurePosixPath(raw).name.strip()
    base = "".join(ch for ch in base if ch.isprintable() and ch not in {"\x00", "/", "\\"})
    return (base or "paper.pdf")[:180]


def _classify_one(data: bytes, filename: str, model_id: str = "auto") -> dict[str, Any]:
    parsed = parse_pdf_bytes(
        data,
        filename,
        max_bytes=settings.max_pdf_bytes,
        max_pages=settings.max_pages,
    )
    return get_engine().classify_paper(parsed, settings.top_sentences_per_role, model_id=model_id)


def _validate_model_id(model_id: str) -> str:
    normalized = (model_id or "auto").strip().lower()
    if normalized in {"", "auto"}:
        return "auto"
    available = {m["id"] for m in get_engine().list_models() if m["available"]}
    if normalized not in available:
        raise HTTPException(
            status_code=400,
            detail=error_detail(
                "INVALID_MODEL",
                f"Model '{model_id}' tidak tersedia. Pilihan aktif: {', '.join(sorted(available))}.",
            ),
        )
    return normalized


def _export_response(content: bytes, fmt: str) -> Response:
    media_types = {
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "bib": "application/x-bibtex; charset=utf-8",
        "ris": "application/x-research-info-systems; charset=utf-8",
    }
    media_type = media_types.get(fmt, "application/octet-stream")
    filename = export_filename(fmt)
    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


# ---------------------------------------------------------------------------
# Models & Benchmarks (LO 5 — Multi-Algorithm Transparency)
# ---------------------------------------------------------------------------
@router.get("/models")
def list_models() -> dict[str, Any]:
    engine = get_engine()
    return {
        "active_tier": engine.active_tier,
        "models": engine.list_models(),
    }


@router.get("/benchmarks")
def get_benchmarks() -> dict[str, Any]:
    path = settings.metrics_json_path
    if not path.exists():
        return {"datasets": {}, "updated_at": None}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {"datasets": {}, "updated_at": None}

    latest_by_key: dict[tuple[str, str], dict[str, Any]] = {}
    for run in raw.get("runs", []):
        if run.get("status") != "completed":
            continue
        ds = str(run.get("dataset") or "").lower()
        model = str(run.get("model") or "")
        if ds not in {"pubmed", "csabstruct"}:
            continue
        if (ds, model) not in _BENCHMARK_LABELS:
            continue
        metrics = run.get("metrics") or {}
        if "accuracy" not in metrics:
            continue
        latest_by_key[(ds, model)] = run

    datasets: dict[str, dict[str, Any]] = {}
    for ds_key, ds_meta in (
        (
            "pubmed",
            {
                "id": "pubmed",
                "label": "PubMed 20k RCT",
                "source": "pietrolesci/pubmed-20k-rct (Hugging Face)",
                "split_note": "29,578 test sentences · doc-disjoint · >=85% target met",
            },
        ),
        (
            "csabstruct",
            {
                "id": "csabstruct",
                "label": "CSAbstruct",
                "source": "CSAbstruct (Cohan et al., 2019)",
                "split_note": "1,349 test sentences · doc-disjoint · Cohan-2019 SOTA 83.1%",
            },
        ),
    ):
        models_out: list[dict[str, Any]] = []
        for (ds, model_key), run in latest_by_key.items():
            if ds != ds_key:
                continue
            metrics = run.get("metrics") or {}
            label, tag = _BENCHMARK_LABELS[(ds, model_key)]
            cm_raw = str(run.get("confusion_matrix") or "")
            cm_name = Path(cm_raw).name if cm_raw else ""
            cm_url = f"/benchmarks/{cm_name}" if cm_name in _PUBLIC_CM_FILES else None
            per_class_raw = metrics.get("per_class") or {}
            per_class = {
                role: {
                    "precision": round(float(per_class_raw.get(role, {}).get("precision", 0.0)), 4),
                    "recall": round(float(per_class_raw.get(role, {}).get("recall", 0.0)), 4),
                    "f1": round(float(per_class_raw.get(role, {}).get("f1", 0.0)), 4),
                    "support": int(per_class_raw.get(role, {}).get("support", 0)),
                }
                for role in ROLES
                if role in per_class_raw
            }
            env = run.get("environment") or {}
            models_out.append(
                {
                    "id": model_key,
                    "name": label,
                    "tag": tag,
                    "accuracy": round(float(metrics.get("accuracy", 0.0)) * 100, 2),
                    "macro_f1": round(float(metrics.get("macro_f1", 0.0)) * 100, 2),
                    "weighted_f1": round(float(metrics.get("weighted_f1", 0.0)) * 100, 2),
                    "target_met": bool(metrics.get("target_met", False)),
                    "train_size": int(run.get("train_size") or 0),
                    "test_size": int(run.get("test_size") or 0),
                    "gpu": env.get("gpu") or ("CPU" if not env.get("cuda") else "GPU"),
                    "confusion_image": cm_url,
                    "per_class": per_class,
                }
            )
        models_out.sort(key=lambda item: item["accuracy"], reverse=True)
        for idx, item in enumerate(models_out):
            item["highlight"] = idx == 0
        datasets[ds_key] = {**ds_meta, "models": models_out}

    return {
        "updated_at": raw.get("updated_at"),
        "roles": list(ROLES),
        "datasets": datasets,
    }


# ---------------------------------------------------------------------------
# Analysis (Real Upload + 1-Click Bundled Sample Demo)
# ---------------------------------------------------------------------------
@router.post("/analyze")
async def analyze_pdfs(
    request: Request,
    files: list[UploadFile] = File(..., description="Satu atau lebih PDF"),
    consent: bool = Form(False),
    consent_accepted: bool = Form(False),
    model_id: str = Form("auto"),
    session_id: str = Depends(get_session_id),
    user: dict[str, Any] | None = Depends(get_optional_user),
    x_consent_version: str | None = Header(default=None, alias="X-Consent-Version"),
) -> JSONResponse:
    started = time.perf_counter()
    analyze_limiter.hit(client_ip(request), limit=settings.analyze_rate_limit)
    if not (consent or consent_accepted):
        raise HTTPException(
            status_code=400,
            detail=error_detail(
                "CONSENT_REQUIRED",
                "Persetujuan UU PDP No. 27/2022 wajib dicentang sebelum memproses PDF.",
            ),
        )
    if not files:
        raise HTTPException(status_code=400, detail=error_detail("NO_FILES", "Tidak ada PDF yang diunggah."))
    if len(files) > settings.max_batch_files:
        raise HTTPException(
            status_code=400,
            detail=error_detail(
                "TOO_MANY_FILES",
                f"Maksimal {settings.max_batch_files} PDF per batch.",
            ),
        )

    chosen_model = _validate_model_id(model_id)
    balance = database.ensure_session(session_id, consent=True)
    if settings.paywall_enabled and balance["total_remaining"] < 1:
        return JSONResponse(status_code=402, content={"detail": paywall_payload(balance)})

    generated_at = datetime.now(timezone.utc)
    job_id = str(uuid.uuid4())
    papers: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    paywall = False

    for upload in files:
        filename = _clean_filename(upload.filename)
        try:
            if upload.size is not None and upload.size > settings.max_pdf_bytes:
                errors.append(
                    {
                        "filename": filename,
                        "code": "FILE_TOO_LARGE",
                        "message": f"Ukuran melebihi {settings.max_pdf_mb} MB.",
                    }
                )
                continue
            data = await upload.read(settings.max_pdf_bytes + 1)
            if len(data) > settings.max_pdf_bytes:
                errors.append(
                    {
                        "filename": filename,
                        "code": "FILE_TOO_LARGE",
                        "message": f"Ukuran melebihi {settings.max_pdf_mb} MB.",
                    }
                )
                continue
            if not data:
                errors.append(
                    {"filename": filename, "code": "EMPTY_FILE", "message": "File kosong."}
                )
                continue

            try:
                paper = await run_in_threadpool(_classify_one, data, filename, chosen_model)
            finally:
                # Immediately drop raw PDF bytes from memory after extraction (UU PDP minimization).
                data = b""

            # Spend only after successful parsing and classification so both free-plan
            # usage and paid-pack balances stay accurate regardless of paywall mode.
            new_balance = database.consume_credit(session_id)
            if new_balance is None and settings.paywall_enabled:
                paywall = True
                errors.append(
                    {
                        "filename": filename,
                        "code": "PAYWALL",
                        "message": "Quota exhausted during batch processing. This PDF was not charged.",
                    }
                )
                break
            papers.append(paper)
        except PDFParseError as exc:
            errors.append({"filename": filename, "code": "PDF_PARSE_ERROR", "message": str(exc)})
        except Exception:
            errors.append(
                {
                    "filename": filename,
                    "code": "PROCESSING_ERROR",
                    "message": "PDF gagal diproses. Coba PDF lain atau hubungi admin.",
                }
            )
        finally:
            await upload.close()

    if not papers:
        raise HTTPException(
            status_code=422,
            detail=error_detail(
                "NO_VALID_PDF",
                "Tidak ada PDF yang berhasil diproses. Kuota tidak berkurang.",
                errors=errors,
            ),
        )

    final_balance = database.get_balance(session_id)
    result = {
        "job_id": job_id,
        "generated_at": generated_at.isoformat(),
        "papers": papers,
        "errors": errors,
        "balance": final_balance,
        "paywall": paywall,
        "paywall_enabled": settings.paywall_enabled,
        "model_id": chosen_model,
        "processed": len(papers),
        "requested": len(files),
        "processing_ms": round((time.perf_counter() - started) * 1000),
    }
    user_id = user["id"] if user else None
    database.save_job(job_id, session_id, result, user_id=user_id)
    database.record_event(
        "analyze",
        session_id,
        job_id,
        {
            "papers": len(papers),
            "errors": len(errors),
            "paywall": paywall,
            "tier": papers[0].get("engine", "unknown"),
            "model_id": chosen_model,
            "consent_version": x_consent_version or "v1",
        },
    )
    if paywall:
        result["paywall_detail"] = paywall_payload(final_balance)
    return JSONResponse(status_code=200, content=result)


@router.post("/analyze/sample")
async def analyze_sample_pdfs(
    payload: SampleAnalyzeRequest,
    request: Request,
    session_id: str = Depends(get_session_id),
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> JSONResponse:
    """Run real extraction on bundled EN/ID sample PDFs with zero credit cost."""
    started = time.perf_counter()
    analyze_limiter.hit(client_ip(request), limit=settings.analyze_rate_limit)
    chosen_model = _validate_model_id(payload.model_id)

    sample_files: list[Path] = []
    if payload.lang in {"id", "both"}:
        sample_files.append(_SAMPLES_DIR / "sample_id_stres_akademik.pdf")
    if payload.lang in {"en", "both"}:
        sample_files.append(_SAMPLES_DIR / "sample_en_academic_stress.pdf")
    existing = [p for p in sample_files if p.exists()]
    if not existing:
        raise HTTPException(
            status_code=404,
            detail=error_detail("SAMPLES_MISSING", "File contoh PDF tidak ditemukan di server."),
        )

    balance = database.ensure_session(session_id, consent=True)
    papers: list[dict[str, Any]] = []
    for path in existing:
        paper = await run_in_threadpool(_classify_one, path.read_bytes(), path.name, chosen_model)
        papers.append(paper)

    generated_at = datetime.now(timezone.utc)
    job_id = str(uuid.uuid4())
    result = {
        "job_id": job_id,
        "generated_at": generated_at.isoformat(),
        "papers": papers,
        "errors": [],
        "balance": balance,
        "paywall": False,
        "paywall_enabled": settings.paywall_enabled,
        "model_id": chosen_model,
        "is_sample": True,
        "processed": len(papers),
        "requested": len(existing),
        "processing_ms": round((time.perf_counter() - started) * 1000),
    }
    user_id = user["id"] if user else None
    database.save_job(job_id, session_id, result, user_id=user_id)
    database.record_event(
        "sample_analyze",
        session_id,
        job_id,
        {"lang": payload.lang, "papers": len(papers), "model_id": chosen_model},
    )
    return JSONResponse(status_code=200, content=result)


@router.get("/jobs/{job_id}")
def get_job(
    job_id: str,
    session_id: str = Depends(get_session_id),
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> dict[str, Any]:
    if not _JOB_ID_RE.match(job_id):
        raise HTTPException(
            status_code=404,
            detail=error_detail("JOB_NOT_FOUND", "Job tidak ditemukan untuk sesi ini."),
        )
    job = database.get_job(session_id, job_id, user_id=user["id"] if user else None)
    if not job:
        raise HTTPException(
            status_code=404,
            detail=error_detail("JOB_NOT_FOUND", "Job tidak ditemukan untuk sesi ini."),
        )
    return job


@router.delete("/jobs/{job_id}")
def delete_job(
    job_id: str,
    session_id: str = Depends(get_session_id),
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> dict[str, Any]:
    if not _JOB_ID_RE.match(job_id):
        raise HTTPException(
            status_code=404,
            detail=error_detail("JOB_NOT_FOUND", "Job tidak ditemukan untuk sesi ini."),
        )
    deleted = database.delete_job(job_id, session_id, user_id=user["id"] if user else None)
    if not deleted:
        raise HTTPException(
            status_code=404,
            detail=error_detail("JOB_NOT_FOUND", "Job tidak ditemukan untuk sesi ini."),
        )
    return {"deleted": True, "job_id": job_id}


@router.get("/jobs")
def list_jobs(
    session_id: str = Depends(get_session_id),
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> dict[str, Any]:
    return {"jobs": database.list_jobs(session_id, user_id=user["id"] if user else None)}


# ---------------------------------------------------------------------------
# Exports (.xlsx, .docx, .bib, .ris)
# ---------------------------------------------------------------------------
async def _build_export(fmt: str, papers: list[dict[str, Any]]) -> Response:
    builders = {
        "xlsx": build_xlsx,
        "docx": build_docx,
        "bib": build_bibtex,
        "ris": build_ris,
    }
    builder = builders[fmt]
    content = await run_in_threadpool(builder, papers)
    return _export_response(content, fmt)


@router.post("/export/{fmt}")
async def export_matrix(
    fmt: _EXPORT_FMT,
    payload: ExportRequest,
    session_id: str = Depends(get_session_id),
) -> Response:
    papers = [paper.model_dump() for paper in payload.papers]
    database.record_event(
        "export",
        session_id,
        None,
        {"format": fmt, "papers": len(papers)},
    )
    return await _build_export(fmt, papers)


@router.get("/jobs/{job_id}/export/{fmt}")
async def export_job(
    job_id: str,
    fmt: _EXPORT_FMT,
    session_id: str = Depends(get_session_id),
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> Response:
    return await _export_stored_job(job_id, fmt, session_id, user["id"] if user else None)


@router.get("/jobs/{job_id}/export")
async def export_job_query(
    job_id: str,
    format: _EXPORT_FMT = "xlsx",
    session_id: str = Depends(get_session_id),
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> Response:
    """Spec-compatible alias: GET /api/jobs/{id}/export?format=xlsx|docx|bib|ris."""
    return await _export_stored_job(job_id, format, session_id, user["id"] if user else None)


async def _export_stored_job(
    job_id: str, fmt: str, session_id: str, user_id: str | None = None
) -> Response:
    if not _JOB_ID_RE.match(job_id):
        raise HTTPException(
            status_code=404,
            detail=error_detail("JOB_NOT_FOUND", "Job tidak ditemukan untuk sesi ini."),
        )
    job = database.get_job(session_id, job_id, user_id=user_id)
    if not job:
        raise HTTPException(
            status_code=404,
            detail=error_detail("JOB_NOT_FOUND", "Job tidak ditemukan untuk sesi ini."),
        )
    papers = job["result"].get("papers", [])
    if not papers:
        raise HTTPException(
            status_code=422,
            detail=error_detail("EMPTY_JOB", "Job ini tidak memiliki paper untuk diekspor."),
        )
    database.record_event("export", session_id, job_id, {"format": fmt, "papers": len(papers)})
    return await _build_export(fmt, papers)


# ---------------------------------------------------------------------------
# Privacy — UU PDP No. 27/2022
# ---------------------------------------------------------------------------
@router.get("/privacy/notice")
def privacy_notice() -> dict[str, Any]:
    return {
        "regulation": "Undang-Undang Republik Indonesia Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi",
        "version": "2026-02",
        "controller": "SaringRiset AI",
        "summary": (
            "Kami memproses PDF yang Anda unggah hanya untuk mengekstrak kalimat dan menyusun "
            "matriks literatur. Tidak ada PDF atau potongan teks yang dikirim ke penyedia LLM."
        ),
        "data_collected": [
            "Nama file PDF dan isi teks yang diekstrak (raw PDF langsung dihapus; matriks anonim dihapus otomatis 24 jam).",
            "ID sesi acak di browser Anda, atau akun opsional (username/email + hash kata sandi scrypt) jika Anda memilih menyimpan riwayat.",
            "Log penggunaan anonim: jenis peristiwa, jumlah paper, tier model, dan waktu.",
        ],
        "not_collected": [
            "NIK, nomor telepon, atau profil biometrik.",
            "Riwayat pembayaran atau data kartu; pembayaran QRIS diproses di luar aplikasi ini.",
        ],
        "purposes": [
            "Menyediakan matriks literatur ekstraktif dan ekspor .xlsx/.docx/.bib/.ris.",
            "Menyimpan riwayat matriks secara opsional lintas perangkat bagi pengguna yang membuat akun.",
            "Menjaga keamanan layanan dari penyalahgunaan.",
        ],
        "retention": (
            "Hasil job anonim dihapus otomatis setelah 24 jam. Pengguna terdaftar dapat menghapus satu job "
            "atau seluruh akun dan data kapan saja dengan satu klik."
        ),
        "rights": [
            "Akses dan ekspor data Anda melalui tombol ekspor (.xlsx, .docx, .bib, .ris).",
            "Penghapusan data sesi melalui tombol 'Hapus Data' (DELETE /api/session/data) atau hapus akun (DELETE /api/auth/account).",
        ],
        "contact": {
            "whatsapp": settings.wa_number,
            "note": "Kontak admin tersedia untuk pertanyaan privasi dan akademik.",
        },
        "delete_endpoint": "DELETE /api/session/data",
    }


@router.post("/privacy/delete")
@router.delete("/privacy/delete")
@router.delete("/session/data")
@router.post("/session/data")
def delete_my_data(session_id: str = Depends(get_session_id)) -> dict[str, Any]:
    result = database.delete_session_data(session_id)
    result["notice"] = (
        "Penghapusan selesai. ID sesi di browser Anda tidak lagi memiliki data. "
        "Kuota gratis tidak direset untuk mencegah penyalahgunaan."
    )
    return result
