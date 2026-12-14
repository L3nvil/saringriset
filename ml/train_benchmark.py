"""Reproducible benchmark for the five-role rhetorical classifier.

Models
------
1. TF-IDF (word 1–2 grams) + LinearSVC
2. TF-IDF + RandomForest
3. SciBERT fine-tuning (``allenai/scibert_scivocab_uncased`` by default)

Datasets
--------
PubMed 20k RCT, CSAbstruct, and a deterministic synthetic smoke set.

Every run appends a record (metrics, per-class scores, confusion-matrix path,
sample counts, seed, environment) to ``ml/artifacts/metrics.json`` and saves the
model artifact used by the API.  Training is single-run reproducible: re-running
with the same seed and dataset should give comparable results (hardware and
library versions can introduce small differences).

Examples
--------
    python ml/train_benchmark.py --dataset synthetic --models tfidf-svm --smoke
    python ml/train_benchmark.py --dataset pubmed --models tfidf-svm,tfidf-rf
    python ml/train_benchmark.py --dataset pubmed --models scibert --epochs 3
    python ml/train_benchmark.py --dataset both --models tfidf-svm,tfidf-rf,scibert
"""
from __future__ import annotations

import argparse
import inspect
import json
import os
import platform
import random
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))
sys.path.insert(0, str(REPO_ROOT / "backend"))

from data_loader import ROLES, DatasetBundle, DatasetSplit, load_bundle  # noqa: E402
from app.structured_features import FEATURE_VERSION, structured_features  # noqa: E402

DEFAULT_ARTIFACTS = SCRIPT_DIR / "artifacts"
DEFAULT_DATA = SCRIPT_DIR / "data"
MODEL_CHOICES = ("tfidf-svm", "tfidf-rf", "scibert", "scibert-doc")


# ---------------------------------------------------------------------------
# Utilities
# ---------------------------------------------------------------------------
def utcnow() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def set_seed(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    os.environ["PYTHONHASHSEED"] = str(seed)
    try:
        import torch

        torch.manual_seed(seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(seed)
    except Exception:
        pass


def git_commit() -> str | None:
    try:
        return (
            subprocess.check_output(
                ["git", "rev-parse", "--short", "HEAD"],
                cwd=REPO_ROOT,
                stderr=subprocess.DEVNULL,
                text=True,
            ).strip()
            or None
        )
    except Exception:
        return None


def environment_info() -> dict[str, Any]:
    info: dict[str, Any] = {
        "python": platform.python_version(),
        "platform": platform.platform(),
        "numpy": np.__version__,
    }
    try:
        import sklearn

        info["scikit_learn"] = sklearn.__version__
    except Exception:
        pass
    try:
        import torch

        info["torch"] = torch.__version__
        info["cuda"] = torch.cuda.is_available()
        if torch.cuda.is_available():
            info["gpu"] = torch.cuda.get_device_name(0)
    except Exception:
        pass
    try:
        import transformers

        info["transformers"] = transformers.__version__
    except Exception:
        pass
    return info


def stratified_subset(split: DatasetSplit, limit: int, seed: int) -> DatasetSplit:
    if len(split) <= limit:
        return split
    rng = random.Random(seed)
    by_label: dict[int, list[int]] = {}
    for index, label in enumerate(split.labels):
        by_label.setdefault(label, []).append(index)
    per_label = max(1, limit // max(len(by_label), 1))
    selected: list[int] = []
    for indices in by_label.values():
        selected.extend(rng.sample(indices, min(per_label, len(indices))))
    selected = sorted(selected[:limit])
    return DatasetSplit(
        sentences=[split.sentences[i] for i in selected],
        labels=[split.labels[i] for i in selected],
        paper_ids=[split.paper_ids[i] for i in selected],
    )


def compute_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, Any]:
    from sklearn.metrics import accuracy_score, classification_report, f1_score, precision_recall_fscore_support

    accuracy = float(accuracy_score(y_true, y_pred))
    macro_f1 = float(f1_score(y_true, y_pred, average="macro", zero_division=0))
    weighted_f1 = float(f1_score(y_true, y_pred, average="weighted", zero_division=0))
    precision, recall, f1, support = precision_recall_fscore_support(
        y_true, y_pred, labels=list(range(len(ROLES))), zero_division=0
    )
    per_class = {
        role: {
            "precision": round(float(precision[index]), 4),
            "recall": round(float(recall[index]), 4),
            "f1": round(float(f1[index]), 4),
            "support": int(support[index]),
        }
        for index, role in enumerate(ROLES)
    }
    report = classification_report(
        y_true,
        y_pred,
        labels=list(range(len(ROLES))),
        target_names=list(ROLES),
        zero_division=0,
        output_dict=True,
    )
    return {
        "accuracy": round(accuracy, 4),
        "macro_f1": round(macro_f1, 4),
        "weighted_f1": round(weighted_f1, 4),
        "per_class": per_class,
        "classification_report": report,
        "target_met": bool(accuracy >= 0.85 or macro_f1 >= 0.85),
        "target_definition": "accuracy >= 0.85 OR macro-F1 >= 0.85",
    }


def plot_confusion(
    y_true: np.ndarray,
    y_pred: np.ndarray,
    path: Path,
    title: str,
) -> bool:
    try:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        from sklearn.metrics import ConfusionMatrixDisplay, confusion_matrix
    except Exception as exc:  # pragma: no cover - optional dependency
        print(f"[plot] matplotlib tidak tersedia, confusion matrix tidak dibuat: {exc}")
        return False
    matrix = confusion_matrix(y_true, y_pred, labels=list(range(len(ROLES))))
    figure, axis = plt.subplots(figsize=(7.2, 6.2), dpi=160)
    display = ConfusionMatrixDisplay(confusion_matrix=matrix, display_labels=list(ROLES))
    display.plot(ax=axis, cmap="Greens", colorbar=False, values_format="d")
    axis.set_title(title, fontsize=12, pad=14)
    axis.set_xlabel("Predicted role", fontsize=9)
    axis.set_ylabel("Gold role", fontsize=9)
    plt.setp(axis.get_xticklabels(), rotation=28, ha="right", fontsize=8)
    plt.setp(axis.get_yticklabels(), fontsize=8)
    figure.tight_layout()
    path.parent.mkdir(parents=True, exist_ok=True)
    figure.savefig(path, bbox_inches="tight")
    plt.close(figure)
    return True


def load_metrics(path: Path, reset: bool = False) -> dict[str, Any]:
    if not reset and path.exists():
        try:
            payload = json.loads(path.read_text())
            if isinstance(payload, dict) and isinstance(payload.get("runs"), list):
                return payload
        except Exception:
            pass
    return {"schema_version": 1, "updated_at": utcnow(), "runs": []}


def save_metrics(path: Path, payload: dict[str, Any]) -> None:
    payload["updated_at"] = utcnow()
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, indent=2, ensure_ascii=False))
    temporary.replace(path)


