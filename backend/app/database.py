"""SQLite persistence layer.

The database intentionally uses the standard library ``sqlite3`` module: the
deployment target is a single-container demo/production instance, and keeping
the dependency surface small makes the zero-hallucination audit trail easier to
verify.  Writes are short and wrapped in ``BEGIN IMMEDIATE`` transactions so
credit consumption and code redemption are atomic even with multiple workers.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

from .config import settings

_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    identifier    TEXT NOT NULL UNIQUE,
    display_name  TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    last_login_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    id            TEXT PRIMARY KEY,
    created_at    TEXT NOT NULL,
    last_seen_at  TEXT NOT NULL,
    free_used     INTEGER NOT NULL DEFAULT 0,
    paid_credits  INTEGER NOT NULL DEFAULT 0,
    consent_at    TEXT
);

CREATE TABLE IF NOT EXISTS deleted_sessions (
    session_hash  TEXT PRIMARY KEY,
    free_used     INTEGER NOT NULL,
    deleted_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS access_codes (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    code_hash     TEXT NOT NULL UNIQUE,
    code_preview  TEXT NOT NULL,
    credits       INTEGER NOT NULL,
    price_idr     INTEGER NOT NULL,
    note          TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL,
    redeemed_at   TEXT,
    redeemed_by   TEXT
);

CREATE TABLE IF NOT EXISTS jobs (
    id            TEXT PRIMARY KEY,
    session_id    TEXT NOT NULL,
    user_id       TEXT,
    created_at    TEXT NOT NULL,
    status        TEXT NOT NULL,
    paper_count   INTEGER NOT NULL DEFAULT 0,
    result_json   TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS usage_logs (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    event         TEXT NOT NULL,
    session_hash  TEXT NOT NULL,
    job_id        TEXT,
    meta_json     TEXT NOT NULL DEFAULT '{}',
    created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_session ON jobs(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_codes_redeemed ON access_codes(redeemed_at);
"""

_init_lock = threading.Lock()
_initialised_paths: set[str] = set()


def utcnow() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def session_fingerprint(session_id: str) -> str:
    """Pseudonymous, salted hash used in analytics and tombstones."""
    return hashlib.sha256(
        f"saringriset:{settings.session_hash_salt}:{session_id}".encode("utf-8")
    ).hexdigest()[:32]


def hash_code(code: str) -> str:
    return hashlib.sha256(code.strip().upper().encode("utf-8")).hexdigest()


def _db_path(path: Path | None = None) -> Path:
    return path or settings.database_path


@contextmanager
def get_conn(path: Path | None = None) -> Iterator[sqlite3.Connection]:
    db_path = _db_path(path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=15, isolation_level=None)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("PRAGMA synchronous = NORMAL")
        conn.execute("PRAGMA busy_timeout = 15000")
        yield conn
    finally:
        conn.close()


def init_db(path: Path | None = None) -> None:
    db_path = _db_path(path)
    key = str(db_path)
    with _init_lock:
        if key in _initialised_paths and db_path.exists():
            return
        with get_conn(db_path) as conn:
            conn.executescript(_SCHEMA)
            # Backwards-compatible migration for existing SQLite volumes (e.g. Railway).
            cols = {row["name"] for row in conn.execute("PRAGMA table_info(jobs)").fetchall()}
            if "user_id" not in cols:
                conn.execute("ALTER TABLE jobs ADD COLUMN user_id TEXT")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_jobs_user ON jobs(user_id, created_at DESC)")
        _initialised_paths.add(key)


# ---------------------------------------------------------------------------
# Lightweight User Accounts (SQLite scrypt, zero external SMTP/OAuth deps)
# ---------------------------------------------------------------------------
def _normalize_identifier(identifier: str) -> str:
    return identifier.strip().lower()


