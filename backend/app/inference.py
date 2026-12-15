"""Tiered, strictly extractive rhetorical-role inference.

Tier order (first available wins):

1. SciBERT INT8 ONNX exported by ``ml/export_onnx.py``;
2. TF-IDF + linear SVM / random forest trained by ``ml/train_benchmark.py``;
3. Transparent EN/ID cue + position heuristic (always available).

No tier generates text.  Every prediction is a probability distribution over
five rhetorical roles for an existing sentence, so the returned matrix can only
contain verbatim source sentences.
"""
from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Sequence

import numpy as np

from .config import settings
from .pdf_parser import ParsedPaper

ROLES: tuple[str, ...] = ("BACKGROUND", "OBJECTIVE", "METHODS", "RESULTS", "CONCLUSIONS")
ROLE_LABELS: dict[str, str] = {
    "BACKGROUND": "Latar Belakang",
    "OBJECTIVE": "Tujuan",
    "METHODS": "Metode",
    "RESULTS": "Hasil",
    "CONCLUSIONS": "Kesimpulan",
}
_ROLE_INDEX = {role: index for index, role in enumerate(ROLES)}
_ALIASES = {
    "background": "BACKGROUND",
    "introduction": "BACKGROUND",
    "objective": "OBJECTIVE",
    "aim": "OBJECTIVE",
    "purpose": "OBJECTIVE",
    "method": "METHODS",
    "methods": "METHODS",
    "methodology": "METHODS",
    "result": "RESULTS",
    "results": "RESULTS",
    "finding": "RESULTS",
    "findings": "RESULTS",
    "conclusion": "CONCLUSIONS",
    "conclusions": "CONCLUSIONS",
    "other": "CONCLUSIONS",
    "discussion": "CONCLUSIONS",
}


def normalize_role(label: Any) -> str:
    if isinstance(label, (int, np.integer)):
        index = int(label)
        if 0 <= index < len(ROLES):
            return ROLES[index]
    text = str(label).strip().upper()
    if text in ROLES:
        return text
    return _ALIASES.get(text.lower(), "CONCLUSIONS")


def _softmax(scores: np.ndarray, temperature: float = 1.0) -> np.ndarray:
    scores = np.asarray(scores, dtype=np.float64)
    if scores.ndim == 1:
        scores = scores.reshape(1, -1)
    scores = scores / max(temperature, 1e-6)
    scores = scores - scores.max(axis=1, keepdims=True)
    exp = np.exp(scores)
    return exp / np.clip(exp.sum(axis=1, keepdims=True), 1e-12, None)


