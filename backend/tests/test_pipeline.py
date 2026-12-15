"""Unit and integration tests for the zero-hallucination pipeline."""
from __future__ import annotations

import io
import uuid

import numpy as np
from docx import Document
from openpyxl import load_workbook

from app import database
from app.inference import ROLES, HeuristicClassifier, get_engine
from app.pdf_parser import normalize_text, parse_pdf_bytes, split_sentences

from .conftest import session_headers, upload_files


def _new_session() -> str:
    return f"pytest-{uuid.uuid4()}"


# ---------------------------------------------------------------------------
# System
# ---------------------------------------------------------------------------
def test_health_and_public_config(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    payload = health.json()
    assert payload["status"] == "ok"
    assert payload["database"] == "ok"
    assert payload["inference"]["active_tier"] == "heuristic-en-id"

    config = client.get("/api/config").json()
    assert config["free_pdf_limit"] == 2
    assert config["pack_credits"] == 10
    assert config["pack_price_idr"] == 15000


def test_openapi_is_available(client):
    response = client.get("/api/openapi.json")
    assert response.status_code == 200
    paths = response.json()["paths"]
    assert "/api/analyze" in paths
    assert "/api/export/{fmt}" in paths
    assert "/api/admin/codes" in paths


# ---------------------------------------------------------------------------
# Parser
# ---------------------------------------------------------------------------
def test_parser_returns_page_anchored_verbatim_sentences(parsed_sample):
    assert parsed_sample.page_count == 3
    assert parsed_sample.language == "en"
    assert len(parsed_sample.sentences) >= 12
    for sentence in parsed_sample.sentences:
        assert 1 <= sentence.page <= parsed_sample.page_count
        assert sentence.text in parsed_sample.page_text(sentence.page)
        assert len(sentence.text) >= 30
        assert not sentence.text.startswith("Abstract")
    # The front matter/title must not be glued to the abstract.
    assert parsed_sample.sentences[0].text.startswith("Background:")


def test_parser_extracts_title_authors_and_year(parsed_sample):
    assert "Academic Stress" in parsed_sample.title
    assert "Rina Pratama" in parsed_sample.authors
    assert parsed_sample.year == "2025"


def test_reference_section_is_ignored(sample_pdf_with_references):
    parsed = parse_pdf_bytes(sample_pdf_with_references.read_bytes(), "with-refs.pdf")
    assert parsed.page_count == 3
    assert any("referensi" in warning.lower() for warning in parsed.warnings)
    joined = " ".join(sentence.text for sentence in parsed.sentences)
    assert "doi:10.1000" not in joined
    assert "References" not in joined


def test_indonesian_language_detection(indonesian_pdf):
    parsed = parse_pdf_bytes(indonesian_pdf.read_bytes(), indonesian_pdf.name)
    assert parsed.language == "id"
    assert parsed.language_confidence > 0.7
    assert any(sentence.text.startswith("Latar Belakang") for sentence in parsed.sentences)


def test_sentence_splitter_handles_abbreviations_and_decimals():
    page = normalize_text(
        "The trial by Smith et al. (2020) enrolled 1.5 million patients. "
        "We used 0.9% saline and followed participants for 12.5 months. "
        "Results were significant (p < 0.001) in the intervention group. "
        "In conclusion, the intervention was safe."
    )
    sentences = split_sentences(page, page=1, min_chars=10)
    assert len(sentences) == 4
    assert sentences[0].text.startswith("The trial")
    assert all(sentence.text in page for sentence in sentences)


def test_normalisation_is_idempotent_and_dehyphenates():
    raw = "A random-\nized trial  with   multiple spaces.\nNext line here."
    normalised = normalize_text(raw)
    assert "randomized" in normalised
    assert "  " not in normalised
    assert normalize_text(normalised) == normalised


# ---------------------------------------------------------------------------
# Inference
# ---------------------------------------------------------------------------
def test_heuristic_probabilities_are_valid_distributions():
    classifier = HeuristicClassifier()
    sentences = [
        "Previous studies have shown that the burden of disease is increasing.",
        "This study aimed to evaluate the effect of the intervention.",
        "We conducted a randomized controlled trial with 120 participants.",
        "Results showed a significant reduction in symptoms (p < 0.001).",
        "In conclusion, the intervention should be recommended.",
    ]
    probabilities = classifier.predict_proba(sentences, "en")
    assert probabilities.shape == (5, len(ROLES))
    assert np.all(probabilities >= 0)
    assert np.allclose(probabilities.sum(axis=1), 1.0)
    assert probabilities[1].argmax() == ROLES.index("OBJECTIVE")
    assert probabilities[2].argmax() == ROLES.index("METHODS")
    assert probabilities[3].argmax() == ROLES.index("RESULTS")
    assert probabilities[4].argmax() == ROLES.index("CONCLUSIONS")


def test_matrix_cells_are_extractive_and_unique(parsed_sample):
    matrix = get_engine().classify_paper(parsed_sample, top_k=2)
    seen: set[str] = set()
    for role in ROLES:
        assert role in matrix["roles"]
        for cell in matrix["roles"][role]:
            assert cell["text"] in parsed_sample.page_text(cell["page"])
            assert cell["text"] not in seen
            assert 0 <= cell["confidence"] <= 1
            seen.add(cell["text"])
            assert cell["page"] >= 1


def test_structured_features_are_bounded():
    from app.structured_features import N_FEATURES, structured_features

    sentences = [
        "Previous studies have shown an association.",
        "We conducted a randomized trial with 120 participants.",
        "Results showed a significant reduction (p < 0.001).",
        "In conclusion, the intervention should be recommended.",
    ]
    features = structured_features(sentences, paper_ids=["p1", "p1", "p1", "p1"])
    assert features.shape == (4, N_FEATURES)
    assert np.all(features >= 0) and np.all(features <= 1)
    assert features[0, 16] == 1  # first sentence
    assert features[-1, 17] == 1  # last sentence
    assert features[2, 9] == 1  # statistical cue
    # Without paper_ids all sentences form one document (API inference path).
    assert np.allclose(features, structured_features(sentences))


def test_bundled_pubmed_artifact_is_compatible(parsed_sample):
    import pytest

    from app.config import settings

    artifact = settings.artifacts_dir / "tfidf_svm_pubmed.joblib"
    if not artifact.exists():
        pytest.skip("Bundled PubMed artifact not present in this environment")
    from app.inference import SklearnClassifier

    classifier = SklearnClassifier(artifact, language="en")
    probabilities = classifier.predict_proba([sentence.text for sentence in parsed_sample.sentences])
    assert probabilities.shape == (len(parsed_sample.sentences), len(ROLES))
    assert np.all(probabilities >= 0)
    assert np.allclose(probabilities.sum(axis=1), 1.0, atol=1e-6)
    assert classifier.uses_structured_features is True


def test_onnx_scibert_artifact_is_compatible(parsed_sample):
    import pytest

    from app.config import settings

    artifact = settings.artifacts_dir / "scibert_int8.onnx"
    if not artifact.exists():
        pytest.skip("SciBERT INT8 ONNX bundle not present in this environment")
    from app.inference import OnnxSciBertClassifier

    classifier = OnnxSciBertClassifier(artifact)
    probabilities = classifier.predict_proba([sentence.text for sentence in parsed_sample.sentences])
    assert probabilities.shape == (len(parsed_sample.sentences), len(ROLES))
    assert np.all(probabilities >= 0)
    assert np.allclose(probabilities.sum(axis=1), 1.0, atol=1e-6)


def test_indonesian_section_headers_guide_classification(indonesian_pdf):
    parsed = parse_pdf_bytes(indonesian_pdf.read_bytes(), indonesian_pdf.name)
    sections = {sentence.section for sentence in parsed.sentences if sentence.section}
    assert {"METHODS", "RESULTS", "CONCLUSIONS"}.issubset(sections)

    # Cue-sparse Indonesian sentences should still map accurately via section headers.
    classifier = HeuristicClassifier()
    neutral = [
        "Fenomena urbanisasi di pulau Jawa berlangsung cepat selama dua dekade terakhir.",
        "Pengamatan lapangan dilaksanakan di enam kecamatan selama empat bulan.",
        "Angka rata-rata pada kelompok perlakuan mencapai 74,2 poin dibanding 61,0 poin.",
        "Kebijakan tata ruang kota perlu memperhatikan daya dukung lingkungan setempat.",
    ]
    probs = classifier.predict_proba(
        neutral,
        language="id",
        sections=["BACKGROUND", "METHODS", "RESULTS", "CONCLUSIONS"],
    )
    assert probs[0].argmax() == ROLES.index("BACKGROUND")
    assert probs[1].argmax() == ROLES.index("METHODS")
    assert probs[2].argmax() == ROLES.index("RESULTS")
    assert probs[3].argmax() == ROLES.index("CONCLUSIONS")


# ---------------------------------------------------------------------------
# Analyze API
# ---------------------------------------------------------------------------
def test_analyze_requires_consent(client, sample_pdf):
    response = upload_files(client, [sample_pdf], _new_session(), consent=False)
    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "CONSENT_REQUIRED"


def test_analyze_supports_consent_accepted_field(client, sample_pdf):
    session_id = _new_session()
    rejected = client.post(
        "/api/analyze",
        headers=session_headers(session_id),
        files=[("files", (sample_pdf.name, sample_pdf.read_bytes(), "application/pdf"))],
        data={"consent_accepted": "false"},
    )
    assert rejected.status_code == 400
    assert rejected.json()["detail"]["code"] == "CONSENT_REQUIRED"

    accepted = client.post(
        "/api/analyze",
        headers=session_headers(session_id),
        files=[("files", (sample_pdf.name, sample_pdf.read_bytes(), "application/pdf"))],
        data={"consent_accepted": "true"},
    )
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["processed"] == 1


def test_analyze_batch_extractive_with_free_quota(client, sample_pdf, indonesian_pdf):
    session_id = _new_session()
    response = upload_files(client, [sample_pdf, indonesian_pdf], session_id)
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["processed"] == 2
    assert len(payload["papers"]) == 2
    assert payload["balance"]["free_remaining"] == 0
    assert payload["balance"]["total_remaining"] == 0
    assert payload["papers"][1]["language"] == "id"
    assert payload["job_id"]

    for paper, path in zip(payload["papers"], [sample_pdf, indonesian_pdf]):
        assert paper["title"]
        assert paper["authors"]
        assert paper["year"] == "2025"
        parsed = parse_pdf_bytes(path.read_bytes(), path.name)
        for role in ROLES:
            assert paper["roles"][role], f"{paper['filename']} missing {role}"
            for cell in paper["roles"][role]:
                assert cell["text"] in parsed.page_text(cell["page"])
                assert 0 <= cell["confidence"] <= 1

    # The session can retrieve its job, but another session cannot.
    job = client.get(f"/api/jobs/{payload['job_id']}", headers=session_headers(session_id))
    assert job.status_code == 200
    assert job.json()["paper_count"] == 2
    intruder = client.get(f"/api/jobs/{payload['job_id']}", headers=session_headers(_new_session()))
    assert intruder.status_code == 404


def test_free_limit_triggers_paywall(client, sample_pdf):
    session_id = _new_session()
    first = upload_files(client, [sample_pdf], session_id)
    second = upload_files(client, [sample_pdf], session_id)
    assert first.status_code == 200
    assert second.status_code == 200
    third = upload_files(client, [sample_pdf], session_id)
    assert third.status_code == 402
    detail = third.json()["detail"]
    assert detail["code"] == "PAYWALL"
    assert detail["pack"]["price_idr"] == 15000
    assert detail["pack"]["credits"] == 10
    assert detail["balance"]["free_remaining"] == 0


def test_invalid_pdf_does_not_consume_credit(client, sample_pdf):
    session_id = _new_session()
    files = [
        ("files", ("broken.pdf", b"%PDF-1.4 not really a pdf", "application/pdf")),
        ("files", (sample_pdf.name, sample_pdf.read_bytes(), "application/pdf")),
    ]
    response = client.post(
        "/api/analyze",
        headers=session_headers(session_id),
        files=files,
        data={"consent": "true"},
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["processed"] == 1
    assert payload["errors"][0]["code"] == "PDF_PARSE_ERROR"
    assert payload["balance"]["free_remaining"] == 1


def test_all_invalid_pdfs_return_422_and_keep_quota(client):
    session_id = _new_session()
    response = client.post(
        "/api/analyze",
        headers=session_headers(session_id),
        files=[("files", ("bad.pdf", b"not a pdf", "application/pdf"))],
        data={"consent": "true"},
    )
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "NO_VALID_PDF"
    balance = client.get("/api/credits", headers=session_headers(session_id)).json()["balance"]
    assert balance["free_remaining"] == 2


# ---------------------------------------------------------------------------
# Exports
# ---------------------------------------------------------------------------
def test_xlsx_and_docx_exports_contain_verbatim_sentences(client, sample_pdf):
    session_id = _new_session()
    analysis = upload_files(client, [sample_pdf], session_id)
    assert analysis.status_code == 200
    payload = analysis.json()

    xlsx = client.post(
        "/api/export/xlsx",
        headers=session_headers(session_id),
        json={"papers": payload["papers"]},
    )
    assert xlsx.status_code == 200, xlsx.text
    assert xlsx.content[:2] == b"PK"
    workbook = load_workbook(io.BytesIO(xlsx.content))
    assert "Literature Matrix" in workbook.sheetnames
    assert "Metodologi" in workbook.sheetnames
    assert workbook["Literature Matrix"].freeze_panes == "C5"
    assert workbook["Literature Matrix"]["D5"].alignment.wrap_text is True
    matrix_values = " ".join(
        str(cell.value)
        for row in workbook["Literature Matrix"].iter_rows()
        for cell in row
        if cell.value
    )
    assert "Previous studies have shown" in matrix_values
    assert "[Hal. 1]" in matrix_values
    assert "Judul & Penulis/Tahun" in matrix_values
    assert "Bahasa" in matrix_values
    assert "Page Anchors" in matrix_values
    assert "Academic Stress" in matrix_values
    assert workbook["Audit Trail"].max_row > 1

    docx = client.post(
        "/api/export/docx",
        headers=session_headers(session_id),
        json={"papers": payload["papers"]},
    )
    assert docx.status_code == 200, docx.text
    assert docx.content[:2] == b"PK"
    document = Document(io.BytesIO(docx.content))
    assert document.sections[0].page_width > document.sections[0].page_height
    docx_text = "\n".join(paragraph.text for paragraph in document.paragraphs)
    docx_text += "\n".join(
        cell.text for table in document.tables for row in table.rows for cell in row.cells
    )
    assert "Previous studies have shown" in docx_text
    assert "[Hal. 1]" in docx_text
    assert "Audit Trail" in docx_text

    job_xlsx = client.get(
        f"/api/jobs/{payload['job_id']}/export/xlsx", headers=session_headers(session_id)
    )
    assert job_xlsx.status_code == 200
    assert "SaringRiset_Literature_Matrix" in job_xlsx.headers["content-disposition"]

    job_query = client.get(
        f"/api/jobs/{payload['job_id']}/export?format=xlsx",
        headers=session_headers(session_id),
    )
    assert job_query.status_code == 200
    assert job_query.content[:2] == b"PK"

    job_query_docx = client.get(
        f"/api/jobs/{payload['job_id']}/export?format=docx",
        headers=session_headers(session_id),
    )
    assert job_query_docx.status_code == 200
    assert job_query_docx.content[:2] == b"PK"


def test_export_rejects_empty_matrix(client):
    response = client.post(
        "/api/export/docx",
        headers=session_headers(_new_session()),
        json={"papers": [{"filename": "empty.pdf", "roles": {}}]},
    )
    assert response.status_code == 422


def test_export_job_from_another_session_is_forbidden(client, sample_pdf):
    owner = _new_session()
    analysis = upload_files(client, [sample_pdf], owner).json()
    response = client.get(
        f"/api/jobs/{analysis['job_id']}/export/docx", headers=session_headers(_new_session())
    )
    assert response.status_code == 404


# ---------------------------------------------------------------------------
# Credits & admin
# ---------------------------------------------------------------------------
def test_credits_endpoint_and_redeem_flow(client, sample_pdf):
    session_id = _new_session()
    credits = client.get("/api/credits", headers=session_headers(session_id))
    assert credits.status_code == 200
    assert credits.json()["balance"]["free_remaining"] == 2
    assert credits.json()["pack"]["credits"] == 10

    invalid = client.post(
        "/api/credits/redeem",
        headers=session_headers(session_id),
        json={"code": "SR-XXXX-XXXX"},
    )
    assert invalid.status_code == 400
    assert invalid.json()["detail"]["code"] == "INVALID_CODE"

    login = client.post("/api/admin/login", json={"password": "test-admin-password"})
    assert login.status_code == 200
    token = login.json()["token"]
    generated = client.post(
        "/api/admin/codes",
        headers={"Authorization": f"Bearer {token}"},
        json={"count": 1, "credits": 10, "note": "pytest pack"},
    )
    assert generated.status_code == 200
    code = generated.json()["codes"][0]["code"]
    assert code.startswith("SR-")

    # Codes are stored hashed, not in plaintext.
    with database.get_conn() as conn:
        row = conn.execute(
            "SELECT code_hash, code_preview FROM access_codes ORDER BY id DESC LIMIT 1"
        ).fetchone()
    assert row["code_hash"] != code
    assert len(row["code_hash"]) == 64
    assert "••••" in row["code_preview"]

    redeemed = client.post(
        "/api/credits/redeem", headers=session_headers(session_id), json={"code": code.lower()}
    )
    assert redeemed.status_code == 200, redeemed.text
    assert redeemed.json()["balance"]["paid_credits"] == 10
    assert redeemed.json()["balance"]["total_remaining"] == 12

    reused = client.post(
        "/api/credits/redeem", headers=session_headers(session_id), json={"code": code}
    )
    assert reused.status_code == 409
    assert reused.json()["detail"]["code"] == "CODE_USED"

    # Paid credits are spendable after the free quota.
    upload_files(client, [sample_pdf], session_id)
    upload_files(client, [sample_pdf], session_id)
    third = upload_files(client, [sample_pdf], session_id)
    assert third.status_code == 200
    assert third.json()["balance"]["paid_credits"] == 9

    stats = client.get("/api/admin/stats", headers={"Authorization": f"Bearer {token}"})
    assert stats.status_code == 200
    stats_payload = stats.json()
    assert stats_payload["codes"]["redeemed"] >= 1
    assert stats_payload["codes"]["revenue_idr"] >= 15000
    assert stats_payload["revenue_proof"][0]["code_preview"].startswith("SR-")


def test_admin_rejects_bad_password_and_missing_token(client):
    bad = client.post("/api/admin/login", json={"password": "wrong-password"})
    assert bad.status_code == 401
    assert bad.json()["detail"]["code"] == "INVALID_PASSWORD"
    unauthorised = client.get("/api/admin/stats")
    assert unauthorised.status_code == 401
    tampered = client.get(
        "/api/admin/stats", headers={"Authorization": "Bearer not-a-real-token"}
    )
    assert tampered.status_code == 401


def test_admin_revenue_endpoint(client):
    login = client.post("/api/admin/login", json={"password": "test-admin-password"}).json()
    response = client.get(
        "/api/admin/revenue", headers={"Authorization": f"Bearer {login['token']}"}
    )
    assert response.status_code == 200
    assert response.json()["revenue_idr"] >= 0


def test_admin_password_header_and_anonymized_csv(client):
    headers = {"X-Admin-Password": "test-admin-password"}
    stats = client.get("/api/admin/stats", headers=headers)
    assert stats.status_code == 200
    codes = client.get("/api/admin/codes", headers=headers)
    assert codes.status_code == 200
    csv_response = client.get("/api/admin/logs.csv", headers=headers)
    assert csv_response.status_code == 200
    assert "text/csv" in csv_response.headers["content-type"]
    assert "created_at,event,session_hash,job_id,meta_json" in csv_response.text
    assert "sample.pdf" not in csv_response.text
    wrong = client.get("/api/admin/stats", headers={"X-Admin-Password": "wrong"})
    assert wrong.status_code == 401


# ---------------------------------------------------------------------------
# Privacy / UU PDP
# ---------------------------------------------------------------------------
def test_privacy_notice_and_delete_everything(client, sample_pdf):
    session_id = _new_session()
    analysis = upload_files(client, [sample_pdf, sample_pdf], session_id)
    assert analysis.status_code == 200
    job_id = analysis.json()["job_id"]
    assert client.get(f"/api/jobs/{job_id}", headers=session_headers(session_id)).status_code == 200

    notice = client.get("/api/privacy/notice")
    assert notice.status_code == 200
    assert "27 Tahun 2022" in notice.json()["regulation"]

    deleted = client.post("/api/privacy/delete", headers=session_headers(session_id))
    assert deleted.status_code == 200
    payload = deleted.json()
    assert payload["deleted"] is True
    assert payload["jobs_deleted"] >= 1
    assert client.get(f"/api/jobs/{job_id}", headers=session_headers(session_id)).status_code == 404

    # A new session shell is created, but the free quota is not reset.
    balance = client.get("/api/credits", headers=session_headers(session_id)).json()["balance"]
    assert balance["free_remaining"] == 0


def test_privacy_delete_accepts_delete_verb(client, sample_pdf):
    session_id = _new_session()
    upload_files(client, [sample_pdf], session_id)
    response = client.delete("/api/privacy/delete", headers=session_headers(session_id))
    assert response.status_code == 200
    assert response.json()["deleted"] is True


def test_jobs_expire_after_ttl(client, sample_pdf):
    from datetime import datetime, timedelta, timezone

    session_id = _new_session()
    analysis = upload_files(client, [sample_pdf], session_id).json()
    old = (datetime.now(timezone.utc) - timedelta(hours=25)).replace(microsecond=0).isoformat()
    with database.get_conn() as conn:
        conn.execute("UPDATE jobs SET created_at = ? WHERE id = ?", (old, analysis["job_id"]))
    purged = database.purge_expired_jobs(24)
    assert purged >= 1
    assert client.get(
        f"/api/jobs/{analysis['job_id']}", headers=session_headers(session_id)
    ).status_code == 404


def test_session_data_delete_alias(client, sample_pdf):
    session_id = _new_session()
    analysis = upload_files(client, [sample_pdf], session_id).json()
    response = client.delete("/api/session/data", headers=session_headers(session_id))
    assert response.status_code == 200
    assert response.json()["deleted"] is True
    assert client.get(
        f"/api/jobs/{analysis['job_id']}", headers=session_headers(session_id)
    ).status_code == 404


def test_missing_session_header_is_rejected(client):
    response = client.get("/api/credits")
    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "SESSION_REQUIRED"


# ---------------------------------------------------------------------------
# Security hardening (cloudflare/security-audit-skill)
# ---------------------------------------------------------------------------
def test_admin_password_header_rate_limited_and_xff_spoof_resistant(client):
    from app.rate_limit import reset_all_limiters

    reset_all_limiters()
    try:
        # Attacker rotates leftmost X-Forwarded-For while proxy appends real peer IP on the right.
        for attempt in range(8):
            res = client.get(
                "/api/admin/stats",
                headers={
                    "X-Admin-Password": f"wrong-{attempt}",
                    "X-Forwarded-For": f"198.51.100.{attempt + 1}, 203.0.113.42",
                },
            )
            assert res.status_code == 401
        blocked = client.get(
            "/api/admin/stats",
            headers={
                "X-Admin-Password": "test-admin-password",
                "X-Forwarded-For": "198.51.100.250, 203.0.113.42",
            },
        )
        assert blocked.status_code == 429
        assert blocked.json()["detail"]["code"] == "ADMIN_RATE_LIMIT"
        assert int(blocked.headers["retry-after"]) >= 1
    finally:
        reset_all_limiters()


def test_redeem_rate_limit_blocks_brute_force(client):
    from app.config import settings
    from app.rate_limit import reset_all_limiters

    reset_all_limiters()
    session_id = _new_session()
    try:
        for idx in range(settings.redeem_rate_limit):
            res = client.post(
                "/api/credits/redeem",
                headers={**session_headers(session_id), "X-Forwarded-For": "203.0.113.77"},
                json={"code": f"SR-BAD{idx:01d}-XXXX"},
            )
            assert res.status_code == 400
        blocked = client.post(
            "/api/credits/redeem",
            headers={**session_headers(session_id), "X-Forwarded-For": "203.0.113.77"},
            json={"code": "SR-LAST-XXXX"},
        )
        assert blocked.status_code == 429
        assert blocked.json()["detail"]["code"] == "REDEEM_RATE_LIMIT"
    finally:
        reset_all_limiters()


def test_security_headers_job_id_validation_and_csv_formula_guard(client):
    from app.routers.admin import _csv_safe

    health = client.get("/api/health")
    assert health.headers.get("x-request-id")
    assert "default-src 'none'" in health.headers.get("content-security-policy", "")
    assert health.headers.get("x-frame-options") == "DENY"

    bad_job = client.get("/api/jobs/../../etc/passwd", headers=session_headers(_new_session()))
    assert bad_job.status_code == 404

    assert _csv_safe("=HYPERLINK(\"http://evil\")").startswith("'")
    assert _csv_safe("+1+1").startswith("'")
    assert _csv_safe("normal_text") == "normal_text"


# ---------------------------------------------------------------------------
# PDF two-column parsing, DOI & upgraded exports (anthropics/skills)
# ---------------------------------------------------------------------------
def test_two_column_pdf_reading_order_and_doi_extraction():
    import fitz

    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    # Full-width top header with DOI
    page.insert_textbox(
        fitz.Rect(40, 35, 555, 110),
        "Automated Two-Column Extractive Triage Study\n"
        "A. Wijaya, B. Santoso (2026) doi: 10.1234/saringriset.2026.01",
        fontsize=11,
    )
    # Deliberately insert right column FIRST in PDF stream to test spatial reordering.
    page.insert_textbox(
        fitz.Rect(310, 140, 555, 290),
        "Methods\n"
        "We conducted a randomized controlled trial across 160 Indonesian students over eight weeks.",
        fontsize=10,
    )
    page.insert_textbox(
        fitz.Rect(310, 310, 555, 460),
        "Results\n"
        "Screening accuracy reached 91.5% with significant time savings (p < 0.001) versus manual review.",
        fontsize=10,
    )
    # Left column inserted AFTER right column in stream
    page.insert_textbox(
        fitz.Rect(40, 140, 285, 290),
        "Introduction\n"
        "Previous studies have shown that manual literature screening is slow and error-prone.",
        fontsize=10,
    )
    page.insert_textbox(
        fitz.Rect(40, 310, 285, 460),
        "Objective\n"
        "This study aimed to measure extractive classification speed in bilingual academic journals.",
        fontsize=10,
    )
    raw = doc.tobytes()
    doc.close()

    parsed = parse_pdf_bytes(raw, "two-col.pdf")
    assert parsed.doi == "10.1234/saringriset.2026.01"
    texts = [s.text for s in parsed.sentences]
    left_pos = next(i for i, t in enumerate(texts) if "Previous studies have shown" in t)
    right_pos = next(i for i, t in enumerate(texts) if "randomized controlled trial" in t)
    assert left_pos < right_pos, f"Expected left column before right column, got {texts}"


def test_xlsx_summary_formulas_and_docx_layout(client, sample_pdf):
    from docx.oxml.ns import qn

    session_id = _new_session()
    analysis = upload_files(client, [sample_pdf], session_id)
    assert analysis.status_code == 200
    papers = analysis.json()["papers"]

    xlsx = client.post("/api/export/xlsx", headers=session_headers(session_id), json={"papers": papers})
    assert xlsx.status_code == 200
    wb = load_workbook(io.BytesIO(xlsx.content))
    ws = wb["Literature Matrix"]
    assert ws.auto_filter.ref == "A4:I5"
    # Row 6 is the dynamic formula summary row
    assert str(ws["B6"].value).startswith('="Total: "&COUNTA(')
    assert "'Audit Trail'!E2:" in str(ws["I6"].value)
    audit = wb["Audit Trail"]
    conf_cell = audit["E2"]
    assert 0.0 <= float(conf_cell.value) <= 1.0
    assert conf_cell.number_format == "0.0%"

    docx_res = client.post("/api/export/docx", headers=session_headers(session_id), json={"papers": papers})
    assert docx_res.status_code == 200
    document = Document(io.BytesIO(docx_res.content))
    tbl = document.tables[0]._tbl
    assert tbl.find(qn("w:tblGrid")) is not None
    assert tbl.tblPr.find(qn("w:tblCellMar")) is not None
    footer_xml = document.sections[0].footer._element.xml
    assert "PAGE" in footer_xml and "NUMPAGES" in footer_xml


# ---------------------------------------------------------------------------
# Feature-flagged paywall, optional user accounts, multi-model, benchmarks,
# 1-click sample demo, and BibTeX/RIS citation exports
# ---------------------------------------------------------------------------
def test_paywall_disabled_bypasses_402_and_reports_config(client, sample_pdf):
    from app.config import settings

    original = settings.paywall_enabled
    object.__setattr__(settings, "paywall_enabled", False)
    try:
        cfg = client.get("/api/config").json()
        assert cfg["paywall_enabled"] is False
        session_id = _new_session()
        for _ in range(3):
            res = upload_files(client, [sample_pdf], session_id)
            assert res.status_code == 200, res.text
            assert res.json()["paywall"] is False
            assert res.json()["paywall_enabled"] is False
    finally:
        object.__setattr__(settings, "paywall_enabled", original)


def test_user_auth_register_login_history_and_uupdp_account_delete(client, sample_pdf):
    from app.rate_limit import reset_all_limiters

    reset_all_limiters()
    anon_session = _new_session()
    first = upload_files(client, [sample_pdf], anon_session)
    assert first.status_code == 200
    job_id = first.json()["job_id"]

    identifier = f"student-{uuid.uuid4().hex[:8]}@binus.ac.id"
    reg = client.post(
        "/api/auth/register",
        headers=session_headers(anon_session),
        json={"identifier": identifier, "password": "strong-password-123", "display_name": "Budi"},
    )
    assert reg.status_code == 201, reg.text
    reg_body = reg.json()
    assert reg_body["attached_jobs"] == 1
    assert reg_body["token"].startswith("u1.")

    # Duplicate registration is rejected with 409
    dup = client.post(
        "/api/auth/register",
        json={"identifier": identifier.upper(), "password": "strong-password-123"},
    )
    assert dup.status_code == 409

    # Login from a completely different device/session retrieves the saved job
    other_session = _new_session()
    login = client.post(
        "/api/auth/login",
        headers=session_headers(other_session),
        json={"identifier": identifier, "password": "strong-password-123"},
    )
    assert login.status_code == 200, login.text
    user_token = login.json()["token"]
    auth_headers = {**session_headers(other_session), "Authorization": f"Bearer {user_token}"}

    me = client.get("/api/auth/me", headers=auth_headers)
    assert me.status_code == 200
    assert me.json()["user"]["saved_jobs_count"] == 1

    jobs = client.get("/api/jobs", headers=auth_headers)
    assert jobs.status_code == 200
    assert any(j["id"] == job_id for j in jobs.json()["jobs"])

    fetched = client.get(f"/api/jobs/{job_id}", headers=auth_headers)
    assert fetched.status_code == 200
    assert fetched.json()["id"] == job_id

    # Delete a single saved job
    del_job = client.delete(f"/api/jobs/{job_id}", headers=auth_headers)
    assert del_job.status_code == 200
    assert del_job.json()["deleted"] is True

    # Upload another job while authenticated, then delete entire account (UU PDP)
    second = client.post(
        "/api/analyze",
        headers=auth_headers,
        files=[("files", (sample_pdf.name, sample_pdf.read_bytes(), "application/pdf"))],
        data={"consent": "true"},
    )
    assert second.status_code == 200
    second_job_id = second.json()["job_id"]

    purged = client.delete("/api/auth/account", headers=auth_headers)
    assert purged.status_code == 200
    assert purged.json()["account_deleted"] is True
    assert purged.json()["jobs_deleted"] >= 1
    assert client.get("/api/auth/me", headers=auth_headers).status_code == 401
    assert client.get(f"/api/jobs/{second_job_id}", headers=auth_headers).status_code == 404


def test_models_endpoint_and_model_id_selection(client, sample_pdf):
    models_res = client.get("/api/models")
    assert models_res.status_code == 200
    models = {m["id"]: m for m in models_res.json()["models"]}
    assert "auto" in models and "heuristic" in models
    assert models["pubmed-svm"]["available"] is True
    assert models["csabstruct-svm"]["available"] is True
    assert models["tfidf-rf"]["available"] is True

    session_id = _new_session()
    for chosen in ("pubmed-svm", "tfidf-rf"):
        res = client.post(
            "/api/analyze",
            headers=session_headers(session_id),
            files=[("files", (sample_pdf.name, sample_pdf.read_bytes(), "application/pdf"))],
            data={"consent": "true", "model_id": chosen},
        )
        assert res.status_code == 200, res.text
        paper = res.json()["papers"][0]
        assert paper["requested_model"] == chosen
        assert paper["word_count"] > 50
        any_cell = next(c for cells in paper["roles"].values() for c in cells)
        assert set(any_cell["all_scores"].keys()) == set(ROLES)
        assert abs(sum(any_cell["all_scores"].values()) - 1.0) < 0.02

    invalid = client.post(
        "/api/analyze",
        headers=session_headers(_new_session()),
        files=[("files", (sample_pdf.name, sample_pdf.read_bytes(), "application/pdf"))],
        data={"consent": "true", "model_id": "nonexistent-llm"},
    )
    assert invalid.status_code == 400
    assert invalid.json()["detail"]["code"] == "INVALID_MODEL"


def test_benchmarks_endpoint_returns_real_metrics_and_per_class(client):
    res = client.get("/api/benchmarks")
    assert res.status_code == 200
    body = res.json()
    pubmed = body["datasets"]["pubmed"]["models"]
    cs = body["datasets"]["csabstruct"]["models"]
    assert pubmed[0]["id"] == "scibert-doc"
    assert pubmed[0]["accuracy"] >= 93.0
    assert pubmed[0]["confusion_image"] == "/benchmarks/confusion_pubmed_scibert_doc.png"
    assert set(pubmed[0]["per_class"].keys()) == set(ROLES)
    assert cs[0]["id"] == "ensemble-seq-doc"
    assert cs[0]["accuracy"] >= 84.5
    assert cs[0]["confusion_image"] == "/benchmarks/confusion_csabstruct_ensemble.png"


def test_sample_analyze_and_bib_ris_exports(client):
    session_id = _new_session()
    res = client.post(
        "/api/analyze/sample",
        headers=session_headers(session_id),
        json={"lang": "both", "model_id": "auto"},
    )
    assert res.status_code == 200, res.text
    payload = res.json()
    assert payload["is_sample"] is True
    assert payload["processed"] == 2
    assert {p["language"] for p in payload["papers"]} == {"en", "id"}
    assert all(p.get("doi") for p in payload["papers"])
    # Zero credit cost for sample demo
    assert payload["balance"]["free_remaining"] == 2

    job_id = payload["job_id"]
    bib = client.get(f"/api/jobs/{job_id}/export?format=bib", headers=session_headers(session_id))
    assert bib.status_code == 200
    assert "x-bibtex" in bib.headers["content-type"]
    assert "@article{" in bib.text
    assert "10.1016/j.saringriset.2025.0104" in bib.text

    ris = client.get(f"/api/jobs/{job_id}/export/ris", headers=session_headers(session_id))
    assert ris.status_code == 200
    assert "TY  - JOUR" in ris.text
    assert "DO  - 10.22146/saringriset.sinta.2025.088" in ris.text
    assert "ER  - " in ris.text

    post_bib = client.post(
        "/api/export/bib",
        headers=session_headers(session_id),
        json={"papers": payload["papers"]},
    )
    assert post_bib.status_code == 200 and "@article{" in post_bib.text
