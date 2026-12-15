# SaringRiset AI — Instruction Manual

> **Course:** COMP6065001 — Artificial Intelligence (Digital Psychology: Information Overload)
> **Live Web App:** https://saringriset-ai.sclassbinus.com (in-app manual at `/manual`)
> **API Health Endpoint:** https://saringriset-ai-api-production.up.railway.app/api/health
> **Core Invariant:** Strictly extractive rhetorical classification (zero generative LLM APIs; zero paraphrasing; 100% verbatim source sentences with `[Hal. X]` page anchors).

---

## 1. Problem Framing: Academic Information Overload

University students and researchers compiling a *skripsi*, *tesis*, PKM proposal, or *Bab II* literature review frequently must triage 10–30 dense journal PDFs in English (IEEE, Scopus, PubMed) and Indonesian (SINTA, Garuda). Reading every page linearly causes **information overload**, whereas pasting papers into generative LLM chat tools introduces **hallucinated statistics, paraphrased claims, and unverifiable citations**.

**SaringRiset AI** resolves this tension using strictly extractive machine learning:
- Accepts **1–10 academic PDFs per batch** (up to 15 MB each).
- Preserves **100% verbatim sentences** anchored to exact 1-indexed PDF pages (`[Hal. X]`).
- Classifies sentences into five rhetorical roles: `BACKGROUND`, `OBJECTIVE`, `METHODS`, `RESULTS`, and `CONCLUSIONS`.
- Reports an explicit **Information Overload reduction metric** (`total words → verbatim quotes · ~minutes of initial triage saved`).

---

## 2. System Architecture

```mermaid
flowchart LR
    A["01 · Input\nAcademic PDFs\nEN (IEEE/PubMed) & ID (SINTA)"] -->|PyMuPDF fitz| B["02 · Parse\n2-Column Order + DOI\nPage-Anchored Split [Hal. X]\nSHA-256 Page Hashes"]
    B -->|Sentences| C["03 · Classify (LO 5)\nMulti-Algorithm ML\nSciBERT ONNX · LinearSVM\nRandomForest · EN/ID Rules"]
    C -->|Substring Gate| D["04 · Output\nVerbatim Literature Matrix\nAudit Drawer (5-Role Scores)\n.xlsx · .docx · .bib · .ris · APA 7"]
    B -.->|Ethical Guardrail LO 6| E["Raw PDF bytes purged in RAM\nUU PDP No. 27/2022 1-click delete"]
```

### Key Architectural Guarantees
1. **No Generative LLM Dependency:** The backend (`backend/requirements.txt`) runs strictly on CPU (`onnxruntime`, `scikit-learn`, `pymupdf`, `openpyxl`, `python-docx`). PyTorch and training dependencies are completely isolated in `ml/requirements-ml.txt`.
2. **Substring Verification Gate:** Every extracted quote is programmatically checked against the parsed text of its cited PDF page before appearing in the matrix.
3. **Cryptographic Audit Trail:** Each parsed page computes a 16-character SHA-256 digest (`page_hashes`) alongside the document SHA-256 (`source_sha256`), surfaced inside the **Audit & Ethics Inspector** drawer.

---

## 3. Quick Start Walkthrough (Web App)

### Option A — 1-Click Live Sample (Zero Upload Required)
1. Open https://saringriset-ai.sclassbinus.com.
2. Click **Try Sample PDF (EN + ID)** in the hero banner (or **Run EN + ID Sample** inside `#upload`).
3. The backend runs live parsing and classification on two bundled research PDFs (one English biomedical/academic paper and one Indonesian SINTA-style paper) and scrolls directly to the interactive **Literature Matrix**.

### Option B — Upload Your Own PDFs (1–10 Files)
1. Scroll to **Upload Workbench** (`#upload`).
2. Choose a **Classification model (LO 5)** from the dropdown (default: `Auto (Best Available)`).
3. Drag & drop 1–10 text-based PDFs (≤15 MB each) or click **Pilih PDF**.
4. Check the **UU PDP No. 27/2022** local processing consent box.
5. Click **Generate Matrix**.

### Inspecting & Filtering Results
- **Search bar:** Filter quotes, methods, DOIs, or numerical values (`p < 0.05`) live.
- **Confidence filter:** Toggle `All`, `≥50%`, or `≥75%` to inspect high-certainty quotes first.
- **Audit & Ethics Inspector:** Click **Audit** on any quote card to open the side drawer showing:
  - Calibrated probability distribution across all 5 rhetorical roles.
  - Substring gate verification status (`Verified verbatim on p.X`).
  - 16-char SHA-256 page hash and sentence index.
  - Honest Ethical AI limitation disclosure (LO 6).