# ---------------------------------------------------------------------------
# Heuristic tier
# ---------------------------------------------------------------------------
# Weighted regex cues.  Indonesian and English cues live side by side because
# the product targets Indonesian campuses while most papers are in English.
_CUES: dict[str, list[tuple[str, float]]] = {
    "BACKGROUND": [
        (r"\b(latar belakang|pendahuluan)\b", 3.0),
        (r"\b(previous(ly)? (studies|research)|prior (studies|work)|earlier studies)\b", 2.6),
        (r"\b(little is known|remains? (unclear|unknown|poorly)|is associated with|has been (shown|reported|associated))\b", 2.2),
        (r"\b(prevalence|burden|incidence|risk factor|public health|global|important|however|nevertheless)\b", 1.1),
        (r"\b(penelitian (sebelumnya|terdahulu)|belum (banyak )?diketahui|masih menjadi|berhubungan dengan|diketahui bahwa|namun|oleh karena itu|prevalensi|risiko)\b", 1.7),
        (r"\b(in recent years|over the past|worldwide|in indonesia|di indonesia)\b", 1.5),
    ],
    "OBJECTIVE": [
        (r"\b(we|this study|the present study|the current study)\s+(aimed|aims|sought|seek|set out|was designed|were designed)\b", 3.4),
        (r"\b(the (aim|objective|purpose|goal) of (this|the present|the current) (study|research|paper|work))\b", 3.4),
        (r"\b(to (evaluate|investigate|assess|examine|determine|explore|compare|identify|analyze|analyse))\b", 1.5),
        (r"\b(penelitian ini (bertujuan|dilakukan untuk|dirancang untuk)|tujuan (khusus )?(penelitian|studi|kajian) ini)\b", 3.4),
        (r"\b(tujuan|bertujuan|rumusan masalah|menganalisis|mengetahui|mengidentifikasi|mengevaluasi)\b", 2.4),
        (r"\b(we (report|present|describe|propose|introduce)|herein,? we)\b", 1.9),
    ],
    "METHODS": [
        (r"\b(we|they)\s+(conducted|performed|used|recruited|randomi[sz]ed|administered|collected|measured|analy[sz]ed|interviewed|surveyed)\b", 2.8),
        (r"\b(participants|patients|subjects|respondents|sample|sampling|inclusion|exclusion|questionnaire|survey|interviews?|randomi[sz]ed controlled|trial|cohort|cross-sectional|data (were|was) collected)\b", 1.8),
        (r"\b(method(s|ology)?|procedure|instrument|measurement|statistical analysis|regression|chi-square|t-test|anova)\b", 1.5),
        (r"\b(metode|metodologi|desain|rancangan|pendekatan (kuantitatif|kualitatif)|populasi|sampel|teknik (sampling|pengambilan)|instrumen|kuesioner|wawancara|observasi|dokumentasi|dianalisis|uji (statistik|validitas|reliabilitas|t|chi-square|regresi|korelasi)|pengumpulan data)\b", 2.2),
    ],
    "RESULTS": [
        (r"\b(results? (show|showed|indicate|indicated|suggest|suggested|reveal|revealed)|we (found|observed|identified)|was (significantly|found)|were (significantly|found))\b", 3.0),
        (r"\b(significant(ly)?|p\s*[<=>]\s*0?\.\d+|95%?\s*(ci|confidence interval)|odds ratio|hazard ratio|mean|median|percentage|increased|decreased|higher|lower)\b", 2.0),
        (r"\b(hasil( penelitian)?|menunjukkan|diperoleh( nilai)?|ditemukan|terdapat (perbedaan|hubungan|pengaruh)|berpengaruh signifikan|signifikan|sebesar|meningkat|menurun|lebih tinggi|lebih rendah|rerata|persentase)\b", 2.4),
        (r"\b(table\s+\d|figure\s+\d|tabel\s+\d|gambar\s+\d|as shown in)\b", 1.0),
    ],
    "CONCLUSIONS": [
        (r"\b(in conclusion|we conclude|conclusions?|these findings|our findings|this study (shows|demonstrates|suggests)|taken together)\b", 3.0),
        (r"\b(implications?|future (research|studies)|further (research|studies)|we recommend|should be (considered|addressed)|limitations?)\b", 2.0),
        (r"\b(kesimpulan|simpulan|disimpulkan|dapat disimpulkan|penelitian ini menyimpulkan|implikasi|saran|rekomendasi|keterbatasan|kekurangan|penelitian (selanjutnya|lanjutan|mendatang)|hendaknya|sebaiknya)\b", 2.8),
    ],
}
_COMPILED_CUES = {
    role: [(re.compile(pattern, re.IGNORECASE), weight) for pattern, weight in cues]
    for role, cues in _CUES.items()
}

_POSITION_PRIORS = np.array(
    [
        # BACKGROUND, OBJECTIVE, METHODS, RESULTS, CONCLUSIONS
        [1.1, 0.6, 0.1, -0.4, -0.6],
        [0.5, 1.0, 0.35, -0.1, -0.4],
        [0.1, 0.2, 1.0, 0.3, -0.2],
        [-0.2, -0.1, 0.4, 1.0, 0.35],
        [-0.4, -0.3, 0.1, 0.45, 1.1],
    ],
    dtype=np.float64,
)


def _position_bucket(position: float) -> int:
    if position < 0.16:
        return 0
    if position < 0.34:
        return 1
    if position < 0.62:
        return 2
    if position < 0.84:
        return 3
    return 4


