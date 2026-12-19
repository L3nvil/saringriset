import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Eye, EyeOff, X } from "lucide-react";
import {
  ApiError,
  authLogin,
  authRegister,
  setUserToken,
  type AuthResponse,
} from "../lib/api";
import { useLanguage } from "../lib/i18n";
import { useModalFocusTrap } from "./useModalFocusTrap";

interface Props {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (response: AuthResponse, mode: "login" | "register") => void;
}

export default function AuthModal({ open, onClose, onAuthenticated }: Props) {
  const { t } = useLanguage();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [identifier, setIdentifier] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setError("");
    setPassword("");
    setLoading(false);
  }, [open]);

  useModalFocusTrap({ open, containerRef: dialogRef, onClose });

  if (!open) return null;

  async function submit(event: FormEvent) {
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
      onAuthenticated(response, mode);
      onClose();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t.authModal.errAuthFailed);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div
        className="animate-backdrop-in absolute inset-0 bg-ink/50 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-modal-in relative z-10 w-full max-w-md overflow-hidden rounded-t-2xl border border-hairline bg-surface shadow-modal focus:outline-none sm:rounded-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-hairline px-5 py-4">
          <h2 id="auth-modal-title" className="font-display text-xl font-medium text-ink">
            {mode === "login" ? t.authModal.titleLogin : t.authModal.titleRegister}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors duration-150 ease-archival hover:bg-raised hover:text-ink"
            aria-label={t.common.close}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          <div className="mb-4 grid grid-cols-2 rounded-lg border border-hairline bg-canvas p-0.5" role="tablist">
            {(
              [
                ["login", t.authModal.tabLogin],
                ["register", t.authModal.tabRegister],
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
                className={`min-h-[34px] cursor-pointer rounded-md text-xs font-medium transition-colors duration-150 ease-archival ${
                  mode === tab ? "bg-pine text-surface" : "text-secondary hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <p className="mb-4 text-xs leading-relaxed text-secondary">
            {t.authModal.intro}
          </p>

          <form onSubmit={submit} className="space-y-3.5">
            <div>
              <label htmlFor="auth-identifier" className="field-label">
                {t.authModal.identifierLabel}
              </label>
              <input
                id="auth-identifier"
                type="text"
                required
                minLength={3}
                maxLength={120}
                autoComplete="username"
                placeholder={t.authModal.identifierPlaceholder}
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                className="input-field"
                disabled={loading}
              />
            </div>

            {mode === "register" && (
              <div>
                <label htmlFor="auth-name" className="field-label">
                  {t.authModal.displayNameLabel}
                </label>
                <input
                  id="auth-name"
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
              <label htmlFor="auth-password" className="field-label">
                {t.authModal.passwordLabel} {mode === "register" ? t.authModal.passwordHint : ""}
              </label>
              <div className="relative">
                <input
                  id="auth-password"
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
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink"
                  aria-label={showPassword ? t.authModal.hidePassword : t.authModal.showPassword}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {error && (
              <p role="alert" className="rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
                {error}
              </p>
            )}

            <button type="submit" className="btn-primary w-full" disabled={loading}>
              {loading
                ? mode === "register"
                  ? t.authModal.submittingRegister
                  : t.authModal.submittingLogin
                : mode === "register"
                  ? t.authModal.submitRegister
                  : t.authModal.submitLogin}
            </button>
          </form>

          <p className="mt-4 border-t border-hairline pt-3 font-mono text-[11px] text-muted">
            {t.authModal.footerNote}
          </p>
        </div>
      </div>
    </div>
  );
}
