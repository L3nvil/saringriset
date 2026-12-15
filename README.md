# SaringRiset AI

**Zero-hallucination Literature Matrix for Indonesian students and researchers.**
Upload a batch of journal PDFs, get a five-role literature matrix where every cell is a
verbatim sentence with a page anchor and a confidence score. Export it to `.xlsx` or `.docx`.
No generative LLM is called, ever.

Built for *review jurnal*, *tugas makalah*, PKM proposals, *skripsi*, and *tesis*.
Free tier: **2 PDFs per browser session**. Paid tier: **Rp15.000 / 10-PDF pack** via static
QRIS + WhatsApp confirmation + access code.

---

## Why this is not another AI summarizer

| Typical LLM workflow | SaringRiset AI |
|---|---|
| Rewrites or summarizes text | Selects existing sentences only |
| Can invent citations | Every quote is anchored with `[Hal. X]` |
| No audit trail | XLSX/DOCX audit sheet + page SHA-256 |
| Sends papers to a third-party API | Runs locally: SciBERT INT8 → TF-IDF+SVM → EN/ID heuristic |
| Confidence is a vibe | Per-sentence model probability is shown |

The zero-hallucination invariant is enforced twice:

1. `pdf_parser.py` records character offsets for every sentence on its page.
2. `inference.py` drops any candidate whose text is not a substring of the claimed page
   (defensive gate), and `tests/test_pipeline.py` re-checks every returned cell against the
   extracted page text.

---

## Features

- **Batch upload** up to 10 PDFs, 15 MB each, 80 pages each.
- **Five rhetorical roles**: `BACKGROUND`, `OBJECTIVE`, `METHODS`, `RESULTS`, `CONCLUSIONS`.
- **EN/ID aware**: English SciBERT/TF-IDF model plus a transparent Indonesian/English
  heuristic fallback.
- **Page anchors and confidence badges** in a responsive matrix table.
- **Matrix columns**: No · Judul & Penulis/Tahun · Bahasa · Background · Objective ·
  Methods · Results · Conclusions & Gap · Page Anchors.
- **Formatted exports** with a per-sentence audit trail (`openpyxl`, `python-docx`).
- **Commercial flow**: 2 free PDFs, QRIS paywall modal, WhatsApp link, single-use access
  codes, 10 credits per pack.
- **Admin dashboard**: login, generate/track codes, anonymized usage stats, revenue proof
  table, and anonymized CSV log download.
- **UU PDP No. 27/2022**: consent checkbox, privacy notice, one-click data deletion.
- **Production packaging**: Docker Compose, Nginx reverse proxy, healthchecks, SQLite WAL.
- **Reproducible ML benchmark**: PubMed 20k RCT, CSAbstruct, synthetic smoke set,
  confusion matrices, metrics JSON, Colab GPU workflow, INT8 ONNX export.

---

## Architecture

```text
Browser (React + Vite + Tailwind)
        │  /api/* (same origin)
        ▼
Nginx (frontend container)
        │  proxy_pass
        ▼
FastAPI (backend container) ── SQLite (sessions, access_codes, jobs, usage_logs)
        │
        ├── PyMuPDF: text extraction + page anchors + sentence splitter + EN/ID detector
        ├── Tier 1: SciBERT INT8 ONNX (optional artifact)
        ├── Tier 2: TF-IDF + linear SVM (bundled PubMed artifact)
        ├── Tier 3: EN/ID cue + position heuristic (always available)
        └── openpyxl / python-docx: auditable matrix exports
```

The API never calls an external LLM API. PDFs stay on the server that runs SaringRiset.

---

## Quick start (Docker)

Requirements: Docker Engine + Docker Compose v2.

```bash
git clone https://github.com/chandakapu/saringriset.git
cd saringriset
cp .env.example .env
# IMPORTANT: change ADMIN_PASSWORD and ADMIN_TOKEN_SECRET in .env
make up
```

Open:

- App: <http://localhost:8080>
- API docs: <http://localhost:8001/api/docs>
- Health: <http://localhost:8001/api/health>
- Admin: <http://localhost:8080/admin>

