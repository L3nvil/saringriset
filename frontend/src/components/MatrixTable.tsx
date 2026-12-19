import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, Copy, Download, Search, ShieldCheck, Trash2, X } from "lucide-react";
import {
  formatApa7,
  ROLES,
  type ExportFormat,
  type MatrixCell,
  type MatrixPaper,
  type RoleKey,
} from "../lib/api";
import { useLanguage } from "../lib/i18n";
import AuditDrawer, { type AuditTarget } from "./AuditDrawer";

interface Props {
  papers: MatrixPaper[];
  jobId?: string;
  generatedAt?: string;
  processed?: number;
  requested?: number;
  processingMs?: number;
  isSample?: boolean;
  onExport?: (format: ExportFormat) => void;
  exporting?: ExportFormat | null;
  onDeleteData?: () => void;
}

function confidenceTone(value: number): { dot: string; text: string; tier: "high" | "mid" | "low" } {
  if (value >= 0.75) return { dot: "bg-positive", text: "text-ink", tier: "high" };
  if (value >= 0.5) return { dot: "bg-caution", text: "text-caution", tier: "mid" };
  return { dot: "bg-muted", text: "text-muted", tier: "low" };
}

function ConfidenceReadout({ value }: { value: number }) {
  const { t } = useLanguage();
  const tone = confidenceTone(value);
  const pct = Math.round(value * 100);
  const tierLabel =
    tone.tier === "high"
      ? t.matrix.confHigh
      : tone.tier === "mid"
        ? t.matrix.confMid
        : t.matrix.confLow;
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono text-xs tabular ${tone.text}`}
      title={t.matrix.confidenceTooltip(pct, tierLabel)}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} aria-hidden="true" />
      {pct}%
    </span>
  );
}

function LanguageBadge({ language }: { language: string }) {
  const isId = language === "id";
  return (
    <span
      className={`inline-flex cursor-default select-none items-center rounded-md px-2 py-0.5 font-mono text-xs font-medium ${
        isId ? "bg-caution-soft text-caution" : "bg-raised text-secondary"
      }`}
      title={isId ? "Bahasa Indonesia" : "English"}
    >
      {isId ? "ID" : "EN"}
    </span>
  );
}

const EvidenceCard = memo(function EvidenceCard({
  paper,
  cell,
  role,
  compact,
  query,
  onInspect,
}: {
  paper: MatrixPaper;
  cell: MatrixCell;
  role: RoleKey;
  compact: boolean;
  query: string;
  onInspect: (target: AuditTarget) => void;
}) {
  const { t, roleShort, pageTag } = useLanguage();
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
      className={`group relative rounded-lg border transition-colors duration-150 ease-archival ${
        matched
          ? "border-caution/60 bg-caution-soft/75"
          : "border-hairline bg-canvas hover:border-hairline-strong hover:bg-surface"
      } ${compact ? "p-2.5" : "p-3"}`}
    >
      <p
        className={`overflow-wrap-anywhere pr-8 text-ink ${
          compact ? "text-xs leading-relaxed" : "text-[13px] leading-relaxed"
        }`}
      >
        “{cell.text}”
      </p>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="folio-tag" title={t.matrix.pageTooltip(cell.page)}>
            {pageTag(cell.page)}
          </span>
          <ConfidenceReadout value={cell.confidence} />
        </div>
        <button
          type="button"
          onClick={() => onInspect({ paper, role, cell })}
          className="btn-micro min-h-[26px] px-2 py-0.5 text-[11px]"
          title={t.matrix.auditTitle}
        >
          <ShieldCheck size={12} strokeWidth={1.6} aria-hidden="true" />
          {t.matrix.auditBtn}
        </button>
      </div>
      <button
        type="button"
        onClick={copy}
        className="absolute right-1.5 top-1.5 inline-flex h-8 w-8 cursor-pointer touch-manipulation items-center justify-center rounded-md text-muted opacity-85 transition-[opacity,background-color,color,transform] duration-150 ease-archival hover:bg-raised hover:text-ink focus:opacity-100 active:scale-[0.95] sm:opacity-50 sm:group-hover:opacity-100"
        aria-label={t.matrix.copyQuoteAria(roleShort(role), cell.page)}
        title={t.matrix.copyVerbatimTitle}
      >
        {copied ? (
          <Check size={15} strokeWidth={1.75} className="text-positive" aria-hidden="true" />
        ) : (
          <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
        )}
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? t.common.copied : ""}
      </span>
      {copied && (
        <span className="pointer-events-none absolute right-10 top-2 rounded-md border border-hairline bg-ink px-2 py-0.5 text-[11px] font-medium text-surface">
          {t.common.copied}
        </span>
      )}
    </blockquote>
  );
});

function EmptyCell({ filtered }: { filtered: boolean }) {
  const { t } = useLanguage();
  return (
    <div
      className="flex min-h-[52px] items-center justify-center rounded-lg border border-dashed border-hairline-strong bg-canvas/50 px-3 py-2 text-xs text-muted"
      title={filtered ? t.matrix.filteredTitle : t.matrix.noHighConfTitle}
    >
      {filtered ? t.matrix.filteredOut : "—"}
    </div>
  );
}

function PaperMeta({ paper }: { paper: MatrixPaper }) {
  const { lang, t } = useLanguage();
  return (
    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted tabular">
      <span>{t.common.pageCountShort(paper.page_count)}</span>
      {paper.word_count ? (
        <span>
          · {paper.word_count.toLocaleString(lang === "id" ? "id-ID" : "en-US")} {t.matrix.wordsUnit}
        </span>
      ) : null}
      {paper.engine ? (
        <span className="max-w-[165px] truncate" title={paper.engine}>
          · {paper.engine}
        </span>
      ) : null}
    </div>
  );
}

function CopyApaButton({ paper }: { paper: MatrixPaper }) {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);

  async function copyApa() {
    try {
      await navigator.clipboard.writeText(formatApa7(paper));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={copyApa}
      className="btn-micro mt-2 min-h-[28px] min-w-[108px] whitespace-nowrap px-2.5 py-0.5 text-[11px]"
      title={formatApa7(paper)}
    >
      {copied ? (
        <>
          <Check size={12} className="text-positive" aria-hidden="true" />
          {t.matrix.apaCopied}
        </>
      ) : (
        <>
          <BookOpen size={12} aria-hidden="true" />
          {t.matrix.copyApa}
        </>
      )}
    </button>
  );
}

function pageAnchors(paper: MatrixPaper, formatPage: (page: number) => string): string {
  const pages = new Set<number>();
  for (const role of ROLES) {
    for (const cell of paper.roles[role.key] ?? []) pages.add(cell.page);
  }
  return pages.size
    ? Array.from(pages)
        .sort((a, b) => a - b)
        .map((page) => formatPage(page))
        .join(", ")
    : "—";
}

const PaperHeader = memo(function PaperHeader({ paper }: { paper: MatrixPaper }) {
  const { t } = useLanguage();
  return (
    <>
      <p className="overflow-wrap-anywhere font-display text-[15px] font-medium leading-snug text-ink">
        {paper.title || paper.filename}
      </p>
      <p className="mt-1 overflow-wrap-anywhere text-xs text-secondary">
        {paper.authors || t.common.unknownAuthor} ({paper.year || "—"})
      </p>
      <p className="mt-0.5 overflow-wrap-anywhere font-mono text-[11px] text-muted">
        {paper.filename}
      </p>
      {paper.doi ? (
        <p className="mt-0.5 overflow-wrap-anywhere font-mono text-[11px] text-pine">
          DOI: {paper.doi}
        </p>
      ) : null}
      <div className="mt-2">
        <PaperMeta paper={paper} />
      </div>
      <CopyApaButton paper={paper} />
    </>
  );
});

const MatrixTable = memo(function MatrixTable({
  papers,
  jobId,
  processed,
  requested,
  processingMs,
  isSample = false,
  onExport,
  exporting = null,
  onDeleteData,
}: Props) {
  const { lang, t, roleLabel, pageShort } = useLanguage();
  const [paperFilter, setPaperFilter] = useState<"all" | number>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredQuery = useDeferredValue(searchQuery);
  const [minConfidence, setMinConfidence] = useState<0 | 0.5 | 0.75>(0);
  const [compact, setCompact] = useState(false);
  const [auditTarget, setAuditTarget] = useState<AuditTarget | null>(null);

  const normalizedQuery = deferredQuery.trim().toLowerCase();
  const hasActiveFilter = Boolean(normalizedQuery || minConfidence > 0);

  const { preparedEntries, totalQuotes, totalWords, savedMinutes } = useMemo(() => {
    const entries: {
      paper: MatrixPaper;
      originalIndex: number;
      anchors: string;
      roles: Record<RoleKey, { rawCount: number; cells: MatrixCell[] }>;
    }[] = [];
    let quoteTotal = 0;
    let wordTotal = 0;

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
      wordTotal += paper.word_count || (paper.sentence_count || 12) * 22;
      entries.push({
        paper,
        originalIndex,
        anchors: pageAnchors(paper, pageShort),
        roles: roleMap,
      });
    }

    const minutes = Math.max(1, Math.round(wordTotal / 220));
    return {
      preparedEntries: entries,
      totalQuotes: quoteTotal,
      totalWords: wordTotal,
      savedMinutes: minutes,
    };
  }, [paperFilter, papers, normalizedQuery, minConfidence, pageShort]);

  if (!papers.length) return null;

  return (
    <section id="matrix" className="scroll-mt-24">
      <div className="surface-card overflow-hidden">
        {/* Matrix Header & Actions */}
        <div className="border-b border-hairline bg-surface p-4 sm:p-5">
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-2xl font-normal tracking-[-0.02em] text-ink">
                {t.matrix.title}
              </h2>
              <span className="cursor-default select-none rounded-md bg-pine-soft px-2 py-0.5 font-mono text-xs font-medium text-pine-ink">
                {isSample ? t.matrix.sampleVerbatim : t.matrix.verbatim}
              </span>
              <span className="font-mono text-xs text-secondary tabular">
                {processed ?? preparedEntries.length}
                {requested && requested !== processed ? `/${requested}` : ""} PDF ·{" "}
                {t.matrix.quoteCount(totalQuotes)}
                {processingMs ? ` · ${processingMs} ms` : ""}
              </span>
              {jobId ? (
                <span className="hidden font-mono text-xs text-muted xl:inline">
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
                    className="btn-primary btn-sm min-w-[82px]"
                    disabled={exporting !== null}
                  >
                    <Download size={14} strokeWidth={1.75} aria-hidden="true" />
                    {exporting === "xlsx" ? t.matrix.exporting : ".xlsx"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onExport("docx")}
                    className="btn-secondary btn-sm min-w-[82px]"
                    disabled={exporting !== null}
                  >
                    <Download size={14} strokeWidth={1.75} aria-hidden="true" />
                    {exporting === "docx" ? t.matrix.exporting : ".docx"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onExport("bib")}
                    className="btn-secondary btn-sm min-w-[74px] font-mono"
                    disabled={exporting !== null}
                    title={t.matrix.bibTitle}
                  >
                    <Download size={13} strokeWidth={1.75} aria-hidden="true" />
                    {exporting === "bib" ? "…" : ".bib"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onExport("ris")}
                    className="btn-secondary btn-sm min-w-[74px] font-mono"
                    disabled={exporting !== null}
                    title={t.matrix.risTitle}
                  >
                    <Download size={13} strokeWidth={1.75} aria-hidden="true" />
                    {exporting === "ris" ? "…" : ".ris"}
                  </button>
                </>
              )}
              {onDeleteData && (
                <button
                  type="button"
                  onClick={onDeleteData}
                  className="btn-danger-outline btn-sm whitespace-nowrap"
                >
                  <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                  {t.matrix.deleteData}
                </button>
              )}
            </div>
          </div>

          {/* Information Overload reduction readout */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-canvas px-3.5 py-2 text-xs text-secondary">
            <span className="tabular font-mono text-ink">
              {t.matrix.overloadReadout(
                totalWords.toLocaleString(lang === "id" ? "id-ID" : "en-US"),
                totalQuotes,
                savedMinutes,
              )}
            </span>
            <span className="font-mono text-[11px] text-pine">
              {t.matrix.auditHint}
            </span>
          </div>

          {/* Filter Toolbar */}
          <div className="mt-3.5 flex flex-col gap-3 border-t border-hairline pt-3.5 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 md:max-w-md">
              <label htmlFor="matrix-search" className="sr-only">
                {t.matrix.searchLabel}
              </label>
              <Search
                size={15}
                strokeWidth={1.5}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                id="matrix-search"
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t.matrix.searchPlaceholder}
                className="input-field pl-9 pr-9"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink"
                  aria-label={t.matrix.clearSearch}
                >
                  <X size={15} strokeWidth={1.5} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-lg border border-action-border bg-white p-0.5 shadow-btn"
                role="group"
                aria-label={t.matrix.confidenceFilterAria}
              >
                {(
                  [
                    [0, t.matrix.all],
                    [0.5, "≥50%"],
                    [0.75, "≥75%"],
                  ] as const
                ).map(([threshold, label]) => (
                  <button
                    key={threshold}
                    type="button"
                    onClick={() => setMinConfidence(threshold)}
                    aria-pressed={minConfidence === threshold}
                    className={`min-h-[32px] cursor-pointer rounded-md px-2.5 font-mono text-xs font-medium transition-colors duration-150 ease-archival ${
                      minConfidence === threshold
                        ? "bg-pine text-white"
                        : "text-pine-ink hover:bg-pine-soft/70"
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
                className="btn-secondary btn-sm min-w-[82px]"
              >
                {compact ? t.matrix.comfort : t.matrix.compact}
              </button>
            </div>
          </div>

          {papers.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t.matrix.paperFilterAria}>
              <button
                type="button"
                onClick={() => setPaperFilter("all")}
                aria-pressed={paperFilter === "all"}
                className={`min-h-[32px] cursor-pointer rounded-lg border px-3 text-xs font-medium transition-colors duration-150 ease-archival ${
                  paperFilter === "all"
                    ? "border-pine-hover bg-pine text-white shadow-btn-primary"
                    : "border-action-border bg-white text-pine-ink shadow-btn hover:border-action-border-hover hover:bg-pine-soft"
                }`}
              >
                {t.matrix.allPapers(papers.length)}
              </button>
              {papers.map((paper, index) => (
                <button
                  key={`${paper.filename}-${index}`}
                  type="button"
                  onClick={() => setPaperFilter(index)}
                  aria-pressed={paperFilter === index}
                  className={`min-h-[32px] max-w-[240px] cursor-pointer truncate rounded-lg border px-3 text-xs font-medium transition-colors duration-150 ease-archival ${
                    paperFilter === index
                      ? "border-pine-hover bg-pine text-white shadow-btn-primary"
                      : "border-action-border bg-white text-pine-ink shadow-btn hover:border-action-border-hover hover:bg-pine-soft"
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
              <tr className="border-b border-hairline bg-raised text-ink">
                <th
                  scope="col"
                  className="sticky left-0 z-30 w-[56px] min-w-[56px] border-r border-hairline bg-raised px-3 py-3 text-center font-mono text-xs font-medium text-secondary"
                >
                  {t.matrix.colNo}
                </th>
                <th
                  scope="col"
                  className="sticky left-[56px] z-30 w-[280px] min-w-[280px] border-r border-hairline bg-raised px-4 py-3 text-xs font-medium text-secondary shadow-sticky-r"
                >
                  {t.matrix.colPaper}
                </th>
                <th
                  scope="col"
                  className="w-[84px] min-w-[84px] border-r border-hairline px-3 py-3 text-xs font-medium text-secondary"
                >
                  {t.matrix.colLang}
                </th>
                {ROLES.map((role) => (
                  <th
                    key={role.key}
                    scope="col"
                    className="min-w-[250px] border-r border-hairline px-4 py-3 align-top"
                  >
                    <span className="block text-xs font-semibold text-ink">{roleLabel(role.key)}</span>
                    <span className="mt-0.5 block font-mono text-[11px] font-normal text-muted">
                      {role.key}
                    </span>
                  </th>
                ))}
                <th
                  scope="col"
                  className="w-[120px] min-w-[120px] px-3.5 py-3 text-xs font-medium text-secondary"
                >
                  {t.matrix.colAnchors}
                </th>
              </tr>
            </thead>
            <tbody>
              {preparedEntries.map(({ paper, originalIndex, anchors, roles }) => (
                <tr
                  key={`${paper.filename}-${originalIndex}`}
                  className="content-auto border-b border-hairline bg-surface last:border-b-0"
                >
                  <td className="tabular sticky left-0 z-20 w-[56px] min-w-[56px] border-r border-hairline bg-surface px-3 py-4 text-center align-top font-mono text-xs font-medium text-pine">
                    {originalIndex + 1}
                  </td>
                  <th
                    scope="row"
                    className="sticky left-[56px] z-20 w-[280px] min-w-[280px] border-r border-hairline bg-surface px-4 py-4 align-top font-normal shadow-sticky-r"
                  >
                    <PaperHeader paper={paper} />
                    {paper.warnings?.map((warning) => (
                      <p
                        key={warning}
                        className="mt-2.5 rounded-lg border border-caution/25 bg-caution-soft px-2.5 py-1.5 text-xs leading-relaxed text-caution"
                      >
                        {warning}
                      </p>
                    ))}
                  </th>
                  <td className="w-[84px] min-w-[84px] border-r border-hairline px-3 py-4 align-top">
                    <LanguageBadge language={paper.language} />
                  </td>
                  {ROLES.map((role) => {
                    const { rawCount, cells } = roles[role.key];
                    return (
                      <td
                        key={role.key}
                        className="min-w-[250px] border-r border-hairline px-3.5 py-3.5 align-top last:border-r-0"
                      >
                        <div className="space-y-2.5">
                          {cells.length ? (
                            cells.map((cell, index) => (
                              <EvidenceCard
                                key={`${cell.page}-${index}-${cell.text.slice(0, 24)}`}
                                paper={paper}
                                cell={cell}
                                role={role.key}
                                compact={compact}
                                query={normalizedQuery}
                                onInspect={setAuditTarget}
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
                    <span className="tabular font-mono text-xs font-medium leading-relaxed text-pine">
                      {anchors}
                    </span>
                  </td>
                </tr>
              ))}
              {!preparedEntries.length && (
                <tr>
                  <td colSpan={9} className="px-6 py-10 text-center text-sm text-secondary">
                    {t.matrix.noMatchFor} <strong>“{searchQuery}”</strong>.{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setMinConfidence(0);
                        setPaperFilter("all");
                      }}
                      className="ml-1 font-medium text-pine underline underline-offset-2"
                    >
                      {t.common.reset}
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
              className="content-auto rounded-xl border border-hairline bg-surface p-4 shadow-card"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="tabular rounded-md bg-raised px-2 py-0.5 font-mono text-xs font-medium text-secondary">
                  #{originalIndex + 1}
                </span>
                <LanguageBadge language={paper.language} />
              </div>
              <h3 className="mt-2.5 overflow-wrap-anywhere font-display text-lg font-medium leading-snug text-ink">
                {paper.title || paper.filename}
              </h3>
              <p className="mt-1 overflow-wrap-anywhere text-xs text-secondary">
                {paper.authors || t.common.unknownAuthor} ({paper.year || "—"})
              </p>
              {paper.doi ? (
                <p className="mt-0.5 overflow-wrap-anywhere font-mono text-[11px] text-pine">
                  DOI: {paper.doi}
                </p>
              ) : null}
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <PaperMeta paper={paper} />
                <span className="folio-tag">{anchors}</span>
              </div>
              <CopyApaButton paper={paper} />
              <div className="mt-4 space-y-4">
                {ROLES.map((role) => {
                  const { rawCount, cells } = roles[role.key];
                  return (
                    <div key={role.key}>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <h4 className="font-mono text-xs font-medium text-secondary">
                          {roleLabel(role.key)}
                        </h4>
                        <span className="tabular font-mono text-xs text-muted">
                          {cells.length}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {cells.length ? (
                          cells.map((cell, cellIndex) => (
                            <EvidenceCard
                              key={`${role.key}-${cell.page}-${cellIndex}`}
                              paper={paper}
                              cell={cell}
                              role={role.key}
                              compact={compact}
                              query={normalizedQuery}
                              onInspect={setAuditTarget}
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
            <div className="rounded-xl border border-hairline bg-surface p-6 text-center text-sm text-secondary">
              {t.matrix.noMatches}{" "}
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setMinConfidence(0);
                  setPaperFilter("all");
                }}
                className="font-medium text-pine underline underline-offset-2"
              >
                {t.common.reset}
              </button>
            </div>
          )}
        </div>

        {/* Compact legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline bg-raised/70 px-4 py-3 sm:px-5">
          <span className="font-mono text-xs text-secondary">
            {t.matrix.legendAnchor}
          </span>
          <div className="tabular flex flex-wrap items-center gap-3 font-mono text-xs text-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-positive" aria-hidden="true" /> {t.matrix.legendHigh}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-caution" aria-hidden="true" /> {t.matrix.legendMid}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-muted" aria-hidden="true" /> {t.matrix.legendLow}
            </span>
          </div>
        </div>
      </div>

      <AuditDrawer target={auditTarget} onClose={() => setAuditTarget(null)} />
    </section>
  );
});

export default MatrixTable;