def _hash_password(password: str, salt: bytes | None = None) -> str:
    salt_bytes = salt or secrets.token_bytes(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt_bytes, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt${salt_bytes.hex()}${derived.hex()}"


def _verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_hex, hash_hex = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
        actual = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def _user_public(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "identifier": row["identifier"],
        "display_name": row["display_name"] or row["identifier"].split("@")[0],
        "created_at": row["created_at"],
        "last_login_at": row["last_login_at"],
    }


def create_user(identifier: str, password: str, display_name: str = "") -> dict[str, Any] | None:
    """Create a user account. Returns ``None`` if identifier already exists."""
    init_db()
    norm = _normalize_identifier(identifier)
    name = display_name.strip()[:80] or norm.split("@")[0][:80]
    user_id = str(uuid.uuid4())
    now = utcnow()
    pw_hash = _hash_password(password)
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        try:
            existing = conn.execute("SELECT id FROM users WHERE identifier = ?", (norm,)).fetchone()
            if existing:
                conn.execute("ROLLBACK")
                return None
            conn.execute(
                "INSERT INTO users (id, identifier, display_name, password_hash, created_at, last_login_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (user_id, norm, name, pw_hash, now, now),
            )
            conn.execute("COMMIT")
            return {
                "id": user_id,
                "identifier": norm,
                "display_name": name,
                "created_at": now,
                "last_login_at": now,
            }
        except sqlite3.IntegrityError:
            conn.execute("ROLLBACK")
            return None
        except Exception:
            conn.execute("ROLLBACK")
            raise


def authenticate_user(identifier: str, password: str) -> dict[str, Any] | None:
    init_db()
    norm = _normalize_identifier(identifier)
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE identifier = ?", (norm,)).fetchone()
        if not row or not _verify_password(password, row["password_hash"]):
            return None
        now = utcnow()
        conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now, row["id"]))
        payload = dict(row)
        payload["last_login_at"] = now
        return _user_public(payload)


def get_user(user_id: str) -> dict[str, Any] | None:
    init_db()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row:
            return None
        jobs_count = conn.execute("SELECT COUNT(*) FROM jobs WHERE user_id = ?", (user_id,)).fetchone()[0]
        user = _user_public(dict(row))
        user["saved_jobs_count"] = int(jobs_count)
        return user


def attach_session_jobs_to_user(session_id: str | None, user_id: str) -> int:
    """Attach anonymous jobs from the caller's browser session to their account."""
    if not session_id:
        return 0
    init_db()
    with get_conn() as conn:
        cursor = conn.execute(
            "UPDATE jobs SET user_id = ? WHERE session_id = ? AND user_id IS NULL",
            (user_id, session_id),
        )
        return int(cursor.rowcount or 0)


def delete_user_account(user_id: str, session_id: str | None = None) -> dict[str, Any]:
    """UU PDP No. 27/2022 right-to-erasure for a registered account + saved jobs."""
    init_db()
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        try:
            jobs_deleted = conn.execute(
                "SELECT COUNT(*) FROM jobs WHERE user_id = ?", (user_id,)
            ).fetchone()[0]
            conn.execute("DELETE FROM jobs WHERE user_id = ?", (user_id,))
            user_deleted = conn.execute("DELETE FROM users WHERE id = ?", (user_id,)).rowcount
            logs_deleted = 0
            if session_id:
                fingerprint = session_fingerprint(session_id)
                logs_deleted = conn.execute(
                    "SELECT COUNT(*) FROM usage_logs WHERE session_hash = ?", (fingerprint,)
                ).fetchone()[0]
                conn.execute("DELETE FROM usage_logs WHERE session_hash = ?", (fingerprint,))
                conn.execute("DELETE FROM jobs WHERE session_id = ?", (session_id,))
            conn.execute("COMMIT")
            return {
                "deleted": True,
                "account_deleted": bool(user_deleted),
                "jobs_deleted": int(jobs_deleted),
                "usage_logs_deleted": int(logs_deleted),
                "message": "Akun dan seluruh matriks tersimpan telah dihapus permanen.",
            }
        except Exception:
            conn.execute("ROLLBACK")
            raise


