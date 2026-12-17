import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowRight,
  Cpu,
  FileText,
  FolderClock,
  Menu,
  Play,
  Upload,
  User,
  X,
} from "lucide-react";
import AuthModal from "../components/AuthModal";
import BenchmarkSection from "../components/BenchmarkSection";
import BrandMark from "../components/BrandMark";
import HeroMatrixPreview from "../components/HeroMatrixPreview";
import HistoryDrawer from "../components/HistoryDrawer";
import MatrixTable from "../components/MatrixTable";
import PaywallModal from "../components/PaywallModal";
import PipelineDiagram from "../components/PipelineDiagram";
import PrivacyModal from "../components/PrivacyModal";
import {
  ApiError,
  analyzePdfs,
  analyzeSample,
  authMe,
  exportMatrix,
  formatIDR,
  getCredits,
  getModels,
  getPublicConfig,
  getUserToken,
  setUserToken,
  type AnalyzeResponse,
  type AuthResponse,
  type Balance,
  type CreditsResponse,
  type ExportFormat,
  type ModelOption,
  type Pack,
  type PublicConfig,
  type UserAccount,
} from "../lib/api";

const FALLBACK_PACK: Pack = {
  price_idr: 15000,
  credits: 10,
  qris_image_url: "/qris-placeholder.svg",
  wa_number: "6281234567890",
};

const DEFAULT_CONFIG: PublicConfig = {
  app_name: "SaringRiset AI",
  version: "1.1.0",
  paywall_enabled: false,
  wa_number: FALLBACK_PACK.wa_number,
  qris_image_url: FALLBACK_PACK.qris_image_url,
  pack_price_idr: FALLBACK_PACK.price_idr,
  pack_credits: FALLBACK_PACK.credits,
  free_pdf_limit: 2,
  max_pdf_mb: 15,
  max_batch_files: 10,
};

const FALLBACK_MODELS: ModelOption[] = [
  {
    id: "auto",
    label: "Auto (Best Available)",
    algorithm: "Tiered router (ONNX → LinearSVM → Heuristic)",
    dataset: "PubMed 20k + ID Cues",
    accuracy: 88.56,
    macro_f1: 83.56,
    languages: ["en", "id"],
    available: true,
    is_default: true,
    description: "Selects the highest-accuracy available model for English and IMRaD cues for Indonesian.",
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
    description: "Fast CPU linear classifier (2 ms/paper) benchmarked at 88.56% on PubMed 20k RCT.",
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
    description: "Tuned on computer science & engineering abstracts (IEEE, ACM, arXiv).",
  },
  {
    id: "tfidf-rf",
    label: "TF-IDF + RandomForest",
    algorithm: "RandomForestClassifier (tree ensemble)",
    dataset: "PubMed 20k RCT",
    accuracy: 87.1,
    macro_f1: 82.56,
    languages: ["en", "id"],
    available: true,
    is_default: false,
    description: "Non-linear decision-tree ensemble baseline for algorithm comparison.",
  },
  {
    id: "heuristic",
    label: "Rule + Section Heuristic (EN/ID)",
    algorithm: "Weighted rhetorical cues + IMRaD headers",
    dataset: "Rule-based (zero training)",
    accuracy: null,
    macro_f1: null,
    languages: ["en", "id"],
    available: true,
    is_default: false,
    description: "Transparent lexical & IMRaD section rules optimized for Indonesian SINTA/Garuda journals.",
  },
];

const ETHICAL_PILLARS = [
  {
    label: "Zero Generative LLM",
    detail: "Strictly extractive classifiers; no sentence is rewritten or synthesized.",
  },
  {
    label: "100% Verbatim [Hal. X]",
    detail: "Substring verification gate confirms every quote on its cited PDF page.",
  },
  {
    label: "Auditable Confidence",
    detail: "Inspect all 5 role probabilities, SHA-256 page hash, and model limits per quote.",
  },
  {
    label: "UU PDP No. 27/2022",
    detail: "Raw PDF bytes deleted in RAM right after parse; 1-click session or account purge.",
  },
] as const;

function preloadAdmin() {
  void import("./Admin");
}

