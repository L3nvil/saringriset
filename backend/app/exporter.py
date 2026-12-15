"""Literature Matrix exporters (.xlsx and .docx).

Both exporters are strictly extractive: they render only the verbatim cells
produced by :mod:`app.inference`, preserving exact quotes, page anchors, and
model confidence scores.  No summarisation, paraphrasing, or LLM call happens here.
"""
from __future__ import annotations

import io
import math
import re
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

_FONT = "Arial"
_GREEN = "0F5132"
_LIGHT_GREEN = "E6F2EC"
_SOFT = "F8FAFC"
_AMBER = "FEF3C7"
_WHITE = "FFFFFF"
_BORDER_COLOR = "CBD5E1"
_BORDER = Side(style="thin", color=_BORDER_COLOR)
_THICK_GREEN = Side(style="medium", color=_GREEN)


def _clean_text(value: Any, limit: int = 4000) -> str:
    text = str(value or "").replace("\x00", "")
    if len(text) > limit:
        text = text[: limit - 1] + "…"
    return text


def _formula_safe(text: str) -> str:
    """Prevent spreadsheet formula injection for cells that start with user text."""
    return "'" + text if text[:1] in {"=", "+", "-", "@", "\t", "\r"} else text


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
    doi = _clean_text(paper.get("doi") or "", 160).strip()
    lines = [title, f"{authors} ({year})", f"{filename} · {pages} hlm"]
    if doi:
        lines.append(f"DOI: {_formula_safe(doi)}")
    return "\n".join(lines)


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


def _estimate_row_height(
    values: list[tuple[str, float]],
    *,
    line_height: float = 14.5,
    padding: float = 14.0,
    min_height: float = 48.0,
    max_height: float = 340.0,
) -> float:
    """Estimate wrapped row height in points from column widths so text never clips."""
    max_lines = 1
    for text, col_width in values:
        if not text:
            continue
        chars_per_line = max(10, int(col_width * 0.92))
        lines = 0
        for paragraph in text.split("\n"):
            lines += max(1, math.ceil(len(paragraph) / chars_per_line))
        if lines > max_lines:
            max_lines = lines
    return min(max_height, max(min_height, max_lines * line_height + padding))