# ---------------------------------------------------------------------------
# Sessions & credits
# ---------------------------------------------------------------------------
def ensure_session(session_id: str, consent: bool = False) -> dict[str, Any]:
    init_db()
    now = utcnow()
    fingerprint = session_fingerprint(session_id)
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        try:
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            if row:
                conn.execute(
                    "UPDATE sessions SET last_seen_at = ?, consent_at = COALESCE(consent_at, ?) "
                    "WHERE id = ?",
                    (now, now if consent else None, session_id),
                )
                conn.execute("COMMIT")
                return _balance_payload(dict(row))
            tombstone = conn.execute(
                "SELECT free_used FROM deleted_sessions WHERE session_hash = ?", (fingerprint,)
            ).fetchone()
            # A privacy deletion must not become a free-credit reset.  The
            # tombstone stores only a salted hash and the number already used.
            free_used = min(tombstone["free_used"], settings.free_pdf_limit) if tombstone else 0
            conn.execute(
                "INSERT INTO sessions (id, created_at, last_seen_at, free_used, paid_credits, consent_at) "
                "VALUES (?, ?, ?, ?, 0, ?)",
                (session_id, now, now, free_used, now if consent else None),
            )
            conn.execute("COMMIT")
            return {
                "session_id": session_id,
                "free_used": free_used,
                "paid_credits": 0,
                **balance_fields(free_used, 0),
            }
        except Exception:
            conn.execute("ROLLBACK")
            raise


def balance_fields(free_used: int, paid_credits: int) -> dict[str, Any]:
    free_remaining = max(0, settings.free_pdf_limit - free_used)
    return {
        "free_remaining": free_remaining,
        "free_limit": settings.free_pdf_limit,
        "paid_credits": max(0, paid_credits),
        "total_remaining": free_remaining + max(0, paid_credits),
    }


def _balance_payload(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "session_id": row["id"],
        "free_used": row["free_used"],
        "paid_credits": row["paid_credits"],
        **balance_fields(row["free_used"], row["paid_credits"]),
    }


def get_balance(session_id: str) -> dict[str, Any]:
    init_db()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if not row:
            return ensure_session(session_id)
        return _balance_payload(dict(row))


