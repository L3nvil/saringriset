import { useEffect, useState } from "react";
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
        className="absolute inset-0 cursor-default bg-pine-950/70 backdrop-blur-sm"
        aria-label="Tutup pembayaran"
        onClick={onClose}
        tabIndex={-1}
      />
      <div className="relative z-10 max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-white/20 bg-paper shadow-lift sm:rounded-3xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-pine-900/10 bg-paper/95 px-5 py-3.5 backdrop-blur">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-pine-700">
              Kuota gratis habis
            </p>
            <h2 id="paywall-title" className="font-display text-xl font-bold text-pine-950">
              Buka Paket {pack.credits} PDF
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-pine-900/50 transition hover:bg-pine-900/5 hover:text-pine-900"
            aria-label="Tutup"
          >
            <svg viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor" aria-hidden="true">
              <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
            </svg>
          </button>
        </div>

        {success ? (
          <div className="p-6 text-center sm:p-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-pine-100 text-pine-700">
              <svg viewBox="0 0 24 24" className="h-7 w-7" fill="currentColor" aria-hidden="true">
                <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.7 7.7a1 1 0 0 0-1.4-1.4L11 12.6l-2.3-2.3a1 1 0 0 0-1.4 1.4l3 3a1 1 0 0 0 1.4 0l5-5Z" />
              </svg>
            </div>
            <h3 className="mt-4 font-display text-2xl font-bold text-pine-950">Kredit berhasil ditambahkan</h3>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-pine-900/65">
              {success.message || `Paket ${pack.credits} PDF sudah aktif.`} Sisa kuota Anda sekarang{" "}
              <strong>{success.balance.total_remaining} PDF</strong>.
            </p>
            <button type="button" onClick={onClose} className="btn-primary mt-6 w-full sm:w-auto">
              Tutup & lanjutkan analisis
            </button>
          </div>
        ) : (
          <div className="grid gap-0 md:grid-cols-[280px_1fr]">
            <div className="border-b border-pine-900/10 bg-white p-5 md:border-b-0 md:border-r">
              <div className="rounded-2xl border border-pine-900/10 bg-paper p-3">
                {qrFailed ? (
                  <div className="flex aspect-square flex-col items-center justify-center rounded-xl border border-dashed border-pine-900/20 bg-pine-50 p-4 text-center">
                    <span className="font-display text-3xl font-bold text-pine-900">QRIS</span>
                    <p className="mt-2 text-[11px] leading-relaxed text-pine-900/60">
                      Gambar QRIS belum tersedia. Hubungi admin melalui WhatsApp untuk pembayaran.
                    </p>
                  </div>
                ) : (
                  <img
                    src={pack.qris_image_url || "/qris-placeholder.svg"}
                    alt={`QRIS pembayaran Paket ${pack.credits} PDF seharga ${formatIDR(pack.price_idr)}`}
                    className="aspect-square w-full rounded-xl bg-white object-contain"
                    onError={() => setQrFailed(true)}
                  />
                )}
              </div>
              <div className="mt-4 flex items-end justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-pine-900/45">
                    Paket {pack.credits} PDF
                  </p>
                  <p className="font-display text-2xl font-bold text-pine-950">{formatIDR(pack.price_idr)}</p>
                </div>
                <span className="rounded-full bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-800">
                  sekali bayar
                </span>
              </div>
              <p className="prose-note mt-3">
                Scan dengan aplikasi bank/e-wallet apa pun yang mendukung QRIS. Bayar sesuai nominal
                agar kode akses cepat diverifikasi.
              </p>
            </div>

            <div className="p-5 sm:p-6">
              <ol className="space-y-3">
                {[
                  "Scan QRIS dan bayar sesuai nominal.",
                  "Kirim bukti pembayaran ke WhatsApp admin.",
                  "Terima kode akses 10 kredit (format SR-XXXX-XXXX).",
                  "Masukkan kode di bawah — kredit langsung aktif.",
                ].map((step, index) => (
                  <li key={step} className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-pine-800 text-[11px] font-extrabold text-white">
                      {index + 1}
                    </span>
                    <span className="pt-0.5 text-[12.5px] leading-relaxed text-pine-900/75">{step}</span>
                  </li>
                ))}
              </ol>

              <a
                href={whatsappLink(pack.wa_number, waMessage)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-accent mt-5 w-full"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                  <path d="M12.04 2a9.9 9.9 0 0 0-8.4 15.15L2 22l4.98-1.6A9.9 9.9 0 1 0 12.04 2Zm0 1.8a8.1 8.1 0 1 1-4.12 15.06l-.3-.18-2.95.95.96-2.87-.2-.3A8.1 8.1 0 0 1 12.04 3.8Zm-3.6 4.1c-.18 0-.47.07-.72.34-.25.27-.95.93-.95 2.27 0 1.34.97 2.63 1.1 2.81.14.18 1.87 2.98 4.6 4.06 2.27.9 2.73.72 3.22.67.5-.05 1.6-.65 1.82-1.28.22-.63.22-1.17.16-1.28-.07-.11-.25-.18-.52-.31-.27-.14-1.6-.79-1.85-.88-.25-.09-.43-.14-.61.13-.18.27-.7.88-.86 1.06-.16.18-.31.2-.58.07-.27-.14-1.14-.42-2.17-1.34-.8-.72-1.34-1.6-1.5-1.87-.16-.27-.02-.42.12-.55.12-.12.27-.31.4-.47.14-.16.18-.27.27-.45.09-.18.05-.34-.02-.47-.07-.14-.61-1.47-.84-2.01-.22-.53-.44-.46-.61-.47h-.45Z" />
                </svg>
                Konfirmasi via WhatsApp
              </a>

              <div className="my-5 flex items-center gap-3" aria-hidden="true">
                <span className="h-px flex-1 bg-pine-900/10" />
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-pine-900/35">
                  sudah punya kode
                </span>
                <span className="h-px flex-1 bg-pine-900/10" />
              </div>

              <form onSubmit={submit} className="space-y-3">
                <div>
                  <label htmlFor="access-code" className="label">
                    Kode akses
                  </label>
                  <input
                    id="access-code"
                    name="access-code"
                    className="input font-mono text-base uppercase tracking-[0.12em]"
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
                  <p id="access-code-help" className="prose-note mt-1.5">
                    Kode hanya dapat dipakai satu kali. Kredit tidak kedaluwarsa.
                  </p>
                </div>
                {error && (
                  <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[12px] font-medium text-red-800">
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
                <p className="mt-4 text-center text-[11px] text-pine-900/45">
                  Sisa kuota saat ini: {balance.total_remaining} PDF
                </p>
              ) : null}
            </div>
          </div>
        )}

        <div className="border-t border-pine-900/10 bg-white/70 px-5 py-3 text-center">
          <p className="text-[10px] leading-relaxed text-pine-900/45">
            Pembayaran diproses di luar aplikasi (QRIS + verifikasi manual admin). Aplikasi tidak
            menyimpan data kartu atau bukti pembayaran. Data diproses sesuai UU PDP No. 27/2022.
          </p>
        </div>
      </div>
    </div>
  );
}
