import { useEffect, useRef, useState } from "react";
import { Check, Copy, ShieldCheck, X } from "lucide-react";
import { ROLES, type MatrixCell, type MatrixPaper, type RoleKey } from "../lib/api";
import { useLanguage } from "../lib/i18n";
import { useModalFocusTrap } from "./useModalFocusTrap";

export interface AuditTarget {
  paper: MatrixPaper;
  role: RoleKey;
  cell: MatrixCell;
}

interface Props {
  target: AuditTarget | null;
  onClose: () => void;
}

export default function AuditDrawer({ target, onClose }: Props) {
  const { t, roleShort, pageTag } = useLanguage();
  const [copied, setCopied] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCopied(false);
  }, [target]);

  useModalFocusTrap({
    open: Boolean(target),
    containerRef: drawerRef,
    onClose,
  });

  if (!target) return null;

  const { paper, role, cell } = target;
  const pageHash =
    paper.page_hashes && cell.page >= 1 && cell.page <= paper.page_hashes.length
      ? paper.page_hashes[cell.page - 1]
      : null;

  const scores = ROLES.map((item) => {
    const raw = cell.all_scores?.[item.key];
    const value = typeof raw === "number" ? raw : item.key === role ? cell.confidence : 0;
    return { ...item, value };
  }).sort((a, b) => b.value - a.value);

  async function copyQuote() {
    try {
      await navigator.clipboard.writeText(`“${cell.text}” ${pageTag(cell.page)}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="audit-drawer-title"
    >
      <div
        className="animate-backdrop-in absolute inset-0 bg-ink/45 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={onClose}
      />
      <aside
        ref={drawerRef}
        tabIndex={-1}
        className="animate-modal-in relative z-10 flex h-full w-full max-w-lg flex-col border-l border-hairline bg-surface shadow-modal focus:outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-hairline px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} strokeWidth={1.6} className="text-pine" aria-hidden="true" />
            <h2 id="audit-drawer-title" className="font-display text-xl font-medium text-ink">
              {t.audit.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors duration-150 ease-archival hover:bg-raised hover:text-ink"
            aria-label={t.audit.closeAria}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Source metadata */}
          <div className="rounded-lg border border-hairline bg-canvas p-3.5">
            <p className="font-display text-sm font-medium leading-snug text-ink">
              {paper.title || paper.filename}
            </p>
            <p className="mt-1 text-xs text-secondary">
              {paper.authors || t.common.unknownAuthor} ({paper.year || "—"})
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-secondary">
              <span className="folio-tag">{pageTag(cell.page)}</span>
              <span className="rounded-md bg-raised px-2 py-0.5 text-ink">
                {roleShort(role)}
              </span>
              {paper.engine ? (
                <span className="rounded-md bg-raised px-2 py-0.5 text-secondary">
                  {paper.engine}
                </span>
              ) : null}
            </div>
          </div>

          {/* Verbatim quote */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-secondary">{t.audit.verbatimSentence}</h3>
              <button type="button" onClick={copyQuote} className="btn-secondary btn-sm min-w-[116px] whitespace-nowrap">
                {copied ? <Check size={14} className="text-positive" /> : <Copy size={14} />}
                {copied ? t.audit.copied : t.audit.copyQuote}
              </button>
            </div>
            <blockquote className="rounded-lg border border-hairline bg-canvas p-4 text-sm leading-relaxed text-ink">
              “{cell.text}”
            </blockquote>
          </div>

          {/* 5-role probability distribution */}
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-medium text-secondary">
                {t.audit.probHeading}
              </h3>
              <span className="font-mono text-[11px] text-muted">{t.audit.softmaxNote}</span>
            </div>
            <div className="space-y-2.5 rounded-lg border border-hairline bg-canvas p-3.5">
              {scores.map((item) => {
                const isSelected = item.key === role;
                const pct = Math.round(item.value * 1000) / 10;
                return (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={isSelected ? "font-medium text-ink" : "text-secondary"}>
                        {roleShort(item.key)}
                        {isSelected ? ` · ${t.audit.assigned}` : ""}
                      </span>
                      <span className="tabular font-mono text-xs text-ink">{pct.toFixed(1)}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised">
                      <div
                        className={`h-full w-full origin-left rounded-full ${
                          isSelected ? "bg-pine" : "bg-muted/40"
                        }`}
                        style={{ transform: `scaleX(${Math.max(0.01, Math.min(1, item.value))})` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Cryptographic audit trail */}
          <div>
            <h3 className="mb-2 text-xs font-medium text-secondary">{t.audit.auditTrail}</h3>
            <dl className="divide-y divide-hairline rounded-lg border border-hairline bg-canvas text-xs">
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <dt className="text-secondary">{t.audit.substringGate}</dt>
                <dd className="font-mono text-positive">{t.audit.verifiedVerbatim(cell.page)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <dt className="text-secondary">{t.audit.pageHash}</dt>
                <dd className="font-mono text-ink">{pageHash || "—"}</dd>
              </div>
              {paper.source_sha256 ? (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <dt className="text-secondary">{t.audit.pdfSha}</dt>
                  <dd className="font-mono text-muted">{paper.source_sha256.slice(0, 16)}…</dd>
                </div>
              ) : null}
              {typeof cell.sentence_index === "number" ? (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <dt className="text-secondary">{t.audit.sentenceIndex}</dt>
                  <dd className="tabular font-mono text-ink">#{cell.sentence_index + 1}</dd>
                </div>
              ) : null}
            </dl>
          </div>

          {/* Ethical AI & limitations disclosure (LO 6) */}
          <div className="rounded-lg border border-caution/25 bg-caution-soft p-3.5 text-xs leading-relaxed text-ink">
            <p className="font-medium text-caution">{t.audit.ethicsTitle}</p>
            <p className="mt-1 text-secondary">
              {t.audit.ethicsBody(cell.page)}
            </p>
          </div>
        </div>
      </aside>
    </div>
  );
}
