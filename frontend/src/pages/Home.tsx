import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import { Link } from "react-router-dom";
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

const PREVIEW_SAMPLES = {
  id: {
    title: "Evaluasi Problem-Based Learning pada Mahasiswa Keperawatan",
    meta: "Pratiwi & Santoso (2024) · 9p · ID",
    cells: [
      {
        role: "OBJECTIVE",
        quote: "Penelitian ini bertujuan menganalisis pengaruh problem-based learning terhadap kemampuan berpikir kritis mahasiswa tingkat akhir.",
        page: 1,
        conf: 93,
      },
      {
        role: "METHODS",
        quote: "Desain kuasi-eksperimen pretest-posttest diterapkan pada 124 responden dengan uji Wilcoxon signed-rank.",
        page: 3,
        conf: 91,
      },
      {
        role: "RESULTS",
        quote: "Skor berpikir kritis kelompok intervensi meningkat signifikan sebesar 18,4% (p < 0,001) dibanding kontrol.",
        page: 5,
        conf: 95,
      },
    ],
  },
  en: {
    title: "Structured Triage for Multi-Center Randomized Clinical Reviews",
    meta: "Chen, Patel & Kim (2024) · 12p · EN",
    cells: [
      {
        role: "OBJECTIVE",
        quote: "We evaluated whether extractive sentence classification reduces manual screening time without altering citation fidelity.",
        page: 1,
        conf: 92,
      },
      {
        role: "METHODS",
        quote: "A blind crossover audit across 180 PubMed RCT articles compared verbatim extraction against standard dual review.",
        page: 3,
        conf: 90,
      },
      {
        role: "RESULTS",
        quote: "Extractive triage achieved 93.25% accuracy (macro-F1 88.38%) and cut screening time by 41% (p < 0.001).",
        page: 6,
        conf: 96,
      },
    ],
  },
} as const;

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

function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pine-900 text-white shadow-sm">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M6 3.75h8.25L18 7.5v12.75H6V3.75Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d="M14 3.75V7.5h4M9 11h6M9 14h6M9 17h3.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
        <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-paper bg-amber-500" />
      </span>
      <span className="min-w-0 leading-none">
        <span className="block whitespace-nowrap font-display text-base font-bold tracking-tight text-pine-950 sm:text-lg">
          SaringRiset<span className="text-pine-600"> AI</span>
        </span>
      </span>
    </span>
  );
}

