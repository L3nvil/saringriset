import { useEffect, useRef, useState } from "react";
import { ApiError, deleteMyData } from "../lib/api";
import { useModalFocusTrap } from "./useModalFocusTrap";

interface Props {
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
}

type Phase = "idle" | "confirm" | "deleting" | "done" | "error";

export default function PrivacyModal({ open, onClose, onDeleted }: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setPhase("idle");
    setMessage("");
  }, [open]);

  useModalFocusTrap({
    open,
    containerRef: dialogRef,
    onClose,
    disableEscape: phase === "deleting",
  });

  if (!open) return null;

  async function removeEverything() {
    setPhase("deleting");
    setMessage("");
    try {
      const result = await deleteMyData();
      setPhase("done");
      setMessage(
        `${result.message} ${result.jobs_deleted} job dan ${result.usage_logs_deleted} log anonim dihapus.`,
      );
      onDeleted();
    } catch (caught) {
      setPhase("error");
      setMessage(
        caught instanceof ApiError ? caught.message : "Penghapusan gagal. Coba lagi atau hubungi admin.",
      );
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-title"
    >
      <div
        className="absolute inset-0 bg-pine-950/70 backdrop-blur-sm"
        aria-hidden="true"
        onClick={() => {
          if (phase !== "deleting") onClose();
        }}
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-modal-in relative z-10 max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-pine-900/15 bg-paper shadow-lift focus:outline-none sm:max-h-[calc(100dvh-3rem)] sm:rounded-3xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-pine-900/15 bg-paper/95 px-5 py-4 backdrop-blur">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-pine-700">
              UU PDP No. 27/2022
            </p>
            <h2 id="privacy-title" className="mt-0.5 font-display text-xl font-bold text-pine-950 sm:text-2xl">
              Privasi &amp; kendali data Anda
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-pine-900/70 transition-colors hover:bg-pine-900/10 hover:text-pine-950 disabled:opacity-40"
            aria-label="Tutup jendela privasi"
            disabled={phase === "deleting"}
          >
            <svg viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor" aria-hidden="true">
              <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
            </svg>
          </button>
        </div>

        <div className="space-y-5 p-5 sm:p-6">
          <div className="rounded-2xl border border-pine-700/20 bg-pine-50 p-4">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-pine-950">
              <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 text-pine-700" fill="currentColor" aria-hidden="true">
                <path
                  fillRule="evenodd"
                  d="M10 1.94 3.5 4.36v5.14c0 4.06 2.77 7.84 6.5 8.59 3.73-.75 6.5-4.53 6.5-8.59V4.36L10 1.94Zm3.7 6.27a.75.75 0 1 0-1.06-1.06L9.5 10.29 7.86 8.65a.75.75 0 1 0-1.06 1.06l2.17 2.17a.75.75 0 0 0 1.06 0l3.67-3.67Z"
                  clipRule="evenodd"
                />
              </svg>
              Tidak ada teks Anda yang dikirim ke LLM eksternal
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-pine-900/80">
              SaringRiset AI hanya mengklasifikasikan kalimat yang sudah ada di PDF secara lokal di
              server. Tidak ada API OpenAI, Anthropic, atau Gemini yang dipanggil, dan berkas PDF mentah
              langsung dibersihkan setelah teks diekstrak.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-pine-900/10 bg-white p-4">
              <h3 className="label">Data yang diproses</h3>
              <ul className="space-y-2 text-xs leading-relaxed text-pine-900/80">
                <li className="flex items-start gap-2">
                  <BulletDot />
                  <span>Hasil ekstraksi matriks disimpan sementara (TTL 24 jam) untuk ekspor .xlsx/.docx.</span>
                </li>
                <li className="flex items-start gap-2">
                  <BulletDot />
                  <span>ID sesi acak di browser (bukan akun) untuk melacak kuota dan kredit.</span>
                </li>
                <li className="flex items-start gap-2">
                  <BulletDot />
                  <span>Log anonim: jenis peristiwa, jumlah paper, tier model, dan waktu.</span>
                </li>
              </ul>
            </div>
            <div className="rounded-2xl border border-pine-900/10 bg-white p-4">
              <h3 className="label">Yang tidak kami minta</h3>
              <ul className="space-y-2 text-xs leading-relaxed text-pine-900/80">
                <li className="flex items-start gap-2">
                  <BulletDot />
                  <span>Nama lengkap, email, NIK, kampus, atau nomor telepon.</span>
                </li>
                <li className="flex items-start gap-2">
                  <BulletDot />
                  <span>Data kartu atau rekening; pembayaran QRIS diproses di luar aplikasi.</span>
                </li>
                <li className="flex items-start gap-2">
                  <BulletDot />
                  <span>Pelacak iklan lintas situs atau profil perilaku pihak ketiga.</span>
                </li>
              </ul>
            </div>
          </div>

          <div>
            <h3 className="label">Hak subjek data (UU PDP)</h3>
            <p className="text-sm leading-relaxed text-pine-900/80">
              Anda berhak mengakses, mengekspor, dan menghapus data kapan saja. Tombol di bawah
              menghapus seluruh job, hasil ekstraksi, sesi, dan log anonim terkait dari database. Kode
              akses yang sudah dipakai tetap ditandai terpakai, dan kuota gratis tidak direset agar
              tetap adil.
            </p>
          </div>

          <div className="rounded-2xl border border-amber-600/30 bg-amber-50 p-4" aria-live="polite">
            <h3 className="text-sm font-extrabold text-amber-950">Hapus semua data saya</h3>
            <p className="mt-1 text-xs leading-relaxed text-amber-950/80">
              Tindakan ini permanen dan tidak dapat dibatalkan. Hasil matriks yang belum diekspor akan
              hilang dari server.
            </p>

            {phase === "done" ? (
              <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-pine-700/15 bg-white p-3 text-xs font-medium text-pine-950">
                <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-pine-700" fill="currentColor" aria-hidden="true">
                  <path d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm3.7 6.2a.9.9 0 0 0-1.4-1.1L9.8 9.7 7.8 7.7a.9.9 0 0 0-1.3 1.3l2.7 2.7a.9.9 0 0 0 1.3 0l3.2-3.5Z" />
                </svg>
                <span>{message}</span>
              </div>
            ) : phase === "confirm" ? (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={removeEverything}
                  className="btn-danger flex-1"
                  autoFocus
                >
                  Ya, hapus permanen sekarang
                </button>
                <button
                  type="button"
                  onClick={() => setPhase("idle")}
                  className="btn-ghost flex-1"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setPhase("confirm")}
                className="btn-danger mt-3 w-full sm:w-auto"
                disabled={phase === "deleting"}
              >
                {phase === "deleting" ? "Menghapus data…" : "Hapus Semua Data Saya"}
              </button>
            )}

            {phase === "error" && (
              <p role="alert" className="mt-2.5 text-xs font-semibold text-red-900">
                {message}
              </p>
            )}
          </div>

          <p className="prose-note">
            Pertanyaan atau permintaan privasi dapat disampaikan melalui WhatsApp admin yang tercantum
            pada modal paket.
          </p>
        </div>
      </div>
    </div>
  );
}

function BulletDot() {
  return <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-pine-600" aria-hidden="true" />;
}
