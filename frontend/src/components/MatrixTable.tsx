import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ROLES, type MatrixCell, type MatrixPaper, type RoleKey } from "../lib/api";

interface Props {
  papers: MatrixPaper[];
  jobId?: string;
  generatedAt?: string;
  processed?: number;
  requested?: number;
  processingMs?: number;
  onExport?: (format: "xlsx" | "docx") => void;
  exporting?: "xlsx" | "docx" | null;
  onDeleteData?: () => void;
}

const ROLE_TINT: Record<RoleKey, string> = {
  BACKGROUND: "bg-slate-50/70 border-slate-300/70",
  OBJECTIVE: "bg-amber-50/50 border-amber-300/60",
  METHODS: "bg-pine-50/55 border-pine-300/60",
  RESULTS: "bg-emerald-50/55 border-emerald-300/60",
  CONCLUSIONS: "bg-teal-50/50 border-teal-300/60",
};

function confidenceTone(value: number): { badge: string; bar: string; label: string } {
  if (value >= 0.75) {
    return {
      badge: "border-pine-700/25 bg-pine-50 text-pine-900",
      bar: "bg-pine-600",
      label: "High",
    };
  }
  if (value >= 0.5) {
    return {
      badge: "border-amber-600/30 bg-amber-50 text-amber-950",
      bar: "bg-amber-600",
      label: "Mid",
    };
  }
  return {
    badge: "border-slate-400/35 bg-slate-100 text-slate-800",
    bar: "bg-slate-500",
    label: "Low",
  };
}

function ConfidenceBadge({ value }: { value: number }) {
  const tone = confidenceTone(value);
  const pct = Math.round(value * 100);
  return (
    <span
      className={`tabular inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold ${tone.badge}`}
      title={`Model confidence ${pct}% (${tone.label})`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.bar}`} aria-hidden="true" />
      {pct}%
    </span>
  );
}

function LanguageBadge({ language }: { language: string }) {
  const isId = language === "id";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold ${
        isId
          ? "border-amber-600/30 bg-amber-50 text-amber-950"
          : "border-pine-700/20 bg-pine-50 text-pine-900"
      }`}
      title={isId ? "Bahasa Indonesia" : "English"}
    >
      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 shrink-0 opacity-75" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <circle cx="10" cy="10" r="7.25" />
        <path d="M2.8 10h14.4M10 2.8c2 2.1 3 4.5 3 7.2s-1 5.1-3 7.2c-2-2.1-3-4.5-3-7.2s1-5.1 3-7.2Z" />
      </svg>
      <span>{isId ? "ID" : "EN"}</span>
    </span>
  );
}

