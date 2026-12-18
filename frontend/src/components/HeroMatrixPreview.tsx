import { memo, useState } from "react";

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
        role: "Background",
        short: "Background",
        quote:
          "Catatan klinis rawat jalan di puskesmas masih didominasi teks bebas sehingga menyulitkan rekapitulasi diagnosis berkala.",
        page: 2,
        confidence: 91,
      },
      {
        role: "Objective",
        short: "Objective",
        quote:
          "Penelitian ini membandingkan kinerja TF-IDF LinearSVM dan IndoBERT pada pelabelan lima kategori ringkasan klinis.",
        page: 2,
        confidence: 94,
      },
      {
        role: "Methods",
        short: "Methods",
        quote:
          "Sebanyak 2.400 catatan teranonimisasi dibagi dengan skema validasi silang lima lipatan tanpa kebocoran pasien.",
        page: 4,
        confidence: 88,
      },
      {
        role: "Results",
        short: "Results",
        quote:
          "Model IndoBERT mencapai macro-F1 sebesar 0,864 pada uji terpisah, mengungguli baseline TF-IDF sebesar 4,2 poin persentase.",
        page: 7,
        confidence: 93,
      },
      {
        role: "Conclusions",
        short: "Conclusions",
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
        role: "Background",
        short: "Background",
        quote:
          "Abstractive summarizers frequently alter numerical outcomes when condensing randomized controlled trial reports.",
        page: 1,
        confidence: 92,
      },
      {
        role: "Objective",
        short: "Objective",
        quote:
          "We evaluate whether lightweight linear classifiers with positional cues preserve exact evidentiary sentences at low latency.",
        page: 2,
        confidence: 89,
      },
      {
        role: "Methods",
        short: "Methods",
        quote:
          "Sentences from 20,000 PubMed RCT abstracts were encoded using word bigrams concatenated with relative document position.",
        page: 5,
        confidence: 95,
      },
      {
        role: "Results",
        short: "Results",
        quote:
          "SciBERT document-level modeling achieved 93.25% test accuracy while TF-IDF LinearSVM ran in 2.2 ms on standard CPU hardware.",
        page: 8,
        confidence: 96,
      },
      {
        role: "Conclusions",
        short: "Conclusions",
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

const HeroMatrixPreview = memo(function HeroMatrixPreview() {
  const [paperIndex, setPaperIndex] = useState(0);
  const [activeRoleIndex, setActiveRoleIndex] = useState(3);

  const paper = SAMPLE_PAPERS[paperIndex];
  const activeCell = paper.cells[activeRoleIndex] ?? paper.cells[0];

  return (
    <div
      className="surface-card overflow-hidden"
      aria-label="Interactive Literature Matrix preview"
    >
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-raised px-4 py-2.5">
        <span className="font-mono text-xs text-secondary tabular">
          Output Preview · 2 PDF · 5 Roles
        </span>
        <span className="font-mono text-xs text-muted">
          Exports: .xlsx · .docx · .bib · .ris
        </span>
      </div>

      {/* Paper selector */}
      <div className="grid border-b border-hairline bg-surface sm:grid-cols-2">
        {SAMPLE_PAPERS.map((item, idx) => {
          const selected = idx === paperIndex;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setPaperIndex(idx)}
              aria-pressed={selected}
              className={`flex w-full min-w-0 cursor-pointer items-start justify-between gap-2.5 px-3.5 py-2.5 text-left transition-colors duration-150 ease-archival ${
                idx > 0 ? "border-t border-t-hairline sm:border-l sm:border-l-hairline sm:border-t-0" : ""
              } ${
                selected ? "bg-pine-soft/75" : "bg-surface hover:bg-pine-soft/35"
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-ink">{item.title}</p>
                <p className="mt-0.5 text-[11px] text-secondary">
                  {item.meta} · {item.pages}p
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-raised px-1.5 py-0.5 font-mono text-[11px] text-secondary">
                {item.lang}
              </span>
            </button>
          );
        })}
      </div>

      {/* Role tabs + focused verbatim quote */}
      <div className="p-4">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Rhetorical role">
          {paper.cells.map((cell, idx) => {
            const active = idx === activeRoleIndex;
            return (
              <button
                key={cell.role}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveRoleIndex(idx)}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 ease-archival ${
                  active
                    ? "border-pine-hover bg-pine text-white shadow-btn-primary"
                    : "border-action-border bg-white text-pine-ink shadow-btn hover:border-action-border-hover hover:bg-pine-soft"
                }`}
              >
                <span>{cell.role}</span>
                <span
                  className={`font-mono text-[11px] tabular ${
                    active ? "text-white/80" : "text-muted"
                  }`}
                >
                  {cell.confidence}%
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-[1.35fr_1fr]">
          <div className="flex flex-col justify-between rounded-lg border border-hairline bg-canvas p-4">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-secondary">
                  {activeCell.role}
                </span>
                <div className="flex items-center gap-2.5">
                  <span className="folio-tag">[p. {activeCell.page}]</span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs text-secondary tabular">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${dotClass(activeCell.confidence)}`}
                      aria-hidden="true"
                    />
                    {activeCell.confidence}%
                  </span>
                </div>
              </div>
              <blockquote className="mt-3 text-sm leading-relaxed text-ink">
                “{activeCell.quote}”
              </blockquote>
            </div>
            <p className="mt-4 font-mono text-xs text-muted">
              {paper.meta} · {paper.pages}p · Substring verified
            </p>
          </div>

          <div className="divide-y divide-hairline overflow-hidden rounded-lg border border-hairline bg-raised/40">
            {paper.cells.map((cell, idx) => {
              const active = idx === activeRoleIndex;
              return (
                <button
                  key={cell.role}
                  type="button"
                  onClick={() => setActiveRoleIndex(idx)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs transition-colors duration-150 ease-archival ${
                    active ? "bg-surface font-medium text-ink" : "text-secondary hover:text-ink"
                  }`}
                >
                  <span className="truncate">{cell.short}</span>
                  <span className="flex shrink-0 items-center gap-2.5 font-mono text-xs tabular">
                    <span className="text-muted">[p. {cell.page}]</span>
                    <span className="w-8 text-right text-ink">{cell.confidence}%</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
});

export default HeroMatrixPreview;