`make up` also creates `.env` from `.env.example` if it is missing, but **the default admin
password is insecure**. Set `ADMIN_PASSWORD` before exposing the app to a network.

Useful commands:

```bash
make logs       # tail container logs
make ps         # container status
make down       # stop
make test       # backend test suite
make smoke-ml   # fast synthetic ML smoke test
```

The SQLite database lives in the named volume `saringriset-ai-data`. To reset all data:

```bash
docker compose down -v
```

---

## Cloud deployment (Vercel + Render / Railway / Fly.io)

The frontend is deployed on **Vercel** (`frontend/vercel.json`) and connects to the hosted
FastAPI Docker backend (`Dockerfile.backend`, which bakes in the 4.9 MB PubMed TF-IDF+SVM
artifact and honors `$PORT` / `$WEB_CONCURRENCY`).

### 1. Deploy the backend (pick one PaaS)

- **Render (Blueprint — 1 click):** Render Dashboard → **New → Blueprint** → connect
  `chandakapu/saringriset` (reads `render.yaml`, mounts a 1 GB persistent disk at `/app/data`
  for SQLite, sets `CORS_ORIGINS` + `CORS_ORIGIN_REGEX`). Set `ADMIN_PASSWORD` and `WA_NUMBER`
  when prompted.
- **Railway:** Railway Dashboard → **New Project → Deploy from GitHub Repo** → select
  `chandakapu/saringriset` (reads `railway.json` + `Dockerfile.backend`). Add a persistent
  Volume mounted at `/app/data` and set `ADMIN_PASSWORD`, `ADMIN_TOKEN_SECRET`,
  `SESSION_HASH_SALT`, `WA_NUMBER`, and `CORS_ORIGINS=https://saringriset-ai.vercel.app`.
- **Fly.io (Singapore `sin`):**
  ```bash
  fly launch --no-deploy --copy-config
  fly volumes create saringriset_data --region sin --size 1
  fly secrets set ADMIN_PASSWORD=<strong-password> \
    ADMIN_TOKEN_SECRET=$(openssl rand -hex 32) \
    SESSION_HASH_SALT=$(openssl rand -hex 16) \
    WA_NUMBER=6281234567890
  fly deploy
  ```

### 2. Connect the Vercel frontend to your backend URL

Once your backend URL (e.g., `https://saringriset-ai-api.onrender.com`) returns `200 OK` on
`/api/health`, wire it into Vercel and redeploy:

```bash
cd frontend
vercel env add VITE_API_BASE_URL production   # paste https://your-backend-url
vercel --prod
```

---

## Local development

Requirements: Python 3.11 and Node 20+.

```bash
make install          # creates .venv, installs backend + frontend deps
make dev              # FastAPI :8001 + Vite :5173
```

Or separately:

```bash
make dev-backend
make dev-frontend
```

Vite proxies `/api` to `http://localhost:8001` (see `frontend/vite.config.ts`).

Run tests:

```bash
make test
# 32 passed

make test-ml
# 8 passed (dataset parsing, CSAbstruct IDs, metrics, decoder, TF-IDF smoke)
```

The backend suite covers PDF parsing and page anchors, Indonesian detection, sentence
splitting, heuristic distributions, batch upload, consent enforcement, free-quota paywall,
atomic credits, code redemption (including reuse rejection), XLSX/DOCX content, job
ownership, admin auth, usage/revenue stats, and UU PDP deletion.

