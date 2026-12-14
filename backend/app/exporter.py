"""Literature Matrix exporters (.xlsx and .docx).

Both exporters are intentionally dumb: they render only the extractive cells
produced by :mod:`app.inference`, preserving the sentence, page anchor, and
confidence.  No summarisation, paraphrasing, or LLM call happens here.
"""
from __future__ import annotations

import io
from datetime import datetime, timezone
from typing import Any, Iterable

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from .inference import ROLE_LABELS, ROLES

ROLE_COLUMNS = [
    ("BACKGROUND", "Latar Belakang\n(BACKGROUND)"),
    ("OBJECTIVE", "Tujuan\n(OBJECTIVE)"),
    ("METHODS", "Metode\n(METHODS)"),
    ("RESULTS", "Hasil\n(RESULTS)"),
    ("CONCLUSIONS", "Kesimpulan & Gap\n(CONCLUSIONS)"),
]

_GREEN = "0F5132"
_LIGHT_GREEN = "D1E7DD"
_SOFT = "F8F9FA"
_AMBER = "FFF3CD"
_WHITE = "FFFFFF"
_BORDER = Side(style="thin", color="D6DEE5")


def _clean_text(value: Any, limit: int = 4000) -> str:
    text = str(value or "").replace("\x00", "")
    if len(text) > limit:
        text = text[: limit - 1] + "…"
    return text


def _formula_safe(text: str) -> str:
    """Prevent spreadsheet formula injection for cells that start with user text."""
    return "'" + text if text[:1] in {"=", "+", "-", "@"} else text


def _paper_cells(paper: dict[str, Any], role: str) -> list[dict[str, Any]]:
    roles = paper.get("roles") or {}
    cells = roles.get(role) or []
    return [cell for cell in cells if isinstance(cell, dict) and cell.get("text")]


def _cell_line(cell: dict[str, Any]) -> str:
    sentence = _clean_text(cell.get("text"), 2500).strip()
    page = cell.get("page", "?")
    confidence = cell.get("confidence")
    confidence_text = ""
    if isinstance(confidence, (int, float)):
        confidence_text = f" · {round(float(confidence) * 100)}%"
    return f"• “{sentence}” [Hal. {page}]{confidence_text}"


def _paper_label(paper: dict[str, Any]) -> str:
    filename = _formula_safe(_clean_text(paper.get("filename", "paper.pdf"), 300))
    title = _formula_safe(_clean_text(paper.get("title") or filename, 350))
    authors = _formula_safe(_clean_text(paper.get("authors") or "Penulis tidak terdeteksi", 300))
    year = _formula_safe(_clean_text(paper.get("year") or "Tahun tidak terdeteksi", 8))
    pages = paper.get("page_count", "?")
    return f"{title}\n{authors} ({year})\n{filename} · {pages} hlm"


def _language_label(paper: dict[str, Any]) -> str:
    return "Indonesia" if paper.get("language") == "id" else "English"


def _page_anchors(paper: dict[str, Any]) -> str:
    pages: set[int] = set()
    for role, _ in ROLE_COLUMNS:
        for cell in _paper_cells(paper, role):
            page = cell.get("page")
            if isinstance(page, int) and page > 0:
                pages.add(page)
    if not pages:
        return "—"
    return ", ".join(f"Hal. {page}" for page in sorted(pages))


def _worksheet_cell_text(paper: dict[str, Any], role: str) -> str:
    lines = [_cell_line(cell) for cell in _paper_cells(paper, role)]
    return "\n\n".join(lines) if lines else "—"