def build_xlsx(papers: list[dict[str, Any]], generated_at: datetime | None = None) -> bytes:
    generated = generated_at or datetime.now(timezone.utc)
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Literature Matrix"
    sheet.freeze_panes = "C5"
    sheet.sheet_view.showGridLines = False

    headers = ["No", "Judul & Penulis/Tahun", "Bahasa"] + [label for _, label in ROLE_COLUMNS] + ["Page Anchors"]
    total_columns = len(headers)
    widths = {1: 5, 2: 34, 3: 11, 4: 40, 5: 40, 6: 40, 7: 40, 8: 40, 9: 18}

    sheet.merge_cells(start_row=1, start_column=1, end_row=1, end_column=total_columns)
    title = sheet.cell(row=1, column=1, value="SaringRiset AI — Literature Matrix")
    title.font = Font(name=_FONT, size=16, bold=True, color=_GREEN)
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
    subtitle.font = Font(name=_FONT, size=9.5, italic=True, color="475569")
    subtitle.alignment = Alignment(wrap_text=True, vertical="center")
    sheet.row_dimensions[2].height = 24

    sheet.merge_cells(start_row=3, start_column=1, end_row=3, end_column=total_columns)
    meta = sheet.cell(
        row=3,
        column=1,
        value=(
            f"Dibuat {generated.strftime('%d %B %Y, %H:%M UTC')} · {len(papers)} paper · "
            "Verifikasi kutipan pada [Hal. X]. Skor = probabilitas model, bukan verifikasi klaim ilmiah."
        ),
    )
    meta.font = Font(name=_FONT, size=8.5, color="64748B")
    meta.alignment = Alignment(wrap_text=True, vertical="center")
    sheet.row_dimensions[3].height = 20

    header_row = 4
    header_fill = PatternFill("solid", fgColor=_GREEN)
    cell_border = Border(left=_BORDER, right=_BORDER, top=_BORDER, bottom=_BORDER)
    for column_index, header in enumerate(headers, start=1):
        cell = sheet.cell(row=header_row, column=column_index, value=header)
        cell.font = Font(name=_FONT, size=9.5, bold=True, color=_WHITE)
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = cell_border
    sheet.row_dimensions[header_row].height = 38

    zebra_fill = PatternFill("solid", fgColor=_SOFT)
    for paper_index, paper in enumerate(papers, start=1):
        row = header_row + paper_index
        number_cell = sheet.cell(row=row, column=1, value=paper_index)
        number_cell.alignment = Alignment(horizontal="center", vertical="top")
        number_cell.font = Font(name=_FONT, size=9, bold=True, color=_GREEN)

        paper_text = _paper_label(paper)
        paper_cell = sheet.cell(row=row, column=2, value=paper_text)
        paper_cell.font = Font(name=_FONT, size=9, bold=True, color="0F172A")
        paper_cell.alignment = Alignment(wrap_text=True, vertical="top")

        language_text = _language_label(paper)
        language_cell = sheet.cell(row=row, column=3, value=language_text)
        language_cell.font = Font(name=_FONT, size=9, color="1F2937")
        language_cell.alignment = Alignment(horizontal="center", wrap_text=True, vertical="top")

        row_measure: list[tuple[str, float]] = [(paper_text, widths[2])]
        for offset, (role, _) in enumerate(ROLE_COLUMNS, start=4):
            text = _worksheet_cell_text(paper, role)
            cell = sheet.cell(row=row, column=offset, value=text)
            cell.font = Font(name=_FONT, size=9, color="1F2937")
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            row_measure.append((text, widths[offset]))

        anchors_text = _page_anchors(paper)
        anchors_cell = sheet.cell(row=row, column=9, value=anchors_text)
        anchors_cell.font = Font(name=_FONT, size=8.5, bold=True, color=_GREEN)
        anchors_cell.alignment = Alignment(wrap_text=True, vertical="top")
        row_measure.append((anchors_text, widths[9]))

        for column in range(1, total_columns + 1):
            c = sheet.cell(row=row, column=column)
            c.border = cell_border
            if paper_index % 2 == 0:
                c.fill = zebra_fill
        sheet.row_dimensions[row].height = _estimate_row_height(row_measure)

    for column, width in widths.items():
        sheet.column_dimensions[get_column_letter(column)].width = width

    last_data_row = header_row + len(papers)
    if papers:
        sheet.auto_filter.ref = f"A{header_row}:I{last_data_row}"

    # Audit trail (built before summary formulas so we know the exact last audit row)
    audit = workbook.create_sheet("Audit Trail")
    audit.sheet_view.showGridLines = False
    audit_headers = ["No", "Paper", "Role", "Page", "Confidence", "Sentence (verbatim)", "Page hash (SHA-256/16)"]
    audit_widths = {1: 6, 2: 30, 3: 18, 4: 8, 5: 13, 6: 88, 7: 22}
    for index, header in enumerate(audit_headers, start=1):
        cell = audit.cell(row=1, column=index, value=header)
        cell.font = Font(name=_FONT, size=9.5, bold=True, color=_WHITE)
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = cell_border
    audit.row_dimensions[1].height = 28
    audit.freeze_panes = "A2"

    audit_row_idx = 2
    for paper in papers:
        page_hashes = paper.get("page_hashes") or []
        for role, label in ROLE_COLUMNS:
            for cell_data in _paper_cells(paper, role):
                page = cell_data.get("page", 0)
                page_hash = ""
                if isinstance(page, int) and 1 <= page <= len(page_hashes):
                    page_hash = page_hashes[page - 1]
                confidence_fraction = round(float(cell_data.get("confidence", 0.0)), 4)
                sentence_str = "“" + _clean_text(cell_data.get("text", ""), 3000) + "”"
                values = [
                    audit_row_idx - 1,
                    _formula_safe(_clean_text(paper.get("filename", ""), 300)),
                    label.split("\n")[0],
                    page,
                    confidence_fraction,
                    sentence_str,
                    page_hash,
                ]
                for column, value in enumerate(values, start=1):
                    c = audit.cell(row=audit_row_idx, column=column, value=value)
                    c.font = Font(name=_FONT, size=9, color="1F2937")
                    c.border = cell_border
                    if audit_row_idx % 2 == 1:
                        c.fill = zebra_fill
                    if column in {1, 4}:
                        c.alignment = Alignment(horizontal="center", vertical="top")
                    elif column == 5:
                        c.number_format = "0.0%"
                        c.alignment = Alignment(horizontal="right", vertical="top")
                    else:
                        c.alignment = Alignment(wrap_text=True, vertical="top")
                audit.row_dimensions[audit_row_idx].height = _estimate_row_height(
                    [(sentence_str, audit_widths[6])],
                    line_height=14.0,
                    padding=8.0,
                    min_height=22.0,
                    max_height=180.0,
                )
                audit_row_idx += 1

    audit_last_row = max(2, audit_row_idx - 1)
    for column, width in audit_widths.items():
        audit.column_dimensions[get_column_letter(column)].width = width
    if audit_row_idx > 2:
        audit.auto_filter.ref = f"A1:G{audit_last_row}"
    audit.page_setup.orientation = "landscape"
    audit.page_setup.fitToWidth = 1
    audit.page_setup.fitToHeight = 0
    audit.sheet_properties.pageSetUpPr.fitToPage = True
    audit.print_title_rows = "1:1"

    # Dynamic formula summary row on Literature Matrix (Excel-2007-safe functions)
    summary_row = last_data_row + 1
    summary_fill = PatternFill("solid", fgColor=_LIGHT_GREEN)
    summary_border = Border(left=_BORDER, right=_BORDER, top=_THICK_GREEN, bottom=_BORDER)
    if papers:
        sheet.cell(row=summary_row, column=1, value="Σ")
        sheet.cell(
            row=summary_row,
            column=2,
            value=f'="Total: "&COUNTA(B5:B{last_data_row})&" paper"',
        )
        sheet.cell(
            row=summary_row,
            column=3,
            value=f'="ID "&COUNTIF(C5:C{last_data_row},"Indonesia")&" / EN "&COUNTIF(C5:C{last_data_row},"English")',
        )
        for offset in range(4, 9):
            col_letter = get_column_letter(offset)
            cov_cell = sheet.cell(
                row=summary_row,
                column=offset,
                value=f'=COUNTA({col_letter}5:{col_letter}{last_data_row})-COUNTIF({col_letter}5:{col_letter}{last_data_row},"—")',
            )
            cov_cell.number_format = '0" paper terisi"'
        avg_cell = sheet.cell(
            row=summary_row,
            column=9,
            value=f"=IFERROR(AVERAGE('Audit Trail'!E2:E{audit_last_row}),0)",
        )
        avg_cell.number_format = '"Avg "0.0%'
        for col in range(1, total_columns + 1):
            c = sheet.cell(row=summary_row, column=col)
            c.font = Font(name=_FONT, size=9, bold=True, color=_GREEN)
            c.fill = summary_fill
            c.border = summary_border
            c.alignment = Alignment(
                horizontal="center" if col in {1, 3, 9} else "left",
                vertical="center",
                wrap_text=True,
            )
        sheet.row_dimensions[summary_row].height = 26

    note_row = (summary_row if papers else last_data_row) + 2
    sheet.merge_cells(start_row=note_row, start_column=1, end_row=note_row, end_column=total_columns)
    note = sheet.cell(
        row=note_row,
        column=1,
        value=(
            "Cara memverifikasi: buka PDF pada halaman [Hal. X], lalu cari kalimat di dalam tanda kutip. "
            "Lihat sheet 'Audit Trail' untuk daftar lengkap kalimat, halaman, hash halaman, dan skor keyakinan. "
            "SaringRiset AI tidak menjamin kualitas metodologi artikel; selalu baca sumber aslinya."
        ),
    )
    note.font = Font(name=_FONT, size=8.5, color="92400E")
    note.fill = PatternFill("solid", fgColor=_AMBER)
    note.alignment = Alignment(wrap_text=True, vertical="center")
    sheet.row_dimensions[note_row].height = 38

    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.print_title_rows = "4:4"

    # Method / privacy sheet -------------------------------------------------
    guide = workbook.create_sheet("Metodologi")
    guide.sheet_view.showGridLines = False
    guide.column_dimensions["A"].width = 26
    guide.column_dimensions["B"].width = 98
    guide_rows = [
        ("Apa ini?", "Matriks literatur ekstraktif untuk review jurnal, makalah, PKM, skripsi, dan tesis."),
        ("Zero-hallucination", "Tidak ada LLM generatif. Setiap sel adalah kalimat sumber yang diklasifikasikan ke peran retoris."),
        ("Peran retoris", "BACKGROUND (latar belakang), OBJECTIVE (tujuan), METHODS (metode), RESULTS (hasil), CONCLUSIONS (kesimpulan)."),
        ("Penanda halaman", "Nomor halaman mengikuti urutan halaman PDF yang diunggah (mulai dari 1)."),
        ("Skor keyakinan", "Probabilitas model untuk peran tersebut (disimpan sebagai desimal 0–1 dengan format persen di Audit Trail)."),
        ("Batas", "PDF hasil pindai tanpa lapisan teks (OCR) tidak didukung. Artikel non-Inggris/Indonesia mungkin kurang akurat."),
        ("Data & UU PDP", "File diproses di server, raw PDF langsung dihapus setelah ekstraksi, tidak dikirim ke LLM. Hapus kapan saja via 'Hapus Data'."),
        ("Tanggal ekspor", generated.strftime("%Y-%m-%d %H:%M UTC")),
    ]
    for index, (label, value) in enumerate(guide_rows, start=1):
        label_cell = guide.cell(row=index, column=1, value=label)
        label_cell.font = Font(name=_FONT, size=9.5, bold=True, color=_GREEN)
        label_cell.alignment = Alignment(vertical="top", wrap_text=True)
        label_cell.border = cell_border
        if index % 2 == 0:
            label_cell.fill = zebra_fill
        value_cell = guide.cell(row=index, column=2, value=value)
        value_cell.font = Font(name=_FONT, size=9.5, color="1F2937")
        value_cell.alignment = Alignment(vertical="top", wrap_text=True)
        value_cell.border = cell_border
        if index % 2 == 0:
            value_cell.fill = zebra_fill
        guide.row_dimensions[index].height = 28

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
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)


