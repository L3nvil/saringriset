"""Document-structure features shared by training and inference.

These features are intentionally cheap and fully deterministic: relative
position in the abstract, position bucket, sentence length, and a handful of
rhetorical cue flags.  They are concatenated with TF-IDF vectors by
``ml/train_benchmark.py`` and by ``app.inference.SklearnClassifier`` so the
benchmark and the production API use exactly the same representation.

The module has no FastAPI/PDF dependencies and is safe to import from the ML
environment (which adds ``backend/`` to ``sys.path``).
"""
from __future__ import annotations

import re
from typing import Sequence

import numpy as np

FEATURE_VERSION = 2

_RESULTS = re.compile(r"\b(results?|findings?)\b", re.IGNORECASE)
_METHODS = re.compile(
    r"\b(methods?|methodology|participants?|patients?|subjects?|respondents?|"
    r"questionnaire|survey|randomi[sz]ed|cohort|cross-sectional|data (were|was) collected|"
    r"sampling|inclusion|exclusion|interview)\b",
    re.IGNORECASE,
)
_CONCLUSIONS = re.compile(
    r"\b(conclusions?|in conclusion|we conclude|we recommend|future (research|studies)|"
    r"further (research|studies)|implications?|limitations?)\b",
    re.IGNORECASE,
)
_BACKGROUND = re.compile(
    r"\b(background|previous(ly)? (studies|research)|prior (studies|work)|"
    r"however|little is known|remains? (unclear|unknown)|is associated with)\b",
    re.IGNORECASE,
)
_OBJECTIVE = re.compile(
    r"\b(objectives?|aims?|purpose|we sought|this study (aimed|aims|was designed)|"
    r"the (aim|purpose|objective) of)\b",
    re.IGNORECASE,
)
_STATS = re.compile(
    r"(\bp\s*[<=>]\s*0?\.\d+|\b95\s*%?\s*(ci|confidence interval)|"
    r"\b(odds|hazard|risk) ratio\b)",
    re.IGNORECASE,
)
_EFFECT = re.compile(
    r"\b(increas(e|ed|ing)|decreas(e|ed|ing)|reduc(e|ed|tion)|higher|lower|"
    r"greater|improved?|worse|associated)\b",
    re.IGNORECASE,
)
_SIGNIFICANT = re.compile(r"\b(significant(ly)?|p\s*[<=>]\s*0?\.\d+)\b", re.IGNORECASE)
_YEAR = re.compile(r"\b(19|20)\d{2}\b")
_TABLE_FIGURE = re.compile(r"\b(table|figure|fig\.|tabel|gambar)\s*\d", re.IGNORECASE)
_WE = re.compile(r"\b(we|our)\b", re.IGNORECASE)
_PERCENT = re.compile(r"\d\s*%|\bpercent\b", re.IGNORECASE)

N_FEATURES = 23


def _groups(sentences: Sequence[str], paper_ids: Sequence[str] | None) -> list[list[int]]:
    if not paper_ids:
        return [list(range(len(sentences)))]
    groups: dict[str, list[int]] = {}
    order: list[str] = []
    for index, paper_id in enumerate(paper_ids):
        key = str(paper_id)
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(index)
    return [groups[key] for key in order]


def structured_features(
    sentences: Sequence[str],
    paper_ids: Sequence[str] | None = None,
) -> np.ndarray:
    """Return a dense ``(n_sentences, N_FEATURES)`` float32 matrix.

    When ``paper_ids`` is omitted (API inference), all sentences are treated as
    one document, which is correct because the engine classifies one paper at a
    time.
    """
    count = len(sentences)
    features = np.zeros((count, N_FEATURES), dtype=np.float32)
    if count == 0:
        return features
    for indices in _groups(sentences, paper_ids):
        total = len(indices)
        for offset, index in enumerate(indices):
            text = sentences[index]
            position = offset / max(total - 1, 1)
            length = max(len(text), 1)
            digits = sum(ch.isdigit() for ch in text)
            upper = sum(ch.isupper() for ch in text)
            row = features[index]
            row[0] = position
            row[1] = 1.0 if position < 0.16 else 0.0
            row[2] = 1.0 if 0.16 <= position < 0.34 else 0.0
            row[3] = 1.0 if 0.34 <= position < 0.62 else 0.0
            row[4] = 1.0 if 0.62 <= position < 0.84 else 0.0
            row[5] = 1.0 if position >= 0.84 else 0.0
            row[6] = min(len(text), 500) / 500.0
            row[7] = min(text.count(","), 10) / 10.0
            row[8] = 1.0 if _WE.search(text) else 0.0
            row[9] = 1.0 if _STATS.search(text) else 0.0
            row[10] = 1.0 if _RESULTS.search(text) else 0.0
            row[11] = 1.0 if _METHODS.search(text) else 0.0
            row[12] = 1.0 if _CONCLUSIONS.search(text) else 0.0
            row[13] = 1.0 if _BACKGROUND.search(text) else 0.0
            row[14] = 1.0 if _OBJECTIVE.search(text) else 0.0
            row[15] = digits / length
            row[16] = 1.0 if offset == 0 else 0.0
            row[17] = 1.0 if offset == total - 1 else 0.0
            row[18] = 1.0 if text.rstrip().endswith(":") else 0.0
            row[19] = 1.0 if _EFFECT.search(text) else 0.0
            row[20] = 1.0 if _SIGNIFICANT.search(text) else 0.0
            row[21] = min(len(_YEAR.findall(text)), 3) / 3.0
            row[22] = upper / length
    return features


FEATURE_NAMES = [
    "relative_position",
    "position_q1",
    "position_q2",
    "position_q3",
    "position_q4",
    "position_q5",
    "length_norm",
    "comma_density",
    "we_our",
    "statistic",
    "results_cue",
    "methods_cue",
    "conclusions_cue",
    "background_cue",
    "objective_cue",
    "digit_ratio",
    "is_first",
    "is_last",
    "ends_colon",
    "effect_cue",
    "significance_cue",
    "year_cue",
    "uppercase_ratio",
]
assert len(FEATURE_NAMES) == N_FEATURES
