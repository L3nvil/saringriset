"""Password-protected admin dashboard API.

Access codes are stored as SHA-256 hashes plus a short preview.  The plaintext
code is returned exactly once at generation time, so a database leak cannot be
turned into free credits.
"""
from __future__ import annotations

import base64
import csv
import hashlib
import hmac
import io
import secrets
import time
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from .. import database
from ..config import settings
from ..deps import error_detail
from ..rate_limit import admin_auth_limiter, client_ip

router = APIRouter(prefix="/api/admin", tags=["admin"])


class AdminLoginRequest(BaseModel):
    password: str = Field(min_length=1, max_length=200)


class GenerateCodesRequest(BaseModel):
    count: int = Field(default=1, ge=1, le=100)
    credits: int | None = Field(default=None, ge=1, le=1000)
    note: str = Field(default="", max_length=200)
    price_idr: int | None = Field(default=None, ge=0, le=10_000_000)


def _b64encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def issue_admin_token() -> dict[str, Any]:
    expires_at = int(time.time()) + settings.admin_token_ttl_seconds
    payload = f"{expires_at}:{secrets.token_urlsafe(12)}".encode("utf-8")
    encoded = _b64encode(payload)
    signature = hmac.new(
        settings.admin_token_secret.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256
    ).hexdigest()
    return {
        "token": f"{encoded}.{signature}",
        "token_type": "Bearer",
        "expires_in": settings.admin_token_ttl_seconds,
        "expires_at": expires_at,
    }


def _token_valid(token: str) -> bool:
    try:
        encoded, signature = token.rsplit(".", 1)
        expected = hmac.new(
            settings.admin_token_secret.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(signature, expected):
            return False
        expires_at = int(_b64decode(encoded).decode("utf-8").split(":", 1)[0])
        return expires_at > int(time.time())
    except Exception:
        return False


def require_admin(
    request: Request,
    authorization: str | None = Header(default=None),
    x_admin_token: str | None = Header(default=None, alias="X-Admin-Token"),
    x_admin_password: str | None = Header(default=None, alias="X-Admin-Password"),
) -> None:
    # The dashboard uses a short-lived HMAC bearer token.  Scripts and CSV
    # exports may also pass X-Admin-Password; both paths enforce the same
    # sliding-window brute-force limiter per client IP.
    key = client_ip(request)
    admin_auth_limiter.check(key)
    if x_admin_password is not None:
        if hmac.compare_digest(x_admin_password, settings.admin_password):
            admin_auth_limiter.clear(key)
            return
        admin_auth_limiter.record(key)
        raise HTTPException(
            status_code=401,
            detail=error_detail("ADMIN_UNAUTHORIZED", "Sesi admin tidak valid atau kedaluwarsa."),
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = x_admin_token or ""
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    if not token or not _token_valid(token):
        if token:
            admin_auth_limiter.record(key)
        raise HTTPException(
            status_code=401,
            detail=error_detail("ADMIN_UNAUTHORIZED", "Sesi admin tidak valid atau kedaluwarsa."),
            headers={"WWW-Authenticate": "Bearer"},
        )


def _csv_safe(value: Any) -> str:
    """Neutralize spreadsheet formula injection when logs.csv is opened in Excel."""
    text = str(value or "")
    if text[:1] in {"=", "+", "-", "@", "\t", "\r"}:
        return "'" + text
    return text


@router.post("/login")
def admin_login(payload: AdminLoginRequest, request: Request) -> dict[str, Any]:
    key = client_ip(request)
    admin_auth_limiter.check(key)
    if not hmac.compare_digest(payload.password, settings.admin_password):
        admin_auth_limiter.record(key)
        raise HTTPException(
            status_code=401,
            detail=error_detail("INVALID_PASSWORD", "Kata sandi admin salah."),
        )
    admin_auth_limiter.clear(key)
    token = issue_admin_token()
    token["warning"] = (
        "ADMIN_PASSWORD masih bawaan. Ganti segera di .env." if settings.admin_default_password else None
    )
    return token


@router.get("/me", dependencies=[Depends(require_admin)])
def admin_me() -> dict[str, Any]:
    return {
        "authenticated": True,
        "app": settings.app_name,
        "version": settings.version,
        "warnings": settings.warnings(),
    }


@router.post("/codes", dependencies=[Depends(require_admin)])
def generate_codes(payload: GenerateCodesRequest) -> dict[str, Any]:
    codes = database.create_access_codes(
        count=payload.count,
        credits=payload.credits,
        note=payload.note,
        price_idr=payload.price_idr,
    )
    return {
        "codes": codes,
        "count": len(codes),
        "warning": (
            "Simpan kode ini sekarang. Database hanya menyimpan hash dan preview; "
            "kode lengkap tidak dapat ditampilkan lagi."
        ),
    }


@router.get("/codes", dependencies=[Depends(require_admin)])
def get_codes(
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    rows = database.list_access_codes(limit=limit, offset=offset)
    return {"codes": rows, "count": len(rows), "limit": limit, "offset": offset}


@router.get("/stats", dependencies=[Depends(require_admin)])
def get_stats(days: int = Query(default=14, ge=1, le=90)) -> dict[str, Any]:
    return database.admin_stats(days=days)


@router.get("/logs.csv", dependencies=[Depends(require_admin)])
def export_anonymized_logs() -> Response:
    rows = database.anonymized_logs()
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["created_at", "event", "session_hash", "job_id", "meta_json"])
    for row in rows:
        writer.writerow(
            [
                _csv_safe(row["created_at"]),
                _csv_safe(row["event"]),
                _csv_safe(row["session_hash"][:12]),
                _csv_safe(row["job_id"]),
                _csv_safe(row["meta_json"]),
            ]
        )
    return Response(
        content=buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="saringriset_usage_logs.csv"',
            "Cache-Control": "no-store",
        },
    )


@router.get("/revenue", dependencies=[Depends(require_admin)])
def get_revenue(limit: int = Query(default=100, ge=1, le=500)) -> dict[str, Any]:
    proof = database.revenue_proof(limit=limit)
    return {
        "rows": proof,
        "redeemed_count": len(proof),
        "revenue_idr": sum(int(row["price_idr"] or 0) for row in proof),
    }