def _set_row_cant_split(row: Any) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    tr_pr.append(OxmlElement("w:cantSplit"))


def _set_cell_width(cell: Any, width_cm: float) -> None:
    cell.width = Cm(width_cm)
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_w = tc_pr.find(qn("w:tcW"))
    if tc_w is None:
        tc_w = OxmlElement("w:tcW")
        tc_pr.append(tc_w)
    tc_w.set(qn("w:w"), str(round(width_cm * 567)))
    tc_w.set(qn("w:type"), "dxa")


def _configure_table_layout(table: Any, widths_cm: list[float]) -> None:
    """Apply explicit DXA tblGrid, soft borders, and cell padding (Word + Google Docs)."""
    tbl = table._tbl
    tbl_pr = tbl.tblPr
    # Explicit table width in DXA
    total_dxa = sum(round(w * 567) for w in widths_cm)
    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(total_dxa))
    tbl_w.set(qn("w:type"), "dxa")

    # Fixed table layout so Google Docs / LibreOffice honor exact widths
    tbl_layout = tbl_pr.find(qn("w:tblLayout"))
    if tbl_layout is None:
        tbl_layout = OxmlElement("w:tblLayout")
        tbl_pr.append(tbl_layout)
    tbl_layout.set(qn("w:type"), "fixed")

    # Soft slate borders
    borders = tbl_pr.find(qn("w:tblBorders"))
    if borders is not None:
        tbl_pr.remove(borders)
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "4")
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), _BORDER_COLOR)
        borders.append(el)
    tbl_pr.append(borders)

    # Comfortable cell margins
    margins = tbl_pr.find(qn("w:tblCellMar"))
    if margins is not None:
        tbl_pr.remove(margins)
    margins = OxmlElement("w:tblCellMar")
    for side, dxa in (("top", "80"), ("bottom", "80"), ("left", "100"), ("right", "100")):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:w"), dxa)
        el.set(qn("w:type"), "dxa")
        margins.append(el)
    tbl_pr.append(margins)

    # Explicit tblGrid column definitions matching widths_cm
    grid = tbl.find(qn("w:tblGrid"))
    if grid is not None:
        tbl.remove(grid)
    new_grid = OxmlElement("w:tblGrid")
    for w in widths_cm:
        col = OxmlElement("w:gridCol")
        col.set(qn("w:w"), str(round(w * 567)))
        new_grid.append(col)
    tbl_pr.addnext(new_grid)