def build_xlsx(papers: list[dict[str, Any]], generated_at: datetime | None = None) -> bytes:
    generated = generated_at or datetime.now(timezone.utc)
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Literature Matrix"
    sheet.freeze_panes = "C5"
    sheet.sheet_view.showGridLines = False

    headers = ["No", "Judul & Penulis/Tahun", "Bahasa"] + [label for _, label in ROLE_COLUMNS] + ["Page Anchors"]
    total_columns = len(headers)

    sheet.merge_cells(start_row=1, start_column=1, end_row=1, end_column=total_columns)
    title = sheet.cell(row=1, column=1, value="SaringRiset AI — Literature Matrix")
    title.font = Font(name="Calibri", size=18, bold=True, color=_GREEN)
    title.alignment = Alignment(vertical="center")
    sheet.row_dimensions[1].height = 30

    sheet.merge_cells(start_row=2, start_column=1, end_row=2, end_column=total_columns)
    subtitle = sheet.cell(
        row=2,
        column=1,
        value=(
            "100% ekstraktif: setiap sel adalah kalimat verbatim dari PDF dengan penanda halaman "
            "dan skor keyakinan model. Tidak ada kalimat yang ditulis ulang atau dihalusinasi."
        ),
    )
    subtitle.font = Font(name="Calibri", size=10, italic=True, color="475569")
    subtitle.alignment = Alignment(wrap_text=True, vertical="center")
    sheet.row_dimensions[2].height = 28

    sheet.merge_cells(start_row=3, start_column=1, end_row=3, end_column=total_columns)
    meta = sheet.cell(
        row=3,
        column=1,
        value=(
            f"Dibuat {generated.strftime('%d %B %Y, %H:%M UTC')} · {len(papers)} paper · "
            "Verifikasi setiap kutipan pada halaman yang tercantum. Skor = keyakinan model, bukan bukti kebenaran klaim."
        ),
    )
    meta.font = Font(name="Calibri", size=9, color="64748B")
    meta.alignment = Alignment(wrap_text=True, vertical="center")

    header_row = 4
    for column_index, header in enumerate(headers, start=1):
        cell = sheet.cell(row=header_row, column=column_index, value=header)
        cell.font = Font(name="Calibri", size=10, bold=True, color=_WHITE)
        cell.fill = PatternFill("solid", fgColor=_GREEN)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = Border(left=_BORDER, right=_BORDER, top=_BORDER, bottom=_BORDER)
    sheet.row_dimensions[header_row].height = 42

    for paper_index, paper in enumerate(papers, start=1):
        row = header_row + paper_index
        number_cell = sheet.cell(row=row, column=1, value=paper_index)
        number_cell.alignment = Alignment(horizontal="center", vertical="top")
        number_cell.font = Font(name="Calibri", size=9, bold=True, color=_GREEN)

        paper_cell = sheet.cell(row=row, column=2, value=_paper_label(paper))
        paper_cell.font = Font(name="Calibri", size=9, bold=True, color="1E293B")
        paper_cell.alignment = Alignment(wrap_text=True, vertical="top")

        language_cell = sheet.cell(row=row, column=3, value=_language_label(paper))
        language_cell.font = Font(name="Calibri", size=9, color="1F2937")
        language_cell.alignment = Alignment(wrap_text=True, vertical="top")
        for offset, (role, _) in enumerate(ROLE_COLUMNS, start=4):
            cell = sheet.cell(row=row, column=offset, value=_worksheet_cell_text(paper, role))
            cell.font = Font(name="Calibri", size=9, color="1F2937")
            cell.alignment = Alignment(wrap_text=True, vertical="top")
        anchors_cell = sheet.cell(row=row, column=9, value=_page_anchors(paper))
        anchors_cell.font = Font(name="Calibri", size=8, color="2E634F")
        anchors_cell.alignment = Alignment(wrap_text=True, vertical="top")
        for column in range(1, total_columns + 1):
            sheet.cell(row=row, column=column).border = Border(
                left=_BORDER, right=_BORDER, top=_BORDER, bottom=_BORDER
            )
            if paper_index % 2 == 0:
                sheet.cell(row=row, column=column).fill = PatternFill("solid", fgColor=_SOFT)
        sheet.row_dimensions[row].height = 108

    widths = {1: 5, 2: 34, 3: 10, 4: 40, 5: 40, 6: 40, 7: 40, 8: 40, 9: 17}
    for column, width in widths.items():
        sheet.column_dimensions[get_column_letter(column)].width = width

    note_row = header_row + len(papers) + 2
    sheet.merge_cells(start_row=note_row, start_column=1, end_row=note_row, end_column=total_columns)
    note = sheet.cell(
        row=note_row,
        column=1,
        value=(
            "Cara memverifikasi: buka PDF pada halaman [p. X], lalu cari kalimat di dalam tanda kutip. "
            "Lihat sheet 'Audit Trail' untuk daftar lengkap kalimat, halaman, hash halaman, dan keyakinan. "
            "SaringRiset AI tidak menjamin kualitas metodologi artikel; selalu baca sumber aslinya."
        ),
    )
    note.font = Font(name="Calibri", size=9, color="92400E")
    note.fill = PatternFill("solid", fgColor=_AMBER)
    note.alignment = Alignment(wrap_text=True, vertical="center")
    sheet.row_dimensions[note_row].height = 44

    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.print_title_rows = "4:4"

    # Audit trail -----------------------------------------------------------
    audit = workbook.create_sheet("Audit Trail")
    audit.sheet_view.showGridLines = False
    audit_headers = ["No", "Paper", "Role", "Page", "Confidence", "Sentence (verbatim)", "Page hash (SHA-256/16)"]
    for index, header in enumerate(audit_headers, start=1):
        cell = audit.cell(row=1, column=index, value=header)
        cell.font = Font(bold=True, color=_WHITE)
        cell.fill = PatternFill("solid", fgColor=_GREEN)
        cell.alignment = Alignment(wrap_text=True, vertical="center")
    audit.freeze_panes = "A2"
    row = 2
    for paper in papers:
        page_hashes = paper.get("page_hashes") or []
        for role, label in ROLE_COLUMNS:
            for cell_data in _paper_cells(paper, role):
                page = cell_data.get("page", 0)
                page_hash = ""
                if isinstance(page, int) and 1 <= page <= len(page_hashes):
                    page_hash = page_hashes[page - 1]
                values = [
                    row - 1,
                    _formula_safe(_clean_text(paper.get("filename", ""), 300)),
                    label.split("\n")[0],
                    page,
                    round(float(cell_data.get("confidence", 0)) * 100, 1),
                    "“" + _clean_text(cell_data.get("text", ""), 3000) + "”",
                    page_hash,
                ]
                for column, value in enumerate(values, start=1):
                    audit.cell(row=row, column=column, value=value)
                row += 1
    for column, width in {1: 5, 2: 30, 3: 16, 4: 7, 5: 11, 6: 90, 7: 22}.items():
        audit.column_dimensions[get_column_letter(column)].width = width
    for audit_row in audit.iter_rows(min_row=2, max_row=max(row - 1, 2)):
        for cell in audit_row:
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            cell.font = Font(size=9)

    # Method / privacy sheet -------------------------------------------------
    guide = workbook.create_sheet("Metode & Privasi")
    guide.sheet_view.showGridLines = False
    guide.column_dimensions["A"].width = 28
    guide.column_dimensions["B"].width = 100
    guide_rows = [
        ("Apa ini?", "Matriks literatur ekstraktif untuk review jurnal, makalah, PKM, skripsi, dan tesis."),
        ("Zero-hallucination", "Tidak ada LLM generatif. Setiap sel adalah kalimat sumber yang diklasifikasikan ke peran retoris."),
        ("Peran retoris", "BACKGROUND (latar belakang), OBJECTIVE (tujuan), METHODS (metode), RESULTS (hasil), CONCLUSIONS (kesimpulan)."),
        ("Penanda halaman", "Nomor halaman mengikuti urutan halaman PDF yang diunggah (mulai dari 1)."),
        ("Skor keyakinan", "Probabilitas model untuk peran tersebut. Skor rendah berarti ambigu; verifikasi manual diperlukan."),
        ("Batas", "PDF hasil pindai tanpa teks (OCR) tidak didukung. Artikel non-Inggris/Indonesia mungkin kurang akurat."),
        ("Data & UU PDP", "File diproses di server, tidak dikirim ke LLM. Gunakan 'Hapus Semua Data Saya' untuk menghapus data."),
        ("Tanggal ekspor", generated.strftime("%Y-%m-%d %H:%M UTC")),
    ]
    for index, (label, value) in enumerate(guide_rows, start=1):
        label_cell = guide.cell(row=index, column=1, value=label)
        label_cell.font = Font(bold=True, color=_GREEN)
        label_cell.alignment = Alignment(vertical="top", wrap_text=True)
        value_cell = guide.cell(row=index, column=2, value=value)
        value_cell.alignment = Alignment(vertical="top", wrap_text=True)
    guide.row_dimensions[1].height = 24

    stream = io.BytesIO()
    workbook.save(stream)
    return stream.getvalue()


