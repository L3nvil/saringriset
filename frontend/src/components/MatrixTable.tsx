import { useMemo, useState } from "react";
import { ROLES, type MatrixCell, type MatrixPaper, type RoleKey } from "../lib/api";

interface Props {
  papers: MatrixPaper[];
  jobId?: string;
  generatedAt?: string;
}

function confidenceTone(value: number): { badge: string; bar: string; label: string } {
  if (value >= 0.75) {
    return {
      badge: "border-pine-700/20 bg-pine-50 text-pine-800",
      bar: "bg-pine-600",
      label: "tinggi",
    };
  }
  if (value >= 0.5) {
    return {
      badge: "border-amber-600/25 bg-amber-50 text-amber-800",
      bar: "bg-amber-500",
      label: "sedang",
    };
  }
  return {
    badge: "border-slate-400/25 bg-slate-50 text-slate-600",
    bar: "bg-slate-400",
    label: "rendah",
  };
}

function ConfidenceBadge({ value }: { value: number }) {
  const tone = confidenceTone(value);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold ${tone.badge}`}
      title={`Keyakinan model ${Math.round(value * 100)}% (${tone.label}). Verifikasi manual tetap disarankan.`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${tone.bar}`} aria-hidden="true" />
      {Math.round(value * 100)}% yakin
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
    <blockquote className="group relative rounded-xl border border-pine-900/10 bg-paper/80 p-3 transition hover:border-pine-900/20 hover:bg-white">
      <p className="pr-6 text-[12.5px] leading-relaxed text-ink/90">
        <span aria-hidden="true" className="font-display text-pine-700">
          “
        </span>
        {cell.text}
        <span aria-hidden="true" className="font-display text-pine-700">
          ”
        </span>
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <span
          className="inline-flex items-center gap-1 rounded-md bg-pine-900/[0.06] px-2 py-0.5 font-mono text-[10px] font-bold text-pine-900"
          title={`Kalimat ditemukan verbatim di halaman ${cell.page} PDF`}
        >
          [Hal. {cell.page}]
        </span>
        <ConfidenceBadge value={cell.confidence} />
      </div>
      <button
        type="button"
        onClick={copy}
        className="absolute right-2 top-2 rounded-md p-1.5 text-pine-900/35 opacity-0 transition hover:bg-pine-900/5 hover:text-pine-800 focus:opacity-100 group-hover:opacity-100"
        aria-label={`Salin kalimat ${role.toLowerCase()} dari halaman ${cell.page}`}
        title="Salin kalimat verbatim"
      >
        {copied ? (
          <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
            <path d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4l3.3 3.29 7.3-7.3a1 1 0 0 1 1.4 0Z" />
          </svg>
        ) : (
          <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
            <path d="M6 2a2 2 0 0 0-2 2v9a1 1 0 1 0 2 0V4h7a1 1 0 1 0 0-2H6Z" />
            <path d="M9 6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2H9Zm0 2h6v8H9V8Z" />
          </svg>
        )}
      </button>
      {copied && (
        <span className="absolute right-9 top-3 rounded bg-pine-900 px-2 py-1 text-[10px] font-bold text-white">
          Tersalin
        </span>
      )}
    </blockquote>
  );
}

function EmptyCell() {
  return (
    <div className="rounded-xl border border-dashed border-pine-900/20 p-3 text-[11px] leading-relaxed text-pine-900/45">
      Tidak ada kalimat dengan keyakinan cukup. Sel dibiarkan kosong — tidak diisi karangan.
    </div>
  );
}

