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
from typing import Any, Sequence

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


def _softmax_np(logits: np.ndarray, temperature: float = 1.0) -> np.ndarray:
    scaled = np.asarray(logits, dtype=np.float64) / max(float(temperature), 1e-4)
    scaled = scaled - scaled.max(axis=1, keepdims=True)
    exp = np.exp(scaled)
    return exp / np.clip(exp.sum(axis=1, keepdims=True), 1e-12, None)


def fit_temperature(logits: np.ndarray, labels: np.ndarray, mask: np.ndarray | None = None) -> float:
    """Fit a single scalar temperature on dev (strictly 1 DOF) by minimizing NLL."""
    from scipy.optimize import minimize_scalar

    sub_logits = logits[mask] if mask is not None else logits
    sub_labels = labels[mask] if mask is not None else labels
    idx = np.arange(len(sub_labels))

    def nll(temp: float) -> float:
        probs = _softmax_np(sub_logits, temp)
        return float(-np.mean(np.log(np.clip(probs[idx, sub_labels], 1e-12, 1.0))))

    result = minimize_scalar(nll, bounds=(0.25, 4.0), method="bounded")
    return float(result.x) if result.success else 1.0


def transition_matrix(
    split: DatasetSplit,
    alpha: float = 1.0,
    use_confidences: bool = True,
) -> tuple[np.ndarray, np.ndarray]:
    counts = np.full((len(ROLES), len(ROLES)), alpha, dtype=np.float64)
    starts = np.full(len(ROLES), alpha, dtype=np.float64)
    confs = split.confidences if use_confidences else None
    for indices in _groups(split):
        labels = [split.labels[index] for index in indices]
        w_start = float(confs[indices[0]]) if confs is not None else 1.0
        starts[labels[0]] += w_start
        for pos in range(len(indices) - 1):
            left, right = labels[pos], labels[pos + 1]
            if confs is not None:
                weight = float(confs[indices[pos]]) * float(confs[indices[pos + 1]])
            else:
                weight = 1.0
            counts[left, right] += weight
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


def _blend_probs(
    probs_list: list[np.ndarray],
    weights: Sequence[float] | np.ndarray,
    mode: str = "linear",
) -> np.ndarray:
    if mode == "log":
        log_mix = sum(float(w) * np.log(np.clip(p, 1e-12, 1.0)) for w, p in zip(weights, probs_list))
        return _softmax_np(log_mix, temperature=1.0)
    mix = sum(float(w) * p for w, p in zip(weights, probs_list))
    row_sums = mix.sum(axis=1, keepdims=True)
    return np.divide(mix, row_sums, out=np.full_like(mix, 1.0 / len(ROLES)), where=row_sums > 0)


def _load_saved_component(path: Path) -> tuple[np.ndarray, np.ndarray, bool]:
    """Load saved (dev_arr, test_arr, is_logits) from a trained checkpoint directory."""
    if (path / "dev_logits.npy").exists() and (path / "test_logits.npy").exists():
        return (
            np.load(path / "dev_logits.npy").astype(np.float64),
            np.load(path / "test_logits.npy").astype(np.float64),
            True,
        )
    if (path / "dev_probs.npy").exists() and (path / "test_probs.npy").exists():
        return (
            np.load(path / "dev_probs.npy").astype(np.float64),
            np.load(path / "test_probs.npy").astype(np.float64),
            False,
        )
    raise FileNotFoundError(f"No dev/test logits or probs found in {path}")


def _optimize_weights_nll(
    dev_probs_list: list[np.ndarray],
    dev_labels: np.ndarray,
    mask: np.ndarray,
    mode: str,
    reg: float = 0.5,
) -> np.ndarray:
    """Fit non-negative simplex weights minimizing L2-regularized NLL on dev[mask]."""
    from scipy.optimize import minimize

    n = len(dev_probs_list)
    sub_probs = [p[mask] for p in dev_probs_list]
    sub_y = dev_labels[mask]
    idx = np.arange(len(sub_y))

    def objective(raw_w: np.ndarray) -> float:
        w = np.exp(raw_w - np.max(raw_w))
        w = w / w.sum()
        blended = _blend_probs(sub_probs, w, mode=mode)
        nll = float(-np.mean(np.log(np.clip(blended[idx, sub_y], 1e-12, 1.0))))
        # Ridge shrinkage toward uniform prevents collapsing onto noisy dev components.
        penalty = float(reg) * float(np.sum((w - 1.0 / n) ** 2))
        return nll + penalty

    res = minimize(objective, np.zeros(n, dtype=np.float64), method="BFGS")
    w = np.exp(res.x - np.max(res.x))
    w = w / w.sum()
    return w