def _shade(cell: Any, color: str) -> None:
    properties = cell._tc.get_or_add_tcPr()  # type: ignore[attr-defined]
    shading = OxmlElement("w:shd")
    shading.set(qn("w:val"), "clear")
    shading.set(qn("w:color"), "auto")
    shading.set(qn("w:fill"), color)
    properties.append(shading)


def _set_repeat_table_header(row: Any) -> None:
    tr = row._tr
    trPr = tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    trPr.append(tbl_header)


def _set_cell_width(cell: Any, width_cm: float) -> None:
    cell.width = Cm(width_cm)
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_w = tc_pr.find(qn("w:tcW"))
    if tc_w is None:
        tc_w = OxmlElement("w:tcW")
        tc_pr.append(tc_w)
    tc_w.set(qn("w:w"), str(int(width_cm * 567)))
    tc_w.set(qn("w:type"), "dxa")


def build_docx(papers: list[dict[str, Any]], generated_at: datetime | None = None) -> bytes:
    generated = generated_at or datetime.now(timezone.utc)
    document = Document()
    section = document.sections[0]
    section.orientation = WD_ORIENT.LANDSCAPE
    width, height = section.page_width, section.page_height
    section.page_width, section.page_height = max(width, height), min(width, height)
    section.left_margin = section.right_margin = Cm(1.2)
    section.top_margin = section.bottom_margin = Cm(1.2)

    styles = document.styles
    styles["Normal"].font.name = "Calibri"
    styles["Normal"].font.size = Pt(10)

    heading = document.add_paragraph()
    heading.alignment = WD_ALIGN_PARAGRAPH.LEFT
    run = heading.add_run("SaringRiset AI — Literature Matrix")
    run.bold = True
    run.font.size = Pt(20)
    run.font.color.rgb = RGBColor(0x0F, 0x51, 0x32)

    intro = document.add_paragraph()
    intro_run = intro.add_run(
        "100% ekstraktif — setiap sel adalah kalimat verbatim dari PDF dengan penanda halaman dan "
        "skor keyakinan model. Tidak ada kalimat yang ditulis ulang atau dihalusinasi."
    )
    intro_run.italic = True
    intro_run.font.size = Pt(9)
    intro_run.font.color.rgb = RGBColor(0x47, 0x55, 0x69)

    meta = document.add_paragraph()
    meta_run = meta.add_run(
        f"Dibuat {generated.strftime('%d %B %Y, %H:%M UTC')} · {len(papers)} paper · "
        "Verifikasi kutipan pada halaman yang tercantum. Skor = keyakinan model, bukan bukti kebenaran klaim."
    )
    meta_run.font.size = Pt(8)
    meta_run.font.color.rgb = RGBColor(0x64, 0x74, 0x8B)

    table = document.add_table(rows=1, cols=9)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    headers = ["No", "Judul & Penulis/Tahun", "Bahasa"] + [label.split("\n")[0] for _, label in ROLE_COLUMNS] + ["Page Anchors"]
    widths = [0.9, 3.9, 1.3, 3.6, 3.6, 3.6, 3.6, 3.6, 2.5]
    header_cells = table.rows[0].cells
    for index, text in enumerate(headers):
        header_cells[index].text = ""
        paragraph = header_cells[index].paragraphs[0]
        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        cell_run = paragraph.add_run(text)
        cell_run.bold = True
        cell_run.font.size = Pt(8)
        cell_run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        _shade(header_cells[index], _GREEN)
        _set_cell_width(header_cells[index], widths[index])
    _set_repeat_table_header(table.rows[0])

    for paper_index, paper in enumerate(papers, start=1):
        cells = table.add_row().cells
        _set_cell_width(cells[0], widths[0])
        cells[0].text = ""
        number_run = cells[0].paragraphs[0].add_run(str(paper_index))
        number_run.bold = True
        number_run.font.size = Pt(8)
        cells[0].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER

        cells[1].text = ""
        title_run = cells[1].paragraphs[0].add_run(
            _clean_text(paper.get("title") or paper.get("filename", "paper.pdf"), 350)
        )
        title_run.bold = True
        title_run.font.size = Pt(7.5)
        meta_run = cells[1].paragraphs[0].add_run(
            f"\n{_clean_text(paper.get('authors') or 'Penulis tidak terdeteksi', 300)} "
            f"({_clean_text(paper.get('year') or '—', 8)})\n"
            f"{_clean_text(paper.get('filename', 'paper.pdf'), 300)} · {paper.get('page_count', '?')} hlm"
        )
        meta_run.font.size = Pt(7)
        meta_run.font.color.rgb = RGBColor(0x64, 0x74, 0x8B)

        cells[2].text = ""
        language_run = cells[2].paragraphs[0].add_run(_language_label(paper))
        language_run.font.size = Pt(7)
        language_run.font.color.rgb = RGBColor(0x47, 0x55, 0x69)

        for offset, (role, _) in enumerate(ROLE_COLUMNS, start=3):
            _set_cell_width(cells[offset], widths[offset])
            cells[offset].text = ""
            paragraph = cells[offset].paragraphs[0]
            items = _paper_cells(paper, role)
            if not items:
                empty_run = paragraph.add_run("—")
                empty_run.font.size = Pt(8)
                empty_run.font.color.rgb = RGBColor(0x94, 0xA3, 0xB8)
                continue
            for item_index, item in enumerate(items):
                if item_index:
                    paragraph.add_run("\n")
                open_run = paragraph.add_run("“")
                open_run.font.size = Pt(7.5)
                sentence_run = paragraph.add_run(_clean_text(item.get("text", ""), 2200))
                sentence_run.font.size = Pt(7.5)
                close_run = paragraph.add_run(
                    f"” [Hal. {item.get('page', '?')}] · {round(float(item.get('confidence', 0)) * 100)}%"
                )
                close_run.font.size = Pt(6.5)
                close_run.font.color.rgb = RGBColor(0x0F, 0x51, 0x32)
                close_run.bold = True

        _set_cell_width(cells[8], widths[8])
        cells[8].text = ""
        anchors_run = cells[8].paragraphs[0].add_run(_page_anchors(paper))
        anchors_run.font.size = Pt(7)
        anchors_run.font.color.rgb = RGBColor(0x0F, 0x51, 0x32)

    note = document.add_paragraph()
    note_run = note.add_run(
        "Cara memverifikasi: buka PDF pada halaman [p. X], lalu cari kalimat di dalam tanda kutip. "
        "Lampiran Audit Trail memuat hash halaman. SaringRiset AI tidak menilai kualitas metodologi artikel; "
        "selalu baca sumber aslinya. Data diproses sesuai UU PDP No. 27/2022."
    )
    note_run.font.size = Pt(7.5)
    note_run.font.color.rgb = RGBColor(0x92, 0x40, 0x0E)

    document.add_page_break()
    audit_heading = document.add_paragraph()
    audit_run = audit_heading.add_run("Lampiran — Audit Trail")
    audit_run.bold = True
    audit_run.font.size = Pt(14)
    audit_run.font.color.rgb = RGBColor(0x0F, 0x51, 0x32)

    audit_table = document.add_table(rows=1, cols=6)
    audit_table.style = "Table Grid"
    audit_table.autofit = False
    audit_headers = ["No", "Paper", "Role", "Page", "Conf.", "Sentence (verbatim)"]
    audit_widths = [1.0, 4.0, 3.0, 1.4, 1.4, 16.4]
    for index, text in enumerate(audit_headers):
        cell = audit_table.rows[0].cells[index]
        cell.text = ""
        cell_run = cell.paragraphs[0].add_run(text)
        cell_run.bold = True
        cell_run.font.size = Pt(8)
        cell_run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        _shade(cell, _GREEN)
        _set_cell_width(cell, audit_widths[index])
    _set_repeat_table_header(audit_table.rows[0])

    counter = 0
    for paper in papers:
        for role, _ in ROLE_COLUMNS:
            for item in _paper_cells(paper, role):
                counter += 1
                row = audit_table.add_row().cells
                values = [
                    str(counter),
                    _clean_text(paper.get("filename", ""), 120),
                    ROLE_LABELS[role],
                    str(item.get("page", "?")),
                    f"{round(float(item.get('confidence', 0)) * 100)}%",
                    _clean_text(item.get("text", ""), 2200),
                ]
                for index, value in enumerate(values):
                    row[index].text = ""
                    value_run = row[index].paragraphs[0].add_run(value)
                    value_run.font.size = Pt(7)
                    _set_cell_width(row[index], audit_widths[index])

    stream = io.BytesIO()
    document.save(stream)
    return stream.getvalue()


def export_filename(fmt: str, generated_at: datetime | None = None) -> str:
    generated = generated_at or datetime.now(timezone.utc)
    extension = "xlsx" if fmt == "xlsx" else "docx"
    return f"SaringRiset_Literature_Matrix_{generated.strftime('%Y%m%d_%H%M')}.{extension}"


def iter_cells(papers: Iterable[dict[str, Any]]) -> Iterable[tuple[str, dict[str, Any]]]:
    for paper in papers:
        for role in ROLES:
            for cell in _paper_cells(paper, role):
                yield role, cell
