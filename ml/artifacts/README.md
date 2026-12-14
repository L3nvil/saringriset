# ML artifacts

This directory contains reproducible benchmark output. Large model files are regenerated
with the commands in the root `README.md`; the production TF-IDF+SVM artifact is bundled.

## Current measured runs

Environment: AMD Ryzen 5 6600H (12 threads, no GPU), Python 3.11, scikit-learn 1.6.1.
Metrics are computed on the official test splits by `ml/train_benchmark.py`.

| Run | Dataset | Accuracy | Macro-F1 | Weighted-F1 | Status |
|---|---|---:|---:|---:|---|
| `tfidf-svm` (C=0.25, balanced, structured) | PubMed 20k RCT | 0.8856 | 0.8356 | 0.8849 | completed |
| `tfidf-rf` (100 trees, structured) | PubMed 20k RCT | 0.8710 | 0.8256 | 0.8705 | completed |
| `tfidf-svm` (C=0.25, balanced, structured) | CSAbstruct | 0.7287 | 0.7388 | 0.7293 | completed |
| `scibert` | PubMed / CSAbstruct | — | — | — | run on Colab GPU |

`metrics.json` contains every run with per-class precision/recall/F1, support, environment,
seed, duration, and artifact paths. `benchmark_table.md` is the latest completed run per
dataset/model.

## Files

- `metrics.json` — full run history.
- `benchmark_table.md` — compact table generated from `metrics.json`.
- `confusion_*.png` — test-set confusion matrices.
- `tfidf_svm_pubmed.joblib` — production tier-2 artifact (TF-IDF vocabulary + LinearSVC +
  structured-feature flag).
- `scibert_pubmed/`, `scibert_int8.onnx` — produced by the Colab workflow, not committed.

## Regenerate

```bash
make smoke-ml           # synthetic plumbing check
make benchmark-pubmed   # ~2 min on CPU
make benchmark-csabstruct
python ml/train_benchmark.py --dataset pubmed --models scibert --epochs 3   # GPU
python ml/export_onnx.py --model-dir ml/artifacts/scibert_pubmed --output ml/artifacts/scibert_int8.onnx
```

Do not report synthetic smoke results as benchmark results. They are marked
`"smoke": true` in `metrics.json`.
