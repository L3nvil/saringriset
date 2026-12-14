"""Dev-tuned ensemble for CSAbstruct.

Combines three complementary views of each sentence:

1. **document-level SciBERT** — sees the whole abstract with `[SEP]` boundaries;
2. **sentence-level SciBERT** — fine-tuned on individual sentences;
3. **TF-IDF + linear SVM** — lexical and document-position features.

The component probabilities are blended, then decoded with a Viterbi pass over a
label-transition matrix estimated from the training split.  Weights and the
transition strength are selected on the dev split; the official test split is
evaluated exactly once.  Results are appended to ``ml/artifacts/metrics.json``.
"""
from __future__ import annotations

import argparse
import itertools
import json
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

from data_loader import ROLES, DatasetSplit, load_bundle  # noqa: E402
from train_benchmark import (  # noqa: E402
    compute_metrics,
    environment_info,
    load_metrics,
    plot_confusion,
    save_metrics,
    utcnow,
    write_markdown_table,
)

ROLE_INDEX = {role: index for index, role in enumerate(ROLES)}


def _groups(split: DatasetSplit) -> list[list[int]]:
    buckets: dict[str, list[int]] = {}
    order: list[str] = []
    for index, paper_id in enumerate(split.paper_ids or [str(i) for i in range(len(split))]):
        key = str(paper_id)
        if key not in buckets:
            buckets[key] = []
            order.append(key)
        buckets[key].append(index)
    return [buckets[key] for key in order]


def _label_order(model_dir: Path, model: Any) -> list[int]:
    path = model_dir / "label_map.json"
    labels = None
    if path.exists():
        payload = json.loads(path.read_text())
        labels = payload.get("labels", payload) if isinstance(payload, dict) else payload
    if not labels:
        config_map = getattr(model.config, "id2label", {}) or {}
        labels = [config_map[index] for index in sorted(config_map)]
    order: list[int] = []
    for label in labels:
        role = str(label).upper()
        if role not in ROLE_INDEX:
            role = {"METHOD": "METHODS", "RESULT": "RESULTS", "OTHER": "CONCLUSIONS"}.get(role, role)
        order.append(ROLE_INDEX.get(role, len(ROLES) - 1))
    return order


def _reorder(probs: np.ndarray, order: list[int]) -> np.ndarray:
    aligned = np.zeros((probs.shape[0], len(ROLES)), dtype=np.float64)
    for source, target in enumerate(order):
        if source < probs.shape[1]:
            aligned[:, target] = probs[:, source]
    sums = aligned.sum(axis=1, keepdims=True)
    return np.divide(aligned, sums, out=np.full_like(aligned, 1 / len(ROLES)), where=sums > 0)


def document_probabilities(
    model_dir: Path,
    split: DatasetSplit,
    max_length: int = 512,
    batch_size: int = 1,
) -> np.ndarray:
    import torch
    from transformers import AutoModelForTokenClassification, AutoTokenizer

    tokenizer = AutoTokenizer.from_pretrained(str(model_dir), use_fast=True)
    model = AutoModelForTokenClassification.from_pretrained(str(model_dir))
    model.eval()
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model.to(device)
    order = _label_order(model_dir, model)
    result = np.zeros((len(split), len(ROLES)), dtype=np.float64)
    groups = _groups(split)

    with torch.inference_mode():
        for indices in groups:
            sentences = [split.sentences[i] for i in indices]
            lengths = [
                min(len(tokenizer(sentence, add_special_tokens=False)["input_ids"]), max_length - 2)
                for sentence in sentences
            ]
            windows: list[tuple[list[str], list[int]]] = []
            current_sentences: list[str] = []
            current_indices: list[int] = []
            used = 0
            for sentence, index, length in zip(sentences, indices, lengths):
                if current_sentences and used + length + 1 > max_length - 2:
                    windows.append((current_sentences, current_indices))
                    current_sentences, current_indices, used = [], [], 0
                current_sentences.append(sentence)
                current_indices.append(index)
                used += length + 1
            if current_sentences:
                windows.append((current_sentences, current_indices))

            for window_sentences, window_indices in windows:
                encoded = tokenizer(
                    window_sentences,
                    is_split_into_words=True,
                    truncation=True,
                    max_length=max_length,
                    return_tensors="pt",
                )
                logits = model(**{key: value.to(device) for key, value in encoded.items()}).logits
                probabilities = torch.softmax(logits[0], dim=-1).cpu().numpy()
                aligned = _reorder(probabilities, order)
                word_ids = encoded.word_ids()
                seen: set[int] = set()
                for position, word_id in enumerate(word_ids):
                    if word_id is not None and word_id not in seen and word_id < len(window_indices):
                        source = window_indices[word_id]
                        result[source] = aligned[position]
                        seen.add(word_id)
    return result


