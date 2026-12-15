import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, FileText, Menu, Plus, Upload, X } from "lucide-react";
import BrandMark from "../components/BrandMark";
import HeroMatrixPreview from "../components/HeroMatrixPreview";
import MatrixTable from "../components/MatrixTable";
import PaywallModal from "../components/PaywallModal";
import PrivacyModal from "../components/PrivacyModal";
import {
  ApiError,
  analyzePdfs,
  exportMatrix,
  formatIDR,
  getCredits,
  getPublicConfig,
  type AnalyzeResponse,
  type Balance,
  type CreditsResponse,
  type Pack,
  type PublicConfig,
} from "../lib/api";

const FALLBACK_PACK: Pack = {
  price_idr: 15000,
  credits: 10,
  qris_image_url: "/qris-placeholder.svg",
  wa_number: "6281234567890",
};

const DEFAULT_CONFIG: PublicConfig = {
  app_name: "SaringRiset AI",
  version: "1.0.0",
  wa_number: FALLBACK_PACK.wa_number,
  qris_image_url: FALLBACK_PACK.qris_image_url,
  pack_price_idr: FALLBACK_PACK.price_idr,
  pack_credits: FALLBACK_PACK.credits,
  free_pdf_limit: 2,
  max_pdf_mb: 15,
  max_batch_files: 10,
};

const BENCHMARK_DATA = {
  pubmed: {
    meta: "30,135 test sentences · doc-disjoint · ≥85% met",
    rows: [
      { name: "SciBERT-doc (BiGRU, L4 BF16)", acc: 93.25, mf1: 88.38, tag: "Best", highlight: true },
      { name: "TF-IDF + LinearSVM", acc: 88.56, mf1: 83.56, tag: "Cloud API · 2 ms", highlight: false },
      { name: "SciBERT INT8 ONNX", acc: 87.88, mf1: 82.24, tag: "Docker Tier-1", highlight: false },
      { name: "TF-IDF + RandomForest", acc: 87.1, mf1: 82.56, tag: "Baseline", highlight: false },
    ],
  },
  csabstruct: {
    meta: "1,349 test sentences · doc-disjoint · Cohan-2019 SOTA 83.1%",
    rows: [
      { name: "7-Backbone Calibrated Ensemble", acc: 84.8, mf1: 83.31, tag: "+1.7 pts vs SOTA", highlight: true },
      { name: "SciBERT-doc (110M, single)", acc: 84.43, mf1: 82.54, tag: "Best single", highlight: false },
      { name: "DeBERTa-v3-large-doc", acc: 84.36, mf1: 83.44, tag: "Best Macro-F1", highlight: false },
      { name: "TF-IDF + LinearSVM", acc: 77.98, mf1: 76.44, tag: "CPU baseline", highlight: false },
    ],
  },
} as const;

