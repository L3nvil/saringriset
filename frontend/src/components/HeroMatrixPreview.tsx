import { useState } from "react";

interface SampleRoleCell {
  role: string;
  short: string;
  quote: string;
  page: number;
  confidence: number;
}

interface SamplePaper {
  id: string;
  title: string;
  meta: string;
  lang: "ID" | "EN";
  pages: number;
  cells: SampleRoleCell[];
}

const SAMPLE_PAPERS: SamplePaper[] = [
  {
    id: "id-clinical",
    title: "Klasifikasi Teks Rekam Medis Berbahasa Indonesia Menggunakan IndoBERT",
    meta: "Pratama & Nugroho (2024)",
    lang: "ID",
    pages: 11,
    cells: [
      {
        role: "Latar Belakang",
        short: "Latar",
        quote:
          "Catatan klinis rawat jalan di puskesmas masih didominasi teks bebas sehingga menyulitkan rekapitulasi diagnosis berkala.",
        page: 2,
        confidence: 91,
      },
      {
        role: "Tujuan",
        short: "Tujuan",
        quote:
          "Penelitian ini membandingkan kinerja TF-IDF LinearSVM dan IndoBERT pada pelabelan lima kategori ringkasan klinis.",
        page: 2,
        confidence: 94,
      },
      {
        role: "Metode",
        short: "Metode",
        quote:
          "Sebanyak 2.400 catatan teranonimisasi dibagi dengan skema validasi silang lima lipatan tanpa kebocoran pasien.",
        page: 4,
        confidence: 88,
      },
      {
        role: "Hasil",
        short: "Hasil",
        quote:
          "Model IndoBERT mencapai macro-F1 sebesar 0,864 pada uji terpisah, mengungguli baseline TF-IDF sebesar 4,2 poin persentase.",
        page: 7,
        confidence: 93,
      },
      {
        role: "Kesimpulan",
        short: "Kesimpulan",
        quote:
          "Evaluasi pada rumah sakit rujukan lain masih diperlukan karena variasi singkatan lokal belum terwakili penuh.",
        page: 9,
        confidence: 84,
      },
    ],
  },
  {
    id: "en-rct",
    title: "Structured Sentence Role Extraction in Biomedical Abstracts Without Generative LLMs",
    meta: "Tanaka et al. (2023)",
    lang: "EN",
    pages: 14,
    cells: [
      {
        role: "Latar Belakang",
        short: "Latar",
        quote:
          "Abstractive summarizers frequently alter numerical outcomes when condensing randomized controlled trial reports.",
        page: 1,
        confidence: 92,
      },
      {
        role: "Tujuan",
        short: "Tujuan",
        quote:
          "We evaluate whether lightweight linear classifiers with positional cues preserve exact evidentiary sentences at low latency.",
        page: 2,
        confidence: 89,
      },
      {
        role: "Metode",
        short: "Metode",
        quote:
          "Sentences from 20,000 PubMed RCT abstracts were encoded using word bigrams concatenated with relative document position.",
        page: 5,
        confidence: 95,
      },
      {
        role: "Hasil",
        short: "Hasil",
        quote:
          "LinearSVC achieved 88.5% test accuracy with a 14 ms median batch inference time on standard CPU hardware.",
        page: 8,
        confidence: 96,
      },
      {
        role: "Kesimpulan",
        short: "Kesimpulan",
        quote:
          "Restricting output to source-anchored spans eliminates citation fabrication while keeping audit overhead minimal.",
        page: 12,
        confidence: 86,
      },
    ],
  },
];

function dotClass(confidence: number): string {
  if (confidence >= 75) return "bg-positive";
  if (confidence >= 50) return "bg-caution";
  return "bg-muted";
}

