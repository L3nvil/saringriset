import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Download,
  FileText,
  Menu,
  Plus,
  Upload,
  X,
} from "lucide-react";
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

interface BenchmarkSeries {
  dataset: string;
  splitNote: string;
  rows: { model: string; accuracy: number; weightedF1: number; best?: boolean }[];
}

const MEASURED_BENCHMARKS: BenchmarkSeries[] = [
  {
    dataset: "PubMed 20k RCT",
    splitNote: "180.040 kalimat latih · uji resmi",
    rows: [
      { model: "TF-IDF + LinearSVC (terstruktur)", accuracy: 88.6, weightedF1: 88.5, best: true },
      { model: "SciBERT (fine-tuned kalimat)", accuracy: 87.9, weightedF1: 87.7 },
      { model: "TF-IDF + RandomForest (100 trees)", accuracy: 87.1, weightedF1: 87.1 },
    ],
  },
  {
    dataset: "CSAbstruct",
    splitNote: "11.333 kalimat latih · 5 peran",
    rows: [
      { model: "Large Ensemble + Viterbi", accuracy: 84.0, weightedF1: 83.8, best: true },
      { model: "SciBERT Document-Level", accuracy: 81.0, weightedF1: 80.8 },
      { model: "TF-IDF + LinearSVC (terstruktur)", accuracy: 78.0, weightedF1: 77.9 },
    ],
  },
];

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
              item.name === file.name &&
              item.size === file.size &&
              item.lastModified === file.lastModified,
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
      showToast("Matriks berhasil disusun");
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
      showToast(`File .${format} berhasil diunduh`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Ekspor gagal. Coba lagi.");
    } finally {
      setExporting(null);
    }
  }

  function onRedeemed(response: CreditsResponse) {
    setBalance(response.balance);
    showToast(`${response.balance.total_remaining} PDF siap digunakan`);
  }

  function onDeleted() {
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
  }

  const remaining = balance?.total_remaining;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <a
        href="#upload"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-pine focus:px-4 focus:py-2 focus:text-surface"
      >
        Lompat ke unggah PDF
      </a>

      {/* Quiet navigation */}
      <header className="sticky top-0 z-40 border-b border-hairline bg-canvas/95 backdrop-blur-sm">
        <div className="container-page flex h-16 items-center justify-between gap-4">
          <Link to="/" aria-label="SaringRiset AI beranda" className="shrink-0">
            <BrandMark />
          </Link>

          <nav className="hidden items-center gap-6 text-sm text-secondary md:flex" aria-label="Navigasi utama">
            <a
              href="#cara-kerja"
              className="transition-colors duration-150 ease-archival hover:text-ink"
            >
              Cara kerja
            </a>
            <a
              href="#benchmark"
              className="transition-colors duration-150 ease-archival hover:text-ink"
            >
              Benchmark
            </a>
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="transition-colors duration-150 ease-archival hover:text-ink"
            >
              Privasi
            </button>
            <Link
              to="/admin"
              className="transition-colors duration-150 ease-archival hover:text-ink"
            >
              Admin
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setPaywallOpen(true)}
              className="hidden h-9 items-center gap-2 rounded-lg border border-hairline bg-surface px-3 font-mono text-xs text-secondary tabular transition-colors duration-150 ease-archival hover:border-hairline-strong hover:text-ink sm:inline-flex"
              title="Sisa kuota PDF Anda"
            >
              <span>
                {remaining === undefined ? "Memuat kuota…" : `${remaining} PDF tersisa`}
              </span>
              {balance && balance.paid_credits > 0 ? (
                <span className="text-pine">+{balance.paid_credits}</span>
              ) : null}
            </button>
            <a href="#upload" className="btn-nav btn-primary hidden sm:inline-flex">
              Unggah PDF
            </a>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-hairline bg-surface text-ink md:hidden"
              aria-label={mobileMenuOpen ? "Tutup menu" : "Buka menu"}
              aria-expanded={mobileMenuOpen}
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
          <div className="border-t border-hairline bg-surface px-6 py-4 md:hidden">
            <div className="flex flex-col gap-3 text-sm text-secondary">
              <a
                href="#cara-kerja"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 text-ink"
              >
                Cara kerja
              </a>
              <a
                href="#benchmark"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 text-ink"
              >
                Benchmark
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setPrivacyOpen(true);
                }}
                className="py-1 text-left text-ink"
              >
                Privasi
              </button>
              <Link
                to="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="py-1 text-ink"
              >
                Admin
              </Link>
              <div className="mt-2 flex items-center justify-between border-t border-hairline pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setPaywallOpen(true);
                  }}
                  className="font-mono text-xs text-secondary tabular"
                >
                  {remaining === undefined ? "Memuat kuota…" : `${remaining} PDF tersisa`}
                </button>
                <a
                  href="#upload"
                  onClick={() => setMobileMenuOpen(false)}
                  className="btn-nav btn-primary"
                >
                  Unggah PDF
                </a>
              </div>
            </div>
          </div>
        )}
      </header>

      {backendIssue && (
        <div className="border-b border-caution/20 bg-caution-soft">
          <div className="container-page py-2 text-center text-xs text-caution">
            Server API belum terhubung. Pastikan backend berjalan di port 8001 atau 8000.
          </div>
        </div>
      )}

      <main>
        {/* Hero scene + interactive matrix preview rising from the lower edge */}
        <section className="relative overflow-hidden border-b border-hairline bg-canvas">
          <div className="container-page relative pt-10 pb-10 sm:pt-12 lg:pt-14 lg:pb-12">
            {/* Upper hero band: headline on the left, open journal illustration aligned at eye level on the right */}
            <div className="relative">
              <div
                className="pointer-events-none absolute -top-20 -right-4 hidden h-[560px] w-[82%] max-w-[1040px] lg:block xl:-top-24 xl:-right-6 xl:h-[620px] xl:max-w-[1140px]"
                aria-hidden="true"
              >
                <img
                  src="/hero-desk.jpg"
                  alt=""
                  width={1408}
                  height={768}
                  className="h-full w-full object-contain object-right-top opacity-95"
                  style={{
                    maskImage:
                      "linear-gradient(to right, transparent 0%, transparent 42%, #000 56%), linear-gradient(to bottom, #000 80%, transparent 100%)",
                    WebkitMaskImage:
                      "linear-gradient(to right, transparent 0%, transparent 42%, #000 56%), linear-gradient(to bottom, #000 80%, transparent 100%)",
                    maskComposite: "intersect",
                    WebkitMaskComposite: "source-in",
                  }}
                />
              </div>

              <div className="relative z-10 max-w-2xl animate-fade-up lg:py-4">
                <h1 className="font-display text-[40px] font-normal leading-[1.04] tracking-[-0.025em] text-ink sm:text-[56px] lg:text-[64px]">
                  Review 10 jurnal tanpa takut sitasi karangan
                </h1>
                <p className="mt-5 max-w-[36rem] text-lg leading-[1.6] text-secondary">
                  SaringRiset AI menyusun Literature Matrix langsung dari teks PDF Anda — setiap sel
                  adalah kalimat asli, lengkap dengan halaman persisnya dan skor keyakinan model.
                </p>
                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <a href="#upload" className="btn-hero btn-primary">
                    Mulai dengan {config.free_pdf_limit} PDF gratis
                    <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
                  </a>
                  <a href="#cara-kerja" className="btn-hero btn-secondary">
                    Lihat cara kerjanya
                  </a>
                </div>
              </div>
            </div>

            {/* Real product preview anchored at bottom edge of hero */}
            <div className="relative z-10 mt-10 lg:mt-12">
              <HeroMatrixPreview />
            </div>
          </div>
        </section>

        {/* Quiet archival ledger facts */}
        <section className="border-b border-hairline bg-surface">
          <div className="container-page grid grid-cols-2 divide-x divide-y divide-hairline sm:grid-cols-4 sm:divide-y-0">
            {[
              ["5", "Peran retoris terstruktur"],
              ["100%", "Kalimat verbatim dari PDF"],
              ["0", "Panggilan LLM generatif"],
              [formatIDR(config.pack_price_idr), `Per ${config.pack_credits} PDF tambahan`],
            ].map(([value, label]) => (
              <div key={label} className="px-4 py-6 first:pl-0 sm:px-6">
                <div className="font-display text-3xl font-normal leading-none text-ink tabular">
                  {value}
                </div>
                <div className="mt-2 text-xs text-secondary">{label}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Upload workbench */}
        <section id="upload" className="scroll-mt-20 py-16 sm:py-24">
          <div className="container-page">
            <div className="mx-auto max-w-4xl">
              <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div>
                  <h2 className="font-display text-3xl font-normal tracking-[-0.02em] text-ink sm:text-4xl">
                    Unggah batch PDF Anda
                  </h2>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-secondary">
                    Masukkan hingga {config.max_batch_files} file PDF sekaligus (maksimal{" "}
                    {config.max_pdf_mb} MB per file). Semua teks diekstrak dan diklasifikasikan
                    secara lokal di server ini.
                  </p>
                </div>
                <div className="shrink-0 rounded-lg border border-hairline bg-surface px-4 py-2.5 text-left sm:text-right">
                  <p className="text-xs text-muted">Sisa kuota</p>
                  <p className="mt-0.5 font-mono text-xl font-medium text-ink tabular">
                    {remaining === undefined ? "—" : remaining}{" "}
                    <span className="font-sans text-xs font-normal text-secondary">PDF</span>
                  </p>
                </div>
              </div>

              <form onSubmit={handleAnalyze} className="surface-card p-6">
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={onDrop}
                  className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors duration-150 ease-archival ${
                    dragActive
                      ? "border-pine bg-pine-soft/50"
                      : "border-hairline-strong bg-canvas/60 hover:border-pine/50 hover:bg-raised/40"
                  }`}
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-hairline bg-surface text-pine">
                    <Upload size={18} strokeWidth={1.5} aria-hidden="true" />
                  </div>
                  <p className="mt-4 text-sm font-medium text-ink">
                    Tarik file PDF ke area ini, atau pilih dari folder
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Khusus PDF berteks (bukan hasil pindai). Maksimal {config.max_batch_files} file
                    per batch.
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
                    className="btn-secondary mt-5"
                  >
                    <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
                    Pilih PDF
                  </button>
                </div>

                {fileError && (
                  <p
                    role="alert"
                    className="mt-4 rounded-lg border border-caution/20 bg-caution-soft px-3 py-2 text-xs font-medium text-caution"
                  >
                    {fileError}
                  </p>
                )}

                {files.length > 0 && (
                  <ul
                    className="mt-4 divide-y divide-hairline rounded-lg border border-hairline bg-surface"
                    aria-label="File yang dipilih"
                  >
                    {files.map((file, index) => (
                      <li
                        key={`${file.name}-${file.lastModified}-${index}`}
                        className="flex h-12 items-center gap-3 px-3"
                      >
                        <FileText
                          size={16}
                          strokeWidth={1.5}
                          className="shrink-0 text-muted"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 truncate text-sm text-ink">
                          {file.name}
                        </span>
                        <span className="shrink-0 font-mono text-xs text-muted tabular">
                          {formatBytes(file.size)}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeFile(index)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted transition-colors duration-150 ease-archival hover:bg-danger-soft hover:text-danger"
                          aria-label={`Hapus ${file.name}`}
                        >
                          <X size={16} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-5 rounded-lg border border-hairline bg-canvas p-4">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(event) => setConsent(event.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-hairline-strong text-pine focus:ring-pine"
                    />
                    <span className="text-xs leading-relaxed text-secondary">
                      Saya menyetujui pemrosesan file PDF untuk menyusun matriks sesuai{" "}
                      <button
                        type="button"
                        onClick={() => setPrivacyOpen(true)}
                        className="font-medium text-pine underline underline-offset-2 hover:text-pine-hover"
                      >
                        Kebijakan Privasi & UU PDP No. 27/2022
                      </button>
                      . PDF tidak dikirim ke layanan LLM mana pun.
                    </span>
                  </label>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mt-4 flex flex-col justify-between gap-3 rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-xs font-medium text-danger sm:flex-row sm:items-center"
                  >
                    <span>{error}</span>
                    {error.toLowerCase().includes("kuota") && (
                      <button
                        type="button"
                        onClick={() => setPaywallOpen(true)}
                        className="btn-nav btn-primary shrink-0"
                      >
                        Buka paket
                      </button>
                    )}
                  </div>
                )}

                {result?.errors?.length ? (
                  <div className="mt-4 rounded-lg border border-caution/20 bg-caution-soft px-4 py-3">
                    <p className="text-xs font-medium text-caution">
                      Sebagian file tidak diproses
                    </p>
                    <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-ink">
                      {result.errors.map((item, index) => (
                        <li key={`${item.filename}-${index}`}>
                          <strong className="font-medium">{item.filename}:</strong> {item.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="mt-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div className="text-xs leading-relaxed text-muted">
                    <p className="tabular">
                      {files.length
                        ? `${files.length} PDF siap diproses · menggunakan ${files.length} kuota`
                        : "Belum ada file dipilih"}
                    </p>
                    <p>Estimasi 3–15 detik per PDF tergantung panjang naskah.</p>
                  </div>
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={loading || !files.length || !consent}
                  >
                    {loading ? (
                      <>
                        <span
                          className="h-4 w-4 animate-spin rounded-full border-2 border-surface/30 border-t-surface"
                          aria-hidden="true"
                        />
                        Menyusun matriks…
                      </>
                    ) : (
                      <>
                        Susun Literature Matrix
                        <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
                      </>
                    )}
                  </button>
                </div>
              </form>

              {result && (
                <div className="mt-4 flex flex-col justify-between gap-4 rounded-xl border border-pine/20 bg-pine-soft/50 px-5 py-4 sm:flex-row sm:items-center">
                  <div>
                    <p className="text-sm font-medium text-ink tabular">
                      Matriks siap · {result.processed} dari {result.requested} PDF ·{" "}
                      {result.processing_ms} ms
                    </p>
                    <p className="mt-0.5 text-xs text-secondary">
                      Setiap sel dapat diverifikasi ke halaman PDF. Ekspor menyertakan lembar audit.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleExport("xlsx")}
                      className="btn-nav btn-primary"
                      disabled={exporting !== null}
                    >
                      <Download size={16} strokeWidth={1.5} aria-hidden="true" />
                      {exporting === "xlsx" ? "Menyiapkan…" : "Unduh .xlsx"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport("docx")}
                      className="btn-nav btn-secondary"
                      disabled={exporting !== null}
                    >
                      <Download size={16} strokeWidth={1.5} aria-hidden="true" />
                      {exporting === "docx" ? "Menyiapkan…" : "Unduh .docx"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {result && (
          <div className="mx-auto w-full max-w-[1440px] px-6 pb-20 lg:px-8">
            <MatrixTable
              papers={result.papers}
              jobId={result.job_id}
              generatedAt={result.generated_at}
            />
          </div>
        )}

        {/* How it works — asymmetric architectural guarantee + workflow */}
        <section id="cara-kerja" className="scroll-mt-20 border-t border-hairline bg-surface py-16 sm:py-24">
          <div className="container-page">
            <div className="max-w-2xl">
              <h2 className="font-display text-3xl font-normal tracking-[-0.02em] text-ink sm:text-4xl">
                Bukan chatbot yang menulis ulang
              </h2>
              <p className="mt-3 text-base leading-relaxed text-secondary">
                Model AI generatif bisa mengarang kutipan yang terdengar meyakinkan. Di SaringRiset,
                klasifier hanya memberi label peran pada kalimat yang sudah ada di dokumen Anda.
              </p>
            </div>

            <div className="mt-12 grid gap-10 lg:grid-cols-12 lg:items-start">
              <div className="divide-y divide-hairline border-y border-hairline lg:col-span-7">
                {[
                  {
                    artifact: <span className="folio-tag">[Hal. 4]</span>,
                    caption: "Offset karakter",
                    title: "Setiap sel memiliki alamat halaman",
                    body: "Setiap kutipan tampil verbatim bersama penanda halaman dan skor keyakinan model. Tidak ada parafrase atau sitasi rekaan.",
                  },
                  {
                    artifact: (
                      <span className="font-mono text-xs font-medium text-pine">
                        0 panggilan LLM
                      </span>
                    ),
                    caption: "Inferensi lokal",
                    title: "Dokumen tetap berada di server",
                    body: "Klasifikasi memakai SciBERT INT8 ONNX, TF-IDF LinearSVM, atau heuristik EN/ID secara lokal. Naskah PDF tidak dikirim ke API eksternal.",
                  },
                  {
                    artifact: (
                      <span className="font-mono text-xs font-medium text-ink">
                        .xlsx · .docx
                      </span>
                    ),
                    caption: "Audit SHA-256",
                    title: "Siap untuk skripsi, tesis, dan PKM",
                    body: "Proses hingga 10 PDF per batch dan ekspor tabel terformat lengkap dengan lembar audit hash halaman.",
                  },
                ].map((item) => (
                  <article
                    key={item.title}
                    className="grid gap-3 py-6 sm:grid-cols-[152px_1fr] sm:gap-6"
                  >
                    <div className="flex flex-col items-start gap-1 pt-0.5">
                      {item.artifact}
                      <span className="font-mono text-xs text-muted">{item.caption}</span>
                    </div>
                    <div>
                      <h3 className="text-base font-medium text-ink">{item.title}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-secondary">{item.body}</p>
                    </div>
                  </article>
                ))}
              </div>

              <div className="rounded-xl border border-hairline bg-canvas p-6 lg:col-span-5">
                <h3 className="text-sm font-medium text-ink">Alur pemrosesan</h3>
                <ol className="ml-2 mt-5 space-y-6 border-l border-hairline pl-6">
                  {[
                    [
                      "Tahap 1 · ≤ 10 PDF",
                      "Unggah batch PDF",
                      "Pilih hingga 10 PDF berteks dan centang persetujuan UU PDP. Dua PDF pertama gratis.",
                    ],
                    [
                      "Tahap 2 · 5 peran retoris",
                      "Saring dan klasifikasi kalimat",
                      "PyMuPDF mengekstrak teks per halaman, memisahkan kalimat, dan memberi label 5 peran retoris.",
                    ],
                    [
                      "Tahap 3 · Verifikasi & ekspor",
                      "Verifikasi dan ekspor",
                      "Periksa kutipan melalui penanda [Hal. X], lalu unduh matriks sebagai .xlsx atau .docx.",
                    ],
                  ].map(([stage, title, body]) => (
                    <li key={stage} className="relative">
                      <span
                        className="absolute -left-[29px] top-1.5 h-2 w-2 rounded-full border border-pine bg-canvas"
                        aria-hidden="true"
                      />
                      <p className="font-mono text-xs text-muted tabular">{stage}</p>
                      <p className="mt-1 text-sm font-medium text-ink">{title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-secondary">{body}</p>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        </section>

        {/* Measured benchmark section */}
        <section id="benchmark" className="scroll-mt-20 border-t border-hairline bg-canvas py-16 sm:py-24">
          <div className="container-page">
            <div className="grid items-start gap-10 lg:grid-cols-[0.9fr_1.1fr]">
              <div>
                <h2 className="font-display text-3xl font-normal tracking-[-0.02em] text-ink sm:text-4xl">
                  Akurasi terukur di dua korpus ilmiah
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-secondary">
                  Pipeline ML menguji model ekstraktif pada split uji resmi{" "}
                  <strong className="font-medium text-ink">PubMed 20k RCT</strong> dan{" "}
                  <strong className="font-medium text-ink">CSAbstruct</strong>. Seluruh fitur posisi
                  dan penanda retoris dibagi langsung antara skrip pelatihan dan API produksi.
                </p>
                <p className="mt-4 text-xs leading-relaxed text-muted">
                  Metrik lengkap, confusion matrix, dan seed tersimpan di{" "}
                  <code className="rounded-md border border-hairline bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                    ml/artifacts/metrics.json
                  </code>
                  . Jalankan{" "}
                  <code className="rounded-md border border-hairline bg-surface px-1.5 py-0.5 font-mono text-xs text-ink">
                    make smoke-ml
                  </code>{" "}
                  untuk verifikasi cepat tanpa GPU.
                </p>

                {/* Runtime fallback order */}
                <div className="mt-8 rounded-xl border border-hairline bg-surface">
                  <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
                    <span className="text-xs font-medium text-ink">
                      Urutan fallback inferensi server
                    </span>
                    <span className="font-mono text-xs text-muted">auto</span>
                  </div>
                  <div className="divide-y divide-hairline">
                    {[
                      ["1", "SciBERT INT8 ONNX", "Dipakai bila bundel ONNX tersedia"],
                      ["2", "TF-IDF + LinearSVM", "Model CPU cepat (~5 MB) terpaket"],
                      ["3", "Heuristik EN/ID", "Penanda frasa dan posisi kalimat"],
                    ].map(([order, name, note]) => (
                      <div key={order} className="flex items-center gap-3 px-4 py-3">
                        <span className="font-mono text-xs text-muted tabular">{order}</span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-ink">{name}</p>
                          <p className="text-xs text-secondary">{note}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Measured horizontal benchmark comparison chart */}
              <div className="surface-card p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-4">
                  <div>
                    <h3 className="text-base font-medium text-ink">
                      Perbandingan akurasi uji resmi
                    </h3>
                    <p className="mt-0.5 text-xs text-secondary">
                      Nilai akurasi (%) dan weighted-F1 (%) pada dataset standar
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs text-secondary">
                    <span className="h-2 w-2 rounded-sm bg-pine" aria-hidden="true" />
                    Model tertinggi
                  </span>
                </div>

                <div className="mt-6 space-y-8">
                  {MEASURED_BENCHMARKS.map((group) => (
                    <div key={group.dataset}>
                      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                        <h4 className="text-sm font-medium text-ink">{group.dataset}</h4>
                        <span className="font-mono text-xs text-muted">{group.splitNote}</span>
                      </div>
                      <div className="space-y-4">
                        {group.rows.map((row) => (
                          <div key={row.model}>
                            <div className="flex items-baseline justify-between gap-3 text-xs">
                              <span className={row.best ? "font-medium text-ink" : "text-secondary"}>
                                {row.model}
                              </span>
                              <span className="shrink-0 font-mono text-ink tabular">
                                {row.accuracy.toFixed(1)}%{" "}
                                <span className="text-muted">
                                  (F1 {row.weightedF1.toFixed(1)}%)
                                </span>
                              </span>
                            </div>
                            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-sm bg-raised">
                              <div
                                className={`h-full rounded-sm ${
                                  row.best ? "bg-pine" : "bg-ink/25"
                                }`}
                                style={{ width: `${row.accuracy}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <p className="mt-6 border-t border-hairline pt-4 text-xs leading-relaxed text-muted">
                  Skor keyakinan pada aplikasi adalah probabilitas model terhadap peran retoris,
                  bukan jaminan kebenaran ilmiah. Selalu periksa halaman sumber di PDF asli.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet archival light footer */}
      <footer className="border-t border-hairline bg-raised/60">
        <div className="container-page py-12">
          <div className="flex flex-col justify-between gap-10 md:flex-row">
            <div className="max-w-sm">
              <BrandMark />
              <p className="mt-3 text-sm leading-relaxed text-secondary">
                Matriks literatur ekstraktif untuk mahasiswa dan peneliti Indonesia. Setiap kalimat
                dapat dilacak ke halaman PDF aslinya.
              </p>
              <p className="mt-4 font-mono text-xs text-muted">
                Diproses sesuai UU PDP No. 27/2022
              </p>
            </div>
            <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
              <div>
                <h3 className="text-xs font-medium text-ink">Produk</h3>
                <ul className="mt-3 space-y-2 text-sm text-secondary">
                  <li>
                    <a href="#upload" className="hover:text-ink">
                      Unggah PDF
                    </a>
                  </li>
                  <li>
                    <a href="#cara-kerja" className="hover:text-ink">
                      Cara kerja
                    </a>
                  </li>
                  <li>
                    <a href="#benchmark" className="hover:text-ink">
                      Benchmark
                    </a>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => setPaywallOpen(true)}
                      className="hover:text-ink"
                    >
                      Paket {config.pack_credits} PDF
                    </button>
                  </li>
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-medium text-ink">Privasi & akses</h3>
                <ul className="mt-3 space-y-2 text-sm text-secondary">
                  <li>
                    <button
                      type="button"
                      onClick={() => setPrivacyOpen(true)}
                      className="hover:text-ink"
                    >
                      Privasi & UU PDP
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => setPrivacyOpen(true)}
                      className="hover:text-ink"
                    >
                      Hapus data saya
                    </button>
                  </li>
                  <li>
                    <Link to="/admin" className="hover:text-ink">
                      Konsol admin
                    </Link>
                  </li>
                </ul>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <h3 className="text-xs font-medium text-ink">Kontak</h3>
                <p className="mt-3 text-sm leading-relaxed text-secondary">
                  WhatsApp admin untuk verifikasi QRIS dan kode akses tersedia di modal paket.
                </p>
              </div>
            </div>
          </div>
          <div className="mt-10 flex flex-col justify-between gap-2 border-t border-hairline pt-6 text-xs text-muted sm:flex-row">
            <p>© {new Date().getFullYear()} SaringRiset AI. Hasil ekstraktif, bukan nasihat akademik.</p>
            <p>Zero-hallucination by design · tanpa API LLM eksternal</p>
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

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-lg border border-hairline bg-ink px-4 py-2 text-xs font-medium text-surface shadow-modal"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