def _add_field(paragraph: Any, field_name: str, font_size: float = 8.0) -> None:
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), field_name)
    r = OxmlElement("w:r")
    r_pr = OxmlElement("w:rPr")
    r_fonts = OxmlElement("w:rFonts")
    r_fonts.set(qn("w:ascii"), _FONT)
    r_fonts.set(qn("w:hAnsi"), _FONT)
    r_pr.append(r_fonts)
    sz = OxmlElement("w:sz")
    sz.set(qn("w:val"), str(int(font_size * 2)))
    r_pr.append(sz)
    r.append(r_pr)
    t = OxmlElement("w:t")
    t.text = "1"
    r.append(t)
    fld.append(r)
    paragraph._p.append(fld)


def _tight_paragraph(cell: Any, *, first: bool = False, space_after: float = 2.0) -> Any:
    paragraph = cell.paragraphs[0] if first else cell.add_paragraph()
    paragraph.paragraph_format.space_before = Pt(0)
    paragraph.paragraph_format.space_after = Pt(space_after)
    paragraph.paragraph_format.line_spacing = 1.15
    return paragraph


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
    styles["Normal"].font.name = _FONT
    styles["Normal"].font.size = Pt(9.5)

    # Footer with dynamic page numbers
    footer_para = section.footer.paragraphs[0]
    footer_para.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    f_run = footer_para.add_run("SaringRiset AI · Literature Matrix · Hal. ")
    f_run.font.name = _FONT
    f_run.font.size = Pt(7.5)
    f_run.font.color.rgb = RGBColor(0x64, 0x74, 0x8B)
    _add_field(footer_para, "PAGE", 7.5)
    f_sep = footer_para.add_run(" / ")
    f_sep.font.name = _FONT
    f_sep.font.size = Pt(7.5)
    f_sep.font.color.rgb = RGBColor(0x64, 0x74, 0x8B)
    _add_field(footer_para, "NUMPAGES", 7.5)

    heading = document.add_paragraph()
    heading.alignment = WD_ALIGN_PARAGRAPH.LEFT
    heading.paragraph_format.space_after = Pt(3)
    heading.paragraph_format.keep_with_next = True
    run = heading.add_run("SaringRiset AI — Literature Matrix")
    run.bold = True
    run.font.name = _FONT
    run.font.size = Pt(18)
    run.font.color.rgb = RGBColor(0x0F, 0x51, 0x32)

    intro = document.add_paragraph()
    intro.paragraph_format.space_after = Pt(2)
    intro.paragraph_format.keep_with_next = True
    intro_run = intro.add_run(
        "100% ekstraktif — setiap sel adalah kalimat verbatim dari PDF dengan penanda halaman dan "
        "skor keyakinan model. Tidak ada kalimat yang ditulis ulang atau dihalusinasi."
    )
    intro_run.italic = True
    intro_run.font.name = _FONT
    intro_run.font.size = Pt(8.5)
    intro_run.font.color.rgb = RGBColor(0x47, 0x55, 0x69)

    meta = document.add_paragraph()
    meta.paragraph_format.space_after = Pt(8)
    meta.paragraph_format.keep_with_next = True
    meta_run = meta.add_run(
        f"Dibuat {generated.strftime('%d %B %Y, %H:%M UTC')} · {len(papers)} paper · "
        "Verifikasi kutipan pada halaman yang tercantum. Skor = keyakinan model, bukan bukti kebenaran klaim."
    )
    meta_run.font.name = _FONT
    meta_run.font.size = Pt(8)
    meta_run.font.color.rgb = RGBColor(0x64, 0x74, 0x8B)

    table = document.add_table(rows=1, cols=9)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    headers = ["No", "Judul & Penulis/Tahun", "Bahasa"] + [label.split("\n")[0] for _, label in ROLE_COLUMNS] + ["Page Anchors"]
    widths = [0.9, 4.0, 1.4, 3.6, 3.6, 3.6, 3.6, 3.6, 2.3]
    _configure_table_layout(table, widths)

    header_cells = table.rows[0].cells
    for index, text in enumerate(headers):
        header_cells[index].text = ""
        paragraph = _tight_paragraph(header_cells[index], first=True, space_after=0)
        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        cell_run = paragraph.add_run(text)
        cell_run.bold = True
        cell_run.font.name = _FONT
        cell_run.font.size = Pt(8)
        cell_run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        _shade(header_cells[index], _GREEN)
        _set_cell_width(header_cells[index], widths[index])
    _set_repeat_table_header(table.rows[0])
    _set_row_cant_split(table.rows[0])

    for paper_index, paper in enumerate(papers, start=1):
        row = table.add_row()
        cells = row.cells
        is_zebra = paper_index % 2 == 0
        for idx, w in enumerate(widths):
            _set_cell_width(cells[idx], w)
            if is_zebra:
                _shade(cells[idx], _SOFT)

        cells[0].text = ""
        p_num = _tight_paragraph(cells[0], first=True, space_after=0)
        p_num.alignment = WD_ALIGN_PARAGRAPH.CENTER
        number_run = p_num.add_run(str(paper_index))
        number_run.bold = True
        number_run.font.name = _FONT
        number_run.font.size = Pt(8)
        number_run.font.color.rgb = RGBColor(0x0F, 0x51, 0x32)

        cells[1].text = ""
        p_title = _tight_paragraph(cells[1], first=True, space_after=2)
        title_run = p_title.add_run(
            _clean_text(paper.get("title") or paper.get("filename", "paper.pdf"), 350)
        )
        title_run.bold = True
        title_run.font.name = _FONT
        title_run.font.size = Pt(7.5)
        title_run.font.color.rgb = RGBColor(0x0F, 0x17, 0x2A)

        p_authors = _tight_paragraph(cells[1], space_after=1.5)
        authors_run = p_authors.add_run(
            f"{_clean_text(paper.get('authors') or 'Penulis tidak terdeteksi', 300)} "
            f"({_clean_text(paper.get('year') or '—', 8)})"
        )
        authors_run.font.name = _FONT
        authors_run.font.size = Pt(7)
        authors_run.font.color.rgb = RGBColor(0x47, 0x55, 0x69)

        p_file = _tight_paragraph(cells[1], space_after=0)
        file_text = f"{_clean_text(paper.get('filename', 'paper.pdf'), 300)} · {paper.get('page_count', '?')} hlm"
        doi = _clean_text(paper.get("doi") or "", 140).strip()
        if doi:
            file_text += f" · DOI: {doi}"
        file_run = p_file.add_run(file_text)
        file_run.font.name = _FONT
        file_run.font.size = Pt(6.5)
        file_run.font.color.rgb = RGBColor(0x64, 0x74, 0x8B)

        cells[2].text = ""
        p_lang = _tight_paragraph(cells[2], first=True, space_after=0)
        p_lang.alignment = WD_ALIGN_PARAGRAPH.CENTER
        language_run = p_lang.add_run(_language_label(paper))
        language_run.font.name = _FONT
        language_run.font.size = Pt(7)
        language_run.font.color.rgb = RGBColor(0x47, 0x55, 0x69)

        for offset, (role, _) in enumerate(ROLE_COLUMNS, start=3):
            cells[offset].text = ""
            items = _paper_cells(paper, role)
            if not items:
                p_empty = _tight_paragraph(cells[offset], first=True, space_after=0)
                empty_run = p_empty.add_run("—")
                empty_run.font.name = _FONT
                empty_run.font.size = Pt(8)
                empty_run.font.color.rgb = RGBColor(0x94, 0xA3, 0xB8)
                continue
            for item_index, item in enumerate(items):
                paragraph = _tight_paragraph(
                    cells[offset],
                    first=(item_index == 0),
                    space_after=0 if item_index == len(items) - 1 else 3.0,
                )
                open_run = paragraph.add_run("“")
                open_run.font.name = _FONT
                open_run.font.size = Pt(7.5)
                sentence_run = paragraph.add_run(_clean_text(item.get("text", ""), 2200))
                sentence_run.font.name = _FONT
                sentence_run.font.size = Pt(7.5)
                close_run = paragraph.add_run(
                    f"” [Hal. {item.get('page', '?')}] · {round(float(item.get('confidence', 0)) * 100)}%"
                )
                close_run.font.name = _FONT
                close_run.font.size = Pt(6.5)
                close_run.font.color.rgb = RGBColor(0x0F, 0x51, 0x32)
                close_run.bold = True

        cells[8].text = ""
        p_anchors = _tight_paragraph(cells[8], first=True, space_after=0)
        anchors_run = p_anchors.add_run(_page_anchors(paper))
        anchors_run.font.name = _FONT
        anchors_run.font.size = Pt(7)
        anchors_run.bold = True
        anchors_run.font.color.rgb = RGBColor(0x0F, 0x51, 0x32)

    note = document.add_paragraph()
    note.paragraph_format.space_before = Pt(8)
    note_run = note.add_run(
        "Cara memverifikasi: buka PDF pada halaman [Hal. X], lalu cari kalimat di dalam tanda kutip. "
        "Lampiran Audit Trail memuat daftar kalimat verbatim dan skor keyakinan. SaringRiset AI tidak menilai "
        "kualitas metodologi artikel; selalu baca sumber aslinya. Data diproses sesuai UU PDP No. 27/2022."
    )
    note_run.font.name = _FONT
    note_run.font.size = Pt(7.5)
    note_run.font.color.rgb = RGBColor(0x92, 0x40, 0x0E)

    document.add_page_break()
    audit_heading = document.add_paragraph()
    audit_heading.paragraph_format.space_after = Pt(6)
    audit_heading.paragraph_format.keep_with_next = True
    audit_run = audit_heading.add_run("Lampiran — Audit Trail")
    audit_run.bold = True
    audit_run.font.name = _FONT
    audit_run.font.size = Pt(14)
    audit_run.font.color.rgb = RGBColor(0x0F, 0x51, 0x32)

    audit_table = document.add_table(rows=1, cols=6)
    audit_table.alignment = WD_TABLE_ALIGNMENT.CENTER
    audit_table.autofit = False
    audit_headers = ["No", "Paper", "Role", "Page", "Conf.", "Sentence (verbatim)"]
    audit_widths = [1.0, 4.0, 3.0, 1.3, 1.5, 15.8]
    _configure_table_layout(audit_table, audit_widths)

    for index, text in enumerate(audit_headers):
        cell = audit_table.rows[0].cells[index]
        cell.text = ""
        p = _tight_paragraph(cell, first=True, space_after=0)
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        cell_run = p.add_run(text)
        cell_run.bold = True
        cell_run.font.name = _FONT
        cell_run.font.size = Pt(8)
        cell_run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        _shade(cell, _GREEN)
        _set_cell_width(cell, audit_widths[index])
    _set_repeat_table_header(audit_table.rows[0])
    _set_row_cant_split(audit_table.rows[0])

    counter = 0
    for paper in papers:
        for role, _ in ROLE_COLUMNS:
            for item in _paper_cells(paper, role):
                counter += 1
                row_obj = audit_table.add_row()
                _set_row_cant_split(row_obj)
                row_cells = row_obj.cells
                values = [
                    str(counter),
                    _clean_text(paper.get("filename", ""), 120),
                    ROLE_LABELS[role],
                    str(item.get("page", "?")),
                    f"{round(float(item.get('confidence', 0)) * 100)}%",
                    _clean_text(item.get("text", ""), 2200),
                ]
                for index, value in enumerate(values):
                    row_cells[index].text = ""
                    p = _tight_paragraph(row_cells[index], first=True, space_after=0)
                    if index in {0, 3, 4}:
                        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    value_run = p.add_run(value)
                    value_run.font.name = _FONT
                    value_run.font.size = Pt(7)
                    _set_cell_width(row_cells[index], audit_widths[index])
                    if counter % 2 == 0:
                        _shade(row_cells[index], _SOFT)

    stream = io.BytesIO()
    document.save(stream)
    return stream.getvalue()


