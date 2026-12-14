"""Generate deterministic sample PDFs for tests and the demo.

Run:
    python backend/tests/generate_sample_pdf.py --out /tmp/sample.pdf
    python backend/tests/generate_sample_pdf.py --out /tmp/sample_id.pdf --indonesian
"""
from __future__ import annotations

import argparse
from pathlib import Path

import fitz  # PyMuPDF


PAPER_EN = {
    "title": "Academic Stress and Sleep Quality Among Indonesian Undergraduate Students: A Cross-Sectional Study",
    "authors": "Rina Pratama, Budi Santoso, and Maya Kusuma\nDepartment of Public Health, Universitas Nusantara",
    "pages": [
        [
            ("Abstract", 13, True),
            (
                "Background: Poor sleep quality is common among university students and has been associated "
                "with academic stress. Previous studies have shown that academic stress is associated with "
                "poor sleep quality, but evidence from Indonesian undergraduate students remains limited. "
                "In recent years, the burden of mental health problems among students in Indonesia has "
                "increased, and little is known about sleep quality in this population.",
                10,
                False,
            ),
            (
                "Objective: This study aimed to evaluate the association between academic stress and sleep "
                "quality among undergraduate students at a public university in Indonesia. The purpose of "
                "this study was to identify modifiable factors that could inform campus health programs.",
                10,
                False,
            ),
            ("Keywords: academic stress, sleep quality, university students, Indonesia", 9, False),
        ],
        [
            ("Methods", 13, True),
            (
                "We conducted a cross-sectional study of 240 undergraduate students using a validated "
                "questionnaire and the Pittsburgh Sleep Quality Index. Participants were recruited through "
                "stratified random sampling from four faculties between March and May 2025. Inclusion "
                "criteria were students aged 18 to 25 years who were actively enrolled; students with a "
                "diagnosed sleep disorder were excluded. Data were collected using an online questionnaire "
                "and analyzed with multivariable logistic regression. The questionnaire measured academic "
                "stress, sleep duration, and demographic characteristics.",
                10,
                False,
            ),
            (
                "The study protocol was approved by the university ethics committee. Written informed "
                "consent was obtained from every respondent before data collection.",
                10,
                False,
            ),
            ("Results", 13, True),
            (
                "Results showed that 68% of participants reported poor sleep quality, and academic stress "
                "was significantly associated with poor sleep quality (p < 0.001). Students with high "
                "academic stress had 2.4 times higher odds of poor sleep quality after adjustment for age, "
                "sex, and faculty (95% CI 1.5 to 3.8). The mean sleep duration was 5.8 hours per night, "
                "which was lower than the recommended seven to nine hours.",
                10,
                False,
            ),
            (
                "Female students and students in their final year reported higher stress scores. There was "
                "no significant difference in sleep quality between students living on campus and those "
                "living with family.",
                10,
                False,
            ),
        ],
        [
            ("Discussion and Conclusion", 13, True),
            (
                "This study demonstrates that academic stress is strongly associated with poor sleep quality "
                "among Indonesian undergraduate students. These findings are consistent with previous "
                "research in other countries and suggest that sleep hygiene should be integrated into "
                "campus mental health services.",
                10,
                False,
            ),
            (
                "In conclusion, academic stress is significantly associated with poor sleep quality. "
                "Universities should provide sleep-hygiene programs and stress-management workshops, and "
                "future research should use longitudinal designs to establish causality.",
                10,
                False,
            ),
        ],
    ],
}

