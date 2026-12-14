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
}: {
  label: string;
  value: string;
  hint: string;
  accent?: boolean;
}) {
  return (
    <div className={`card p-4 ${accent ? "border-amber-500/30 bg-amber-50/60" : ""}`}>
      <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-pine-900/45">{label}</p>
      <p className="mt-1.5 font-display text-2xl font-bold tracking-tight text-pine-950">{value}</p>
      <p className="mt-1 text-[10.5px] leading-relaxed text-pine-900/45">{hint}</p>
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
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-8 flex items-center justify-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-pine-900 text-white">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M6 3.75h8.25L18 7.5v12.75H6V3.75Zm8 0V7.5h4M9 11h6M9 14h6M9 17h3.5" strokeLinejoin="round" strokeLinecap="round" />
            </svg>
          </span>
          <span className="font-display text-xl font-bold text-pine-950">SaringRiset AI</span>
        </Link>
        <div className="card p-6 sm:p-8">
          <span className="eyebrow">Area admin</span>
          <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-pine-950">Masuk ke dashboard</h1>
          <p className="mt-2 text-[12.5px] leading-relaxed text-pine-900/55">
            Kelola kode akses, pantau pendapatan QRIS, dan lihat statistik penggunaan anonim.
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
                  className="input pr-16"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  autoFocus
                  required
                />
                <button
                  type="button"
                  onClick={() => setShow((value) => !value)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-[10px] font-bold text-pine-900/50 hover:bg-pine-900/5"
                  aria-label={show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                >
                  {show ? "Sembunyi" : "Lihat"}
                </button>
              </div>
            </div>
            {error && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[12px] font-medium text-red-800">
                {error}
              </p>
            )}
            <button type="submit" className="btn-primary w-full py-3" disabled={loading || !password}>
              {loading ? "Memeriksa…" : "Masuk"}
            </button>
          </form>
          <p className="mt-5 text-center text-[10.5px] leading-relaxed text-pine-900/40">
            Kata sandi diatur melalui variabel lingkungan <code className="font-mono">ADMIN_PASSWORD</code>.
            Jangan gunakan nilai bawaan di produksi.
          </p>
        </div>
        <p className="mt-6 text-center text-[11px] text-pine-900/40">
          <Link to="/" className="font-bold underline underline-offset-2 hover:text-pine-800">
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

  useEffect(() => {
    document.title = "Admin — SaringRiset AI";
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
    return () => {
      document.head.removeChild(robots);
      document.title = "SaringRiset AI — Literature Matrix tanpa halusinasi";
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

  const maxDaily = useMemo(
    () => Math.max(1, ...(stats?.usage.daily.map((day) => day.papers) ?? [1])),
    [stats],
  );

  if (!token) {
    return <LoginScreen onLogin={onLogin} />;
  }

  return (
    <div className="min-h-screen pb-16">
      <header className="border-b border-pine-900/10 bg-pine-950 text-white">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M6 3.75h8.25L18 7.5v12.75H6V3.75Zm8 0V7.5h4M9 11h6M9 14h6M9 17h3.5" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
            </span>
            <div>
              <p className="font-display text-lg font-bold leading-none">SaringRiset AI</p>
              <p className="mt-1 text-[9px] font-bold uppercase tracking-[0.18em] text-white/40">
                Admin console
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/" className="btn-ghost border-white/15 bg-white/5 px-3 py-2 text-[11px] text-white hover:bg-white/10 hover:text-white">
              Lihat aplikasi
            </Link>
            <button type="button" onClick={logout} className="rounded-xl border border-white/15 px-3 py-2 text-[11px] font-bold text-white/70 transition hover:bg-white/10 hover:text-white">
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="container-page pt-8">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <span className="eyebrow">Dashboard</span>
            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-pine-950">
              Kode akses & bukti pendapatan
            </h1>
            <p className="mt-1.5 text-[12px] text-pine-900/50">
              Statistik anonim. Tidak ada nama file, teks PDF, atau identitas mahasiswa di halaman ini.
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
              className="btn-ghost px-3 py-2 text-[11px]"
              disabled={downloadingLogs}
            >
              {downloadingLogs ? "Menyiapkan…" : "Unduh CSV log anonim"}
            </button>
            <button type="button" onClick={() => token && void load(token)} className="btn-ghost px-3 py-2 text-[11px]" disabled={loading}>
              {loading ? "Memuat…" : "Muat ulang data"}
            </button>
          </div>
        </div>

        {warning && (
          <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[11.5px] font-medium text-amber-900">
            {warning}
          </div>
        )}
        {error && (
          <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[11.5px] font-medium text-red-800">
            {error}
          </div>
        )}

        <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Pendapatan terverifikasi"
            value={stats ? formatIDR(stats.codes.revenue_idr) : "—"}
            hint={stats ? `${stats.codes.redeemed} kode terpakai · ${stats.codes.credits_redeemed} kredit` : "Memuat data"}
            accent
          />
          <StatCard
            label="Kode akses"
            value={stats ? `${stats.codes.redeemed}/${stats.codes.generated}` : "—"}
            hint="terpakai / dibuat"
          />
          <StatCard
            label="PDF diproses"
            value={stats ? String(stats.usage.papers_processed) : "—"}
            hint={stats ? `${stats.usage.jobs} job analisis` : "Memuat data"}
          />
          <StatCard
            label="Sesi unik (anonim)"
            value={stats ? String(stats.usage.unique_sessions) : "—"}
            hint="hash sesi, bukan identitas"
          />
        </section>

        <div className="mt-6 grid gap-5 lg:grid-cols-[0.92fr_1.08fr]">
          <section className="card p-5">
            <h2 className="font-display text-xl font-bold text-pine-950">Buat kode akses</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-pine-900/50">
              Kode disimpan sebagai hash. Kode lengkap hanya ditampilkan sekali di panel bawah.
            </p>
            <form onSubmit={generate} className="mt-4 space-y-3">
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
                    className="input"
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
                    className="input"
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
                  placeholder="mis. batch WhatsApp 14 Des"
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
              <div className="mt-5 rounded-2xl border border-pine-600/20 bg-pine-50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[12px] font-extrabold text-pine-950">
                    Kode baru ({generatedCodes.length})
                  </h3>
                  <button
                    type="button"
                    className="rounded-lg bg-white px-2.5 py-1 text-[10px] font-bold text-pine-800 ring-1 ring-pine-900/10 hover:bg-pine-100"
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
                    <li key={item.code} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-pine-900/10">
                      <code className="font-mono text-[13px] font-bold tracking-wider text-pine-950">{item.code}</code>
                      <button
                        type="button"
                        onClick={() => copy(item.code, item.code)}
                        className="text-[10px] font-bold text-pine-700 hover:text-pine-900"
                      >
                        {copyState === item.code ? "Tersalin" : "Salin"}
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[10px] leading-relaxed text-pine-900/50">
                  Bagikan melalui WhatsApp setelah pembayaran QRIS terverifikasi. Simpan daftar ini
                  sebelum meninggalkan halaman.
                </p>
              </div>
            )}
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-pine-900/10 px-5 py-4">
              <div>
                <h2 className="font-display text-xl font-bold text-pine-950">Bukti pendapatan</h2>
                <p className="text-[10.5px] text-pine-900/45">Kode yang sudah ditukar pengguna</p>
              </div>
              <span className="rounded-full bg-pine-50 px-2.5 py-1 text-[10px] font-bold text-pine-700">
                {stats?.revenue_proof.length ?? 0} baris
              </span>
            </div>
            <div className="max-h-[420px] overflow-auto scrollbar-thin">
              {stats?.revenue_proof.length ? (
                <table className="w-full text-left text-[11px]">
                  <thead className="sticky top-0 bg-paper text-[9px] uppercase tracking-wider text-pine-900/45">
                    <tr>
                      <th className="px-4 py-2 font-extrabold">Kode</th>
                      <th className="px-3 py-2 font-extrabold">Kredit</th>
                      <th className="px-3 py-2 font-extrabold">Nominal</th>
                      <th className="px-3 py-2 font-extrabold">Ditukar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-pine-900/5">
                    {stats.revenue_proof.map((row) => (
                      <tr key={`${row.code_preview}-${row.redeemed_at}`} className="hover:bg-pine-50/50">
                        <td className="px-4 py-2.5 font-mono font-bold text-pine-900">
                          {row.code_preview}
                          {row.note ? <span className="ml-1 font-sans text-[9px] font-normal text-pine-900/40">· {row.note}</span> : null}
                        </td>
                        <td className="px-3 py-2.5">{row.credits}</td>
                        <td className="px-3 py-2.5 font-semibold">{formatIDR(row.price_idr)}</td>
                        <td className="px-3 py-2.5 text-pine-900/50">{formatDate(row.redeemed_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="px-5 py-10 text-center text-[12px] text-pine-900/45">
                  Belum ada kode yang ditukar. Pendapatan akan muncul di sini setelah pengguna
                  memasukkan kode akses.
                </div>
              )}
            </div>
            <div className="border-t border-pine-900/10 bg-pine-50/60 px-5 py-2.5 text-[10px] text-pine-900/45">
              Nominal adalah harga paket yang tercatat saat kode dibuat. Verifikasi pembayaran QRIS
              dilakukan manual via WhatsApp; aplikasi ini bukan payment gateway.
            </div>
          </section>
        </div>

        <section className="mt-6 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-pine-900/10 px-5 py-4">
              <div>
                <h2 className="font-display text-xl font-bold text-pine-950">Riwayat kode akses</h2>
                <p className="text-[10.5px] text-pine-900/45">100 kode terbaru · kode disamarkan</p>
              </div>
            </div>
            <div className="max-h-[420px] overflow-auto scrollbar-thin">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-paper text-[9px] uppercase tracking-wider text-pine-900/45">
                  <tr>
                    <th className="px-4 py-2 font-extrabold">Kode</th>
                    <th className="px-3 py-2 font-extrabold">Kredit</th>
                    <th className="px-3 py-2 font-extrabold">Status</th>
                    <th className="px-3 py-2 font-extrabold">Dibuat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-pine-900/5">
                  {codes.map((row) => (
                    <tr key={row.id} className="hover:bg-pine-50/50">
                      <td className="px-4 py-2.5 font-mono font-bold text-pine-900">
                        {row.code_preview ?? row.preview ?? "SR-••••-••••"}
                      </td>
                      <td className="px-3 py-2.5">{row.credits}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                            row.status === "redeemed"
                              ? "bg-pine-100 text-pine-800"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {row.status === "redeemed" ? "terpakai" : "tersedia"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-pine-900/50">{formatDate(row.created_at)}</td>
                    </tr>
                  ))}
                  {!codes.length && (
                    <tr>
                      <td colSpan={4} className="px-4 py-10 text-center text-[12px] text-pine-900/45">
                        Belum ada kode. Buat paket pertama di panel kiri.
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
              <p className="mt-0.5 text-[10.5px] text-pine-900/45">Jumlah PDF diproses per hari</p>
              <div className="mt-4 space-y-2">
                {stats?.usage.daily.length ? (
                  stats.usage.daily.map((day) => (
                    <div key={day.day} className="flex items-center gap-2 text-[10px]">
                      <span className="w-16 shrink-0 font-mono text-pine-900/45">{day.day.slice(5)}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-pine-900/5">
                        <div
                          className="h-full rounded-full bg-pine-600"
                          style={{ width: `${Math.max(4, (day.papers / maxDaily) * 100)}%` }}
                        />
                      </div>
                      <span className="w-5 text-right font-bold text-pine-900/60">{day.papers}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-[11px] text-pine-900/40">Belum ada penggunaan.</p>
                )}
              </div>
            </div>

            <div className="card p-5">
              <h2 className="font-display text-lg font-bold text-pine-950">Peristiwa anonim</h2>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {stats?.usage.events.length ? (
                  stats.usage.events.map((event) => (
                    <span key={event.event} className="pill">
                      {event.event} <span className="text-pine-900/40">×{event.count}</span>
                    </span>
                  ))
                ) : (
                  <span className="text-[11px] text-pine-900/40">Belum ada event.</span>
                )}
              </div>
              <h3 className="mt-5 text-[9px] font-extrabold uppercase tracking-wider text-pine-900/40">
                Job terbaru
              </h3>
              <ul className="mt-2 space-y-1.5">
                {stats?.usage.recent_jobs.length ? (
                  stats.usage.recent_jobs.map((job) => (
                    <li key={`${job.id}-${job.created_at}`} className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="font-mono text-pine-900/55">{job.id}</span>
                      <span className="text-pine-900/40">{job.paper_count} PDF</span>
                      <span className="text-pine-900/35">{formatDate(job.created_at)}</span>
                    </li>
                  ))
                ) : (
                  <li className="text-[11px] text-pine-900/40">Belum ada job.</li>
                )}
              </ul>
            </div>
          </div>
        </section>

        <p className="mt-8 text-center text-[10px] text-pine-900/35">
          Data pada halaman ini bersifat pseudonim. UU PDP No. 27/2022 · SaringRiset AI v1.0
        </p>
      </main>
    </div>
  );
}