function preloadManual() {
  void import("./Manual");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Home() {
  const [config, setConfig] = useState<PublicConfig>(DEFAULT_CONFIG);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [models, setModels] = useState<ModelOption[]>(FALLBACK_MODELS);
  const [selectedModel, setSelectedModel] = useState<string>("auto");
  const [user, setUser] = useState<UserAccount | null>(null);

  const [files, setFiles] = useState<File[]>([]);
  const [consent, setConsent] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sampleLoading, setSampleLoading] = useState<null | "both" | "en" | "id">(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");

  const [paywallOpen, setPaywallOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [toast, setToast] = useState("");
  const [backendIssue, setBackendIssue] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

  const pack = useMemo<Pack>(
    () => ({
      price_idr: config.pack_price_idr,
      credits: config.pack_credits,
      qris_image_url: config.qris_image_url,
      wa_number: config.wa_number,
    }),
    [config.pack_price_idr, config.pack_credits, config.qris_image_url, config.wa_number],
  );

  const availableModels = useMemo(() => models.filter((m) => m.available), [models]);
  const activeModelMeta = useMemo(
    () => availableModels.find((m) => m.id === selectedModel) ?? availableModels[0],
    [availableModels, selectedModel],
  );

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const refreshBackendState = useCallback(async () => {
    const requests = [getPublicConfig(), getModels(), getCredits()] as const;
    const [configRes, modelsRes, creditsRes] = await Promise.allSettled(requests);

    if (configRes.status === "fulfilled") setConfig(configRes.value);
    if (modelsRes.status === "fulfilled" && modelsRes.value.models?.length) {
      setModels(modelsRes.value.models);
    }
    if (creditsRes.status === "fulfilled") setBalance(creditsRes.value.balance);

    if (configRes.status === "rejected" && modelsRes.status === "rejected") {
      setBackendIssue(true);
    } else {
      setBackendIssue(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void refreshBackendState();

    if (getUserToken()) {
      authMe()
        .then((res) => {
          if (!cancelled) setUser(res.user);
        })
        .catch(() => {
          setUserToken(null);
          if (!cancelled) setUser(null);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [refreshBackendState]);

  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => {
      document.getElementById("matrix")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [result]);

  const openPaywall = useCallback(() => setPaywallOpen(true), []);
  const openPrivacy = useCallback(() => setPrivacyOpen(true), []);
  const openAuth = useCallback(() => setAuthOpen(true), []);
  const openHistory = useCallback(() => setHistoryOpen(true), []);
  const closePaywall = useCallback(() => setPaywallOpen(false), []);
  const closePrivacy = useCallback(() => setPrivacyOpen(false), []);
  const closeAuth = useCallback(() => setAuthOpen(false), []);
  const closeHistory = useCallback(() => setHistoryOpen(false), []);

  const totalBatchBytes = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);

  function addFiles(incoming: FileList | File[]) {
    const candidates = Array.from(incoming);
    const accepted: File[] = [];
    const rejected: string[] = [];
    let tooLarge = false;

    for (const file of candidates) {
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (!isPdf) {
        rejected.push(`${file.name} bukan PDF`);
        continue;
      }
      if (file.size > config.max_pdf_mb * 1024 * 1024) {
        tooLarge = true;
        rejected.push(`${file.name} > ${config.max_pdf_mb} MB`);
        continue;
      }
      accepted.push(file);
    }

    const merged = [...files];
    for (const file of accepted) {
      if (
        !merged.some(
          (item) =>
            item.name === file.name && item.size === file.size && item.lastModified === file.lastModified,
        )
      ) {
        merged.push(file);
      }
    }

    if (merged.length > config.max_batch_files) {
      setFileError(`Max ${config.max_batch_files} PDF per batch.`);
      setFiles(merged.slice(0, config.max_batch_files));
      return;
    }

    if (rejected.length) {
      setFileError(rejected.slice(0, 3).join("; "));
    } else if (tooLarge) {
      setFileError(`Max ${config.max_pdf_mb} MB per PDF.`);
    } else {
      setFileError("");
    }
    setFiles(merged);
  }

  function onFileInput(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) addFiles(event.target.files);
    event.target.value = "";
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files?.length) addFiles(event.dataTransfer.files);
  }

  function removeFile(index: number) {
    setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setFileError("");
  }

  async function handleAnalyze(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!files.length) {
      setError("Pilih minimal 1 PDF.");
      return;
    }
    if (!consent) {
      setError("Centang persetujuan UU PDP terlebih dahulu.");
      return;
    }
    setLoading(true);
    try {
      const response = await analyzePdfs(files, consent, selectedModel);
      setResult(response);
      setBalance(response.balance);
      setFiles([]);
      if (response.paywall && config.paywall_enabled) {
        setError("Kuota habis; sebagian PDF belum diproses.");
      }
      showToast(`Matrix ready (${response.processed} PDF)`);
    } catch (caught) {
      if (caught instanceof ApiError) {
        if (caught.status === 402 && config.paywall_enabled) {
          setPaywallOpen(true);
          setError("Kuota PDF habis. Redeem kode paket untuk lanjut.");
          void refreshBackendState();
        } else {
          setError(caught.message);
        }
      } else {
        setError("Request gagal. Coba lagi.");
      }
    } finally {
      setLoading(false);
    }
  }

  const handleSample = useCallback(
    async (lang: "both" | "en" | "id" = "both") => {
      if (loading || sampleLoading) return;
      setError("");
      setSampleLoading(lang);
      try {
        const response = await analyzeSample(lang, selectedModel);
        setResult(response);
        setBalance(response.balance);
        showToast(`Sample extracted (${response.processed} PDF · ${selectedModel})`);
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : "Sample extraction failed.");
      } finally {
        setSampleLoading(null);
      }
    },
    [loading, sampleLoading, selectedModel, showToast],
  );

  const handleExport = useCallback(
    async (format: ExportFormat) => {
      if (!result) return;
      setExporting(format);
      setError("");
      try {
        await exportMatrix(format, result.papers, result.job_id);
        showToast(`Downloaded .${format}`);
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : "Export failed.");
      } finally {
        setExporting(null);
      }
    },
    [result, showToast],
  );

  const onRedeemed = useCallback(
    (response: CreditsResponse) => {
      setBalance(response.balance);
      showToast(`${response.balance.total_remaining} PDF available`);
    },
    [showToast],
  );

  const onDeleted = useCallback(() => {
    setResult(null);
    setFiles([]);
    setError("");
    void refreshBackendState();
    showToast("Session data deleted");
  }, [refreshBackendState, showToast]);

  const onAuthenticated = useCallback(
    (response: AuthResponse, mode: "login" | "register") => {
      setUser(response.user);
      const attached = response.attached_jobs
        ? ` · ${response.attached_jobs} matrix attached`
        : "";
      showToast(
        `${mode === "register" ? "Account created" : "Signed in"} (${response.user.display_name})${attached}`,
      );
    },
    [showToast],
  );

  const onSignedOut = useCallback(() => {
    setUser(null);
    showToast("Signed out");
  }, [showToast]);

  const onAccountDeleted = useCallback(() => {
    setUser(null);
    setResult(null);
    showToast("Account and saved matrices deleted");
  }, [showToast]);

  const remaining = balance?.total_remaining;
  const quotaExceeded = config.paywall_enabled && remaining !== undefined && files.length > remaining;
  const busy = loading || sampleLoading !== null;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <a
        href="#upload"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-pine focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-surface focus:shadow-modal"
      >
        Skip to upload workbench
      </a>

      {/* Quiet archival header */}
      <header className="sticky top-0 z-40 border-b border-hairline bg-canvas/95 backdrop-blur-sm">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <Link to="/" aria-label="SaringRiset AI" className="shrink-0">
            <BrandMark />
          </Link>

          <nav className="hidden items-center gap-6 text-sm text-secondary md:flex" aria-label="Main navigation">
            <a href="#upload" className="transition-colors duration-150 ease-archival hover:text-ink">
              Upload
            </a>
            <a href="#benchmark" className="transition-colors duration-150 ease-archival hover:text-ink">
              Benchmark
            </a>
            <Link
              to="/manual"
              onMouseEnter={preloadManual}
              onFocus={preloadManual}
              className="transition-colors duration-150 ease-archival hover:text-ink"
            >
              Manual
            </Link>
            <button
              type="button"
              onClick={openPrivacy}
              className="cursor-pointer transition-colors duration-150 ease-archival hover:text-ink"
            >
              Privasi
            </button>
            <Link
              to="/admin"
              onMouseEnter={preloadAdmin}
              onFocus={preloadAdmin}
              className="transition-colors duration-150 ease-archival hover:text-ink"
            >
              Admin
            </Link>
          </nav>

          <div className="flex items-center gap-2">
            {config.paywall_enabled && (
              <button
                type="button"
                onClick={openPaywall}
                className="tabular inline-flex h-9 min-w-[88px] shrink-0 cursor-pointer touch-manipulation items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-hairline bg-surface px-3 font-mono text-xs text-ink transition-[border-color,background-color,transform] duration-150 ease-archival hover:border-hairline-strong hover:bg-raised active:scale-[0.97] sm:min-w-[112px]"
                title="PDF quota · click to top up"
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${remaining === 0 ? "bg-caution" : "bg-positive"}`}
                  aria-hidden="true"
                />
                {remaining === undefined ? (
                  <span className="inline-block h-3 w-10 rounded bg-raised" aria-label="Loading quota" />
                ) : (
                  <span>
                    {remaining} PDF<span className="hidden sm:inline"> left</span>
                  </span>
                )}
                {balance && balance.paid_credits > 0 ? (
                  <span className="text-pine">+{balance.paid_credits}</span>
                ) : null}
              </button>
            )}

            <button
              type="button"
              onClick={openHistory}
              className="btn-secondary btn-nav hidden sm:inline-flex"
              title="Open saved Literature Matrices"
            >
              <FolderClock size={14} strokeWidth={1.6} aria-hidden="true" />
              <span className="max-w-[116px] truncate">
                {user ? user.display_name : "My Matrices"}
              </span>
            </button>

            {!user && (
              <button
                type="button"
                onClick={openAuth}
                className="btn-secondary btn-nav hidden md:inline-flex"
              >
                <User size={14} strokeWidth={1.6} aria-hidden="true" />
                Sign in
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav"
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
            id="mobile-nav"
            aria-label="Mobile navigation"
            className="border-t border-hairline bg-surface px-4 pb-4 pt-2 md:hidden"
          >
            <div className="grid gap-1 text-sm">
              <a
                href="#upload"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                Upload PDF
              </a>
              <a
                href="#benchmark"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                Benchmark
              </a>
              <Link
                to="/manual"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                Instruction Manual
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setHistoryOpen(true);
                }}
                className="flex min-h-[44px] cursor-pointer items-center rounded-lg px-3 text-left font-medium text-ink hover:bg-raised"
              >
                {user ? `My Matrices (${user.display_name})` : "My Matrices"}
              </button>
              {!user && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setAuthOpen(true);
                  }}
                  className="flex min-h-[44px] cursor-pointer items-center rounded-lg px-3 text-left font-medium text-pine hover:bg-raised"
                >
                  Sign in / Register
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setPrivacyOpen(true);
                }}
                className="flex min-h-[44px] cursor-pointer items-center rounded-lg px-3 text-left font-medium text-ink hover:bg-raised"
              >
                Privasi &amp; Hapus Data
              </button>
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

      {backendIssue && (
        <div className="border-b border-caution/20 bg-caution-soft">
          <div className="container-page flex flex-wrap items-center justify-center gap-3 py-2 text-xs font-medium text-caution">
            <span>API offline.</span>
            <button
              type="button"
              onClick={() => void refreshBackendState()}
              className="rounded-md border border-caution/30 bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-raised"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {/* 1. Archival Storytelling Hero */}
        <section id="overview" className="relative overflow-hidden border-b border-hairline">
          <div
            className="pointer-events-none absolute -top-6 right-0 hidden h-[420px] w-[48%] max-w-[640px] overflow-hidden lg:block"
            aria-hidden="true"
            style={{
              maskImage:
                "linear-gradient(to right, transparent 0%, #000 22%), linear-gradient(to bottom, #000 76%, transparent 100%)",
              WebkitMaskImage:
                "linear-gradient(to right, transparent 0%, #000 22%), linear-gradient(to bottom, #000 76%, transparent 100%)",
              maskComposite: "intersect",
              WebkitMaskComposite: "source-in",
            }}
          >
            <img
              src="/hero-desk.jpg"
              alt=""
              width={1408}
              height={768}
              className="absolute -right-[4%] -top-[84px] w-[195%] max-w-none select-none opacity-35 mix-blend-multiply"
            />
          </div>

          <div className="container-page relative py-10 sm:py-14 lg:py-16">
            <div className="grid items-start gap-8 lg:grid-cols-[1.04fr_0.96fr] lg:gap-12">
              <div className="relative z-10">
                <p className="font-mono text-xs text-pine">
                  Digital Psychology · Information Overload
                </p>
                <h1 className="mt-3 font-display text-4xl font-normal leading-[1.06] tracking-[-0.025em] text-ink sm:text-5xl">
                  Ten journal PDFs, one verbatim Literature Matrix
                </h1>
                <p className="mt-4 max-w-xl text-sm leading-relaxed text-secondary sm:text-[15px]">
                  Reviewing dozens of papers for skripsi, PKM, or thesis Bab II triggers information
                  overload — while generative AI summaries risk fabricated citations. SaringRiset AI
                  classifies exact source sentences with{" "}
                  <span className="folio-tag">[Hal. X]</span> anchors and calibrated probabilities.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <a href="#upload" className="btn-hero btn-primary">
                    Upload PDF
                    <ArrowDown size={15} strokeWidth={1.75} aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleSample("both")}
                    disabled={busy}
                    aria-busy={sampleLoading === "both"}
                    className="btn-secondary btn-hero"
                  >
                    {sampleLoading === "both" ? (
                      <>
                        <span
                          className="h-4 w-4 animate-spin rounded-full border-2 border-pine/30 border-t-pine"
                          aria-hidden="true"
                        />
                        Extracting sample…
                      </>
                    ) : (
                      <>
                        <Play size={14} strokeWidth={1.75} className="text-pine" aria-hidden="true" />
                        Try Sample PDF (EN + ID)
                      </>
                    )}
                  </button>
                </div>

                <dl className="mt-7 grid grid-cols-2 gap-4 border-t border-hairline pt-5 sm:grid-cols-[1fr_1fr_1.45fr]">
                  <div>
                    <dt className="font-mono text-[11px] text-muted">PubMed 20k</dt>
                    <dd className="tabular mt-0.5 font-display text-2xl font-normal text-ink">
                      93.25%
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[11px] text-muted">CSAbstruct</dt>
                    <dd className="tabular mt-0.5 font-display text-2xl font-normal text-ink">
                      84.80%
                    </dd>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <dt className="font-mono text-[11px] text-muted">Exports</dt>
                    <dd className="mt-1 whitespace-nowrap font-mono text-xs font-medium text-pine">
                      .xlsx · .docx · .bib · .ris
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="relative z-10 lg:pt-1">
                <HeroMatrixPreview />
              </div>
            </div>

            {/* Branded archival SVG pipeline diagram */}
            <div className="mt-10">
              <PipelineDiagram />
            </div>

            {/* Ethical AI & Transparency ledger strip */}
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {ETHICAL_PILLARS.map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-hairline bg-surface p-4"
                >
                  <p className="text-xs font-semibold text-ink">{item.label}</p>
                  <p className="mt-1 text-xs leading-relaxed text-secondary">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 2. Upload Workbench */}
        <section id="upload" className="scroll-mt-20 py-10 sm:py-14">
          <div className="container-page max-w-4xl">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <h2 className="font-display text-2xl font-normal tracking-[-0.02em] text-ink sm:text-3xl">
                  Upload Workbench
                </h2>
                <p className="mt-1 text-sm text-secondary">
                  Select an ML classifier, upload 1–{config.max_batch_files} academic PDFs, or test
                  with bundled EN &amp; ID samples.
                </p>
              </div>
              <span className="font-mono text-xs text-muted">
                EN (IEEE/PubMed) · ID (SINTA/Garuda)
              </span>
            </div>

            <form onSubmit={handleAnalyze} className="surface-card mt-5 p-4 sm:p-6">
              {/* Multi-algorithm selector (LO 5) */}
              <div className="mb-4 rounded-xl border border-hairline bg-canvas p-3.5">
                <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
                  <label
                    htmlFor="model-selector"
                    className="inline-flex items-center gap-2 text-xs font-medium text-ink"
                  >
                    <Cpu size={14} strokeWidth={1.6} className="text-pine" aria-hidden="true" />
                    Classification model (LO 5)
                  </label>
                  <select
                    id="model-selector"
                    value={selectedModel}
                    onChange={(event) => setSelectedModel(event.target.value)}
                    disabled={busy}
                    className="input-field h-10 min-h-0 w-full cursor-pointer border-action-border bg-white px-3 py-0 text-xs leading-10 text-ink shadow-btn sm:w-[340px]"
                  >
                    {availableModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.label}
                        {model.accuracy ? ` · ${model.accuracy.toFixed(2)}%` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                {activeModelMeta && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2 text-[11px] text-secondary">
                    <span>{activeModelMeta.description}</span>
                    <span className="font-mono text-muted">{activeModelMeta.algorithm}</span>
                  </div>
                )}
              </div>

              {/* PDF Dropzone */}
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={onDrop}
                className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-[border-color,background-color,transform] duration-150 ease-archival ${
                  dragActive
                    ? "scale-[1.01] border-pine bg-pine-soft/70"
                    : "border-hairline-strong bg-canvas/70 hover:border-pine/45 hover:bg-pine-soft/25"
                }`}
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  onChange={onFileInput}
                  className="sr-only"
                  aria-label="Select PDF files"
                />
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={busy}
                  className="btn-hero btn-primary px-6"
                >
                  <Upload size={17} strokeWidth={1.75} aria-hidden="true" />
                  {files.length ? "Add More PDFs" : "Upload PDF"}
                </button>
                <p className="mt-3 text-sm text-secondary">
                  or drag and drop academic PDFs into this area
                </p>
                <p className="mt-1.5 font-mono text-xs text-muted">
                  Max {config.max_batch_files} PDF · ≤{config.max_pdf_mb} MB · Text PDF · Auto-deleted
                </p>
              </div>

              {/* Bundled quick-sample runner */}
              <div className="mt-3 flex flex-col justify-between gap-2.5 rounded-xl border border-hairline bg-canvas px-4 py-3 sm:flex-row sm:items-center">
                <span className="text-xs text-secondary">
                  No PDF ready? Try bundled samples:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSample("both")}
                    className="btn-secondary btn-sm"
                    disabled={busy}
                  >
                    <Play size={13} strokeWidth={1.75} aria-hidden="true" />
                    {sampleLoading === "both" ? "Loading…" : "Run EN + ID Sample"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSample("id")}
                    className="btn-secondary btn-sm font-mono"
                    disabled={busy}
                  >
                    {sampleLoading === "id" ? "…" : "Sample ID"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSample("en")}
                    className="btn-secondary btn-sm font-mono"
                    disabled={busy}
                  >
                    {sampleLoading === "en" ? "…" : "Sample EN"}
                  </button>
                </div>
              </div>

              {fileError && (
                <p
                  role="alert"
                  className="mt-3 rounded-lg border border-caution/25 bg-caution-soft px-3.5 py-2 text-xs font-medium text-caution"
                >
                  {fileError}
                </p>
              )}

              {files.length > 0 && (
                <div className="mt-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="tabular font-mono text-xs text-secondary">
                      {files.length} PDF · {formatBytes(totalBatchBytes)}
                    </p>
                    {files.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setFiles([]);
                          setFileError("");
                        }}
                        className="cursor-pointer text-xs font-medium text-danger underline underline-offset-2 hover:text-danger/80"
                        disabled={busy}
                      >
                        Clear all
                      </button>
                    )}
                  </div>
                  <ul
                    className="divide-y divide-hairline rounded-lg border border-hairline bg-canvas"
                    aria-label="Selected PDFs"
                  >
                    {files.map((file, index) => (
                      <li
                        key={`${file.name}-${file.lastModified}-${index}`}
                        className="flex items-center gap-3 px-3 py-2"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-pine-soft text-pine">
                          <FileText size={16} strokeWidth={1.6} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-ink">
                            {file.name}
                          </span>
                          <span className="tabular font-mono text-xs text-muted">
                            {formatBytes(file.size)}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => removeFile(index)}
                          disabled={busy}
                          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors duration-150 ease-archival hover:bg-danger-soft hover:text-danger"
                          aria-label={`Remove ${file.name}`}
                        >
                          <X size={15} strokeWidth={1.6} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {quotaExceeded && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-caution/25 bg-caution-soft px-3.5 py-2.5 text-xs font-medium text-caution">
                  <span className="tabular">
                    Butuh {files.length} kuota · tersisa {remaining} PDF.
                  </span>
                  <button type="button" onClick={openPaywall} className="btn-primary btn-sm">
                    Top up {formatIDR(config.pack_price_idr)}
                  </button>
                </div>
              )}

              <div className="mt-4 flex flex-col justify-between gap-3 border-t border-hairline pt-4 sm:flex-row sm:items-center">
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(event) => setConsent(event.target.checked)}
                    disabled={busy}
                    className="h-4 w-4 shrink-0 cursor-pointer rounded border-hairline-strong accent-pine"
                  />
                  <span className="text-xs text-secondary">
                    Setuju{" "}
                    <button
                      type="button"
                      onClick={openPrivacy}
                      className="cursor-pointer font-medium text-ink underline decoration-pine/40 underline-offset-2 hover:text-pine"
                    >
                      UU PDP No. 27/2022
                    </button>{" "}
                    (local extractive processing)
                  </span>
                </label>

                <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
                  <button
                    type="submit"
                    className="btn-primary btn-hero min-w-[184px] shrink-0"
                    disabled={busy || !files.length || !consent}
                    aria-busy={loading}
                  >
                    {loading ? (
                      <>
                        <span
                          className="h-4 w-4 animate-spin rounded-full border-2 border-white/35 border-t-white"
                          aria-hidden="true"
                        />
                        Analyzing {files.length} PDF…
                      </>
                    ) : (
                      <>
                        Generate Matrix
                        <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
                      </>
                    )}
                  </button>
                  {!busy && (!files.length || !consent) && (
                    <span className="text-right text-xs text-muted">
                      {!files.length ? "Upload at least 1 PDF" : "Check UU PDP consent"}
                    </span>
                  )}
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                >
                  <span>{error}</span>
                  {config.paywall_enabled && error.toLowerCase().includes("kuota") && (
                    <button type="button" onClick={openPaywall} className="btn-primary btn-sm">
                      Top up
                    </button>
                  )}
                </div>
              )}

              {result?.errors?.length ? (
                <ul className="mt-3 space-y-1 rounded-lg border border-caution/25 bg-caution-soft px-3.5 py-2.5 text-xs text-caution">
                  {result.errors.map((item, index) => (
                    <li key={`${item.filename}-${index}`}>
                      <strong className="font-medium text-ink">{item.filename}:</strong>{" "}
                      {item.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </form>
          </div>
        </section>

        {/* 3. Live Extracted Literature Matrix */}
        {result && (
          <div className="mx-auto w-full max-w-[1600px] px-4 pb-14 sm:px-6 lg:px-8">
            <MatrixTable
              papers={result.papers}
              jobId={result.job_id}
              generatedAt={result.generated_at}
              processed={result.processed}
              requested={result.requested}
              processingMs={result.processing_ms}
              isSample={result.is_sample}
              onExport={handleExport}
              exporting={exporting}
              onDeleteData={openPrivacy}
            />
          </div>
        )}

        {/* 4. Interactive Multi-Algorithm Benchmark Inspector */}
        <BenchmarkSection />
      </main>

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
            <Link
              to="/manual"
              onMouseEnter={preloadManual}
              onFocus={preloadManual}
              className="transition-colors hover:text-ink hover:underline"
            >
              Manual
            </Link>
            {config.paywall_enabled && (
              <button
                type="button"
                onClick={openPaywall}
                className="cursor-pointer transition-colors hover:text-ink hover:underline"
              >
                Paket ({formatIDR(config.pack_price_idr)})
              </button>
            )}
            <button
              type="button"
              onClick={openPrivacy}
              className="cursor-pointer transition-colors hover:text-ink hover:underline"
            >
              Privasi &amp; Hapus
            </button>
            <Link
              to="/admin"
              onMouseEnter={preloadAdmin}
              onFocus={preloadAdmin}
              className="transition-colors hover:text-ink hover:underline"
            >
              Admin
            </Link>
          </div>
        </div>
      </footer>

      {config.paywall_enabled && (
        <PaywallModal
          open={paywallOpen}
          onClose={closePaywall}
          balance={balance}
          pack={pack}
          onRedeemed={onRedeemed}
        />
      )}

      <PrivacyModal open={privacyOpen} onClose={closePrivacy} onDeleted={onDeleted} />

      <AuthModal open={authOpen} onClose={closeAuth} onAuthenticated={onAuthenticated} />

      <HistoryDrawer
        open={historyOpen}
        onClose={closeHistory}
        user={user}
        onOpenJob={(loaded) => setResult(loaded)}
        onSignedOut={onSignedOut}
        onAccountDeleted={onAccountDeleted}
        onToast={showToast}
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
