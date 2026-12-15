import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  ListChecks,
  LogOut,
  Menu,
  Receipt,
  RefreshCw,
  X,
} from "lucide-react";
import BrandMark from "../components/BrandMark";
import {
  ADMIN_TOKEN_KEY,
  ApiError,
  adminCodes,
  adminGenerateCodes,
  adminLogin,
  adminStats,
  downloadAdminLogs,
  formatDate,
  formatIDR,
  type AdminCode,
  type AdminStats,
} from "../lib/api";

function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="surface-card p-5">
      <p className="text-xs text-secondary">{label}</p>
      <p className="mt-2 font-display text-[28px] font-normal leading-none text-ink tabular">
        {value}
      </p>
      <p className="mt-2 text-xs text-muted tabular">{hint}</p>
    </div>
  );
}

function LoginScreen({
  onLogin,
}: {
  onLogin: (token: string, warning?: string | null) => void;
}) {
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await adminLogin(password);
      onLogin(response.token, response.warning);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Login gagal.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-6 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Link to="/">
            <BrandMark />
          </Link>
        </div>
        <div className="surface-card p-6 sm:p-8">
          <p className="font-mono text-xs text-muted">Area admin</p>
          <h1 className="mt-1 font-display text-3xl font-normal tracking-tight text-ink">
            Masuk konsol admin
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-secondary">
            Kelola kode akses, pantau bukti pendapatan QRIS, dan lihat statistik penggunaan anonim.
          </p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-password" className="field-label">
                Kata sandi admin
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={show ? "text" : "password"}
                  className="input-field pr-11"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  autoFocus
                  required
                />
                <button
                  type="button"
                  onClick={() => setShow((value) => !value)}
                  className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted transition-colors duration-150 ease-archival hover:bg-raised hover:text-ink"
                  aria-label={show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                >
                  {show ? (
                    <EyeOff size={16} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Eye size={16} strokeWidth={1.5} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
            {error && (
              <p
                role="alert"
                className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
              >
                {error}
              </p>
            )}
            <button type="submit" className="btn-primary w-full" disabled={loading || !password}>
              {loading ? "Memeriksa…" : "Masuk"}
            </button>
          </form>
          <p className="mt-5 text-center text-xs leading-relaxed text-muted">
            Kata sandi diatur melalui variabel lingkungan{" "}
            <code className="font-mono text-secondary">ADMIN_PASSWORD</code>.
          </p>
        </div>
        <p className="mt-6 text-center text-xs text-secondary">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 font-medium hover:text-ink"
          >
            <ArrowLeft size={14} strokeWidth={1.5} aria-hidden="true" />
            Kembali ke aplikasi
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function Admin() {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_KEY);
    } catch {
      return null;
    }
  });
  const [warning, setWarning] = useState("");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [codes, setCodes] = useState<AdminCode[]>([]);
  const [generatedCodes, setGeneratedCodes] = useState<{ code: string; credits: number }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [count, setCount] = useState(1);
  const [credits, setCredits] = useState(10);
  const [note, setNote] = useState("");
  const [copyState, setCopyState] = useState("");
  const [generating, setGenerating] = useState(false);
  const [downloadingLogs, setDownloadingLogs] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    document.title = "Admin — SaringRiset AI";
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
    return () => {
      document.head.removeChild(robots);
      document.title = "SaringRiset AI — Matriks Literatur Ekstraktif";
    };
  }, []);

  function logout() {
    setToken(null);
    setStats(null);
    setCodes([]);
    setGeneratedCodes([]);
    try {
      sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {
      // ignore storage errors
    }
  }

  async function load(activeToken: string) {
    setLoading(true);
    setError("");
    try {
      const [statsResponse, codesResponse] = await Promise.all([
        adminStats(activeToken),
        adminCodes(activeToken, 100),
      ]);
      setStats(statsResponse);
      setCodes(codesResponse.codes);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        logout();
        setError("Sesi admin berakhir. Silakan masuk kembali.");
      } else {
        setError(caught instanceof ApiError ? caught.message : "Gagal memuat data admin.");
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!token) return;
    void load(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  function onLogin(newToken: string, loginWarning?: string | null) {
    setToken(newToken);
    try {
      sessionStorage.setItem(ADMIN_TOKEN_KEY, newToken);
    } catch {
      // ignore storage errors
    }
    if (loginWarning) setWarning(loginWarning);
  }

  async function generate(event: FormEvent) {
    event.preventDefault();
    if (!token) return;
    setGenerating(true);
    setError("");
    try {
      const response = await adminGenerateCodes(token, { count, credits, note });
      setGeneratedCodes(
        response.codes
          .filter((item) => Boolean(item.code))
          .map((item) => ({ code: item.code as string, credits: item.credits })),
      );
      setNote("");
      setWarning(response.warning);
      await load(token);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) logout();
      setError(caught instanceof ApiError ? caught.message : "Gagal membuat kode.");
    } finally {
      setGenerating(false);
    }
  }

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState(key);
      window.setTimeout(() => setCopyState(""), 1500);
    } catch {
      setCopyState("");
    }
  }

  const dailySeries = useMemo(() => stats?.usage.daily ?? [], [stats]);
  const maxDaily = useMemo(
    () => Math.max(1, ...dailySeries.map((day) => day.papers)),
    [dailySeries],
  );
  const peakDay = useMemo(() => {
    if (!dailySeries.length) return "";
    return dailySeries.reduce((best, item) => (item.papers >= best.papers ? item : best)).day;
  }, [dailySeries]);

  if (!token) {
    return <LoginScreen onLogin={onLogin} />;
  }

  const navItems = [
    { href: "#ringkasan", label: "Ringkasan", icon: LayoutGrid, count: null },
    { href: "#buat-kode", label: "Buat kode", icon: KeyRound, count: null },
    {
      href: "#pendapatan",
      label: "Bukti pendapatan",
      icon: Receipt,
      count: stats ? stats.revenue_proof.length : null,
    },
    {
      href: "#riwayat-kode",
      label: "Riwayat kode",
      icon: ListChecks,
      count: codes.length ? codes.length : null,
    },
    {
      href: "#aktivitas",
      label: "Aktivitas anonim",
      icon: Activity,
      count: stats ? stats.usage.jobs : null,
    },
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="px-2 pb-4">
          <BrandMark />
          <p className="mt-2 font-mono text-xs text-muted">Konsol admin</p>
        </div>

        <p className="mt-4 px-2 pb-2 text-xs text-muted">Menu</p>
        <nav className="space-y-1" aria-label="Navigasi admin">
          {navItems.map((item, idx) => {
            const Icon = item.icon;
            const active = idx === 0;
            return (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={`flex h-9 items-center justify-between gap-2 rounded-lg px-2 text-sm transition-colors duration-150 ease-archival ${
                  active
                    ? "border border-hairline bg-surface font-medium text-ink shadow-card"
                    : "text-secondary hover:bg-surface/60 hover:text-ink"
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <span className="flex w-5 shrink-0 items-center justify-center text-muted">
                    <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count !== null && (
                  <span className="font-mono text-xs text-muted tabular">{item.count}</span>
                )}
              </a>
            );
          })}
        </nav>
      </div>

      <div className="space-y-1 border-t border-hairline pt-4">
        <Link
          to="/"
          className="flex h-9 items-center gap-2.5 rounded-lg px-2 text-sm text-secondary transition-colors duration-150 ease-archival hover:bg-surface/60 hover:text-ink"
        >
          <span className="flex w-5 shrink-0 items-center justify-center text-muted">
            <ExternalLink size={16} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span>Lihat aplikasi</span>
        </Link>
        <button
          type="button"
          onClick={logout}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm text-secondary transition-colors duration-150 ease-archival hover:bg-surface/60 hover:text-ink"
        >
          <span className="flex w-5 shrink-0 items-center justify-center text-muted">
            <LogOut size={16} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas text-ink lg:flex">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-hairline bg-raised lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile top bar + drawer */}
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-hairline bg-raised px-4 lg:hidden">
        <BrandMark />
        <button
          type="button"
          onClick={() => setSidebarOpen((open) => !open)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-hairline bg-surface text-ink"
          aria-label={sidebarOpen ? "Tutup menu admin" : "Buka menu admin"}
        >
          {sidebarOpen ? (
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Menu size={18} strokeWidth={1.5} aria-hidden="true" />
          )}
        </button>
      </header>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            className="fixed inset-0 bg-ink/40"
            aria-label="Tutup navigasi"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 h-full w-64 border-r border-hairline bg-raised">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main workspace */}
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-[1440px] p-6 lg:p-8">
          <div
            id="ringkasan"
            className="scroll-mt-16 flex flex-col justify-between gap-4 border-b border-hairline pb-6 sm:flex-row sm:items-end"
          >
            <div>
              <h1 className="font-display text-3xl font-normal tracking-[-0.02em] text-ink">
                Ringkasan operasional
              </h1>
              <p className="mt-1 text-sm text-secondary">
                Statistik pseudonim dan pengelolaan kode akses. Tidak ada nama file atau teks PDF di
                konsol ini.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (!token) return;
                  setDownloadingLogs(true);
                  try {
                    await downloadAdminLogs(token);
                  } catch (caught) {
                    setError(
                      caught instanceof ApiError ? caught.message : "Gagal mengunduh log CSV.",
                    );
                  } finally {
                    setDownloadingLogs(false);
                  }
                }}
                className="btn-nav btn-secondary"
                disabled={downloadingLogs}
              >
                <Download size={16} strokeWidth={1.5} aria-hidden="true" />
                {downloadingLogs ? "Menyiapkan…" : "Unduh CSV log"}
              </button>
              <button
                type="button"
                onClick={() => token && void load(token)}
                className="btn-nav btn-secondary"
                disabled={loading}
              >
                <RefreshCw
                  size={16}
                  strokeWidth={1.5}
                  className={loading ? "animate-spin" : ""}
                  aria-hidden="true"
                />
                {loading ? "Memuat…" : "Muat ulang"}
              </button>
            </div>
          </div>

          {warning && (
            <div className="mt-4 rounded-lg border border-caution/20 bg-caution-soft px-4 py-3 text-xs font-medium text-caution">
              {warning}
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-xs font-medium text-danger"
            >
              {error}
            </div>
          )}

          {/* 4 compact stat cards */}
          <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Pendapatan terverifikasi"
              value={stats ? formatIDR(stats.codes.revenue_idr) : "—"}
              hint={
                stats
                  ? `${stats.codes.redeemed} kode terpakai · ${stats.codes.credits_redeemed} kredit`
                  : "Memuat data"
              }
            />
            <StatCard
              label="Kode terpakai"
              value={stats ? `${stats.codes.redeemed}/${stats.codes.generated}` : "—"}
              hint="Terpakai dari total dibuat"
            />
            <StatCard
              label="PDF diproses"
              value={stats ? String(stats.usage.papers_processed) : "—"}
              hint={stats ? `${stats.usage.jobs} job analisis` : "Memuat data"}
            />
            <StatCard
              label="Sesi unik (anonim)"
              value={stats ? String(stats.usage.unique_sessions) : "—"}
              hint="Hash sesi, bukan identitas"
            />
          </section>

          {/* Primary asymmetric data row: wide chart + narrower code generator */}
          <div className="mt-6 grid gap-6 lg:grid-cols-[1.65fr_1fr]">
            <section className="surface-card p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-hairline pb-4">
                <div>
                  <h2 className="text-base font-medium text-ink">Penggunaan harian</h2>
                  <p className="mt-0.5 text-xs text-secondary">
                    Jumlah PDF diproses per hari
                  </p>
                </div>
                {dailySeries.length > 0 && (
                  <span className="font-mono text-xs text-muted tabular">
                    Puncak: {maxDaily} PDF
                  </span>
                )}
              </div>

              {dailySeries.length ? (
                <div className="relative mt-6 h-72">
                  {/* Horizontal gridlines */}
                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-8 top-2 flex flex-col justify-between"
                    aria-hidden="true"
                  >
                    {(maxDaily >= 2 ? [maxDaily, Math.round(maxDaily / 2), 0] : [maxDaily, 0]).map(
                      (tick, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <span className="w-7 text-right font-mono text-xs text-muted tabular">
                            {tick}
                          </span>
                          <span className="h-px flex-1 bg-hairline" />
                        </div>
                      ),
                    )}
                  </div>

                  {/* Bars */}
                  <div className="relative flex h-full items-end gap-2 pl-9 pt-2">
                    {dailySeries.map((day) => {
                      const heightPct = Math.max(6, Math.round((day.papers / maxDaily) * 100));
                      const isPeak = day.day === peakDay && day.papers > 0;
                      return (
                        <div
                          key={day.day}
                          className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                        >
                          <div className="flex w-full flex-1 items-end justify-center pb-2">
                            <div
                              title={`${day.day}: ${day.papers} PDF (${day.jobs} job)`}
                              className={`w-full max-w-[36px] rounded-t-sm transition-colors duration-150 ease-archival ${
                                isPeak ? "bg-pine" : "bg-ink/20 hover:bg-ink/35"
                              }`}
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                          <span className="h-6 truncate font-mono text-xs text-muted tabular">
                            {day.day.slice(5)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex h-72 items-center justify-center rounded-lg border border-dashed border-hairline bg-canvas text-xs text-muted">
                  Belum ada data pemrosesan harian.
                </div>
              )}
            </section>

            <section id="buat-kode" className="scroll-mt-16 surface-card p-6">
              <h2 className="text-base font-medium text-ink">Buat kode akses</h2>
              <p className="mt-1 text-xs leading-relaxed text-secondary">
                Kode disimpan sebagai hash. Kode lengkap hanya ditampilkan sekali di bawah setelah
                dibuat.
              </p>
              <form onSubmit={generate} className="mt-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="pack-count" className="field-label">
                      Jumlah kode
                    </label>
                    <input
                      id="pack-count"
                      type="number"
                      min={1}
                      max={100}
                      className="input-field font-mono tabular"
                      value={count}
                      onChange={(event) =>
                        setCount(Math.max(1, Math.min(100, Number(event.target.value) || 1)))
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor="pack-credits" className="field-label">
                      Kredit per kode
                    </label>
                    <input
                      id="pack-credits"
                      type="number"
                      min={1}
                      max={1000}
                      className="input-field font-mono tabular"
                      value={credits}
                      onChange={(event) =>
                        setCredits(Math.max(1, Math.min(1000, Number(event.target.value) || 1)))
                      }
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="pack-note" className="field-label">
                    Catatan (opsional)
                  </label>
                  <input
                    id="pack-note"
                    className="input-field"
                    placeholder="Batch WhatsApp 15 Des"
                    value={note}
                    maxLength={200}
                    onChange={(event) => setNote(event.target.value)}
                  />
                </div>
                <button type="submit" className="btn-primary w-full" disabled={generating}>
                  {generating ? "Membuat kode…" : `Buat ${count} kode × ${credits} kredit`}
                </button>
              </form>

              {generatedCodes.length > 0 && (
                <div className="mt-5 rounded-xl border border-pine/20 bg-pine-soft/50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-medium text-ink tabular">
                      Kode baru ({generatedCodes.length})
                    </h3>
                    <button
                      type="button"
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-hairline bg-surface px-2.5 text-xs font-medium text-ink hover:bg-raised"
                      onClick={() =>
                        copy(
                          generatedCodes
                            .map((item) => `${item.code} (${item.credits} kredit)`)
                            .join("\n"),
                          "all",
                        )
                      }
                    >
                      {copyState === "all" ? "Tersalin" : "Salin semua"}
                    </button>
                  </div>
                  <ul className="mt-3 space-y-2">
                    {generatedCodes.map((item) => (
                      <li
                        key={item.code}
                        className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-surface px-3 py-2"
                      >
                        <code className="font-mono text-sm font-medium tracking-wider text-ink">
                          {item.code}
                        </code>
                        <button
                          type="button"
                          onClick={() => copy(item.code, item.code)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-pine hover:text-pine-hover"
                        >
                          {copyState === item.code ? (
                            <>
                              <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                              Tersalin
                            </>
                          ) : (
                            <>
                              <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
                              Salin
                            </>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs leading-relaxed text-secondary">
                    Kirim via WhatsApp setelah pembayaran QRIS terverifikasi. Simpan daftar ini
                    sebelum meninggalkan halaman.
                  </p>
                </div>
              )}
            </section>
          </div>

          {/* Ledger tables */}
          <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
            <section id="pendapatan" className="scroll-mt-16 surface-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-hairline px-5 py-4">
                <div>
                  <h2 className="text-base font-medium text-ink">Bukti pendapatan</h2>
                  <p className="text-xs text-secondary">Kode yang sudah ditukar pengguna</p>
                </div>
                <span className="font-mono text-xs text-muted tabular">
                  {stats?.revenue_proof.length ?? 0} baris
                </span>
              </div>
              <div className="max-h-[420px] overflow-auto scrollbar-thin">
                {stats?.revenue_proof.length ? (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-hairline bg-raised text-secondary">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Kode</th>
                        <th className="px-3 py-2.5 text-right font-medium">Kredit</th>
                        <th className="px-3 py-2.5 text-right font-medium">Nominal</th>
                        <th className="px-4 py-2.5 text-right font-medium">Ditukar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {stats.revenue_proof.map((row) => (
                        <tr
                          key={`${row.code_preview}-${row.redeemed_at}`}
                          className="transition-colors duration-150 ease-archival hover:bg-raised/40"
                        >
                          <td className="px-4 py-3 font-mono font-medium text-ink">
                            {row.code_preview}
                            {row.note ? (
                              <span className="ml-2 font-sans text-xs font-normal text-muted">
                                · {row.note}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular">{row.credits}</td>
                          <td className="px-3 py-3 text-right font-mono font-medium text-ink tabular">
                            {formatIDR(row.price_idr)}
                          </td>
                          <td className="px-4 py-3 text-right text-secondary tabular">
                            {formatDate(row.redeemed_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="px-5 py-12 text-center text-xs text-muted">
                    Belum ada kode yang ditukar. Pendapatan akan muncul setelah pengguna memasukkan
                    kode akses.
                  </div>
                )}
              </div>
              <div className="border-t border-hairline bg-canvas px-5 py-3 text-xs text-muted">
                Nominal mengikuti harga paket saat kode dibuat. Verifikasi QRIS dilakukan manual
                via WhatsApp.
              </div>
            </section>

            <section id="riwayat-kode" className="scroll-mt-16 surface-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-hairline px-5 py-4">
                <div>
                  <h2 className="text-base font-medium text-ink">Riwayat kode akses</h2>
                  <p className="text-xs text-secondary">100 kode terbaru (kode disamarkan)</p>
                </div>
                <span className="font-mono text-xs text-muted tabular">{codes.length}</span>
              </div>
              <div className="max-h-[420px] overflow-auto scrollbar-thin">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-hairline bg-raised text-secondary">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Kode</th>
                      <th className="px-3 py-2.5 text-right font-medium">Kredit</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-4 py-2.5 text-right font-medium">Dibuat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {codes.map((row) => {
                      const redeemed = row.status === "redeemed";
                      return (
                        <tr
                          key={row.id}
                          className="transition-colors duration-150 ease-archival hover:bg-raised/40"
                        >
                          <td className="px-4 py-3 font-mono font-medium text-ink">
                            {row.code_preview ?? row.preview ?? "SR-••••-••••"}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular">{row.credits}</td>
                          <td className="px-3 py-3">
                            <span className="inline-flex items-center gap-1.5 text-xs text-ink">
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  redeemed ? "bg-positive" : "bg-muted"
                                }`}
                                aria-hidden="true"
                              />
                              {redeemed ? "Terpakai" : "Tersedia"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right text-secondary tabular">
                            {formatDate(row.created_at)}
                          </td>
                        </tr>
                      );
                    })}
                    {!codes.length && (
                      <tr>
                        <td colSpan={4} className="px-4 py-12 text-center text-xs text-muted">
                          Belum ada kode. Buat paket pertama di panel di atas.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Anonymous events & recent jobs ledger */}
          <section id="aktivitas" className="scroll-mt-16 mt-6 grid gap-6 lg:grid-cols-2">
            <div className="surface-card p-5">
              <h2 className="text-base font-medium text-ink">Peristiwa anonim</h2>
              <p className="mt-0.5 text-xs text-secondary">
                Frekuensi event pemakaian sistem tanpa identitas
              </p>
              <div className="mt-4 divide-y divide-hairline border-t border-hairline">
                {stats?.usage.events.length ? (
                  stats.usage.events.map((event) => (
                    <div
                      key={event.event}
                      className="flex items-center justify-between py-2.5 text-xs"
                    >
                      <span className="font-mono text-ink">{event.event}</span>
                      <span className="font-mono text-secondary tabular">{event.count}</span>
                    </div>
                  ))
                ) : (
                  <p className="py-4 text-xs text-muted">Belum ada peristiwa tercatat.</p>
                )}
              </div>
            </div>

            <div className="surface-card p-5">
              <h2 className="text-base font-medium text-ink">Job terbaru</h2>
              <p className="mt-0.5 text-xs text-secondary">
                Batch analisis terakhir (pseudonim)
              </p>
              <div className="mt-4 divide-y divide-hairline border-t border-hairline">
                {stats?.usage.recent_jobs.length ? (
                  stats.usage.recent_jobs.map((job) => (
                    <div
                      key={`${job.id}-${job.created_at}`}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <span className="truncate font-mono text-ink">{job.id}</span>
                      <span className="shrink-0 font-mono text-secondary tabular">
                        {job.paper_count} PDF
                      </span>
                      <span className="shrink-0 text-muted tabular">
                        {formatDate(job.created_at)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="py-4 text-xs text-muted">Belum ada job tercatat.</p>
                )}
              </div>
            </div>
          </section>

          <p className="mt-8 text-center font-mono text-xs text-muted">
            Data pada halaman ini bersifat pseudonim · UU PDP No. 27/2022 · SaringRiset AI v1.0
          </p>
        </div>
      </main>
    </div>
  );
}
