"""PDF text extraction with page anchors and sentence splitting.

Everything downstream is *extractive*: a matrix cell is always a contiguous
sentence from ``ParsedPaper.pages[page - 1]``.  ``parse_pdf_bytes`` records the
character offsets and a SHA-256 hash per page so the audit trail can be checked
without re-uploading the PDF.
"""
from __future__ import annotations

import hashlib
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Iterable

try:  # PyMuPDF is imported lazily in parse_pdf_bytes as well.
    import fitz  # type: ignore
except Exception:  # pragma: no cover - only for environments without PyMuPDF
    fitz = None  # type: ignore


class PDFParseError(ValueError):
    """Raised when a PDF cannot be safely parsed."""


_MAX_PAGE_CHARS = 250_000
_MAX_TOTAL_CHARS = 2_000_000
_DOI_RE = re.compile(r"\b(10\.\d{4,9}/[-._;()/:A-Za-z0-9]+)", re.IGNORECASE)


# Ligatures / typographic characters commonly produced by PDF extractors.
_TRANSLATE = str.maketrans(
    {
        "\ufb00": "ff",
        "\ufb01": "fi",
        "\ufb02": "fl",
        "\ufb03": "ffi",
        "\ufb04": "ffl",
        "\u00ad": "",
        "\u200b": "",
        "\u200c": "",
        "\u200d": "",
        "\ufeff": "",
        "\u00a0": " ",
        "\u2007": " ",
        "\u202f": " ",
        "\u2009": " ",
        "\u2028": " ",
        "\u2029": " ",
    }
)

_ABBREVIATIONS = [
    "e.g.",
    "i.e.",
    "et al.",
    "al.",
    "vs.",
    "cf.",
    "Fig.",
    "Figs.",
    "Eq.",
    "Eqs.",
    "Ref.",
    "Refs.",
    "No.",
    "Nos.",
    "Dr.",
    "Mr.",
    "Mrs.",
    "Ms.",
    "Prof.",
    "approx.",
    "Suppl.",
    "etc.",
    "dkk.",
    "dll.",
    "hlm.",
    "Vol.",
    "vol.",
    "pp.",
    "p.",
    "ed.",
    "eds.",
    "ca.",
    "resp.",
    "max.",
    "min.",
    "St.",
    "Sr.",
    "Jr.",
]

_SKIP_STARTS = re.compile(
    r"^(figure|fig\.|table|tabel|gambar|scheme|algorithm|source|sumber|"
    r"copyright|©|https?://|doi:|received|accepted|published|available online|"
    r"keywords?|kata kunci|correspondence|author contributions?|conflict of interest|"
    r"funding|acknowledg(e)?ments?|supplementary|abbreviations)\b",
    re.IGNORECASE,
)

_REFERENCE_HEADING = re.compile(
    r"^\s*(references?|bibliography|works cited|daftar pustaka|rujukan|referensi)\s*:?\s*$",
    re.IGNORECASE,
)

_HEADING_PREFIX = r"^\s*(?:(?:\d+(?:\.\d+)*|[IVX]+|[A-Z])\.?\s+)?"

_SECTION_HEADING = re.compile(
    _HEADING_PREFIX
    + r"("
    r"abstract|abstrak|introduction|pendahuluan|background|latar\s+belakang|"
    r"tinjauan\s+pustaka|literature\s+review|"
    r"objectives?|tujuan(?:\s+penelitian)?|aims?|rumusan\s+masalah|"
    r"methods?|materials?\s+and\s+methods?|methodology|"
    r"metode(?:\s+penelitian)?|metodologi(?:\s+penelitian)?|bahan\s+dan\s+metode|desain\s+penelitian|"
    r"results?\s+and\s+discussion|hasil\s+dan\s+pembahasan|"
    r"results?|findings|hasil(?:\s+penelitian)?|temuan|"
    r"discussion\s+and\s+conclusions?|diskusi\s+dan\s+kesimpulan|pembahasan\s+dan\s+kesimpulan|"
    r"discussion|diskusi|pembahasan|conclusions?|kesimpulan|simpulan|penutup|"
    r"references?|bibliography|daftar\s+pustaka|acknowledg(e)?ments?|"
    r"limitations?|keterbatasan|saran(?:\s+dan\s+rekomendasi)?|keywords?|kata\s+kunci"
    r")\s*:?\s*$",
    re.IGNORECASE,
)