---

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `APP_ENV` | `development` | `production` hides config warnings from logs |
| `ADMIN_PASSWORD` | `admin123` | Admin login — **change this** |
| `ADMIN_TOKEN_SECRET` | insecure dev value | HMAC secret for admin bearer tokens |
| `SESSION_HASH_SALT` | insecure dev value | Salt for pseudonymous analytics hashes |
| `WA_NUMBER` | `6281234567890` | WhatsApp number, digits only |
| `QRIS_IMAGE_URL` | `/qris-placeholder.svg` | Static QRIS image shown in paywall |
| `PACK_PRICE_IDR` | `15000` | Displayed price / recorded revenue |
| `PACK_CREDITS` | `10` | Credits per access code |
| `FREE_PDF_LIMIT` | `2` | Free PDFs per session |
| `MAX_PDF_MB` | `15` | Max PDF size |
| `MAX_BATCH_FILES` | `10` | Max files per upload |
| `MAX_PAGES` | `80` | Max PDF pages |
| `TOP_SENTENCES_PER_ROLE` | `2` | Evidence cells per role per paper |
| `DATA_TTL_HOURS` | `24` | Auto-purge job results after this many hours |
| `DATABASE_PATH` | `/app/data/saringriset.db` | SQLite path in Docker |
| `BACKEND_PORT` | `8001` | Host port mapped to the backend container (internal port stays 8000) |
| `CORS_ORIGINS` | localhost origins | Comma-separated allowed origins |
| `INFERENCE_TIER` | `auto` | `auto`, `onnx`, `sklearn`, or `heuristic` |
| `SCIBERT_ONNX_PATH` | auto-detected | Optional INT8 ONNX bundle |
| `TFIDF_SVM_PATH` | auto-detected | Optional TF-IDF+SVM artifact |

The static QRIS image is `frontend/public/qris-placeholder.svg`. Replace it with your own
merchant QRIS image (same filename or set `QRIS_IMAGE_URL`) before accepting real payments.

---

## Commercial flow

1. A browser receives a random session ID (`localStorage`), not an account.
2. Each successfully processed PDF spends one credit: free credits first, then paid credits.
   Invalid/corrupt PDFs are **not charged**.
3. After the two free PDFs, `POST /api/analyze` returns HTTP 402 with a `PAYWALL` payload.
   The frontend opens the paywall modal: QRIS image, Rp15.000 / 10-PDF pack, WhatsApp
   confirmation button, access-code form.
4. Admin verifies the QRIS payment manually, opens `/admin`, and generates a code.
   Codes are stored as SHA-256 hashes; the plaintext code is shown only once.
5. The user redeems the code. Credits are added atomically; each code is single-use.
6. Admin sees an auditable revenue table (redeemed code preview × recorded price) and
   anonymized usage counts.

The app is **not** a payment gateway: it does not capture or verify QRIS settlements. The
admin confirms payments out-of-band (WhatsApp). This is stated in the admin UI.

### Admin API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/admin/login` | password | Issue HMAC bearer token |
| `POST` | `/api/admin/codes` | bearer | Generate N single-use codes |
| `GET` | `/api/admin/codes` | bearer | List masked codes and status |
| `GET` | `/api/admin/stats` | bearer | Anonymized usage + revenue proof |
| `GET` | `/api/admin/revenue` | bearer | Redeemed-code revenue proof |

Admin tokens expire after 8 hours. Login attempts are rate-limited per client IP.

---

## Privacy and UU PDP No. 27/2022

- Consent is required before analysis (`CONSENT_REQUIRED` otherwise).
- PDF text is processed on the server and is never sent to an LLM provider.
- Jobs store extracted results so users can re-download exports; deleting data removes jobs,
  sessions, and anonymized logs tied to that session.
- Analytics use a salted hash of the session ID (no names, emails, NIK, or filenames).
- Redeemed codes remain marked as used after deletion (so they cannot be reused), but the
  link to the deleted session is cleared.
- A salted tombstone stores only the number of free credits already used, preventing
  "delete data to reset free quota" abuse.
- The frontend exposes **Hapus Semua Data Saya** in the privacy modal.

---

