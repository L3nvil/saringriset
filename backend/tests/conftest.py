"""Pytest configuration.

Environment variables are set *before* importing the application so the
Settings dataclass and the inference engine pick up the test configuration.
"""
from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

_BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

_TEST_DIR = Path(tempfile.mkdtemp(prefix="saringriset-tests-"))
os.environ.update(
    {
        "APP_ENV": "test",
        "DATABASE_PATH": str(_TEST_DIR / "test.db"),
        "ADMIN_PASSWORD": "test-admin-password",
        "ADMIN_TOKEN_SECRET": "test-token-secret-with-enough-entropy",
        "SESSION_HASH_SALT": "test-session-salt",
        "INFERENCE_TIER": "heuristic",
        "PAYWALL_ENABLED": "true",
        "FREE_PDF_LIMIT": "2",
        "PACK_CREDITS": "10",
        "PACK_PRICE_IDR": "15000",
        "WA_NUMBER": "628111222333",
        "MAX_PDF_MB": "5",
        "MAX_BATCH_FILES": "10",
        "CORS_ORIGINS": "http://localhost:5173",
    }
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.pdf_parser import parse_pdf_bytes  # noqa: E402
from tests.generate_sample_pdf import create_sample_pdf  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="session")
def sample_pdf() -> Path:
    return create_sample_pdf(_TEST_DIR / "sample.pdf")


@pytest.fixture(scope="session")
def sample_pdf_with_references() -> Path:
    return create_sample_pdf(_TEST_DIR / "sample_refs.pdf", with_references=True)


@pytest.fixture(scope="session")
def indonesian_pdf() -> Path:
    return create_sample_pdf(_TEST_DIR / "sample_id.pdf", indonesian=True)


@pytest.fixture(scope="session")
def parsed_sample(sample_pdf: Path):
    return parse_pdf_bytes(sample_pdf.read_bytes(), sample_pdf.name)


def session_headers(session_id: str) -> dict[str, str]:
    return {"X-Session-ID": session_id}


def upload_files(client: TestClient, paths: list[Path], session_id: str, consent: bool = True):
    files = [
        ("files", (path.name, path.read_bytes(), "application/pdf"))
        for path in paths
    ]
    return client.post(
        "/api/analyze",
        headers=session_headers(session_id),
        files=files,
        data={"consent": "true" if consent else "false"},
    )
