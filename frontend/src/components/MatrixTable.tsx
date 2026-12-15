import { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { ROLES, type MatrixCell, type MatrixPaper, type RoleKey } from "../lib/api";

interface Props {
  papers: MatrixPaper[];
  jobId?: string;
  generatedAt?: string;
}

function confidenceTone(value: number): { dot: string; text: string; label: string } {
  if (value >= 0.75) {
    return {
      dot: "bg-positive",
      text: "text-ink",
      label: "tinggi",
    };
  }
  if (value >= 0.5) {
    return {
      dot: "bg-caution",
      text: "text-caution",
      label: "sedang",
    };
  }
  return {
    dot: "bg-muted",
    text: "text-muted",
    label: "rendah",
  };
}

function ConfidenceReadout({ value }: { value: number }) {
  const tone = confidenceTone(value);
  const pct = Math.round(value * 100);
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono text-xs tabular ${tone.text}`}
      title={`Keyakinan model ${pct}% (${tone.label}). Verifikasi manual tetap disarankan.`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} aria-hidden="true" />
      {pct}% yakin
    </span>
  );
}

function EvidenceCard({ cell, role }: { cell: MatrixCell; role: RoleKey }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(cell.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <blockquote className="group relative rounded-lg border border-hairline bg-canvas p-3 transition-colors duration-150 ease-archival hover:border-hairline-strong hover:bg-surface">
      <p className="pr-8 text-[13px] leading-relaxed text-ink">
        “{cell.text}”
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span
          className="folio-tag"
          title={`Kalimat ditemukan verbatim di halaman ${cell.page} PDF`}
        >
          [Hal. {cell.page}]
        </span>
        <ConfidenceReadout value={cell.confidence} />
      </div>
      <button
        type="button"
        onClick={copy}
        className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-md text-muted opacity-0 transition-opacity duration-150 ease-archival hover:bg-raised hover:text-ink focus:opacity-100 group-hover:opacity-100"
        aria-label={`Salin kalimat ${role.toLowerCase()} dari halaman ${cell.page}`}
        title="Salin kalimat verbatim"
      >
        {copied ? (
          <Check size={16} strokeWidth={1.5} className="text-positive" aria-hidden="true" />
        ) : (
          <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
        )}
      </button>
      {copied && (
        <span className="absolute right-10 top-2 rounded-md border border-hairline bg-ink px-2 py-1 text-xs font-medium text-surface">
          Tersalin
        </span>
      )}
    </blockquote>
  );
}

function EmptyCell() {
  return (
    <div className="rounded-lg border border-dashed border-hairline-strong p-3 text-xs leading-relaxed text-muted">
      Tidak ada kalimat dengan keyakinan cukup. Sel dibiarkan kosong.
    </div>
  );
}

function PaperMeta({ paper }: { paper: MatrixPaper }) {
  return (
    <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted tabular">
      <span>{paper.page_count} hlm</span>
      {paper.sentence_count ? <span>· {paper.sentence_count} kalimat</span> : null}
      {paper.engine ? (
        <span className="max-w-[180px] truncate" title={paper.engine}>
          · {paper.engine}
        </span>
      ) : null}
    </div>
  );
}

function pageAnchors(paper: MatrixPaper): string {
  const pages = new Set<number>();
  for (const role of ROLES) {
    for (const cell of paper.roles[role.key] ?? []) pages.add(cell.page);
  }
  return pages.size
    ? Array.from(pages)
        .sort((a, b) => a - b)
        .map((page) => `Hal. ${page}`)
        .join(", ")
    : "—";
}

function PaperHeader({ paper }: { paper: MatrixPaper }) {
  return (
    <>
      <p className="break-words text-sm font-medium leading-snug text-ink">
        {paper.title || paper.filename}
      </p>
      <p className="mt-1 break-words text-xs leading-relaxed text-secondary">
        {paper.authors || "Penulis tidak terdeteksi"} ({paper.year || "tahun —"})
      </p>
      <p className="mt-1 break-all font-mono text-xs text-muted">{paper.filename}</p>
      <div className="mt-2">
        <PaperMeta paper={paper} />
      </div>
    </>
  );
}

export default function MatrixTable({ papers, jobId, generatedAt }: Props) {
  const [filter, setFilter] = useState<"all" | number>("all");
  const visible = useMemo(
    () => (filter === "all" ? papers : papers.filter((_, index) => index === filter)),
    [filter, papers],
  );

  if (!papers.length) return null;

  return (
    <section id="matrix" className="scroll-mt-24">
      <div className="surface-card overflow-hidden">
        <div className="border-b border-hairline bg-surface p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-display text-2xl font-normal tracking-tight text-ink">
                  Literature Matrix
                </h2>
                <span className="rounded-md border border-pine/20 bg-pine-soft px-2 py-0.5 text-xs font-medium text-pine">
                  100% ekstraktif
                </span>
              </div>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-secondary">
                Setiap sel berisi kalimat verbatim dari PDF, lengkap dengan penanda halaman dan
                keyakinan model.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-muted tabular">
              {jobId ? (
                <span title="ID job untuk ekspor ulang">job {jobId.slice(0, 8)}</span>
              ) : null}
              {generatedAt ? <span>{new Date(generatedAt).toLocaleString("id-ID")}</span> : null}
            </div>
          </div>

          {papers.length > 1 && (
            <div className="mt-4 flex flex-wrap gap-2" aria-label="Filter paper">
              <button
                type="button"
                onClick={() => setFilter("all")}
                className={`h-8 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 ease-archival ${
                  filter === "all"
                    ? "border-pine bg-pine text-surface"
                    : "border-hairline bg-canvas text-secondary hover:border-hairline-strong hover:text-ink"
                }`}
              >
                Semua ({papers.length})
              </button>
              {papers.map((paper, index) => (
                <button
                  key={`${paper.filename}-${index}`}
                  type="button"
                  onClick={() => setFilter(index)}
                  className={`h-8 max-w-[240px] truncate rounded-lg border px-3 text-xs font-medium transition-colors duration-150 ease-archival ${
                    filter === index
                      ? "border-pine bg-pine text-surface"
                      : "border-hairline bg-canvas text-secondary hover:border-hairline-strong hover:text-ink"
                  }`}
                  title={paper.filename}
                >
                  {paper.filename}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Desktop / tablet matrix */}
        <div className="hidden overflow-x-auto scrollbar-thin lg:block">
          <table className="w-full min-w-[1740px] border-collapse text-left align-top">
            <thead>
              <tr className="border-b border-hairline-strong bg-raised text-ink">
                <th
                  scope="col"
                  className="sticky left-0 z-20 w-[280px] min-w-[280px] border-r border-hairline bg-raised px-4 py-3 text-xs font-medium text-ink"
                >
                  Judul & Penulis/Tahun
                </th>
                <th
                  scope="col"
                  className="w-[88px] min-w-[88px] border-r border-hairline px-3 py-3 text-xs font-medium text-ink"
                >
                  Bahasa
                </th>
                {ROLES.map((role) => (
                  <th
                    key={role.key}
                    scope="col"
                    className="min-w-[240px] border-r border-hairline px-4 py-3 align-top"
                  >
                    <span className="block text-xs font-medium text-ink">{role.label}</span>
                    <span className="mt-0.5 block text-xs font-normal text-secondary">
                      {role.hint}
                    </span>
                  </th>
                ))}
                <th
                  scope="col"
                  className="w-[120px] min-w-[120px] px-3 py-3 text-xs font-medium text-ink"
                >
                  Page Anchors
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((paper, rowIndex) => (
                <tr
                  key={`${paper.filename}-${filter}-${rowIndex}`}
                  className="border-b border-hairline transition-colors duration-150 ease-archival last:border-b-0 hover:bg-raised/25"
                >
                  <th
                    scope="row"
                    className="sticky left-0 z-10 w-[280px] min-w-[280px] border-r border-hairline bg-surface px-4 py-4 align-top font-normal"
                  >
                    <PaperHeader paper={paper} />
                    {paper.warnings?.map((warning) => (
                      <p
                        key={warning}
                        className="mt-2 rounded-lg border border-caution/20 bg-caution-soft px-2 py-1.5 text-xs leading-relaxed text-caution"
                      >
                        {warning}
                      </p>
                    ))}
                  </th>
                  <td className="w-[88px] min-w-[88px] border-r border-hairline px-3 py-4 align-top">
                    <span className="inline-flex rounded-md border border-hairline bg-canvas px-2 py-0.5 font-mono text-xs text-secondary">
                      {paper.language === "id" ? "ID" : "EN"}
                    </span>
                  </td>
                  {ROLES.map((role) => {
                    const cells = paper.roles[role.key] ?? [];
                    return (
                      <td
                        key={role.key}
                        className="min-w-[240px] border-r border-hairline px-3 py-3 align-top last:border-r-0"
                      >
                        <div className="space-y-3">
                          {cells.length ? (
                            cells.map((cell, index) => (
                              <EvidenceCard
                                key={`${cell.page}-${index}-${cell.text.slice(0, 24)}`}
                                cell={cell}
                                role={role.key}
                              />
                            ))
                          ) : (
                            <EmptyCell />
                          )}
                        </div>
                      </td>
                    );
                  })}
                  <td className="w-[120px] min-w-[120px] px-3 py-4 align-top">
                    <span className="font-mono text-xs leading-relaxed text-pine tabular">
                      {pageAnchors(paper)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="divide-y divide-hairline lg:hidden">
          {visible.map((paper, index) => (
            <article key={`${paper.filename}-mobile-${index}`} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="break-words text-base font-medium text-ink">
                  {paper.title || paper.filename}
                </h3>
                <span className="shrink-0 rounded-md border border-hairline bg-canvas px-2 py-0.5 font-mono text-xs text-secondary">
                  {paper.language === "id" ? "ID" : "EN"}
                </span>
              </div>
              <p className="mt-1 break-words text-xs text-secondary">
                {paper.authors || "Penulis tidak terdeteksi"} ({paper.year || "tahun —"})
              </p>
              <p className="mt-1 break-all font-mono text-xs text-muted">{paper.filename}</p>
              <div className="mt-2">
                <PaperMeta paper={paper} />
              </div>
              <div className="mt-3">
                <span className="folio-tag">Anchors: {pageAnchors(paper)}</span>
              </div>
              <div className="mt-4 space-y-4">
                {ROLES.map((role) => {
                  const cells = paper.roles[role.key] ?? [];
                  return (
                    <div key={role.key}>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <h4 className="text-xs font-medium text-ink">{role.label}</h4>
                        <span className="font-mono text-xs text-muted tabular">
                          {cells.length} kutipan
                        </span>
                      </div>
                      <div className="space-y-2">
                        {cells.length ? (
                          cells.map((cell, cellIndex) => (
                            <EvidenceCard
                              key={`${role.key}-${cell.page}-${cellIndex}`}
                              cell={cell}
                              role={role.key}
                            />
                          ))
                        ) : (
                          <EmptyCell />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
        </div>

        <div className="flex flex-col justify-between gap-3 border-t border-hairline bg-raised/50 px-5 py-3 sm:flex-row sm:items-center">
          <p className="text-xs leading-relaxed text-secondary">
            <strong className="font-medium text-ink">Cara verifikasi:</strong> buka PDF pada halaman{" "}
            <span className="folio-tag mx-1">[Hal. X]</span>, lalu cocokkan kalimat di dalam tanda
            kutip. Skor adalah probabilitas model, bukan jaminan kebenaran klaim.
          </p>
          <div className="flex shrink-0 items-center gap-4 font-mono text-xs text-secondary tabular">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-positive" aria-hidden="true" /> ≥75%
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-caution" aria-hidden="true" /> 50–74%
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-muted" aria-hidden="true" /> &lt;50%
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