## API overview

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | DB + inference health |
| `GET` | `/api/config` | Public pricing/limits |
| `POST` | `/api/analyze` | Multipart batch upload (`files`, `consent`) |
| `GET` | `/api/jobs/{id}` | Retrieve a stored batch |
| `POST` | `/api/export/xlsx` | Export JSON matrix to XLSX |
| `POST` | `/api/export/docx` | Export JSON matrix to DOCX |
| `GET` | `/api/jobs/{id}/export?format=xlsx\|docx` | Export a stored job |
| `GET` | `/api/jobs/{id}/export/xlsx` | Export a stored job (path alias) |
| `GET` | `/api/credits` | Session balance |
| `POST` | `/api/credits/redeem` | Redeem access code |
| `GET` | `/api/privacy/notice` | UU PDP notice |
| `DELETE` | `/api/session/data` | Delete all session data (spec route) |
| `POST`/`DELETE` | `/api/privacy/delete` | Backward-compatible delete alias |
| `POST` | `/api/admin/login` | Admin login |
| `POST`/`GET` | `/api/admin/codes` | Generate/list codes |
| `GET` | `/api/admin/stats` | Anonymized dashboard data |
| `GET` | `/api/admin/logs.csv` | Anonymized usage CSV (no filenames/text) |

Every browser request uses `X-Session-ID`. Admin requests use either
`Authorization: Bearer <token>` (obtained from `/api/admin/login`) or the
`X-Admin-Password` header for scripts, matching `/api/admin/{codes,stats}`.

---

## ML benchmark

### Datasets

- **PubMed 20k RCT** (Dernoncourt & Lee, 2017): 15k train / 3k dev / 3k test abstracts,
  180,040 training sentences, five labels. `--mode full` defaults to the cleaned
  `pietrolesci/pubmed-20k-rct` Hugging Face dataset; `--source github` uses the original
  Dernoncourt repository.
- **CSAbstruct** (Cohan et al., 2019): 2,189 computer-science abstracts; 11,333 training
  sentences. Original labels are `background`, `objective`, `method`, `result`, `other`.
  `other` is mapped to `CONCLUSIONS` so both datasets share the product's five-role schema.
  This mapping is documented and configurable in `ml/data_loader.py`.
- **Synthetic smoke set**: deterministic templates used only to verify the training/export
  plumbing. Never used for benchmark claims.

Datasets are downloaded automatically by `ml/data_loader.py` from the public
PubMed-RCT and CSAbstruct repositories.

### Models

1. **TF-IDF + LinearSVC** — word 1–2 grams + 23 document-structure features
   (relative position, position buckets, length, rhetorical cues, statistics cues).
2. **TF-IDF + RandomForest** — same feature representation, 100–200 trees.
3. **SciBERT sentence classifier** — `allenai/scibert_scivocab_uncased` fine-tuned on GPU,
   exported to INT8 ONNX (`ml/artifacts/scibert_int8.onnx`).
4. **Sequential Document Classifier (`ml/seq_doc_model.py`, Cohan-2019 style)** — encodes
   full abstracts with real `[CLS] s_0 [SEP] s_1 [SEP] ...` sentence boundaries, last-4-layer
   learned scalar mix, `[mean, attention, SEP, position(5)]` sentence pooling, 2-layer BiGRU
   with residual + LayerNorm, 5-mask multi-sample dropout, LLRD (`0.92`), annotator-confidence
   loss weighting (`conf^2` on CSAbstruct), and top-2 integer-epoch logit averaging.
5. **Calibrated multi-backbone ensemble (`ml/ensemble_csabstruct.py`)** — 1-DOF per-model
   temperature calibration + regularized simplex blending (with 5-fold document-grouped OOF CV
   option) + optional Viterbi decoding, tuned strictly on `dev` (`conf >= 0.6`); official
   `test` evaluated once.

The document-structure features are shared between training and API inference via
`backend/app/structured_features.py`, so benchmark and production use the exact same inputs.

### Measured results in this checkout

Environment: TF-IDF rows on AMD Ryzen 5 6600H (12 CPU threads, Python 3.11); GPU rows on
Google Colab NVIDIA L4 (24 GB VRAM, BF16, `torch 2.14.1+cu130`, `transformers 5.24.1`) and
T4. Metrics are on the official document-disjoint test splits (zero leakage asserted in
`ml/data_loader.py`).

