import { useEffect, useRef, useState } from "react";
import { CheckCircle2, MessageCircle, X } from "lucide-react";
import {
  ApiError,
  formatIDR,
  redeemCode,
  whatsappLink,
  type Balance,
  type CreditsResponse,
  type Pack,
} from "../lib/api";
import { useModalFocusTrap } from "./useModalFocusTrap";

interface Props {
  open: boolean;
  onClose: () => void;
  balance: Balance | null;
  pack: Pack;
  onRedeemed: (response: CreditsResponse) => void;
}

function formatAccessCodeInput(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9-]/g, "");
  if (cleaned.includes("-")) return cleaned.slice(0, 20);
  const stripped = cleaned.replace(/-/g, "").slice(0, 12);
  if (stripped.startsWith("SR") && stripped.length > 2) {
    const rest = stripped.slice(2);
    if (rest.length <= 4) return `SR-${rest}`;
    return `SR-${rest.slice(0, 4)}-${rest.slice(4, 8)}`;
  }
  return stripped;
}

export default function PaywallModal({ open, onClose, balance, pack, onRedeemed }: Props) {
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState<CreditsResponse | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setError("");
    setSuccess(null);
    setQrFailed(false);
    setLoading(false);
  }, [open]);

  useModalFocusTrap({ open, containerRef: dialogRef, onClose });

  if (!open) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError("");
    setLoading(true);
    try {
      const response = await redeemCode(code);
      setSuccess(response);
      onRedeemed(response);
      setCode("");
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(caught.message);
      } else {
        setError("Failed to redeem access code. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  const waMessage =
    `Hello SaringRiset AI Admin, I have completed the QRIS payment of ` +
    `${formatIDR(pack.price_idr)} for the ${pack.credits} PDF Pack. ` +
    `Please send my access code.`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
    >
      <div
        className="animate-backdrop-in absolute inset-0 bg-ink/50 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-modal-in relative z-10 max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-hairline bg-surface shadow-modal focus:outline-none sm:max-h-[calc(100dvh-3rem)] sm:rounded-2xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-hairline bg-surface/95 px-5 py-4 backdrop-blur-sm">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 id="paywall-title" className="font-display text-xl font-medium text-ink sm:text-2xl">
              {pack.credits} PDF Pack · {formatIDR(pack.price_idr)}
            </h2>
            {balance ? (
              <span className="rounded-md border border-hairline bg-canvas px-2 py-0.5 font-mono text-xs text-secondary tabular">
                {balance.total_remaining} PDF left
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors duration-150 ease-archival hover:bg-raised hover:text-ink"
            aria-label="Close"
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        {success ? (
          <div className="p-6 text-center sm:p-8" aria-live="polite">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-positive-soft text-positive">
              <CheckCircle2 size={24} strokeWidth={1.75} aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-2xl font-medium text-ink">
              +{pack.credits} PDFs Activated
            </h3>
            <p className="mt-1.5 text-sm text-secondary">
              Total quota: <strong className="font-mono font-medium text-ink tabular">{success.balance.total_remaining} PDF</strong>
            </p>
            <button type="button" onClick={onClose} className="btn-primary mt-6 w-full sm:w-auto">
              Continue Analysis
            </button>
          </div>
        ) : (
          <div className="grid gap-0 md:grid-cols-[260px_1fr]">
            <div className="border-b border-hairline bg-canvas p-5 md:border-b-0 md:border-r">
              <div className="rounded-xl border border-hairline bg-surface p-2.5">
                {qrFailed ? (
                  <div className="flex aspect-square flex-col items-center justify-center rounded-lg border border-dashed border-hairline-strong bg-raised/50 p-4 text-center">
                    <span className="font-display text-2xl font-medium text-ink">QRIS</span>
                    <p className="mt-2 text-xs text-secondary">Contact admin on WhatsApp</p>
                  </div>
                ) : (
                  <img
                    src={pack.qris_image_url || "/qris-placeholder.svg"}
                    alt={`QRIS ${formatIDR(pack.price_idr)}`}
                    width={220}
                    height={220}
                    className="aspect-square w-full rounded-lg bg-white object-contain"
                    onError={() => setQrFailed(true)}
                  />
                )}
              </div>
              <div className="mt-3.5 flex items-baseline justify-between gap-2">
                <p className="font-display text-2xl font-medium text-ink tabular">
                  {formatIDR(pack.price_idr)}
                </p>
                <span className="rounded-md bg-pine-soft px-2 py-0.5 font-mono text-xs font-medium text-pine">
                  {pack.credits} PDF
                </span>
              </div>
            </div>

            <div className="p-5 sm:p-6">
              <ol className="flex items-center justify-between gap-2 border-b border-hairline pb-4 text-xs font-medium text-ink">
                {[
                  ["1", "Scan QRIS"],
                  ["2", "Send receipt"],
                  ["3", "Redeem Code"],
                ].map(([num, label]) => (
                  <li key={num} className="flex items-center gap-1.5">
                    <span className="tabular flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-pine font-mono text-[11px] font-medium text-surface">
                      {num}
                    </span>
                    <span>{label}</span>
                  </li>
                ))}
              </ol>

              <a
                href={whatsappLink(pack.wa_number, waMessage)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary mt-4 w-full border-pine/30 text-pine hover:bg-pine-soft"
              >
                <MessageCircle size={16} strokeWidth={1.75} aria-hidden="true" />
                Confirm via WhatsApp
              </a>

              <form onSubmit={submit} className="mt-5 space-y-3 border-t border-hairline pt-4">
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label htmlFor="access-code" className="field-label mb-0">
                      Access Code
                    </label>
                    <span className="font-mono text-[11px] text-muted">Single-use · no expiry</span>
                  </div>
                  <input
                    id="access-code"
                    name="access-code"
                    className="input-field font-mono text-base uppercase tracking-[0.12em]"
                    placeholder="SR-XXXX-XXXX"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    inputMode="text"
                    value={code}
                    onChange={(event) => setCode(formatAccessCodeInput(event.target.value))}
                    disabled={loading}
                  />
                </div>
                {error && (
                  <p role="alert" className="rounded-lg border border-danger/25 bg-danger-soft px-3.5 py-2 text-xs font-medium text-danger">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  className="btn-primary w-full"
                  disabled={loading || code.replace(/-/g, "").length < 6}
                >
                  {loading ? "Validating…" : `Redeem +${pack.credits} PDF`}
                </button>
              </form>
            </div>
          </div>
        )}

        <div className="border-t border-hairline bg-canvas px-5 py-2.5 text-center">
          <p className="font-mono text-[11px] text-muted">
            Manual QRIS verification via WhatsApp · UU PDP No. 27/2022
          </p>
        </div>
      </div>
    </div>
  );
}