function OutputPreview() {
  const [sampleLang, setSampleLang] = useState<"id" | "en">("id");
  const sample = PREVIEW_SAMPLES[sampleLang];

  return (
    <div className="card overflow-hidden border-pine-900/15">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-pine-950 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
          <span className="text-xs font-bold text-white/90">Output Preview</span>
        </div>
        <div className="inline-flex rounded-lg bg-white/10 p-0.5" role="group" aria-label="Sample language">
          {(
            [
              ["id", "ID · SINTA"],
              ["en", "EN · PubMed"],
            ] as const
          ).map(([lang, label]) => (
            <button
              key={lang}
              type="button"
              onClick={() => setSampleLang(lang)}
              aria-pressed={sampleLang === lang}
              className={`min-h-[30px] cursor-pointer rounded-md px-2.5 text-xs font-bold transition-colors ${
                sampleLang === lang
                  ? "bg-white text-pine-950 shadow-sm"
                  : "text-white/80 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="border-b border-pine-900/10 bg-paper/70 px-4 py-3">
        <p className="font-display text-sm font-bold leading-snug text-pine-950">{sample.title}</p>
        <p className="mt-0.5 text-xs text-pine-900/70">{sample.meta}</p>
      </div>

      <div className="divide-y divide-pine-900/10 bg-white">
        {sample.cells.map((cell) => (
          <div key={cell.role} className="px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-bold tracking-wider text-pine-800">
                {cell.role}
              </span>
              <div className="flex items-center gap-1.5">
                <span className="tabular rounded bg-pine-950 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
                  [Hal. {cell.page}]
                </span>
                <span className="tabular rounded-full border border-pine-700/25 bg-pine-50 px-2 py-0.5 text-[11px] font-bold text-pine-900">
                  {cell.conf}%
                </span>
              </div>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-ink">“{cell.quote}”</p>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 bg-paper/50 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] font-bold tracking-wider text-pine-900/60">
              CONCLUSIONS
            </span>
            <span className="text-pine-900/60">—</span>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-pine-900">
            <span className="rounded bg-pine-900/10 px-2 py-0.5">.xlsx</span>
            <span className="rounded bg-pine-900/10 px-2 py-0.5">.docx</span>
          </div>
        </div>
      </div>
    </div>
  );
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
    setBalance({ free_remaining: 0, free_limit: config.free_pdf_limit, paid_credits: 0, total_remaining: 0 });
    void refreshCredits();
    showToast("Session data deleted");
  }, [config.free_pdf_limit, refreshCredits, showToast]);

  const remaining = balance?.total_remaining;
  const quotaExceeded = remaining !== undefined && files.length > remaining;
  const activeBenchmark = BENCHMARK_DATA[benchmarkTab];

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#upload"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-pine-950 focus:px-4 focus:py-2.5 focus:text-sm focus:font-bold focus:text-white focus:shadow-lift"
      >
        Skip to upload
      </a>

      <header className="sticky top-0 z-40 border-b border-pine-900/15 bg-paper/90 backdrop-blur-md">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <Link to="/" aria-label="SaringRiset AI">
            <Logo />
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-semibold text-pine-900/80 md:flex" aria-label="Main navigation">
            <a href="#upload" className="transition-colors hover:text-pine-950">
              Upload
            </a>
            <a href="#benchmark" className="transition-colors hover:text-pine-950">
              Benchmark
            </a>
            <button type="button" onClick={openPrivacy} className="cursor-pointer transition-colors hover:text-pine-950">
              Privasi
            </button>
            <Link
              to="/admin"
              onMouseEnter={preloadAdmin}
              onFocus={preloadAdmin}
              className="transition-colors hover:text-pine-950"
            >
              Admin
            </Link>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openPaywall}
              className="group tabular inline-flex min-h-[40px] min-w-[84px] shrink-0 cursor-pointer touch-manipulation items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-pine-900/15 bg-white px-3 py-2 text-xs font-bold text-pine-950 shadow-sm transition-[border-color,background-color,transform] duration-150 hover:border-pine-900/35 active:scale-[0.97] sm:min-w-[108px] sm:gap-2 sm:px-3.5"
              title="PDF quota · click to top up"
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${remaining === 0 ? "bg-amber-500" : "bg-pine-600"}`}
                aria-hidden="true"
              />
              {remaining === undefined ? (
                <span className="inline-block h-3 w-10 rounded bg-pine-900/10" aria-label="Loading quota" />
              ) : (
                <span>
                  {remaining} PDF<span className="hidden sm:inline"> left</span>
                </span>
              )}
              {balance && balance.paid_credits > 0 ? (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-950">
                  +{balance.paid_credits}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="btn-ghost btn-sm hidden sm:inline-flex"
            >
              Privasi &amp; Hapus
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-pine-900/15 bg-white text-pine-950 md:hidden"
            >
              {mobileMenuOpen ? (
                <svg viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                  <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M3.5 6h13M3.5 10h13M3.5 14h13" strokeLinecap="round" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="mobile-nav"
            aria-label="Mobile navigation"
            className="border-t border-pine-900/10 bg-paper px-4 pb-4 pt-2 md:hidden"
          >
            <div className="grid gap-1">
              <a
                href="#upload"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-bold text-pine-950 hover:bg-pine-50"
              >
                Upload PDF
              </a>
              <a
                href="#benchmark"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-bold text-pine-950 hover:bg-pine-50"
              >
                Benchmark
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setPrivacyOpen(true);
                }}
                className="flex min-h-[44px] cursor-pointer items-center rounded-xl px-3 text-left text-sm font-bold text-pine-950 hover:bg-pine-50"
              >
                Privasi &amp; Hapus Data
              </button>
              <Link
                to="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-bold text-pine-950 hover:bg-pine-50"
              >
                Admin
              </Link>
            </div>
          </nav>
        )}
      </header>

      {backendIssue && (
        <div className="border-b border-amber-600/25 bg-amber-50">
          <div className="container-page flex flex-wrap items-center justify-center gap-3 py-2 text-xs font-semibold text-amber-950">
            <span>API offline.</span>
            <button
              type="button"
              onClick={() => void refreshCredits()}
              className="rounded-lg border border-amber-700/30 bg-white px-2.5 py-1 text-xs font-bold text-amber-950 hover:bg-amber-100"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {/* Operate-first Workspace */}
        <section id="upload" className="relative scroll-mt-20 overflow-hidden">
          <div className="pointer-events-none absolute inset-0 bg-grid-paper bg-[size:36px_36px] opacity-45 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
          <div
            className={`container-page relative py-8 sm:py-12 ${
              result ? "max-w-4xl" : "grid items-start gap-8 lg:grid-cols-[1.08fr_0.92fr] lg:gap-10 lg:py-14"
            }`}
          >
            <div>
              <h1 className="font-display text-3xl font-bold leading-[1.08] tracking-tight text-pine-950 sm:text-5xl">
                Literature Matrix dari PDF,{" "}
                <span className="relative inline-block">
                  <span className="relative z-10">100% verbatim.</span>
                  <span
                    className="absolute inset-x-0 bottom-1 z-0 h-2.5 -rotate-1 bg-amber-400/70"
                    aria-hidden="true"
                  />
                </span>
              </h1>
              <p className="mt-3 text-sm font-medium text-pine-900/75 sm:text-base">
                Zero LLM · EN &amp; ID · <span className="font-mono font-bold text-pine-950">[Hal. X]</span> page anchors · export <span className="font-mono text-xs font-bold">.xlsx</span> / <span className="font-mono text-xs font-bold">.docx</span>
              </p>

              <form onSubmit={handleAnalyze} className="card mt-6 p-4 sm:p-5">
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={onDrop}
                  className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-[border-color,background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                    dragActive
                      ? "scale-[1.01] border-pine-600 bg-pine-50"
                      : "border-pine-900/20 bg-paper/70 hover:border-pine-900/35 hover:bg-pine-50/40"
                  }`}
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-pine-900 text-white shadow-sm">
                    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                      <path d="M12 16V4m0 0 4 4m-4-4L8 8" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15" strokeLinecap="round" />
                    </svg>
                  </div>
                  <p className="mt-3 text-sm font-extrabold text-pine-950">
                    Drop PDFs here
                  </p>
                  <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                    <span className="pill text-[11px]">Max {config.max_batch_files} PDF</span>
                    <span className="pill text-[11px]">≤{config.max_pdf_mb} MB</span>
                    <span className="pill text-[11px]">Text PDF · Auto-delete</span>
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
                    className="btn-ghost btn-sm mt-4 bg-white"
                    disabled={loading}
                  >
                    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true">
                      <path d="M10 2a1 1 0 0 1 1 1v6h6a1 1 0 1 1 0 2h-6v6a1 1 0 1 1-2 0v-6H3a1 1 0 1 1 0-2h6V3a1 1 0 0 1 1-1Z" />
                    </svg>
                    Pilih PDF
                  </button>
                </div>

                {fileError && (
                  <p role="alert" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-950">
                    {fileError}
                  </p>
                )}

                {files.length > 0 && (
                  <div className="mt-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p className="tabular text-xs font-bold text-pine-900/80">
                        {files.length} PDF · {formatBytes(totalBatchBytes)}
                      </p>
                      {files.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setFiles([]);
                            setFileError("");
                          }}
                          className="cursor-pointer text-xs font-bold text-red-800 underline underline-offset-2 hover:text-red-950"
                          disabled={loading}
                        >
                          Clear all
                        </button>
                      )}
                    </div>
                    <ul className="divide-y divide-pine-900/10 rounded-xl border border-pine-900/15 bg-white" aria-label="Selected PDFs">
                      {files.map((file, index) => (
                        <li
                          key={`${file.name}-${file.lastModified}-${index}`}
                          className="flex items-center gap-3 px-3 py-2"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-50 font-mono text-[11px] font-extrabold text-red-800">
                            PDF
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-pine-950">
                              {file.name}
                            </span>
                            <span className="tabular text-xs text-pine-900/65">{formatBytes(file.size)}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => removeFile(index)}
                            disabled={loading}
                            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-pine-900/65 transition-colors hover:bg-red-50 hover:text-red-800"
                            aria-label={`Remove ${file.name}`}
                          >
                            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                              <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
                            </svg>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {quotaExceeded && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/50 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-950">
                    <span className="tabular">
                      Butuh {files.length} kuota · tersisa {remaining} PDF.
                    </span>
                    <button
                      type="button"
                      onClick={() => setPaywallOpen(true)}
                      className="btn-accent btn-sm"
                    >
                      Top up {formatIDR(config.pack_price_idr)}
                    </button>
                  </div>
                )}

                <div className="mt-4 flex flex-col justify-between gap-3 border-t border-pine-900/10 pt-4 sm:flex-row sm:items-center">
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(event) => setConsent(event.target.checked)}
                      disabled={loading}
                      className="h-5 w-5 shrink-0 cursor-pointer rounded border-pine-900/30 text-pine-700 focus:ring-pine-600"
                    />
                    <span className="text-xs font-medium text-pine-900/85">
                      Setuju{" "}
                      <button
                        type="button"
                        onClick={() => setPrivacyOpen(true)}
                        className="cursor-pointer font-bold text-pine-950 underline decoration-pine-500 underline-offset-2"
                      >
                        UU PDP No. 27/2022
                      </button>{" "}
                      (local processing)
                    </span>
                  </label>

                  <button
                    type="submit"
                    className="btn-primary min-w-[176px] shrink-0 px-5"
                    disabled={loading || !files.length || !consent}
                  >
                    {loading ? (
                      <>
                        <span
                          className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                          aria-hidden="true"
                        />
                        Analyzing {files.length} PDF…
                      </>
                    ) : (
                      <>
                        Generate Matrix
                        <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true">
                          <path d="M10.7 3.3a1 1 0 0 0-1.4 1.4L13.6 9H3a1 1 0 1 0 0 2h10.6l-4.3 4.3a1 1 0 0 0 1.4 1.4l6-6a1 1 0 0 0 0-1.4l-6-6Z" />
                        </svg>
                      </>
                    )}
                  </button>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900"
                  >
                    <span>{error}</span>
                    {error.toLowerCase().includes("kuota") && (
                      <button
                        type="button"
                        onClick={() => setPaywallOpen(true)}
                        className="btn-accent btn-sm"
                      >
                        Top up
                      </button>
                    )}
                  </div>
                )}

                {result?.errors?.length ? (
                  <ul className="mt-3 space-y-1 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                    {result.errors.map((item, index) => (
                      <li key={`${item.filename}-${index}`}>
                        <strong>{item.filename}:</strong> {item.message}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </form>
            </div>

            {!result && (
              <div className="lg:pt-2">
                <OutputPreview />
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

        {/* Benchmark */}
        <section id="benchmark" className="scroll-mt-20 border-t border-pine-900/15 bg-white/70 py-12 sm:py-16">
          <div className="container-page">
            <div className="grid items-start gap-8 lg:grid-cols-[0.82fr_1.18fr]">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-pine-950 sm:text-3xl">
                  ML Benchmark
                </h2>
                <p className="mt-2 text-sm text-pine-900/75">
                  Official test splits · doc-disjoint · zero leakage.
                </p>

                <div className="mt-5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2 border-b border-pine-900/10 pb-2">
                    <span className="font-semibold text-pine-900/75">Metrics &amp; CM PNGs</span>
                    <code className="inline-block whitespace-nowrap rounded bg-white px-1.5 py-0.5 font-mono text-xs text-pine-950 ring-1 ring-pine-900/15">
                      ml/artifacts/metrics.json
                    </code>
                  </div>
                  <div className="flex items-center justify-between gap-2 pb-1">
                    <span className="font-semibold text-pine-900/75">Smoke check (&lt;5s CPU)</span>
                    <code className="inline-block whitespace-nowrap rounded bg-white px-1.5 py-0.5 font-mono text-xs text-pine-950 ring-1 ring-pine-900/15">
                      python ml/train_benchmark.py --mode smoke
                    </code>
                  </div>
                </div>
              </div>

              <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-pine-950 px-4 py-2.5">
                  <span className="text-xs font-bold text-white/90">{activeBenchmark.meta}</span>
                  <div className="inline-flex rounded-lg bg-white/10 p-0.5" role="group" aria-label="Benchmark dataset">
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
                        className={`min-h-[30px] cursor-pointer rounded-md px-2.5 text-xs font-bold transition-colors ${
                          benchmarkTab === key
                            ? "bg-white text-pine-950 shadow-sm"
                            : "text-white/80 hover:text-white"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-pine-900/10">
                  {activeBenchmark.rows.map((row) => (
                    <div key={row.name} className={`px-4 py-3 ${row.highlight ? "bg-pine-50/55" : "bg-white"}`}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-sm font-bold text-pine-950">{row.name}</p>
                        <div className="tabular flex items-center gap-2 font-mono text-xs font-bold text-pine-950">
                          <span>Acc {row.acc.toFixed(2)}%</span>
                          <span className="text-pine-900/40">·</span>
                          <span className="text-pine-800">mF1 {row.mf1.toFixed(2)}%</span>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-pine-900/10">
                          <div
                            className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] ${row.highlight ? "bg-pine-700" : "bg-pine-500"}`}
                            style={{ transform: `scaleX(${row.acc / 100})` }}
                          />
                        </div>
                        <span className="shrink-0 rounded-full border border-pine-900/15 bg-white px-2 py-0.5 text-[11px] font-bold text-pine-900">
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

      <footer className="border-t border-pine-900/15 bg-pine-950 text-white">
        <div className="container-page flex flex-col items-start justify-between gap-4 py-6 text-xs text-white/80 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-display text-sm font-bold text-white">SaringRiset AI</span>
            <span className="text-white/40">·</span>
            <span>UU PDP No. 27/2022</span>
            <span className="text-white/40">·</span>
            <span>Zero LLM API</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-semibold">
            <button type="button" onClick={() => setPaywallOpen(true)} className="cursor-pointer hover:text-white hover:underline">
              Paket ({formatIDR(config.pack_price_idr)})
            </button>
            <button type="button" onClick={() => setPrivacyOpen(true)} className="cursor-pointer hover:text-white hover:underline">
              Privasi &amp; Hapus
            </button>
            <Link
              to="/admin"
              onMouseEnter={preloadAdmin}
              onFocus={preloadAdmin}
              className="hover:text-white hover:underline"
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
            className="animate-toast-in rounded-full border border-white/15 bg-pine-950 px-4 py-2.5 text-xs font-bold text-white shadow-lift"
          >
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}