function preloadAdmin() {
  void import("./Admin");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Home() {
  const [config, setConfig] = useState<PublicConfig>(DEFAULT_CONFIG);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [consent, setConsent] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [benchmarkTab, setBenchmarkTab] = useState<"pubmed" | "csabstruct">("pubmed");
  const [exporting, setExporting] = useState<"xlsx" | "docx" | null>(null);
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

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const refreshCredits = useCallback(async () => {
    try {
      const response = await getCredits();
      setBalance(response.balance);
      setBackendIssue(false);
    } catch {
      setBackendIssue(true);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([getPublicConfig(), getCredits()]).then(([configResult, creditsResult]) => {
      if (cancelled) return;
      if (configResult.status === "fulfilled") setConfig(configResult.value);
      if (creditsResult.status === "fulfilled") setBalance(creditsResult.value.balance);
      if (configResult.status === "rejected" || creditsResult.status === "rejected") {
        setBackendIssue(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => {
      document.getElementById("matrix")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [result]);

  const openPaywall = useCallback(() => setPaywallOpen(true), []);
  const openPrivacy = useCallback(() => setPrivacyOpen(true), []);
  const closePaywall = useCallback(() => setPaywallOpen(false), []);
  const closePrivacy = useCallback(() => setPrivacyOpen(false), []);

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
      const response = await analyzePdfs(files, consent);
      setResult(response);
      setBalance(response.balance);
      setFiles([]);
      if (response.paywall) {
        setError("Kuota habis; sebagian PDF belum diproses.");
      }
      showToast(`Matrix ready (${response.processed} PDF)`);
    } catch (caught) {
      if (caught instanceof ApiError) {
        if (caught.status === 402) {
          setPaywallOpen(true);
          setError("Kuota PDF habis. Redeem kode paket untuk lanjut.");
          void refreshCredits();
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

  const handleExport = useCallback(
    async (format: "xlsx" | "docx") => {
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
    setBalance({
      free_remaining: 0,
      free_limit: config.free_pdf_limit,
      paid_credits: 0,
      total_remaining: 0,
    });
    void refreshCredits();
    showToast("Session data deleted");
  }, [config.free_pdf_limit, refreshCredits, showToast]);

  const remaining = balance?.total_remaining;
  const quotaExceeded = remaining !== undefined && files.length > remaining;
  const activeBenchmark = BENCHMARK_DATA[benchmarkTab];

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <a
        href="#upload"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-pine focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-surface focus:shadow-modal"
      >
        Skip to upload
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

            <button
              type="button"
              onClick={openPrivacy}
              className="btn-secondary btn-nav hidden sm:inline-flex"
            >
              Privasi &amp; Hapus
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-hairline bg-surface text-ink md:hidden"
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
              onClick={() => void refreshCredits()}
              className="rounded-md border border-caution/30 bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-raised"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {/* Operate-first Archival Workspace */}
        <section id="upload" className="relative scroll-mt-20 overflow-hidden">
          {/* Subtle archival journal illustration blended into warm canvas */}
          <div
            className="pointer-events-none absolute -top-6 right-0 hidden h-[360px] w-[48%] max-w-[620px] overflow-hidden lg:block"
            aria-hidden="true"
            style={{
              maskImage:
                "linear-gradient(to right, transparent 0%, #000 22%), linear-gradient(to bottom, #000 78%, transparent 100%)",
              WebkitMaskImage:
                "linear-gradient(to right, transparent 0%, #000 22%), linear-gradient(to bottom, #000 78%, transparent 100%)",
              maskComposite: "intersect",
              WebkitMaskComposite: "source-in",
            }}
          >
            <img
              src="/hero-desk.jpg"
              alt=""
              width={1408}
              height={768}
              className="absolute -right-[4%] -top-[88px] w-[195%] max-w-none select-none opacity-35 mix-blend-multiply"
            />
          </div>

          <div
            className={`container-page relative py-8 sm:py-12 ${
              result ? "max-w-4xl" : "grid items-start gap-8 lg:grid-cols-[1.06fr_0.94fr] lg:gap-10 lg:py-12"
            }`}
          >
            <div className="relative z-10">
              <h1 className="font-display text-3xl font-normal leading-[1.06] tracking-[-0.025em] text-ink sm:text-5xl">
                Literature Matrix dari PDF,{" "}
                <span className="underline decoration-pine/35 decoration-2 underline-offset-4">
                  100% verbatim.
                </span>
              </h1>
              <p className="mt-3 text-sm text-secondary sm:text-[15px]">
                Zero LLM · EN &amp; ID ·{" "}
                <span className="folio-tag">[Hal. X]</span> page anchors · export{" "}
                <span className="font-mono text-xs text-ink">.xlsx</span> /{" "}
                <span className="font-mono text-xs text-ink">.docx</span>
              </p>

              <form onSubmit={handleAnalyze} className="surface-card mt-6 p-4 sm:p-5">
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={onDrop}
                  className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center transition-[border-color,background-color,transform] duration-150 ease-archival ${
                    dragActive
                      ? "scale-[1.01] border-pine bg-pine-soft/70"
                      : "border-hairline-strong bg-canvas/70 hover:border-pine/45 hover:bg-pine-soft/30"
                  }`}
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-pine text-surface">
                    <Upload size={20} strokeWidth={1.6} aria-hidden="true" />
                  </div>
                  <p className="mt-3 text-sm font-medium text-ink">
                    Drop PDFs here
                  </p>
                  <div className="mt-2 flex flex-wrap justify-center gap-1.5 font-mono text-[11px] text-secondary">
                    <span className="rounded-md border border-hairline bg-surface px-2 py-0.5">
                      Max {config.max_batch_files} PDF
                    </span>
                    <span className="rounded-md border border-hairline bg-surface px-2 py-0.5">
                      ≤{config.max_pdf_mb} MB
                    </span>
                    <span className="rounded-md border border-hairline bg-surface px-2 py-0.5">
                      Text PDF · Auto-delete
                    </span>
                  </div>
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
                    className="btn-secondary btn-sm mt-4"
                    disabled={loading}
                  >
                    <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                    Pilih PDF
                  </button>
                </div>

                {fileError && (
                  <p role="alert" className="mt-3 rounded-lg border border-caution/25 bg-caution-soft px-3.5 py-2 text-xs font-medium text-caution">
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
                          disabled={loading}
                        >
                          Clear all
                        </button>
                      )}
                    </div>
                    <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-canvas" aria-label="Selected PDFs">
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
                            <span className="tabular font-mono text-xs text-muted">{formatBytes(file.size)}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => removeFile(index)}
                            disabled={loading}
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
                    <button
                      type="button"
                      onClick={openPaywall}
                      className="btn-primary btn-sm"
                    >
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
                      disabled={loading}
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
                      (local processing)
                    </span>
                  </label>

                  <button
                    type="submit"
                    className="btn-hero btn-primary min-w-[176px] shrink-0"
                    disabled={loading || !files.length || !consent}
                  >
                    {loading ? (
                      <>
                        <span
                          className="h-4 w-4 animate-spin rounded-full border-2 border-surface/30 border-t-surface"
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
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                  >
                    <span>{error}</span>
                    {error.toLowerCase().includes("kuota") && (
                      <button
                        type="button"
                        onClick={openPaywall}
                        className="btn-primary btn-sm"
                      >
                        Top up
                      </button>
                    )}
                  </div>
                )}

                {result?.errors?.length ? (
                  <ul className="mt-3 space-y-1 rounded-lg border border-caution/25 bg-caution-soft px-3.5 py-2.5 text-xs text-caution">
                    {result.errors.map((item, index) => (
                      <li key={`${item.filename}-${index}`}>
                        <strong className="font-medium text-ink">{item.filename}:</strong> {item.message}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </form>
            </div>

            {!result && (
              <div className="relative z-10 lg:pt-2">
                <HeroMatrixPreview />
              </div>
            )}
          </div>
        </section>

        {result && (
          <div className="mx-auto w-full max-w-[1600px] px-4 pb-14 sm:px-6 lg:px-8">
            <MatrixTable
              papers={result.papers}
              jobId={result.job_id}
              generatedAt={result.generated_at}
              processed={result.processed}
              requested={result.requested}
              processingMs={result.processing_ms}
              onExport={handleExport}
              exporting={exporting}
              onDeleteData={openPrivacy}
            />
          </div>
        )}

        {/* Benchmark Ledger */}
        <section id="benchmark" className="scroll-mt-20 border-t border-hairline bg-surface py-12 sm:py-16">
          <div className="container-page">
            <div className="grid items-start gap-8 lg:grid-cols-[0.82fr_1.18fr]">
              <div>
                <h2 className="font-display text-2xl font-normal tracking-[-0.02em] text-ink sm:text-3xl">
                  ML Benchmark
                </h2>
                <p className="mt-2 text-sm text-secondary">
                  Official test splits · doc-disjoint · zero leakage.
                </p>

                <div className="mt-5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2.5">
                    <span className="text-secondary">Metrics &amp; CM PNGs</span>
                    <code className="inline-block whitespace-nowrap rounded-md border border-hairline bg-canvas px-2 py-0.5 font-mono text-xs text-ink">
                      ml/artifacts/metrics.json
                    </code>
                  </div>
                  <div className="flex items-center justify-between gap-2 pb-1">
                    <span className="text-secondary">Smoke check (&lt;5s CPU)</span>
                    <code className="inline-block whitespace-nowrap rounded-md border border-hairline bg-canvas px-2 py-0.5 font-mono text-xs text-ink">
                      python ml/train_benchmark.py --mode smoke
                    </code>
                  </div>
                </div>
              </div>

              <div className="surface-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-raised px-4 py-2.5">
                  <span className="font-mono text-xs text-secondary">{activeBenchmark.meta}</span>
                  <div className="inline-flex rounded-lg border border-hairline bg-surface p-0.5" role="group" aria-label="Benchmark dataset">
                    {(
                      [
                        ["pubmed", "PubMed 20k RCT"],
                        ["csabstruct", "CSAbstruct"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setBenchmarkTab(key)}
                        aria-pressed={benchmarkTab === key}
                        className={`min-h-[30px] cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors duration-150 ease-archival ${
                          benchmarkTab === key
                            ? "bg-pine text-surface"
                            : "text-secondary hover:text-ink"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-hairline">
                  {activeBenchmark.rows.map((row) => (
                    <div key={row.name} className={`px-4 py-3 ${row.highlight ? "bg-pine-soft/55" : "bg-surface"}`}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-sm font-medium text-ink">{row.name}</p>
                        <div className="tabular flex items-center gap-2 font-mono text-xs font-medium text-ink">
                          <span>Acc {row.acc.toFixed(2)}%</span>
                          <span className="text-muted">·</span>
                          <span className="text-pine">mF1 {row.mf1.toFixed(2)}%</span>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
                          <div
                            className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-archival ${
                              row.highlight ? "bg-pine" : "bg-pine/55"
                            }`}
                            style={{ transform: `scaleX(${row.acc / 100})` }}
                          />
                        </div>
                        <span className="shrink-0 rounded-md border border-hairline bg-canvas px-2 py-0.5 font-mono text-[11px] text-secondary">
                          {row.tag}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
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
            <button type="button" onClick={openPaywall} className="cursor-pointer transition-colors hover:text-ink hover:underline">
              Paket ({formatIDR(config.pack_price_idr)})
            </button>
            <button type="button" onClick={openPrivacy} className="cursor-pointer transition-colors hover:text-ink hover:underline">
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

      <PaywallModal
        open={paywallOpen}
        onClose={closePaywall}
        balance={balance}
        pack={pack}
        onRedeemed={onRedeemed}
      />
      <PrivacyModal open={privacyOpen} onClose={closePrivacy} onDeleted={onDeleted} />

      <div aria-live="polite" aria-atomic="true" className="pointer-events-none fixed bottom-5 left-1/2 z-[60] -translate-x-1/2">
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