- **1-Click APA 7th Citation:** Click **Copy APA 7** under any paper title to copy a formatted APA 7th reference (including DOI when extracted).

---

## 4. Multi-Algorithm Guide & Benchmarks (LO 5)

SaringRiset AI ships multiple trained algorithms so users and evaluators can compare linear, tree-ensemble, transformer, and rule-based approaches live via the Model Selector (`POST /api/analyze` `model_id` parameter) and inspect official test-set metrics in the **Multi-algorithm ML benchmark** section (`GET /api/benchmarks`).

### Available Live Models (`GET /api/models`)
| Model ID | Algorithm | Dataset | Test Accuracy | Macro-F1 | Recommended Use |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `auto` | Tiered router (ONNX → LinearSVM → Heuristic) | PubMed 20k + ID Cues | **88.56%** (cloud) / **87.88%** (ONNX) | 83.56% | Default for mixed EN & ID batches |
| `pubmed-svm` | TF-IDF (word+char n-grams) + LinearSVC + relative position | PubMed 20k RCT | **88.56%** | 83.56% | Biomedical, nursing, clinical RCTs (2 ms/paper) |
| `csabstruct-svm` | TF-IDF + LinearSVC + relative position | CSAbstruct | **77.98%** | 76.44% | IEEE, ACM, computer science & engineering |
| `tfidf-rf` | TF-IDF + RandomForestClassifier | PubMed 20k RCT | **87.10%** | 82.56% | Non-linear tree-ensemble comparison |
| `heuristic` | Weighted lexical cues + IMRaD section headers | Zero-training rules | — | — | Indonesian SINTA/Garuda journals & rule transparency |
| `scibert-onnx` | Quantized INT8 SciBERT (`scibert_int8.onnx`) | PubMed 20k RCT | **87.88%** | 82.24% | Available automatically in local / Docker builds when ONNX artifact is present |

### Offline Full-GPU Research Benchmarks (`ml/artifacts/metrics.json`)
All evaluations strictly enforce **document-disjoint splits (zero abstract/document leakage)**:
- **PubMed 20k RCT (29,578 test sentences, target ≥85% met):**
  - `SciBERT-doc` (BiGRU, NVIDIA L4 BF16): **93.25% Accuracy**, **88.38% Macro-F1**, **93.16% Weighted-F1**.
  - `TF-IDF + LinearSVM`: **88.56% Accuracy**, **83.56% Macro-F1**.
  - `SciBERT INT8 ONNX`: **87.88% Accuracy**, **82.24% Macro-F1**.
  - `TF-IDF + RandomForest`: **87.10% Accuracy**, **82.56% Macro-F1**.
- **CSAbstruct (1,349 test sentences, Cohan et al. 2019 baseline 83.1%):**
  - `7-Backbone Calibrated Ensemble`: **84.80% Accuracy**, **83.31% Macro-F1** (+1.7 pts vs. Cohan-2019).
  - `SciBERT-doc (single)`: **84.43% Accuracy**, **82.54% Macro-F1**.
  - `DeBERTa-v3-large-doc`: **84.36% Accuracy**, **83.44% Macro-F1**.
  - `TF-IDF + LinearSVM`: **77.98% Accuracy**, **76.44% Macro-F1**.

### Honest Error Analysis
Across all models, `METHODS` (97.5% F1 on PubMed) and `RESULTS` (97.6% F1) achieve the highest precision and recall, while `OBJECTIVE` (70.1% F1 on PubMed; 65.0% F1 on CSAbstruct) exhibits lower recall because authors frequently merge research objectives into the closing sentences of `BACKGROUND`. The UI explicitly surfaces this caveat in both the Benchmark Inspector and the per-quote Audit Drawer.

---

## 5. Optional Accounts & Saved History (`My Matrices`)

SaringRiset AI requires **no login wall**—anonymous usage works immediately with a browser session ID (24-hour TTL).

If you want to keep your Literature Matrices across browser sessions or devices:
1. Click **Sign in** in the header and choose **Register**.
2. Enter an email or username + password (min. 8 characters; hashed locally with Python stdlib `hashlib.scrypt` + per-user random salt).
3. Any matrices created in your current anonymous session are **automatically attached** to your new account.
4. Click **My Matrices** at any time to reopen, quick-export (`.xlsx`, `.docx`, `.bib`, `.ris`), or delete individual matrices.

