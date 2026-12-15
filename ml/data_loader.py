"""Dataset loading for the SaringRiset AI benchmark.

Datasets
--------
* PubMed 20k RCT (Dernoncourt & Lee, 2017) — 15k train / 3k dev / 3k test
  abstracts, five rhetorical labels.
* CSAbstruct (Cohan et al., 2019) — 2,189 computer-science abstracts.  The
  original label set is BACKGROUND / OBJECTIVE / METHOD / RESULT / OTHER; we map
  ``OTHER`` to ``CONCLUSIONS`` (documented in the README) so both datasets share
  the product's five-role schema.
* Synthetic smoke data — deterministic, template-based, no download.  It exists
  only to verify the training/export pipeline, never to claim benchmark quality.

The loader uses only the standard library so ``make smoke-ml`` works in the
lightweight backend virtualenv (no torch/datasets required).
"""
from __future__ import annotations

import json
import random
import shutil
import tempfile
import urllib.request
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

ROLES: tuple[str, ...] = ("BACKGROUND", "OBJECTIVE", "METHODS", "RESULTS", "CONCLUSIONS")
ROLE_INDEX = {role: index for index, role in enumerate(ROLES)}

PUBMED_ZIP_URL = "https://codeload.github.com/Franck-Dernoncourt/pubmed-rct/zip/refs/heads/master"
CSABSTRUCT_URL = (
    "https://raw.githubusercontent.com/allenai/sequential_sentence_classification/"
    "master/data/CSAbstruct/{split}.jsonl"
)
PUBMED_LABELS = {
    "BACKGROUND": "BACKGROUND",
    "OBJECTIVE": "OBJECTIVE",
    "METHODS": "METHODS",
    "RESULTS": "RESULTS",
    "CONCLUSIONS": "CONCLUSIONS",
}
CSABSTRUCT_LABELS = {
    "background": "BACKGROUND",
    "objective": "OBJECTIVE",
    "method": "METHODS",
    "result": "RESULTS",
    "other": "CONCLUSIONS",
}


@dataclass
class DatasetSplit:
    sentences: list[str]
    labels: list[int]
    paper_ids: list[str] = field(default_factory=list)
    confidences: list[float] | None = None

    def __len__(self) -> int:
        return len(self.sentences)

    def label_counts(self) -> dict[str, int]:
        counts = {role: 0 for role in ROLES}
        for label in self.labels:
            counts[ROLES[label]] += 1
        return counts


def assert_no_doc_leakage(bundle: DatasetBundle) -> None:
    """Verify train/dev/test document IDs are strictly pairwise disjoint."""
    train_ids = set(bundle.train.paper_ids)
    dev_ids = set(bundle.dev.paper_ids)
    test_ids = set(bundle.test.paper_ids)
    if train_ids & dev_ids or train_ids & test_ids or dev_ids & test_ids:
        raise ValueError(
            f"Document leakage detected in {bundle.name}: "
            f"train∩dev={len(train_ids & dev_ids)}, "
            f"train∩test={len(train_ids & test_ids)}, "
            f"dev∩test={len(dev_ids & test_ids)}"
        )


@dataclass
class DatasetBundle:
    name: str
    train: DatasetSplit
    dev: DatasetSplit
    test: DatasetSplit
    source: str
    notes: str = ""

    def summary(self) -> dict:
        return {
            "name": self.name,
            "source": self.source,
            "notes": self.notes,
            "train_size": len(self.train),
            "dev_size": len(self.dev),
            "test_size": len(self.test),
            "train_labels": self.train.label_counts(),
            "test_labels": self.test.label_counts(),
        }


