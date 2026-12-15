"""Bounded in-memory sliding-window rate limiters and safe client-IP resolution.

Designed for single-instance FastAPI deployments behind one trusted reverse
proxy (Railway edge or Docker Nginx).  Key cardinality is bounded so attackers
sending spoofed or rotating headers cannot exhaust server memory.
"""
from __future__ import annotations

import threading
import time
from collections import OrderedDict, deque

from fastapi import HTTPException, Request

from .config import settings
from .deps import error_detail


def client_ip(request: Request) -> str:
    """Resolve client IP resistant to leftmost X-Forwarded-For spoofing.

    When behind ``trusted_proxy_hops`` trusted reverse proxies (e.g. Railway or
    Nginx appends the real peer IP to the right end of ``X-Forwarded-For``),
    select the hop appended by our proxy rather than the client-controlled
    leftmost value.
    """
    hops = settings.trusted_proxy_hops
    if hops > 0:
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            parts = [part.strip() for part in forwarded.split(",") if part.strip()]
            if parts:
                index = max(0, len(parts) - hops)
                return parts[index][:64]
        real_ip = request.headers.get("x-real-ip", "").strip()
        if real_ip:
            return real_ip[:64]
    return (request.client.host if request.client else "unknown")[:64]


class SlidingWindowLimiter:
    """Thread-safe, memory-bounded sliding-window counter."""

    def __init__(
        self,
        *,
        max_events: int,
        window_seconds: int,
        error_code: str,
        error_message: str,
        max_keys: int = 10_000,
    ) -> None:
        self.max_events = max_events
        self.window_seconds = window_seconds
        self.error_code = error_code
        self.error_message = error_message
        self.max_keys = max_keys
        self._lock = threading.Lock()
        self._buckets: OrderedDict[str, deque[float]] = OrderedDict()

    def _prune(self, key: str, now: float) -> deque[float] | None:
        bucket = self._buckets.get(key)
        if bucket is None:
            return None
        cutoff = now - self.window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if not bucket:
            self._buckets.pop(key, None)
            return None
        self._buckets.move_to_end(key)
        return bucket

    def _ensure_bucket(self, key: str, now: float) -> deque[float]:
        bucket = self._prune(key, now)
        if bucket is not None:
            return bucket
        if len(self._buckets) >= self.max_keys:
            # Evict oldest least-recently-used key to bound memory strictly.
            self._buckets.popitem(last=False)
        bucket = deque()
        self._buckets[key] = bucket
        return bucket

    def check(self, key: str, *, limit: int | None = None) -> None:
        """Raise HTTP 429 if ``key`` has already reached the limit."""
        cap = self.max_events if limit is None else limit
        if cap <= 0:
            return
        now = time.monotonic()
        with self._lock:
            bucket = self._prune(key, now)
            if bucket and len(bucket) >= cap:
                retry_after = max(1, int(self.window_seconds - (now - bucket[0])))
                raise HTTPException(
                    status_code=429,
                    detail=error_detail(self.error_code, self.error_message),
                    headers={"Retry-After": str(retry_after)},
                )

    def record(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            bucket = self._ensure_bucket(key, now)
            bucket.append(now)

    def hit(self, key: str, *, limit: int | None = None) -> None:
        """Atomically check and consume one slot for ``key``."""
        cap = self.max_events if limit is None else limit
        if cap <= 0:
            return
        now = time.monotonic()
        with self._lock:
            bucket = self._ensure_bucket(key, now)
            if len(bucket) >= cap:
                retry_after = max(1, int(self.window_seconds - (now - bucket[0])))
                raise HTTPException(
                    status_code=429,
                    detail=error_detail(self.error_code, self.error_message),
                    headers={"Retry-After": str(retry_after)},
                )
            bucket.append(now)

    def clear(self, key: str) -> None:
        with self._lock:
            self._buckets.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


admin_auth_limiter = SlidingWindowLimiter(
    max_events=8,
    window_seconds=300,
    error_code="ADMIN_RATE_LIMIT",
    error_message="Terlalu banyak percobaan autentikasi admin. Coba lagi dalam beberapa menit.",
)

redeem_limiter = SlidingWindowLimiter(
    max_events=15,
    window_seconds=300,
    error_code="REDEEM_RATE_LIMIT",
    error_message="Terlalu banyak percobaan kode akses. Coba lagi dalam beberapa menit.",
)

analyze_limiter = SlidingWindowLimiter(
    max_events=60,
    window_seconds=600,
    error_code="ANALYZE_RATE_LIMIT",
    error_message="Terlalu banyak permintaan analisis dari jaringan ini. Tunggu beberapa menit lalu coba lagi.",
)

auth_limiter = SlidingWindowLimiter(
    max_events=15,
    window_seconds=300,
    error_code="AUTH_RATE_LIMIT",
    error_message="Terlalu banyak percobaan login atau pendaftaran. Coba lagi dalam beberapa menit.",
)


def reset_all_limiters() -> None:
    """Reset all in-memory rate limiters (intended for automated tests)."""
    admin_auth_limiter.reset()
    redeem_limiter.reset()
    analyze_limiter.reset()
    auth_limiter.reset()
