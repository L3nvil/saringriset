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

const PIPELINE_STEPS = [
  "Membaca teks tiap halaman PDF…",
  "Mendeteksi bahasa (ID/EN), judul bagian, dan batas kalimat…",
  "Mengelompokkan kalimat ke 5 peran (Latar, Tujuan, Metode, Hasil, Kesimpulan)…",
  "Mencocokkan nomor halaman [Hal. X] dan menyusun matriks…",
];

const HERO_SAMPLES = {
  id: {
    badge: "SINTA · Bahasa Indonesia",
    title: "Evaluasi Model Pembelajaran Berbasis Masalah pada Mahasiswa Keperawatan",
    meta: "Pratiwi & Santoso (2024) · 9 halaman",
    cells: [
      {
        role: "Tujuan",
        accent: "border-l-amber-500",
        quote: "Penelitian ini bertujuan menganalisis pengaruh problem-based learning terhadap kemampuan berpikir kritis mahasiswa tingkat akhir.",
        page: 1,
        conf: 93,
      },
      {
        role: "Metode",
        accent: "border-l-pine-600",
        quote: "Desain kuasi-eksperimen pretest-posttest diterapkan pada 124 responden dengan uji Wilcoxon signed-rank.",
        page: 3,
        conf: 91,
      },
      {
        role: "Hasil",
        accent: "border-l-emerald-600",
        quote: "Skor berpikir kritis kelompok intervensi meningkat signifikan sebesar 18,4% (p < 0,001) dibanding kontrol.",
        page: 5,
        conf: 95,
      },
    ],
  },
  en: {
    badge: "PubMed · English",
    title: "Early Structured Triage for Multi-Center Randomized Clinical Reviews",
    meta: "Chen, Patel & Kim (2024) · 12 halaman",
    cells: [
      {
        role: "Objective",
        accent: "border-l-amber-500",
        quote: "We evaluated whether extractive sentence classification reduces manual screening time without altering citation fidelity.",
        page: 1,
        conf: 92,
      },
      {
        role: "Methods",
        accent: "border-l-pine-600",
        quote: "A blind crossover audit across 180 PubMed RCT articles compared verbatim extraction against standard dual review.",
        page: 3,
        conf: 90,
      },
      {
        role: "Results",
        accent: "border-l-emerald-600",
        quote: "Extractive triage achieved 93.25% accuracy (macro-F1 88.38%) and cut screening time by 41% (p < 0.001).",
        page: 6,
        conf: 96,
      },
    ],
  },
} as const;

const BENCHMARK_DATA = {
  pubmed: {
    title: "PubMed 20k RCT",
    subtitle: "30.135 kalimat uji · dipisah per dokumen (tanpa kebocoran uji) · seluruh model melewati target ≥85%",
    rows: [
      { name: "SciBERT-doc (BiGRU, Colab L4 BF16)", acc: 93.25, mf1: 88.38, tag: "Tertinggi · ≥85% semua metrik", highlight: true },
      { name: "TF-IDF + LinearSVM (aktif di cloud API)", acc: 88.56, mf1: 83.56, tag: "Ringan · 2 ms CPU", highlight: false },
      { name: "SciBERT INT8 ONNX (aktif di Docker)", acc: 87.88, mf1: 82.24, tag: "Tier-1 CPU kuantisasi", highlight: false },
      { name: "TF-IDF + RandomForest (100 trees)", acc: 87.1, mf1: 82.56, tag: "Baseline non-linear", highlight: false },
    ],
  },
  csabstruct: {
    title: "CSAbstruct (Cohan et al., 2019)",
    subtitle: "1.349 kalimat uji · di atas publikasi SciBERT Cohan-2019 (~83,1% micro-F1) · tanpa kebocoran uji",
    rows: [
      { name: "Calibrated 7-Backbone Seq-Doc Ensemble", acc: 84.8, mf1: 83.31, tag: "+1,70 poin di atas SOTA 2019", highlight: true },
      { name: "SciBERT-doc (110M, single model)", acc: 84.43, mf1: 82.54, tag: "Single model terbaik", highlight: false },
      { name: "DeBERTa-v3-large-doc (Colab L4)", acc: 84.36, mf1: 83.44, tag: "Macro-F1 tertinggi", highlight: false },
      { name: "TF-IDF + LinearSVM (structured)", acc: 77.98, mf1: 76.44, tag: "Baseline cepat CPU", highlight: false },
    ],
  },
} as const;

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
        <span className="mt-0.5 hidden whitespace-nowrap text-[11px] font-bold tracking-[0.08em] text-pine-900/65 sm:block">
          Literature Matrix
        </span>
      </span>
    </span>
  );
}