def sentence_probabilities(
    model_dir: Path,
    split: DatasetSplit,
    max_length: int = 128,
    batch_size: int = 64,
) -> np.ndarray:
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    tokenizer = AutoTokenizer.from_pretrained(str(model_dir), use_fast=True)
    model = AutoModelForSequenceClassification.from_pretrained(str(model_dir))
    model.eval()
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model.to(device)
    order = _label_order(model_dir, model)
    result = np.zeros((len(split), len(ROLES)), dtype=np.float64)
    with torch.inference_mode():
        for start in range(0, len(split.sentences), batch_size):
            batch = split.sentences[start : start + batch_size]
            encoded = tokenizer(
                batch,
                padding=True,
                truncation=True,
                max_length=max_length,
                return_tensors="pt",
            )
            logits = model(**{key: value.to(device) for key, value in encoded.items()}).logits
            probabilities = torch.softmax(logits, dim=-1).cpu().numpy()
            result[start : start + len(batch)] = _reorder(probabilities, order)
    sums = result.sum(axis=1, keepdims=True)
    return np.divide(result, sums, out=np.full_like(result, 1 / len(ROLES)), where=sums > 0)


def tfidf_probabilities(artifact_path: Path, split: DatasetSplit) -> np.ndarray:
    from app.inference import SklearnClassifier

    classifier = SklearnClassifier(artifact_path, language="en")
    result = np.zeros((len(split), len(ROLES)), dtype=np.float64)
    for indices in _groups(split):
        probabilities = classifier.predict_proba([split.sentences[i] for i in indices])
        result[indices] = probabilities
    return result


def transition_matrix(split: DatasetSplit, alpha: float = 1.0) -> tuple[np.ndarray, np.ndarray]:
    counts = np.full((len(ROLES), len(ROLES)), alpha, dtype=np.float64)
    starts = np.full(len(ROLES), alpha, dtype=np.float64)
    for indices in _groups(split):
        labels = [split.labels[index] for index in indices]
        starts[labels[0]] += 1
        for left, right in zip(labels, labels[1:]):
            counts[left, right] += 1
    row_sums = counts.sum(axis=1, keepdims=True)
    log_transition = np.log(counts / row_sums)
    log_start = np.log(starts / starts.sum())
    return log_transition, log_start


# The Viterbi recurrence above is intentionally kept simple.  The version below
# is the canonical DP implementation used for evaluation.
def viterbi_decode(
    probabilities: np.ndarray,
    log_transition: np.ndarray,
    log_start: np.ndarray,
    transition_weight: float,
) -> np.ndarray:
    if len(probabilities) == 0:
        return np.zeros(0, dtype=int)
    emission = np.log(np.clip(probabilities, 1e-12, 1.0))
    n_states = probabilities.shape[1]
    scores = emission[0] + transition_weight * log_start
    backpointers = np.zeros((len(probabilities), n_states), dtype=np.int16)
    for position in range(1, len(probabilities)):
        candidates = scores[:, None] + transition_weight * log_transition
        backpointers[position] = np.argmax(candidates, axis=0)
        scores = emission[position] + np.max(candidates, axis=0)
    path = [int(np.argmax(scores))]
    for position in range(len(probabilities) - 1, 0, -1):
        path.append(int(backpointers[position, path[-1]]))
    return np.asarray(path[::-1], dtype=int)


