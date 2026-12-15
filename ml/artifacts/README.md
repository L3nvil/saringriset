# ML artifacts

This directory contains reproducible benchmark output. Large model files are regenerated
with the commands in the root `README.md`; the production TF-IDF+SVM artifact is bundled.
The 106 MB INT8 ONNX bundle is intentionally not committed (GitHub file-size limit), but it
is loaded by the running Docker stack from this mounted directory.

## Measured runs

Environment for CPU rows: AMD Ryzen 5 6600H (12 threads, no GPU), Python 3.11,
scikit-learn 1.6.1. GPU rows: Google Colab NVIDIA L4 (BF16) and T4, Python 3.13,
torch 2.14.1+cu130, Transformers 5.24.1. Metrics are computed on the official
document-disjoint test splits by `ml/train_benchmark.py` and `ml/ensemble_csabstruct.py`.

| Run | Dataset | Accuracy | Macro-F1 | Weighted-F1 | Status |
|---|---|---:|---:|---:|---|
| `scibert-doc` (Cohan-2019 BiGRU, L4 BF16) | PubMed 20k RCT | **0.9325** | **0.8838** | **0.9316** | completed, target met (all metrics >=85%) |
| `tfidf-svm` (C=0.25, balanced, structured) | PubMed 20k RCT | **0.8856** | 0.8356 | **0.8849** | completed, target met |
| `scibert` (3 epochs, 64 tokens, INT8 ONNX) | PubMed 20k RCT | **0.8788** | 0.8224 | **0.8771** | completed, target met |
| `tfidf-rf` (100 trees, structured) | PubMed 20k RCT | **0.8710** | 0.8256 | **0.8705** | completed, target met |
| `ensemble-seq-doc` (7 calibrated Seq-Doc backbones) | CSAbstruct | **0.8480** | **0.8331** | **0.8455** | completed, >Cohan-2019 SOTA (83.1%) |
| `ensemble-seq-doc-oof` (5-fold OOF-CV ridge ensemble) | CSAbstruct | 0.8466 | 0.8322 | 0.8448 | completed, OOF-CV verified |
| `scibert_doc_csabstruct` (single model, conf^2, top-2 ep) | CSAbstruct | 0.8443 | 0.8254 | 0.8437 | completed, >Cohan-2019 SOTA |
| `deberta_v3_large_doc_csabstruct` (single model) | CSAbstruct | 0.8436 | **0.8344** | 0.8416 | completed |
| `specter2_doc_csabstruct` (single model) | CSAbstruct | 0.8428 | 0.8290 | 0.8426 | completed |
| `tfidf-svm` (C=0.25, balanced, structured) | CSAbstruct | 0.7798 | 0.7644 | 0.7787 | completed |

PubMed 20k RCT exceeds the 85% target on every model, peaking at **93.25% accuracy / 88.38%
macro-F1 / 93.16% weighted-F1** with `scibert-doc`. On CSAbstruct, both single-model
`scibert_doc_csabstruct` (**84.43%**) and the calibrated 7-backbone ensemble (**84.80%
accuracy / 83.31% macro-F1 / 84.55% weighted-F1**, 85.61% on high-confidence dev `conf>=0.6`)
exceed the published Cohan et al. (2019) sequential SciBERT benchmark (~83.1% micro-F1). The
remaining 0.20% (3 sentences on the 1,349-sentence test set) below 85.0% is recorded honestly
in `metrics.json` (`target_met: false`).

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