class HeuristicClassifier:
    name = "heuristic-en-id"
    languages = {"en", "id"}

    def predict_proba(
        self,
        sentences: Sequence[str],
        language: str = "en",
        sections: Sequence[str | None] | None = None,
    ) -> np.ndarray:
        if not sentences:
            return np.zeros((0, len(ROLES)))
        n = len(sentences)
        scores = np.zeros((n, len(ROLES)), dtype=np.float64)
        section_bonus = 2.3 if language == "id" else 1.6
        for index, sentence in enumerate(sentences):
            for role_index, role in enumerate(ROLES):
                score = 0.0
                for regex, weight in _COMPILED_CUES[role]:
                    if regex.search(sentence):
                        score += weight
                scores[index, role_index] = score
            if sections is not None and index < len(sections):
                sec = sections[index]
                if sec in _ROLE_INDEX:
                    scores[index, _ROLE_INDEX[sec]] += section_bonus
            position = index / max(n - 1, 1)
            scores[index] += _POSITION_PRIORS[_position_bucket(position)]
            # Short fragments are more likely headings/methods labels than
            # evidence-bearing conclusions.
            if len(sentence) < 55:
                scores[index, _ROLE_INDEX["CONCLUSIONS"]] -= 0.25
        # Temperature keeps probabilities readable rather than saturated.
        return _softmax(scores, temperature=1.65)


# ---------------------------------------------------------------------------
# TF-IDF + classical model tier
# ---------------------------------------------------------------------------
class SklearnClassifier:
    def __init__(self, path: Path, language: str = "en") -> None:
        import joblib  # local import so the heuristic tier needs no sklearn

        artifact = joblib.load(path)
        self.vectorizer = None
        self.uses_structured_features = False
        if isinstance(artifact, dict):
            self.model = artifact.get("model") or artifact.get("pipeline") or artifact.get("classifier")
            self.vectorizer = artifact.get("vectorizer")
            self.uses_structured_features = bool(artifact.get("uses_structured_features"))
            labels = artifact.get("labels") or artifact.get("classes")
            self.name = artifact.get("name", path.stem)
            self.dataset = artifact.get("dataset", "unknown")
            self.metrics = artifact.get("metrics", {})
        else:
            self.model = artifact
            labels = getattr(artifact, "classes_", None)
            self.name = path.stem
            self.dataset = "unknown"
            self.metrics = {}
        if self.model is None:
            raise ValueError(f"Artefak model tidak valid: {path}")
        self.path = path
        self.language = language
        self.languages = {language}
        self.labels = [normalize_role(label) for label in labels] if labels is not None else list(ROLES)
        self._label_order = [ROLES.index(role) for role in self.labels]

    def predict_proba(self, sentences: Sequence[str], language: str = "en") -> np.ndarray:
        if not sentences:
            return np.zeros((0, len(ROLES)))
        texts = list(sentences)
        if self.vectorizer is not None:
            matrix = self.vectorizer.transform(texts)
            if self.uses_structured_features:
                from scipy import sparse

                from .structured_features import structured_features

                matrix = sparse.hstack([matrix, structured_features(texts)]).tocsr()
            if hasattr(self.model, "predict_proba"):
                raw = np.asarray(self.model.predict_proba(matrix), dtype=np.float64)
            else:
                raw = _softmax(np.asarray(self.model.decision_function(matrix), dtype=np.float64), temperature=1.0)
        elif hasattr(self.model, "predict_proba"):
            raw = np.asarray(self.model.predict_proba(texts), dtype=np.float64)
        else:
            raw = _softmax(np.asarray(self.model.decision_function(texts), dtype=np.float64), temperature=1.0)
        # Re-order the model's class columns into the canonical ROLES order.
        aligned = np.zeros((len(texts), len(ROLES)), dtype=np.float64)
        for source_index, target_index in enumerate(self._label_order):
            if source_index < raw.shape[1]:
                aligned[:, target_index] = raw[:, source_index]
        row_sums = aligned.sum(axis=1, keepdims=True)
        aligned = np.divide(aligned, row_sums, out=np.full_like(aligned, 1 / len(ROLES)), where=row_sums > 0)
        return aligned


