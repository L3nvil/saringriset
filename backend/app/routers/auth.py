"""Optional lightweight user accounts (SQLite scrypt + signed HMAC Bearer tokens).

Anonymous usage remains 100% open with zero login wall.  Creating an account
simply lets students save and re-open their Literature Matrices across devices
while preserving UU PDP No. 27/2022 one-click account + data deletion.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
import time
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field

from .. import database
from ..config import settings
from ..deps import error_detail
from ..rate_limit import auth_limiter, client_ip

router = APIRouter(prefix="/api/auth", tags=["auth"])

_IDENTIFIER_RE = re.compile(r"^[A-Za-z0-9._%+-]+(?:@[A-Za-z0-9.-]+\.[A-Za-z]{2,})?$")
_TOKEN_PREFIX = "u1."


class RegisterRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=120, description="Email atau username")
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(default="", max_length=80)


class LoginRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=120)
    password: str = Field(min_length=1, max_length=128)


def _b64encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def issue_user_token(user_id: str) -> dict[str, Any]:
    expires_at = int(time.time()) + settings.user_token_ttl_seconds
    payload = f"{user_id}|{expires_at}|{secrets.token_urlsafe(8)}".encode("utf-8")
    encoded = _b64encode(payload)
    signature = hmac.new(
        settings.user_token_secret.encode("utf-8"),
        (_TOKEN_PREFIX + encoded).encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    return {
        "token": f"{_TOKEN_PREFIX}{encoded}.{signature}",
        "token_type": "Bearer",
        "expires_in": settings.user_token_ttl_seconds,
        "expires_at": expires_at,
    }


def verify_user_token(token: str) -> str | None:
    """Return ``user_id`` if ``token`` is a valid, non-expired user Bearer token."""
    if not token or not token.startswith(_TOKEN_PREFIX):
        return None
    try:
        body = token[len(_TOKEN_PREFIX) :]
        encoded, signature = body.rsplit(".", 1)
        expected = hmac.new(
            settings.user_token_secret.encode("utf-8"),
            (_TOKEN_PREFIX + encoded).encode("ascii"),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(signature, expected):
            return None
        decoded = _b64decode(encoded).decode("utf-8")
        user_id, expires_str, _nonce = decoded.split("|", 2)
        if int(expires_str) <= int(time.time()):
            return None
        return user_id
    except Exception:
        return None


def _extract_bearer(authorization: str | None) -> str:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return ""


def get_optional_user(
    authorization: str | None = Header(default=None),
) -> dict[str, Any] | None:
    token = _extract_bearer(authorization)
    if not token or not token.startswith(_TOKEN_PREFIX):
        return None
    user_id = verify_user_token(token)
    if not user_id:
        return None
    return database.get_user(user_id)


def require_user(
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    token = _extract_bearer(authorization)
    user_id = verify_user_token(token)
    if not user_id:
        raise HTTPException(
            status_code=401,
            detail=error_detail("AUTH_REQUIRED", "Sesi akun tidak valid atau kedaluwarsa. Silakan masuk lagi."),
            headers={"WWW-Authenticate": "Bearer"},
        )
    user = database.get_user(user_id)
    if not user:
        raise HTTPException(
            status_code=401,
            detail=error_detail("AUTH_REQUIRED", "Akun tidak ditemukan."),
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


@router.post("/register", status_code=201)
def register(
    payload: RegisterRequest,
    request: Request,
    x_session_id: str | None = Header(default=None, alias="X-Session-ID"),
) -> dict[str, Any]:
    key = client_ip(request)
    auth_limiter.hit(key)
    identifier = payload.identifier.strip()
    if not _IDENTIFIER_RE.match(identifier):
        raise HTTPException(
            status_code=400,
            detail=error_detail(
                "INVALID_IDENTIFIER",
                "Gunakan username (huruf/angka/titik) atau alamat email yang valid.",
            ),
        )
    user = database.create_user(identifier, payload.password, payload.display_name)
    if not user:
        raise HTTPException(
            status_code=409,
            detail=error_detail("ACCOUNT_EXISTS", "Akun dengan email/username ini sudah terdaftar."),
        )
    attached = database.attach_session_jobs_to_user(x_session_id, user["id"])
    token_data = issue_user_token(user["id"])
    user["saved_jobs_count"] = attached
    return {
        "user": user,
        "attached_jobs": attached,
        **token_data,
    }


@router.post("/login")
def login(
    payload: LoginRequest,
    request: Request,
    x_session_id: str | None = Header(default=None, alias="X-Session-ID"),
) -> dict[str, Any]:
    key = client_ip(request)
    auth_limiter.check(key)
    user = database.authenticate_user(payload.identifier, payload.password)
    if not user:
        auth_limiter.record(key)
        raise HTTPException(
            status_code=401,
            detail=error_detail("INVALID_CREDENTIALS", "Email/username atau kata sandi salah."),
        )
    auth_limiter.clear(key)
    attached = database.attach_session_jobs_to_user(x_session_id, user["id"])
    full_user = database.get_user(user["id"]) or user
    token_data = issue_user_token(user["id"])
    return {
        "user": full_user,
        "attached_jobs": attached,
        **token_data,
    }


@router.get("/me")
def me(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return {"user": user}


@router.delete("/account")
def delete_account(
    user: dict[str, Any] = Depends(require_user),
    x_session_id: str | None = Header(default=None, alias="X-Session-ID"),
) -> dict[str, Any]:
    return database.delete_user_account(user["id"], session_id=x_session_id)
