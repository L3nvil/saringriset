import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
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
  accent = false,
  loading = false,
}: {
  label: string;
  value: string;
  hint: string;
  accent?: boolean;
  loading?: boolean;
}) {
  return (
    <div className={`card p-4 sm:p-5 ${accent ? "border-amber-500/40 bg-amber-50/75" : ""}`}>
      <p className="text-xs font-extrabold uppercase tracking-[0.11em] text-pine-900/75">{label}</p>
      {loading ? (
        <div className="skeleton mt-2 h-8 w-28" />
      ) : (
        <p className="tabular mt-1.5 font-display text-2xl font-bold tracking-tight text-pine-950 sm:text-3xl">
          {value}
        </p>
      )}
      <p className="mt-1 text-xs leading-relaxed text-pine-900/70">{hint}</p>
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
    <div className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-8 flex items-center justify-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-pine-900 text-white shadow-sm">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
              <path d="M6 3.75h8.25L18 7.5v12.75H6V3.75Zm8 0V7.5h4M9 11h6M9 14h6M9 17h3.5" strokeLinejoin="round" strokeLinecap="round" />
            </svg>
          </span>
          <span className="font-display text-xl font-bold text-pine-950">SaringRiset AI</span>
        </Link>
        <div className="card p-6 sm:p-8">
          <span className="eyebrow">Area Admin</span>
          <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-pine-950">
            Masuk ke dashboard
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-pine-900/75">
            Kelola kode akses, pantau pendapatan QRIS terverifikasi, dan unduh log penggunaan anonim.
          </p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-password" className="label">
                Kata sandi admin
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={show ? "text" : "password"}
                  className="input pr-24"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  autoFocus
                  required
                />
                <button
                  type="button"
                  onClick={() => setShow((value) => !value)}
                  className="absolute right-1.5 top-1/2 flex min-h-[34px] -translate-y-1/2 cursor-pointer items-center rounded-lg px-2.5 text-xs font-bold text-pine-900/75 hover:bg-pine-900/10 hover:text-pine-950"
                  aria-label={show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                >
                  {show ? "Sembunyi" : "Lihat"}
                </button>
              </div>
            </div>
            {error && (
              <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900">
                {error}
              </p>
            )}
            <button type="submit" className="btn-primary w-full py-3" disabled={loading || !password}>
              {loading ? "Memeriksa…" : "Masuk"}
            </button>
          </form>
          <p className="mt-5 text-center text-xs leading-relaxed text-pine-900/70">
            Kata sandi diatur melalui variabel <code className="font-mono font-semibold text-pine-950">ADMIN_PASSWORD</code>.
          </p>
        </div>
        <p className="mt-6 text-center text-xs text-pine-900/75">
          <Link to="/" className="font-bold underline underline-offset-2 hover:text-pine-950">
            ← Kembali ke aplikasi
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
  const [codeStatusFilter, setCodeStatusFilter] = useState<"all" | "unused" | "redeemed">("all");
  const [codeSearch, setCodeSearch] = useState("");

  useEffect(() => {
    document.title = "Admin | SaringRiset AI";
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
    return () => {
      document.head.removeChild(robots);
      document.title = "SaringRiset AI | Literature Matrix Ekstraktif";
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
      window.setTimeout(() => setCopyState(""), 1800);
    } catch {
      setCopyState("");
    }
  }

  const maxDaily = useMemo(
    () => Math.max(1, ...(stats?.usage.daily.map((day) => day.papers) ?? [1])),
    [stats],
  );

  const filteredCodes = useMemo(() => {
    const q = codeSearch.trim().toLowerCase();
    return codes.filter((row) => {
      if (codeStatusFilter === "redeemed" && row.status !== "redeemed") return false;
      if (codeStatusFilter === "unused" && row.status === "redeemed") return false;
      if (!q) return true;
      const preview = (row.code_preview ?? row.preview ?? "").toLowerCase();
      return preview.includes(q) || (row.note || "").toLowerCase().includes(q);
    });
  }, [codes, codeStatusFilter, codeSearch]);

  if (!token) {
    return <LoginScreen onLogin={onLogin} />;
  }

  return (
    <div className="min-h-dvh pb-16">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-pine-950 text-white">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                <path d="M6 3.75h8.25L18 7.5v12.75H6V3.75Zm8 0V7.5h4M9 11h6M9 14h6M9 17h3.5" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
            </span>
            <div>
              <p className="font-display text-lg font-bold leading-none">SaringRiset AI</p>
              <p className="mt-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white/75">
                Admin Console
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/"
              className="btn-sm inline-flex min-h-[40px] items-center rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-bold text-white transition-colors hover:bg-white/20"
            >
              Lihat aplikasi
            </Link>
            <button
              type="button"
              onClick={logout}
              className="inline-flex min-h-[40px] cursor-pointer items-center rounded-xl border border-white/20 px-3.5 text-xs font-bold text-white/90 transition-colors hover:bg-white/15 hover:text-white"
            >
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="container-page pt-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="eyebrow">Dashboard</span>
            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-pine-950">
              Kode akses &amp; bukti pendapatan
            </h1>
            <p className="mt-1.5 text-sm text-pine-900/75">
              Statistik anonim sesuai UU PDP. Tidak ada nama file, teks PDF, atau identitas pengguna.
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
                  setError(caught instanceof ApiError ? caught.message : "Gagal mengunduh log CSV.");
                } finally {
                  setDownloadingLogs(false);
                }
              }}
              className="btn-ghost btn-sm"
              disabled={downloadingLogs}
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 15.5h12" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {downloadingLogs ? "Menyiapkan…" : "Unduh CSV log anonim"}
            </button>
            <button
              type="button"
              onClick={() => token && void load(token)}
              className="btn-ghost btn-sm"
              disabled={loading}
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M16 10a6 6 0 1 1-1.76-4.24M16 4v3.5h-3.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {loading ? "Memuat…" : "Muat ulang"}
            </button>
          </div>
        </div>

        {warning && (
          <div className="mt-4 rounded-xl border border-amber-400/50 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-950">
            {warning}
          </div>
        )}
        {error && (
          <div role="alert" className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
            {error}
          </div>
        )}

        <section className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Pendapatan terverifikasi"
            value={stats ? formatIDR(stats.codes.revenue_idr) : "—"}
            hint={stats ? `${stats.codes.redeemed} kode terpakai · ${stats.codes.credits_redeemed} kredit` : "Memuat data"}
            loading={loading && !stats}
            accent
          />
          <StatCard
            label="Kode akses"
            value={stats ? `${stats.codes.redeemed} / ${stats.codes.generated}` : "—"}
            hint="terpakai / dibuat"
            loading={loading && !stats}
          />
          <StatCard
            label="PDF diproses"
            value={stats ? String(stats.usage.papers_processed) : "—"}
            hint={stats ? `${stats.usage.jobs} job analisis` : "Memuat data"}
            loading={loading && !stats}
          />
          <StatCard
            label="Sesi unik (anonim)"
            value={stats ? String(stats.usage.unique_sessions) : "—"}
            hint="hash sesi, bukan identitas"
            loading={loading && !stats}
          />
        </section>

        <div className="mt-6 grid gap-5 lg:grid-cols-[0.92fr_1.08fr]">
          <section className="card p-5 sm:p-6">
            <h2 className="font-display text-xl font-bold text-pine-950">Buat kode akses</h2>
            <p className="mt-1 text-xs leading-relaxed text-pine-900/75">
              Kode disimpan sebagai hash SHA-256. Kode asli hanya tampil sekali di bawah setelah dibuat.
            </p>
            <form onSubmit={generate} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pack-count" className="label">
                    Jumlah kode
                  </label>
                  <input
                    id="pack-count"
                    type="number"
                    min={1}
                    max={100}
                    className="input tabular"
                    value={count}
                    onChange={(event) => setCount(Math.max(1, Math.min(100, Number(event.target.value) || 1)))}
                  />
                </div>
                <div>
                  <label htmlFor="pack-credits" className="label">
                    Kredit per kode
                  </label>
                  <input
                    id="pack-credits"
                    type="number"
                    min={1}
                    max={1000}
                    className="input tabular"
                    value={credits}
                    onChange={(event) => setCredits(Math.max(1, Math.min(1000, Number(event.target.value) || 1)))}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="pack-note" className="label">
                  Catatan (opsional)
                </label>
                <input
                  id="pack-note"
                  className="input"
                  placeholder="mis. batch WhatsApp 15 Des"
                  value={note}
                  maxLength={200}
                  onChange={(event) => setNote(event.target.value)}
                />
              </div>
              <button type="submit" className="btn-primary w-full py-3" disabled={generating}>
                {generating ? "Membuat kode…" : `Buat ${count} kode × ${credits} kredit`}
              </button>
            </form>

            {generatedCodes.length > 0 && (
              <div className="mt-5 rounded-2xl border border-pine-700/25 bg-pine-50 p-4" aria-live="polite">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-pine-950">
                    Kode baru ({generatedCodes.length})
                  </h3>
                  <button
                    type="button"
                    className="btn-ghost btn-sm bg-white"
                    onClick={() =>
                      copy(
                        generatedCodes.map((item) => `${item.code} (${item.credits} kredit)`).join("\n"),
                        "all",
                      )
                    }
                  >
                    {copyState === "all" ? "Tersalin!" : "Salin semua"}
                  </button>
                </div>
                <ul className="mt-3 space-y-2">
                  {generatedCodes.map((item) => (
                    <li
                      key={item.code}
                      className="flex items-center justify-between gap-2 rounded-xl border border-pine-900/15 bg-white px-3.5 py-2.5"
                    >
                      <code className="font-mono text-sm font-bold tracking-wider text-pine-950">
                        {item.code}
                      </code>
                      <button
                        type="button"
                        onClick={() => copy(item.code, item.code)}
                        className="min-h-[34px] cursor-pointer rounded-lg px-2.5 text-xs font-bold text-pine-800 hover:bg-pine-50 hover:text-pine-950"
                      >
                        {copyState === item.code ? "Tersalin" : "Salin"}
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs leading-relaxed text-pine-900/75">
                  Kirimkan kode melalui WhatsApp setelah pembayaran QRIS terverifikasi. Simpan sebelum
                  meninggalkan halaman.
                </p>
              </div>
            )}
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-pine-900/15 px-5 py-4">
              <div>
                <h2 className="font-display text-xl font-bold text-pine-950">Bukti pendapatan</h2>
                <p className="text-xs text-pine-900/70">Kode yang telah ditukar pengguna</p>
              </div>
              <span className="pill tabular bg-pine-50 text-pine-900">
                {stats?.revenue_proof.length ?? 0} transaksi
              </span>
            </div>
            <div className="max-h-[420px] overflow-auto scrollbar-thin">
              {stats?.revenue_proof.length ? (
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-paper text-[11px] uppercase tracking-wider text-pine-900/75">
                    <tr>
                      <th className="px-4 py-2.5 font-extrabold">Kode</th>
                      <th className="px-3 py-2.5 font-extrabold">Kredit</th>
                      <th className="px-3 py-2.5 font-extrabold">Nominal</th>
                      <th className="px-3 py-2.5 font-extrabold">Ditukar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-pine-900/10">
                    {stats.revenue_proof.map((row) => (
                      <tr key={`${row.code_preview}-${row.redeemed_at}`} className="hover:bg-pine-50/50">
                        <td className="px-4 py-3 font-mono font-bold text-pine-950">
                          {row.code_preview}
                          {row.note ? (
                            <span className="ml-1.5 font-sans text-xs font-normal text-pine-900/70">
                              · {row.note}
                            </span>
                          ) : null}
                        </td>
                        <td className="tabular px-3 py-3 font-semibold text-pine-900">{row.credits}</td>
                        <td className="tabular px-3 py-3 font-bold text-pine-950">{formatIDR(row.price_idr)}</td>
                        <td className="tabular px-3 py-3 text-pine-900/75">{formatDate(row.redeemed_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="px-5 py-12 text-center text-sm text-pine-900/70">
                  Belum ada kode yang ditukar. Pendapatan akan muncul di sini setelah pengguna
                  menukarkan kode akses.
                </div>
              )}
            </div>
            <div className="border-t border-pine-900/15 bg-pine-50/70 px-5 py-3 text-xs text-pine-900/75">
              Nominal adalah harga paket tercatat saat kode dibuat. Verifikasi QRIS dilakukan manual via
              WhatsApp; aplikasi ini bukan payment gateway.
            </div>
          </section>
        </div>

        <section className="mt-6 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="card overflow-hidden">
            <div className="flex flex-col justify-between gap-3 border-b border-pine-900/15 px-5 py-4 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-display text-xl font-bold text-pine-950">Riwayat kode akses</h2>
                <p className="text-xs text-pine-900/70">100 kode terbaru · kode disamarkan</p>
              </div>
              <div className="inline-flex rounded-xl border border-pine-900/15 bg-paper p-0.5" role="group" aria-label="Filter status kode">
                {(
                  [
                    ["all", "Semua"],
                    ["unused", "Tersedia"],
                    ["redeemed", "Terpakai"],
                  ] as const
                ).map(([status, label]) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setCodeStatusFilter(status)}
                    aria-pressed={codeStatusFilter === status}
                    className={`min-h-[34px] cursor-pointer rounded-lg px-2.5 text-xs font-bold transition-colors ${
                      codeStatusFilter === status
                        ? "bg-pine-800 text-white"
                        : "text-pine-900/75 hover:text-pine-950"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="border-b border-pine-900/10 bg-paper/50 px-5 py-2.5">
              <label htmlFor="admin-code-search" className="sr-only">
                Cari kode atau catatan
              </label>
              <input
                id="admin-code-search"
                type="search"
                value={codeSearch}
                onChange={(event) => setCodeSearch(event.target.value)}
                placeholder="Cari prefix kode atau catatan…"
                className="input min-h-[38px] text-xs"
              />
            </div>

            <div className="max-h-[420px] overflow-auto scrollbar-thin">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-paper text-[11px] uppercase tracking-wider text-pine-900/75">
                  <tr>
                    <th className="px-4 py-2.5 font-extrabold">Kode</th>
                    <th className="px-3 py-2.5 font-extrabold">Kredit</th>
                    <th className="px-3 py-2.5 font-extrabold">Status</th>
                    <th className="px-3 py-2.5 font-extrabold">Dibuat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-pine-900/10">
                  {filteredCodes.map((row) => (
                    <tr key={row.id} className="hover:bg-pine-50/50">
                      <td className="px-4 py-3 font-mono font-bold text-pine-950">
                        {row.code_preview ?? row.preview ?? "SR-••••-••••"}
                        {row.note ? (
                          <span className="ml-1.5 font-sans text-xs font-normal text-pine-900/70">
                            · {row.note}
                          </span>
                        ) : null}
                      </td>
                      <td className="tabular px-3 py-3 font-semibold text-pine-900">{row.credits}</td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            row.status === "redeemed"
                              ? "bg-pine-100 text-pine-900"
                              : "bg-slate-200/80 text-slate-800"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              row.status === "redeemed" ? "bg-pine-700" : "bg-slate-500"
                            }`}
                            aria-hidden="true"
                          />
                          {row.status === "redeemed" ? "Terpakai" : "Tersedia"}
                        </span>
                      </td>
                      <td className="tabular px-3 py-3 text-pine-900/75">{formatDate(row.created_at)}</td>
                    </tr>
                  ))}
                  {!filteredCodes.length && (
                    <tr>
                      <td colSpan={4} className="px-4 py-10 text-center text-sm text-pine-900/70">
                        {codes.length
                          ? "Tidak ada kode yang cocok dengan filter."
                          : "Belum ada kode. Buat paket pertama di panel kiri."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-5">
            <div className="card p-5">
              <h2 className="font-display text-lg font-bold text-pine-950">Penggunaan harian</h2>
              <p className="mt-0.5 text-xs text-pine-900/70">Jumlah PDF diproses per hari</p>
              <div className="mt-4 space-y-2.5">
                {stats?.usage.daily.length ? (
                  stats.usage.daily.map((day) => (
                    <div key={day.day} className="flex items-center gap-2.5 text-xs">
                      <span className="tabular w-16 shrink-0 font-mono text-pine-900/75">{day.day.slice(5)}</span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-pine-900/10">
                        <div
                          className="h-full rounded-full bg-pine-700"
                          style={{ width: `${Math.max(4, (day.papers / maxDaily) * 100)}%` }}
                        />
                      </div>
                      <span className="tabular w-7 text-right font-bold text-pine-950">{day.papers}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-pine-900/70">Belum ada penggunaan tercatat.</p>
                )}
              </div>
            </div>

            <div className="card p-5">
              <h2 className="font-display text-lg font-bold text-pine-950">Aktivitas anonim</h2>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {stats?.usage.events.length ? (
                  stats.usage.events.map((event) => (
                    <span key={event.event} className="pill tabular">
                      {event.event} <span className="text-pine-900/70">×{event.count}</span>
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-pine-900/70">Belum ada aktivitas.</span>
                )}
              </div>
              <h3 className="mt-5 text-xs font-extrabold uppercase tracking-wider text-pine-900/75">
                Job terbaru
              </h3>
              <ul className="mt-2.5 space-y-2">
                {stats?.usage.recent_jobs.length ? (
                  stats.usage.recent_jobs.map((job) => (
                    <li key={`${job.id}-${job.created_at}`} className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-pine-900">{job.id}</span>
                      <span className="tabular font-semibold text-pine-900/75">{job.paper_count} PDF</span>
                      <span className="tabular text-pine-900/70">{formatDate(job.created_at)}</span>
                    </li>
                  ))
                ) : (
                  <li className="text-xs text-pine-900/70">Belum ada job.</li>
                )}
              </ul>
            </div>
          </div>
        </section>

        <p className="mt-8 text-center text-xs text-pine-900/70">
          Data di halaman ini hanya memuat ID acak tanpa identitas pengguna. UU PDP No. 27/2022 · SaringRiset AI v1.0
        </p>
      </main>
    </div>
  );
}
