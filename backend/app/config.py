"""Application configuration.

All settings are read from environment variables so the same image can run in
development, tests and production.  Defaults are deliberately safe for local
use, but ``ADMIN_PASSWORD`` *must* be changed before a public deployment.
"""
from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent          # backend/ (local) or /app (Docker)
# In the repository layout the ML artifacts live at ../ml/artifacts.  In the
# backend Docker image the code is copied to /app and artifacts are mounted at
# /app/ml/artifacts, so prefer the local-to-code directory when it exists.
REPO_ROOT = BASE_DIR if (BASE_DIR / "ml").exists() else BASE_DIR.parent
DEFAULT_ARTIFACTS_DIR = REPO_ROOT / "ml" / "artifacts"

# Local development convenience: read the repository `.env` without overriding
# real process/container environment variables.  Docker Compose passes values
# explicitly, so `override=False` keeps container config authoritative.
try:  # python-dotenv is an explicit backend dependency
    from dotenv import load_dotenv

    load_dotenv(REPO_ROOT / ".env", override=False)
except Exception:  # pragma: no cover - optional during minimal tooling
    pass


def _env_str(name: str, default: str = "") -> str:
    value = os.getenv(name, default)
    return value.strip() if value else value


def _env_int(name: str, default: int, minimum: int = 0) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    return max(minimum, value)


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _env_path(name: str, default: Path) -> Path:
    raw = os.getenv(name, "").strip()
    return Path(raw) if raw else default