_SECTION_ROLE_PATTERNS: list[tuple[re.Pattern[str], str | None]] = [
    (re.compile(_HEADING_PREFIX + r"(abstract|abstrak|keywords?|kata\s+kunci|acknowledg(e)?ments?)\s*:?\s*$", re.I), None),
    (re.compile(_HEADING_PREFIX + r"(introduction|pendahuluan|background|latar\s+belakang|tinjauan\s+pustaka|literature\s+review)\s*:?\s*$", re.I), "BACKGROUND"),
    (re.compile(_HEADING_PREFIX + r"(objectives?|tujuan(?:\s+penelitian)?|aims?|rumusan\s+masalah)\s*:?\s*$", re.I), "OBJECTIVE"),
    (re.compile(_HEADING_PREFIX + r"(methods?|materials?\s+and\s+methods?|methodology|metode(?:\s+penelitian)?|metodologi(?:\s+penelitian)?|bahan\s+dan\s+metode|desain\s+penelitian)\s*:?\s*$", re.I), "METHODS"),
    (re.compile(_HEADING_PREFIX + r"(results?\s+and\s+discussion|hasil\s+dan\s+pembahasan|results?|findings|hasil(?:\s+penelitian)?|temuan)\s*:?\s*$", re.I), "RESULTS"),
    (re.compile(_HEADING_PREFIX + r"(discussion\s+and\s+conclusions?|diskusi\s+dan\s+kesimpulan|pembahasan\s+dan\s+kesimpulan|conclusions?|kesimpulan|simpulan|penutup|discussion|diskusi|pembahasan|limitations?|keterbatasan|saran(?:\s+dan\s+rekomendasi)?)\s*:?\s*$", re.I), "CONCLUSIONS"),
]


def _heading_role(line: str) -> tuple[bool, str | None]:
    """Return ``(is_section_heading, rhetorical_role_or_none)`` for a line."""
    if not _SECTION_HEADING.match(line):
        return False, None
    for pattern, role in _SECTION_ROLE_PATTERNS:
        if pattern.match(line):
            return True, role
    return True, None

_EN_STOPWORDS = {
    "the", "and", "of", "to", "in", "a", "is", "that", "for", "on", "with", "as",
    "was", "were", "by", "this", "are", "be", "or", "from", "at", "an", "we",
    "study", "results", "patients", "between", "which", "these", "has", "have",
    "not", "their", "our", "can", "than", "also", "after", "using", "group",
}

_ID_STOPWORDS = {
    "yang", "dan", "di", "ke", "dari", "untuk", "dengan", "pada", "adalah", "ini",
    "itu", "tidak", "dalam", "akan", "juga", "oleh", "sebagai", "atau", "karena",
    "penelitian", "hasil", "data", "dapat", "telah", "tahun", "menunjukkan",
    "terhadap", "serta", "para", "mahasiswa", "responden", "metode", "analisis",
    "secara", "bahwa", "sedangkan", "namun", "berdasarkan", "melalui", "jumlah",
    "tingkat", "nilai", "kelompok", "perlu", "dilakukan", "digunakan", "merupakan",
}

_DAYS = r"(monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)"


@dataclass
class ParsedSentence:
    text: str
    page: int
    index: int
    char_start: int
    char_end: int
    section: str | None = None

    def as_dict(self) -> dict:
        payload = {
            "text": self.text,
            "page": self.page,
            "index": self.index,
        }
        if self.section:
            payload["section"] = self.section
        return payload


@dataclass
class ParsedPaper:
    filename: str
    page_count: int
    pages: list[str]
    sentences: list[ParsedSentence]
    language: str
    language_confidence: float
    source_sha256: str
    title: str = ""
    authors: str = ""
    year: str = ""
    doi: str = ""
    word_count: int = 0
    page_hashes: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def page_text(self, page: int) -> str:
        if 1 <= page <= len(self.pages):
            return self.pages[page - 1]
        return ""

    def audit(self) -> dict:
        return {
            "filename": self.filename,
            "page_count": self.page_count,
            "language": self.language,
            "language_confidence": round(self.language_confidence, 4),
            "title": self.title,
            "authors": self.authors,
            "year": self.year,
            "doi": self.doi,
            "word_count": self.word_count,
            "source_sha256": self.source_sha256,
            "page_hashes": self.page_hashes,
            "sentence_count": len(self.sentences),
            "warnings": self.warnings,
        }