def _split_authors(raw: str) -> list[str]:
    """Split raw author metadata into clean individual author strings."""
    cleaned = _clean_text(raw, 400).strip()
    if not cleaned:
        return []
    # Drop affiliation lines after middle dot / newline separators.
    primary = cleaned.split("·")[0].splitlines()[0].strip()
    parts = re.split(r"\s*(?:;|,\s*(?:and|dan)\s+|\s+(?:and|dan)\s+|,)\s*", primary)
    authors = [re.sub(r"\s+", " ", p).strip(" .,;") for p in parts]
    return [a for a in authors if len(a) >= 2 and not re.match(r"^(department|faculty|universit|institut)\b", a, re.I)]


def _escape_bibtex(value: str) -> str:
    text = _clean_text(value, 1500).strip()
    for ch, repl in (("\\", "\\textbackslash{}"), ("{", "\\{"), ("}", "\\}"), ("&", "\\&"), ("%", "\\%"), ("#", "\\#"), ("_", "\\_")):
        text = text.replace(ch, repl)
    return text


def _cite_key(paper: dict[str, Any], index: int, used_keys: set[str]) -> str:
    authors = _split_authors(str(paper.get("authors") or ""))
    surname = "paper"
    if authors:
        tokens = re.findall(r"[A-Za-z]+", authors[0])
        if tokens:
            surname = tokens[-1].lower()
    year = re.sub(r"[^0-9]", "", str(paper.get("year") or ""))[:4] or "nd"
    title_words = [w.lower() for w in re.findall(r"[A-Za-z]{4,}", str(paper.get("title") or ""))]
    stem = title_words[0] if title_words else f"doc{index}"
    base = f"{surname}{year}{stem}"
    key = base
    suffix = 2
    while key in used_keys:
        key = f"{base}_{suffix}"
        suffix += 1
    used_keys.add(key)
    return key