PAPER_ID = {
    "title": "Stres Akademik dan Kualitas Tidur Mahasiswa Universitas di Indonesia: Studi Potong Lintang",
    "authors": "Rina Pratama, Budi Santoso, dan Maya Kusuma\nDepartemen Kesehatan Masyarakat, Universitas Nusantara",
    "pages": [
        [
            ("Abstrak", 13, True),
            (
                "Latar Belakang: Kualitas tidur yang buruk umum terjadi pada mahasiswa dan berhubungan "
                "dengan stres akademik. Penelitian sebelumnya menunjukkan bahwa stres akademik berhubungan "
                "dengan kualitas tidur, namun bukti pada mahasiswa di Indonesia masih terbatas. Dalam "
                "beberapa tahun terakhir, beban masalah kesehatan mental mahasiswa di Indonesia meningkat "
                "dan belum banyak diketahui gambaran kualitas tidur pada populasi ini.",
                10,
                False,
            ),
            (
                "Tujuan: Penelitian ini bertujuan menganalisis hubungan antara stres akademik dan kualitas "
                "tidur pada mahasiswa program sarjana di sebuah universitas negeri di Indonesia. Tujuan "
                "khusus penelitian ini adalah mengidentifikasi faktor yang dapat diubah untuk mendukung "
                "program kesehatan kampus.",
                10,
                False,
            ),
            ("Kata kunci: stres akademik, kualitas tidur, mahasiswa, Indonesia", 9, False),
        ],
        [
            ("Metode", 13, True),
            (
                "Penelitian ini menggunakan desain potong lintang dengan 240 mahasiswa sebagai sampel. "
                "Sampel dipilih melalui teknik stratified random sampling dari empat fakultas pada bulan "
                "Maret sampai Mei 2025. Kriteria inklusi adalah mahasiswa berusia 18 sampai 25 tahun yang "
                "masih aktif; mahasiswa dengan gangguan tidur yang telah didiagnosis dikeluarkan dari "
                "penelitian. Data dikumpulkan menggunakan kuesioner daring dan dianalisis dengan regresi "
                "logistik multivariabel.",
                10,
                False,
            ),
            ("Hasil", 13, True),
            (
                "Hasil penelitian menunjukkan bahwa 68% responden mengalami kualitas tidur yang buruk, dan "
                "stres akademik berhubungan signifikan dengan kualitas tidur buruk (p < 0,001). Mahasiswa "
                "dengan stres akademik tinggi memiliki peluang 2,4 kali lebih besar untuk mengalami "
                "kualitas tidur buruk setelah dikontrol usia, jenis kelamin, dan fakultas (95% CI 1,5 "
                "sampai 3,8). Rerata durasi tidur adalah 5,8 jam per malam.",
                10,
                False,
            ),
        ],
        [
            ("Diskusi dan Kesimpulan", 13, True),
            (
                "Kesimpulan: Stres akademik berhubungan signifikan dengan kualitas tidur mahasiswa. "
                "Universitas sebaiknya menyediakan program kebersihan tidur dan pelatihan manajemen stres. "
                "Penelitian selanjutnya disarankan menggunakan desain longitudinal untuk menilai hubungan "
                "sebab akibat, serta memperhatikan keterbatasan data yang dilaporkan sendiri.",
                10,
                False,
            ),
        ],
    ],
}


def _write_page(document: fitz.Document, blocks: list[tuple[str, int, bool]], first: bool, paper: dict) -> None:
    page = document.new_page(width=595, height=842)
    y = 60.0
    if first:
        page.insert_textbox(
            fitz.Rect(60, y, 535, y + 70),
            paper["title"],
            fontsize=16,
            fontname="hebo",
            align=fitz.TEXT_ALIGN_LEFT,
        )
        y += 78
        page.insert_textbox(
            fitz.Rect(60, y, 535, y + 50),
            paper["authors"],
            fontsize=9,
            fontname="helv",
        )
        y += 58
    for text, size, bold in blocks:
        fontname = "hebo" if bold else "helv"
        if text in {"Abstract", "Methods", "Results", "Discussion and Conclusion", "Abstrak", "Metode", "Hasil", "Diskusi dan Kesimpulan"}:
            page.insert_textbox(
                fitz.Rect(60, y, 535, y + 26),
                text,
                fontsize=size,
                fontname=fontname,
            )
            y += 28
        else:
            # Estimate height generously; PyMuPDF clips if too small.
            height = max(48, 15 * (len(text) // 78 + 1))
            page.insert_textbox(
                fitz.Rect(60, y, 535, y + height),
                text,
                fontsize=size,
                fontname=fontname,
                align=fitz.TEXT_ALIGN_JUSTIFY,
                lineheight=1.35,
            )
            y += height + 14


def create_sample_pdf(path: str | Path, indonesian: bool = False, with_references: bool = False) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    paper = PAPER_ID if indonesian else PAPER_EN
    document = fitz.open()
    for index, blocks in enumerate(paper["pages"]):
        _write_page(document, blocks, first=index == 0, paper=paper)
    if with_references:
        page = document.new_page(width=595, height=842)
        page.insert_textbox(
            fitz.Rect(60, 60, 535, 90),
            "References",
            fontsize=13,
            fontname="hebo",
        )
        references = "\n".join(
            [
                "1. Smith J, Jones A. Sleep quality and academic stress among university students. "
                "J Student Health. 2022;14(2):101-110. doi:10.1000/jsh.2022.101",
                "2. Santoso B. Stres akademik dan kualitas tidur mahasiswa. Jurnal Kesehatan. "
                "2021;9(1):12-20.",
                "3. Lee C, Kim D. Academic stress and sleep: a systematic review. Sleep Res. "
                "2020;29(4):e13001. doi:10.1000/sr.2020.13001",
            ]
        )
        page.insert_textbox(
            fitz.Rect(60, 100, 535, 400),
            references,
            fontsize=9,
            fontname="helv",
            lineheight=1.4,
        )
    document.set_metadata(
        {
            "title": paper["title"],
            "author": paper["authors"].splitlines()[0],
            "subject": "Deterministic sample for PDF pipeline tests",
        }
    )
    document.save(str(path))
    document.close()
    return path


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate a sample academic PDF.")
    parser.add_argument("--out", default="/tmp/saringriset_sample.pdf")
    parser.add_argument("--indonesian", action="store_true")
    parser.add_argument("--with-references", action="store_true")
    args = parser.parse_args()
    path = create_sample_pdf(args.out, indonesian=args.indonesian, with_references=args.with_references)
    print(f"Wrote {path}")


if __name__ == "__main__":
    main()