---

## 6. Ethical AI & UU PDP No. 27/2022 Compliance (LO 6)

| Control | Implementation | How to Verify |
| :--- | :--- | :--- |
| **Explicit Consent** | `POST /api/analyze` rejects requests without `consent_accepted=true` (HTTP `400`). | Try submitting without checking the UU PDP checkbox. |
| **Zero Raw PDF Retention** | Uploaded bytes are parsed in memory via PyMuPDF and immediately discarded (`del raw_bytes`). | Only structured JSON quotes + metadata are stored. |
| **24-Hour Anonymous TTL** | Anonymous jobs expire automatically after 24 hours (`purge_expired_jobs`). | Visible in **Privasi & Hapus**. |
| **1-Click Session Purge** | `DELETE /api/session/data` removes all jobs, usage logs, and session rows immediately. | Open **Privasi & Hapus** → **Hapus Data** → **Ya, Hapus Permanen**. |
| **1-Click Account Erasure** | `DELETE /api/auth/account` permanently deletes the user account, all saved matrices, and logs. | Open **My Matrices** → **Delete account** → **Yes, delete all**. |
| **Anti-Hallucination & Limitations** | Zero generative LLMs; substring gate + confidence scores + explicit non-validity warning. | Click **Audit** on any extracted quote. |

---

## 7. Exporting Citations & Matrices

| Format | Endpoint / Button | Contents & Target Software |
| :--- | :--- | :--- |
| **Excel (`.xlsx`)** | `.xlsx` (`?format=xlsx`) | Landscape Literature Matrix sheet with Arial formatting, wrapped dynamic row heights, frozen panes, AutoFilter, live Excel summary formulas, plus an **Audit Trail & Metodologi** sheet. |
| **Word (`.docx`)** | `.docx` (`?format=docx`) | Landscape table ready to paste into Bab II *Tinjauan Pustaka* with explicit column grids (`tblGrid`), cell padding (`tblCellMar`), and page-numbered footer. |
| **BibTeX (`.bib`)** | `.bib` (`?format=bib`) | Escaped `@article{...}` entries with authors, title, year, DOI, and note — compatible with LaTeX, Overleaf, Zotero, and JabRef. |
| **RIS (`.ris`)** | `.ris` (`?format=ris`) | Standard `TY - JOUR` ... `ER -` records with `AU`, `TI`, `PY`, `DO` tags — import directly into Mendeley, Zotero, and EndNote. |
| **APA 7th** | **Copy APA 7** button | 1-click clipboard copy per paper (`Surname, I. (Year). Title. https://doi.org/...`). |

---

## 8. Local Development & Docker Setup

### Prerequisites
- Python 3.11+
- Node.js 20+
- Optional: Docker & Docker Compose

### Option 1: Docker Compose (Recommended)
```bash
cp .env.example .env
docker compose up --build
```
- Frontend: `http://localhost:8080`
- Backend API: `http://localhost:8000/api/health`

### Option 2: Manual Dev Servers
```bash
# 1. Backend
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
PYTHONPATH=backend uvicorn app.main:app --reload --port 8000

# 2. Frontend (second terminal)
cd frontend
npm install
npm run dev
```

### Reproducible ML Smoke Benchmark (<5s CPU)
```bash
source .venv/bin/activate
python ml/train_benchmark.py --mode smoke
```

### Running the Full Test Suites
```bash
# Backend API, auth, paywall feature-flag, multi-model, and export tests
.venv/bin/pytest backend/tests/test_pipeline.py -v

# ML pipeline & ensemble tests
.venv/bin/pytest ml/tests -v

# Frontend production TypeScript & Vite build
cd frontend && npm run build
```

---

## 9. Environment Variables & Feature Flags

Refer to `.env.example` for the full list:
- `PAYWALL_ENABLED` (default `false` in academic grading build): When `false`, bypasses HTTP `402` credit enforcement and hides paywall UI while keeping `/api/credits`, `/api/admin`, and IP rate limits operational. Set to `true` to re-enable QRIS/Access Code monetization after grading.
- `ADMIN_PASSWORD`: Password for `/admin` access code & anonymized usage dashboard.
- `CORS_ORIGINS`: Comma-separated allowed frontend origins.
- `DATABASE_PATH`: Path to SQLite file (e.g., `/data/saringriset.db` on Railway persistent volume).
- `WA_NUMBER`: WhatsApp confirmation number used when `PAYWALL_ENABLED=true`.
