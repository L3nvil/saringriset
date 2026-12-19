import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { Check, Copy, Download, Eye, EyeOff, LogOut, RefreshCw, Search } from "lucide-react";
import BrandMark from "../components/BrandMark";
import LanguageSwitcher from "../components/LanguageSwitcher";
import {
  ADMIN_TOKEN_KEY,
  ApiError,
  adminCodes,
  adminGenerateCodes,
  adminLogin,
  adminStats,
  downloadAdminLogs,
  formatIDR,
  type AdminCode,
  type AdminStats,
} from "../lib/api";
import { useLanguage } from "../lib/i18n";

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
    <div className={`surface-card p-4 sm:p-5 ${accent ? "border-pine/30 bg-pine-soft/45" : ""}`}>
      <p className="font-mono text-xs uppercase tracking-wider text-secondary">{label}</p>
      {loading ? (
        <div className="skeleton mt-2 h-8 w-28" />
      ) : (
        <p className="tabular mt-1.5 font-display text-2xl font-medium tracking-tight text-ink sm:text-3xl">
          {value}
        </p>
      )}
      <p className="mt-1 text-xs text-muted">{hint}</p>
    </div>
  );
}

function LoginScreen({
  onLogin,
}: {
  onLogin: (token: string, warning?: string | null) => void;
}) {
  const { t } = useLanguage();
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
      setError(caught instanceof ApiError ? caught.message : t.admin.errLogin);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center bg-canvas px-4 py-10">
      <div className="absolute right-4 top-4 sm:right-6 sm:top-5">
        <LanguageSwitcher variant="navbar" />
      </div>
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center">
          <Link to="/">
            <BrandMark />
          </Link>
        </div>
        <div className="surface-card p-6">
          <h1 className="font-display text-2xl font-normal tracking-[-0.02em] text-ink">
            {t.admin.consoleTitle}
          </h1>
          <form onSubmit={submit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="admin-password" className="field-label">
                {t.admin.password}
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
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink"
                  aria-label={show ? t.admin.hidePassword : t.admin.showPassword}
                >
                  {show ? <EyeOff size={16} strokeWidth={1.5} aria-hidden="true" /> : <Eye size={16} strokeWidth={1.5} aria-hidden="true" />}
                </button>
              </div>
            </div>
            {error && (
              <p role="alert" className="rounded-lg border border-danger/25 bg-danger-soft px-3.5 py-2 text-xs font-medium text-danger">
                {error}
              </p>
            )}
            <button type="submit" className="btn-primary w-full" disabled={loading || !password}>
              {loading ? t.admin.signingIn : t.admin.signIn}
            </button>
          </form>
        </div>
        <p className="mt-4 text-center text-xs text-muted">
          <Link to="/" className="hover:text-ink hover:underline">
            {t.admin.backHome}
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function Admin() {
  const { t, formatDate } = useLanguage();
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
    const prevTitle = document.title;
    document.title = t.admin.documentTitle;
    const existing = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const prevRobots = existing?.content ?? null;
    if (existing) {
      existing.content = "noindex, nofollow";
      return () => {
        if (prevRobots !== null) existing.content = prevRobots;
        document.title = prevTitle;
      };
    }
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
    return () => {
      document.head.removeChild(robots);
      document.title = prevTitle;
    };
  }, [t.admin.documentTitle]);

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
        setError(t.admin.errSessionExpired);
      } else {
        setError(caught instanceof ApiError ? caught.message : t.admin.errLoad);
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
      setError(caught instanceof ApiError ? caught.message : t.admin.errGenerate);
    } finally {
      setGenerating(false);
    }
  }

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState(key);
      window.setTimeout(() => setCopyState(""), 1600);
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

  const initialLoading = loading && !stats;

  return (
    <div className="min-h-dvh bg-canvas pb-16 text-ink">
      <header className="sticky top-0 z-30 border-b border-hairline bg-canvas/95 backdrop-blur-sm">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Link to="/">
              <BrandMark />
            </Link>
            <span className="font-mono text-xs text-muted">{t.admin.breadcrumb}</span>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher variant="navbar" withDivider />
            <Link to="/" className="btn-secondary btn-nav whitespace-nowrap">
              {t.admin.appBtn}
            </Link>
            <button type="button" onClick={logout} className="btn-secondary btn-nav whitespace-nowrap">
              <LogOut size={14} strokeWidth={1.6} aria-hidden="true" />
              {t.admin.signOut}
            </button>
          </div>
        </div>
      </header>

      <main className="container-page pt-7">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-normal tracking-[-0.02em] text-ink sm:text-3xl">
              {t.admin.heading}
            </h1>
            <span className="rounded-md bg-pine-soft px-2 py-0.5 font-mono text-xs text-pine">
              {t.admin.badge}
            </span>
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
                  setError(caught instanceof ApiError ? caught.message : t.admin.errCsv);
                } finally {
                  setDownloadingLogs(false);
                }
              }}
              className="btn-secondary btn-sm min-w-[116px]"
              disabled={downloadingLogs}
            >
              <Download size={14} strokeWidth={1.6} aria-hidden="true" />
              {downloadingLogs ? t.admin.exporting : t.admin.exportCsv}
            </button>
            <button
              type="button"
              onClick={() => token && void load(token)}
              className="btn-secondary btn-sm min-w-[96px]"
              disabled={loading}
            >
              <RefreshCw size={14} strokeWidth={1.6} className={loading ? "animate-spin" : ""} aria-hidden="true" />
              {loading ? t.admin.syncing : t.admin.refresh}
            </button>
          </div>
        </div>

        {warning && (
          <div className="mt-4 rounded-lg border border-caution/25 bg-caution-soft px-4 py-2.5 text-xs font-medium text-caution">
            {warning}
          </div>
        )}
        {error && (
          <div role="alert" className="mt-4 rounded-lg border border-danger/25 bg-danger-soft px-4 py-2.5 text-xs font-medium text-danger">
            {error}
          </div>
        )}

        {/* KPI Cards */}
        <section className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label={t.admin.revenueLabel}
            value={formatIDR(stats?.codes.revenue_idr ?? 0)}
            hint={t.admin.codesRedeemedHint(stats?.codes.redeemed ?? 0)}
            accent
            loading={initialLoading}
          />
          <StatCard
            label={t.admin.accessCodesLabel}
            value={t.admin.unusedValue(stats?.codes.unused ?? 0)}
            hint={t.admin.accessCodesHint(stats?.codes.generated ?? 0, stats?.codes.credits_redeemed ?? 0)}
            loading={initialLoading}
          />
          <StatCard
            label={t.admin.papersProcessedLabel}
            value={String(stats?.usage.papers_processed ?? 0)}
            hint={t.admin.jobsHint(stats?.usage.jobs ?? 0)}
            loading={initialLoading}
          />
          <StatCard
            label={t.admin.sessionsLabel}
            value={String(stats?.usage.unique_sessions ?? 0)}
            hint={t.admin.sessionsHint}
            loading={initialLoading}
          />
        </section>

        {/* Generator + Daily Usage */}
        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="surface-card p-5">
            <h2 className="font-display text-xl font-normal text-ink">{t.admin.generateTitle}</h2>
            <form onSubmit={generate} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="code-count" className="field-label">
                    {t.admin.countLabel}
                  </label>
                  <input
                    id="code-count"
                    type="number"
                    min={1}
                    max={100}
                    value={count}
                    onChange={(event) => setCount(Number(event.target.value) || 1)}
                    className="input-field font-mono tabular"
                  />
                </div>
                <div>
                  <label htmlFor="code-credits" className="field-label">
                    {t.admin.creditsPerCodeLabel}
                  </label>
                  <input
                    id="code-credits"
                    type="number"
                    min={1}
                    max={1000}
                    value={credits}
                    onChange={(event) => setCredits(Number(event.target.value) || 10)}
                    className="input-field font-mono tabular"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="code-note" className="field-label">
                  {t.admin.noteLabel}
                </label>
                <input
                  id="code-note"
                  type="text"
                  maxLength={200}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder={t.admin.notePlaceholder}
                  className="input-field"
                />
              </div>
              <button type="submit" className="btn-primary w-full" disabled={generating}>
                {generating ? t.admin.generating : t.admin.generateBtn(count)}
              </button>
            </form>

            {generatedCodes.length > 0 && (
              <div className="mt-4 rounded-xl border border-positive/25 bg-positive-soft p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">
                    {t.admin.newCodesTitle}
                  </p>
                  <button
                    type="button"
                    onClick={() => copy(generatedCodes.map((c) => c.code).join("\n"), "all")}
                    className="btn-secondary btn-sm"
                  >
                    {copyState === "all" ? <Check size={14} /> : <Copy size={14} />}
                    {copyState === "all" ? t.common.copied : t.common.copyAll}
                  </button>
                </div>
                <ul className="mt-3 space-y-2">
                  {generatedCodes.map((item) => (
                    <li
                      key={item.code}
                      className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-surface px-3 py-2"
                    >
                      <code className="font-mono text-sm font-medium text-ink">{item.code}</code>
                      <button
                        type="button"
                        onClick={() => copy(item.code, item.code)}
                        className="btn-secondary btn-sm min-w-[74px]"
                      >
                        {copyState === item.code ? t.common.copied : t.common.copy}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="surface-card p-5">
            <h2 className="font-display text-xl font-normal text-ink">{t.admin.dailyTitle}</h2>
            <div className="mt-4 space-y-2.5">
              {stats?.usage.daily.length ? (
                stats.usage.daily.map((day) => (
                  <div key={day.day} className="flex items-center gap-3 text-xs">
                    <span className="w-24 shrink-0 font-mono text-secondary tabular">{day.day}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-raised">
                      <div
                        className="h-full w-full origin-left rounded-full bg-pine transition-transform duration-300 ease-archival"
                        style={{ transform: `scaleX(${Math.max(0.04, day.papers / maxDaily)})` }}
                      />
                    </div>
                    <span className="w-20 shrink-0 text-right font-mono text-ink tabular">
                      {day.papers} PDF
                    </span>
                  </div>
                ))
              ) : (
                <p className="py-6 text-center text-xs text-muted">{t.admin.noUsage}</p>
              )}
            </div>

            {stats?.revenue_proof?.length ? (
              <div className="mt-6 border-t border-hairline pt-4">
                <h3 className="font-mono text-xs uppercase tracking-wider text-secondary">
                  {t.admin.recentRedemptions}
                </h3>
                <ul className="mt-2 divide-y divide-hairline text-xs">
                  {stats.revenue_proof.slice(0, 6).map((item, idx) => (
                    <li key={`${item.code_preview}-${idx}`} className="flex items-center justify-between gap-2 py-2">
                      <span className="font-mono text-ink">{item.code_preview}</span>
                      <span className="truncate text-secondary">{item.note || "—"}</span>
                      <span className="shrink-0 font-mono font-medium text-pine tabular">
                        {formatIDR(item.price_idr)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </section>

        {/* Codes Table */}
        <section className="surface-card mt-6 overflow-hidden">
          <div className="flex flex-col justify-between gap-3 border-b border-hairline p-4 sm:flex-row sm:items-center sm:p-5">
            <h2 className="font-display text-xl font-normal text-ink">
              {t.admin.ledgerTitle(filteredCodes.length)}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  size={14}
                  strokeWidth={1.5}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={codeSearch}
                  onChange={(event) => setCodeSearch(event.target.value)}
                  placeholder={t.admin.filterPlaceholder}
                  className="input-field w-48 pl-8 text-xs"
                />
              </div>
              <div className="inline-flex rounded-lg border border-hairline bg-canvas p-0.5">
                {(
                  [
                    ["all", t.admin.filterAll],
                    ["unused", t.admin.filterUnused],
                    ["redeemed", t.admin.filterRedeemed],
                  ] as const
                ).map(([status, label]) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setCodeStatusFilter(status)}
                    aria-pressed={codeStatusFilter === status}
                    className={`min-h-[30px] cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors ${
                      codeStatusFilter === status
                        ? "bg-pine text-surface"
                        : "text-secondary hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-hairline bg-raised font-mono uppercase tracking-wider text-secondary">
                  <th className="px-4 py-3 font-medium">{t.admin.colPreview}</th>
                  <th className="px-4 py-3 font-medium">{t.admin.colStatus}</th>
                  <th className="px-4 py-3 font-medium">{t.admin.colCredits}</th>
                  <th className="px-4 py-3 font-medium">{t.admin.colPrice}</th>
                  <th className="px-4 py-3 font-medium">{t.admin.colNote}</th>
                  <th className="px-4 py-3 font-medium">{t.admin.colCreated}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {filteredCodes.map((row) => (
                  <tr key={row.id} className="hover:bg-canvas/70">
                    <td className="px-4 py-3 font-mono font-medium text-ink">
                      {row.code_preview ?? row.preview}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-md px-2 py-0.5 font-mono text-[11px] font-medium ${
                          row.status === "redeemed"
                            ? "bg-positive-soft text-positive"
                            : "bg-raised text-secondary"
                        }`}
                      >
                        {row.status === "redeemed" ? t.admin.filterRedeemed : t.admin.filterUnused}
                      </span>
                    </td>
                    <td className="tabular px-4 py-3 font-mono text-ink">{row.credits}</td>
                    <td className="tabular px-4 py-3 font-mono text-ink">{formatIDR(row.price_idr)}</td>
                    <td className="max-w-[220px] truncate px-4 py-3 text-secondary">{row.note || "—"}</td>
                    <td className="tabular px-4 py-3 font-mono text-muted">{formatDate(row.created_at)}</td>
                  </tr>
                ))}
                {!filteredCodes.length && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                      {t.admin.noMatchingCodes}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