def _normalize_chunk(text: str) -> str:
    text = re.sub(r"([A-Za-z])-\s*\n\s*([a-z])", r"\1\2", text)
    text = re.sub(r"\s*\n\s*", " ", text)
    text = re.sub(r"[ \t\f\v]+", " ", text)
    return text.strip()


def _normalize_page_with_sections(
    text: str, initial_section: str | None = None
) -> tuple[str, list[tuple[int, int, str | None]], str | None]:
    """Normalise a page while recording character spans for active section headers."""
    if not text:
        return "", [], initial_section
    cleaned = unicodedata.normalize("NFKC", text).translate(_TRANSLATE)
    cleaned = cleaned.replace("\r\n", "\n").replace("\r", "\n")
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", cleaned)

    current_section = initial_section
    segments: list[tuple[str, str | None]] = []
    buffer: list[str] = []
    for line in cleaned.splitlines():
        is_heading, role = _heading_role(line)
        if is_heading:
            chunk = _normalize_chunk("\n".join(buffer))
            if chunk:
                segments.append((chunk, current_section))
            buffer = []
            current_section = role
        else:
            buffer.append(line)
    tail = _normalize_chunk("\n".join(buffer))
    if tail:
        segments.append((tail, current_section))

    parts: list[str] = []
    spans: list[tuple[int, int, str | None]] = []
    cursor = 0
    for chunk, section in segments:
        if parts:
            cursor += 1  # joining single space
        start = cursor
        end = start + len(chunk)
        parts.append(chunk)
        spans.append((start, end, section))
        cursor = end
    return " ".join(parts), spans, current_section


def _section_at(offset: int, spans: list[tuple[int, int, str | None]]) -> str | None:
    for start, end, section in spans:
        if start <= offset < end:
            return section
    return spans[-1][2] if spans else None


def normalize_text(text: str) -> str:
    """Normalise PDF whitespace without rewriting words.

    Line wraps and hyphenation introduced by the PDF renderer are removed, and
    standalone section headings (``Methods``, ``Hasil`` …) are discarded so a
    heading is not glued onto the first sentence of its section.  No words are
    added, removed or reordered inside the sentences themselves.
    """
    normalised, _, _ = _normalize_page_with_sections(text)
    return normalised


def _trim_front_matter(raw_pages: list[str]) -> list[str]:
    """Drop the title/authors block before "Abstract"/"Abstrak" on page 1.

    Titles have no terminal punctuation and would otherwise be glued to the
    first abstract sentence by the splitter.  The trim only happens when an
    explicit abstract heading appears early on page 1; otherwise the page is
    left untouched so unlabelled abstracts are not lost.
    """
    if not raw_pages:
        return raw_pages
    first = raw_pages[0]
    match = re.search(r"\b(abstract|abstrak)\b", first, re.IGNORECASE)
    if match and 20 < match.start() < 3000:
        first = first[match.start():]
        return [first, *raw_pages[1:]]
    return raw_pages


def detect_language(text: str) -> tuple[str, float]:
    """Return ``("en"|"id", confidence)`` using a transparent stopword vote."""
    words = re.findall(r"[A-Za-zÀ-ÿ]+", text.lower())
    if not words:
        return "en", 0.5
    en_hits = sum(1 for word in words if word in _EN_STOPWORDS)
    id_hits = sum(1 for word in words if word in _ID_STOPWORDS)
    total = en_hits + id_hits
    if total == 0:
        return "en", 0.5
    if id_hits >= 2 and id_hits > en_hits * 1.15:
        confidence = min(0.99, 0.55 + 0.45 * (id_hits / total))
        return "id", round(confidence, 4)
    confidence = min(0.99, 0.55 + 0.45 * (en_hits / total))
    return "en", round(confidence, 4)


