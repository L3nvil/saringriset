import { useEffect, useRef, useState } from "react";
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
      setMessage(`${result.jobs_deleted} job & ${result.usage_logs_deleted} log dihapus permanen.`);
      onDeleted();
    } catch (caught) {
      setPhase("error");
      setMessage(caught instanceof ApiError ? caught.message : "Penghapusan gagal. Coba lagi.");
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
        className="animate-backdrop-in absolute inset-0 bg-pine-950/70 backdrop-blur-sm"
        aria-hidden="true"
        onClick={() => {
          if (phase !== "deleting") onClose();
        }}
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-modal-in relative z-10 max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-pine-900/15 bg-paper shadow-lift focus:outline-none sm:max-h-[calc(100dvh-3rem)] sm:rounded-3xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-pine-900/15 bg-paper/95 px-5 py-4 backdrop-blur">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="privacy-title" className="font-display text-xl font-bold text-pine-950">
              Privasi &amp; Data
            </h2>
            <span className="pill bg-pine-50 text-pine-900">UU PDP No. 27/2022</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-pine-900/70 transition-colors hover:bg-pine-900/10 hover:text-pine-950 disabled:opacity-40"
            aria-label="Close"
            disabled={phase === "deleting"}
          >
            <svg viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor" aria-hidden="true">
              <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
            </svg>
          </button>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap gap-2">
            {["Zero External LLM", "Raw PDF Auto-Delete", "24h Auto-Purge", "No Account / PII"].map((badge) => (
              <span key={badge} className="pill bg-pine-50 font-bold text-pine-900">
                <span className="h-1.5 w-1.5 rounded-full bg-pine-600" aria-hidden="true" />
                {badge}
              </span>
            ))}
          </div>

          <div className="grid gap-4 border-y border-pine-900/10 py-4 sm:grid-cols-2">
            <div>
              <h3 className="label">Stored (24h max)</h3>
              <ul className="space-y-1.5 text-xs font-medium text-pine-900/85">
                <li>Matrix JSON (auto-delete 24h)</li>
                <li>Random browser session ID</li>
                <li>Anonymized usage counters</li>
              </ul>
            </div>
            <div>
              <h3 className="label">Never Collected</h3>
              <ul className="space-y-1.5 text-xs font-medium text-pine-900/85">
                <li>Raw PDF bytes (purged on parse)</li>
                <li>Name, email, NIK, phone</li>
                <li>Payment cards or ad trackers</li>
              </ul>
            </div>
          </div>

          <div className="rounded-2xl border border-amber-600/30 bg-amber-50 p-4" aria-live="polite">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h3 className="text-sm font-extrabold text-amber-950">Hapus Semua Data Sesi</h3>
                <p className="mt-0.5 text-xs text-amber-950/80">
                  Permanen · kuota gratis tidak direset.
                </p>
              </div>
              {phase === "idle" || phase === "error" || phase === "deleting" ? (
                <button
                  type="button"
                  onClick={() => setPhase("confirm")}
                  className="btn-danger btn-sm shrink-0"
                  disabled={phase === "deleting"}
                >
                  {phase === "deleting" ? "Deleting…" : "Hapus Data"}
                </button>
              ) : null}
            </div>

            {phase === "done" && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-pine-700/15 bg-white px-3 py-2.5 text-xs font-semibold text-pine-950">
                <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-pine-700" fill="currentColor" aria-hidden="true">
                  <path d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm3.7 6.2a.9.9 0 0 0-1.4-1.1L9.8 9.7 7.8 7.7a.9.9 0 0 0-1.3 1.3l2.7 2.7a.9.9 0 0 0 1.3 0l3.2-3.5Z" />
                </svg>
                <span>{message}</span>
              </div>
            )}

            {phase === "confirm" && (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <button type="button" onClick={removeEverything} className="btn-danger btn-sm flex-1" autoFocus>
                  Ya, Hapus Permanen
                </button>
                <button type="button" onClick={() => setPhase("idle")} className="btn-ghost btn-sm flex-1">
                  Batal
                </button>
              </div>
            )}

            {phase === "error" && (
              <p role="alert" className="mt-2.5 text-xs font-semibold text-red-900">
                {message}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