function HeroPreview() {
  const [sampleLang, setSampleLang] = useState<"id" | "en">("id");
  const sample = HERO_SAMPLES[sampleLang];

  return (
    <div className="relative mx-auto w-full max-w-xl">
      <div className="card overflow-hidden border-pine-900/15">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-pine-950 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
            <span className="text-xs font-bold tracking-wide text-white/90">
              Contoh hasil ekstraksi
            </span>
          </div>
          <div className="inline-flex rounded-lg bg-white/10 p-0.5" role="group" aria-label="Pilih bahasa contoh matriks">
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

        <div className="p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3 border-b border-pine-900/10 pb-3">
            <div className="min-w-0">
              <p className="font-display text-sm font-bold leading-snug text-pine-950">
                {sample.title}
              </p>
              <p className="mt-0.5 text-xs text-pine-900/70">{sample.meta}</p>
            </div>
            <span className="shrink-0 rounded-full border border-pine-700/20 bg-pine-50 px-2.5 py-0.5 text-xs font-bold text-pine-900">
              Verbatim
            </span>
          </div>

          <div className="mt-3.5 space-y-2.5">
            {sample.cells.map((cell) => (
              <div
                key={cell.role}
                className={`rounded-xl border border-pine-900/10 border-l-[3px] bg-paper/90 p-3 ${cell.accent}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-[0.1em] text-pine-900">
                    {cell.role}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="tabular rounded bg-pine-950 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
                      [Hal. {cell.page}]
                    </span>
                    <span className="tabular rounded-full border border-pine-700/25 bg-pine-50 px-2 py-0.5 text-[11px] font-bold text-pine-900">
                      {cell.conf}% yakin
                    </span>
                  </div>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-ink">“{cell.quote}”</p>
              </div>
            ))}

            <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-pine-900/25 bg-white px-3 py-2.5">
              <span className="text-xs font-semibold text-pine-900/75">
                Sel tanpa bukti kuat dibiarkan kosong, tidak dikarang.
              </span>
              <span className="shrink-0 rounded-md bg-pine-800 px-2.5 py-1 text-xs font-bold text-white">
                .xlsx / .docx
              </span>
            </div>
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
  const [pipelineStep, setPipelineStep] = useState(0);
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

  const pack: Pack = {
    price_idr: config.pack_price_idr,
    credits: config.pack_credits,
    qris_image_url: config.qris_image_url,
    wa_number: config.wa_number,
  };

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

  useEffect(() => {
    if (!loading) {
      setPipelineStep(0);
      return;
    }
    const interval = window.setInterval(() => {
      setPipelineStep((current) => Math.min(PIPELINE_STEPS.length - 1, current + 1));
    }, 1800);
    return () => window.clearInterval(interval);
  }, [loading]);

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

  const closePaywall = useCallback(() => setPaywallOpen(false), []);
  const closePrivacy = useCallback(() => setPrivacyOpen(false), []);

  const totalBatchBytes = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);

  function addFiles(incoming: FileList | File[]) {
    setFileError("");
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
        rejected.push(`${file.name} melebihi ${config.max_pdf_mb} MB`);
        continue;
      }
      accepted.push(file);
    }

    setFiles((current) => {
      const merged = [...current];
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
        setFileError(`Maksimal ${config.max_batch_files} PDF per batch. Sisanya tidak ditambahkan.`);
        return merged.slice(0, config.max_batch_files);
      }
      if (rejected.length) setFileError(rejected.slice(0, 3).join("; "));
      else if (tooLarge) setFileError(`Ukuran PDF maksimal ${config.max_pdf_mb} MB.`);
      return merged;
    });

    if (rejected.length && accepted.length === 0) {
      setFileError(rejected.slice(0, 3).join("; "));
    }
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
      setError("Pilih minimal satu PDF terlebih dahulu.");
      return;
    }
    if (!consent) {
      setError("Centang persetujuan UU PDP sebelum memproses PDF.");
      return;
    }
    setLoading(true);
    try {
      const response = await analyzePdfs(files, consent);
      setResult(response);
      setBalance(response.balance);
      setFiles([]);
      if (response.paywall) {
        setError("Sebagian PDF tidak diproses karena kuota habis. Sisa hasil tetap ditampilkan.");
      }
      showToast(`Matriks berhasil disusun (${response.processed} PDF).`);
    } catch (caught) {
      if (caught instanceof ApiError) {
        if (caught.status === 402) {
          setPaywallOpen(true);
          setError("Kuota PDF habis. Aktifkan paket untuk melanjutkan batch ini.");
          void refreshCredits();
        } else {
          setError(caught.message);
        }
      } else {
        setError("Terjadi kesalahan tak terduga. Coba lagi.");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleExport(format: "xlsx" | "docx") {
    if (!result) return;
    setExporting(format);
    setError("");
    try {
      await exportMatrix(format, result.papers, result.job_id);
      showToast(`File .${format} berhasil diunduh.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Ekspor gagal. Coba lagi.");
    } finally {
      setExporting(null);
    }
  }

  function onRedeemed(response: CreditsResponse) {
    setBalance(response.balance);
    showToast(`${response.balance.total_remaining} PDF siap digunakan.`);
  }

  function onDeleted() {
    setResult(null);
    setFiles([]);
    setError("");
    setBalance({ free_remaining: 0, free_limit: config.free_pdf_limit, paid_credits: 0, total_remaining: 0 });
    void refreshCredits();
    showToast("Seluruh data sesi Anda telah dihapus.");
  }

  const remaining = balance?.total_remaining;
  const quotaExceeded = remaining !== undefined && files.length > remaining;
  const activeBenchmark = BENCHMARK_DATA[benchmarkTab];

  return (
    <div className="min-h-dvh">
      <a
        href="#upload"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-pine-950 focus:px-4 focus:py-2.5 focus:text-sm focus:font-bold focus:text-white focus:shadow-lift"
      >
        Lompat ke unggah PDF
      </a>

      <header className="sticky top-0 z-40 border-b border-pine-900/15 bg-paper/90 backdrop-blur-md">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <Link to="/" aria-label="SaringRiset AI — beranda">
            <Logo />
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-semibold text-pine-900/80 md:flex" aria-label="Navigasi utama">
            <a href="#upload" className="transition-colors hover:text-pine-950">
              Unggah PDF
            </a>
            <a href="#cara-kerja" className="transition-colors hover:text-pine-950">
              Cara kerja
            </a>
            <a href="#benchmark" className="transition-colors hover:text-pine-950">
              Benchmark
            </a>
            <button type="button" onClick={() => setPrivacyOpen(true)} className="cursor-pointer transition-colors hover:text-pine-950">
              Privasi
            </button>
            <Link to="/admin" className="transition-colors hover:text-pine-950">
              Admin
            </Link>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaywallOpen(true)}
              className="group tabular inline-flex min-h-[40px] shrink-0 cursor-pointer touch-manipulation items-center gap-1.5 whitespace-nowrap rounded-full border border-pine-900/15 bg-white px-3 py-2 text-xs font-bold text-pine-950 shadow-sm transition-colors hover:border-pine-900/35 sm:gap-2 sm:px-3.5"
              title="Sisa kuota PDF Anda — klik untuk tambah paket"
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  remaining === 0 ? "bg-amber-500" : "bg-pine-600"
                }`}
                aria-hidden="true"
              />
              {remaining === undefined ? (
                <span>Memuat…</span>
              ) : (
                <span>
                  {remaining} PDF<span className="hidden sm:inline"> tersisa</span>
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
              aria-label={mobileMenuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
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
            aria-label="Navigasi seluler"
            className="border-t border-pine-900/10 bg-paper px-4 pb-4 pt-2 md:hidden"
          >
            <div className="grid gap-1">
              <a
                href="#upload"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-bold text-pine-950 hover:bg-pine-50"
              >
                Unggah PDF
              </a>
              <a
                href="#cara-kerja"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-bold text-pine-950 hover:bg-pine-50"
              >
                Cara kerja
              </a>
              <a
                href="#benchmark"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-bold text-pine-950 hover:bg-pine-50"
              >
                Benchmark ML
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setPrivacyOpen(true);
                }}
                className="flex min-h-[44px] cursor-pointer items-center rounded-xl px-3 text-left text-sm font-bold text-pine-950 hover:bg-pine-50"
              >
                Privasi &amp; Hapus Data (UU PDP)
              </button>
              <Link
                to="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-bold text-pine-950 hover:bg-pine-50"
              >
                Dashboard Admin
              </Link>
            </div>
          </nav>
        )}
      </header>

      {backendIssue && (
        <div className="border-b border-amber-600/25 bg-amber-50">
          <div className="container-page flex flex-wrap items-center justify-center gap-3 py-2.5 text-center text-xs font-semibold text-amber-950">
            <span>
              Server API sedang tidak merespons. Pastikan backend aktif dan{" "}
              <code className="font-mono">VITE_API_BASE_URL</code> terhubung.
            </span>
            <button
              type="button"
              onClick={() => void refreshCredits()}
              className="rounded-lg border border-amber-700/30 bg-white px-2.5 py-1 text-xs font-bold text-amber-950 hover:bg-amber-100"
            >
              Coba lagi
            </button>
          </div>
        </div>
      )}

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute inset-0 bg-grid-paper bg-[size:36px_36px] opacity-55 [mask-image:linear-gradient(to_bottom,black,transparent_82%)]" />
          <div className="container-page relative grid items-center gap-10 pb-14 pt-10 lg:grid-cols-[1.04fr_0.96fr] lg:gap-12 lg:pb-20 lg:pt-16">
            <div className="animate-fade-up">
              <span className="eyebrow">
                <span className="h-1.5 w-1.5 rounded-full bg-pine-600" aria-hidden="true" />
                Ekstraktif murni · tanpa halusinasi
              </span>
              <h1 className="mt-5 font-display text-[2.45rem] font-bold leading-[1.06] tracking-tight text-pine-950 sm:text-5xl lg:text-[3.5rem]">
                Review 10 jurnal,{" "}
                <span className="relative inline-block">
                  <span className="relative z-10">tanpa takut</span>
                  <span
                    className="absolute inset-x-0 bottom-1 z-0 h-3 -rotate-1 bg-amber-400/70"
                    aria-hidden="true"
                  />
                </span>{" "}
                sitasi karangan.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-[1.65] text-pine-900/80">
                Unggah kumpulan PDF jurnal bahasa Indonesia atau Inggris untuk menyusun{" "}
                <strong className="font-bold text-pine-950">Literature Matrix</strong>. Setiap sel berisi
                kalimat asli dari PDF, nomor halaman{" "}
                <span className="font-mono text-sm font-bold text-pine-900">[Hal. X]</span>, dan skor
                keyakinan model. Semua berjalan di server tanpa API LLM.
              </p>

              <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                <a href="#upload" className="btn-primary px-6 py-3">
                  Mulai dengan {config.free_pdf_limit} PDF gratis
                  <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true">
                    <path d="M10.7 3.3a1 1 0 0 0-1.4 1.4L13.6 9H3a1 1 0 1 0 0 2h10.6l-4.3 4.3a1 1 0 0 0 1.4 1.4l6-6a1 1 0 0 0 0-1.4l-6-6Z" />
                  </svg>
                </a>
                <a href="#benchmark" className="btn-ghost px-5 py-3">
                  Lihat hasil benchmark
                </a>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-pine-900/75">
                <span className="inline-flex items-center gap-1.5">
                  <CheckIcon /> Tanpa API LLM
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckIcon /> Ekspor .xlsx &amp; .docx
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckIcon /> SINTA/Garuda &amp; IEEE/PubMed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckIcon /> UU PDP No. 27/2022
                </span>
              </div>
            </div>

            <div className="animate-fade-up" style={{ animationDelay: "70ms" }}>
              <HeroPreview />
            </div>
          </div>
        </section>

        {/* Stats strip */}
        <section className="border-y border-pine-900/15 bg-white/80">
          <div className="container-page grid grid-cols-2 divide-x divide-y divide-pine-900/10 sm:grid-cols-4 sm:divide-y-0">
            {[
              ["93,25%", "Akurasi PubMed 20k RCT"],
              ["100%", "Kalimat asli & [Hal. X]"],
              ["0", "API LLM eksternal"],
              [formatIDR(config.pack_price_idr), `Untuk ${config.pack_credits} PDF berikutnya`],
            ].map(([value, label]) => (
              <div key={label} className="px-4 py-5 text-center sm:py-6">
                <div className="tabular font-display text-2xl font-bold text-pine-950 sm:text-3xl">
                  {value}
                </div>
                <div className="mt-1 text-xs font-semibold text-pine-900/70">{label}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Uploader */}
        <section id="upload" className="scroll-mt-24 py-14 sm:py-20">
          <div className="container-page">
            <div className="mx-auto max-w-4xl">
              <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div>
                  <span className="eyebrow">Langkah 1 · Unggah PDF</span>
                  <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-pine-950 sm:text-4xl">
                    Susun matriks dari kumpulan PDF
                  </h2>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-pine-900/75">
                    Unggah hingga {config.max_batch_files} PDF sekaligus (maks. {config.max_pdf_mb} MB per
                    file) untuk review jurnal, makalah, PKM, skripsi, atau tesis.
                  </p>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-2xl border border-pine-900/15 bg-white px-4 py-3 shadow-sm sm:block sm:text-right">
                  <p className="text-xs font-bold uppercase tracking-wider text-pine-900/70">Sisa kuota</p>
                  <p className="tabular font-display text-2xl font-bold text-pine-950">
                    {remaining === undefined ? "—" : remaining}{" "}
                    <span className="font-sans text-xs font-semibold text-pine-900/70">PDF</span>
                  </p>
                </div>
              </div>

              <form onSubmit={handleAnalyze} className="card p-4 sm:p-6">
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={onDrop}
                  className={`relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-9 text-center transition-colors ${
                    dragActive
                      ? "border-pine-600 bg-pine-50"
                      : "border-pine-900/20 bg-paper/70 hover:border-pine-900/35 hover:bg-pine-50/40"
                  }`}
                >
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-pine-900 text-white shadow-sm">
                    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                      <path d="M12 16V4m0 0 4 4m-4-4L8 8" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15" strokeLinecap="round" />
                    </svg>
                  </div>
                  <p className="mt-4 text-base font-extrabold text-pine-950">
                    Tarik file PDF ke area ini, atau pilih dari perangkat
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-pine-900/70">
                    PDF berteks (bukan hasil pindai gambar). Maks. {config.max_batch_files} file ·{" "}
                    {config.max_pdf_mb} MB per file · file PDF langsung dihapus setelah teks dibaca.
                  </p>
                  <input
                    ref={inputRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    multiple
                    onChange={onFileInput}
                    className="sr-only"
                    aria-label="Pilih file PDF"
                  />
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="btn-ghost mt-4 bg-white"
                    disabled={loading}
                  >
                    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true">
                      <path d="M10 2a1 1 0 0 1 1 1v6h6a1 1 0 1 1 0 2h-6v6a1 1 0 1 1-2 0v-6H3a1 1 0 1 1 0-2h6V3a1 1 0 0 1 1-1Z" />
                    </svg>
                    Pilih PDF dari perangkat
                  </button>
                </div>

                {fileError && (
                  <p role="alert" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-950">
                    {fileError}
                  </p>
                )}

                {files.length > 0 && (
                  <div className="mt-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p className="tabular text-xs font-bold text-pine-900/80">
                        {files.length} PDF dipilih · total {formatBytes(totalBatchBytes)}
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
                          Hapus semua
                        </button>
                      )}
                    </div>
                    <ul className="space-y-2" aria-label="Daftar PDF yang dipilih">
                      {files.map((file, index) => (
                        <li
                          key={`${file.name}-${file.lastModified}-${index}`}
                          className="flex items-center gap-3 rounded-xl border border-pine-900/15 bg-white px-3 py-2.5"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-xs font-extrabold text-red-800">
                            PDF
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-pine-950">
                              {file.name}
                            </span>
                            <span className="tabular text-xs text-pine-900/70">{formatBytes(file.size)}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => removeFile(index)}
                            disabled={loading}
                            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-pine-900/65 transition-colors hover:bg-red-50 hover:text-red-800"
                            aria-label={`Hapus ${file.name}`}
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
                  <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-amber-400/50 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-950 sm:flex-row sm:items-center">
                    <span>
                      Anda memilih <strong className="tabular">{files.length} PDF</strong>, tetapi sisa kuota{" "}
                      <strong className="tabular">{remaining} PDF</strong>. Kurangi file atau aktifkan paket{" "}
                      {config.pack_credits} PDF sebelum memproses.
                    </span>
                    <button
                      type="button"
                      onClick={() => setPaywallOpen(true)}
                      className="btn-accent btn-sm shrink-0"
                    >
                      Buka paket {formatIDR(config.pack_price_idr)}
                    </button>
                  </div>
                )}

                <div className="mt-5 rounded-xl border border-pine-900/15 bg-pine-50/70 p-4">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(event) => setConsent(event.target.checked)}
                      disabled={loading}
                      className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-pine-900/30 text-pine-700 focus:ring-pine-600"
                    />
                    <span className="text-xs leading-relaxed text-pine-900/85 sm:text-[13px]">
                      Saya menyetujui pemrosesan file PDF untuk menyusun matriks ekstraktif sesuai{" "}
                      <button
                        type="button"
                        onClick={() => setPrivacyOpen(true)}
                        className="cursor-pointer font-bold text-pine-900 underline decoration-pine-500 underline-offset-2 hover:text-pine-950"
                      >
                        Kebijakan Privasi &amp; UU PDP No. 27/2022
                      </button>
                      . Saya memahami bahwa PDF diproses lokal tanpa layanan LLM eksternal.
                    </span>
                  </label>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mt-4 flex flex-col justify-between gap-2.5 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900 sm:flex-row sm:items-center"
                  >
                    <span>{error}</span>
                    {error.toLowerCase().includes("kuota") && (
                      <button
                        type="button"
                        onClick={() => setPaywallOpen(true)}
                        className="btn-accent btn-sm shrink-0"
                      >
                        Buka paket
                      </button>
                    )}
                  </div>
                )}

                {loading && (
                  <div
                    className="mt-4 rounded-2xl border border-pine-700/20 bg-pine-50/80 p-4"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-pine-700/25 border-t-pine-800"
                        aria-hidden="true"
                      />
                      <p className="text-sm font-extrabold text-pine-950">
                        Memproses {files.length} PDF secara ekstraktif…
                      </p>
                    </div>
                    <ol className="mt-3 space-y-2">
                      {PIPELINE_STEPS.map((label, idx) => {
                        const done = idx < pipelineStep;
                        const active = idx === pipelineStep;
                        return (
                          <li
                            key={label}
                            className={`flex items-center gap-2.5 text-xs ${
                              done
                                ? "font-semibold text-pine-800"
                                : active
                                  ? "font-bold text-pine-950"
                                  : "text-pine-900/55"
                            }`}
                          >
                            <span
                              className={`tabular flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                                done
                                  ? "bg-pine-700 text-white"
                                  : active
                                    ? "bg-amber-400 text-pine-950"
                                    : "bg-pine-900/10 text-pine-900/65"
                              }`}
                              aria-hidden="true"
                            >
                              {done ? "✓" : idx + 1}
                            </span>
                            <span>{label}</span>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}

                {result?.errors?.length ? (
                  <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-amber-950">
                      Sebagian file tidak diproses
                    </p>
                    <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-amber-950/85">
                      {result.errors.map((item, index) => (
                        <li key={`${item.filename}-${index}`}>
                          <strong>{item.filename}:</strong> {item.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="mt-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <p className="text-xs leading-relaxed text-pine-900/70">
                    {files.length ? (
                      <>
                        <strong className="tabular font-bold text-pine-950">{files.length} PDF</strong> siap
                        diproses (menggunakan {files.length} kuota).
                      </>
                    ) : (
                      "Belum ada file dipilih."
                    )}
                    <br className="hidden sm:block" />
                    Estimasi 2–12 detik per PDF tergantung jumlah halaman.
                  </p>
                  <button
                    type="submit"
                    className="btn-primary px-6 py-3"
                    disabled={loading || !files.length || !consent}
                  >
                    {loading ? (
                      <>
                        <span
                          className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                          aria-hidden="true"
                        />
                        Menyusun matriks…
                      </>
                    ) : (
                      <>
                        Susun Literature Matrix
                        <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden="true">
                          <path d="M10.7 3.3a1 1 0 0 0-1.4 1.4L13.6 9H3a1 1 0 1 0 0 2h10.6l-4.3 4.3a1 1 0 0 0 1.4 1.4l6-6a1 1 0 0 0 0-1.4l-6-6Z" />
                        </svg>
                      </>
                    )}
                  </button>
                </div>
              </form>

              {result && (
                <div className="mt-5 flex flex-col justify-between gap-3 rounded-2xl border border-pine-700/20 bg-pine-50 px-4 py-3.5 sm:flex-row sm:items-center">
                  <div>
                    <p className="tabular text-sm font-extrabold text-pine-950">
                      Matriks siap · {result.processed} dari {result.requested} PDF · {result.processing_ms} ms
                    </p>
                    <p className="text-xs text-pine-900/75">
                      Setiap kutipan dapat diverifikasi langsung ke halaman PDF. Ekspor menyertakan sheet Metodologi.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleExport("xlsx")}
                      className="btn-primary btn-sm"
                      disabled={exporting !== null}
                    >
                      {exporting === "xlsx" ? "Menyiapkan…" : "Unduh .xlsx"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport("docx")}
                      className="btn-ghost btn-sm"
                      disabled={exporting !== null}
                    >
                      {exporting === "docx" ? "Menyiapkan…" : "Unduh .docx"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrivacyOpen(true)}
                      className="btn-ghost btn-sm border-red-300 text-red-800 hover:bg-red-50"
                    >
                      Hapus Data
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {result && (
          <div className="mx-auto w-full max-w-[1600px] px-4 pb-16 sm:px-6 lg:px-8">
            <MatrixTable
              papers={result.papers}
              jobId={result.job_id}
              generatedAt={result.generated_at}
              onExport={handleExport}
              exporting={exporting}
              onDeleteData={() => setPrivacyOpen(true)}
            />
          </div>
        )}

        {/* Why */}
        <section id="cara-kerja" className="scroll-mt-24 border-t border-pine-900/15 bg-white/75 py-14 sm:py-20">
          <div className="container-page">
            <div className="mx-auto max-w-2xl text-center">
              <span className="eyebrow">Cara kerja</span>
              <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-pine-950 sm:text-4xl">
                Mengutip kalimat asli,{" "}
                <span className="text-pine-600">bukan meringkas ulang</span>
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-pine-900/75 sm:text-base">
                Chatbot AI kerap menulis ulang kalimat atau mengarang kutipan yang terdengar meyakinkan.
                SaringRiset hanya memilih dan melabeli kalimat yang memang tertulis di PDF Anda.
              </p>
            </div>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {[
                {
                  title: "Setiap sel punya alamat halaman",
                  body: "Setiap kutipan menyertakan nomor halaman [Hal. X] dan skor keyakinan, sehingga Anda bisa mengeceknya langsung di PDF.",
                  icon: (
                    <path d="M6 3.75h8.25L18 7.5v12.75H6V3.75Zm8 0V7.5h4M9 11h6M9 14h6M9 17h3.5" />
                  ),
                },
                {
                  title: "Berjalan tanpa API LLM",
                  body: "Klasifikasi memakai SciBERT INT8, TF-IDF+SVM, dan aturan tajuk bahasa Indonesia langsung di server. Isi PDF tidak dikirim ke layanan AI eksternal.",
                  icon: (
                    <path d="M12 3 4.5 6v5.2c0 4.5 3.1 8.7 7.5 9.8 4.4-1.1 7.5-5.3 7.5-9.8V6L12 3Zm3.2 6.2-4 4a1 1 0 0 1-1.4 0L8 11.4l1.4-1.4 1.1 1.1 3.3-3.3 1.4 1.4Z" />
                  ),
                },
                {
                  title: "Untuk review jurnal hingga skripsi",
                  body: "Proses sampai 10 PDF sekaligus, saring kutipan menurut skor keyakinan, lalu unduh tabel ke Excel (.xlsx) atau Word (.docx) lanskap.",
                  icon: (
                    <path d="M4 4h16v16H4V4Zm3 4h10M7 11h10M7 14h6" />
                  ),
                },
              ].map((item) => (
                <article key={item.title} className="card p-6 transition-shadow hover:shadow-lift">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-pine-50 text-pine-800">
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {item.icon}
                    </svg>
                  </div>
                  <h3 className="mt-4 text-base font-extrabold text-pine-950">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-pine-900/75">{item.body}</p>
                </article>
              ))}
            </div>

            <div className="mt-12 grid gap-6 border-t border-pine-900/10 pt-10 sm:grid-cols-3">
              {[
                ["01", "Unggah batch PDF", "Pilih 1–10 jurnal EN/ID dan centang persetujuan UU PDP. 2 PDF pertama gratis."],
                ["02", "Klasifikasi lokal", "Ekstraksi PyMuPDF + deteksi bahasa & tajuk bagian + klasifikasi 5 peran retoris."],
                ["03", "Verifikasi & ekspor", "Cocokkan kutipan di [Hal. X], filter keyakinan, lalu unduh .xlsx atau .docx."],
              ].map(([number, title, body]) => (
                <div key={number} className="flex gap-3.5">
                  <span className="tabular font-display text-2xl font-bold text-pine-600">{number}</span>
                  <div>
                    <h3 className="text-sm font-extrabold text-pine-950">{title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-pine-900/75">{body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Benchmark */}
        <section id="benchmark" className="scroll-mt-24 py-14 sm:py-20">
          <div className="container-page">
            <div className="grid items-start gap-8 lg:grid-cols-[0.92fr_1.08fr]">
              <div>
                <span className="eyebrow">Benchmark ML Reproducible</span>
                <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-pine-950 sm:text-4xl">
                  Hasil uji di PubMed 20k RCT dan CSAbstruct
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-pine-900/75 sm:text-base">
                  Pipeline benchmark membandingkan TF-IDF+LinearSVM, TF-IDF+RandomForest, SciBERT per
                  kalimat (ekspor ONNX INT8), dan model sequential per dokumen (Cohan-2019 BiGRU) pada
                  pemisahan berbasis dokumen (tanpa kebocoran artikel antara data latih dan uji) di{" "}
                  <strong>PubMed 20k RCT</strong> dan <strong>CSAbstruct</strong>.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {["SciBERT-doc 93,25%", "TF-IDF+SVM 88,56%", "ONNX INT8 87,88%", "CSAbstruct 84,80%"].map((item) => (
                    <span key={item} className="pill tabular bg-pine-50 text-pine-950">
                      {item}
                    </span>
                  ))}
                </div>
                <p className="mt-5 text-xs leading-relaxed text-pine-900/75">
                  Per-class precision/recall, confusion matrix PNG, dan seed tersimpan di{" "}
                  <code className="inline-block whitespace-nowrap rounded bg-white px-1.5 py-0.5 font-mono text-xs text-pine-900 ring-1 ring-pine-900/15">
                    ml/artifacts/metrics.json
                  </code>
                  . Jalankan{" "}
                  <code className="inline-block whitespace-nowrap rounded bg-white px-1.5 py-0.5 font-mono text-xs text-pine-900 ring-1 ring-pine-900/15">
                    python ml/train_benchmark.py --mode smoke
                  </code>{" "}
                  untuk verifikasi lokal &lt;5 detik tanpa GPU.
                </p>
              </div>

              <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-pine-950 px-4 py-3">
                  <span className="text-xs font-extrabold uppercase tracking-[0.12em] text-white/90">
                    Hasil uji resmi (test split)
                  </span>
                  <div className="inline-flex rounded-lg bg-white/10 p-0.5" role="group" aria-label="Pilih dataset benchmark">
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

                <div className="border-b border-pine-900/10 bg-paper/70 px-4 py-2.5 text-xs font-medium text-pine-900/75">
                  <strong className="font-bold text-pine-950">{activeBenchmark.title}:</strong>{" "}
                  {activeBenchmark.subtitle}
                </div>

                <div className="divide-y divide-pine-900/10">
                  {activeBenchmark.rows.map((row) => (
                    <div key={row.name} className={`px-4 py-3.5 ${row.highlight ? "bg-pine-50/50" : "bg-white"}`}>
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
                            className={`h-full rounded-full ${row.highlight ? "bg-pine-700" : "bg-pine-500"}`}
                            style={{ width: `${row.acc}%` }}
                          />
                        </div>
                        <span className="shrink-0 rounded-full border border-pine-900/15 bg-white px-2 py-0.5 text-[11px] font-bold text-pine-900">
                          {row.tag}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="border-t border-pine-900/10 bg-pine-50/75 px-4 py-3 text-xs leading-relaxed text-pine-900/75">
                  Skor keyakinan menunjukkan probabilitas klasifikasi model, bukan jaminan kebenaran isi
                  artikel. Tetap cek kutipan di <span className="font-mono font-bold">[Hal. X]</span>.
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-pine-900/15 bg-pine-950 text-white">
        <div className="container-page py-10">
          <div className="flex flex-col justify-between gap-8 md:flex-row">
            <div className="max-w-sm">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                    <path d="M6 3.75h8.25L18 7.5v12.75H6V3.75Zm8 0V7.5h4M9 11h6M9 14h6M9 17h3.5" strokeLinejoin="round" strokeLinecap="round" />
                  </svg>
                </span>
                <span className="font-display text-lg font-bold">SaringRiset AI</span>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-white/80">
                Matriks literatur ekstraktif untuk mahasiswa dan peneliti Indonesia. Setiap kalimat dapat
                dilacak langsung ke halaman PDF aslinya.
              </p>
              <p className="mt-4 text-xs font-semibold tracking-wide text-white/70">
                Diproses sesuai UU PDP No. 27/2022
              </p>
            </div>
            <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-[0.14em] text-white/75">Produk</h3>
                <ul className="mt-3 space-y-2.5 text-sm text-white/85">
                  <li><a href="#upload" className="hover:text-white hover:underline">Unggah PDF</a></li>
                  <li><a href="#cara-kerja" className="hover:text-white hover:underline">Cara kerja</a></li>
                  <li><a href="#benchmark" className="hover:text-white hover:underline">Benchmark</a></li>
                  <li>
                    <button type="button" onClick={() => setPaywallOpen(true)} className="cursor-pointer hover:text-white hover:underline">
                      Paket {config.pack_credits} PDF
                    </button>
                  </li>
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-[0.14em] text-white/75">Legal</h3>
                <ul className="mt-3 space-y-2.5 text-sm text-white/85">
                  <li>
                    <button type="button" onClick={() => setPrivacyOpen(true)} className="cursor-pointer hover:text-white hover:underline">
                      Privasi &amp; UU PDP
                    </button>
                  </li>
                  <li>
                    <button type="button" onClick={() => setPrivacyOpen(true)} className="cursor-pointer hover:text-white hover:underline">
                      Hapus data saya
                    </button>
                  </li>
                  <li><Link to="/admin" className="hover:text-white hover:underline">Admin</Link></li>
                </ul>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <h3 className="text-xs font-extrabold uppercase tracking-[0.14em] text-white/75">Kontak</h3>
                <p className="mt-3 text-xs leading-relaxed text-white/80">
                  Konfirmasi pembayaran QRIS dan aktivasi kode akses lewat WhatsApp admin di jendela paket.
                </p>
              </div>
            </div>
          </div>
          <div className="mt-10 flex flex-col justify-between gap-2 border-t border-white/15 pt-5 text-xs text-white/70 sm:flex-row">
            <p>© {new Date().getFullYear()} SaringRiset AI. Hasil ekstraktif, bukan nasihat akademik.</p>
            <p>Ekstraktif murni, tanpa API LLM eksternal.</p>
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
            className="animate-modal-in rounded-full border border-white/15 bg-pine-950 px-4 py-2.5 text-xs font-bold text-white shadow-lift"
          >
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-pine-700" fill="currentColor" aria-hidden="true">
      <path d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4l3.3 3.29 7.3-7.3a1 1 0 0 1 1.4 0Z" />
    </svg>
  );
}
