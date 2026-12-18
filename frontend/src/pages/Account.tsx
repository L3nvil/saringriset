import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Download,
  FolderClock,
  FolderOpen,
  LogIn,
  LogOut,
  Menu,
  Search,
  Trash2,
  User,
  UserX,
  X,
} from "lucide-react";
import BrandMark from "../components/BrandMark";
import PrivacyModal from "../components/PrivacyModal";
import {
  ApiError,
  authDeleteAccount,
  authMe,
  deleteJob,
  deleteMyData,
  exportMatrix,
  formatDate,
  getCredits,
  getModels,
  getPublicConfig,
  getSessionId,
  getUserToken,
  listJobs,
  setUserToken,
  type Balance,
  type ExportFormat,
  type ModelOption,
  type PublicConfig,
  type SavedJobSummary,
  type UserAccount,
} from "../lib/api";
import {
  getPreferredExport,
  getPreferredModel,
  setPreferredExport,
  setPreferredModel,
} from "../lib/preferences";

const FALLBACK_MODELS: ModelOption[] = [
  {
    id: "auto",
    label: "Auto (Best Available)",
    algorithm: "Tiered router",
    dataset: "PubMed 20k + ID Cues",
    accuracy: 88.56,
    macro_f1: 83.56,
    languages: ["en", "id"],
    available: true,
    is_default: true,
    description: "Selects the highest-accuracy loaded model automatically.",
  },
  {
    id: "pubmed-svm",
    label: "TF-IDF + LinearSVM (PubMed 20k)",
    algorithm: "LinearSVC + positional features",
    dataset: "PubMed 20k RCT",
    accuracy: 88.56,
    macro_f1: 83.56,
    languages: ["en", "id"],
    available: true,
    is_default: false,
    description: "Fast CPU linear classifier benchmarked at 88.56%.",
  },
  {
    id: "csabstruct-svm",
    label: "TF-IDF + LinearSVM (CSAbstruct)",
    algorithm: "LinearSVC + positional features",
    dataset: "CSAbstruct (CS / IEEE)",
    accuracy: 77.98,
    macro_f1: 76.44,
    languages: ["en", "id"],
    available: true,
    is_default: false,
    description: "Tuned on computer science & engineering abstracts.",
  },
  {
    id: "tfidf-rf",
    label: "TF-IDF + RandomForest",
    algorithm: "RandomForestClassifier",
    dataset: "PubMed 20k RCT",
    accuracy: 87.1,
    macro_f1: 82.56,
    languages: ["en", "id"],
    available: true,
    is_default: false,
    description: "Tree-ensemble baseline for algorithm comparison.",
  },
  {
    id: "heuristic",
    label: "Rule + Section Heuristic (EN/ID)",
    algorithm: "Weighted cues + IMRaD headers",
    dataset: "Rule-based",
    accuracy: null,
    macro_f1: null,
    languages: ["en", "id"],
    available: true,
    is_default: false,
    description: "Transparent lexical & IMRaD section rules for EN & ID.",
  },
];

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "GS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function Account() {
  const navigate = useNavigate();

  const [user, setUser] = useState<UserAccount | null>(null);
  const [jobs, setJobs] = useState<SavedJobSummary[]>([]);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [models, setModels] = useState<ModelOption[]>(FALLBACK_MODELS);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [preferredModel, setPreferredModelState] = useState<string>(() => getPreferredModel());
  const [preferredExport, setPreferredExportState] = useState<ExportFormat>(() => getPreferredExport());
  const [prefSavedNote, setPrefSavedNote] = useState("");

  const [confirmDeleteSession, setConfirmDeleteSession] = useState(false);
  const [deletingSession, setDeletingSession] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2800);
  }, []);

  useEffect(() => {
    const prev = document.title;
    document.title = "Account & Profile — SaringRiset AI";
    return () => {
      document.title = prev;
    };
  }, []);

  const loadAccountData = useCallback(async () => {
    const token = getUserToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      navigate("/login?redirect=/account&reason=auth_required", { replace: true });
      return;
    }

    setLoading(true);
    setError("");

    const [meRes, jobsRes, creditsRes, configRes, modelsRes] = await Promise.allSettled([
      authMe(),
      listJobs(),
      getCredits(),
      getPublicConfig(),
      getModels(),
    ]);

    if (meRes.status !== "fulfilled" || !meRes.value) {
      setUserToken(null);
      setUser(null);
      setLoading(false);
      navigate("/login?redirect=/account&reason=auth_required", { replace: true });
      return;
    }

    setUser(meRes.value.user);

    if (jobsRes.status === "fulfilled") {
      setJobs(jobsRes.value.jobs);
    } else {
      setJobs([]);
    }

    if (creditsRes.status === "fulfilled") setBalance(creditsRes.value.balance);
    if (configRes.status === "fulfilled") setConfig(configRes.value);
    if (modelsRes.status === "fulfilled" && modelsRes.value.models?.length) {
      setModels(modelsRes.value.models);
    }

    setLoading(false);
  }, [navigate]);

  useEffect(() => {
    void loadAccountData();
  }, [loadAccountData]);

  const availableModels = useMemo(() => models.filter((m) => m.available), [models]);

  const totalExtractedPapers = useMemo(
    () => jobs.reduce((sum, item) => sum + (item.paper_count || 0), 0),
    [jobs],
  );

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter(
      (job) =>
        (job.title_preview || "").toLowerCase().includes(q) ||
        job.id.toLowerCase().includes(q) ||
        (job.model_used || "").toLowerCase().includes(q),
    );
  }, [jobs, searchQuery]);

  function handleModelChange(nextModel: string) {
    setPreferredModelState(nextModel);
    setPreferredModel(nextModel);
    setPrefSavedNote("Preferences saved locally");
  }

  function handleExportChange(nextFormat: ExportFormat) {
    setPreferredExportState(nextFormat);
    setPreferredExport(nextFormat);
    setPrefSavedNote("Preferences saved locally");
  }

  async function handleDeleteJob(jobId: string) {
    setError("");
    try {
      await deleteJob(jobId);
      setJobs((current) => current.filter((item) => item.id !== jobId));
      showToast("Saved matrix deleted");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Failed to delete matrix.");
    }
  }

  async function handleQuickExport(jobId: string, format: ExportFormat) {
    setError("");
    try {
      await exportMatrix(format, [], jobId);
      showToast(`Downloaded .${format}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Export failed.");
    }
  }

  function handleSignOut() {
    setUserToken(null);
    setUser(null);
    navigate("/login?reason=signed_out", { replace: true });
  }

  async function handleDeleteSession() {
    setDeletingSession(true);
    setError("");
    try {
      await deleteMyData();
      setConfirmDeleteSession(false);
      showToast("Session data deleted");
      await loadAccountData();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Failed to delete session data.");
    } finally {
      setDeletingSession(false);
    }
  }

  async function handleDeleteAccount() {
    setDeletingAccount(true);
    setError("");
    try {
      await authDeleteAccount();
      setUserToken(null);
      setUser(null);
      setConfirmDeleteAccount(false);
      navigate("/login?reason=account_deleted", { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Account deletion failed.");
    } finally {
      setDeletingAccount(false);
    }
  }

  const sessionId = getSessionId();
  const displayName = user ? user.display_name : "Guest Research Session";
  const subtitle = user
    ? user.identifier
    : `Anonymous browser session · ${sessionId.slice(0, 8)}`;

  if (!getUserToken() || (!loading && !user)) {
    return null;
  }

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      {/* Quiet archival header matching Home & Manual */}
      <header className="sticky top-0 z-40 border-b border-hairline bg-canvas/95 backdrop-blur-sm">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <Link to="/" aria-label="SaringRiset AI" className="shrink-0">
            <BrandMark />
          </Link>

          <nav className="hidden items-center gap-6 text-sm text-secondary md:flex" aria-label="Main navigation">
            <Link to="/#upload" className="transition-colors duration-150 ease-archival hover:text-ink">
              Upload
            </Link>
            <Link to="/#benchmark" className="transition-colors duration-150 ease-archival hover:text-ink">
              Benchmark
            </Link>
            <Link to="/manual" className="transition-colors duration-150 ease-archival hover:text-ink">
              Manual
            </Link>
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="cursor-pointer transition-colors duration-150 ease-archival hover:text-ink"
            >
              Privacy
            </button>
            <Link to="/admin" className="transition-colors duration-150 ease-archival hover:text-ink">
              Admin
            </Link>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href="#matrices"
              className="btn-secondary btn-nav hidden sm:inline-flex"
              title="Open saved Literature Matrices"
            >
              <FolderClock size={14} strokeWidth={1.6} aria-hidden="true" />
              <span>My Matrices</span>
            </a>

            {loading ? (
              <span className="skeleton hidden h-9 w-[96px] md:inline-block" aria-hidden="true" />
            ) : user ? (
              <Link
                to="/account"
                aria-current="page"
                className="btn-secondary btn-nav hidden md:inline-flex"
                title="Open your researcher account"
              >
                <User size={14} strokeWidth={1.6} aria-hidden="true" />
                <span className="max-w-[116px] truncate">{user.display_name}</span>
              </Link>
            ) : (
              <Link to="/login" className="btn-secondary btn-nav hidden md:inline-flex">
                <User size={14} strokeWidth={1.6} aria-hidden="true" />
                Sign in
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="account-mobile-nav"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-hairline bg-surface text-ink md:hidden"
            >
              {mobileMenuOpen ? (
                <X size={18} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Menu size={18} strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="account-mobile-nav"
            aria-label="Mobile navigation"
            className="border-t border-hairline bg-surface px-4 pb-4 pt-2 md:hidden"
          >
            <div className="grid gap-1 text-sm">
              <Link
                to="/#upload"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                Upload PDF
              </Link>
              <Link
                to="/#benchmark"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                Benchmark
              </Link>
              <Link
                to="/manual"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                Instruction Manual
              </Link>
              <a
                href="#matrices"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                {user ? `My Matrices (${user.display_name})` : "My Matrices"}
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setPrivacyOpen(true);
                }}
                className="flex min-h-[44px] cursor-pointer items-center rounded-lg px-3 text-left font-medium text-ink hover:bg-raised"
              >
                Privacy &amp; Delete Data
              </button>
              {loading ? (
                <div className="px-3 py-2.5" aria-hidden="true">
                  <div className="skeleton h-4 w-28" />
                </div>
              ) : user ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleSignOut();
                  }}
                  className="flex min-h-[44px] cursor-pointer items-center rounded-lg px-3 text-left font-medium text-danger hover:bg-danger-soft"
                >
                  Sign out
                </button>
              ) : (
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-pine-ink hover:bg-raised"
                >
                  Sign in / Create account
                </Link>
              )}
              <Link
                to="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                Admin
              </Link>
            </div>
          </nav>
        )}
      </header>

      <main className="flex-1" aria-busy={loading}>
        {/* Editorial Profile Hero Band matching Home's calm layout */}
        <section className="border-b border-hairline bg-canvas">
          <div className="container-page max-w-5xl py-10 sm:py-12">
            <Link
              to="/"
              className="mb-5 inline-flex items-center gap-1.5 text-xs font-medium text-pine-ink transition-colors duration-150 ease-archival hover:text-pine-hover hover:underline"
            >
              <ArrowLeft size={13} strokeWidth={1.75} aria-hidden="true" />
              Back
            </Link>

            <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
              {loading ? (
                <div className="flex min-w-0 items-center gap-4" aria-hidden="true">
                  <span className="skeleton h-14 w-14 shrink-0 rounded-xl" />
                  <div className="min-w-0 space-y-2">
                    <div className="skeleton h-8 w-44 sm:h-9 sm:w-52" />
                    <div className="skeleton h-3.5 w-36" />
                  </div>
                </div>
              ) : (
                <div className="flex min-w-0 items-center gap-4">
                  <span
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-pine-soft font-display text-xl font-medium text-pine-ink"
                    aria-hidden="true"
                  >
                    {initialsFor(displayName)}
                  </span>
                  <div className="min-w-0">
                    <h1 className="truncate font-display text-3xl font-normal leading-[1.08] tracking-[-0.025em] text-ink sm:text-4xl">
                      {displayName}
                    </h1>
                    <p className="mt-1 truncate font-mono text-xs text-muted">{subtitle}</p>
                  </div>
                </div>
              )}

              {!loading && !user ? (
                <Link to="/login" className="btn-secondary btn-sm self-start sm:hidden">
                  <LogIn size={14} strokeWidth={1.6} aria-hidden="true" />
                  Sign in
                </Link>
              ) : null}
            </div>

            {/* 3-column hairline ledger matching Home */}
            <dl className="mt-8 grid grid-cols-1 divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-surface sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="p-5">
                <dt className="text-xs font-medium text-secondary">Saved matrices</dt>
                {loading ? (
                  <>
                    <dd className="mt-1.5">
                      <span className="skeleton block h-7 w-14" aria-hidden="true" />
                    </dd>
                    <div className="skeleton mt-2.5 h-3.5 w-28" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <dd className="tabular mt-1.5 font-display text-3xl font-normal leading-none text-ink">
                      {jobs.length}
                    </dd>
                    <p className="mt-2 text-xs text-muted">
                      {user ? "Synced to account" : "24h browser session"}
                    </p>
                  </>
                )}
              </div>

              <div className="p-5">
                <dt className="text-xs font-medium text-secondary">PDFs extracted</dt>
                {loading ? (
                  <>
                    <dd className="mt-1.5">
                      <span className="skeleton block h-7 w-14" aria-hidden="true" />
                    </dd>
                    <div className="skeleton mt-2.5 h-3.5 w-28" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <dd className="tabular mt-1.5 font-display text-3xl font-normal leading-none text-ink">
                      {totalExtractedPapers}
                    </dd>
                    <p className="mt-2 text-xs text-muted">Across saved batches</p>
                  </>
                )}
              </div>

              <div className="p-5">
                <dt className="text-xs font-medium text-secondary">Quota status</dt>
                {loading ? (
                  <>
                    <dd className="mt-1.5">
                      <span className="skeleton block h-7 w-20" aria-hidden="true" />
                    </dd>
                    <div className="skeleton mt-2.5 h-3.5 w-28" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <dd className="tabular mt-1.5 font-display text-3xl font-normal leading-none text-ink">
                      {balance?.total_remaining ?? config?.free_pdf_limit ?? 2} PDF
                    </dd>
                    <p className="mt-2 text-xs text-muted">
                      Free quota {balance?.free_remaining ?? config?.free_pdf_limit ?? 2}/
                      {balance?.free_limit ?? config?.free_pdf_limit ?? 2}
                      {(balance?.paid_credits ?? 0) > 0 ? ` · +${balance!.paid_credits} paid` : ""}
                    </p>
                  </>
                )}
              </div>
            </dl>
          </div>
        </section>

        {/* Main Profile & Matrices Content */}
        <div className="container-page max-w-5xl space-y-6 py-10">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 text-xs font-medium text-danger"
            >
              {error}
            </div>
          )}

          {!loading && !user && (
            <div className="surface-card flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
              <div>
                <p className="text-sm font-medium text-ink">
                  Viewing anonymous browser session
                </p>
                <p className="mt-1 text-xs leading-relaxed text-secondary">
                  Matrices created here expire automatically after 24 hours. Sign in or create a
                  free account to keep your history across devices.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Link to="/login?mode=register" className="btn-primary btn-sm">
                  Create account
                </Link>
                <Link to="/login" className="btn-secondary btn-sm">
                  Sign in
                </Link>
              </div>
            </div>
          )}

          {/* Identity + Workbench Preferences */}
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="surface-card min-w-0 p-6">
              <h2 className="text-base font-medium text-ink">Account identity</h2>
              <p className="mt-1 text-xs text-secondary">
                Minimal pseudonymous profile stored for your Literature Matrix workspace
              </p>
              <dl className="mt-5 divide-y divide-hairline border-t border-hairline text-xs">
                {loading ? (
                  <>
                    <div className="flex items-center justify-between gap-4 py-3">
                      <dt className="text-secondary">Display name</dt>
                      <dd className="skeleton h-3.5 w-32" aria-hidden="true" />
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3">
                      <dt className="skeleton h-3.5 w-16" aria-hidden="true" />
                      <dd className="skeleton h-3.5 w-28" aria-hidden="true" />
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3">
                      <dt className="text-secondary">Authentication</dt>
                      <dd className="skeleton h-5 w-28" aria-hidden="true" />
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3">
                      <dt className="text-secondary">Member since</dt>
                      <dd className="skeleton h-3.5 w-24" aria-hidden="true" />
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3">
                      <dt className="text-secondary">Last sign-in</dt>
                      <dd className="skeleton h-3.5 w-24" aria-hidden="true" />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-4 py-3">
                      <dt className="shrink-0 text-secondary">Display name</dt>
                      <dd className="min-w-0 truncate font-medium text-ink">{displayName}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3">
                      <dt className="shrink-0 text-secondary">
                        {user ? "Identifier" : "Session ID"}
                      </dt>
                      <dd className="min-w-0 truncate font-mono text-ink">
                        {user ? user.identifier : `${sessionId.slice(0, 12)}…`}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3">
                      <dt className="text-secondary">Authentication</dt>
                      <dd className="rounded-md bg-raised px-2 py-0.5 font-mono text-secondary">
                        {user ? "Registered · scrypt" : "Anonymous session"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3">
                      <dt className="text-secondary">Member since</dt>
                      <dd className="tabular text-ink">
                        {user ? formatDate(user.created_at) : "Current browser session"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3">
                      <dt className="text-secondary">Last sign-in</dt>
                      <dd className="tabular text-ink">
                        {user ? formatDate(user.last_login_at) : "Not signed in"}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
            </section>

            <section id="preferences" className="scroll-mt-20 surface-card min-w-0 p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-base font-medium text-ink">Workbench preferences</h2>
                  <p className="mt-1 text-xs text-secondary">
                    Defaults applied whenever you open the Upload Workbench
                  </p>
                </div>
                {prefSavedNote && (
                  <span className="shrink-0 whitespace-nowrap font-mono text-xs text-positive">
                    {prefSavedNote}
                  </span>
                )}
              </div>

              <div className="mt-5 space-y-5">
                <div>
                  <label htmlFor="pref-model" className="field-label">
                    Default classification model
                  </label>
                  <select
                    id="pref-model"
                    value={preferredModel}
                    onChange={(event) => handleModelChange(event.target.value)}
                    className="input-field h-10 min-h-0 w-full cursor-pointer border-action-border bg-white px-3 py-0 text-xs leading-10 text-ink shadow-btn"
                  >
                    {availableModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.label}
                        {model.accuracy ? ` · ${model.accuracy.toFixed(2)}%` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <p className="field-label">Preferred export format</p>
                  <div
                    className="inline-flex rounded-lg border border-action-border bg-white p-0.5 shadow-btn"
                    role="group"
                    aria-label="Preferred export format"
                  >
                    {(["xlsx", "docx", "bib", "ris"] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => handleExportChange(fmt)}
                        aria-pressed={preferredExport === fmt}
                        className={`min-h-[34px] cursor-pointer rounded-md px-3 font-mono text-xs font-medium transition-colors duration-150 ease-archival ${
                          preferredExport === fmt
                            ? "bg-pine text-white"
                            : "text-pine-ink hover:bg-pine-soft/60"
                        }`}
                      >
                        .{fmt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Saved Matrices ledger */}
          <section id="matrices" className="scroll-mt-20 surface-card overflow-hidden">
            <div className="flex flex-col justify-between gap-3 border-b border-hairline px-6 py-4 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-medium text-ink">Saved Matrices</h2>
                <p className="text-xs text-secondary">
                  Re-open any extracted batch in the matrix table or export directly
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search
                  size={15}
                  strokeWidth={1.5}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search matrices…"
                  className="input-field h-9 min-h-0 pl-9 text-xs"
                  aria-label="Search saved matrices"
                />
              </div>
            </div>

            {loading ? (
              <div className="space-y-3 p-6" aria-hidden="true">
                {[0, 1].map((idx) => (
                  <div
                    key={idx}
                    className="flex flex-col justify-between gap-4 rounded-lg border border-hairline bg-canvas p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="skeleton h-4 w-2/3" />
                      <div className="skeleton mt-2 h-3 w-1/3" />
                    </div>
                    <div className="hidden items-center gap-1.5 sm:flex">
                      <div className="skeleton h-9 w-20" />
                      <div className="skeleton h-9 w-14" />
                      <div className="skeleton h-9 w-14" />
                      <div className="skeleton h-9 w-9" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredJobs.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm text-secondary">
                  {jobs.length === 0
                    ? "No saved matrices yet. Upload academic PDFs or run a sample in the workbench."
                    : `No saved matrices matching “${searchQuery}”.`}
                </p>
                {jobs.length === 0 && (
                  <Link to="/#upload" className="btn-primary btn-sm mt-4">
                    Upload PDF
                  </Link>
                )}
              </div>
            ) : (
              <div className="divide-y divide-hairline">
                {filteredJobs.map((job) => (
                  <div
                    key={job.id}
                    className="flex flex-col justify-between gap-4 px-6 py-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">
                        {job.title_preview || `Matrix #${job.id.slice(0, 8)}`}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-xs text-muted tabular">
                        <span>{job.paper_count} PDF</span>
                        <span>·</span>
                        <span>{formatDate(job.created_at)}</span>
                        {job.model_used ? (
                          <span className="rounded-md bg-raised px-2 py-0.5 text-secondary">
                            {job.model_used}
                          </span>
                        ) : null}
                        {job.languages?.map((lang) => (
                          <span
                            key={lang}
                            className="rounded-md bg-raised px-1.5 py-0.5 uppercase text-secondary"
                          >
                            {lang}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => navigate(`/?job=${encodeURIComponent(job.id)}`)}
                        className="btn-primary btn-sm"
                      >
                        <FolderOpen size={14} strokeWidth={1.6} aria-hidden="true" />
                        Open
                      </button>
                      {(["xlsx", "docx", "bib", "ris"] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => void handleQuickExport(job.id, fmt)}
                          className="btn-micro min-h-[36px] px-2.5"
                          title={`Export .${fmt}`}
                        >
                          <Download size={12} strokeWidth={1.6} aria-hidden="true" />.{fmt}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => void handleDeleteJob(job.id)}
                        className="btn-danger-outline btn-sm px-2.5"
                        aria-label={`Delete matrix ${job.id.slice(0, 8)}`}
                        title="Delete saved matrix"
                      >
                        <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Privacy & Data (UU PDP No. 27/2022) */}
          <section id="privacy" className="scroll-mt-20 surface-card p-6">
            <h2 className="text-base font-medium text-ink">
              Privacy &amp; data control (UU PDP No. 27/2022)
            </h2>
            <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-secondary">
              Uploaded PDF bytes are deleted in RAM right after sentence extraction and never sent
              to external LLM providers. You may clear your browser session data or permanently
              delete your registered account at any time.
            </p>

            <div
              className={`mt-5 grid gap-4 sm:grid-cols-2 ${
                user || (loading && Boolean(getUserToken())) ? "lg:grid-cols-3" : ""
              }`}
            >
              <div className="flex flex-col justify-between rounded-xl border border-hairline bg-canvas p-4">
                <div>
                  <p className="text-sm font-medium text-ink">Clear session matrices</p>
                  <p className="mt-1 text-xs leading-relaxed text-secondary">
                    Removes extracted matrices and anonymous logs linked to your current browser
                    session.
                  </p>
                </div>
                {confirmDeleteSession ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDeleteSession()}
                      disabled={deletingSession}
                      aria-busy={deletingSession}
                      className="btn-danger btn-sm"
                    >
                      {deletingSession ? "Deleting…" : "Confirm clear session"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSession(false)}
                      disabled={deletingSession}
                      className="btn-secondary btn-sm"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSession(true)}
                    className="btn-danger-outline btn-sm mt-4 self-start"
                  >
                    <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />
                    Delete session data
                  </button>
                )}
              </div>

              {loading && Boolean(getUserToken()) ? (
                <>
                  <div className="rounded-xl border border-hairline bg-canvas p-4" aria-hidden="true">
                    <div className="skeleton h-4 w-40" />
                    <div className="skeleton mt-2 h-3 w-full" />
                    <div className="skeleton mt-1.5 h-3 w-2/3" />
                    <div className="skeleton mt-4 h-9 w-28" />
                  </div>
                  <div className="rounded-xl border border-hairline bg-canvas p-4" aria-hidden="true">
                    <div className="skeleton h-4 w-44" />
                    <div className="skeleton mt-2 h-3 w-full" />
                    <div className="skeleton mt-1.5 h-3 w-2/3" />
                    <div className="skeleton mt-4 h-9 w-44" />
                  </div>
                </>
              ) : (
                user && (
                  <>
                    <div className="flex flex-col justify-between rounded-xl border border-hairline bg-canvas p-4">
                      <div>
                        <p className="text-sm font-medium text-ink">Sign out of this device</p>
                        <p className="mt-1 text-xs leading-relaxed text-secondary">
                          Ends your active session in this browser. Your saved matrices remain tied
                          to your account.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="btn-danger-outline btn-sm mt-4 self-start"
                      >
                        <LogOut size={14} strokeWidth={1.6} aria-hidden="true" />
                        Sign out
                      </button>
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border border-danger/25 bg-danger-soft/50 p-4">
                      <div>
                        <p className="text-sm font-medium text-ink">Delete registered account</p>
                        <p className="mt-1 text-xs leading-relaxed text-secondary">
                          Permanently erases your account credentials and all saved matrices from
                          the database.
                        </p>
                      </div>
                      {confirmDeleteAccount ? (
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleDeleteAccount()}
                            disabled={deletingAccount}
                            aria-busy={deletingAccount}
                            className="btn-danger btn-sm"
                          >
                            {deletingAccount ? "Deleting…" : "Yes, delete account"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAccount(false)}
                            disabled={deletingAccount}
                            className="btn-secondary btn-sm"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAccount(true)}
                          className="btn-danger-outline btn-sm mt-4 self-start"
                        >
                          <UserX size={14} strokeWidth={1.6} aria-hidden="true" />
                          Delete account permanently
                        </button>
                      )}
                    </div>
                  </>
                )
              )}
            </div>
          </section>
        </div>
      </main>

      {/* Quiet archival footer matching Home */}
      <footer className="border-t border-hairline bg-canvas">
        <div className="container-page flex flex-col items-start justify-between gap-4 py-6 text-xs text-secondary sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-display text-sm font-medium text-ink">SaringRiset AI</span>
            <span className="text-muted">·</span>
            <span>UU PDP No. 27/2022</span>
            <span className="text-muted">·</span>
            <span>Zero LLM API</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-medium">
            <Link to="/#upload" className="transition-colors hover:text-ink hover:underline">
              Upload
            </Link>
            <Link to="/manual" className="transition-colors hover:text-ink hover:underline">
              Manual
            </Link>
            <Link to="/admin" className="transition-colors hover:text-ink hover:underline">
              Admin
            </Link>
          </div>
        </div>
      </footer>

      <PrivacyModal
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
        onDeleted={() => {
          void loadAccountData();
          showToast("Session data deleted");
        }}
      />

      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed bottom-5 left-1/2 z-[60] -translate-x-1/2"
      >
        {toast && (
          <div
            role="status"
            className="animate-toast-in rounded-lg border border-hairline bg-ink px-4 py-2 text-xs font-medium text-surface shadow-modal"
          >
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}
