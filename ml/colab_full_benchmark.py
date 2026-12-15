"""Reproducible GPU benchmark runner for Google Colab (PubMed 20k RCT + CSAbstruct).

Trains:
1. PubMed 20k RCT (pietrolesci/pubmed-20k-rct) SequentialDocumentClassifier
   (SciBERT with explicit [SEP] boundaries, mean/attn/SEP pooling, 2-layer BiGRU).
2. CSAbstruct diverse document-level suite across 6 distinct pretrained families
   (SciBERT, PubMed->CSAbstruct SciBERT transfer, SciDeBERTa-full, SPECTER2,
   DeBERTa-v3-large, RoBERTa-large, ELECTRA-large) with annotator-confidence
   loss weighting (conf_power=2.0), top-2 integer epoch snapshot averaging
   (--top-k-epochs 2), and clean dev selection (confs >= 0.6, zero test leakage).
3. Calibrated multi-backbone ensemble + confidence-weighted Viterbi decoding
   via ``ml/ensemble_csabstruct.py``.

Usage:
    python ml/colab_full_benchmark.py --stage all
    python ml/colab_full_benchmark.py --stage pubmed
    python ml/colab_full_benchmark.py --stage csabstruct
"""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import subprocess
import sys
import zipfile

os.environ["TOKENIZERS_PARALLELISM"] = "false"
os.environ["HF_HOME"] = "/content/hf"
os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
ARTIFACTS = str(REPO_ROOT / "ml" / "artifacts")
DATA = str(REPO_ROOT / "ml" / "data")


