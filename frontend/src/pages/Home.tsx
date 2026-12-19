import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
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
import BenchmarkSection from "../components/BenchmarkSection";
import BrandMark from "../components/BrandMark";
import HeroMatrixPreview from "../components/HeroMatrixPreview";
import HistoryDrawer from "../components/HistoryDrawer";
import LanguageSwitcher from "../components/LanguageSwitcher";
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
  getJob,
  getModels,
  getPublicConfig,
  getUserToken,
  setUserToken,
  type AnalyzeResponse,
  type Balance,
  type CreditsResponse,
  type ExportFormat,
  type ModelOption,
  type Pack,
  type PublicConfig,
  type UserAccount,
} from "../lib/api";
import { useLanguage } from "../lib/i18n";
import { getPreferredModel } from "../lib/preferences";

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

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Home() {
  const { t, pageTag } = useLanguage();
  const h = t.home;
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [config, setConfig] = useState<PublicConfig>(DEFAULT_CONFIG);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [models, setModels] = useState<ModelOption[]>(FALLBACK_MODELS);
  const [selectedModel, setSelectedModel] = useState<string>(() => getPreferredModel());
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
    document.title = h.documentTitle;
  }, [h.documentTitle]);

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
    const jobParam = searchParams.get("job");
    if (!jobParam) return;
    let cancelled = false;
    getJob(jobParam)
      .then((detail) => {
        if (cancelled) return;
        setResult(detail.result);
        setSearchParams({}, { replace: true });
      })
      .catch(() => {
        if (!cancelled) setSearchParams({}, { replace: true });
      });
    return () => {
      cancelled = true;
    };
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const hash = location.hash.replace(/^#/, "");
    if (!hash) return;
    const timer = window.setTimeout(() => {
      document.getElementById(hash)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [location.hash]);

  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => {
      document.getElementById("matrix")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [result]);

  const openPaywall = useCallback(() => setPaywallOpen(true), []);
  const openPrivacy = useCallback(() => setPrivacyOpen(true), []);
  const openHistory = useCallback(() => setHistoryOpen(true), []);
  const closePaywall = useCallback(() => setPaywallOpen(false), []);
  const closePrivacy = useCallback(() => setPrivacyOpen(false), []);
  const closeHistory = useCallback(() => setHistoryOpen(false), []);

  const totalBatchBytes = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);

  function addFiles(incoming: FileList | File[]) {
    if (isQuotaExhausted) {
      setFileError(
        isPaywallMode ? h.errQuotaExhaustedPaywall : h.errQuotaExhausted,
      );
      return;
    }

    const candidates = Array.from(incoming);
    const accepted: File[] = [];
    const rejected: string[] = [];
    let tooLarge = false;

    for (const file of candidates) {
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (!isPdf) {
        rejected.push(h.errNotPdf(file.name));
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

    const hardStagingCap = Math.max(config.max_batch_files * 3, 30);
    let staged = merged;
    if (merged.length > hardStagingCap) {
      staged = merged.slice(0, hardStagingCap);
      rejected.push(h.errStagingCap(hardStagingCap, merged.length));
    }

    if (rejected.length) {
      setFileError(rejected.slice(0, 3).join("; "));
    } else if (tooLarge) {
      setFileError(h.errMaxSize(config.max_pdf_mb));
    } else {
      setFileError("");
    }
    setFiles(staged);
  }

  function trimToQuota() {
    setFiles((current) => current.slice(0, effectiveQuota));
    setFileError("");
    setError("");
  }

  function onFileInput(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) addFiles(event.target.files);
    event.target.value = "";
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    if (isQuotaExhausted) {
      setFileError(
        isPaywallMode ? h.errQuotaExhaustedPaywall : h.errQuotaExhausted,
      );
      return;
    }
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
      setError(h.errNeedFile);
      return;
    }
    if (isQuotaExhausted) {
      setError(
        isPaywallMode ? h.errQuotaExhaustedPaywall : h.errQuotaExhausted,
      );
      if (config.paywall_enabled) setPaywallOpen(true);
      return;
    }
    if (isOverQuota) {
      setError(
        isOverCreditQuota
          ? h.errOverCreditQuota(files.length, quotaRemaining, overflowCount, isPaywallMode)
          : h.errOverBatchQuota(files.length, effectiveQuota, overflowCount),
      );
      return;
    }
    if (!consent) {
      setError(h.errNeedConsent);
      return;
    }
    setLoading(true);
    try {
      const response = await analyzePdfs(files, consent, selectedModel);
      setResult(response);
      setBalance(response.balance);
      setFiles([]);
      if (response.paywall && config.paywall_enabled) {
        setError(h.errPartialQuota);
      }
      showToast(h.toastMatrixReady(response.processed));
    } catch (caught) {
      if (caught instanceof ApiError) {
        if (caught.status === 402 && config.paywall_enabled) {
          setPaywallOpen(true);
          setError(h.errPaywall402);
          void refreshBackendState();
        } else {
          setError(caught.message);
        }
      } else {
        setError(h.errRequestFailed);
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
        showToast(h.toastSampleReady(response.processed, selectedModel));
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : h.errSampleFailed);
      } finally {
        setSampleLoading(null);
      }
    },
    [loading, sampleLoading, selectedModel, showToast, h],
  );

  const handleExport = useCallback(
    async (format: ExportFormat) => {
      if (!result) return;
      setExporting(format);
      setError("");
      try {
        await exportMatrix(format, result.papers, result.job_id);
        showToast(h.toastDownloaded(format));
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : h.errExportFailed);
      } finally {
        setExporting(null);
      }
    },
    [result, showToast, h],
  );

  const onRedeemed = useCallback(
    (response: CreditsResponse) => {
      setBalance(response.balance);
      showToast(h.toastCreditsAvailable(response.balance.total_remaining));
    },
    [showToast, h],
  );

  const onDeleted = useCallback(() => {
    setResult(null);
    setFiles([]);
    setError("");
    void refreshBackendState();
    showToast(h.toastSessionDeleted);
  }, [refreshBackendState, showToast, h]);

  const isPaywallMode = config.paywall_enabled;
  const freeLimit = balance?.free_limit ?? config.free_pdf_limit;
  const freeRemaining = balance?.free_remaining ?? config.free_pdf_limit;
  const paidCredits = balance?.paid_credits ?? 0;
  const remaining = balance?.total_remaining;
  const quotaRemaining = remaining ?? config.free_pdf_limit;
  const totalCreditPool = Math.max(freeLimit + paidCredits, quotaRemaining, 1);
  const batchLimit = config.max_batch_files;
  const effectiveQuota = Math.min(quotaRemaining, batchLimit);
  const remainingAfterSelection = Math.max(0, effectiveQuota - files.length);
  const isQuotaExhausted = quotaRemaining <= 0;
  const isOverCreditQuota = files.length > quotaRemaining;
  const isOverBatchLimit = files.length > batchLimit;
  const isOverQuota = files.length > effectiveQuota;
  const overflowCount = Math.max(0, files.length - effectiveQuota);
  const usedCredits = Math.max(0, totalCreditPool - quotaRemaining);
  const quotaUsagePct =
    totalCreditPool > 0
      ? Math.min(100, Math.round(((usedCredits + files.length) / totalCreditPool) * 100))
      : 100;
  const isQuotaFull = !isOverQuota && effectiveQuota > 0 && files.length === effectiveQuota;
  const busy = loading || sampleLoading !== null;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <a
        href="#upload"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-pine focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-surface focus:shadow-modal"
      >
        {t.common.skipToUpload}
      </a>

      {/* Quiet archival header */}
      <header className="sticky top-0 z-40 border-b border-hairline bg-canvas/95 backdrop-blur-sm">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <Link to="/" aria-label="SaringRiset AI" className="shrink-0">
            <BrandMark />
          </Link>

          <nav className="hidden items-center gap-5 whitespace-nowrap text-sm text-secondary lg:flex xl:gap-6" aria-label={t.nav.mainAria}>
            <a href="#upload" className="transition-colors duration-150 ease-archival hover:text-ink">
              {t.nav.upload}
            </a>
            <a href="#benchmark" className="transition-colors duration-150 ease-archival hover:text-ink">
              {t.nav.benchmark}
            </a>
            <Link
              to="/manual"
              onMouseEnter={() => { void import("./Manual"); }}
              onFocus={() => { void import("./Manual"); }}
              className="transition-colors duration-150 ease-archival hover:text-ink"
            >
              {t.nav.manual}
            </Link>
            <button
              type="button"
              onClick={openPrivacy}
              className="cursor-pointer transition-colors duration-150 ease-archival hover:text-ink"
            >
              {t.nav.privacy}
            </button>
            <Link
              to="/admin"
              onMouseEnter={() => { void import("./Admin"); }}
              onFocus={() => { void import("./Admin"); }}
              className="transition-colors duration-150 ease-archival hover:text-ink"
            >
              {t.nav.admin}
            </Link>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {config.paywall_enabled && (
              <button
                type="button"
                onClick={openPaywall}
                className="tabular inline-flex h-9 min-w-[88px] shrink-0 cursor-pointer touch-manipulation items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-hairline bg-surface px-3 font-mono text-xs text-ink transition-[border-color,background-color,transform] duration-150 ease-archival hover:border-hairline-strong hover:bg-raised active:scale-[0.97] sm:min-w-[112px]"
                title={t.nav.quotaBadgeTitle}
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${remaining === 0 ? "bg-caution" : "bg-positive"}`}
                  aria-hidden="true"
                />
                {remaining === undefined ? (
                  <span className="inline-block h-3 w-10 rounded bg-raised" aria-label={t.nav.loadingQuota} />
                ) : (
                  <span>
                    {remaining} PDF<span className="hidden sm:inline"> {t.nav.quotaLeft}</span>
                  </span>
                )}
                {balance && balance.paid_credits > 0 ? (
                  <span className="text-pine">+{balance.paid_credits}</span>
                ) : null}
              </button>
            )}

            <LanguageSwitcher variant="navbar" withDivider />

            <button
              type="button"
              onClick={openHistory}
              className="btn-secondary btn-nav hidden whitespace-nowrap sm:inline-flex"
              title={t.nav.myMatricesTitle}
            >
              <FolderClock size={14} strokeWidth={1.6} aria-hidden="true" />
              <span>{t.nav.myMatrices}</span>
            </button>

            {user ? (
              <Link
                to="/account"
                className="btn-secondary btn-nav hidden whitespace-nowrap lg:inline-flex"
                title={t.nav.accountTitle}
              >
                <User size={14} strokeWidth={1.6} aria-hidden="true" />
                <span className="max-w-[116px] truncate">{user.display_name}</span>
              </Link>
            ) : (
              <Link to="/login" className="btn-secondary btn-nav hidden whitespace-nowrap lg:inline-flex">
                <User size={14} strokeWidth={1.6} aria-hidden="true" />
                {t.nav.signIn}
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav"
              aria-label={mobileMenuOpen ? t.nav.closeMenu : t.nav.openMenu}
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-hairline bg-surface text-ink lg:hidden"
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
            aria-label={t.nav.mobileAria}
            className="border-t border-hairline bg-surface px-4 pb-4 pt-2 lg:hidden"
          >
            <div className="grid gap-1 text-sm">
              <a
                href="#upload"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                {t.nav.uploadPdf}
              </a>
              <a
                href="#benchmark"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                {t.nav.benchmark}
              </a>
              <Link
                to="/manual"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                {t.nav.manualFull}
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setHistoryOpen(true);
                }}
                className="flex min-h-[44px] cursor-pointer items-center rounded-lg px-3 text-left font-medium text-ink hover:bg-raised"
              >
                {user ? `${t.nav.myMatrices} (${user.display_name})` : t.nav.myMatrices}
              </button>
              {user ? (
                <Link
                  to="/account"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-pine-ink hover:bg-raised"
                >
                  {t.nav.accountLabel} ({user.display_name})
                </Link>
              ) : (
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-pine-ink hover:bg-raised"
                >
                  {t.nav.signInOrCreate}
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setPrivacyOpen(true);
                }}
                className="flex min-h-[44px] cursor-pointer items-center rounded-lg px-3 text-left font-medium text-ink hover:bg-raised"
              >
                {t.nav.privacyAndDelete}
              </button>
              <Link
                to="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 font-medium text-ink hover:bg-raised"
              >
                {t.nav.admin}
              </Link>
            </div>
          </nav>
        )}
      </header>

      {backendIssue && (
        <div className="border-b border-caution/20 bg-caution-soft">
          <div className="container-page flex flex-wrap items-center justify-center gap-3 py-2 text-xs font-medium text-caution">
            <span>{h.apiOffline}</span>
            <button
              type="button"
              onClick={() => void refreshBackendState()}
              className="rounded-md border border-caution/30 bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-raised"
            >
              {t.common.retry}
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {/* 1. Archival Storytelling Hero */}
        <section id="overview" className="relative overflow-hidden border-b border-hairline bg-canvas">
          <div className="container-page relative pt-10 pb-12 sm:pt-14 sm:pb-16 lg:pt-16">
            {/* Upper hero band: headline on left, unoccluded editorial illustration on right */}
            <div className="relative">
              <div
                className="pointer-events-none absolute -top-10 -right-2 hidden h-[485px] w-[55%] max-w-[700px] overflow-hidden lg:block xl:-top-10 xl:right-0 xl:h-[500px]"
                aria-hidden="true"
                style={{
                  maskImage: "linear-gradient(to right, transparent 0%, #000 16%)",
                  WebkitMaskImage: "linear-gradient(to right, transparent 0%, #000 16%)",
                }}
              >
                <img
                  src="/hero-desk.jpg"
                  alt=""
                  width={1408}
                  height={768}
                  className="absolute -right-[6%] -top-[114px] w-[216%] max-w-none select-none opacity-40 mix-blend-multiply"
                />
              </div>

              <div className="relative z-10 max-w-2xl animate-fade-up lg:py-2">
                <h1 className="font-display text-[40px] font-normal leading-[1.04] tracking-[-0.025em] text-ink sm:text-[54px] lg:text-[62px]">
                  {h.heroTitle}
                </h1>
                <p className="mt-5 max-w-[36rem] text-base leading-[1.6] text-secondary sm:text-lg">
                  {h.heroBodyBefore}{" "}
                  <span className="folio-tag">{pageTag(1).replace("1", "X")}</span>{" "}
                  {h.heroBodyAfter}
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <a href="#upload" className="btn-primary btn-hero">
                    {h.heroPrimaryCta}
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
                        {h.heroSampleLoading}
                      </>
                    ) : (
                      <>
                        <Play size={14} strokeWidth={1.75} className="text-pine" aria-hidden="true" />
                        {h.heroSecondaryCta}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Full-width rising interactive product preview */}
            <div className="relative z-10 mt-10 lg:mt-12">
              <HeroMatrixPreview />
            </div>

            {/* Quiet 4-column proof & ethical ledger */}
            <dl className="mt-8 grid grid-cols-2 divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-surface lg:grid-cols-4 lg:divide-x lg:divide-y-0">
              {h.ledger.map((item, idx) => (
                <div
                  key={item.label}
                  className={`p-4 sm:p-5 ${
                    idx % 2 === 1 ? "border-l border-hairline lg:border-l-0" : ""
                  }`}
                >
                  <dt className="text-xs font-medium text-secondary">{item.label}</dt>
                  <dd className="tabular mt-1.5 font-display text-2xl font-normal leading-none text-ink">
                    {item.figure}
                  </dd>
                  <p className="mt-2 text-xs leading-relaxed text-muted">{item.detail}</p>
                </div>
              ))}
            </dl>

            {/* Branded archival SVG pipeline diagram */}
            <div className="mt-6">
              <PipelineDiagram />
            </div>
          </div>
        </section>

        {/* 2. Upload Workbench */}
        <section id="upload" className="scroll-mt-20 py-10 sm:py-14">
          <div className="container-page max-w-4xl">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <h2 className="font-display text-2xl font-normal tracking-[-0.02em] text-ink sm:text-3xl">
                  {h.workbenchTitle}
                </h2>
                <p className="mt-1 text-sm text-secondary">
                  {h.workbenchSubtitle(config.max_batch_files)}
                </p>
              </div>
              <span className="font-mono text-xs text-muted">
                {h.workbenchMeta}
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
                    {h.modelSelectorLabel}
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
                    <span>
                      {(h.modelDescriptions as Record<string, string>)[activeModelMeta.id] ??
                        activeModelMeta.description}
                    </span>
                    <span className="font-mono text-muted">{activeModelMeta.algorithm}</span>
                  </div>
                )}
              </div>

              {/* Upload Quota Status Strip */}
              <div
                className={`mb-4 rounded-xl border p-3.5 transition-colors duration-150 ease-archival ${
                  isOverQuota || isQuotaExhausted
                    ? "border-danger/35 bg-danger-soft/50"
                    : isQuotaFull || (quotaRemaining === 1 && !isOverQuota)
                      ? "border-caution/30 bg-caution-soft/45"
                      : "border-hairline bg-canvas"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        isOverQuota || isQuotaExhausted
                          ? "bg-danger"
                          : isQuotaFull || (quotaRemaining === 1 && !isOverQuota)
                            ? "bg-caution"
                            : "bg-positive"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium text-ink">{h.quotaTitle}</span>
                    <span className="font-mono text-[11px] text-muted">
                      {h.quotaMeta(freeRemaining, freeLimit, paidCredits, batchLimit)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <span className="tabular font-mono text-xs font-medium">
                      {isOverQuota ? (
                        <span className="text-danger">
                          {h.quotaOverBadge(quotaRemaining, overflowCount)}
                        </span>
                      ) : (
                        <span
                          className={
                            isQuotaExhausted
                              ? "text-danger"
                              : isQuotaFull
                                ? "text-caution"
                                : "text-ink"
                          }
                        >
                          {h.quotaLeftBadge(quotaRemaining, totalCreditPool, files.length)}
                        </span>
                      )}
                    </span>

                    {isPaywallMode && (
                      <button
                        type="button"
                        onClick={openPaywall}
                        className={
                          isQuotaExhausted || isOverCreditQuota
                            ? "btn-primary btn-sm"
                            : "btn-secondary btn-sm"
                        }
                      >
                        {h.topUp}
                      </button>
                    )}
                  </div>
                </div>

                <div
                  className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-raised"
                  role="progressbar"
                  aria-label={h.quotaProgressAria}
                  aria-valuenow={Math.min(usedCredits + files.length, totalCreditPool)}
                  aria-valuemin={0}
                  aria-valuemax={totalCreditPool}
                >
                  <div
                    className={`h-full rounded-full transition-[width,background-color] duration-200 ease-archival ${
                      isOverQuota || isQuotaExhausted
                        ? "bg-danger"
                        : isQuotaFull
                          ? "bg-caution"
                          : "bg-pine"
                    }`}
                    style={{ width: `${quotaUsagePct}%` }}
                  />
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span
                    className={
                      isOverQuota || isQuotaExhausted
                        ? "font-medium text-danger"
                        : "text-secondary"
                    }
                  >
                    {isQuotaExhausted
                      ? isPaywallMode
                        ? h.quotaExhaustedPaywall
                        : h.quotaExhausted
                      : isOverQuota
                        ? h.quotaOverDetail(files.length, overflowCount)
                        : files.length > 0
                          ? h.quotaSelectedDetail(files.length, remainingAfterSelection)
                          : h.quotaAvailableDetail(effectiveQuota)}
                  </span>
                  <span className="tabular font-mono text-muted">
                    {files.length > 0
                      ? h.quotaSelectedCounter(files.length, effectiveQuota)
                      : h.quotaGeneratedCounter(usedCredits, totalCreditPool)}
                  </span>
                </div>
              </div>

              {/* PDF Dropzone */}
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!isQuotaExhausted) setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={onDrop}
                className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-[border-color,background-color,transform] duration-150 ease-archival ${
                  isOverQuota || isQuotaExhausted
                    ? "border-danger/45 bg-danger-soft/20"
                    : dragActive
                      ? "scale-[1.01] border-pine bg-pine-soft/70"
                      : "border-hairline-strong bg-canvas/70 hover:border-pine/45 hover:bg-pine-soft/25"
                }`}
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  disabled={busy || isQuotaExhausted}
                  onChange={onFileInput}
                  className="sr-only"
                  aria-label={h.selectPdfAria}
                />
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={busy || isQuotaExhausted}
                  className="btn-hero btn-primary px-6"
                >
                  <Upload size={17} strokeWidth={1.75} aria-hidden="true" />
                  {files.length ? h.addMorePdfBtn : h.uploadPdfBtn}
                </button>
                {isQuotaExhausted ? (
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5 text-sm">
                    <span className="font-medium text-danger">{h.dropzoneExhausted}</span>
                    {isPaywallMode && (
                      <button type="button" onClick={openPaywall} className="btn-primary btn-sm">
                        {h.topUpCredits}
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-secondary">{h.dropzoneHint}</p>
                )}
                <p className="mt-1.5 font-mono text-xs text-muted">
                  {h.dropzoneMeta(freeLimit, config.max_pdf_mb)}
                </p>
              </div>

              {/* Bundled quick-sample runner */}
              <div className="mt-3 flex flex-col justify-between gap-2.5 rounded-xl border border-hairline bg-canvas px-4 py-3 sm:flex-row sm:items-center">
                <span className="text-xs text-secondary">{h.sampleHint}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSample("both")}
                    className="btn-secondary btn-sm whitespace-nowrap"
                    disabled={busy}
                  >
                    <Play size={13} strokeWidth={1.75} aria-hidden="true" />
                    {sampleLoading === "both" ? h.loadingEllipsis : h.runBothSample}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSample("id")}
                    className="btn-secondary btn-sm whitespace-nowrap font-mono"
                    disabled={busy}
                  >
                    {sampleLoading === "id" ? "…" : h.sampleId}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSample("en")}
                    className="btn-secondary btn-sm whitespace-nowrap font-mono"
                    disabled={busy}
                  >
                    {sampleLoading === "en" ? "…" : h.sampleEn}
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

              {isOverQuota && (
                <div
                  role="alert"
                  className="mt-3 flex flex-col justify-between gap-3 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      size={16}
                      strokeWidth={1.6}
                      className="mt-0.5 shrink-0 text-danger"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-medium text-ink">{h.overQuotaTitle(overflowCount)}</p>
                      <p className="mt-0.5 text-secondary">
                        {isQuotaExhausted
                          ? h.overQuotaBodyExhausted(isPaywallMode)
                          : isOverCreditQuota && isOverBatchLimit
                            ? h.overQuotaBodyBoth(files.length, quotaRemaining, batchLimit, overflowCount)
                            : isOverCreditQuota
                              ? h.overQuotaBodyCredit(files.length, quotaRemaining, overflowCount, isPaywallMode)
                              : h.overQuotaBodyBatch(files.length, effectiveQuota, overflowCount)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {effectiveQuota > 0 && (
                      <button
                        type="button"
                        onClick={trimToQuota}
                        disabled={busy}
                        className="btn-secondary btn-sm whitespace-nowrap"
                      >
                        {h.trimToQuota(effectiveQuota)}
                      </button>
                    )}
                    {isPaywallMode && isOverCreditQuota && (
                      <button type="button" onClick={openPaywall} className="btn-primary btn-sm whitespace-nowrap">
                        {h.topUpPrice(formatIDR(config.pack_price_idr))}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {files.length > 0 && (
                <div className="mt-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p
                      className={`tabular font-mono text-xs ${
                        isOverQuota ? "font-medium text-danger" : "text-secondary"
                      }`}
                    >
                      {files.length} / {effectiveQuota} PDF · {formatBytes(totalBatchBytes)}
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
                        {h.clearAll}
                      </button>
                    )}
                  </div>
                  <ul
                    className="divide-y divide-hairline rounded-lg border border-hairline bg-canvas"
                    aria-label={h.selectedPdfsAria}
                  >
                    {files.map((file, index) => {
                      const isExcessRow = index >= effectiveQuota;
                      return (
                        <li
                          key={`${file.name}-${file.lastModified}-${index}`}
                          className={`flex items-center gap-3 px-3 py-2 ${
                            isExcessRow ? "bg-danger-soft/45" : ""
                          }`}
                        >
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                              isExcessRow ? "bg-danger-soft text-danger" : "bg-pine-soft text-pine"
                            }`}
                          >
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
                          {isExcessRow && (
                            <span className="shrink-0 whitespace-nowrap rounded bg-danger-soft px-2 py-0.5 font-mono text-[11px] font-medium text-danger">
                              {h.exceedsQuota}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeFile(index)}
                            disabled={busy}
                            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted transition-colors duration-150 ease-archival hover:bg-danger-soft hover:text-danger"
                            aria-label={h.removeFileAria(file.name)}
                          >
                            <X size={15} strokeWidth={1.6} aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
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
                    {h.consentPrefix}{" "}
                    <button
                      type="button"
                      onClick={openPrivacy}
                      className="cursor-pointer font-medium text-ink underline decoration-pine/40 underline-offset-2 hover:text-pine"
                    >
                      {h.consentLaw}
                    </button>{" "}
                    {h.consentSuffix}
                  </span>
                </label>

                <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
                  <button
                    type="submit"
                    className="btn-primary btn-hero min-w-[184px] shrink-0 whitespace-nowrap"
                    disabled={busy || !files.length || !consent || isOverQuota || isQuotaExhausted}
                    aria-busy={loading}
                  >
                    {loading ? (
                      <>
                        <span
                          className="h-4 w-4 animate-spin rounded-full border-2 border-white/35 border-t-white"
                          aria-hidden="true"
                        />
                        {h.analyzingBtn(files.length)}
                      </>
                    ) : (
                      <>
                        {h.generateMatrix}
                        <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
                      </>
                    )}
                  </button>
                  {!busy && (!files.length || isQuotaExhausted || isOverQuota || !consent) && (
                    <span
                      className={`text-right text-xs ${
                        isOverQuota || isQuotaExhausted ? "font-medium text-danger" : "text-muted"
                      }`}
                    >
                      {isQuotaExhausted
                        ? h.helperExhausted
                        : !files.length
                          ? h.helperNeedFile
                          : isOverQuota
                            ? h.helperOverQuota(overflowCount)
                            : h.helperNeedConsent}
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
                  {config.paywall_enabled &&
                    (error.toLowerCase().includes("quota") || error.toLowerCase().includes("kuota")) && (
                      <button type="button" onClick={openPaywall} className="btn-primary btn-sm">
                        {h.topUp}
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
            <span>{t.footer.privacyLaw}</span>
            <span className="text-muted">·</span>
            <span>{t.footer.zeroLlm}</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-medium">
            <LanguageSwitcher variant="footer" />
            <span className="hidden h-3.5 w-px bg-hairline-strong sm:inline-block" aria-hidden="true" />
            <Link
              to="/manual"
              onMouseEnter={() => { void import("./Manual"); }}
              onFocus={() => { void import("./Manual"); }}
              className="transition-colors hover:text-ink hover:underline"
            >
              {t.footer.manual}
            </Link>
            {config.paywall_enabled && (
              <button
                type="button"
                onClick={openPaywall}
                className="cursor-pointer transition-colors hover:text-ink hover:underline"
              >
                {t.footer.pack} ({formatIDR(config.pack_price_idr)})
              </button>
            )}
            <button
              type="button"
              onClick={openPrivacy}
              className="cursor-pointer transition-colors hover:text-ink hover:underline"
            >
              {t.footer.privacyAndDelete}
            </button>
            <Link
              to="/admin"
              onMouseEnter={() => { void import("./Admin"); }}
              onFocus={() => { void import("./Admin"); }}
              className="transition-colors hover:text-ink hover:underline"
            >
              {t.footer.admin}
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

      <HistoryDrawer
        open={historyOpen}
        onClose={closeHistory}
        user={user}
        onOpenJob={(loaded) => setResult(loaded)}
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
