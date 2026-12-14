"""Fast ML pipeline tests (no GPU, no dataset download)."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml"))
sys.path.insert(0, str(ROOT / "backend"))

from data_loader import (  # noqa: E402
    DatasetSplit,
    load_synthetic,
    parse_csabstruct_file,
    parse_pubmed_file,
)
from train_benchmark import compute_metrics, parse_args, train_tfidf  # noqa: E402


def test_synthetic_bundle_is_balanced_deterministic_and_doc_disjoint():
    first = load_synthetic(sizes=(100, 20, 20), seed=7)
    second = load_synthetic(sizes=(100, 20, 20), seed=7)
    assert first.train.sentences == second.train.sentences
    counts = first.train.label_counts()
    assert set(counts) == {"BACKGROUND", "OBJECTIVE", "METHODS", "RESULTS", "CONCLUSIONS"}
    assert len(set(counts.values())) == 1
    assert len(first.train) == 100
    train_ids = set(first.train.paper_ids)
    dev_ids = set(first.dev.paper_ids)
    test_ids = set(first.test.paper_ids)
    assert train_ids.isdisjoint(dev_ids)
    assert train_ids.isdisjoint(test_ids)
    assert dev_ids.isdisjoint(test_ids)
    # Documents alternate between English and Indonesian and contain all five roles.
    assert any("id" in doc_id for doc_id in train_ids)
    assert any("en" in doc_id for doc_id in train_ids)


def test_pubmed_tab_format_parser(tmp_path):
    fixture = tmp_path / "mini.txt"
    fixture.write_text(
        "###111\n"
        "BACKGROUND\tPrevious studies remain limited.\n"
        "OBJECTIVE\tThis study aimed to test the intervention.\n"
        "METHODS\tWe randomized 120 participants.\n"
        "RESULTS\tResults showed a significant improvement.\n"
        "CONCLUSIONS\tIn conclusion, the intervention was effective.\n"
        "###222\n"
        "RESULTS\tA second abstract result sentence.\n",
        encoding="utf-8",
    )
    split = parse_pubmed_file(fixture)
    assert isinstance(split, DatasetSplit)
    assert len(split) == 6
    assert split.labels[0] == 0
    assert split.paper_ids[-1] == "222"


def test_csabstruct_duplicate_abstract_ids_become_unique_documents(tmp_path):
    fixture = tmp_path / "mini_cs.jsonl"
    lines = [
        '{"abstract_id": 0, "sentences": ["Background one.", "Method one."], "labels": ["background", "method"]}',
        '{"abstract_id": 0, "sentences": ["Result two.", "Other two."], "labels": ["result", "other"]}',
    ]
    fixture.write_text("\n".join(lines), encoding="utf-8")
    split = parse_csabstruct_file(fixture)
    assert len(split) == 4
    assert len(set(split.paper_ids)) == 2
    assert split.labels == [0, 2, 3, 4]


def test_metrics_are_computed_from_arrays():
    y_true = np.array([0, 1, 2, 3, 4, 0, 1, 2, 3, 4])
    y_pred = y_true.copy()
    metrics = compute_metrics(y_true, y_pred)
    assert metrics["accuracy"] == 1.0
    assert metrics["macro_f1"] == 1.0
    assert metrics["target_met"] is True
    assert metrics["per_class"]["BACKGROUND"]["support"] == 2


def test_tfidf_pipeline_smoke(tmp_path):
    bundle = load_synthetic(sizes=(300, 60, 60), seed=42)
    args = parse_args(
        [
            "--dataset",
            "synthetic",
            "--models",
            "tfidf-svm",
            "--artifacts-dir",
            str(tmp_path),
        ]
    )
    result = train_tfidf(bundle, "tfidf-svm", tmp_path, args)
    assert result["status"] == "completed"
    assert result["metrics"]["accuracy"] >= 0.8
    assert result["metrics"]["target_met"] is True
    assert (tmp_path / "tfidf_svm_synthetic.joblib").exists()
