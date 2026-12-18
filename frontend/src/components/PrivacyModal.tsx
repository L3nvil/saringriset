import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Trash2, X } from "lucide-react";
import { ApiError, deleteMyData } from "../lib/api";
import { useModalFocusTrap } from "./useModalFocusTrap";

interface Props {
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
}

type Phase = "idle" | "confirm" | "deleting" | "done" | "error";

export default function PrivacyModal({ open, onClose, onDeleted }: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setPhase("idle");
    setMessage("");
  }, [open]);

  useModalFocusTrap({
    open,
    containerRef: dialogRef,
    onClose,
    disableEscape: phase === "deleting",
  });

  if (!open) return null;

  async function removeEverything() {
    setPhase("deleting");
    setMessage("");
    try {
      const result = await deleteMyData();
      setPhase("done");
      setMessage(`${result.jobs_deleted} job(s) and ${result.usage_logs_deleted} log(s) permanently deleted.`);
      onDeleted();
    } catch (caught) {
      setPhase("error");
      setMessage(caught instanceof ApiError ? caught.message : "Deletion failed. Please try again.");
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-title"
    >
      <div
        className="animate-backdrop-in absolute inset-0 bg-ink/50 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={() => {
          if (phase !== "deleting") onClose();
        }}
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-modal-in relative z-10 max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-hairline bg-surface shadow-modal focus:outline-none sm:max-h-[calc(100dvh-3rem)] sm:rounded-2xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-hairline bg-surface/95 px-5 py-4 backdrop-blur-sm">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 id="privacy-title" className="font-display text-xl font-medium text-ink">
              Privacy &amp; Data
            </h2>
            <span className="rounded-md bg-pine-soft px-2 py-0.5 font-mono text-xs font-medium text-pine">
              UU PDP No. 27/2022
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors duration-150 ease-archival hover:bg-raised hover:text-ink disabled:opacity-40"
            aria-label="Close"
            disabled={phase === "deleting"}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap gap-2">
            {["Zero External LLM", "Raw PDF Auto-Delete", "24h Auto-Purge", "Optional Account"].map((badge) => (
              <span
                key={badge}
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-canvas px-2.5 py-1 font-mono text-xs text-ink"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-positive" aria-hidden="true" />
                {badge}
              </span>
            ))}
          </div>

          <div className="grid gap-4 border-y border-hairline py-4 sm:grid-cols-2">
            <div>
              <h3 className="field-label font-mono uppercase tracking-wider">Stored (24h anonymous)</h3>
              <ul className="space-y-1.5 text-xs text-secondary">
                <li>Matrix JSON (24h TTL unless saved to account)</li>
                <li>Random browser session ID</li>
                <li>Optional account identifier + scrypt hash</li>
              </ul>
            </div>
            <div>
              <h3 className="field-label font-mono uppercase tracking-wider">Never Collected</h3>
              <ul className="space-y-1.5 text-xs text-secondary">
                <li>Raw PDF bytes (purged right after parse)</li>
                <li>NIK, phone number, or required PII</li>
                <li>Payment cards or third-party ad trackers</li>
              </ul>
            </div>
          </div>

          <div className="rounded-xl border border-caution/25 bg-caution-soft p-4" aria-live="polite">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h3 className="text-sm font-semibold text-ink">Delete All Session Data</h3>
                <p className="mt-0.5 text-xs text-secondary">
                  Permanent · free quota is not reset.
                </p>
              </div>
              {phase === "idle" || phase === "error" || phase === "deleting" ? (
                <button
                  type="button"
                  onClick={() => setPhase("confirm")}
                  className="btn-danger btn-sm shrink-0"
                  disabled={phase === "deleting"}
                >
                  <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                  {phase === "deleting" ? "Deleting…" : "Delete Data"}
                </button>
              ) : null}
            </div>

            {phase === "done" && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-positive/25 bg-surface px-3 py-2 text-xs font-medium text-ink">
                <CheckCircle2 size={16} strokeWidth={1.75} className="shrink-0 text-positive" aria-hidden="true" />
                <span>{message}</span>
              </div>
            )}

            {phase === "confirm" && (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <button type="button" onClick={removeEverything} className="btn-danger btn-sm flex-1" autoFocus>
                  Yes, Delete Permanently
                </button>
                <button type="button" onClick={() => setPhase("idle")} className="btn-secondary btn-sm flex-1">
                  Cancel
                </button>
              </div>
            )}

            {phase === "error" && (
              <p role="alert" className="mt-2.5 text-xs font-medium text-danger">
                {message}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