def _select_strategy_oof(
    dev_raw_list: list[np.ndarray],
    is_logits_list: list[bool],
    dev_labels: np.ndarray,
    dev_mask: np.ndarray,
    dev_split: DatasetSplit,
    log_transition: np.ndarray,
    log_start: np.ndarray,
    n_folds: int = 5,
) -> tuple[str, str, float | None, float, float, dict[str, Any]]:
    """Select (strategy, blend_mode, reg, transition_weight) via document-grouped OOF CV on dev.

    Uses strictly proper OOF NLL to pick the weighting strategy and blend mode (preventing
    in-sample overfitting of simplex weights on small dev splits), then selects Viterbi
    transition strength by OOF macro-F1/accuracy on dev[dev_mask].
    """
    doc_groups = _groups(dev_split)
    k = max(2, min(n_folds, len(doc_groups)))
    fold_of_idx = np.zeros(len(dev_labels), dtype=int)
    for g_idx, indices in enumerate(doc_groups):
        for i in indices:
            fold_of_idx[i] = g_idx % k

    candidates: list[tuple[str, str, float | None]] = [
        ("uniform", "linear", None),
        ("uniform", "log", None),
        ("nll-reg-0.1", "linear", 0.1),
        ("nll-reg-0.1", "log", 0.1),
        ("nll-reg-0.5", "linear", 0.5),
        ("nll-reg-0.5", "log", 0.5),
        ("nll-reg-2.0", "linear", 2.0),
        ("nll-reg-2.0", "log", 2.0),
    ]

    sel_y = dev_labels[dev_mask]
    sel_idx = np.arange(len(sel_y))
    best_blend: tuple[float, str, str, float | None, np.ndarray] | None = None

    for strat_name, blend_mode, reg in candidates:
        oof_probs = np.zeros((len(dev_labels), len(ROLES)), dtype=np.float64)
        for fold in range(k):
            tr_m = dev_mask & (fold_of_idx != fold)
            va_m = fold_of_idx == fold
            if not np.any(tr_m) or not np.any(va_m):
                continue
            fold_tr_p: list[np.ndarray] = []
            fold_va_p: list[np.ndarray] = []
            for raw, is_logits in zip(dev_raw_list, is_logits_list):
                if is_logits:
                    t = fit_temperature(raw, dev_labels, tr_m)
                    fold_tr_p.append(_softmax_np(raw, t))
                    fold_va_p.append(_softmax_np(raw[va_m], t))
                else:
                    fold_tr_p.append(raw)
                    fold_va_p.append(raw[va_m])
            if reg is None:
                w = np.full(len(dev_raw_list), 1.0 / len(dev_raw_list), dtype=np.float64)
            else:
                w = _optimize_weights_nll(fold_tr_p, dev_labels, tr_m, blend_mode, reg=reg)
            oof_probs[va_m] = _blend_probs(fold_va_p, w, mode=blend_mode)
        oof_nll = float(-np.mean(np.log(np.clip(oof_probs[dev_mask][sel_idx, sel_y], 1e-12, 1.0))))
        if best_blend is None or oof_nll < best_blend[0]:
            best_blend = (oof_nll, strat_name, blend_mode, reg, oof_probs)

    assert best_blend is not None
    oof_nll, strat_name, blend_mode, reg, best_oof_probs = best_blend

    best_tw = 0.0
    best_oof_metrics: dict[str, Any] | None = None
    best_tw_score: tuple[float, float] | None = None
    for tw in (0.0, 0.15, 0.3, 0.5):
        pred = decode_split(best_oof_probs, dev_split, log_transition, log_start, tw)
        m = compute_metrics(sel_y, pred[dev_mask])
        sc = (round(0.5 * (m["accuracy"] + m["macro_f1"]), 6), m["accuracy"])
        if best_tw_score is None or sc > best_tw_score:
            best_tw_score = sc
            best_tw = tw
            best_oof_metrics = {
                "n": int(dev_mask.sum()),
                "oof_nll": round(oof_nll, 4),
                "accuracy": m["accuracy"],
                "macro_f1": m["macro_f1"],
                "weighted_f1": m["weighted_f1"],
            }
    assert best_oof_metrics is not None
    return strat_name, blend_mode, reg, best_tw, oof_nll, best_oof_metrics


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="CSAbstruct calibrated multi-backbone ensemble.")
    parser.add_argument("--data-dir", default=str(SCRIPT_DIR / "data"))
    parser.add_argument("--artifacts-dir", default=str(SCRIPT_DIR / "artifacts"))
    parser.add_argument(
        "--component-dirs",
        default=None,
        help="Comma-separated trained model directories containing dev/test logits or probs.",
    )
    parser.add_argument("--include-tfidf", action="store_true", help="Also include tfidf_svm_csabstruct.joblib.")
    parser.add_argument("--dev-min-conf", type=float, default=0.6, help="Min dev annotator conf for calibration & tuning.")
    parser.add_argument("--model-name", default="ensemble-seq-doc", help="Model name recorded in metrics.json.")
    parser.add_argument("--output-json", default="ensemble_csabstruct.json")
    parser.add_argument("--output-cm", default="confusion_csabstruct_ensemble.png")
    parser.add_argument("--max-length", type=int, default=512)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--cache-probabilities", action="store_true")
    args = parser.parse_args(argv)

    started = time.perf_counter()
    artifacts_dir = Path(args.artifacts_dir).resolve()
    bundle = load_bundle("csabstruct", args.data_dir, download=False, seed=args.seed)
    print(json.dumps(bundle.summary(), indent=2))

    dev_labels = np.asarray(bundle.dev.labels, dtype=int)
    test_labels = np.asarray(bundle.test.labels, dtype=int)
    if bundle.dev.confidences is not None and args.dev_min_conf > 0.0:
        dev_mask = np.asarray(bundle.dev.confidences, dtype=np.float64) >= (args.dev_min_conf - 1e-6)
    else:
        dev_mask = np.ones(len(dev_labels), dtype=bool)

    comp_names: list[str] = []
    dev_raw_list: list[np.ndarray] = []
    is_logits_list: list[bool] = []
    dev_probs_list: list[np.ndarray] = []
    test_probs_list: list[np.ndarray] = []
    temperatures: dict[str, float] = {}

    if args.component_dirs:
        dirs = [Path(item.strip()) for item in args.component_dirs.split(",") if item.strip()]
        for comp_dir in dirs:
            resolved = comp_dir if comp_dir.is_absolute() else (artifacts_dir / comp_dir)
            if not resolved.exists():
                resolved = comp_dir.resolve()
            dev_arr, test_arr, is_logits = _load_saved_component(resolved)
            name = resolved.name
            if is_logits:
                temp = fit_temperature(dev_arr, dev_labels, dev_mask)
                dev_p = _softmax_np(dev_arr, temp)
                test_p = _softmax_np(test_arr, temp)
            else:
                temp = 1.0
                dev_p = dev_arr
                test_p = test_arr
            comp_names.append(name)
            dev_raw_list.append(dev_arr)
            is_logits_list.append(is_logits)
            dev_probs_list.append(dev_p)
            test_probs_list.append(test_p)
            temperatures[name] = round(temp, 4)
            m_dev = compute_metrics(dev_labels[dev_mask], np.argmax(dev_p[dev_mask], axis=-1))
            print(
                f"  [comp] {name:30s} T={temp:.3f} | dev(conf>={args.dev_min_conf}): "
                f"acc={m_dev['accuracy']:.4f} mf1={m_dev['macro_f1']:.4f}"
            )
        if args.include_tfidf:
            tfidf_path = artifacts_dir / "tfidf_svm_csabstruct.joblib"
            if tfidf_path.exists():
                dev_t = tfidf_probabilities(tfidf_path, bundle.dev)
                test_t = tfidf_probabilities(tfidf_path, bundle.test)
                dev_log_t = np.log(np.clip(dev_t, 1e-12, 1.0))
                test_log_t = np.log(np.clip(test_t, 1e-12, 1.0))
                temp = fit_temperature(dev_log_t, dev_labels, dev_mask)
                dev_p = _softmax_np(dev_log_t, temp)
                test_p = _softmax_np(test_log_t, temp)
                comp_names.append("tfidf_svm")
                dev_raw_list.append(dev_log_t)
                is_logits_list.append(True)
                dev_probs_list.append(dev_p)
                test_probs_list.append(test_p)
                temperatures["tfidf_svm"] = round(temp, 4)
    else:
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
        comp_names = ["doc", "sent", "tfidf"]
        dev_raw_list = [dev_doc, dev_sent, dev_tfidf]
        is_logits_list = [False, False, False]
        dev_probs_list = [dev_doc, dev_sent, dev_tfidf]
        test_probs_list = [test_doc, test_sent, test_tfidf]
        temperatures = {name: 1.0 for name in comp_names}

    log_transition, log_start = transition_matrix(bundle.train, alpha=1.0, use_confidences=True)

    # Select weighting regularization, blend mode, and Viterbi transition strength
    # strictly via 5-fold document-grouped out-of-fold CV on dev[dev_mask] (zero test leakage).
    strategy, blend_mode, reg, transition_weight, oof_nll, oof_metrics = _select_strategy_oof(
        dev_raw_list,
        is_logits_list,
        dev_labels,
        dev_mask,
        bundle.dev,
        log_transition,
        log_start,
        n_folds=5,
    )
    if reg is None:
        weights = np.full(len(comp_names), 1.0 / len(comp_names), dtype=np.float64)
    else:
        weights = _optimize_weights_nll(dev_probs_list, dev_labels, dev_mask, blend_mode, reg=reg)

    dev_prob = _blend_probs(dev_probs_list, weights, mode=blend_mode)
    predicted_dev = decode_split(dev_prob, bundle.dev, log_transition, log_start, transition_weight)
    sel_metrics = compute_metrics(dev_labels[dev_mask], predicted_dev[dev_mask])
    full_metrics = compute_metrics(dev_labels, predicted_dev)
    best = {
        "strategy": strategy,
        "blend_mode": blend_mode,
        "reg": reg,
        "weights": {name: round(float(w), 4) for name, w in zip(comp_names, weights)},
        "weights_vec": weights.tolist(),
        "transition_weight": transition_weight,
        "dev_oof_nll": round(oof_nll, 4),
        "dev_oof": oof_metrics,
        "dev_selected": {
            "n": int(dev_mask.sum()),
            "min_conf": args.dev_min_conf,
            "accuracy": sel_metrics["accuracy"],
            "macro_f1": sel_metrics["macro_f1"],
            "weighted_f1": sel_metrics["weighted_f1"],
        },
        "dev_all": {
            "accuracy": full_metrics["accuracy"],
            "macro_f1": full_metrics["macro_f1"],
            "weighted_f1": full_metrics["weighted_f1"],
        },
    }
    print(
        "[ensemble] best OOF-CV dev config:",
        json.dumps(best, indent=2),
    )

    test_prob = _blend_probs(test_probs_list, best["weights_vec"], mode=best["blend_mode"])
    test_pred = decode_split(
        test_prob, bundle.test, log_transition, log_start, best["transition_weight"]
    )
    test_metrics = compute_metrics(test_labels, test_pred)
    confusion_path = artifacts_dir / args.output_cm
    plotted = plot_confusion(
        test_labels, test_pred, confusion_path, f"CSAbstruct — {args.model_name}"
    )

    config = {
        "generated_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "dataset": "csabstruct",
        "model": args.model_name,
        "components": comp_names,
        "temperatures": temperatures,
        "strategy": best["strategy"],
        "blend_mode": best["blend_mode"],
        "weights": best["weights"],
        "transition_weight": best["transition_weight"],
        "dev_oof": best["dev_oof"],
        "dev_selected": best["dev_selected"],
        "dev_all": best["dev_all"],
        "test_metrics": test_metrics,
        "transition_matrix": np.exp(log_transition).round(4).tolist(),
        "note": "Temperatures, ridge blend regularization, blend mode, and transition strength selected strictly via 5-fold document-grouped OOF CV on dev (conf>=0.6); official test evaluated once.",
    }
    config_path = artifacts_dir / args.output_json
    config_path.write_text(json.dumps(config, indent=2))

    payload = load_metrics(artifacts_dir / "metrics.json")
    payload["runs"].append(
        {
            "dataset": "csabstruct",
            "dataset_info": bundle.summary(),
            "model": args.model_name,
            "seed": args.seed,
            "started_at": utcnow(),
            "finished_at": utcnow(),
            "train_size": len(bundle.train),
            "dev_size": len(bundle.dev),
            "test_size": len(bundle.test),
            "environment": environment_info(),
            "status": "completed",
            "metrics": test_metrics,
            "dev_metrics": best["dev_all"],
            "dev_selected_metrics": best["dev_selected"],
            "artifact": str(config_path.relative_to(REPO_ROOT)) if config_path.is_relative_to(REPO_ROOT) else str(config_path),
            "confusion_matrix": str(confusion_path.relative_to(REPO_ROOT)) if plotted and confusion_path.is_relative_to(REPO_ROOT) else (str(confusion_path) if plotted else None),
            "duration_seconds": round(time.perf_counter() - started, 2),
            "hyperparameters": {
                "components": comp_names,
                "temperatures": temperatures,
                "blend_mode": best["blend_mode"],
                "weights": best["weights"],
                "transition_weight": best["transition_weight"],
                "dev_min_conf": args.dev_min_conf,
                "max_length": args.max_length,
            },
            "smoke": False,
        }
    )
    save_metrics(artifacts_dir / "metrics.json", payload)
    write_markdown_table(artifacts_dir / "metrics.json", artifacts_dir / "benchmark_table.md")
    print(
        f"[ensemble] TEST accuracy={test_metrics['accuracy']:.4f} "
        f"macro-F1={test_metrics['macro_f1']:.4f} weighted-F1={test_metrics['weighted_f1']:.4f} "
        f"target_met={test_metrics['target_met']}"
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