# ---------------------------------------------------------------------------
# ONNX SciBERT tier
# ---------------------------------------------------------------------------
class OnnxSciBertClassifier:
    name = "scibert-int8-onnx"
    languages = {"en"}

    def __init__(self, path: Path) -> None:
        import onnxruntime as ort  # type: ignore
        from tokenizers import Tokenizer  # type: ignore

        if path.is_dir():
            candidates = sorted(path.glob("*.onnx"))
            if not candidates:
                raise FileNotFoundError(f"Tidak ada file .onnx di {path}")
            onnx_path = candidates[0]
            base = path
        else:
            onnx_path = path
            base = path.parent
        tokenizer_path = base / "tokenizer.json"
        if not tokenizer_path.exists():
            raise FileNotFoundError(f"tokenizer.json tidak ditemukan di {base}")
        self.tokenizer = Tokenizer.from_file(str(tokenizer_path))
        self.tokenizer.enable_truncation(max_length=128)
        pad_id = 0
        config_path = base / "config.json"
        if config_path.exists():
            try:
                pad_id = int(json.loads(config_path.read_text()).get("pad_token_id", 0) or 0)
            except Exception:
                pad_id = 0
        self.tokenizer.enable_padding(pad_id=pad_id, pad_token="[PAD]")
        self.session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
        self.input_names = {item.name for item in self.session.get_inputs()}
        label_path = base / "label_map.json"
        if label_path.exists():
            payload = json.loads(label_path.read_text())
            labels = payload.get("labels", payload) if isinstance(payload, dict) else payload
            self.labels = [normalize_role(label) for label in labels]
        else:
            self.labels = list(ROLES)
        self.path = onnx_path
        self.dataset = "scibert"
        self.metrics = {}

    def predict_proba(self, sentences: Sequence[str], language: str = "en") -> np.ndarray:
        if not sentences:
            return np.zeros((0, len(ROLES)))
        encodings = self.tokenizer.encode_batch(list(sentences))
        input_ids = np.asarray([encoding.ids for encoding in encodings], dtype=np.int64)
        attention_mask = np.asarray([encoding.attention_mask for encoding in encodings], dtype=np.int64)
        feeds: dict[str, np.ndarray] = {
            "input_ids": input_ids,
            "attention_mask": attention_mask,
        }
        if "token_type_ids" in self.input_names:
            feeds["token_type_ids"] = np.zeros_like(input_ids)
        logits = self.session.run(None, feeds)[0]
        probs = _softmax(np.asarray(logits, dtype=np.float64), temperature=1.0)
        aligned = np.zeros((len(sentences), len(ROLES)), dtype=np.float64)
        for source_index, label in enumerate(self.labels):
            if label in _ROLE_INDEX:
                aligned[:, _ROLE_INDEX[label]] = probs[:, source_index]
        row_sums = aligned.sum(axis=1, keepdims=True)
        return np.divide(aligned, row_sums, out=np.full_like(aligned, 1 / len(ROLES)), where=row_sums > 0)


# ---------------------------------------------------------------------------
# Tiered engine + matrix builder
# ---------------------------------------------------------------------------
@dataclass
class Tier:
    name: str
    classifier: Any
    detail: str