const EvidenceCard = memo(function EvidenceCard({
  cell,
  role,
  compact,
  query,
}: {
  cell: MatrixCell;
  role: RoleKey;
  compact: boolean;
  query: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(cell.text);
      setCopied(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  const matched = Boolean(query && cell.text.toLowerCase().includes(query));

  return (
    <blockquote
      className={`group relative rounded-xl border transition-colors ${
        matched
          ? "border-amber-500/70 bg-amber-50/80"
          : `${ROLE_TINT[role]} hover:border-pine-900/25 hover:bg-white`
      } ${compact ? "p-2.5" : "p-3.5"}`}
    >
      <p
        className={`overflow-wrap-anywhere pr-9 text-ink ${
          compact ? "text-xs leading-relaxed" : "text-[13.5px] leading-[1.6]"
        }`}
      >
        <span aria-hidden="true" className="font-display text-pine-700">
          “
        </span>
        {cell.text}
        <span aria-hidden="true" className="font-display text-pine-700">
          ”
        </span>
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span
          className="tabular inline-flex items-center rounded-md bg-pine-900/[0.08] px-2 py-0.5 font-mono text-[11px] font-bold text-pine-950"
          title={`Page ${cell.page}`}
        >
          [Hal. {cell.page}]
        </span>
        <ConfidenceBadge value={cell.confidence} />
      </div>
      <button
        type="button"
        onClick={copy}
        className="absolute right-1.5 top-1.5 flex h-9 w-9 cursor-pointer touch-manipulation items-center justify-center rounded-lg text-pine-900/70 opacity-85 transition-[opacity,background-color,color,transform] duration-150 hover:bg-pine-900/10 hover:text-pine-950 focus:opacity-100 active:scale-[0.95] sm:opacity-55 sm:group-hover:opacity-100"
        aria-label={`Copy ${role.toLowerCase()} quote from page ${cell.page}`}
        title="Copy verbatim"
      >
        {copied ? (
          <svg viewBox="0 0 20 20" className="h-4 w-4 text-pine-700" fill="currentColor" aria-hidden="true">
            <path d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4l3.3 3.29 7.3-7.3a1 1 0 0 1 1.4 0Z" />
          </svg>
        ) : (
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M6 2a2 2 0 0 0-2 2v9a1 1 0 1 0 2 0V4h7a1 1 0 1 0 0-2H6Z" />
            <path d="M9 6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2H9Zm0 2h6v8H9V8Z" />
          </svg>
        )}
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
      {copied && (
        <span className="pointer-events-none absolute right-11 top-2.5 rounded-md bg-pine-950 px-2 py-1 text-[11px] font-bold text-white shadow-sm">
          Copied
        </span>
      )}
    </blockquote>
  );
});

function EmptyCell({ filtered }: { filtered: boolean }) {
  return (
    <div
      className="flex min-h-[54px] items-center justify-center rounded-xl border border-dashed border-pine-900/20 bg-paper/40 px-3 py-2 text-xs font-medium text-pine-900/60"
      title={filtered ? "Hidden by active filter" : "No high-confidence sentence found"}
    >
      {filtered ? "Filtered out" : "—"}
    </div>
  );
}

function PaperMeta({ paper }: { paper: MatrixPaper }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="pill tabular">{paper.page_count}p</span>
      {paper.sentence_count ? <span className="pill tabular">{paper.sentence_count} sents</span> : null}
      {paper.engine ? (
        <span className="pill max-w-[175px] truncate font-mono text-[11px]" title={paper.engine}>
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
  return pages.size
    ? Array.from(pages)
        .sort((a, b) => a - b)
        .map((page) => `Hal. ${page}`)
        .join(", ")
    : "—";
}

const PaperHeader = memo(function PaperHeader({ paper }: { paper: MatrixPaper }) {
  return (
    <>
      <p className="overflow-wrap-anywhere font-display text-[15px] font-bold leading-snug text-pine-950">
        {paper.title || paper.filename}
      </p>
      <p className="mt-1 overflow-wrap-anywhere text-xs text-pine-900/75">
        {paper.authors || "Unknown author"} ({paper.year || "—"})
      </p>
      <p className="mt-0.5 overflow-wrap-anywhere font-mono text-[11px] text-pine-900/60">
        {paper.filename}
      </p>
      {paper.doi ? (
        <p className="mt-0.5 overflow-wrap-anywhere font-mono text-[11px] text-pine-800">
          DOI: {paper.doi}
        </p>
      ) : null}
      <div className="mt-2.5">
        <PaperMeta paper={paper} />
      </div>
    </>
  );
});

const MatrixTable = memo(function MatrixTable({
  papers,
  jobId,
  processed,
  requested,
  processingMs,
  onExport,
  exporting = null,
  onDeleteData,
}: Props) {
  const [paperFilter, setPaperFilter] = useState<"all" | number>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredQuery = useDeferredValue(searchQuery);
  const [minConfidence, setMinConfidence] = useState<0 | 0.5 | 0.75>(0);
  const [compact, setCompact] = useState(false);

  const normalizedQuery = deferredQuery.trim().toLowerCase();
  const hasActiveFilter = Boolean(normalizedQuery || minConfidence > 0);

  const { preparedEntries, totalQuotes } = useMemo(() => {
    const entries: {
      paper: MatrixPaper;
      originalIndex: number;
      anchors: string;
      roles: Record<RoleKey, { rawCount: number; cells: MatrixCell[] }>;
    }[] = [];
    let quoteTotal = 0;

    for (let originalIndex = 0; originalIndex < papers.length; originalIndex += 1) {
      if (paperFilter !== "all" && originalIndex !== paperFilter) continue;
      const paper = papers[originalIndex];

      let metaMatch = !normalizedQuery;
      if (!metaMatch) {
        const fields = [paper.title, paper.authors, paper.year, paper.filename, paper.doi];
        metaMatch = fields.some((field) => field && field.toLowerCase().includes(normalizedQuery));
      }

      let anyQuoteMatch = false;
      const roleMap = {} as Record<RoleKey, { rawCount: number; cells: MatrixCell[] }>;
      for (const role of ROLES) {
        const rawCells = paper.roles[role.key] ?? [];
        const cells: MatrixCell[] = [];
        for (const cell of rawCells) {
          const textMatches = !normalizedQuery || cell.text.toLowerCase().includes(normalizedQuery);
          if (textMatches) anyQuoteMatch = true;
          if (cell.confidence >= minConfidence && textMatches) {
            cells.push(cell);
          }
        }
        roleMap[role.key] = { rawCount: rawCells.length, cells };
      }

      if (!metaMatch && !anyQuoteMatch) continue;
      for (const role of ROLES) quoteTotal += roleMap[role.key].cells.length;
      entries.push({
        paper,
        originalIndex,
        anchors: pageAnchors(paper),
        roles: roleMap,
      });
    }

    return { preparedEntries: entries, totalQuotes: quoteTotal };
  }, [paperFilter, papers, normalizedQuery, minConfidence]);

  if (!papers.length) return null;

  return (
    <section id="matrix" className="scroll-mt-24">
      <div className="card overflow-hidden">
        {/* Matrix Header & Actions */}
        <div className="border-b border-pine-900/15 bg-white p-4 sm:p-5">
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-2xl font-bold tracking-tight text-pine-950">
                Literature Matrix
              </h2>
              <span className="rounded-full bg-pine-800 px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider text-white">
                Verbatim
              </span>
              <span className="pill tabular bg-pine-50 text-pine-900">
                {processed ?? preparedEntries.length}
                {requested && requested !== processed ? `/${requested}` : ""} PDF · {totalQuotes} quotes
                {processingMs ? ` · ${processingMs} ms` : ""}
              </span>
              {jobId ? (
                <span className="pill hidden font-mono text-pine-900/75 xl:inline-flex">
                  #{jobId.slice(0, 8)}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onExport && (
                <>
                  <button
                    type="button"
                    onClick={() => onExport("xlsx")}
                    className="btn-primary btn-sm min-w-[84px]"
                    disabled={exporting !== null}
                  >
                    <DownloadIcon />
                    {exporting === "xlsx" ? "Export…" : ".xlsx"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onExport("docx")}
                    className="btn-ghost btn-sm min-w-[84px]"
                    disabled={exporting !== null}
                  >
                    <DownloadIcon />
                    {exporting === "docx" ? "Export…" : ".docx"}
                  </button>
                </>
              )}
              {onDeleteData && (
                <button
                  type="button"
                  onClick={onDeleteData}
                  className="btn-ghost btn-sm border-red-300 text-red-800 hover:border-red-400 hover:bg-red-50"
                >
                  Hapus Data
                </button>
              )}
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="mt-4 flex flex-col gap-3 border-t border-pine-900/10 pt-3.5 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 md:max-w-md">
              <label htmlFor="matrix-search" className="sr-only">
                Search quotes, methods, or numbers
              </label>
              <svg
                viewBox="0 0 20 20"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pine-900/55"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M9 3.5a5.5 5.5 0 1 0 3.47 9.77l3.63 3.63a.75.75 0 1 0 1.06-1.06l-3.63-3.63A5.5 5.5 0 0 0 9 3.5ZM5 9a4 4 0 1 1 8 0 4 4 0 0 1-8 0Z"
                  clipRule="evenodd"
                />
              </svg>
              <input
                id="matrix-search"
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search quotes, methods, p-value…"
                className="input min-h-[40px] pl-9 pr-9 text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-pine-900/60 hover:bg-pine-900/10 hover:text-pine-950"
                  aria-label="Clear search"
                >
                  <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                    <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
                  </svg>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-pine-900/15 bg-paper p-0.5" role="group" aria-label="Confidence filter">
                {(
                  [
                    [0, "All"],
                    [0.5, "≥50%"],
                    [0.75, "≥75%"],
                  ] as const
                ).map(([threshold, label]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setMinConfidence(threshold)}
                    aria-pressed={minConfidence === threshold}
                    className={`min-h-[34px] cursor-pointer rounded-lg px-2.5 text-xs font-bold transition-colors ${
                      minConfidence === threshold
                        ? "bg-pine-800 text-white shadow-sm"
                        : "text-pine-900/75 hover:text-pine-950"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setCompact((value) => !value)}
                aria-pressed={compact}
                className="btn-ghost btn-sm min-h-[36px] min-w-[82px]"
              >
                {compact ? "Comfort" : "Compact"}
              </button>
            </div>
          </div>

          {papers.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Paper filter">
              <button
                type="button"
                onClick={() => setPaperFilter("all")}
                aria-pressed={paperFilter === "all"}
                className={`min-h-[36px] cursor-pointer rounded-full px-3 text-xs font-bold transition-colors ${
                  paperFilter === "all"
                    ? "bg-pine-800 text-white"
                    : "border border-pine-900/15 bg-white text-pine-900/80 hover:border-pine-900/35"
                }`}
              >
                All ({papers.length})
              </button>
              {papers.map((paper, index) => (
                <button
                  key={`${paper.filename}-${index}`}
                  type="button"
                  onClick={() => setPaperFilter(index)}
                  aria-pressed={paperFilter === index}
                  className={`min-h-[36px] max-w-[240px] cursor-pointer truncate rounded-full px-3 text-xs font-bold transition-colors ${
                    paperFilter === index
                      ? "bg-pine-800 text-white"
                      : "border border-pine-900/15 bg-white text-pine-900/80 hover:border-pine-900/35"
                  }`}
                  title={paper.filename}
                >
                  {index + 1}. {paper.filename}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Desktop matrix */}
        <div className="hidden overflow-x-auto scrollbar-thin lg:block">
          <table className="w-full min-w-[1840px] border-collapse text-left align-top">
            <thead>
              <tr className="bg-pine-950 text-white">
                <th
                  scope="col"
                  className="sticky left-0 z-30 w-[56px] min-w-[56px] border-r border-white/15 bg-pine-950 px-3 py-3.5 text-center text-xs font-extrabold uppercase tracking-[0.1em]"
                >
                  No
                </th>
                <th
                  scope="col"
                  className="sticky left-[56px] z-30 w-[280px] min-w-[280px] border-r border-white/15 bg-pine-950 px-4 py-3.5 text-xs font-extrabold uppercase tracking-[0.12em] shadow-sticky-r"
                >
                  Judul &amp; Penulis/Tahun
                </th>
                <th
                  scope="col"
                  className="w-[92px] min-w-[92px] border-r border-white/15 px-3 py-3.5 text-xs font-extrabold uppercase tracking-[0.1em]"
                >
                  Lang
                </th>
                {ROLES.map((role) => (
                  <th
                    key={role.key}
                    scope="col"
                    className="min-w-[250px] border-r border-white/15 px-4 py-3.5 align-top"
                  >
                    <span className="block text-xs font-extrabold uppercase tracking-[0.1em]">
                      {role.label}
                    </span>
                    <span className="mt-0.5 block text-[11px] font-medium normal-case tracking-normal text-white/70">
                      {role.key}
                    </span>
                  </th>
                ))}
                <th
                  scope="col"
                  className="w-[120px] min-w-[120px] px-3.5 py-3.5 text-xs font-extrabold uppercase tracking-[0.1em]"
                >
                  Anchors
                </th>
              </tr>
            </thead>
            <tbody>
              {preparedEntries.map(({ paper, originalIndex, anchors, roles }) => (
                <tr
                  key={`${paper.filename}-${originalIndex}`}
                  className="content-auto border-b border-pine-900/15 bg-white last:border-b-0"
                >
                  <td className="tabular sticky left-0 z-20 w-[56px] min-w-[56px] border-r border-pine-900/15 bg-white px-3 py-4 text-center align-top font-mono text-xs font-extrabold text-pine-800">
                    {originalIndex + 1}
                  </td>
                  <th
                    scope="row"
                    className="sticky left-[56px] z-20 w-[280px] min-w-[280px] border-r border-pine-900/15 bg-white px-4 py-4 align-top font-normal shadow-sticky-r"
                  >
                    <PaperHeader paper={paper} />
                    {paper.warnings?.map((warning) => (
                      <p
                        key={warning}
                        className="mt-2.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs leading-relaxed text-amber-950"
                      >
                        {warning}
                      </p>
                    ))}
                  </th>
                  <td className="w-[92px] min-w-[92px] border-r border-pine-900/15 px-3 py-4 align-top">
                    <LanguageBadge language={paper.language} />
                  </td>
                  {ROLES.map((role) => {
                    const { rawCount, cells } = roles[role.key];
                    return (
                      <td
                        key={role.key}
                        className="min-w-[250px] border-r border-pine-900/15 px-3.5 py-3.5 align-top last:border-r-0"
                      >
                        <div className="space-y-2.5">
                          {cells.length ? (
                            cells.map((cell, index) => (
                              <EvidenceCard
                                key={`${cell.page}-${index}-${cell.text.slice(0, 24)}`}
                                cell={cell}
                                role={role.key}
                                compact={compact}
                                query={normalizedQuery}
                              />
                            ))
                          ) : (
                            <EmptyCell filtered={hasActiveFilter && rawCount > 0} />
                          )}
                        </div>
                      </td>
                    );
                  })}
                  <td className="w-[120px] min-w-[120px] px-3.5 py-4 align-top">
                    <span className="tabular font-mono text-xs font-semibold leading-relaxed text-pine-900">
                      {anchors}
                    </span>
                  </td>
                </tr>
              ))}
              {!preparedEntries.length && (
                <tr>
                  <td colSpan={9} className="px-6 py-10 text-center text-sm text-pine-900/75">
                    No match for <strong>“{searchQuery}”</strong>.{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setMinConfidence(0);
                        setPaperFilter("all");
                      }}
                      className="ml-1 font-bold text-pine-800 underline underline-offset-2"
                    >
                      Reset
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="space-y-4 p-4 lg:hidden">
          {preparedEntries.map(({ paper, originalIndex, anchors, roles }) => (
            <article
              key={`${paper.filename}-mobile-${originalIndex}`}
              className="content-auto rounded-2xl border border-pine-900/15 bg-white p-4 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="tabular rounded-md bg-pine-950 px-2 py-0.5 font-mono text-xs font-bold text-white">
                  #{originalIndex + 1}
                </span>
                <LanguageBadge language={paper.language} />
              </div>
              <h3 className="mt-2.5 overflow-wrap-anywhere font-display text-lg font-bold leading-snug text-pine-950">
                {paper.title || paper.filename}
              </h3>
              <p className="mt-1 overflow-wrap-anywhere text-xs text-pine-900/75">
                {paper.authors || "Unknown author"} ({paper.year || "—"})
              </p>
              {paper.doi ? (
                <p className="mt-0.5 overflow-wrap-anywhere font-mono text-[11px] text-pine-800">
                  DOI: {paper.doi}
                </p>
              ) : null}
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <PaperMeta paper={paper} />
                <span className="pill tabular bg-pine-50 font-mono text-[11px] text-pine-900">
                  {anchors}
                </span>
              </div>
              <div className="mt-4 space-y-4">
                {ROLES.map((role) => {
                  const { rawCount, cells } = roles[role.key];
                  return (
                    <div key={role.key}>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <h4 className="text-xs font-extrabold uppercase tracking-[0.12em] text-pine-900">
                          {role.label}
                        </h4>
                        <span className="tabular text-xs font-medium text-pine-900/65">
                          {cells.length}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {cells.length ? (
                          cells.map((cell, cellIndex) => (
                            <EvidenceCard
                              key={`${role.key}-${cell.page}-${cellIndex}`}
                              cell={cell}
                              role={role.key}
                              compact={compact}
                              query={normalizedQuery}
                            />
                          ))
                        ) : (
                          <EmptyCell filtered={hasActiveFilter && rawCount > 0} />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
          {!preparedEntries.length && (
            <div className="rounded-2xl border border-pine-900/15 bg-white p-6 text-center text-sm text-pine-900/75">
              No matches.{" "}
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setMinConfidence(0);
                  setPaperFilter("all");
                }}
                className="font-bold text-pine-800 underline underline-offset-2"
              >
                Reset
              </button>
            </div>
          )}
        </div>

        {/* Compact legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-pine-900/15 bg-pine-50/75 px-4 py-3 sm:px-5">
          <span className="font-mono text-xs font-semibold text-pine-900/75">
            [Hal. X] = exact PDF page anchor
          </span>
          <div className="tabular flex flex-wrap items-center gap-3 text-xs font-bold text-pine-900/80">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-pine-600" aria-hidden="true" /> ≥75% High
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-600" aria-hidden="true" /> 50–74% Mid
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-slate-500" aria-hidden="true" /> &lt;50% Low
            </span>
          </div>
        </div>
      </div>
    </section>
  );
});

export default MatrixTable;

function DownloadIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 15.5h12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
