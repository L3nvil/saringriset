"""Unit tests for the CSAbstruct ensemble decoder."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml"))
sys.path.insert(0, str(ROOT / "backend"))

from data_loader import DatasetSplit  # noqa: E402
from ensemble_csabstruct import (  # noqa: E402
    _reorder,
    _weight_grid,
    decode_split,
    transition_matrix,
    viterbi_decode,
)


def test_weight_grid_sums_to_one():
    weights = list(_weight_grid(3))
    assert len(weights) == 66
    assert all(abs(sum(item) - 1.0) < 1e-9 for item in weights)


def test_reorder_maps_model_labels_to_canonical_roles():
    probabilities = np.array([[0.1, 0.2, 0.3, 0.2, 0.2]])
    # Model order: BACKGROUND, OBJECTIVE, METHODS, RESULTS, CONCLUSIONS.
    assert np.allclose(_reorder(probabilities, [0, 1, 2, 3, 4]), probabilities)
    # Swap first two source columns.
    reordered = _reorder(probabilities, [1, 0, 2, 3, 4])
    assert np.allclose(reordered[0], [0.2, 0.1, 0.3, 0.2, 0.2])


def test_transition_matrix_and_viterbi_respect_order():
    split = DatasetSplit(
        sentences=["a", "b", "c", "d"],
        labels=[0, 1, 2, 3],
        paper_ids=["p1", "p1", "p1", "p1"],
    )
    log_transition, log_start = transition_matrix(split, alpha=0.001)
    assert log_transition.shape == (5, 5)
    probabilities = np.full((4, 5), 0.01)
    # No transition penalty: every independent argmax is CONCLUSIONS (4).
    probabilities[:, 4] = 0.9
    unconstrained = viterbi_decode(probabilities, log_transition, log_start, 0.0)
    assert list(unconstrained) == [4, 4, 4, 4]
    # A strong learned transition prior should recover 0 -> 1 -> 2 -> 3.
    constrained = viterbi_decode(probabilities, log_transition, log_start, 2.0)
    assert list(constrained) == [0, 1, 2, 3]
    assert list(decode_split(probabilities, split, log_transition, log_start, 2.0)) == [0, 1, 2, 3]