export default function HeroMatrixPreview() {
  const [paperIndex, setPaperIndex] = useState(0);
  const [activeRoleIndex, setActiveRoleIndex] = useState(3);

  const paper = SAMPLE_PAPERS[paperIndex];
  const activeCell = paper.cells[activeRoleIndex] ?? paper.cells[0];

  return (
    <div
      className="surface-card overflow-hidden"
      aria-label="Pratinjau interaktif Literature Matrix"
    >
      {/* Workbench top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-raised px-4 py-3">
        <span className="font-mono text-xs text-secondary tabular">
          Contoh hasil matriks · 2 jurnal · 5 peran
        </span>
        <div className="flex items-center gap-2 font-mono text-xs text-muted">
          <span className="rounded-md border border-hairline bg-surface px-2 py-0.5 text-ink">
            .xlsx
          </span>
          <span className="rounded-md border border-hairline bg-surface px-2 py-0.5 text-ink">
            .docx
          </span>
        </div>
      </div>

      {/* Paper selector */}
      <div className="grid border-b border-hairline bg-surface sm:grid-cols-2 sm:divide-x sm:divide-hairline">
        {SAMPLE_PAPERS.map((item, idx) => {
          const selected = idx === paperIndex;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setPaperIndex(idx)}
              className={`flex w-full min-w-0 items-start justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 ease-archival ${
                selected ? "bg-pine-soft/60" : "hover:bg-raised/60"
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{item.title}</p>
                <p className="mt-0.5 text-xs text-secondary">
                  {item.meta} · {item.pages} hlm
                </p>
              </div>
              <span className="shrink-0 rounded-md border border-hairline bg-surface px-2 py-0.5 font-mono text-xs text-secondary">
                {item.lang}
              </span>
            </button>
          );
        })}
      </div>

      {/* Role tabs + active verbatim cell */}
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Pilih peran retoris">
          {paper.cells.map((cell, idx) => {
            const active = idx === activeRoleIndex;
            return (
              <button
                key={cell.role}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveRoleIndex(idx)}
                className={`inline-flex h-8 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 ease-archival ${
                  active
                    ? "border-pine bg-pine text-surface"
                    : "border-hairline bg-canvas text-secondary hover:border-hairline-strong hover:text-ink"
                }`}
              >
                <span>{cell.role}</span>
                <span
                  className={`font-mono text-xs tabular ${
                    active ? "text-surface/80" : "text-muted"
                  }`}
                >
                  {cell.confidence}%
                </span>
              </button>
            );
          })}
        </div>

        {/* Desktop 5-column matrix strip + focused detail */}
        <div className="mt-4 grid gap-3 lg:grid-cols-[1.25fr_1fr]">
          <div className="rounded-lg border border-hairline bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-secondary">{activeCell.role}</span>
              <div className="flex items-center gap-3">
                <span className="folio-tag">[Hal. {activeCell.page}]</span>
                <span className="inline-flex items-center gap-1.5 font-mono text-xs text-secondary tabular">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${dotClass(activeCell.confidence)}`}
                    aria-hidden="true"
                  />
                  {activeCell.confidence}% yakin
                </span>
              </div>
            </div>
            <blockquote className="mt-3 text-sm leading-relaxed text-ink">
              “{activeCell.quote}”
            </blockquote>
          </div>

          <div className="rounded-lg border border-hairline bg-raised/50 p-3">
            <p className="px-2 pb-2 text-xs font-medium text-secondary">
              Ringkasan 5 peran untuk jurnal ini
            </p>
            <div className="divide-y divide-hairline">
              {paper.cells.map((cell, idx) => {
                const active = idx === activeRoleIndex;
                return (
                  <button
                    key={cell.role}
                    type="button"
                    onClick={() => setActiveRoleIndex(idx)}
                    className={`flex w-full items-center justify-between gap-3 px-2 py-2 text-left text-xs transition-colors duration-150 ease-archival ${
                      active ? "bg-surface font-medium text-ink" : "text-secondary hover:text-ink"
                    }`}
                  >
                    <span className="truncate">{cell.short}</span>
                    <span className="flex shrink-0 items-center gap-2 font-mono text-xs tabular">
                      <span className="text-muted">Hal. {cell.page}</span>
                      <span className="w-8 text-right text-ink">{cell.confidence}%</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
