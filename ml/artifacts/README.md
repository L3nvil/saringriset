# ML artifacts

This directory contains reproducible benchmark output. Large model files are regenerated
with the commands in the root `README.md`; the production TF-IDF+SVM artifact is bundled.
The 106 MB INT8 ONNX bundle is intentionally not committed (GitHub file-size limit), but it
is loaded by the running Docker stack from this mounted directory.

## Measured runs

Environment for CPU rows: AMD Ryzen 5 6600H (12 threads, no GPU), Python 3.11,
scikit-learn 1.6.1. SciBERT rows: NVIDIA T4, Python 3.13, torch 2.14.1+cu130,
Transformers 5.24.1. Metrics are computed on the official test splits by
`ml/train_benchmark.py`.

| Run | Dataset | Accuracy | Macro-F1 | Weighted-F1 | Status |
|---|---|---:|---:|---:|---|
| `tfidf-svm` (C=0.25, balanced, structured) | PubMed 20k RCT | 0.8856 | 0.8356 | 0.8849 | completed, target met |
| `scibert` (3 epochs, 64 tokens) | PubMed 20k RCT | 0.8788 | 0.8224 | 0.8771 | completed, target met |
| `tfidf-rf` (100 trees, structured) | PubMed 20k RCT | 0.8710 | 0.8256 | 0.8705 | completed |
| `scibert-doc` (6 epochs, 512 tokens) | CSAbstruct | 0.8095 | 0.7892 | 0.8083 | completed, below target |
| `ensemble-doc-sent-tfidf` (+ Viterbi) | CSAbstruct | 0.8354 | 0.8047 | 0.8318 | completed |
| `ensemble-large-multiseed` (2× RoBERTa-large + SciBERT + TF-IDF) | CSAbstruct | **0.8399** | 0.8147 | **0.8375** | completed, 83% gate met |
| `tfidf-svm` (C=0.25, balanced, structured) | CSAbstruct | 0.7798 | 0.7644 | 0.7787 | completed |
| `scibert` (8 epochs, 128 tokens) | CSAbstruct | 0.7606 | 0.7498 | 0.7591 | completed |

Confirmed gate: **83% hard gate**, with 85% retained as a stretch target. The large
multi-seed ensemble reaches 83.99% accuracy / 83.75% weighted-F1 and passes the gate. The
85% stretch is not met; published sequential SciBERT on CSAbstruct is ~83.1 micro-F1. The dataset has no `CONCLUSIONS` label, so `OTHER` is
mapped to `CONCLUSIONS` for the product's five-role schema, adding label noise. The gap is
recorded honestly in `metrics.json` (`target_met: false`, `gate_83_met: true`).

`metrics.json` contains every run with per-class precision/recall/F1, support, environment,
seed, duration, and artifact paths. `benchmark_table.md` is the latest completed run per
dataset/model.

## Files

- `metrics.json` — full run history.
- `benchmark_table.md` — compact table generated from `metrics.json`.
- `confusion_*.png` — test-set confusion matrices.
- `tfidf_svm_pubmed.joblib` — production tier-2 artifact (TF-IDF vocabulary + LinearSVC +
  structured-feature flag).
- `scibert_int8.onnx` + tokenizer/config/label_map — production tier-1 bundle (not
  committed; generated on Colab and mounted into Docker).
- `scibert_pubmed/`, `scibert_doc_csabstruct/` — checkpoint metadata and training metrics.

## Regenerate

```bash
make smoke-ml           # synthetic plumbing check
make benchmark-pubmed   # ~2 min on CPU
make benchmark-csabstruct
python ml/train_benchmark.py --dataset pubmed --models scibert --epochs 3 --batch-size 32 --max-length 64   # GPU
python ml/train_benchmark.py --dataset csabstruct --models scibert-doc --epochs 6 --batch-size 8 --max-length 512
python ml/export_onnx.py --model-dir ml/artifacts/scibert_pubmed --output ml/artifacts/scibert_int8.onnx
```

Do not report synthetic smoke results as benchmark results. They are marked
`"smoke": true` in `metrics.json`.