def format_apa7(paper: dict[str, Any]) -> str:
    """Format an APA 7th edition reference from extracted paper metadata."""
    authors = _split_authors(str(paper.get("authors") or ""))
    if not authors:
        author_str = "Unknown Author."
    else:
        formatted: list[str] = []
        for name in authors[:20]:
            tokens = name.split()
            if len(tokens) >= 2:
                surname = tokens[-1]
                initials = " ".join(f"{t[0].upper()}." for t in tokens[:-1] if t)
                formatted.append(f"{surname}, {initials}")
            else:
                formatted.append(name)
        if len(formatted) == 1:
            author_str = formatted[0]
        elif len(formatted) == 2:
            author_str = f"{formatted[0]}, & {formatted[1]}"
        else:
            author_str = ", ".join(formatted[:-1]) + f", & {formatted[-1]}"
    year = re.sub(r"[^0-9]", "", str(paper.get("year") or ""))[:4] or "n.d."
    title = _clean_text(paper.get("title") or paper.get("filename") or "Untitled", 400).strip().rstrip(".")
    doi = _clean_text(paper.get("doi") or "", 160).strip()
    ref = f"{author_str} ({year}). {title}."
    if doi:
        ref += f" https://doi.org/{doi}"
    return ref


def build_bibtex(papers: list[dict[str, Any]], generated_at: datetime | None = None) -> bytes:
    """Generate a Mendeley/Zotero/LaTeX-compatible BibTeX (.bib) file."""
    generated = generated_at or datetime.now(timezone.utc)
    used_keys: set[str] = set()
    blocks: list[str] = [
        f"% SaringRiset AI — Extractive Literature Matrix Citations ({generated.strftime('%Y-%m-%d %H:%M UTC')})",
        "% Import into Zotero, Mendeley, or LaTeX. Always verify bibliographic fields against source PDFs.",
        "",
    ]
    for idx, paper in enumerate(papers, start=1):
        key = _cite_key(paper, idx, used_keys)
        authors = _split_authors(str(paper.get("authors") or ""))
        author_field = " and ".join(_escape_bibtex(a) for a in authors) if authors else "Unknown Author"
        title = _escape_bibtex(str(paper.get("title") or paper.get("filename") or "Untitled"))
        year = re.sub(r"[^0-9]", "", str(paper.get("year") or ""))[:4]
        doi = _clean_text(paper.get("doi") or "", 160).strip()
        lang = "indonesian" if paper.get("language") == "id" else "english"
        anchors = _page_anchors(paper)
        lines = [
            f"@article{{{key},",
            f"  author   = {{{author_field}}},",
            f"  title    = {{{{{title}}}}},",
        ]
        if year:
            lines.append(f"  year     = {{{year}}},")
        if doi:
            lines.append(f"  doi      = {{{doi}}},")
        lines.append(f"  language = {{{lang}}},")
        lines.append(f"  note     = {{Extracted verbatim via SaringRiset AI; page anchors: {_escape_bibtex(anchors)}}}")
        lines.append("}")
        blocks.append("\n".join(lines))
        blocks.append("")
    return "\n".join(blocks).encode("utf-8")