def write_markdown_table(metrics_path: Path, output_path: Path) -> None:
    payload = json.loads(metrics_path.read_text())
    latest: dict[tuple[str, str], dict[str, Any]] = {}
    for run in payload.get("runs", []):
        if run.get("status") != "completed":
            continue
        latest[(run["dataset"], run["model"])] = run
    lines = [
        "| Dataset | Model | Accuracy | Macro-F1 | Weighted-F1 | Train samples | Artifact |",
        "|---|---|---:|---:|---:|---:|---|",
    ]
    for (dataset, model), run in sorted(latest.items()):
        metrics = run["metrics"]
        artifact = run.get("artifact", "")
        artifact_display = f"`{artifact}`" if artifact and (REPO_ROOT / artifact).exists() else "— (regenerate)"
        lines.append(
            f"| {dataset} | {model} | {metrics['accuracy']:.4f} | {metrics['macro_f1']:.4f} | "
            f"{metrics['weighted_f1']:.4f} | {run['train_size']:,} | {artifact_display} |"
        )
    lines.append("")
    lines.append(
        "Generated by `ml/train_benchmark.py`. Only completed runs are shown; see "
        "`metrics.json` for per-class scores, confusion matrices, and environment details."
    )
    output_path.write_text("\n".join(lines) + "\n")