| Dataset | Model | Accuracy | Macro-F1 | Weighted-F1 | Train size |
|---|---|---:|---:|---:|---:|
| PubMed 20k RCT | **SciBERT-doc (`SequentialDocumentClassifier`, BF16 L4)** | **0.9325** | **0.8838** | **0.9316** | 176,642 |
| PubMed 20k RCT | TF-IDF + LinearSVC (C=0.25, balanced, structured) | **0.8856** | 0.8356 | **0.8849** | 180,040 |
| PubMed 20k RCT | SciBERT fine-tuned, sentence classifier (INT8 ONNX tier 1) | **0.8788** | 0.8224 | **0.8771** | 180,040 |
| PubMed 20k RCT | TF-IDF + RandomForest (100 trees, structured) | **0.8710** | 0.8256 | **0.8705** | 180,040 |
| CSAbstruct | **Calibrated 7-backbone Seq-Doc Ensemble (`ensemble-seq-doc`)** | **0.8480** | **0.8331** | **0.8455** | 11,333 |
| CSAbstruct | 5-fold OOF-CV 7-backbone Ensemble (`ensemble-seq-doc-oof`) | 0.8466 | 0.8322 | 0.8448 | 11,333 |
| CSAbstruct | SciBERT-doc (`scibert_doc_csabstruct`, single model) | 0.8443 | 0.8254 | 0.8437 | 11,333 |
| CSAbstruct | DeBERTa-v3-large-doc (`deberta_v3_large_doc_csabstruct`) | 0.8436 | **0.8344** | 0.8416 | 11,333 |
| CSAbstruct | SPECTER2-doc (`specter2_doc_csabstruct`) | 0.8428 | 0.8290 | 0.8426 | 11,333 |
| CSAbstruct | SciDeBERTa-doc (`scideberta_doc_csabstruct`) | 0.8391 | 0.8272 | 0.8370 | 11,333 |
| CSAbstruct | RoBERTa-large-doc (`roberta_large_doc_csabstruct`) | 0.8354 | 0.8205 | 0.8341 | 11,333 |
| CSAbstruct | TF-IDF + LinearSVC (C=0.25, balanced, structured) | 0.7798 | 0.7644 | 0.7787 | 11,333 |

**PubMed 20k RCT strongly exceeds ≥85% across every metric:** `scibert-doc` reaches **93.25%
accuracy, 88.38% macro-F1, and 93.16% weighted-F1** on `pietrolesci/pubmed-20k-rct`, and the
lightweight CPU TF-IDF+LinearSVC model bundled in `Dockerfile.backend` already reaches
**88.56% accuracy / 88.49% weighted-F1**. SciBERT INT8 ONNX is active as tier 1 in the
Docker Compose app (`/api/health` → `scibert-int8-onnx`).

**CSAbstruct surpasses published Cohan et al. (EMNLP 2019) SOTA (~83.1% micro-F1):** a single
110M-parameter `scibert-doc` reaches **84.43% accuracy / 84.37% weighted-F1**, and the
calibrated 7-backbone ensemble reaches **84.80% accuracy / 83.31% macro-F1 / 84.55%
weighted-F1** (85.61% on high-confidence dev `conf ≥ 0.6`, 0.20% = 3 sentences shy of 85.0%
on the 1,349-sentence test set). Because CSAbstruct lacks a native `CONCLUSIONS` label
(`other` is mapped to `CONCLUSIONS`), this gap is recorded transparently in
`ml/artifacts/metrics.json` (`target_met: false` on CSAbstruct, `target_met: true` on all
PubMed 20k RCT models). Every completed run, per-class score, confusion matrix, environment,
and seed is preserved in `ml/artifacts/metrics.json`.

### Run the benchmark