class InferenceEngine:
    def __init__(self) -> None:
        self.tiers: list[Tier] = []
        self.load_errors: list[str] = []
        self._model_cache: dict[str, Tier] = {}
        self._load_tiers()

    def _load_tiers(self) -> None:
        requested = settings.inference_tier
        wanted_onnx = requested in {"auto", "onnx"}
        wanted_sklearn = requested in {"auto", "sklearn"}
        if wanted_onnx and settings.scibert_onnx_path:
            try:
                classifier = OnnxSciBertClassifier(Path(settings.scibert_onnx_path))
                tier = Tier(classifier.name, classifier, f"ONNX INT8: {classifier.path}")
                self.tiers.append(tier)
                self._model_cache["scibert-onnx"] = tier
            except Exception as exc:  # pragma: no cover - model-dependent
                self.load_errors.append(f"onnx: {exc}")
        if wanted_sklearn:
            for path, language in (
                (settings.tfidf_svm_path, "en"),
                (settings.tfidf_svm_id_path, "id"),
            ):
                if not path:
                    continue
                try:
                    classifier = SklearnClassifier(Path(path), language=language)
                    tier = Tier(f"{classifier.name}-{language}", classifier, f"scikit-learn: {path}")
                    self.tiers.append(tier)
                    if language == "en":
                        self._model_cache["pubmed-svm"] = tier
                except Exception as exc:  # pragma: no cover - model-dependent
                    self.load_errors.append(f"sklearn({language}): {exc}")
        heuristic_tier = Tier("heuristic-en-id", HeuristicClassifier(), "cue + position fallback (EN/ID)")
        self._model_cache["heuristic"] = heuristic_tier
        self.tiers.append(heuristic_tier)
        if requested == "heuristic":
            self.tiers = [tier for tier in self.tiers if tier.name == "heuristic-en-id"]
        elif requested == "onnx":
            self.tiers = [tier for tier in self.tiers if tier.name.startswith("scibert")]
        elif requested == "sklearn":
            self.tiers = [tier for tier in self.tiers if "tfidf" in tier.name or "svm" in tier.name or "forest" in tier.name]
        if not self.tiers:
            self.tiers.append(heuristic_tier)

    def _model_catalog_specs(self) -> list[dict[str, Any]]:
        return [
            {
                "id": "auto",
                "label": "Auto (Best Available)",
                "algorithm": "Tiered Extractive Router",
                "dataset": "PubMed 20k RCT + ID Rules",
                "accuracy": 88.56,
                "macro_f1": 83.56,
                "languages": ["en", "id"],
                "path": None,
                "available": True,
                "description": "Picks the highest-accuracy loaded model for English and blends section headers for Indonesian.",
            },
            {
                "id": "scibert-onnx",
                "label": "SciBERT INT8 ONNX",
                "algorithm": "Transformer (INT8 Quantized)",
                "dataset": "PubMed 20k RCT",
                "accuracy": 87.88,
                "macro_f1": 82.24,
                "languages": ["en"],
                "path": settings.scibert_onnx_path,
                "available": bool(settings.scibert_onnx_path and Path(settings.scibert_onnx_path).exists()),
                "description": "Quantized SciBERT encoder for local/Docker CPU inference.",
            },
            {
                "id": "pubmed-svm",
                "label": "TF-IDF + LinearSVM (PubMed)",
                "algorithm": "Linear SVM + Structured Features",
                "dataset": "PubMed 20k RCT (29,578 test)",
                "accuracy": 88.56,
                "macro_f1": 83.56,
                "languages": ["en", "id"],
                "path": settings.tfidf_svm_path,
                "available": bool(settings.tfidf_svm_path and Path(settings.tfidf_svm_path).exists()),
                "description": "Fast (~2 ms) linear classifier trained on biomedical RCT abstracts; blends section headers for ID.",
            },
            {
                "id": "csabstruct-svm",
                "label": "TF-IDF + LinearSVM (CSAbstruct)",
                "algorithm": "Linear SVM + Structured Features",
                "dataset": "CSAbstruct (1,349 test)",
                "accuracy": 77.98,
                "macro_f1": 76.44,
                "languages": ["en", "id"],
                "path": settings.tfidf_svm_csabstruct_path,
                "available": bool(
                    settings.tfidf_svm_csabstruct_path and Path(settings.tfidf_svm_csabstruct_path).exists()
                ),
                "description": "Computer-science domain SVM trained on CSAbstruct (ideal for IEEE/ACM/Informatics papers).",
            },
            {
                "id": "tfidf-rf",
                "label": "TF-IDF + RandomForest",
                "algorithm": "Random Forest (Bagged Trees)",
                "dataset": "PubMed / Synthetic Baseline",
                "accuracy": 87.10,
                "macro_f1": 82.56,
                "languages": ["en", "id"],
                "path": settings.tfidf_rf_path,
                "available": bool(settings.tfidf_rf_path and Path(settings.tfidf_rf_path).exists()),
                "description": "Tree-ensemble baseline using TF-IDF + document position features for algorithm comparison.",
            },
            {
                "id": "heuristic",
                "label": "Rule + Section Heuristic (EN/ID)",
                "algorithm": "Weighted Discourse Cues + Position",
                "dataset": "Transparent Rules (EN & ID)",
                "accuracy": None,
                "macro_f1": None,
                "languages": ["en", "id"],
                "path": None,
                "available": True,
                "description": "Zero-training bilingual rule baseline using Indonesian & English IMRaD headers and discourse cues.",
            },
        ]

    def list_models(self) -> list[dict[str, Any]]:
        models: list[dict[str, Any]] = []
        for spec in self._model_catalog_specs():
            models.append(
                {
                    "id": spec["id"],
                    "label": spec["label"],
                    "algorithm": spec["algorithm"],
                    "dataset": spec["dataset"],
                    "accuracy": spec["accuracy"],
                    "macro_f1": spec["macro_f1"],
                    "languages": spec["languages"],
                    "available": spec["available"],
                    "is_default": spec["id"] == "auto",
                    "description": spec["description"],
                }
            )
        return models

    def _resolve_model(self, model_id: str) -> Tier | None:
        normalized = (model_id or "auto").strip().lower()
        if normalized in {"", "auto"}:
            return None
        if normalized in self._model_cache:
            return self._model_cache[normalized]
        spec_map = {spec["id"]: spec for spec in self._model_catalog_specs()}
        spec = spec_map.get(normalized)
        if not spec or not spec["available"]:
            raise ValueError(f"Model '{model_id}' tidak tersedia di server ini.")
        path = spec["path"]
        if normalized == "scibert-onnx" and path:
            clf = OnnxSciBertClassifier(Path(path))
            tier = Tier(clf.name, clf, f"ONNX INT8: {path}")
        elif path:
            clf = SklearnClassifier(Path(path), language="en")
            tier = Tier(f"{normalized}", clf, f"scikit-learn: {path}")
        else:
            tier = self._model_cache["heuristic"]
        self._model_cache[normalized] = tier
        return tier

    @property
    def active_tier(self) -> str:
        return self.tiers[0].name if self.tiers else "heuristic-en-id"

    def info(self) -> dict[str, Any]:
        return {
            "active_tier": self.active_tier,
            "tiers": [{"name": tier.name, "detail": tier.detail} for tier in self.tiers],
            "available_models": [m["id"] for m in self.list_models() if m["available"]],
            "load_errors": self.load_errors,
        }

    def predict_proba(
        self,
        sentences: Sequence[str],
        language: str = "en",
        sections: Sequence[str | None] | None = None,
        model_id: str | None = None,
    ) -> tuple[np.ndarray, str]:
        selected_tier = self._resolve_model(model_id or "auto")
        if selected_tier is not None:
            if isinstance(selected_tier.classifier, HeuristicClassifier):
                return (
                    selected_tier.classifier.predict_proba(sentences, language=language, sections=sections),
                    selected_tier.name,
                )
            probs = selected_tier.classifier.predict_proba(sentences, language=language)
            if language == "id":
                heuristic_probs = HeuristicClassifier().predict_proba(
                    sentences, language="id", sections=sections
                )
                probs = 0.50 * probs + 0.50 * heuristic_probs
            return probs, selected_tier.name

        errors: list[str] = []
        for tier in self.tiers:
            if language not in getattr(tier.classifier, "languages", {"en", "id"}):
                continue
            try:
                if isinstance(tier.classifier, HeuristicClassifier):
                    return tier.classifier.predict_proba(sentences, language=language, sections=sections), tier.name
                probs = tier.classifier.predict_proba(sentences, language=language)
                # For Indonesian TF-IDF models, blend section-header signals if present.
                if language == "id" and sections and any(sections):
                    heuristic_probs = HeuristicClassifier().predict_proba(
                        sentences, language="id", sections=sections
                    )
                    probs = 0.55 * probs + 0.45 * heuristic_probs
                return probs, tier.name
            except Exception as exc:  # pragma: no cover - runtime fallback
                errors.append(f"{tier.name}: {exc}")
                continue
        fallback = HeuristicClassifier()
        return fallback.predict_proba(sentences, language=language, sections=sections), "heuristic-en-id"

    def classify_paper(
        self,
        parsed: ParsedPaper,
        top_k: int | None = None,
        model_id: str | None = None,
    ) -> dict[str, Any]:
        top_k = top_k or settings.top_sentences_per_role
        texts = [sentence.text for sentence in parsed.sentences]
        sections = [sentence.section for sentence in parsed.sentences]
        probabilities, tier_name = self.predict_proba(
            texts, language=parsed.language, sections=sections, model_id=model_id
        )

        # Greedy assignment: each source sentence can appear in at most one
        # role cell, keeping the matrix non-redundant and auditable.
        candidates: list[tuple[float, int, int]] = []
        for sentence_index in range(len(texts)):
            for role_index in range(len(ROLES)):
                score = float(probabilities[sentence_index, role_index])
                if score >= 0.10:
                    candidates.append((score, sentence_index, role_index))
        candidates.sort(key=lambda item: item[0], reverse=True)

        selected: dict[str, list[tuple[int, float]]] = {role: [] for role in ROLES}
        used: set[int] = set()
        for score, sentence_index, role_index in candidates:
            role = ROLES[role_index]
            if sentence_index in used or len(selected[role]) >= top_k:
                continue
            selected[role].append((sentence_index, score))
            used.add(sentence_index)

        roles_payload: dict[str, list[dict[str, Any]]] = {}
        for role in ROLES:
            items = sorted(selected[role], key=lambda item: item[0], reverse=True)
            cells: list[dict[str, Any]] = []
            for sentence_index, score in items:
                sentence = parsed.sentences[sentence_index]
                # Defensive zero-hallucination gate: the extracted string must
                # exist on its claimed page, otherwise it is discarded.
                if sentence.text not in parsed.page_text(sentence.page):
                    continue
                all_scores = {
                    role_key: round(float(probabilities[sentence_index, idx]), 4)
                    for idx, role_key in enumerate(ROLES)
                }
                cells.append(
                    {
                        "text": sentence.text,
                        "page": sentence.page,
                        "confidence": round(float(score), 4),
                        "sentence_index": sentence.index,
                        "all_scores": all_scores,
                    }
                )
            roles_payload[role] = cells

        return {
            "filename": parsed.filename,
            "title": parsed.title,
            "authors": parsed.authors,
            "year": parsed.year,
            "doi": parsed.doi,
            "language": parsed.language,
            "language_label": "Indonesia" if parsed.language == "id" else "English",
            "language_confidence": round(parsed.language_confidence, 4),
            "page_count": parsed.page_count,
            "sentence_count": len(parsed.sentences),
            "word_count": parsed.word_count,
            "source_sha256": parsed.source_sha256,
            "page_hashes": parsed.page_hashes,
            "warnings": parsed.warnings,
            "engine": tier_name,
            "requested_model": (model_id or "auto").strip().lower(),
            "roles": roles_payload,
            "roles_meta": [
                {"key": role, "label": ROLE_LABELS[role], "count": len(roles_payload[role])}
                for role in ROLES
            ],
        }


_engine: InferenceEngine | None = None


def get_engine(refresh: bool = False) -> InferenceEngine:
    global _engine
    if _engine is None or refresh:
        _engine = InferenceEngine()
    return _engine