# ---------------------------------------------------------------------------
# Download helpers
# ---------------------------------------------------------------------------
def _download(url: str, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(url, headers={"User-Agent": "SaringRisetAI-benchmark/1.0"})
    with urllib.request.urlopen(request, timeout=120) as response:
        with tempfile.NamedTemporaryFile(delete=False, dir=destination.parent) as tmp:
            shutil.copyfileobj(response, tmp)
            tmp_path = Path(tmp.name)
    tmp_path.replace(destination)


def ensure_pubmed(data_dir: Path, download: bool = True) -> Path:
    target = data_dir / "PubMed_20k_RCT"
    if all((target / f"{split}.txt").exists() for split in ("train", "dev", "test")):
        return target
    if not download:
        raise FileNotFoundError(
            f"PubMed 20k RCT tidak ditemukan di {target}. Jalankan tanpa --no-download."
        )
    archive = data_dir / ".downloads" / "pubmed-rct-master.zip"
    if not archive.exists():
        print(f"[data] Downloading PubMed 20k RCT from {PUBMED_ZIP_URL} …")
        _download(PUBMED_ZIP_URL, archive)
    extract_dir = data_dir / ".downloads" / "pubmed-extract"
    if not extract_dir.exists():
        extract_dir.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(archive) as zipped:
            zipped.extractall(extract_dir)
    candidates = list(extract_dir.glob("pubmed-rct-*/PubMed_20k_RCT"))
    if not candidates:
        raise FileNotFoundError("Arsip PubMed tidak berisi PubMed_20k_RCT.")
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        shutil.rmtree(target)
    shutil.copytree(candidates[0], target)
    return target


def ensure_csabstruct(data_dir: Path, download: bool = True) -> Path:
    target = data_dir / "CSAbstruct"
    if all((target / f"{split}.jsonl").exists() for split in ("train", "dev", "test")):
        return target
    if not download:
        raise FileNotFoundError(f"CSAbstruct tidak ditemukan di {target}.")
    target.mkdir(parents=True, exist_ok=True)
    for split in ("train", "dev", "test"):
        url = CSABSTRUCT_URL.format(split=split)
        print(f"[data] Downloading CSAbstruct {split}.jsonl …")
        _download(url, target / f"{split}.jsonl")
    return target


# ---------------------------------------------------------------------------
# Parsers
# ---------------------------------------------------------------------------
def parse_pubmed_file(path: Path) -> DatasetSplit:
    sentences: list[str] = []
    labels: list[int] = []
    paper_ids: list[str] = []
    current_paper = "0"
    with path.open("r", encoding="utf-8", errors="replace") as handle:
        for raw_line in handle:
            line = raw_line.rstrip("\n")
            if not line:
                continue
            if line.startswith("###"):
                current_paper = line[3:].strip() or str(len(paper_ids))
                continue
            if "\t" not in line:
                continue
            label, sentence = line.split("\t", 1)
            role = PUBMED_LABELS.get(label.strip().upper())
            sentence = sentence.strip()
            if role is None or not sentence:
                continue
            sentences.append(sentence)
            labels.append(ROLE_INDEX[role])
            paper_ids.append(current_paper)
    return DatasetSplit(sentences=sentences, labels=labels, paper_ids=paper_ids)


def parse_csabstruct_file(path: Path) -> DatasetSplit:
    sentences: list[str] = []
    labels: list[int] = []
    paper_ids: list[str] = []
    confidences: list[float] = []
    has_confs = False
    with path.open("r", encoding="utf-8", errors="replace") as handle:
        for record_index, line in enumerate(handle):
            line = line.strip()
            if not line:
                continue
            record = json.loads(line)
            # The distributed CSAbstruct files repeat abstract_id=0 for every
            # record, so use a per-file record index as the document key.
            record_id = f"{path.stem}:{record_index}"
            raw_sents = record.get("sentences", [])
            raw_labels = record.get("labels", [])
            raw_confs = record.get("confs")
            if isinstance(raw_confs, list) and len(raw_confs) == len(raw_sents):
                has_confs = True
                confs_iter = raw_confs
            else:
                confs_iter = [1.0] * len(raw_sents)
            for sentence, raw_label, raw_conf in zip(raw_sents, raw_labels, confs_iter):
                role = CSABSTRUCT_LABELS.get(str(raw_label).strip().lower())
                sentence = str(sentence).strip()
                if role is None or not sentence:
                    continue
                sentences.append(sentence)
                labels.append(ROLE_INDEX[role])
                paper_ids.append(record_id)
                confidences.append(float(raw_conf))
    return DatasetSplit(
        sentences=sentences,
        labels=labels,
        paper_ids=paper_ids,
        confidences=confidences if has_confs else None,
    )


def load_pubmed(data_dir: Path, download: bool = True, limit: int | None = None, seed: int = 42) -> DatasetBundle:
    root = ensure_pubmed(data_dir, download=download)
    bundle = DatasetBundle(
        name="pubmed",
        train=parse_pubmed_file(root / "train.txt"),
        dev=parse_pubmed_file(root / "dev.txt"),
        test=parse_pubmed_file(root / "test.txt"),
        source="PubMed 20k RCT (Dernoncourt & Lee, 2017)",
        notes="Five labels, tab-separated source format.",
    )
    return _maybe_limit(bundle, limit, seed)


def load_csabstruct(data_dir: Path, download: bool = True, limit: int | None = None, seed: int = 42) -> DatasetBundle:
    root = ensure_csabstruct(data_dir, download=download)
    bundle = DatasetBundle(
        name="csabstruct",
        train=parse_csabstruct_file(root / "train.jsonl"),
        dev=parse_csabstruct_file(root / "dev.jsonl"),
        test=parse_csabstruct_file(root / "test.jsonl"),
        source="CSAbstruct (Cohan et al., 2019)",
        notes="Label 'other' is mapped to CONCLUSIONS to match the five-role product schema.",
    )
    return _maybe_limit(bundle, limit, seed)


def _maybe_limit(bundle: DatasetBundle, limit: int | None, seed: int) -> DatasetBundle:
    if not limit:
        return bundle
    rng = random.Random(seed)
    for attribute in ("train", "dev", "test"):
        split: DatasetSplit = getattr(bundle, attribute)
        if len(split) <= limit:
            continue
        indices = list(range(len(split)))
        # Stratified by label so a tiny smoke sample still contains all roles.
        by_label: dict[int, list[int]] = {}
        for index in indices:
            by_label.setdefault(split.labels[index], []).append(index)
        per_label = max(1, limit // len(by_label))
        selected: list[int] = []
        for label_indices in by_label.values():
            take = min(per_label, len(label_indices))
            selected.extend(rng.sample(label_indices, take))
        selected = sorted(selected[:limit])
        setattr(
            bundle,
            attribute,
            DatasetSplit(
                sentences=[split.sentences[i] for i in selected],
                labels=[split.labels[i] for i in selected],
                paper_ids=[split.paper_ids[i] for i in selected],
                confidences=[split.confidences[i] for i in selected] if split.confidences is not None else None,
            ),
        )
    return bundle



def load_pubmed_hf(limit: int | None = None, seed: int = 42) -> DatasetBundle:
    """Load ``pietrolesci/pubmed-20k-rct`` from the Hugging Face Hub.

    The dataset's integer labels are mapped by name, not by position:
    background=0, conclusions=1, methods=2, objective=3, results=4.
    Documents are grouped by ``abstract_id`` so sentence splits cannot leak
    across paper boundaries.
    """
    try:
        from datasets import load_dataset  # type: ignore
    except Exception as exc:  # pragma: no cover - full environment only
        raise RuntimeError(
            "Butuh paket datasets untuk --source hf: pip install -r ml/requirements-ml.txt"
        ) from exc
    dataset = load_dataset("pietrolesci/pubmed-20k-rct")
    label_names = {
        "background": "BACKGROUND",
        "conclusions": "CONCLUSIONS",
        "methods": "METHODS",
        "objective": "OBJECTIVE",
        "results": "RESULTS",
    }

    def parse(split_name: str) -> DatasetSplit:
        split = dataset[split_name]
        sentences: list[str] = []
        labels: list[int] = []
        paper_ids: list[str] = []
        feature_names = getattr(split.features.get("labels"), "names", None)
        for row_index, row in enumerate(split):
            raw_label = row["labels"]
            if isinstance(raw_label, int) and feature_names:
                raw_label = feature_names[raw_label]
            role = label_names.get(str(raw_label).strip().lower())
            if role is None or not row.get("text"):
                continue
            paper_id = str(row.get("abstract_id") or row.get("uid") or row_index)
            sentences.append(str(row["text"]).strip())
            labels.append(ROLE_INDEX[role])
            paper_ids.append(paper_id)
        return DatasetSplit(sentences=sentences, labels=labels, paper_ids=paper_ids)

    bundle = DatasetBundle(
        name="pubmed",
        train=parse("train"),
        dev=parse("validation"),
        test=parse("test"),
        source="pietrolesci/pubmed-20k-rct (Hugging Face)",
        notes="Document groups use abstract_id; labels mapped by class name.",
    )
    return _maybe_limit(bundle, limit, seed)


# ---------------------------------------------------------------------------
# Synthetic smoke data
# ---------------------------------------------------------------------------
_SYNTHETIC_TEMPLATES = {
    "BACKGROUND": [
        "Previous studies have shown that {topic} is associated with {outcome} in {population}.",
        "Little is known about the burden of {topic} among {population} in Indonesia.",
        "The prevalence of {topic} has increased in recent years, and {outcome} remains a public health concern.",
        "{topic} is a common problem among {population}, but evidence from low-resource settings is limited.",
        "Although prior research has examined {topic}, the mechanism linking it to {outcome} remains unclear.",
        "In recent years, the burden of {topic} has grown, and little is known about {outcome}.",
        "Existing literature suggests that {topic} may influence {outcome}, yet findings are inconsistent.",
        "The World Health Organization has identified {topic} as an important determinant of {outcome}.",
    ],
    "OBJECTIVE": [
        "This study aimed to evaluate the association between {topic} and {outcome} among {population}.",
        "The objective of this study was to investigate the effect of {intervention} on {outcome}.",
        "We sought to determine whether {topic} predicts {outcome} in {population}.",
        "The purpose of this research was to assess the impact of {intervention} on {topic}.",
        "This study aimed to identify factors associated with {outcome} among {population}.",
        "We aimed to compare {intervention} with usual care for improving {outcome}.",
        "The present study was designed to examine the relationship between {topic} and {outcome}.",
        "Our objective was to explore how {population} experience {topic} during {context}.",
    ],
    "METHODS": [
        "We conducted a cross-sectional study of {number} {population} using a validated questionnaire.",
        "Participants were randomly assigned to {intervention} or a control group for {duration}.",
        "Data were collected through structured interviews and analyzed with multivariable regression.",
        "We recruited {number} participants from {context} using stratified random sampling.",
        "The study used a mixed-methods design combining surveys and focus group discussions.",
        "Outcome measures included {outcome}, adherence, and adverse events.",
        "Inclusion criteria were {population} aged 18 to 25 years who provided informed consent.",
        "We used the Pittsburgh Sleep Quality Index and a demographic questionnaire to collect data.",
        "Statistical analysis was performed using chi-square tests and logistic regression models.",
        "The intervention was delivered over {duration} and adherence was measured weekly.",
    ],
    "RESULTS": [
        "Results showed that {number} percent of participants reported {outcome} at baseline.",
        "We found a significant association between {topic} and {outcome} (p < 0.001).",
        "The intervention group had significantly higher {outcome} scores than the control group.",
        "The mean {outcome} score was 5.8 points lower in the intervention arm (95% CI 2.1 to 8.4).",
        "There was no significant difference in adverse events between the two groups.",
        "Participants in the high {topic} group had 2.4 times higher odds of {outcome}.",
        "Results indicated that {number} of the {number} participants completed the follow-up.",
        "The majority of respondents reported improvements in {outcome} after {duration}.",
        "Multivariable analysis showed that {topic} remained associated with {outcome}.",
        "The prevalence of {outcome} was higher among {population} with high {topic} scores.",
    ],
    "CONCLUSIONS": [
        "In conclusion, {topic} is significantly associated with {outcome} among {population}.",
        "These findings suggest that {intervention} should be integrated into campus health programs.",
        "The study demonstrates that early screening for {topic} may improve {outcome}.",
        "We recommend that universities provide {intervention} and stress-management workshops.",
        "Future research should use longitudinal designs to establish causality between {topic} and {outcome}.",
        "Taken together, the results support a role for {intervention} in improving {outcome}.",
        "A limitation of this study is the use of self-reported data and a short follow-up period.",
        "Further studies are needed to confirm these findings in larger and more diverse populations.",
        "In summary, the intervention was safe and effective, but longer trials are warranted.",
        "These findings have important implications for policy and practice related to {topic}.",
    ],
}

_SYNTHETIC_ID = {
    "BACKGROUND": [
        "Penelitian sebelumnya menunjukkan bahwa {topic} berhubungan dengan {outcome} pada {population}.",
        "Belum banyak diketahui beban {topic} pada {population} di Indonesia.",
        "Prevalensi {topic} meningkat dalam beberapa tahun terakhir dan {outcome} menjadi masalah kesehatan masyarakat.",
        "{topic} merupakan masalah umum pada {population}, tetapi bukti dari Indonesia masih terbatas.",
        "Meskipun penelitian terdahulu telah mengkaji {topic}, hubungannya dengan {outcome} masih belum jelas.",
        "Dalam beberapa tahun terakhir, beban {topic} meningkat dan {outcome} belum banyak diteliti.",
        "Literatur menunjukkan bahwa {topic} dapat memengaruhi {outcome}, namun temuan masih tidak konsisten.",
        "Organisasi Kesehatan Dunia menetapkan {topic} sebagai determinan penting bagi {outcome}.",
    ],
    "OBJECTIVE": [
        "Penelitian ini bertujuan menganalisis hubungan antara {topic} dan {outcome} pada {population}.",
        "Tujuan penelitian ini adalah mengevaluasi pengaruh {intervention} terhadap {outcome}.",
        "Penelitian ini bertujuan mengetahui apakah {topic} memprediksi {outcome} pada {population}.",
        "Tujuan penelitian adalah menilai dampak {intervention} terhadap {topic}.",
        "Penelitian ini bertujuan mengidentifikasi faktor yang berhubungan dengan {outcome} pada {population}.",
        "Kami bertujuan membandingkan {intervention} dengan perawatan biasa untuk meningkatkan {outcome}.",
        "Penelitian ini dirancang untuk menguji hubungan antara {topic} dan {outcome}.",
        "Tujuan khusus penelitian ini adalah mengeksplorasi pengalaman {population} terkait {topic}.",
    ],
    "METHODS": [
        "Penelitian ini menggunakan desain potong lintang dengan {number} {population} sebagai sampel.",
        "Responden dipilih secara acak ke kelompok {intervention} atau kontrol selama {duration}.",
        "Data dikumpulkan melalui wawancara terstruktur dan dianalisis dengan regresi multivariabel.",
        "Kami merekrut {number} responden dari {context} menggunakan teknik stratified random sampling.",
        "Penelitian menggunakan desain mixed methods yang menggabungkan kuesioner dan diskusi kelompok.",
        "Variabel hasil meliputi {outcome}, kepatuhan, dan kejadian efek samping.",
        "Kriteria inklusi adalah {population} berusia 18 sampai 25 tahun yang memberikan informed consent.",
        "Kami menggunakan Pittsburgh Sleep Quality Index dan kuesioner demografi untuk mengumpulkan data.",
        "Analisis statistik dilakukan dengan uji chi-square dan model regresi logistik.",
        "Intervensi diberikan selama {duration} dan kepatuhan diukur setiap minggu.",
    ],
    "RESULTS": [
        "Hasil penelitian menunjukkan bahwa {number} persen responden mengalami {outcome} pada awal penelitian.",
        "Kami menemukan hubungan signifikan antara {topic} dan {outcome} (p < 0,001).",
        "Kelompok intervensi memiliki skor {outcome} yang lebih tinggi secara signifikan dibandingkan kontrol.",
        "Rerata skor {outcome} adalah 5,8 poin lebih rendah pada kelompok intervensi (95% CI 2,1 sampai 8,4).",
        "Tidak terdapat perbedaan signifikan kejadian efek samping antara kedua kelompok.",
        "Responden dengan {topic} tinggi memiliki peluang 2,4 kali lebih besar mengalami {outcome}.",
        "Hasil menunjukkan bahwa {number} dari {number} responden menyelesaikan masa tindak lanjut.",
        "Mayoritas responden melaporkan perbaikan {outcome} setelah {duration}.",
        "Analisis multivariabel menunjukkan bahwa {topic} tetap berhubungan dengan {outcome}.",
        "Prevalensi {outcome} lebih tinggi pada {population} dengan skor {topic} tinggi.",
    ],
    "CONCLUSIONS": [
        "Kesimpulan: {topic} berhubungan signifikan dengan {outcome} pada {population}.",
        "Temuan ini menunjukkan bahwa {intervention} perlu diintegrasikan ke program kesehatan kampus.",
        "Penelitian ini menunjukkan bahwa skrining dini {topic} dapat meningkatkan {outcome}.",
        "Kami menyarankan universitas menyediakan {intervention} dan pelatihan manajemen stres.",
        "Penelitian selanjutnya perlu menggunakan desain longitudinal untuk menilai hubungan sebab akibat.",
        "Secara keseluruhan, hasil mendukung peran {intervention} dalam meningkatkan {outcome}.",
        "Keterbatasan penelitian ini adalah data yang dilaporkan sendiri dan masa tindak lanjut yang singkat.",
        "Studi lanjutan diperlukan untuk mengonfirmasi temuan pada populasi yang lebih besar dan beragam.",
        "Sebagai ringkasan, intervensi aman dan efektif, tetapi uji coba yang lebih panjang diperlukan.",
        "Temuan ini memiliki implikasi penting bagi kebijakan dan praktik terkait {topic}.",
    ],
}

_FILLERS = {
    "topic": ["academic stress", "sleep quality", "physical activity", "screen time", "nutrition literacy", "burnout"],
    "outcome": ["poor sleep quality", "mental health", "academic performance", "quality of life", "treatment adherence"],
    "population": ["undergraduate students", "older adults", "pregnant women", "primary care patients", "adolescents"],
    "intervention": ["a mindfulness program", "a sleep-hygiene workshop", "peer counseling", "a mobile health app"],
    "number": ["120", "240", "85", "312", "1,500", "64"],
    "duration": ["six weeks", "three months", "12 weeks", "one semester"],
    "context": ["four faculties", "three community clinics", "two public universities", "rural districts"],
}


def _synthetic_sentence(rng: random.Random, role: str, language: str = "en") -> str:
    templates = _SYNTHETIC_ID if language == "id" else _SYNTHETIC_TEMPLATES
    template = rng.choice(templates[role])
    values = {key: rng.choice(options) for key, options in _FILLERS.items()}
    return template.format(**values)


def load_synthetic(
    data_dir: Path | None = None,
    limit: int | None = None,
    seed: int = 42,
    sizes: tuple[int, int, int] = (500, 120, 120),
) -> DatasetBundle:
    del data_dir  # synthetic data needs no directory
    rng = random.Random(seed)
    splits: dict[str, DatasetSplit] = {}
    for split_name, size in zip(("train", "dev", "test"), sizes):
        sentences: list[str] = []
        labels: list[int] = []
        paper_ids: list[str] = []
        for index in range(size):
            role = ROLES[index % len(ROLES)]
            document_index = index // 5
            language = "id" if document_index % 2 == 1 else "en"
            sentences.append(_synthetic_sentence(rng, role, language))
            labels.append(ROLE_INDEX[role])
            paper_ids.append(f"synthetic-{split_name}-{document_index}-{language}")
        splits[split_name] = DatasetSplit(sentences, labels, paper_ids)
    bundle = DatasetBundle(
        name="synthetic",
        train=splits["train"],
        dev=splits["dev"],
        test=splits["test"],
        source="Deterministic templates (smoke test only)",
        notes="Not a scientific benchmark. Used to verify training/export plumbing.",
    )
    return _maybe_limit(bundle, limit, seed)


# ---------------------------------------------------------------------------
# Entry point used by train_benchmark.py
# ---------------------------------------------------------------------------
def load_bundle(
    name: str,
    data_dir: str | Path = "ml/data",
    *,
    download: bool = True,
    limit: int | None = None,
    seed: int = 42,
    source: str = "github",
) -> DatasetBundle:
    path = Path(data_dir)
    name = name.lower()
    if name == "synthetic":
        return load_synthetic(path, limit=limit, seed=seed)
    if name == "pubmed":
        if source == "hf":
            try:
                return load_pubmed_hf(limit=limit, seed=seed)
            except Exception as exc:
                print(f"[data] Hugging Face PubMed load failed ({exc}); falling back to GitHub raw dataset.")
        return load_pubmed(path, download=download, limit=limit, seed=seed)
    if name in {"csabstruct", "csabstrcut"}:
        return load_csabstruct(path, download=download, limit=limit, seed=seed)
    raise ValueError(f"Dataset tidak dikenal: {name}. Pilih synthetic, pubmed, atau csabstruct.")


def iter_sentences(split: DatasetSplit) -> Iterable[str]:
    return iter(split.sentences)


if __name__ == "__main__":  # tiny manual check
    import argparse

    parser = argparse.ArgumentParser(description="Inspect a benchmark dataset.")
    parser.add_argument("dataset", choices=["synthetic", "pubmed", "csabstruct"])
    parser.add_argument("--data-dir", default="ml/data")
    parser.add_argument("--limit", type=int, default=None)
    args = parser.parse_args()
    bundle = load_bundle(args.dataset, args.data_dir, limit=args.limit)
    print(json.dumps(bundle.summary(), indent=2, ensure_ascii=False))
