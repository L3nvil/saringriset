import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowRight, Eye, EyeOff, LogOut } from "lucide-react";
import BrandMark from "../components/BrandMark";
import {
  ApiError,
  authLogin,
  authMe,
  authRegister,
  getUserToken,
  setUserToken,
  type UserAccount,
} from "../lib/api";

function safeRedirectPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/account";
  return raw;
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "SR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialMode = searchParams.get("mode") === "register" ? "register" : "login";
  const redirectTo = safeRedirectPath(searchParams.get("redirect"));
  const reason = searchParams.get("reason");

  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [checkingSession, setCheckingSession] = useState(() => Boolean(getUserToken()));
  const [existingUser, setExistingUser] = useState<UserAccount | null>(null);

  const [identifier, setIdentifier] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const prev = document.title;
    document.title =
      mode === "register"
        ? "Create Account — SaringRiset AI"
        : "Sign In — SaringRiset AI";
    return () => {
      document.title = prev;
    };
  }, [mode]);

  useEffect(() => {
    setMode(searchParams.get("mode") === "register" ? "register" : "login");
  }, [searchParams]);

  useEffect(() => {
    const token = getUserToken();
    if (!token) {
      setCheckingSession(false);
      return;
    }
    let cancelled = false;
    authMe()
      .then((res) => {
        if (!cancelled) setExistingUser(res.user);
      })
      .catch(() => {
        setUserToken(null);
        if (!cancelled) setExistingUser(null);
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError("");
    setLoading(true);
    try {
      const response =
        mode === "register"
          ? await authRegister({ identifier, password, display_name: displayName })
          : await authLogin({ identifier, password });
      setUserToken(response.token);
      navigate(redirectTo, { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Authentication failed. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function handleSignOutCurrent() {
    setUserToken(null);
    setExistingUser(null);
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-4 py-10 text-ink">
      <Link to="/" className="mb-6" aria-label="SaringRiset AI home">
        <BrandMark />
      </Link>

      <div className="w-full max-w-[420px]">
        {checkingSession ? (
          <div className="surface-card space-y-3 p-6 sm:p-8">
            <div className="skeleton h-5 w-36" />
            <div className="skeleton h-8 w-56" />
            <div className="skeleton h-10 w-full" />
            <div className="skeleton h-10 w-full" />
          </div>
        ) : existingUser ? (
          <div className="surface-card p-6 sm:p-8">
            <div className="flex items-center gap-3.5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-pine-soft font-display text-lg font-medium text-pine-ink">
                {initialsFor(existingUser.display_name)}
              </span>
              <div className="min-w-0">
                <h1 className="truncate font-display text-2xl font-normal text-ink">
                  {existingUser.display_name}
                </h1>
                <p className="truncate font-mono text-xs text-muted">
                  {existingUser.identifier}
                </p>
              </div>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-secondary">
              You are already signed in to this research account. Open your profile to manage
              saved matrices and workbench defaults.
            </p>
            <div className="mt-6 space-y-2.5">
              <Link to="/account" className="btn-primary btn-hero w-full">
                Open Account
                <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={handleSignOutCurrent}
                className="btn-secondary w-full"
              >
                <LogOut size={15} strokeWidth={1.6} aria-hidden="true" />
                Sign out to switch account
              </button>
            </div>
          </div>
        ) : (
          <>
            {reason === "auth_required" && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-xl border border-caution/30 bg-caution-soft px-4 py-3 text-xs"
              >
                <AlertTriangle
                  size={16}
                  strokeWidth={1.6}
                  className="mt-0.5 shrink-0 text-caution"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-medium text-ink">Sign in required</p>
                  <p className="mt-0.5 text-secondary">
                    You must sign in first to access your account and profile.
                  </p>
                </div>
              </div>
            )}

            {reason === "signed_out" && (
              <p
                role="status"
                className="mb-4 rounded-xl border border-hairline bg-surface px-4 py-3 text-xs text-secondary"
              >
                You have been signed out. Sign in again to access your account.
              </p>
            )}

            {reason === "account_deleted" && (
              <p
                role="status"
                className="mb-4 rounded-xl border border-hairline bg-surface px-4 py-3 text-xs text-secondary"
              >
                Your account and saved matrices have been permanently deleted.
              </p>
            )}

            <div className="surface-card p-6 sm:p-8">
              <div
                className="mb-6 grid grid-cols-2 rounded-lg border border-action-border bg-white p-0.5 shadow-btn"
                role="tablist"
                aria-label="Authentication mode"
              >
                {(
                  [
                    ["login", "Sign in"],
                    ["register", "Create account"],
                  ] as const
                ).map(([tab, label]) => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={mode === tab}
                    onClick={() => {
                      setMode(tab);
                      setError("");
                    }}
                    className={`min-h-[36px] cursor-pointer rounded-md text-xs font-medium transition-colors duration-150 ease-archival ${
                      mode === tab
                        ? "bg-pine text-white"
                        : "text-pine-ink hover:bg-pine-soft/60"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <h1 className="font-display text-3xl font-normal tracking-[-0.02em] text-ink">
                {mode === "login" ? "Sign in to SaringRiset" : "Create research account"}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-secondary">
                {mode === "login"
                  ? "Access saved Literature Matrices across browsers and devices"
                  : "Save your extracted matrices and workbench preferences"}
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="login-identifier" className="field-label">
                    Email or username
                  </label>
                  <input
                    id="login-identifier"
                    type="text"
                    required
                    minLength={3}
                    maxLength={120}
                    autoComplete="username"
                    autoFocus
                    placeholder="name@university.edu or username"
                    value={identifier}
                    onChange={(event) => setIdentifier(event.target.value)}
                    className="input-field"
                    disabled={loading}
                  />
                </div>

                {mode === "register" && (
                  <div>
                    <label htmlFor="login-display-name" className="field-label">
                      Display name (optional)
                    </label>
                    <input
                      id="login-display-name"
                      type="text"
                      maxLength={80}
                      autoComplete="name"
                      placeholder="Rina Pratama"
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      className="input-field"
                      disabled={loading}
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="login-password" className="field-label">
                    {mode === "register" ? "Password (min. 8 characters)" : "Password"}
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={mode === "register" ? 8 : 1}
                      maxLength={128}
                      autoComplete={mode === "register" ? "new-password" : "current-password"}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="input-field pr-11"
                      disabled={loading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-raised hover:text-ink"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? (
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
                    className="rounded-lg border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="btn-primary btn-hero w-full"
                  disabled={loading}
                  aria-busy={loading}
                >
                  {loading ? (
                    <>
                      <span
                        className="h-4 w-4 animate-spin rounded-full border-2 border-white/35 border-t-white"
                        aria-hidden="true"
                      />
                      {mode === "register" ? "Creating account…" : "Signing in…"}
                    </>
                  ) : (
                    <>
                      {mode === "register" ? "Create account" : "Sign in"}
                      <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
                    </>
                  )}
                </button>
              </form>
            </div>

            <div className="mt-5 text-center">
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-pine-ink hover:text-pine-hover hover:underline"
              >
                Continue without an account
                <ArrowRight size={13} strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </div>
          </>
        )}
      </div>

      <p className="mt-8 text-center font-mono text-xs text-muted">
        Password hashed locally with scrypt · Delete account anytime (UU PDP No. 27/2022)
      </p>
    </main>
  );
}