def consume_credit(session_id: str) -> dict[str, Any] | None:
    """Atomically spend one credit (free first, then paid).

    Returns the new balance, or ``None`` when the session has no credits left.
    """
    init_db()
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        try:
            row = conn.execute(
                "SELECT free_used, paid_credits FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()
            if not row:
                conn.execute("ROLLBACK")
                return None
            free_used, paid = row["free_used"], row["paid_credits"]
            if free_used < settings.free_pdf_limit:
                free_used += 1
            elif paid > 0:
                paid -= 1
            else:
                conn.execute("ROLLBACK")
                return None
            conn.execute(
                "UPDATE sessions SET free_used = ?, paid_credits = ?, last_seen_at = ? WHERE id = ?",
                (free_used, paid, utcnow(), session_id),
            )
            conn.execute("COMMIT")
            return balance_fields(free_used, paid) | {"session_id": session_id, "free_used": free_used, "paid_credits": paid}
        except Exception:
            conn.execute("ROLLBACK")
            raise


def add_credits(session_id: str, credits: int) -> dict[str, Any]:
    init_db()
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        try:
            conn.execute(
                "UPDATE sessions SET paid_credits = paid_credits + ?, last_seen_at = ? WHERE id = ?",
                (credits, utcnow(), session_id),
            )
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            conn.execute("COMMIT")
            if not row:
                raise LookupError("session not found")
            return _balance_payload(dict(row))
        except Exception:
            conn.execute("ROLLBACK")
            raise


# ---------------------------------------------------------------------------
# Access codes
# ---------------------------------------------------------------------------
_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no I/O/0/1


def _generate_code() -> str:
    groups = ["".join(secrets.choice(_CODE_ALPHABET) for _ in range(4)) for _ in range(2)]
    return f"SR-{groups[0]}-{groups[1]}"


def _preview(code: str) -> str:
    parts = code.split("-")
    return f"{parts[0]}-{parts[1]}-••••"


def create_access_codes(
    count: int,
    credits: int | None = None,
    note: str = "",
    price_idr: int | None = None,
) -> list[dict[str, Any]]:
    init_db()
    credits = credits or settings.pack_credits
    price_idr = settings.pack_price_idr if price_idr is None else price_idr
    created: list[dict[str, Any]] = []
    now = utcnow()
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        try:
            for _ in range(count):
                for _attempt in range(10):
                    code = _generate_code()
                    try:
                        cursor = conn.execute(
                            "INSERT INTO access_codes "
                            "(code_hash, code_preview, credits, price_idr, note, created_at) "
                            "VALUES (?, ?, ?, ?, ?, ?)",
                            (hash_code(code), _preview(code), credits, price_idr, note.strip()[:200], now),
                        )
                        created.append(
                            {
                                "id": cursor.lastrowid,
                                "code": code,
                                "preview": _preview(code),
                                "credits": credits,
                                "price_idr": price_idr,
                                "note": note.strip()[:200],
                                "created_at": now,
                            }
                        )
                        break
                    except sqlite3.IntegrityError:
                        continue
                else:  # pragma: no cover - astronomically unlikely
                    raise RuntimeError("could not allocate a unique access code")
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise
    return created


def redeem_access_code(session_id: str, code: str) -> dict[str, Any]:
    """Redeem a single-use code and add its credits to ``session_id``.

    Returns ``{"status": "ok"|"invalid"|"used", "balance": ...}``.
    """
    init_db()
    normalized = code.strip().upper()
    fingerprint = session_fingerprint(session_id)
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        try:
            row = conn.execute(
                "SELECT * FROM access_codes WHERE code_hash = ?", (hash_code(normalized),)
            ).fetchone()
            if not row:
                conn.execute("ROLLBACK")
                return {"status": "invalid"}
            if row["redeemed_at"]:
                conn.execute("ROLLBACK")
                return {"status": "used"}
            now = utcnow()
            conn.execute(
                "UPDATE access_codes SET redeemed_at = ?, redeemed_by = ? WHERE id = ? AND redeemed_at IS NULL",
                (now, fingerprint, row["id"]),
            )
            conn.execute(
                "UPDATE sessions SET paid_credits = paid_credits + ?, last_seen_at = ? WHERE id = ?",
                (row["credits"], now, session_id),
            )
            session = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            conn.execute("COMMIT")
            balance = _balance_payload(dict(session))
            balance["credits_added"] = row["credits"]
            return {"status": "ok", "balance": balance, "code_preview": row["code_preview"]}
        except Exception:
            conn.execute("ROLLBACK")
            raise


def list_access_codes(limit: int = 100, offset: int = 0) -> list[dict[str, Any]]:
    init_db()
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, code_preview, credits, price_idr, note, created_at, redeemed_at "
            "FROM access_codes ORDER BY id DESC LIMIT ? OFFSET ?",
            (limit, offset),
        ).fetchall()
    return [
        {
            **dict(row),
            "status": "redeemed" if row["redeemed_at"] else "unused",
        }
        for row in rows
    ]


# ---------------------------------------------------------------------------
# Jobs
# ---------------------------------------------------------------------------
def purge_expired_jobs(max_age_hours: int | None = None) -> int:
    """Enforce the 24h retention TTL for anonymous uploaded-paper results."""
    init_db()
    hours = settings.data_ttl_hours if max_age_hours is None else max_age_hours
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=hours)).replace(microsecond=0).isoformat()
    with get_conn() as conn:
        cursor = conn.execute("DELETE FROM jobs WHERE user_id IS NULL AND created_at < ?", (cutoff,))
        return int(cursor.rowcount or 0)


def save_job(
    job_id: str,
    session_id: str,
    result: dict[str, Any],
    status: str = "completed",
    user_id: str | None = None,
) -> None:
    init_db()
    with get_conn() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO jobs (id, session_id, user_id, created_at, status, paper_count, result_json) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                job_id,
                session_id,
                user_id,
                utcnow(),
                status,
                len(result.get("papers", [])),
                json.dumps(result, ensure_ascii=False),
            ),
        )


def get_job(session_id: str, job_id: str, user_id: str | None = None) -> dict[str, Any] | None:
    init_db()
    purge_expired_jobs()
    with get_conn() as conn:
        if user_id:
            row = conn.execute(
                "SELECT * FROM jobs WHERE id = ? AND (user_id = ? OR session_id = ?)",
                (job_id, user_id, session_id),
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT * FROM jobs WHERE id = ? AND session_id = ?", (job_id, session_id)
            ).fetchone()
    if not row:
        return None
    return {
        "id": row["id"],
        "created_at": row["created_at"],
        "status": row["status"],
        "paper_count": row["paper_count"],
        "user_id": row["user_id"],
        "result": json.loads(row["result_json"]),
    }


