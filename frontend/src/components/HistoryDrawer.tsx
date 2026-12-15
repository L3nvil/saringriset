import { useEffect, useRef, useState } from "react";
import { Download, FolderOpen, LogOut, Trash2, UserX, X } from "lucide-react";
import {
  ApiError,
  authDeleteAccount,
  deleteJob,
  exportMatrix,
  formatDate,
  getJob,
  listJobs,
  setUserToken,
  type AnalyzeResponse,
  type ExportFormat,
  type SavedJobSummary,
  type UserAccount,
} from "../lib/api";
import { useModalFocusTrap } from "./useModalFocusTrap";

interface Props {
  open: boolean;
  onClose: () => void;
  user: UserAccount | null;
  onOpenJob: (result: AnalyzeResponse) => void;
  onSignedOut: () => void;
  onAccountDeleted: () => void;
  onToast: (message: string) => void;
}

export default function HistoryDrawer({
  open,
  onClose,
  user,
  onOpenJob,
  onSignedOut,
  onAccountDeleted,
  onToast,
}: Props) {
  const [jobs, setJobs] = useState<SavedJobSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap({
    open,
    containerRef: drawerRef,
    onClose,
    disableEscape: deletingAccount,
  });

  useEffect(() => {
    if (!open) return;
    setError("");
    setConfirmDeleteAccount(false);
    setLoading(true);
    listJobs()
      .then((res) => setJobs(res.jobs))
      .catch((caught) => setError(caught instanceof ApiError ? caught.message : "Failed to load history."))
      .finally(() => setLoading(false));
  }, [open, user]);

  if (!open) return null;

  async function handleOpen(jobId: string) {
    setOpeningId(jobId);
    setError("");
    try {
      const detail = await getJob(jobId);
      onOpenJob(detail.result);
      onClose();
      onToast("Loaded saved matrix");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Failed to load matrix.");
    } finally {
      setOpeningId(null);
    }
  }

  async function handleDeleteJob(jobId: string) {
    try {
      await deleteJob(jobId);
      setJobs((current) => current.filter((item) => item.id !== jobId));
      onToast("Matrix deleted");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Failed to delete matrix.");
    }
  }

  async function handleQuickExport(jobId: string, fmt: ExportFormat) {
    try {
      await exportMatrix(fmt, [], jobId);
      onToast(`Downloaded .${fmt}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Export failed.");
    }
  }

  function handleSignOut() {
    setUserToken(null);
    onSignedOut();
    onClose();
  }

  async function handleDeleteAccount() {
    setDeletingAccount(true);
    setError("");
    try {
      await authDeleteAccount();
      setUserToken(null);
      onAccountDeleted();
      onClose();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Account deletion failed.");
    } finally {
      setDeletingAccount(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-drawer-title"
    >
      <div
        className="animate-backdrop-in absolute inset-0 bg-ink/45 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={() => {
          if (!deletingAccount) onClose();
        }}
      />
      <aside
        ref={drawerRef}
        tabIndex={-1}
        className="animate-modal-in relative z-10 flex h-full w-full max-w-md flex-col border-l border-hairline bg-surface shadow-modal focus:outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-hairline px-5 py-4">
          <div className="min-w-0">
            <h2 id="history-drawer-title" className="font-display text-xl font-medium text-ink">
              My Matrices
            </h2>
            {user ? (
              <p className="truncate font-mono text-xs text-muted">{user.identifier}</p>
            ) : (
              <p className="font-mono text-xs text-muted">Current browser session (24h TTL)</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={deletingAccount}
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors duration-150 ease-archival hover:bg-raised hover:text-ink"
            aria-label="Close history"
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {error && (
            <p role="alert" className="rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
              {error}
            </p>
          )}

          {loading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-xl border border-hairline bg-canvas p-4">
                  <div className="skeleton h-4 w-3/4" />
                  <div className="skeleton mt-2 h-3 w-1/2" />
                </div>
              ))}
            </div>
          ) : jobs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-hairline-strong bg-canvas p-6 text-center text-xs text-secondary">
              No saved matrices yet. Upload PDFs or run a Sample PDF to save one here.
            </div>
          ) : (
            <ul className="space-y-3">
              {jobs.map((job) => (
                <li key={job.id} className="rounded-xl border border-hairline bg-canvas p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">
                        {job.title_preview || `Matrix #${job.id.slice(0, 8)}`}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-muted tabular">
                        {job.paper_count} PDF · {formatDate(job.created_at)}
                        {job.model_used ? ` · ${job.model_used}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteJob(job.id)}
                      className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-danger-soft hover:text-danger"
                      aria-label={`Delete matrix ${job.id.slice(0, 8)}`}
                      title="Delete matrix"
                    >
                      <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleOpen(job.id)}
                      disabled={openingId === job.id}
                      className="btn-primary min-h-[32px] px-2.5 text-xs"
                    >
                      <FolderOpen size={13} strokeWidth={1.75} aria-hidden="true" />
                      {openingId === job.id ? "Opening…" : "Open"}
                    </button>
                    {(["xlsx", "docx", "bib", "ris"] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => void handleQuickExport(job.id, fmt)}
                        className="btn-secondary min-h-[32px] gap-1 px-2 font-mono text-[11px]"
                      >
                        <Download size={11} strokeWidth={1.6} aria-hidden="true" />.{fmt}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {user && (
          <div className="border-t border-hairline bg-canvas p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={handleSignOut} className="btn-secondary btn-sm">
                <LogOut size={14} strokeWidth={1.6} aria-hidden="true" />
                Sign out
              </button>
              {!confirmDeleteAccount ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAccount(true)}
                  className="btn-secondary btn-sm border-danger/30 text-danger hover:bg-danger-soft"
                >
                  <UserX size={14} strokeWidth={1.6} aria-hidden="true" />
                  Delete account
                </button>
              ) : null}
            </div>

            {confirmDeleteAccount && (
              <div className="rounded-lg border border-danger/25 bg-danger-soft p-3 text-xs">
                <p className="font-medium text-danger">
                  Permanently delete account and all saved matrices (UU PDP)?
                </p>
                <div className="mt-2.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDeleteAccount()}
                    disabled={deletingAccount}
                    className="btn-danger btn-sm flex-1"
                  >
                    {deletingAccount ? "Deleting…" : "Yes, delete all"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAccount(false)}
                    disabled={deletingAccount}
                    className="btn-secondary btn-sm flex-1"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