function PaperMeta({ paper }: { paper: MatrixPaper }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="pill">{paper.page_count} hlm</span>
      {paper.sentence_count ? <span className="pill">{paper.sentence_count} kalimat</span> : null}
      {paper.engine ? (
        <span className="pill max-w-[180px] truncate" title={paper.engine}>
          {paper.engine}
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
  return pages.size ? Array.from(pages).sort((a, b) => a - b).map((page) => `Hal. ${page}`).join(", ") : "—";
}

function PaperHeader({ paper }: { paper: MatrixPaper }) {
  return (
    <>
      <p className="break-words font-display text-[14px] font-bold leading-snug text-pine-950">
        {paper.title || paper.filename}
      </p>
      <p className="mt-1 break-words text-[10.5px] leading-relaxed text-pine-900/55">
        {paper.authors || "Penulis tidak terdeteksi"} ({paper.year || "tahun —"})
      </p>
      <p className="mt-1 break-all font-mono text-[9px] text-pine-900/35">
        {paper.filename}
      </p>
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
      <div className="card overflow-hidden">
        <div className="border-b border-pine-900/10 bg-white/80 p-4 sm:p-5">
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-2xl font-bold tracking-tight text-pine-950">
                  Literature Matrix
                </h2>
                <span className="rounded-full bg-pine-800 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white">
                  100% ekstraktif
                </span>
              </div>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-pine-900/60">
                Setiap sel adalah kalimat verbatim dari PDF, lengkap dengan halaman dan keyakinan model.
                Tidak ada ringkasan yang ditulis ulang oleh AI generatif.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-pine-900/55">
              {jobId ? (
                <span className="pill font-mono" title="ID job untuk ekspor ulang">
                  job {jobId.slice(0, 8)}
                </span>
              ) : null}
              {generatedAt ? (
                <span className="pill">{new Date(generatedAt).toLocaleString("id-ID")}</span>
              ) : null}
            </div>
          </div>

          {papers.length > 1 && (
            <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Filter paper">
              <button
                type="button"
                onClick={() => setFilter("all")}
                className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                  filter === "all"
                    ? "bg-pine-800 text-white"
                    : "border border-pine-900/10 bg-white text-pine-900/70 hover:border-pine-900/25"
                }`}
              >
                Semua ({papers.length})
              </button>
              {papers.map((paper, index) => (
                <button
                  key={`${paper.filename}-${index}`}
                  type="button"
                  onClick={() => setFilter(index)}
                  className={`max-w-[240px] truncate rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                    filter === index
                      ? "bg-pine-800 text-white"
                      : "border border-pine-900/10 bg-white text-pine-900/70 hover:border-pine-900/25"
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
          <table className="w-full min-w-[1790px] border-collapse text-left align-top">
            <thead>
              <tr className="bg-pine-950 text-white">
                <th
                  scope="col"
                  className="w-[52px] min-w-[52px] border-r border-white/10 bg-pine-950 px-3 py-3 text-center text-[10px] font-extrabold uppercase tracking-[0.12em]"
                >
                  No
                </th>
                <th
                  scope="col"
                  className="sticky left-0 z-20 w-[270px] min-w-[270px] border-r border-white/10 bg-pine-950 px-4 py-3 text-[10px] font-extrabold uppercase tracking-[0.14em]"
                >
                  Judul &amp; Penulis/Tahun
                </th>
                <th scope="col" className="w-[90px] min-w-[90px] border-r border-white/10 px-3 py-3 text-[10px] font-extrabold uppercase tracking-[0.12em]">
                  Bahasa
                </th>
                {ROLES.map((role) => (
                  <th
                    key={role.key}
                    scope="col"
                    className="min-w-[235px] border-r border-white/10 px-4 py-3 align-top"
                  >
                    <span className="block text-[11px] font-extrabold uppercase tracking-[0.12em]">
                      {role.label}
                    </span>
                    <span className="mt-0.5 block text-[10px] font-medium normal-case tracking-normal text-white/50">
                      {role.hint}
                    </span>
                  </th>
                ))}
                <th scope="col" className="w-[105px] min-w-[105px] px-3 py-3 text-[10px] font-extrabold uppercase tracking-[0.12em]">
                  Page Anchors
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((paper, rowIndex) => (
                <tr
                  key={`${paper.filename}-${filter}-${rowIndex}`}
                  className="border-b border-pine-900/10 last:border-b-0"
                >
                  <td className="w-[52px] min-w-[52px] border-r border-pine-900/10 px-3 py-4 text-center align-top font-mono text-[11px] font-extrabold text-pine-700">
                    {filter === "all" ? rowIndex + 1 : filter + 1}
                  </td>
                  <th
                    scope="row"
                    className="sticky left-0 z-10 w-[270px] min-w-[270px] border-r border-pine-900/10 bg-white px-4 py-4 align-top font-normal"
                  >
                    <PaperHeader paper={paper} />
                    {paper.warnings?.map((warning) => (
                      <p
                        key={warning}
                        className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[10px] leading-relaxed text-amber-800"
                      >
                        {warning}
                      </p>
                    ))}
                  </th>
                  <td className="w-[90px] min-w-[90px] border-r border-pine-900/10 px-3 py-4 align-top">
                    <span className="pill">
                      {paper.language === "id" ? "🇮🇩 ID" : "🇬🇧 EN"}
                    </span>
                  </td>
                  {ROLES.map((role) => {
                    const cells = paper.roles[role.key] ?? [];
                    return (
                      <td
                        key={role.key}
                        className="min-w-[240px] border-r border-pine-900/10 px-3 py-3 align-top last:border-r-0"
                      >
                        <div className="space-y-2.5">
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
                  <td className="w-[105px] min-w-[105px] px-3 py-4 align-top">
                    <span className="font-mono text-[10px] leading-relaxed text-pine-800">
                      {pageAnchors(paper)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="space-y-4 p-4 lg:hidden">
          {visible.map((paper, index) => (
            <article
              key={`${paper.filename}-mobile-${index}`}
              className="rounded-2xl border border-pine-900/10 bg-white p-4"
            >
              <h3 className="break-words font-display text-base font-bold text-pine-950">
                {paper.title || paper.filename}
              </h3>
              <p className="mt-1 break-words text-[11px] text-pine-900/55">
                {paper.authors || "Penulis tidak terdeteksi"} ({paper.year || "tahun —"})
              </p>
              <p className="mt-1 break-all font-mono text-[9px] text-pine-900/35">{paper.filename}</p>
              <div className="mt-2">
                <PaperMeta paper={paper} />
              </div>
              <p className="mt-2 rounded-lg bg-pine-50 px-2 py-1 font-mono text-[10px] text-pine-800">
                Anchors: {pageAnchors(paper)}
              </p>
              <div className="mt-4 space-y-4">
                {ROLES.map((role) => {
                  const cells = paper.roles[role.key] ?? [];
                  return (
                    <div key={role.key}>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <h4 className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-pine-800">
                          {role.label}
                        </h4>
                        <span className="text-[10px] text-pine-900/40">{cells.length} kutipan</span>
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

        <div className="flex flex-col justify-between gap-3 border-t border-pine-900/10 bg-pine-50/60 px-4 py-3 sm:flex-row sm:items-center">
          <p className="text-[11px] leading-relaxed text-pine-900/60">
            <strong className="font-bold text-pine-900">Cara verifikasi:</strong> buka PDF pada halaman{" "}
            <span className="font-mono font-bold">[Hal. X]</span>, lalu cari kalimat di dalam tanda kutip.
            Skor adalah keyakinan model, bukan jaminan kebenaran klaim.
          </p>
          <div className="flex shrink-0 items-center gap-3 text-[10px] font-bold text-pine-900/55">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-pine-600" /> ≥75%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> 50–74%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-400" /> &lt;50%
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