def build_ris(papers: list[dict[str, Any]], generated_at: datetime | None = None) -> bytes:
    """Generate a standard RIS (.ris) citation file for Mendeley / Zotero / EndNote."""
    _ = generated_at
    records: list[str] = []
    for paper in papers:
        lines = ["TY  - JOUR"]
        title = _clean_text(paper.get("title") or paper.get("filename") or "Untitled", 400).strip()
        lines.append(f"TI  - {title}")
        authors = _split_authors(str(paper.get("authors") or ""))
        for author in authors:
            lines.append(f"AU  - {author}")
        year = re.sub(r"[^0-9]", "", str(paper.get("year") or ""))[:4]
        if year:
            lines.append(f"PY  - {year}")
        doi = _clean_text(paper.get("doi") or "", 160).strip()
        if doi:
            lines.append(f"DO  - {doi}")
        lines.append(f"LA  - {'id' if paper.get('language') == 'id' else 'en'}")
        anchors = _page_anchors(paper)
        lines.append(f"N1  - SaringRiset AI verbatim anchors: {anchors}")
        lines.append("ER  - ")
        records.append("\r\n".join(lines))
    return ("\r\n\r\n".join(records) + "\r\n").encode("utf-8")


def export_filename(fmt: str, generated_at: datetime | None = None) -> str:
    generated = generated_at or datetime.now(timezone.utc)
    ext_map = {"xlsx": "xlsx", "docx": "docx", "bib": "bib", "ris": "ris"}
    extension = ext_map.get(fmt, "xlsx")
    return f"SaringRiset_Literature_Matrix_{generated.strftime('%Y%m%d_%H%M')}.{extension}"


def iter_cells(papers: Iterable[dict[str, Any]]) -> Iterable[tuple[str, dict[str, Any]]]:
    for paper in papers:
        for role in ROLES:
            for cell in _paper_cells(paper, role):
                yield role, cell