# ---------------------------------------------------------------------------
# Classical models
# ---------------------------------------------------------------------------
def train_tfidf(
    bundle: DatasetBundle,
    model_name: str,
    artifacts_dir: Path,
    args: argparse.Namespace,
) -> dict[str, Any]:
    from joblib import dump
    from scipy import sparse
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.svm import LinearSVC

    started = time.perf_counter()
    max_features = 60_000 if model_name == "tfidf-rf" else args.max_features
    vectorizer = TfidfVectorizer(
        lowercase=True,
        strip_accents="unicode",
        ngram_range=(1, 2),
        min_df=2,
        max_df=0.95,
        max_features=max_features,
        sublinear_tf=True,
        token_pattern=r"(?u)\b\w\w+\b",
        dtype=np.float32,
    )
    if model_name == "tfidf-svm":
        classifier = LinearSVC(
            C=args.svm_c,
            class_weight=None if args.class_weight == "none" else "balanced",
            dual="auto",
            max_iter=5000,
            random_state=args.seed,
        )
    elif model_name == "tfidf-rf":
        classifier = RandomForestClassifier(
            n_estimators=args.rf_trees,
            min_samples_leaf=2,
            max_features="sqrt",
            n_jobs=-1,
            random_state=args.seed,
            class_weight=None if args.class_weight == "none" else "balanced_subsample",
        )
    else:  # pragma: no cover - guarded by CLI
        raise ValueError(model_name)

    print(f"[{bundle.name}/{model_name}] vectorising {len(bundle.train):,} sentences …")
    x_train_text = vectorizer.fit_transform(bundle.train.sentences)
    x_test_text = vectorizer.transform(bundle.test.sentences)
    x_dev_text = vectorizer.transform(bundle.dev.sentences)
    if args.structured_features:
        x_train = sparse.hstack(
            [x_train_text, structured_features(bundle.train.sentences, bundle.train.paper_ids)]
        ).tocsr()
        x_dev = sparse.hstack(
            [x_dev_text, structured_features(bundle.dev.sentences, bundle.dev.paper_ids)]
        ).tocsr()
        x_test = sparse.hstack(
            [x_test_text, structured_features(bundle.test.sentences, bundle.test.paper_ids)]
        ).tocsr()
    else:
        x_train, x_dev, x_test = x_train_text, x_dev_text, x_test_text
    print(f"[{bundle.name}/{model_name}] feature matrix {x_train.shape}, fitting …")
    classifier.fit(x_train, bundle.train.labels)
    print(f"[{bundle.name}/{model_name}] training done in {time.perf_counter() - started:.1f}s")

    dev_pred = classifier.predict(x_dev)
    dev_metrics = compute_metrics(np.asarray(bundle.dev.labels), np.asarray(dev_pred))
    test_pred = classifier.predict(x_test)
    test_metrics = compute_metrics(np.asarray(bundle.test.labels), np.asarray(test_pred))

    slug = f"{model_name.replace('-', '_')}_{bundle.name}"
    artifact_path = artifacts_dir / f"{slug}.joblib"
    dump(
        {
            "artifact_version": 2,
            "model": classifier,
            "vectorizer": vectorizer,
            "labels": list(ROLES),
            "language": "en",
            "dataset": bundle.name,
            "name": model_name,
            "uses_structured_features": bool(args.structured_features),
            "structured_feature_version": FEATURE_VERSION if args.structured_features else None,
            "metrics": test_metrics,
            "trained_at": utcnow(),
            "seed": args.seed,
        },
        artifact_path,
        compress=3,
    )
    matrix_path = artifacts_dir / f"confusion_{bundle.name}_{model_name.replace('-', '_')}.png"
    plotted = plot_confusion(
        np.asarray(bundle.test.labels),
        np.asarray(test_pred),
        matrix_path,
        f"{bundle.name} — {model_name}",
    )
    duration = time.perf_counter() - started
    return {
        "status": "completed",
        "metrics": test_metrics,
        "dev_metrics": dev_metrics,
        "artifact": str(artifact_path.relative_to(REPO_ROOT)) if artifact_path.is_relative_to(REPO_ROOT) else str(artifact_path),
        "confusion_matrix": str(matrix_path.relative_to(REPO_ROOT)) if plotted and matrix_path.is_relative_to(REPO_ROOT) else (str(matrix_path) if plotted else None),
        "duration_seconds": round(duration, 2),
        "hyperparameters": {
            "max_features": max_features,
            "ngram_range": [1, 2],
            "class_weight": args.class_weight,
            "structured_features": bool(args.structured_features),
            "structured_feature_version": FEATURE_VERSION if args.structured_features else None,
            "svm_c": args.svm_c if model_name == "tfidf-svm" else None,
            "rf_trees": args.rf_trees if model_name == "tfidf-rf" else None,
        },
    }


# ---------------------------------------------------------------------------
# SciBERT
# ---------------------------------------------------------------------------
class _TokenizedDataset:
    def __init__(self, sentences: list[str], labels: list[int], tokenizer, max_length: int) -> None:
        self.encodings = tokenizer(
            sentences,
            truncation=True,
            max_length=max_length,
            padding=False,
            return_tensors=None,
        )
        self.labels = labels

    def __len__(self) -> int:
        return len(self.labels)

    def __getitem__(self, index: int) -> dict[str, Any]:
        item = {key: value[index] for key, value in self.encodings.items()}
        item["labels"] = self.labels[index]
        return item


def _contextualized(split: DatasetSplit) -> DatasetSplit:
    """Prefix/append neighboring sentences so a sentence classifier sees context."""
    groups: dict[str, list[int]] = {}
    order: list[str] = []
    for index, paper_id in enumerate(split.paper_ids or [str(i) for i in range(len(split))]):
        key = str(paper_id)
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(index)
    sentences = [""] * len(split)
    for key in order:
        indices = groups[key]
        for position, index in enumerate(indices):
            previous = split.sentences[indices[position - 1]] if position > 0 else ""
            following = split.sentences[indices[position + 1]] if position + 1 < len(indices) else ""
            parts = [part for part in (previous, split.sentences[index], following) if part]
            sentences[index] = " [SEP] ".join(parts)
    return DatasetSplit(sentences=sentences, labels=list(split.labels), paper_ids=list(split.paper_ids))


