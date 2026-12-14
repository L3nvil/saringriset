"""Shared FastAPI dependencies and response helpers."""
from __future__ import annotations

import re
from typing import Any

from fastapi import Header, HTTPException

from .config import settings

_SESSION_RE = re.compile(r"^[A-Za-z0-9._:-]{6,160}$")


def get_session_id(
    x_session_id: str | None = Header(default=None, alias="X-Session-ID"),
) -> str:
    """Every browser gets a random, unguessable session identifier.

    It is a bearer credential for that browser's credits and job results, not a
    user account.  Admin endpoints use a separate token.
    """
    if not x_session_id or not _SESSION_RE.match(x_session_id.strip()):
        raise HTTPException(
            status_code=400,
            detail={
                "code": "SESSION_REQUIRED",
                "message": "Header X-Session-ID tidak valid. Muat ulang halaman lalu coba lagi.",
            },
        )
    return x_session_id.strip()


def paywall_payload(balance: dict[str, Any]) -> dict[str, Any]:
    return {
        "code": "PAYWALL",
        "message": (
            f"Kuota gratis {settings.free_pdf_limit} PDF sudah habis. "
            f"Beli Paket {settings.pack_credits} PDF seharga Rp{settings.pack_price_idr:,} "
            "melalui QRIS, lalu masukkan kode akses."
        ).replace(",", "."),
        "balance": balance,
        "pack": {
            "price_idr": settings.pack_price_idr,
            "credits": settings.pack_credits,
            "qris_image_url": settings.qris_image_url,
            "wa_number": settings.wa_number,
        },
    }


def error_detail(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"code": code, "message": message, **extra}