def list_jobs(session_id: str, limit: int = 25, user_id: str | None = None) -> list[dict[str, Any]]:
    init_db()
    purge_expired_jobs()
    with get_conn() as conn:
        if user_id:
            rows = conn.execute(
                "SELECT id, created_at, status, paper_count, result_json FROM jobs "
                "WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
                (user_id, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, created_at, status, paper_count, result_json FROM jobs "
                "WHERE session_id = ? ORDER BY created_at DESC LIMIT ?",
                (session_id, limit),
            ).fetchall()
    items: list[dict[str, Any]] = []
    for row in rows:
        title_preview = ""
        model_used = ""
        languages: list[str] = []
        try:
            parsed = json.loads(row["result_json"])
            papers = parsed.get("papers") or []
            if papers:
                title_preview = str(papers[0].get("title") or papers[0].get("filename") or "")[:120]
                model_used = str(papers[0].get("engine") or "")
                languages = sorted({str(p.get("language") or "en") for p in papers})
        except Exception:
            pass
        items.append(
            {
                "id": row["id"],
                "created_at": row["created_at"],
                "status": row["status"],
                "paper_count": row["paper_count"],
                "title_preview": title_preview,
                "model_used": model_used,
                "languages": languages,
            }
        )
    return items


def delete_job(job_id: str, session_id: str, user_id: str | None = None) -> bool:
    init_db()
    with get_conn() as conn:
        if user_id:
            cursor = conn.execute(
                "DELETE FROM jobs WHERE id = ? AND (user_id = ? OR session_id = ?)",
                (job_id, user_id, session_id),
            )
        else:
            cursor = conn.execute(
                "DELETE FROM jobs WHERE id = ? AND session_id = ?",
                (job_id, session_id),
            )
        return bool(cursor.rowcount)


# ---------------------------------------------------------------------------
# Usage logs / admin analytics
# ---------------------------------------------------------------------------
def record_event(
    event: str,
    session_id: str,
    job_id: str | None = None,
    meta: dict[str, Any] | None = None,
) -> None:
    """Store an anonymised analytics event (never filenames or PDF text)."""
    init_db()
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO usage_logs (event, session_hash, job_id, meta_json, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (
                event,
                session_fingerprint(session_id),
                job_id,
                json.dumps(meta or {}, ensure_ascii=False),
                utcnow(),
            ),
        )


def admin_stats(days: int = 14) -> dict[str, Any]:
    init_db()
    with get_conn() as conn:
        codes = conn.execute(
            "SELECT COUNT(*) AS generated, "
            "COALESCE(SUM(CASE WHEN redeemed_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS redeemed, "
            "COALESCE(SUM(CASE WHEN redeemed_at IS NOT NULL THEN price_idr ELSE 0 END), 0) AS revenue_idr, "
            "COALESCE(SUM(CASE WHEN redeemed_at IS NOT NULL THEN credits ELSE 0 END), 0) AS credits_redeemed "
            "FROM access_codes"
        ).fetchone()
        jobs = conn.execute(
            "SELECT COUNT(*) AS jobs, COALESCE(SUM(paper_count), 0) AS papers FROM jobs"
        ).fetchone()
        sessions = conn.execute(
            "SELECT COUNT(DISTINCT session_hash) AS sessions FROM usage_logs"
        ).fetchone()
        events = conn.execute(
            "SELECT event, COUNT(*) AS count FROM usage_logs GROUP BY event ORDER BY count DESC"
        ).fetchall()
        daily = conn.execute(
            "SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS jobs, "
            "COALESCE(SUM(paper_count), 0) AS papers FROM jobs "
            "WHERE created_at >= ? GROUP BY day ORDER BY day ASC",
            ((datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d"),),
        ).fetchall()
        recent = conn.execute(
            "SELECT id, created_at, status, paper_count FROM jobs ORDER BY created_at DESC LIMIT 10"
        ).fetchall()
    generated = int(codes["generated"] or 0)
    redeemed = int(codes["redeemed"] or 0)
    return {
        "codes": {
            "generated": generated,
            "redeemed": redeemed,
            "unused": generated - redeemed,
            "credits_redeemed": int(codes["credits_redeemed"] or 0),
            "revenue_idr": int(codes["revenue_idr"] or 0),
        },
        "usage": {
            "jobs": int(jobs["jobs"] or 0),
            "papers_processed": int(jobs["papers"] or 0),
            "unique_sessions": int(sessions["sessions"] or 0),
            "events": [dict(row) for row in events],
            "daily": [dict(row) for row in daily],
            "recent_jobs": [
                {
                    "id": row["id"][:8] + "…",
                    "created_at": row["created_at"],
                    "status": row["status"],
                    "paper_count": row["paper_count"],
                }
                for row in recent
            ],
        },
        "revenue_proof": revenue_proof(limit=25),
        "generated_at": utcnow(),
    }


def anonymized_logs(limit: int = 10_000) -> list[dict[str, Any]]:
    """Return anonymized usage rows for the admin CSV export (no filenames/text)."""
    init_db()
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT created_at, event, session_hash, COALESCE(job_id, '') AS job_id, meta_json "
            "FROM usage_logs ORDER BY created_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(row) for row in rows]


def revenue_proof(limit: int = 25) -> list[dict[str, Any]]:
    """Redeemed access codes: the auditable revenue table for /admin."""
    init_db()
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT code_preview, credits, price_idr, note, created_at, redeemed_at "
            "FROM access_codes WHERE redeemed_at IS NOT NULL "
            "ORDER BY redeemed_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(row) for row in rows]


def healthcheck() -> bool:
    try:
        init_db()
        with get_conn() as conn:
            conn.execute("SELECT 1").fetchone()
        return True
    except Exception:
        return False


# ---------------------------------------------------------------------------
# Privacy deletion (UU PDP No. 27/2022)
# ---------------------------------------------------------------------------
def delete_session_data(session_id: str) -> dict[str, Any]:
    """Delete every user-content record for a session.

    - uploaded-paper results/jobs are removed;
    - the session row (credits, consent timestamp) is removed;
    - anonymised analytics rows for this session are removed;
    - redeemed codes stay marked as redeemed (so they cannot be reused), but
      the link to the session is cleared;
    - a salted tombstone prevents the deletion from resetting free credits.
    """
    init_db()
    fingerprint = session_fingerprint(session_id)
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        try:
            session = conn.execute(
                "SELECT free_used FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()
            free_used = int(session["free_used"]) if session else 0
            jobs_deleted = conn.execute("SELECT COUNT(*) FROM jobs WHERE session_id = ?", (session_id,)).fetchone()[0]
            logs_deleted = conn.execute(
                "SELECT COUNT(*) FROM usage_logs WHERE session_hash = ?", (fingerprint,)
            ).fetchone()[0]
            conn.execute("DELETE FROM jobs WHERE session_id = ?", (session_id,))
            conn.execute("DELETE FROM usage_logs WHERE session_hash = ?", (fingerprint,))
            conn.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
            conn.execute(
                "UPDATE access_codes SET redeemed_by = NULL WHERE redeemed_by = ?", (fingerprint,)
            )
            conn.execute(
                "INSERT INTO deleted_sessions (session_hash, free_used, deleted_at) VALUES (?, ?, ?) "
                "ON CONFLICT(session_hash) DO UPDATE SET free_used = MAX(free_used, excluded.free_used), "
                "deleted_at = excluded.deleted_at",
                (fingerprint, free_used, utcnow()),
            )
            conn.execute("COMMIT")
            return {
                "deleted": True,
                "jobs_deleted": jobs_deleted,
                "usage_logs_deleted": logs_deleted,
                "session_deleted": bool(session),
                "message": "Semua data Anda telah dihapus dari database SaringRiset AI.",
            }
        except Exception:
            conn.execute("ROLLBACK")
            raise
