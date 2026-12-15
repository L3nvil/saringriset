"""Session balance and access-code redemption."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from .. import database
from ..config import settings
from ..deps import error_detail, get_session_id
from ..rate_limit import client_ip, redeem_limiter
from .analyze import RedeemRequest

router = APIRouter(prefix="/api", tags=["credits"])


def growth_payload(balance: dict[str, Any]) -> dict[str, Any]:
    return {
        "balance": balance,
        "pack": {
            "price_idr": settings.pack_price_idr,
            "credits": settings.pack_credits,
            "qris_image_url": settings.qris_image_url,
            "wa_number": settings.wa_number,
        },
        "free_pdf_limit": settings.free_pdf_limit,
    }


@router.get("/credits")
def get_credits(session_id: str = Depends(get_session_id)) -> dict[str, Any]:
    balance = database.ensure_session(session_id)
    return growth_payload(balance)


@router.post("/credits/redeem")
def redeem_credits(
    payload: RedeemRequest,
    request: Request,
    session_id: str = Depends(get_session_id),
) -> dict[str, Any]:
    redeem_limiter.hit(client_ip(request), limit=settings.redeem_rate_limit)
    code = payload.code.strip().upper()
    if not code:
        raise HTTPException(
            status_code=400,
            detail=error_detail("CODE_REQUIRED", "Masukkan kode akses."),
        )
    # Ensure the session exists before joining the transaction.
    database.ensure_session(session_id)
    result = database.redeem_access_code(session_id, code)
    if result["status"] == "invalid":
        database.record_event("redeem_failed", session_id, None, {"reason": "invalid"})
        raise HTTPException(
            status_code=400,
            detail=error_detail(
                "INVALID_CODE",
                "Kode akses tidak ditemukan. Periksa kembali kode dari admin/WhatsApp.",
            ),
        )
    if result["status"] == "used":
        database.record_event("redeem_failed", session_id, None, {"reason": "used"})
        raise HTTPException(
            status_code=409,
            detail=error_detail(
                "CODE_USED",
                "Kode akses ini sudah pernah dipakai. Setiap kode hanya berlaku satu kali.",
            ),
        )
    database.record_event(
        "redeem",
        session_id,
        None,
        {"credits": result["balance"].get("credits_added", settings.pack_credits)},
    )
    response = growth_payload(result["balance"])
    response["message"] = (
        f"Berhasil! {result['balance'].get('credits_added', settings.pack_credits)} kredit "
        "telah ditambahkan ke sesi Anda."
    )
    return response