def _protect_periods(text: str) -> tuple[str, str]:
    """Replace periods we must not split on with a sentinel character."""
    sentinel = "\u0001"
    protected = text
    for abbreviation in _ABBREVIATIONS:
        # The lookbehind prevents "group." from being treated as "p.".
        pattern = re.compile(r"(?<!\w)" + re.escape(abbreviation), re.IGNORECASE)
        protected = pattern.sub(abbreviation.replace(".", sentinel), protected)
    # Decimal points and numeric ranges.
    protected = re.sub(r"(\d)\.(\d)", rf"\1{sentinel}\2", protected)
    # Single-letter initials ("J. Smith") and "U.S." style acronyms.
    protected = re.sub(r"\b([A-Z])\.(?=\s+[A-Z])", rf"\1{sentinel}", protected)
    protected = re.sub(r"\b([A-Z])\.([A-Z])\.", rf"\1{sentinel}\2{sentinel}", protected)
    return protected, sentinel


def _candidate_sentences(text: str) -> Iterable[str]:
    if not text:
        return []
    protected, sentinel = _protect_periods(text)
    # Split on terminal punctuation followed by a new sentence.  Keep the
    # punctuation with the preceding sentence.
    pieces = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"“'(\[])", protected)
    result: list[str] = []
    for piece in pieces:
        restored = piece.replace(sentinel, ".").strip()
        if not restored:
            continue
        # Very long unpunctuated blocks (e.g. tables) get a hard split at word
        # boundaries rather than being dropped silently.
        if len(restored) > 900:
            words = restored.split()
            chunk: list[str] = []
            for word in words:
                if sum(len(w) + 1 for w in chunk) + len(word) > 800 and chunk:
                    result.append(" ".join(chunk))
                    chunk = []
                chunk.append(word)
            if chunk:
                result.append(" ".join(chunk))
        else:
            result.append(restored)
    return result


def _is_quality_sentence(text: str, min_chars: int, max_chars: int) -> bool:
    stripped = text.strip()
    if len(stripped) < min_chars or len(stripped) > max_chars:
        return False
    if _SKIP_STARTS.match(stripped):
        return False
    letters = sum(ch.isalpha() for ch in stripped)
    if letters < 0.55 * len(stripped):
        return False
    if stripped.isupper():
        return False
    if stripped.count("|") >= 2:
        return False
    if re.search(r"(\.{4,}|_{4,})", stripped):
        return False
    # Reference-list detection: many years / DOIs / journal fragments.
    if len(re.findall(r"\b(19|20)\d{2}\b", stripped)) >= 3:
        return False
    if re.search(r"\bdoi:\s*10\.", stripped, re.IGNORECASE):
        return False
    # Drop table-of-contents / section-number-only lines like "2.1 Methods".
    if re.match(r"^[\d.]+\s+[A-Z][a-z]+$", stripped) and len(stripped) < 40:
        return False
    return True


def split_sentences(
    page_text: str,
    page: int,
    start_index: int = 0,
    min_chars: int = 30,
    max_chars: int = 800,
) -> list[ParsedSentence]:
    """Split a page into verbatim, quality-filtered sentences with offsets."""
    sentences: list[ParsedSentence] = []
    search_from = 0
    for candidate in _candidate_sentences(page_text):
        if not _is_quality_sentence(candidate, min_chars, max_chars):
            search_from += len(candidate)
            continue
        # Locate the candidate in the page text.  The splitter preserves the
        # exact characters, so this is normally an exact match.
        start = page_text.find(candidate, search_from)
        if start < 0:
            start = page_text.find(candidate)
        if start < 0:
            # Should be unreachable; fall back to offsets of the normalised
            # candidate itself rather than inventing text.
            search_from += len(candidate)
            continue
        end = start + len(candidate)
        search_from = end
        sentences.append(
            ParsedSentence(
                text=candidate,
                page=page,
                index=start_index + len(sentences),
                char_start=start,
                char_end=end,
            )
        )
    return sentences