@dataclass(frozen=True)
class Settings:
    app_name: str = "SaringRiset AI"
    version: str = "1.0.0"
    app_env: str = field(default_factory=lambda: _env_str("APP_ENV", "development"))

    # Persistence ----------------------------------------------------------
    database_path: Path = field(
        default_factory=lambda: _env_path("DATABASE_PATH", BASE_DIR / "data" / "saringriset.db")
    )

    # Authentication -------------------------------------------------------
    admin_password: str = field(
        default_factory=lambda: _env_str("ADMIN_PASSWORD", "admin123")
    )
    admin_token_secret: str = field(
        default_factory=lambda: _env_str(
            "ADMIN_TOKEN_SECRET", _env_str("SECRET_KEY", "dev-only-insecure-secret")
        )
    )
    admin_token_ttl_seconds: int = field(
        default_factory=lambda: _env_int("ADMIN_TOKEN_TTL_SECONDS", 8 * 60 * 60, 60)
    )
    user_token_secret: str = field(
        default_factory=lambda: _env_str(
            "USER_TOKEN_SECRET",
            _env_str("ADMIN_TOKEN_SECRET", _env_str("SECRET_KEY", "dev-only-insecure-secret")),
        )
    )
    user_token_ttl_seconds: int = field(
        default_factory=lambda: _env_int("USER_TOKEN_TTL_SECONDS", 7 * 24 * 60 * 60, 300)
    )
    session_hash_salt: str = field(
        default_factory=lambda: _env_str("SESSION_HASH_SALT", "dev-only-session-salt")
    )
    admin_default_password: bool = field(
        default_factory=lambda: (
            _env_str("ADMIN_PASSWORD", "admin123") == "admin123"
            or _env_str("ADMIN_PASSWORD", "admin123").startswith("change-me")
        )
    )

    # Commercial flow (feature-flagged; default false for BINUS grading build)
    paywall_enabled: bool = field(
        default_factory=lambda: _env_bool("PAYWALL_ENABLED", False)
    )
    wa_number: str = field(default_factory=lambda: _env_str("WA_NUMBER", "6281234567890"))
    qris_image_url: str = field(
        default_factory=lambda: _env_str("QRIS_IMAGE_URL", "/qris-placeholder.svg")
    )
    pack_price_idr: int = field(default_factory=lambda: _env_int("PACK_PRICE_IDR", 15_000, 0))
    pack_credits: int = field(default_factory=lambda: _env_int("PACK_CREDITS", 10, 1))
    free_pdf_limit: int = field(default_factory=lambda: _env_int("FREE_PDF_LIMIT", 2, 0))

    # Uploads --------------------------------------------------------------
    max_pdf_mb: int = field(default_factory=lambda: _env_int("MAX_PDF_MB", 15, 1))
    max_batch_files: int = field(default_factory=lambda: _env_int("MAX_BATCH_FILES", 10, 1))
    max_pages: int = field(default_factory=lambda: _env_int("MAX_PAGES", 80, 1))
    top_sentences_per_role: int = field(
        default_factory=lambda: _env_int("TOP_SENTENCES_PER_ROLE", 2, 1)
    )
    data_ttl_hours: int = field(default_factory=lambda: _env_int("DATA_TTL_HOURS", 24, 1))

    # Inference ------------------------------------------------------------
    inference_tier: str = field(
        default_factory=lambda: _env_str("INFERENCE_TIER", "auto").lower()
    )
    artifacts_dir: Path = field(
        default_factory=lambda: _env_path("ARTIFACTS_DIR", DEFAULT_ARTIFACTS_DIR)
    )
    scibert_onnx_path: Path | None = field(
        default_factory=lambda: _env_path("SCIBERT_ONNX_PATH", DEFAULT_ARTIFACTS_DIR / "scibert_int8.onnx")
        if os.getenv("SCIBERT_ONNX_PATH") or (DEFAULT_ARTIFACTS_DIR / "scibert_int8.onnx").exists()
        else None
    )
    tfidf_svm_path: Path | None = field(
        default_factory=lambda: (
            _env_path("TFIDF_SVM_PATH", DEFAULT_ARTIFACTS_DIR / "tfidf_svm_pubmed.joblib")
            if os.getenv("TFIDF_SVM_PATH") or (DEFAULT_ARTIFACTS_DIR / "tfidf_svm_pubmed.joblib").exists()
            else (
                DEFAULT_ARTIFACTS_DIR / "tfidf_svm.joblib"
                if (DEFAULT_ARTIFACTS_DIR / "tfidf_svm.joblib").exists()
                else None
            )
        )
    )
    tfidf_svm_id_path: Path | None = field(
        default_factory=lambda: _env_path("TFIDF_SVM_ID_PATH", DEFAULT_ARTIFACTS_DIR / "tfidf_svm_id.joblib")
        if os.getenv("TFIDF_SVM_ID_PATH") or (DEFAULT_ARTIFACTS_DIR / "tfidf_svm_id.joblib").exists()
        else None
    )
    tfidf_svm_csabstruct_path: Path | None = field(
        default_factory=lambda: _env_path(
            "TFIDF_SVM_CSABSTRUCT_PATH", DEFAULT_ARTIFACTS_DIR / "tfidf_svm_csabstruct.joblib"
        )
        if os.getenv("TFIDF_SVM_CSABSTRUCT_PATH")
        or (DEFAULT_ARTIFACTS_DIR / "tfidf_svm_csabstruct.joblib").exists()
        else None
    )
    tfidf_rf_path: Path | None = field(
        default_factory=lambda: _env_path("TFIDF_RF_PATH", DEFAULT_ARTIFACTS_DIR / "tfidf_rf.joblib")
        if os.getenv("TFIDF_RF_PATH") or (DEFAULT_ARTIFACTS_DIR / "tfidf_rf.joblib").exists()
        else None
    )
    metrics_json_path: Path = field(
        default_factory=lambda: _env_path("METRICS_JSON_PATH", DEFAULT_ARTIFACTS_DIR / "metrics.json")
    )

    # HTTP & Security -------------------------------------------------------
    cors_origins: tuple[str, ...] = field(default_factory=lambda: tuple(
        dict.fromkeys(
            [
                origin.strip()
                for origin in _env_str(
                    "CORS_ORIGINS",
                    "http://localhost:5173,http://localhost:8080,http://localhost:4173,https://saringriset-ai.vercel.app",
                ).split(",")
                if origin.strip()
            ]
            + ["https://saringriset-ai.sclassbinus.com"]
        )
    ))
    cors_origin_regex: str = field(
        default_factory=lambda: _env_str(
            "CORS_ORIGIN_REGEX",
            r"^https://saringriset-ai\.(sclassbinus\.com|vercel\.app)$",
        )
    )
    enable_api_docs: bool = field(
        default_factory=lambda: _env_bool(
            "ENABLE_API_DOCS",
            _env_str("APP_ENV", "development").lower() not in {"production", "prod"},
        )
    )
    trusted_proxy_hops: int = field(default_factory=lambda: _env_int("TRUSTED_PROXY_HOPS", 1, 0))
    analyze_rate_limit: int = field(
        default_factory=lambda: _env_int("ANALYZE_RATE_LIMIT_PER_10MIN", 60, 0)
    )
    redeem_rate_limit: int = field(
        default_factory=lambda: _env_int("REDEEM_RATE_LIMIT_PER_5MIN", 15, 0)
    )
    max_export_papers: int = 25

    # Derived ---------------------------------------------------------------
    @property
    def max_pdf_bytes(self) -> int:
        return self.max_pdf_mb * 1024 * 1024

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() in {"production", "prod"}

    def public_config(self) -> dict:
        """Configuration that is safe to expose to the browser."""
        return {
            "app_name": self.app_name,
            "version": self.version,
            "paywall_enabled": self.paywall_enabled,
            "wa_number": self.wa_number,
            "qris_image_url": self.qris_image_url,
            "pack_price_idr": self.pack_price_idr,
            "pack_credits": self.pack_credits,
            "free_pdf_limit": self.free_pdf_limit,
            "max_pdf_mb": self.max_pdf_mb,
            "max_batch_files": self.max_batch_files,
        }

    def warnings(self) -> list[str]:
        warnings: list[str] = []
        if self.admin_default_password:
            warnings.append("ADMIN_PASSWORD is still the default value")
        weak_markers = ("dev-only", "insecure", "change-me")
        if (
            len(self.admin_token_secret) < 24
            or any(marker in self.admin_token_secret for marker in weak_markers)
        ):
            warnings.append("ADMIN_TOKEN_SECRET/SECRET_KEY is weak")
        if any(marker in self.session_hash_salt for marker in weak_markers):
            warnings.append("SESSION_HASH_SALT is still the default value")
        return warnings


settings = Settings()

# Some deployments mount artefacts read-only; make the resolver tolerant.
def resolve_artifacts_dir() -> Path:
    return settings.artifacts_dir


def random_session_salt() -> str:  # pragma: no cover - helper for docs/scripts
    return secrets.token_hex(16)
