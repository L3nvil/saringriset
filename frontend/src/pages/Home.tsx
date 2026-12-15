import { useCallback, useEffect, useRef, useState } from "react";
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

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-pine-900 text-white shadow-sm">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M6 3.75h8.25L18 7.5v12.75H6V3.75Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M14 3.75V7.5h4M9 11h6M9 14h6M9 17h3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-paper bg-amber-500" />
      </span>
      <span className="leading-none">
        <span className="block font-display text-lg font-bold tracking-tight text-pine-950">
          SaringRiset<span className="text-pine-600"> AI</span>
        </span>
        <span className="mt-0.5 block text-[9px] font-extrabold uppercase tracking-[0.18em] text-pine-900/40">
          Literature Matrix
        </span>
      </span>
    </span>
  );
}

function HeroPreview() {
  return (
    <div className="relative mx-auto w-full max-w-lg">
      <div className="absolute -left-3 top-10 hidden rotate-[-4deg] rounded-xl border border-pine-900/10 bg-white px-3 py-2 text-[10px] font-bold text-pine-800 shadow-card sm:block">
        100% verbatim
      </div>
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-pine-900/10 bg-pine-950 px-4 py-2.5">
          <div className="flex gap-1.5" aria-hidden="true">
            <span className="h-2 w-2 rounded-full bg-red-400" />
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            <span className="h-2 w-2 rounded-full bg-pine-400" />
          </div>
          <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/60">
            Ilustrasi tampilan
          </span>
        </div>
        <div className="p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="h-2.5 w-32 rounded bg-pine-900/15" />
            <div className="rounded-full bg-pine-50 px-2 py-1 text-[9px] font-bold text-pine-700">
              10 PDF
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {["Latar", "Tujuan", "Metode", "Hasil", "Kesimpulan"].map((label, index) => (
              <div
                key={label}
                className={`rounded-lg border p-2 ${
                  index === 3
                    ? "col-span-2 border-pine-600/30 bg-pine-50"
                    : "border-pine-900/10 bg-white"
                }`}
              >
                <div className="text-[8px] font-extrabold uppercase tracking-wider text-pine-700">
                  {label}
                </div>
                <div className="mt-1.5 space-y-1" aria-hidden="true">
                  <div className="h-1.5 w-full rounded bg-pine-900/15" />
                  <div className="h-1.5 w-4/5 rounded bg-pine-900/10" />
                </div>
                {index === 3 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1">
                    <span className="rounded bg-pine-900 px-1.5 py-0.5 font-mono text-[8px] font-bold text-white">
                      [Hal. 4]
                    </span>
                    <span className="rounded-full border border-pine-600/20 bg-white px-1.5 py-0.5 text-[8px] font-bold text-pine-700">
                      91% yakin
                    </span>
                  </div>
                )}
              </div>
            ))}
            <div className="rounded-lg border border-dashed border-pine-900/15 p-2">
              <div className="text-[8px] font-extrabold uppercase tracking-wider text-pine-900/35">
                kosong
              </div>
              <div className="mt-1.5 text-[8px] leading-tight text-pine-900/35">bukan karangan</div>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between rounded-lg bg-paper px-2.5 py-2">
            <span className="text-[9px] font-semibold text-pine-900/55">
              Kalimat asli • halaman • confidence
            </span>
            <span className="rounded-md bg-pine-800 px-2 py-1 text-[8px] font-bold text-white">
              Ekspor .xlsx
            </span>
          </div>
        </div>
      </div>
      <div className="absolute -bottom-4 right-4 rotate-[3deg] rounded-xl border border-pine-900/10 bg-amber-400 px-3 py-2 text-[10px] font-extrabold text-pine-950 shadow-card">
        Tanpa sitasi karangan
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
      showToast("Matriks berhasil disusun.");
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
  }

  const remaining = balance?.total_remaining;

  return (
    <div className="min-h-screen">
      <a
        href="#upload"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-pine-900 focus:px-4 focus:py-2 focus:text-white"
      >
        Lompat ke unggah PDF
      </a>

      <header className="sticky top-0 z-40 border-b border-pine-900/10 bg-paper/85 backdrop-blur-md">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <Link to="/" aria-label="SaringRiset AI — beranda">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-6 text-[12px] font-bold text-pine-900/60 md:flex" aria-label="Navigasi utama">
            <a href="#cara-kerja" className="transition hover:text-pine-900">
              Cara kerja
            </a>
            <a href="#benchmark" className="transition hover:text-pine-900">
              Benchmark
            </a>
            <button type="button" onClick={() => setPrivacyOpen(true)} className="transition hover:text-pine-900">
              Privasi
            </button>
            <Link to="/admin" className="transition hover:text-pine-900">
              Admin
            </Link>
          </nav>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaywallOpen(true)}
              className="group inline-flex items-center gap-2 rounded-full border border-pine-900/10 bg-white px-3 py-2 text-[11px] font-bold text-pine-900 shadow-sm transition hover:border-pine-900/25"
              title="Sisa kuota PDF Anda"
            >
              <span className="h-2 w-2 rounded-full bg-pine-500 group-hover:animate-pulse-soft" aria-hidden="true" />
              {remaining === undefined ? "Memuat kuota…" : `${remaining} PDF tersisa`}
              {balance && balance.paid_credits > 0 ? (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] text-amber-800">
                  +{balance.paid_credits}
                </span>
              ) : null}
            </button>
            <button type="button" onClick={() => setPrivacyOpen(true)} className="btn-ghost hidden px-3 py-2 text-[11px] sm:inline-flex">
              Privasi &amp; Hapus Data
            </button>
          </div>
        </div>
      </header>

      {backendIssue && (
        <div className="border-b border-amber-600/20 bg-amber-50">
          <div className="container-page py-2 text-center text-[11px] font-semibold text-amber-900">
            Server API belum terhubung. Pastikan layanan backend aktif dan variabel{" "}
            <code className="font-mono">VITE_API_BASE_URL</code> sudah dikonfigurasi.
          </div>
        </div>
      )}

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute inset-0 bg-grid-paper bg-[size:36px_36px] opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" />
          <div className="container-page relative grid items-center gap-12 pb-16 pt-12 lg:grid-cols-[1.08fr_0.92fr] lg:pb-24 lg:pt-20">
            <div className="animate-fade-up">
              <span className="eyebrow">
                <span className="h-1.5 w-1.5 rounded-full bg-pine-600" aria-hidden="true" />
                Zero-hallucination · ekstraktif
              </span>
              <h1 className="mt-5 font-display text-[2.6rem] font-bold leading-[1.02] tracking-tight text-pine-950 sm:text-6xl">
                Review 10 jurnal,
                <br />
                <span className="relative inline-block">
                  <span className="relative z-10">tanpa takut</span>
                  <span className="absolute inset-x-0 bottom-1.5 z-0 h-3 -rotate-1 bg-amber-400/70" aria-hidden="true" />
                </span>{" "}
                sitasi karangan.
              </h1>
              <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-pine-900/70 sm:text-base">
                SaringRiset AI menyusun <strong className="font-bold text-pine-950">Literature Matrix</strong> dari
                tumpukan PDF — setiap sel berisi kalimat asli, halaman persisnya, dan skor keyakinan model.
                Bukan ringkasan AI. Bukan sitasi rekaan.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <a href="#upload" className="btn-primary px-5 py-3 text-[13px]">
                  Mulai dengan {config.free_pdf_limit} PDF gratis
                  <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                    <path d="M10.7 3.3a1 1 0 0 0-1.4 1.4L13.6 9H3a1 1 0 1 0 0 2h10.6l-4.3 4.3a1 1 0 0 0 1.4 1.4l6-6a1 1 0 0 0 0-1.4l-6-6Z" />
                  </svg>
                </a>
                <a href="#cara-kerja" className="btn-ghost px-5 py-3 text-[13px]">
                  Lihat cara kerjanya
                </a>
              </div>
              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] font-semibold text-pine-900/55">
                <span className="inline-flex items-center gap-1.5">
                  <CheckIcon /> Tanpa API LLM
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckIcon /> Ekspor .xlsx & .docx
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckIcon /> Indonesia & English
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckIcon /> UU PDP No. 27/2022
                </span>
              </div>
            </div>
            <div className="animate-fade-up lg:pl-6" style={{ animationDelay: "80ms" }}>
              <HeroPreview />
            </div>
          </div>
        </section>

        {/* Stats strip */}
        <section className="border-y border-pine-900/10 bg-white/60">
          <div className="container-page grid grid-cols-2 divide-x divide-y divide-pine-900/10 sm:grid-cols-4 sm:divide-y-0">
            {[
              ["5", "peran retoris"],
              ["100%", "kalimat verbatim"],
              ["0", "LLM generatif"],
              [formatIDR(config.pack_price_idr), `${config.pack_credits} PDF setelah gratis`],
            ].map(([value, label]) => (
              <div key={label} className="px-4 py-5 text-center sm:py-6">
                <div className="font-display text-2xl font-bold text-pine-950">{value}</div>
                <div className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-pine-900/45">
                  {label}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Uploader */}
        <section id="upload" className="scroll-mt-24 py-14 sm:py-20">
          <div className="container-page">
            <div className="mx-auto max-w-4xl">
              <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                <div>
                  <span className="eyebrow">Langkah 1 · unggah</span>
                  <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-pine-950 sm:text-4xl">
                    Satu batch. Satu matriks.
                  </h2>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-pine-900/60">
                    Tarik hingga {config.max_batch_files} PDF sekaligus (maks. {config.max_pdf_mb} MB per file).
                    Skripsi, tesis, PKM, atau tugas makalah — semuanya diproses lokal di server.
                  </p>
                </div>
                <div className="rounded-xl border border-pine-900/10 bg-white px-3.5 py-2 text-right shadow-sm">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-pine-900/40">Sisa kuota</p>
                  <p className="font-display text-xl font-bold text-pine-950">
                    {remaining === undefined ? "—" : remaining} <span className="text-xs font-sans font-semibold text-pine-900/45">PDF</span>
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
                  className={`relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-10 text-center transition ${
                    dragActive
                      ? "border-pine-600 bg-pine-50"
                      : "border-pine-900/15 bg-paper/50 hover:border-pine-900/30 hover:bg-pine-50/40"
                  }`}
                >
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-pine-900 text-white shadow-sm">
                    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                      <path d="M12 16V4m0 0 4 4m-4-4L8 8" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15" strokeLinecap="round" />
                    </svg>
                  </div>
                  <p className="mt-4 text-sm font-extrabold text-pine-950">
                    Tarik PDF ke sini, atau pilih manual
                  </p>
                  <p className="mt-1 text-[12px] text-pine-900/50">
                    Hanya PDF berteks (bukan hasil pindai). Maks. {config.max_batch_files} file per batch.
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
                  >
                    <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                      <path d="M10 2a1 1 0 0 1 1 1v6h6a1 1 0 1 1 0 2h-6v6a1 1 0 1 1-2 0v-6H3a1 1 0 1 1 0-2h6V3a1 1 0 0 1 1-1Z" />
                    </svg>
                    Pilih PDF
                  </button>
                </div>

                {fileError && (
                  <p role="alert" className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[12px] font-medium text-amber-900">
                    {fileError}
                  </p>
                )}

                {files.length > 0 && (
                  <ul className="mt-4 space-y-2" aria-label="File yang dipilih">
                    {files.map((file, index) => (
                      <li
                        key={`${file.name}-${file.lastModified}-${index}`}
                        className="flex items-center gap-3 rounded-xl border border-pine-900/10 bg-white px-3 py-2.5"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-[9px] font-extrabold text-red-700">
                          PDF
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-bold text-pine-950">{file.name}</span>
                          <span className="text-[10px] text-pine-900/45">{formatBytes(file.size)}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => removeFile(index)}
                          className="rounded-lg p-2 text-pine-900/40 transition hover:bg-red-50 hover:text-red-700"
                          aria-label={`Hapus ${file.name}`}
                        >
                          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                            <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
                          </svg>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-5 rounded-xl border border-pine-900/10 bg-pine-50/50 p-3.5">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(event) => setConsent(event.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-pine-900/25 text-pine-700 focus:ring-pine-600"
                    />
                    <span className="text-[11.5px] leading-relaxed text-pine-900/70">
                      Saya menyetujui pemrosesan file PDF untuk menyusun matriks sesuai{" "}
                      <button
                        type="button"
                        onClick={() => setPrivacyOpen(true)}
                        className="font-bold text-pine-800 underline decoration-pine-400 underline-offset-2 hover:text-pine-950"
                      >
                        Kebijakan Privasi & UU PDP No. 27/2022
                      </button>
                      . Saya memahami bahwa PDF saya tidak dikirim ke layanan LLM mana pun.
                    </span>
                  </label>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mt-3 flex flex-col justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-[12px] font-medium text-red-800 sm:flex-row sm:items-center"
                  >
                    <span>{error}</span>
                    {error.toLowerCase().includes("kuota") && (
                      <button type="button" onClick={() => setPaywallOpen(true)} className="btn-accent shrink-0 px-3 py-1.5 text-[11px]">
                        Buka paket
                      </button>
                    )}
                  </div>
                )}

                {result?.errors?.length ? (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-900">
                      Sebagian file tidak diproses
                    </p>
                    <ul className="mt-1.5 space-y-1 text-[11.5px] leading-relaxed text-amber-900/80">
                      {result.errors.map((item, index) => (
                        <li key={`${item.filename}-${index}`}>
                          <strong>{item.filename}:</strong> {item.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="mt-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <p className="text-[11px] leading-relaxed text-pine-900/45">
                    {files.length
                      ? `${files.length} PDF siap diproses · menggunakan ${files.length} kuota`
                      : "Belum ada file dipilih."}
                    <br className="hidden sm:block" />
                    Estimasi 3–15 detik per PDF, tergantung panjang artikel.
                  </p>
                  <button type="submit" className="btn-primary px-5 py-3 text-[13px]" disabled={loading || !files.length || !consent}>
                    {loading ? (
                      <>
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" />
                        Menyusun matriks…
                      </>
                    ) : (
                      <>
                        Susun Literature Matrix
                        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                          <path d="M10.7 3.3a1 1 0 0 0-1.4 1.4L13.6 9H3a1 1 0 1 0 0 2h10.6l-4.3 4.3a1 1 0 0 0 1.4 1.4l6-6a1 1 0 0 0 0-1.4l-6-6Z" />
                        </svg>
                      </>
                    )}
                  </button>
                </div>
              </form>

              {result && (
                <div className="mt-5 flex flex-col justify-between gap-3 rounded-2xl border border-pine-600/20 bg-pine-50 px-4 py-3 sm:flex-row sm:items-center">
                  <div>
                    <p className="text-[12px] font-extrabold text-pine-900">
                      Matriks siap · {result.processed} dari {result.requested} PDF · {result.processing_ms} ms
                    </p>
                    <p className="text-[10.5px] text-pine-900/50">
                      Setiap sel dapat diverifikasi ke halaman PDF. Ekspor berisi audit trail.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => handleExport("xlsx")} className="btn-primary px-3 py-2 text-[11px]" disabled={exporting !== null}>
                      {exporting === "xlsx" ? "Menyiapkan…" : "Unduh .xlsx"}
                    </button>
                    <button type="button" onClick={() => handleExport("docx")} className="btn-ghost px-3 py-2 text-[11px]" disabled={exporting !== null}>
                      {exporting === "docx" ? "Menyiapkan…" : "Unduh .docx"}
                    </button>
                    <button type="button" onClick={() => setPrivacyOpen(true)} className="btn-ghost border-red-200 px-3 py-2 text-[11px] text-red-700 hover:bg-red-50">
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
            <MatrixTable papers={result.papers} jobId={result.job_id} generatedAt={result.generated_at} />
          </div>
        )}

        {/* Why */}
        <section id="cara-kerja" className="scroll-mt-24 border-t border-pine-900/10 bg-white/60 py-14 sm:py-20">
          <div className="container-page">
            <div className="mx-auto max-w-2xl text-center">
              <span className="eyebrow">Kenapa bukan chatbot?</span>
              <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-pine-950 sm:text-4xl">
                LLM menulis. SaringRiset <span className="text-pine-600">menunjuk.</span>
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-pine-900/60">
                Chatbot bisa mengarang kutipan yang terlihat meyakinkan. Di sini, model hanya memberi
                label peran pada kalimat yang sudah ada. Anda selalu bisa membuka PDF dan menemukan
                kalimat itu di halaman yang tertulis.
              </p>
            </div>
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {[
                {
                  title: "Setiap sel punya alamat",
                  body: "Kalimat verbatim + penanda [Hal. X] + skor keyakinan. Tanpa parafrase, tanpa sitasi karangan.",
                  icon: (
                    <path d="M6 3.75h8.25L18 7.5v12.75H6V3.75Zm8 0V7.5h4M9 11h6M9 14h6M9 17h3.5" />
                  ),
                },
                {
                  title: "Nol API LLM generatif",
                  body: "SciBERT INT8 / TF-IDF-SVM / heuristik EN-ID berjalan di server sendiri. PDF tidak keluar dari infrastruktur Anda.",
                  icon: (
                    <path d="M12 3 4.5 6v5.2c0 4.5 3.1 8.7 7.5 9.8 4.4-1.1 7.5-5.3 7.5-9.8V6L12 3Zm3.2 6.2-4 4a1 1 0 0 1-1.4 0L8 11.4l1.4-1.4 1.1 1.1 3.3-3.3 1.4 1.4Z" />
                  ),
                },
                {
                  title: "Siap untuk tugas nyata",
                  body: "Batch 10 PDF, ekspor .xlsx/.docx dengan audit trail, cocok untuk review jurnal, skripsi, tesis, dan PKM.",
                  icon: (
                    <path d="M4 4h16v16H4V4Zm3 4h10M7 11h10M7 14h6" />
                  ),
                },
              ].map((item) => (
                <article key={item.title} className="card p-5 transition hover:-translate-y-0.5 hover:shadow-lift">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-pine-50 text-pine-700">
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {item.icon}
                    </svg>
                  </div>
                  <h3 className="mt-4 text-sm font-extrabold text-pine-950">{item.title}</h3>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-pine-900/60">{item.body}</p>
                </article>
              ))}
            </div>

            <div className="mt-12 grid gap-4 sm:grid-cols-3">
              {[
                ["01", "Unggah batch", "Pilih hingga 10 PDF. Centang persetujuan UU PDP. Dua PDF pertama gratis."],
                ["02", "Saring kalimat", "Ekstraksi teks + pemisahan kalimat + klasifikasi 5 peran retoris secara lokal."],
                ["03", "Verifikasi & ekspor", "Buka halaman [Hal. X], cek kutipan, lalu unduh matriks .xlsx atau .docx."],
              ].map(([number, title, body]) => (
                <div key={number} className="flex gap-3">
                  <span className="font-display text-2xl font-bold text-pine-300">{number}</span>
                  <div>
                    <h3 className="text-[13px] font-extrabold text-pine-950">{title}</h3>
                    <p className="mt-1 text-[12px] leading-relaxed text-pine-900/55">{body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Benchmark */}
        <section id="benchmark" className="scroll-mt-24 py-14 sm:py-20">
          <div className="container-page">
            <div className="grid items-start gap-8 lg:grid-cols-2">
              <div>
                <span className="eyebrow">Reproducible pipeline</span>
                <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-pine-950 sm:text-4xl">
                  Bukan klaim. Ada benchmark.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-pine-900/60">
                  Pipeline ML membandingkan tiga tier pada <strong>PubMed 20k RCT</strong> dan{" "}
                  <strong>CSAbstruct</strong>: TF-IDF + LinearSVM, TF-IDF + RandomForest, dan SciBERT
                  fine-tuning. Artefak terbaik diekspor ke ONNX INT8 untuk inferensi CPU yang cepat.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {["TF-IDF + LinearSVM", "TF-IDF + RandomForest", "SciBERT", "ONNX INT8"].map((item) => (
                    <span key={item} className="pill">
                      {item}
                    </span>
                  ))}
                </div>
                <p className="mt-5 text-[11.5px] leading-relaxed text-pine-900/50">
                  Hasil lengkap, confusion matrix, dan perintah reproduksi ada di{" "}
                  <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-pine-800 ring-1 ring-pine-900/10">
                    ml/artifacts/metrics.json
                  </code>{" "}
                  dan README. Jalankan <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-pine-800 ring-1 ring-pine-900/10">make smoke-ml</code>{" "}
                  untuk verifikasi cepat tanpa GPU.
                </p>
              </div>
              <div className="card overflow-hidden">
                <div className="flex items-center justify-between border-b border-pine-900/10 bg-pine-950 px-4 py-3">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/70">
                    Tier inferensi
                  </span>
                  <span className="rounded-full bg-pine-700 px-2 py-0.5 text-[9px] font-bold text-white">
                    auto-fallback
                  </span>
                </div>
                <div className="divide-y divide-pine-900/10">
                  {[
                    ["01", "SciBERT INT8 ONNX", "Tier terbaik bila artefak tersedia", "≥85% target macro-F1"],
                    ["02", "TF-IDF + LinearSVM", "Cepat, ringan, tanpa GPU", "baseline terukur"],
                    ["03", "Heuristik EN/ID", "Selalu tersedia; cue + posisi kalimat", "zero-dependency fallback"],
                  ].map(([number, title, body, badge]) => (
                    <div key={number} className="flex items-center gap-3 px-4 py-3.5">
                      <span className="font-mono text-[10px] font-bold text-pine-400">{number}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-extrabold text-pine-950">{title}</p>
                        <p className="text-[10.5px] text-pine-900/50">{body}</p>
                      </div>
                      <span className="shrink-0 rounded-full bg-pine-50 px-2 py-1 text-[9px] font-bold text-pine-700">
                        {badge}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="bg-pine-50/70 px-4 py-3 text-[10.5px] leading-relaxed text-pine-900/55">
                  Confidence adalah probabilitas model, bukan jaminan kebenaran. Selalu verifikasi
                  kutipan di PDF asli — itulah inti zero-hallucination.
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-pine-900/10 bg-pine-950 text-white">
        <div className="container-page py-10">
          <div className="flex flex-col justify-between gap-8 md:flex-row">
            <div className="max-w-sm">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10">
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    <path d="M6 3.75h8.25L18 7.5v12.75H6V3.75Zm8 0V7.5h4M9 11h6M9 14h6M9 17h3.5" strokeLinejoin="round" strokeLinecap="round" />
                  </svg>
                </span>
                <span className="font-display text-lg font-bold">SaringRiset AI</span>
              </div>
              <p className="mt-3 text-[12px] leading-relaxed text-white/55">
                Matriks literatur ekstraktif untuk mahasiswa dan peneliti Indonesia. Setiap kalimat
                dapat dilacak ke halaman PDF aslinya.
              </p>
              <p className="mt-4 text-[10px] uppercase tracking-[0.14em] text-white/35">
                Diproses sesuai UU PDP No. 27/2022
              </p>
            </div>
            <div className="grid grid-cols-2 gap-10 sm:grid-cols-3">
              <div>
                <h3 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/40">Produk</h3>
                <ul className="mt-3 space-y-2 text-[12px] text-white/65">
                  <li><a href="#upload" className="hover:text-white">Unggah PDF</a></li>
                  <li><a href="#cara-kerja" className="hover:text-white">Cara kerja</a></li>
                  <li><a href="#benchmark" className="hover:text-white">Benchmark</a></li>
                  <li><button type="button" onClick={() => setPaywallOpen(true)} className="hover:text-white">Paket {config.pack_credits} PDF</button></li>
                </ul>
              </div>
              <div>
                <h3 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/40">Legal</h3>
                <ul className="mt-3 space-y-2 text-[12px] text-white/65">
                  <li><button type="button" onClick={() => setPrivacyOpen(true)} className="hover:text-white">Privasi & UU PDP</button></li>
                  <li><button type="button" onClick={() => setPrivacyOpen(true)} className="hover:text-white">Hapus data saya</button></li>
                  <li><Link to="/admin" className="hover:text-white">Admin</Link></li>
                </ul>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <h3 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/40">Kontak</h3>
                <p className="mt-3 text-[12px] leading-relaxed text-white/60">
                  WhatsApp admin untuk pembayaran dan kode akses. Nomor tercantum di modal paket.
                </p>
              </div>
            </div>
          </div>
          <div className="mt-10 flex flex-col justify-between gap-2 border-t border-white/10 pt-5 text-[10px] text-white/35 sm:flex-row">
            <p>© {new Date().getFullYear()} SaringRiset AI. Hasil ekstraktif, bukan nasihat akademik.</p>
            <p>Zero-hallucination by design · tidak ada API LLM eksternal.</p>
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
          className="fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-pine-950 px-4 py-2 text-[12px] font-bold text-white shadow-lift"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 text-pine-600" fill="currentColor" aria-hidden="true">
      <path d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4l3.3 3.29 7.3-7.3a1 1 0 0 1 1.4 0Z" />
    </svg>
  );
}