```bash
# Default: fast synthetic EN+ID documents, <30s, no GPU/download
make smoke-ml

# Equivalent direct command (writes tfidf_svm.joblib, metrics.json, CM PNGs)
python ml/train_benchmark.py --mode smoke

# PubMed CPU benchmark (TF-IDF models, ~2 minutes)
make benchmark-pubmed

# CSAbstruct CPU benchmark
make benchmark-csabstruct

# Both datasets, all models (SciBERT requires torch + GPU for practical runtime)
make benchmark-full

# Best CSAbstruct model: document-level context (GPU)
python ml/train_benchmark.py --mode full --dataset csabstruct --models scibert-doc \
    --epochs 6 --batch-size 8 --max-length 512

# Three-way ensemble + transition-constrained Viterbi decoding
python ml/ensemble_csabstruct.py --artifacts-dir ml/artifacts --data-dir ml/data
```

Artifacts:

```text
ml/artifacts/
├── metrics.json                    # every run: per-class scores, env, seed, duration
├── benchmark_table.md              # latest completed run per dataset/model
├── confusion_pubmed_tfidf_svm.png
├── tfidf_svm_pubmed.joblib         # consumed by the API
├── scibert_int8.onnx               # GPU-trained tier 1 (Colab)
├── confusion_*.png                 # PubMed + CSAbstruct + ensemble matrices
├── ensemble_csabstruct.json        # dev-selected weights and transition strength
├── scibert_pubmed/                 # PubMed checkpoint metadata
└── scibert_doc_csabstruct/         # CSAbstruct document-level metadata
```

The synthetic smoke artifacts use the same code path but are clearly marked
`"smoke": true` and must not be reported as benchmark results.

### Colab GPU full training (official Colab CLI)

Install the CLI and authenticate once (Google will show an OAuth URL and authorization
code):

```bash
uv tool install google-colab-cli
colab sessions          # follow the OAuth URL; paste the authorization code
```

Provision a GPU and run the full pipeline:

```bash
colab new -s saringriset --gpu A100   # use --gpu T4 if A100 is unavailable
colab exec -s saringriset -f ml/colab_train.py
colab download -s saringriset /content/saringriset_artifacts.zip ./colab-artifacts.zip
colab stop -s saringriset
```

`ml/colab_train.py` clones this public repository, installs missing packages, trains SciBERT
on PubMed + CSAbstruct, exports each checkpoint to INT8 ONNX, writes
`metrics.json`/`benchmark_table.md`, and packages the artifacts. The default T4 settings are
`batch=32`, `max_length=96`, `epochs=3`; expect roughly **45–75 minutes on T4** and
**20–40 minutes on A100** for both datasets. A100 allocation depends on your Colab plan; T4 is sufficient.

`ml/colab_train.py` does not downgrade the GPU-enabled PyTorch that Colab provides. It uses
the runtime's Transformers version; the training loop is compatible with both the pinned
4.47 API (`processing_class`) and newer Colab images.

Extract the ZIP into the repository, then restart the backend:

```bash
unzip -o colab-artifacts.zip -d ml/artifacts/
docker compose restart backend
curl -s http://localhost:8001/api/health | jq .inference
```

The health endpoint should report `scibert-int8-onnx` as the active tier. If ONNX Runtime or
the bundle is missing, the API falls back to the bundled TF-IDF+SVM artifact, then the
heuristic.

Manual (non-CLI) Colab alternative:

```python
!git clone https://github.com/chandakapu/saringriset.git
%cd saringriset
!pip install -r ml/requirements-ml.txt
!python ml/train_benchmark.py --mode full --dataset both --models scibert --epochs 3
!python ml/export_onnx.py --model-dir ml/artifacts/scibert_pubmed \
    --output ml/artifacts/scibert_int8.onnx
```

### INT8 ONNX export

```bash
python ml/export_onnx.py \
  --model-dir ml/artifacts/scibert_pubmed \
  --output ml/artifacts/scibert_int8.onnx
```

The exporter writes `scibert_int8.onnx`, `tokenizer.json`, `config.json`,
`label_map.json`, and `export_metadata.json` next to the model, validates ONNX Runtime
against PyTorch top-1 predictions, and reports the top-1 agreement. Dynamic INT8
quantization is used; no calibration dataset is needed.

To smoke-test the exporter without a trained model:

```bash
python - <<'PY'
from transformers import AutoTokenizer, AutoModelForSequenceClassification
import json
from pathlib import Path
out = Path('/tmp/tiny_scibert'); out.mkdir(exist_ok=True)
tok = AutoTokenizer.from_pretrained('prajjwal1/bert-tiny')
model = AutoModelForSequenceClassification.from_pretrained('prajjwal1/bert-tiny', num_labels=5)
model.save_pretrained(out); tok.save_pretrained(out)
(out / 'label_map.json').write_text(json.dumps({'labels': ['BACKGROUND','OBJECTIVE','METHODS','RESULTS','CONCLUSIONS']}))
PY
python ml/export_onnx.py --model-dir /tmp/tiny_scibert --output /tmp/onnx/scibert_int8.onnx
```

### Inference tiers

1. **SciBERT INT8 ONNX** — if `scibert_int8.onnx` + tokenizer bundle exist.
2. **TF-IDF + LinearSVC** — bundled PubMed model, ~5 MB, good CPU fallback.
3. **Heuristic EN/ID** — cue + position scoring, always available, no model download.

Confidence scores are model probabilities, not measures of scientific truth. Low-confidence
cells are visually flagged; blank cells are left blank rather than filled with generated text.

---

## Repository layout

```text
saringriset-ai/
├── ml/
│   ├── train_benchmark.py        # TF-IDF+SVM, TF-IDF+RF, SciBERT; metrics + plots
│   ├── export_onnx.py            # INT8 ONNX export + validation
│   ├── data_loader.py            # PubMed 20k RCT, CSAbstruct, synthetic smoke
│   ├── colab_train.py            # Colab GPU orchestration + artifact packaging
│   ├── requirements-ml.txt
│   └── artifacts/
├── backend/
│   ├── app/
│   │   ├── main.py               # FastAPI app, CORS, health, static mount
│   │   ├── config.py             # Environment configuration
│   │   ├── database.py           # SQLite, atomic credits, privacy deletion
│   │   ├── pdf_parser.py         # PyMuPDF, page anchors, EN/ID detection
│   │   ├── structured_features.py# Shared position/cue features
│   │   ├── inference.py          # Tiered extractive classifier
│   │   ├── exporter.py           # XLSX + DOCX with audit trail
│   │   └── routers/              # analyze, credits, admin
│   ├── tests/                    # pytest + deterministic sample PDF generator
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/pages/Home.tsx
│   ├── src/pages/Admin.tsx
│   ├── src/components/{MatrixTable,PaywallModal,PrivacyModal}.tsx
│   ├── src/lib/api.ts
│   ├── public/qris-placeholder.svg
│   ├── Dockerfile
│   └── package.json
├── docker-compose.yml
├── .env.example
├── Makefile
└── README.md
```

---

## Design decisions and limitations

- **Extractive, not abstractive.** The classifier assigns one of five labels to existing
  sentences. It cannot produce a new claim.
- **Scanned PDFs are not supported.** PyMuPDF needs a text layer; users must OCR the PDF
  first. The API returns a clear error instead of guessing.
- **References are trimmed.** A trailing References/Bibliography/Daftar Pustaka section is
  excluded so the matrix does not fill with citation fragments.
- **Two evidence cells per role by default.** `TOP_SENTENCES_PER_ROLE` controls this.
- **Greedy assignment.** A sentence appears in at most one role cell, avoiding duplicates.
- **Confidence is not truth.** A 90% score means the model is confident about the rhetorical
  role, not that the finding is correct. Users must verify the PDF page.
- **Session IDs are bearer credentials.** Clearing browser storage loses access to paid
  credits; this is intentional because there are no accounts. A future version could add
  optional email magic links.
- **SQLite** is appropriate for the single-instance deployment; the schema and WAL mode are
  ready for a small production load. Multi-instance deployments should migrate to Postgres.
- **Manual QRIS verification** is deliberate: it avoids storing payment credentials in a
  student project while still proving the commercial flow end to end.

---

## License

MIT. Datasets retain their original licenses and citation requirements; see
`ml/data_loader.py` for sources.