def decode_split(
    probabilities: np.ndarray,
    split: DatasetSplit,
    log_transition: np.ndarray,
    log_start: np.ndarray,
    transition_weight: float,
) -> np.ndarray:
    predicted = np.zeros(len(split), dtype=int)
    for indices in _groups(split):
        path = viterbi_decode(
            probabilities[indices], log_transition, log_start, transition_weight
        )
        predicted[indices] = path
    return predicted


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="CSAbstruct three-way ensemble.")
    parser.add_argument("--data-dir", default=str(SCRIPT_DIR / "data"))
    parser.add_argument("--artifacts-dir", default=str(SCRIPT_DIR / "artifacts"))
    parser.add_argument("--max-length", type=int, default=512)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--cache-probabilities", action="store_true")
    args = parser.parse_args(argv)

    started = time.perf_counter()
    artifacts_dir = Path(args.artifacts_dir).resolve()
    bundle = load_bundle("csabstruct", args.data_dir, download=False, seed=args.seed)
    print(json.dumps(bundle.summary(), indent=2))

    doc_dir = artifacts_dir / "scibert_doc_csabstruct"
    sent_dir = artifacts_dir / "scibert_csabstruct"
    tfidf_path = artifacts_dir / "tfidf_svm_csabstruct.joblib"
    for path in (doc_dir, sent_dir, tfidf_path):
        if not path.exists():
            raise FileNotFoundError(f"Missing ensemble component: {path}")

    print("[ensemble] extracting component probabilities …")
    dev_doc = document_probabilities(doc_dir, bundle.dev, args.max_length)
    test_doc = document_probabilities(doc_dir, bundle.test, args.max_length)
    dev_sent = sentence_probabilities(sent_dir, bundle.dev)
    test_sent = sentence_probabilities(sent_dir, bundle.test)
    dev_tfidf = tfidf_probabilities(tfidf_path, bundle.dev)
    test_tfidf = tfidf_probabilities(tfidf_path, bundle.test)
    if args.cache_probabilities:
        np.savez_compressed(
            artifacts_dir / "csabstruct_component_probabilities.npz",
            dev_doc=dev_doc,
            test_doc=test_doc,
            dev_sent=dev_sent,
            test_sent=test_sent,
            dev_tfidf=dev_tfidf,
            test_tfidf=test_tfidf,
        )

    log_transition, log_start = transition_matrix(bundle.train)
    components = {"doc": (dev_doc, test_doc), "sent": (dev_sent, test_sent), "tfidf": (dev_tfidf, test_tfidf)}
    best: dict[str, Any] | None = None
    for weights in _weight_grid(len(components)):
        dev_prob = sum(weight * components[name][0] for name, weight in zip(components, weights))
        for transition_weight in (0.0, 0.25, 0.5, 0.75, 1.0, 1.5):
            predicted = decode_split(dev_prob, bundle.dev, log_transition, log_start, transition_weight)
            metrics = compute_metrics(np.asarray(bundle.dev.labels), predicted)
            candidate = {
                "weights": dict(zip(components, weights)),
                "transition_weight": transition_weight,
                "dev_accuracy": metrics["accuracy"],
                "dev_macro_f1": metrics["macro_f1"],
            }
            if best is None or (
                candidate["dev_accuracy"], candidate["dev_macro_f1"]
            ) > (best["dev_accuracy"], best["dev_macro_f1"]):
                best = candidate
    assert best is not None
    print("[ensemble] best dev config:", json.dumps(best))

    test_prob = sum(best["weights"][name] * components[name][1] for name in components)
    test_pred = decode_split(
        test_prob, bundle.test, log_transition, log_start, best["transition_weight"]
    )
    test_metrics = compute_metrics(np.asarray(bundle.test.labels), test_pred)
    confusion_path = artifacts_dir / "confusion_csabstruct_ensemble.png"
    plotted = plot_confusion(
        np.asarray(bundle.test.labels), test_pred, confusion_path, "CSAbstruct — ensemble"
    )

    config = {
        "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "dataset": "csabstruct",
        "components": ["document-scibert", "sentence-scibert", "tfidf-svm"],
        "weights": best["weights"],
        "transition_weight": best["transition_weight"],
        "dev_accuracy": best["dev_accuracy"],
        "dev_macro_f1": best["dev_macro_f1"],
        "test_metrics": test_metrics,
        "transition_matrix": np.exp(log_transition).round(4).tolist(),
        "note": "Weights and transition strength selected on dev; test evaluated once.",
    }
    config_path = artifacts_dir / "ensemble_csabstruct.json"
    config_path.write_text(json.dumps(config, indent=2))

    payload = load_metrics(artifacts_dir / "metrics.json")
    payload["runs"].append(
        {
            "dataset": "csabstruct",
            "dataset_info": bundle.summary(),
            "model": "ensemble-doc-sent-tfidf",
            "seed": args.seed,
            "started_at": utcnow(),
            "finished_at": utcnow(),
            "train_size": len(bundle.train),
            "dev_size": len(bundle.dev),
            "test_size": len(bundle.test),
            "environment": environment_info(),
            "status": "completed",
            "metrics": test_metrics,
            "dev_metrics": {
                "accuracy": best["dev_accuracy"],
                "macro_f1": best["dev_macro_f1"],
            },
            "artifact": str(config_path.relative_to(REPO_ROOT)) if config_path.is_relative_to(REPO_ROOT) else str(config_path),
            "confusion_matrix": str(confusion_path.relative_to(REPO_ROOT)) if plotted and confusion_path.is_relative_to(REPO_ROOT) else (str(confusion_path) if plotted else None),
            "duration_seconds": round(time.perf_counter() - started, 2),
            "hyperparameters": {
                "weights": best["weights"],
                "transition_weight": best["transition_weight"],
                "max_length": args.max_length,
            },
            "smoke": False,
        }
    )
    save_metrics(artifacts_dir / "metrics.json", payload)
    write_markdown_table(artifacts_dir / "metrics.json", artifacts_dir / "benchmark_table.md")
    print(
        f"[ensemble] test accuracy={test_metrics['accuracy']:.4f} "
        f"macro-F1={test_metrics['macro_f1']:.4f} weighted-F1={test_metrics['weighted_f1']:.4f}"
    )
    print(f"[ensemble] config: {config_path}")
    return 0


def _weight_grid(n: int, step: float = 0.1):
    steps = round(1 / step)
    for combination in itertools.product(range(steps + 1), repeat=n):
        if sum(combination) != steps:
            continue
        yield tuple(value / steps for value in combination)


if __name__ == "__main__":
    raise SystemExit(main())