def _trim_references(raw_pages: list[str]) -> int | None:
    """Return the first page index that starts a reference section, if any."""
    for index in range(len(raw_pages) - 1, -1, -1):
        lines = [line.strip() for line in raw_pages[index].splitlines() if line.strip()]
        for line in lines[:12]:
            if _REFERENCE_HEADING.match(line):
                # Only treat it as a references section in the latter half of
                # the document; a heading in an abstract is not a section.
                if index >= max(0, len(raw_pages) // 3):
                    return index
    return None


def _extract_page_text(page) -> str:
    """Extract text preserving two-column academic reading order when present.

    IEEE, Springer, and many SINTA journals use two-column layouts where raw PDF
    stream order can interleave left and right columns.  When blocks cluster
    cleanly on both sides of the page center, read full-width headers first,
    then left column top-to-bottom, right column top-to-bottom, and footers.
    Single-column pages fall back to PyMuPDF's standard text extraction.
    """
    rect = getattr(page, "rect", None)
    page_width = float(rect.width) if rect else 0.0
    if page_width > 200:
        blocks = [
            block
            for block in (page.get_text("blocks") or [])
            if len(block) >= 7 and block[6] == 0 and str(block[4]).strip()
        ]
        mid = page_width * 0.5
        margin = page_width * 0.04
        max_col_width = page_width * 0.55
        left: list[tuple[float, float, str]] = []
        right: list[tuple[float, float, str]] = []
        wide: list[tuple[float, float, str]] = []
        for x0, y0, x1, _y1, text, *_ in blocks:
            width = x1 - x0
            if width < max_col_width and x1 <= mid + margin:
                left.append((y0, x0, str(text).strip()))
            elif width < max_col_width and x0 >= mid - margin:
                right.append((y0, x0, str(text).strip()))
            else:
                wide.append((y0, x0, str(text).strip()))
        if len(left) >= 2 and len(right) >= 2:
            min_col_y = min(min(item[0] for item in left), min(item[0] for item in right))
            top_wide = sorted((item for item in wide if item[0] < min_col_y), key=lambda item: (item[0], item[1]))
            bottom_wide = sorted((item for item in wide if item[0] >= min_col_y), key=lambda item: (item[0], item[1]))
            left.sort(key=lambda item: (item[0], item[1]))
            right.sort(key=lambda item: (item[0], item[1]))
            ordered = top_wide + left + right + bottom_wide
            return "\n".join(item[2] for item in ordered)
    return page.get_text("text") or ""


def _extract_metadata(raw_pages: list[str], metadata: dict | None) -> tuple[str, str, str, str]:
    """Best-effort title, authors, year, and DOI from PDF metadata and front matter."""
    metadata = metadata or {}
    first = raw_pages[0] if raw_pages else ""
    lines = [line.strip() for line in first.splitlines() if line.strip()]
    title = str(metadata.get("title") or "").strip()
    if len(title) < 5 or title.lower() in {"untitled", "microsoft word"}:
        title = ""
        for line in lines[:6]:
            if len(line) >= 15 and not re.match(r"^(abstract|abstrak|doi|http|www)\b", line, re.I):
                title = line
                break
    title = re.sub(r"\s+", " ", title)[:300].strip()

    authors = str(metadata.get("author") or "").strip()
    if not authors:
        title_index = lines.index(title) if title in lines else -1
        candidates = lines[title_index + 1 : title_index + 5] if title_index >= 0 else lines[1:4]
        author_lines = [
            line for line in candidates
            if 3 <= len(line) <= 240 and not re.match(r"^(abstract|abstrak|keywords?|kata kunci|doi)\b", line, re.I)
        ]
        authors = " · ".join(author_lines[:2])
    authors = re.sub(r"\s+", " ", authors)[:300].strip()

    year = ""
    raw_creation = str(metadata.get("creationDate") or "")
    year_match = re.search(r"(19|20)\d{2}", raw_creation)
    if year_match:
        year = year_match.group(0)
    for page_text in raw_pages[:3]:
        for match in re.finditer(r"\b(19|20)\d{2}\b", page_text):
            candidate = match.group(0)
            if 1900 <= int(candidate) <= 2030:
                year = candidate
                break
        if year:
            break

    doi = ""
    for candidate_source in [str(metadata.get("subject") or ""), *raw_pages[:2]]:
        doi_match = _DOI_RE.search(candidate_source)
        if doi_match:
            doi = doi_match.group(1).rstrip(".,;)]}")[:200]
            break

    return title, authors, year, doi


def parse_pdf_bytes(
    data: bytes,
    filename: str,
    *,
    max_bytes: int | None = None,
    max_pages: int = 80,
    min_sentence_chars: int = 30,
    max_sentence_chars: int = 800,
) -> ParsedPaper:
    if fitz is None:  # pragma: no cover
        raise PDFParseError("PyMuPDF tidak terpasang di server.")
    if not data or not data.lstrip().startswith(b"%PDF"):
        raise PDFParseError("File bukan PDF yang valid (header %PDF tidak ditemukan).")
    if max_bytes is not None and len(data) > max_bytes:
        raise PDFParseError(
            f"Ukuran PDF melebihi batas {max_bytes // (1024 * 1024)} MB."
        )
    try:
        document = fitz.open(stream=data, filetype="pdf")
    except Exception as exc:  # pragma: no cover - depends on malformed file
        raise PDFParseError("PDF rusak atau tidak dapat dibuka.") from exc

    try:
        if document.needs_pass:
            raise PDFParseError("PDF terproteksi kata sandi. Harap hapus proteksi lalu unggah ulang.")
        if document.page_count == 0:
            raise PDFParseError("PDF tidak memiliki halaman.")
        if document.page_count > max_pages:
            raise PDFParseError(
                f"PDF memiliki {document.page_count} halaman; batas {max_pages} halaman. "
                "Unggah artikel yang lebih ringkas (mis. hanya bagian utama)."
            )
        raw_pages: list[str] = []
        total_chars = 0
        scanned_pages = 0
        for page in document:
            page_text = _extract_page_text(page)
            if len(page_text) > _MAX_PAGE_CHARS:
                page_text = page_text[:_MAX_PAGE_CHARS]
            total_chars += len(page_text)
            if total_chars > _MAX_TOTAL_CHARS:
                raise PDFParseError(
                    "Jumlah teks PDF terlalu besar untuk diproses dengan aman (batas 2 juta karakter)."
                )
            if len(page_text.strip()) < 40 and page.get_images(full=False):
                scanned_pages += 1
            raw_pages.append(page_text)
        metadata = dict(document.metadata or {})
    finally:
        document.close()

    title, authors, year, doi = _extract_metadata(raw_pages, metadata)
    warnings: list[str] = []
    if scanned_pages > 0:
        warnings.append(
            f"{scanned_pages} halaman terdeteksi sebagai gambar/pindai tanpa teks (OCR) dan dilewati."
        )
    raw_pages = _trim_front_matter(raw_pages)
    reference_start = _trim_references(raw_pages)
    if reference_start is not None:
        warnings.append(
            f"Bagian referensi mulai halaman {reference_start + 1} diabaikan agar matriks hanya berisi isi artikel."
        )
        raw_pages = raw_pages[:reference_start]

    pages: list[str] = []
    page_section_spans: list[list[tuple[int, int, str | None]]] = []
    active_section: str | None = None
    for raw_page in raw_pages:
        normalised_page, spans, active_section = _normalize_page_with_sections(raw_page, active_section)
        pages.append(normalised_page)
        page_section_spans.append(spans)
    page_hashes = [hashlib.sha256(text.encode("utf-8")).hexdigest()[:16] for text in pages]
    if not any(pages):
        raise PDFParseError(
            "Tidak ada teks yang bisa diekstrak (kemungkinan PDF hasil pindai/gambar). "
            "Gunakan PDF dengan teks yang dapat dipilih (OCR)."
        )

    sentences: list[ParsedSentence] = []
    for page_number, (page_text, spans) in enumerate(zip(pages, page_section_spans), start=1):
        for span_start, span_end, span_section in spans:
            segment_text = page_text[span_start:span_end]
            seg_sentences = split_sentences(
                segment_text,
                page=page_number,
                start_index=len(sentences),
                min_chars=min_sentence_chars,
                max_chars=max_sentence_chars,
            )
            for sentence in seg_sentences:
                sentence.char_start += span_start
                sentence.char_end += span_start
                sentence.section = span_section
            sentences.extend(seg_sentences)
    if not sentences:
        raise PDFParseError(
            "Tidak ada kalimat utuh yang bisa diekstrak. Pastikan PDF berisi teks artikel, bukan gambar."
        )

    language, language_confidence = detect_language(" ".join(pages))
    word_count = sum(len(page_text.split()) for page_text in pages)
    return ParsedPaper(
        filename=filename,
        page_count=len(pages),
        pages=pages,
        sentences=sentences,
        language=language,
        language_confidence=language_confidence,
        source_sha256=hashlib.sha256(data).hexdigest(),
        title=title,
        authors=authors,
        year=year,
        doi=doi,
        word_count=word_count,
        page_hashes=page_hashes,
        warnings=warnings,
    )


def verify_sentence_anchor(parsed: ParsedPaper, text: str, page: int) -> bool:
    """Test helper / audit primitive: is ``text`` really on ``page``?"""
    return text in parsed.page_text(page)