def train_scibert(
    bundle: DatasetBundle,
    artifacts_dir: Path,
    args: argparse.Namespace,
) -> dict[str, Any]:
    started = time.perf_counter()
    try:
        import torch
        from sklearn.metrics import accuracy_score, f1_score
        from transformers import (
            AutoModelForSequenceClassification,
            AutoTokenizer,
            DataCollatorWithPadding,
            Trainer,
            TrainingArguments,
            set_seed as hf_set_seed,
        )
    except Exception as exc:
        return {
            "status": "skipped",
            "error": f"torch/transformers belum terpasang: {exc}",
            "duration_seconds": 0,
        }

    hf_set_seed(args.seed)
    torch.manual_seed(args.seed)
    train_split = bundle.train
    if args.max_train_samples:
        train_split = stratified_subset(train_split, args.max_train_samples, args.seed)
    dev_split = bundle.dev
    test_split = bundle.test
    if getattr(args, "context", False):
        train_split = _contextualized(train_split)
        dev_split = _contextualized(dev_split)
        test_split = _contextualized(test_split)
    print(
        f"[{bundle.name}/scibert] base={args.scibert_model} train={len(train_split):,} "
        f"context={bool(getattr(args, 'context', False))} epochs={args.epochs} "
        f"device={'cuda' if torch.cuda.is_available() else 'cpu'}"
    )

    tokenizer = AutoTokenizer.from_pretrained(args.scibert_model, use_fast=True)
    model = AutoModelForSequenceClassification.from_pretrained(
        args.scibert_model,
        num_labels=len(ROLES),
        ignore_mismatched_sizes=True,
        torch_dtype=torch.float32,
    )
    model = model.float()

    train_dataset = _TokenizedDataset(train_split.sentences, train_split.labels, tokenizer, args.max_length)
    dev_dataset = _TokenizedDataset(dev_split.sentences, dev_split.labels, tokenizer, args.max_length)
    test_dataset = _TokenizedDataset(test_split.sentences, test_split.labels, tokenizer, args.max_length)
    collator = DataCollatorWithPadding(tokenizer=tokenizer)

    def metrics_fn(evaluation) -> dict[str, float]:
        predictions = np.argmax(evaluation.predictions, axis=-1)
        return {
            "accuracy": float(accuracy_score(evaluation.label_ids, predictions)),
            "macro_f1": float(f1_score(evaluation.label_ids, predictions, average="macro", zero_division=0)),
            "weighted_f1": float(f1_score(evaluation.label_ids, predictions, average="weighted", zero_division=0)),
        }

    output_dir = artifacts_dir / f"scibert_{bundle.name}"
    checkpoint_dir = artifacts_dir / "checkpoints" / f"scibert_{bundle.name}"
    for directory in (output_dir, checkpoint_dir):
        if directory.exists():
            shutil.rmtree(directory)

    use_cuda = torch.cuda.is_available() and args.device != "cpu"
    steps_per_epoch = max(1, len(train_dataset) // max(1, args.batch_size))
    warmup_steps = max(1, int(steps_per_epoch * args.epochs * 0.1))
    training_kwargs: dict[str, Any] = {
        "output_dir": str(checkpoint_dir),
        "eval_strategy": "epoch",
        "save_strategy": "epoch",
        "logging_steps": args.logging_steps,
        "per_device_train_batch_size": args.batch_size,
        "per_device_eval_batch_size": args.batch_size * 2,
        "learning_rate": args.learning_rate,
        "num_train_epochs": args.epochs,
        "weight_decay": 0.01,
        "warmup_steps": warmup_steps,
        "load_best_model_at_end": True,
        "metric_for_best_model": "macro_f1",
        "greater_is_better": True,
        "save_total_limit": 1,
        "report_to": [],
        "seed": args.seed,
        "data_seed": args.seed,
        "fp16": use_cuda and getattr(args, "fp16", True),
        "use_cpu": not use_cuda,
        "dataloader_num_workers": 0,
        "remove_unused_columns": False,
        "save_safetensors": True,
    }
    # Transformers 5 renamed/removed a few dataclass fields.  Filter only
    # optional fields; every remaining argument is passed explicitly.
    training_params = inspect.signature(TrainingArguments.__init__).parameters
    training_kwargs = {key: value for key, value in training_kwargs.items() if key in training_params}
    training_args = TrainingArguments(**training_kwargs)
    trainer_kwargs: dict[str, Any] = {
        "model": model,
        "args": training_args,
        "train_dataset": train_dataset,
        "eval_dataset": dev_dataset,
        "data_collator": collator,
        "compute_metrics": metrics_fn,
    }
    trainer_params = inspect.signature(Trainer.__init__).parameters
    if "processing_class" in trainer_params:
        trainer_kwargs["processing_class"] = tokenizer
    elif "tokenizer" in trainer_params:
        trainer_kwargs["tokenizer"] = tokenizer
    trainer = Trainer(**trainer_kwargs)
    trainer.train()
    dev_result = trainer.evaluate(eval_dataset=dev_dataset)
    prediction = trainer.predict(test_dataset)
    test_pred = np.argmax(prediction.predictions, axis=-1)
    test_metrics = compute_metrics(np.asarray(test_split.labels), test_pred)

    trainer.save_model(str(output_dir))
    tokenizer.save_pretrained(str(output_dir))
    (output_dir / "label_map.json").write_text(json.dumps({"labels": list(ROLES)}, indent=2))
    (output_dir / "training_metrics.json").write_text(
        json.dumps(
            {
                "dataset": bundle.name,
                "base_model": args.scibert_model,
                "epochs": args.epochs,
                "max_length": args.max_length,
                "batch_size": args.batch_size,
                "learning_rate": args.learning_rate,
                "train_size": len(train_split),
                "dev_metrics": {key: value for key, value in dev_result.items() if key.startswith("eval_")},
                "test_metrics": test_metrics,
            },
            indent=2,
        )
    )
    if checkpoint_dir.exists():
        shutil.rmtree(checkpoint_dir, ignore_errors=True)

    matrix_path = artifacts_dir / f"confusion_{bundle.name}_scibert.png"
    plotted = plot_confusion(
        np.asarray(test_split.labels),
        test_pred,
        matrix_path,
        f"{bundle.name} — SciBERT",
    )
    duration = time.perf_counter() - started
    dev_metrics = {
        key.removeprefix("eval_"): round(float(value), 4)
        for key, value in dev_result.items()
        if key in {"eval_accuracy", "eval_macro_f1", "eval_weighted_f1"}
    }
    return {
        "status": "completed",
        "metrics": test_metrics,
        "dev_metrics": dev_metrics,
        "artifact": str(output_dir.relative_to(REPO_ROOT)) if output_dir.is_relative_to(REPO_ROOT) else str(output_dir),
        "confusion_matrix": str(matrix_path.relative_to(REPO_ROOT)) if plotted and matrix_path.is_relative_to(REPO_ROOT) else (str(matrix_path) if plotted else None),
        "duration_seconds": round(duration, 2),
        "hyperparameters": {
            "base_model": args.scibert_model,
            "epochs": args.epochs,
            "batch_size": args.batch_size,
            "max_length": args.max_length,
            "learning_rate": args.learning_rate,
            "train_size": len(train_split),
            "context": bool(getattr(args, "context", False)),
        },
    }


# ---------------------------------------------------------------------------
# Document-level SciBERT (sequential sentence classification)
# ---------------------------------------------------------------------------
def _grouped_documents(split: DatasetSplit) -> list[tuple[list[str], list[int]]]:
    groups: dict[str, list[int]] = {}
    order: list[str] = []
    for index, paper_id in enumerate(split.paper_ids or [str(i) for i in range(len(split))]):
        key = str(paper_id)
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(index)
    return [
        ([split.sentences[i] for i in groups[key]], [split.labels[i] for i in groups[key]])
        for key in order
    ]


def _document_examples(
    tokenizer,
    split: DatasetSplit,
    max_length: int,
) -> list[dict[str, Any]]:
    """Build one token-classification example per abstract window.

    SciBERT sees all sentences of an abstract with ``[SEP]`` boundaries.  The
    first sub-token of each sentence carries the sentence label; other tokens
    are ignored (``-100``).  Long abstracts are split into sentence windows so
    no test sentence is silently dropped.
    """
    examples: list[dict[str, Any]] = []
    for sentences, labels in _grouped_documents(split):
        lengths = [
            min(len(tokenizer(sentence, add_special_tokens=False)["input_ids"]), max_length - 2)
            for sentence in sentences
        ]
        window_sentences: list[str] = []
        window_labels: list[int] = []
        used = 0
        for sentence, label, length in zip(sentences, labels, lengths):
            if window_sentences and used + length + 1 > max_length - 2:
                examples.append(
                    _tokenize_document(tokenizer, window_sentences, window_labels, max_length)
                )
                window_sentences, window_labels, used = [], [], 0
            window_sentences.append(sentence)
            window_labels.append(label)
            used += length + 1
        if window_sentences:
            examples.append(_tokenize_document(tokenizer, window_sentences, window_labels, max_length))
    return [example for example in examples if example is not None]


def _tokenize_document(tokenizer, sentences: list[str], labels: list[int], max_length: int):
    encoded = tokenizer(
        sentences,
        is_split_into_words=True,
        truncation=True,
        max_length=max_length,
        padding=False,
        return_tensors=None,
    )
    word_ids = encoded.word_ids()
    token_labels = [-100] * len(encoded["input_ids"])
    seen: set[int] = set()
    for position, word_id in enumerate(word_ids):
        if word_id is not None and word_id not in seen and word_id < len(labels):
            token_labels[position] = labels[word_id]
            seen.add(word_id)
    if not seen:
        return None
    return {
        "input_ids": encoded["input_ids"],
        "attention_mask": encoded["attention_mask"],
        "labels": token_labels,
    }


class _TokenClassificationDataset:
    def __init__(self, examples: list[dict[str, Any]]) -> None:
        self.examples = examples

    def __len__(self) -> int:
        return len(self.examples)

    def __getitem__(self, index: int) -> dict[str, Any]:
        return self.examples[index]


def _training_arguments(
    TrainingArguments,
    output_dir: Path,
    args: argparse.Namespace,
    *,
    use_cuda: bool,
    steps_per_epoch: int,
) -> Any:
    warmup_steps = max(1, int(steps_per_epoch * args.epochs * 0.1))
    kwargs: dict[str, Any] = {
        "output_dir": str(output_dir),
        "eval_strategy": "epoch",
        "save_strategy": "epoch",
        "logging_steps": args.logging_steps,
        "per_device_train_batch_size": args.batch_size,
        "per_device_eval_batch_size": args.batch_size * 2,
        "learning_rate": args.learning_rate,
        "num_train_epochs": args.epochs,
        "weight_decay": 0.01,
        "warmup_steps": warmup_steps,
        "load_best_model_at_end": True,
        "metric_for_best_model": "macro_f1",
        "greater_is_better": True,
        "save_total_limit": 1,
        "report_to": [],
        "seed": args.seed,
        "data_seed": args.seed,
        "fp16": use_cuda and getattr(args, "fp16", True),
        "use_cpu": not use_cuda,
        "dataloader_num_workers": 0,
        "remove_unused_columns": False,
        "save_safetensors": True,
    }
    params = inspect.signature(TrainingArguments.__init__).parameters
    return TrainingArguments(**{key: value for key, value in kwargs.items() if key in params})


def train_scibert_doc(
    bundle: DatasetBundle,
    artifacts_dir: Path,
    args: argparse.Namespace,
) -> dict[str, Any]:
    started = time.perf_counter()
    try:
        import torch
        from sklearn.metrics import accuracy_score, f1_score
        from transformers import (
            AutoModelForTokenClassification,
            AutoTokenizer,
            DataCollatorForTokenClassification,
            Trainer,
            TrainingArguments,
            set_seed as hf_set_seed,
        )
    except Exception as exc:
        return {"status": "skipped", "error": f"torch/transformers belum terpasang: {exc}", "duration_seconds": 0}

    hf_set_seed(args.seed)
    torch.manual_seed(args.seed)
    train_split = bundle.train
    if args.max_train_samples:
        train_split = stratified_subset(train_split, args.max_train_samples, args.seed)
    print(
        f"[{bundle.name}/scibert-doc] base={args.scibert_model} docs={len(set(train_split.paper_ids)):,} "
        f"epochs={args.epochs} max_length={args.max_length}"
    )
    tokenizer = AutoTokenizer.from_pretrained(args.scibert_model, use_fast=True)
    model = AutoModelForTokenClassification.from_pretrained(
        args.scibert_model,
        num_labels=len(ROLES),
        ignore_mismatched_sizes=True,
        torch_dtype=torch.float32,
    )
    model = model.float()
    train_examples = _document_examples(tokenizer, train_split, args.max_length)
    dev_examples = _document_examples(tokenizer, bundle.dev, args.max_length)
    test_examples = _document_examples(tokenizer, bundle.test, args.max_length)
    print(
        f"[{bundle.name}/scibert-doc] windows train={len(train_examples)} "
        f"dev={len(dev_examples)} test={len(test_examples)}"
    )
    train_dataset = _TokenClassificationDataset(train_examples)
    dev_dataset = _TokenClassificationDataset(dev_examples)
    test_dataset = _TokenClassificationDataset(test_examples)
    collator = DataCollatorForTokenClassification(tokenizer=tokenizer)

    def metrics_fn(evaluation) -> dict[str, float]:
        predictions, labels = evaluation.predictions, evaluation.label_ids
        if isinstance(predictions, tuple):
            predictions = predictions[0]
        predicted = np.argmax(predictions, axis=-1)
        mask = labels != -100
        return {
            "accuracy": float(accuracy_score(labels[mask], predicted[mask])),
            "macro_f1": float(f1_score(labels[mask], predicted[mask], average="macro", zero_division=0)),
            "weighted_f1": float(f1_score(labels[mask], predicted[mask], average="weighted", zero_division=0)),
        }

    output_dir = artifacts_dir / f"scibert_doc_{bundle.name}"
    checkpoint_dir = artifacts_dir / "checkpoints" / f"scibert_doc_{bundle.name}"
    for directory in (output_dir, checkpoint_dir):
        if directory.exists():
            shutil.rmtree(directory)
    use_cuda = torch.cuda.is_available() and args.device != "cpu"
    steps_per_epoch = max(1, len(train_dataset) // max(1, args.batch_size))
    training_args = _training_arguments(
        TrainingArguments, checkpoint_dir, args, use_cuda=use_cuda, steps_per_epoch=steps_per_epoch
    )
    trainer_kwargs: dict[str, Any] = {
        "model": model,
        "args": training_args,
        "train_dataset": train_dataset,
        "eval_dataset": dev_dataset,
        "data_collator": collator,
        "compute_metrics": metrics_fn,
    }
    trainer_params = inspect.signature(Trainer.__init__).parameters
    if "processing_class" in trainer_params:
        trainer_kwargs["processing_class"] = tokenizer
    elif "tokenizer" in trainer_params:
        trainer_kwargs["tokenizer"] = tokenizer
    trainer = Trainer(**trainer_kwargs)
    trainer.train()
    dev_result = trainer.evaluate(eval_dataset=dev_dataset)
    prediction = trainer.predict(test_dataset)
    logits = prediction.predictions[0] if isinstance(prediction.predictions, tuple) else prediction.predictions
    predicted = np.argmax(logits, axis=-1)
    mask = prediction.label_ids != -100
    test_metrics = compute_metrics(prediction.label_ids[mask], predicted[mask])
    trainer.save_model(str(output_dir))
    tokenizer.save_pretrained(str(output_dir))
    (output_dir / "label_map.json").write_text(json.dumps({"labels": list(ROLES)}, indent=2))
    (output_dir / "training_metrics.json").write_text(
        json.dumps(
            {
                "dataset": bundle.name,
                "base_model": args.scibert_model,
                "task": "token-classification",
                "epochs": args.epochs,
                "max_length": args.max_length,
                "batch_size": args.batch_size,
                "learning_rate": args.learning_rate,
                "train_windows": len(train_examples),
                "dev_metrics": {key: value for key, value in dev_result.items() if key.startswith("eval_")},
                "test_metrics": test_metrics,
            },
            indent=2,
        )
    )
    if checkpoint_dir.exists():
        shutil.rmtree(checkpoint_dir, ignore_errors=True)
    matrix_path = artifacts_dir / f"confusion_{bundle.name}_scibert_doc.png"
    plotted = plot_confusion(
        prediction.label_ids[mask], predicted[mask], matrix_path, f"{bundle.name} — SciBERT document"
    )
    duration = time.perf_counter() - started
    dev_metrics = {
        key.removeprefix("eval_"): round(float(value), 4)
        for key, value in dev_result.items()
        if key in {"eval_accuracy", "eval_macro_f1", "eval_weighted_f1"}
    }
    return {
        "status": "completed",
        "metrics": test_metrics,
        "dev_metrics": dev_metrics,
        "artifact": str(output_dir.relative_to(REPO_ROOT)) if output_dir.is_relative_to(REPO_ROOT) else str(output_dir),
        "confusion_matrix": str(matrix_path.relative_to(REPO_ROOT)) if plotted and matrix_path.is_relative_to(REPO_ROOT) else (str(matrix_path) if plotted else None),
        "duration_seconds": round(duration, 2),
        "hyperparameters": {
            "base_model": args.scibert_model,
            "task": "document-token-classification",
            "epochs": args.epochs,
            "batch_size": args.batch_size,
            "max_length": args.max_length,
            "learning_rate": args.learning_rate,
            "train_windows": len(train_examples),
        },
    }


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Benchmark five-role rhetorical classifiers.")
    parser.add_argument("--mode", default="smoke", choices=["smoke", "full"], help="smoke = fast synthetic CPU check; full = real datasets")
    parser.add_argument("--dataset", default="pubmed", choices=["synthetic", "pubmed", "csabstruct", "both"])
    parser.add_argument("--models", default=None, help="Comma-separated: tfidf-svm,tfidf-rf,scibert,scibert-doc")
    parser.add_argument("--source", default=None, choices=["hf", "github"], help="PubMed source for --mode full (default: hf)")
    parser.add_argument("--data-dir", default=str(DEFAULT_DATA))
    parser.add_argument("--artifacts-dir", default=str(DEFAULT_ARTIFACTS))
    parser.add_argument("--limit", type=int, default=None, help="Max sentences per split (stratified).")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--svm-c", type=float, default=1.0)
    parser.add_argument("--max-features", type=int, default=100_000)
    parser.add_argument("--rf-trees", type=int, default=200)
    parser.add_argument("--class-weight", choices=["none", "balanced"], default="none")
    parser.add_argument(
        "--structured-features",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Append position/length/rhetorical-cue features to TF-IDF (default: on).",
    )
    parser.add_argument("--scibert-model", default="allenai/scibert_scivocab_uncased")
    parser.add_argument("--epochs", type=float, default=3.0)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--max-length", type=int, default=96)
    parser.add_argument("--learning-rate", type=float, default=2e-5)
    parser.add_argument("--max-train-samples", type=int, default=None)
    parser.add_argument("--device", choices=["auto", "cpu", "cuda"], default="auto")
    parser.add_argument("--no-fp16", action="store_false", dest="fp16", help="Disable FP16 (needed by DeBERTa-v3 on some stack versions).")
    parser.add_argument("--context", action="store_true", help="Sentence classifier sees previous and next sentence (for sentence-level SciBERT).")
    parser.add_argument("--logging-steps", type=int, default=100)
    parser.add_argument("--smoke", action="store_true", help="Deprecated alias for --mode smoke.")
    parser.add_argument("--no-download", action="store_true")
    parser.add_argument("--reset-metrics", action="store_true")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    mode = "smoke" if args.smoke else args.mode
    if args.models:
        models = [item.strip().lower() for item in args.models.split(",") if item.strip()]
    elif mode == "smoke":
        models = ["tfidf-svm", "tfidf-rf"]
    else:
        models = ["tfidf-svm", "tfidf-rf", "scibert"]
    invalid = [item for item in models if item not in MODEL_CHOICES]
    if invalid:
        print(f"Model tidak dikenal: {invalid}. Pilih {MODEL_CHOICES}.")
        return 2
    if mode == "smoke":
        args.limit = args.limit or 300
        args.epochs = min(args.epochs, 1.0)
        args.batch_size = min(args.batch_size, 8)
        if any(model.startswith("scibert") for model in models):
            print("[smoke] Warning: SciBERT in smoke mode will exceed the 30s CPU target.")
        print("[smoke] synthetic EN+ID documents, one epoch. Pipeline check only, not a benchmark claim.")
        args.dataset = "synthetic"
        args.source = "github"
    else:
        args.source = args.source or "hf"

    artifacts_dir = Path(args.artifacts_dir).resolve()
    data_dir = Path(args.data_dir).resolve()
    artifacts_dir.mkdir(parents=True, exist_ok=True)
    metrics_path = artifacts_dir / "metrics.json"
    metrics_payload = load_metrics(metrics_path, reset=args.reset_metrics)

    datasets = ["synthetic"] if mode == "smoke" else (["pubmed", "csabstruct"] if args.dataset == "both" else [args.dataset])

    set_seed(args.seed)
    for dataset_name in datasets:
        try:
            bundle = load_bundle(
                dataset_name,
                data_dir,
                download=not args.no_download,
                limit=args.limit,
                seed=args.seed,
                source=args.source,
            )
        except Exception as exc:
            print(f"[data] Gagal memuat {dataset_name}: {exc}")
            return 2
        print(json.dumps(bundle.summary(), indent=2))
        for model_name in models:
            print(f"\n=== {dataset_name} / {model_name} ===")
            run: dict[str, Any] = {
                "dataset": dataset_name,
                "dataset_info": bundle.summary(),
                "model": model_name,
                "seed": args.seed,
                "started_at": utcnow(),
                "train_size": len(bundle.train),
                "dev_size": len(bundle.dev),
                "test_size": len(bundle.test),
                "environment": environment_info(),
                "git_commit": git_commit(),
                "mode": mode,
                "smoke": mode == "smoke",
            }
            try:
                if model_name == "scibert":
                    result = train_scibert(bundle, artifacts_dir, args)
                elif model_name == "scibert-doc":
                    result = train_scibert_doc(bundle, artifacts_dir, args)
                else:
                    result = train_tfidf(bundle, model_name, artifacts_dir, args)
            except Exception as exc:
                import traceback

                traceback.print_exc()
                result = {"status": "failed", "error": f"{type(exc).__name__}: {exc}", "duration_seconds": 0}
            run.update(result)
            run["finished_at"] = utcnow()
            metrics_payload["runs"].append(run)
            save_metrics(metrics_path, metrics_payload)
            if result.get("status") == "completed":
                if dataset_name == "synthetic" and model_name in {"tfidf-svm", "tfidf-rf"}:
                    source_artifact = artifacts_dir / f"{model_name.replace('-', '_')}_synthetic.joblib"
                    alias = artifacts_dir / f"{model_name.replace('-', '_')}.joblib"
                    if source_artifact.exists():
                        shutil.copy2(source_artifact, alias)
                metrics = result["metrics"]
                print(
                    f"[{dataset_name}/{model_name}] accuracy={metrics['accuracy']:.4f} "
                    f"macro-F1={metrics['macro_f1']:.4f} weighted-F1={metrics['weighted_f1']:.4f} "
                    f"({result['duration_seconds']:.1f}s)"
                )
            else:
                print(f"[{dataset_name}/{model_name}] {result.get('status')}: {result.get('error')}")

    write_markdown_table(metrics_path, artifacts_dir / "benchmark_table.md")
    print(f"\nMetrics: {metrics_path}")
    print(f"Table:   {artifacts_dir / 'benchmark_table.md'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
