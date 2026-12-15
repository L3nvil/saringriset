import { useEffect, useState } from "react";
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

interface Props {
  open: boolean;
  onClose: () => void;
  balance: Balance | null;
  pack: Pack;
  onRedeemed: (response: CreditsResponse) => void;
}

export default function PaywallModal({ open, onClose, balance, pack, onRedeemed }: Props) {
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState<CreditsResponse | null>(null);
  const [qrFailed, setQrFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setSuccess(null);
    setQrFailed(false);
    setLoading(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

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
        setError("Kode gagal ditukar. Coba lagi.");
      }
    } finally {
      setLoading(false);
    }
  }

  const waMessage =
    `Halo Admin SaringRiset AI, saya sudah melakukan pembayaran QRIS ` +
    `${formatIDR(pack.price_idr)} untuk Paket ${pack.credits} PDF. ` +
    `Mohon kirimkan kode aksesnya. Terima kasih.`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
    >
      <button
        type="button"
        className="absolute inset-0 cursor-default bg-ink/50"
        aria-label="Tutup pembayaran"
        onClick={onClose}
        tabIndex={-1}
      />
      <div className="relative z-10 max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-hairline bg-surface shadow-modal sm:rounded-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-hairline bg-surface px-6 py-4">
          <div>
            <p className="text-xs text-muted">Kuota gratis habis</p>
            <h2 id="paywall-title" className="mt-0.5 font-display text-2xl font-normal text-ink">
              Paket {pack.credits} PDF
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted transition-colors duration-150 ease-archival hover:bg-raised hover:text-ink"
            aria-label="Tutup"
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        {success ? (
          <div className="p-6 text-center sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-positive-soft text-positive">
              <CheckCircle2 size={24} strokeWidth={1.5} aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-2xl font-normal text-ink">
              Kredit berhasil ditambahkan
            </h3>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-secondary">
              {success.message || `Paket ${pack.credits} PDF sudah aktif.`} Sisa kuota Anda sekarang{" "}
              <strong className="font-medium text-ink tabular">
                {success.balance.total_remaining} PDF
              </strong>
              .
            </p>
            <button type="button" onClick={onClose} className="btn-primary mt-6 w-full sm:w-auto">
              Tutup dan lanjutkan analisis
            </button>
          </div>
        ) : (
          <div className="grid gap-0 md:grid-cols-[272px_1fr]">
            <div className="border-b border-hairline bg-canvas p-5 md:border-b-0 md:border-r">
              <div className="rounded-xl border border-hairline bg-surface p-3">
                {qrFailed ? (
                  <div className="flex aspect-square flex-col items-center justify-center rounded-lg border border-dashed border-hairline-strong bg-canvas p-4 text-center">
                    <span className="font-display text-2xl text-ink">QRIS</span>
                    <p className="mt-2 text-xs leading-relaxed text-secondary">
                      Gambar QRIS belum tersedia. Hubungi admin melalui WhatsApp untuk pembayaran.
                    </p>
                  </div>
                ) : (
                  <img
                    src={pack.qris_image_url || "/qris-placeholder.svg"}
                    alt={`QRIS pembayaran Paket ${pack.credits} PDF seharga ${formatIDR(pack.price_idr)}`}
                    className="aspect-square w-full rounded-lg bg-surface object-contain"
                    onError={() => setQrFailed(true)}
                  />
                )}
              </div>
              <div className="mt-4 flex items-end justify-between gap-2">
                <div>
                  <p className="text-xs text-muted">Paket {pack.credits} PDF</p>
                  <p className="font-display text-2xl font-normal text-ink tabular">
                    {formatIDR(pack.price_idr)}
                  </p>
                </div>
                <span className="rounded-md border border-hairline bg-surface px-2 py-0.5 text-xs text-secondary">
                  Sekali bayar
                </span>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-secondary">
                Pindai dengan aplikasi bank atau dompet digital yang mendukung QRIS. Bayar sesuai
                nominal agar kode akses cepat diverifikasi.
              </p>
            </div>

            <div className="p-5 sm:p-6">
              <ol className="space-y-3">
                {[
                  "Pindai QRIS dan bayar sesuai nominal",
                  "Kirim bukti pembayaran ke WhatsApp admin",
                  "Terima kode akses 10 kredit (format SR-XXXX-XXXX)",
                  "Masukkan kode di bawah untuk langsung mengaktifkan kredit",
                ].map((step, index) => (
                  <li key={step} className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-hairline bg-raised font-mono text-xs font-medium text-ink tabular">
                      {index + 1}
                    </span>
                    <span className="pt-0.5 text-sm leading-snug text-secondary">{step}</span>
                  </li>
                ))}
              </ol>

              <a
                href={whatsappLink(pack.wa_number, waMessage)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary mt-5 w-full"
              >
                <MessageCircle size={16} strokeWidth={1.5} className="text-pine" aria-hidden="true" />
                Konfirmasi via WhatsApp
              </a>

              <div className="my-5 flex items-center gap-3" aria-hidden="true">
                <span className="h-px flex-1 bg-hairline" />
                <span className="text-xs text-muted">Sudah punya kode</span>
                <span className="h-px flex-1 bg-hairline" />
              </div>

              <form onSubmit={submit} className="space-y-4">
                <div>
                  <label htmlFor="access-code" className="field-label">
                    Kode akses
                  </label>
                  <input
                    id="access-code"
                    name="access-code"
                    className="input-field font-mono text-sm uppercase tracking-wider"
                    placeholder="SR-XXXX-XXXX"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    inputMode="text"
                    value={code}
                    onChange={(event) =>
                      setCode(
                        event.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9-]/g, "")
                          .slice(0, 20),
                      )
                    }
                    disabled={loading}
                    aria-describedby="access-code-help"
                  />
                  <p id="access-code-help" className="mt-1.5 text-xs text-muted">
                    Kode hanya dapat dipakai satu kali. Kredit tidak kedaluwarsa.
                  </p>
                </div>
                {error && (
                  <p
                    role="alert"
                    className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
                  >
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  className="btn-primary w-full"
                  disabled={loading || code.replace(/-/g, "").length < 6}
                >
                  {loading ? "Menukar kode…" : `Tukar kode & aktifkan ${pack.credits} kredit`}
                </button>
              </form>

              {balance ? (
                <p className="mt-4 text-center font-mono text-xs text-muted tabular">
                  Sisa kuota saat ini: {balance.total_remaining} PDF
                </p>
              ) : null}
            </div>
          </div>
        )}

        <div className="border-t border-hairline bg-canvas px-6 py-3 text-center">
          <p className="text-xs leading-relaxed text-muted">
            Pembayaran diproses di luar aplikasi (QRIS dan verifikasi manual admin). Aplikasi tidak
            menyimpan data kartu atau bukti bayar. Data diproses sesuai UU PDP No. 27/2022.
          </p>
        </div>
      </div>
    </div>
  );
}
