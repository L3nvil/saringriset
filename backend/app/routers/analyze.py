"""Upload, extractive analysis, exports, and UU PDP data-deletion endpoints."""
from __future__ import annotations

import re
import time
import uuid
from datetime import datetime, timezone
from pathlib import PurePosixPath
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.concurrency import run_in_threadpool

from .. import database
from ..config import settings
from ..deps import error_detail, get_session_id, paywall_payload
from ..exporter import build_docx, build_xlsx, export_filename
from ..inference import ROLES, get_engine
from ..pdf_parser import PDFParseError, parse_pdf_bytes
from ..rate_limit import analyze_limiter, client_ip

router = APIRouter(prefix="/api", tags=["analyze"])
_JOB_ID_RE = re.compile(r"^[0-9a-fA-F-]{32,40}$")


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class MatrixCell(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text: str = Field(min_length=1, max_length=5000)
    page: int = Field(ge=1, le=10_000)
    confidence: float = Field(ge=0.0, le=1.0)
    sentence_index: int | None = None


class MatrixPaper(BaseModel):
    model_config = ConfigDict(extra="ignore")

    filename: str = Field(min_length=1, max_length=300)
    title: str = Field(default="", max_length=500)
    authors: str = Field(default="", max_length=500)
    year: str = Field(default="", max_length=8)
    doi: str = Field(default="", max_length=200)
    page_count: int = Field(default=0, ge=0, le=10_000)
    language: str = Field(default="en", max_length=8)
    language_label: str | None = Field(default=None, max_length=20)
    language_confidence: float | None = None
    source_sha256: str | None = Field(default=None, max_length=64)
    page_hashes: list[str] = Field(default_factory=list, max_length=100)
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


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _clean_filename(name: str | None) -> str:
    raw = (name or "paper.pdf").replace("\\", "/")
    base = PurePosixPath(raw).name.strip()
    base = "".join(ch for ch in base if ch.isprintable() and ch not in {"\x00", "/", "\\"})
    return (base or "paper.pdf")[:180]


def _classify_one(data: bytes, filename: str) -> dict[str, Any]:
    parsed = parse_pdf_bytes(
        data,
        filename,
        max_bytes=settings.max_pdf_bytes,
        max_pages=settings.max_pages,
    )
    return get_engine().classify_paper(parsed, settings.top_sentences_per_role)


def _export_response(content: bytes, fmt: str) -> Response:
    media_type = (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        if fmt == "xlsx"
        else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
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
# Analysis
# ---------------------------------------------------------------------------
@router.post("/analyze")
async def analyze_pdfs(
    request: Request,
    files: list[UploadFile] = File(..., description="Satu atau lebih PDF"),
    consent: bool = Form(False),
    consent_accepted: bool = Form(False),
    session_id: str = Depends(get_session_id),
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

    balance = database.ensure_session(session_id, consent=True)
    if balance["total_remaining"] < 1:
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
                paper = await run_in_threadpool(_classify_one, data, filename)
            finally:
                # Immediately drop raw PDF bytes from memory after extraction (UU PDP minimization).
                data = b""
            # Spend only after successful parsing and classification.  The
            # atomic update prevents two tabs from spending the same credit.
            new_balance = database.consume_credit(session_id)
            if new_balance is None:
                paywall = True
                errors.append(
                    {
                        "filename": filename,
                        "code": "PAYWALL",
                        "message": "Kuota habis saat batch diproses. PDF ini tidak dikenai biaya.",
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
        "processed": len(papers),
        "requested": len(files),
        "processing_ms": round((time.perf_counter() - started) * 1000),
    }
    database.save_job(job_id, session_id, result)
    database.record_event(
        "analyze",
        session_id,
        job_id,
        {
            "papers": len(papers),
            "errors": len(errors),
            "paywall": paywall,
            "tier": papers[0].get("engine", "unknown"),
            "consent_version": x_consent_version or "v1",
        },
    )
    if paywall:
        result["paywall_detail"] = paywall_payload(final_balance)
    return JSONResponse(status_code=200, content=result)


@router.get("/jobs/{job_id}")
def get_job(job_id: str, session_id: str = Depends(get_session_id)) -> dict[str, Any]:
    if not _JOB_ID_RE.match(job_id):
        raise HTTPException(
            status_code=404,
            detail=error_detail("JOB_NOT_FOUND", "Job tidak ditemukan untuk sesi ini."),
        )
    job = database.get_job(session_id, job_id)
    if not job:
        raise HTTPException(
            status_code=404,
            detail=error_detail("JOB_NOT_FOUND", "Job tidak ditemukan untuk sesi ini."),
        )
    return job


@router.get("/jobs")
def list_jobs(session_id: str = Depends(get_session_id)) -> dict[str, Any]:
    return {"jobs": database.list_jobs(session_id)}


# ---------------------------------------------------------------------------
# Exports
# ---------------------------------------------------------------------------
async def _build_export(fmt: str, papers: list[dict[str, Any]]) -> Response:
    builder = build_xlsx if fmt == "xlsx" else build_docx
    content = await run_in_threadpool(builder, papers)
    return _export_response(content, fmt)


@router.post("/export/{fmt}")
async def export_matrix(
    fmt: Literal["xlsx", "docx"],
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
    fmt: Literal["xlsx", "docx"],
    session_id: str = Depends(get_session_id),
) -> Response:
    return await _export_stored_job(job_id, fmt, session_id)


@router.get("/jobs/{job_id}/export")
async def export_job_query(
    job_id: str,
    format: Literal["xlsx", "docx"] = "xlsx",
    session_id: str = Depends(get_session_id),
) -> Response:
    """Spec-compatible alias: GET /api/jobs/{id}/export?format=xlsx|docx."""
    return await _export_stored_job(job_id, format, session_id)


async def _export_stored_job(job_id: str, fmt: str, session_id: str) -> Response:
    if not _JOB_ID_RE.match(job_id):
        raise HTTPException(
            status_code=404,
            detail=error_detail("JOB_NOT_FOUND", "Job tidak ditemukan untuk sesi ini."),
        )
    job = database.get_job(session_id, job_id)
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
        "version": "2026-01",
        "controller": "SaringRiset AI",
        "summary": (
            "Kami memproses PDF yang Anda unggah hanya untuk mengekstrak kalimat dan menyusun "
            "matriks literatur. Tidak ada PDF atau potongan teks yang dikirim ke penyedia LLM."
        ),
        "data_collected": [
            "Nama file PDF dan isi teks yang diekstrak (disimpan sementara di server untuk ekspor dan audit).",
            "ID sesi acak di browser Anda (bukan akun) untuk menghitung kuota gratis dan menyimpan kredit.",
            "Log penggunaan anonim: jenis peristiwa, jumlah paper, tier model, dan waktu.",
        ],
        "not_collected": [
            "Nama, email, NIK, atau nomor telepon (kecuali Anda menghubungi WhatsApp secara sukarela).",
            "Riwayat pembayaran atau data kartu; pembayaran QRIS diproses di luar aplikasi ini.",
        ],
        "purposes": [
            "Menyediakan matriks literatur ekstraktif dan ekspor .xlsx/.docx.",
            "Menghitung kuota gratis dan kredit paket.",
            "Mencegah penyalahgunaan kuota dan menjaga keamanan layanan.",
        ],
        "retention": (
            "Hasil job disimpan agar Anda dapat mengunduh ulang. Anda dapat menghapus semuanya "
            "kapan saja dengan satu klik; penghapusan menghapus job, isi teks, sesi, dan log anonim "
            "yang terkait. Kode akses yang sudah dipakai tetap ditandai terpakai agar tidak dapat digunakan ulang."
        ),
        "rights": [
            "Akses dan ekspor data Anda melalui tombol ekspor.",
            "Penghapusan data melalui tombol 'Hapus Semua Data Saya'.",
            "Menghubungi admin melalui WhatsApp untuk pertanyaan atau keluhan.",
        ],
        "contact": {
            "whatsapp": settings.wa_number,
            "note": "Nomor WhatsApp admin dapat berubah; lihat halaman pembayaran.",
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