def run_stream(cmd: list[str]) -> int:
    print("\n>>> " + " ".join(cmd), flush=True)
    proc = subprocess.Popen(
        cmd,
        cwd=str(REPO_ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    assert proc.stdout is not None
    for line in proc.stdout:
        print(line, end="", flush=True)
    rc = proc.wait()
    if rc != 0:
        print(f"!!! COMMAND FAILED (rc={rc}): {' '.join(cmd)}", flush=True)
    return rc


def package_light_artifacts(output_zip: pathlib.Path) -> None:
    arts = pathlib.Path(ARTIFACTS)
    include: list[pathlib.Path] = []
    for pat in (
        "metrics.json",
        "benchmark_table.md",
        "ensemble_*.json",
        "confusion_*.png",
        "*/training_metrics.json",
        "*/seq_doc_config.json",
        "*/label_map.json",
        "*/dev_logits.npy",
        "*/test_logits.npy",
        "*/dev_probs.npy",
        "*/test_probs.npy",
    ):
        include.extend(arts.glob(pat))
    unique = sorted({p.resolve() for p in include if p.is_file()})
    output_zip.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for p in unique:
            zf.write(p, p.relative_to(arts))
    size_mb = output_zip.stat().st_size / (1024 * 1024)
    print(f"[package] wrote {len(unique)} files -> {output_zip} ({size_mb:.2f} MB)", flush=True)


def run_pubmed() -> None:
    pubmed_scibert = pathlib.Path(ARTIFACTS) / "scibert_doc_pubmed"
    if (pubmed_scibert / "model.pt").exists():
        print("[skip] scibert_doc_pubmed already trained.", flush=True)
        return
    run_stream(
        [
            sys.executable, "-u", "ml/train_benchmark.py",
            "--mode", "full",
            "--dataset", "pubmed",
            "--source", "hf",
            "--models", "scibert-doc",
            "--scibert-model", "allenai/scibert_scivocab_uncased",
            "--epochs", "2",
            "--batch-size", "16",
            "--grad-accum", "1",
            "--max-length", "512",
            "--learning-rate", "3e-5",
            "--conf-power", "0.0",
            "--dev-min-conf", "0.0",
            "--top-k-epochs", "1",
            "--seed", "42",
            "--artifacts-dir", ARTIFACTS,
            "--data-dir", DATA,
        ]
    )


def run_csabstruct() -> None:
    pubmed_scibert = pathlib.Path(ARTIFACTS) / "scibert_doc_pubmed"
    cs_runs = [
        # (slug, hf_model, lr, bs, ga, ep, seed, init_from)
        ("scibert_doc_csabstruct", "allenai/scibert_scivocab_uncased", "3e-5", "8", "1", "5", "42", None),
        (
            "scibert_pubmed_transfer_csabstruct",
            "allenai/scibert_scivocab_uncased",
            "2.5e-5",
            "8",
            "1",
            "5",
            "42",
            str(pubmed_scibert),
        ),
        ("scideberta_doc_csabstruct", "KISTI-AI/Scideberta-full", "2.5e-5", "8", "1", "5", "42", None),
        ("specter2_doc_csabstruct", "allenai/specter2_base", "3e-5", "8", "1", "5", "42", None),
        ("deberta_v3_large_doc_csabstruct", "microsoft/deberta-v3-large", "1.5e-5", "4", "2", "5", "42", None),
        ("roberta_large_doc_csabstruct", "FacebookAI/roberta-large", "1.5e-5", "4", "2", "5", "42", None),
        ("electra_large_doc_csabstruct", "google/electra-large-discriminator", "2e-5", "4", "2", "5", "42", None),
    ]

    succeeded: list[str] = []
    for slug, hf_model, lr, bs, ga, ep, seed, init_from in cs_runs:
        target = pathlib.Path(ARTIFACTS) / slug
        if (target / "test_logits.npy").exists():
            print(f"[skip] already completed: {slug}", flush=True)
            succeeded.append(slug)
            continue
        cmd = [
            sys.executable, "-u", "ml/train_benchmark.py",
            "--mode", "full",
            "--dataset", "csabstruct",
            "--models", "scibert-doc",
            "--scibert-model", hf_model,
            "--epochs", ep,
            "--batch-size", bs,
            "--grad-accum", ga,
            "--max-length", "512",
            "--learning-rate", lr,
            "--conf-power", "2.0",
            "--dev-min-conf", "0.6",
            "--top-k-epochs", "2",
            "--seed", seed,
            "--output-slug", slug,
            "--artifacts-dir", ARTIFACTS,
            "--data-dir", DATA,
            "--no-download",
            "--no-save-weights",
        ]
        if init_from and (pathlib.Path(init_from) / "model.pt").exists():
            cmd.extend(["--init-from", init_from])
        rc = run_stream(cmd)
        if rc == 0 and (target / "test_logits.npy").exists():
            succeeded.append(slug)

    print("\n=== CSABSTRUCT SINGLE-MODEL SUMMARY ===", flush=True)
    for slug in succeeded:
        d = json.loads((pathlib.Path(ARTIFACTS) / slug / "training_metrics.json").read_text())
        ds = d["dev_selected_metrics"]
        tm = d["test_metrics"]
        print(
            f"{slug:38s} | dev_sel: acc={ds['accuracy']:.4f} mf1={ds['macro_f1']:.4f} | "
            f"TEST: acc={tm['accuracy']:.4f} mf1={tm['macro_f1']:.4f} wf1={tm['weighted_f1']:.4f}",
            flush=True,
        )

    if len(succeeded) >= 2:
        run_stream(
            [
                sys.executable, "-u", "ml/ensemble_csabstruct.py",
                "--data-dir", DATA,
                "--artifacts-dir", ARTIFACTS,
                "--component-dirs", ",".join(succeeded),
                "--dev-min-conf", "0.6",
                "--model-name", "ensemble-seq-doc",
                "--output-json", "ensemble_csabstruct.json",
                "--output-cm", "confusion_csabstruct_ensemble.png",
            ]
        )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", default="all", choices=["all", "pubmed", "csabstruct"])
    parser.add_argument("--zip", default="/content/saringriset_benchmark_artifacts.zip")
    args = parser.parse_args()

    if args.stage in ("all", "pubmed"):
        run_pubmed()
        package_light_artifacts(pathlib.Path(args.zip))
    if args.stage in ("all", "csabstruct"):
        run_csabstruct()
        package_light_artifacts(pathlib.Path(args.zip))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
