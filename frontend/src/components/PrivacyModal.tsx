import { useEffect, useState } from "react";
import { ApiError, deleteMyData } from "../lib/api";

interface Props {
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
}

type Phase = "idle" | "confirm" | "deleting" | "done" | "error";

export default function PrivacyModal({ open, onClose, onDeleted }: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!open) return;
    setPhase("idle");
    setMessage("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && phase !== "deleting") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose, phase]);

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
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-title"
    >
      <button
        type="button"
        className="absolute inset-0 cursor-default bg-pine-950/70 backdrop-blur-sm"
        aria-label="Tutup kebijakan privasi"
        onClick={onClose}
        tabIndex={-1}
      />
      <div className="relative z-10 max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-white/20 bg-paper shadow-lift sm:rounded-3xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-pine-900/10 bg-paper/95 px-5 py-3.5 backdrop-blur">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-pine-700">
              UU PDP No. 27/2022
            </p>
            <h2 id="privacy-title" className="font-display text-xl font-bold text-pine-950">
              Privasi & kendali data Anda
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-pine-900/50 transition hover:bg-pine-900/5 hover:text-pine-900"
            aria-label="Tutup"
            disabled={phase === "deleting"}
          >
            <svg viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor" aria-hidden="true">
              <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
            </svg>
          </button>
        </div>

        <div className="space-y-5 p-5 sm:p-6">
          <div className="rounded-2xl border border-pine-700/15 bg-pine-50 p-4">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-pine-950">
              <svg viewBox="0 0 20 20" className="h-4 w-4 text-pine-700" fill="currentColor" aria-hidden="true">
                <path
                  fillRule="evenodd"
                  d="M10 1.94 3.5 4.36v5.14c0 4.06 2.77 7.84 6.5 8.59 3.73-.75 6.5-4.53 6.5-8.59V4.36L10 1.94Zm3.7 6.27a.75.75 0 1 0-1.06-1.06L9.5 10.29 7.86 8.65a.75.75 0 1 0-1.06 1.06l2.17 2.17a.75.75 0 0 0 1.06 0l3.67-3.67Z"
                  clipRule="evenodd"
                />
              </svg>
              Tidak ada teks Anda yang dikirim ke LLM
            </h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-pine-900/70">
              SaringRiset AI hanya mengklasifikasikan kalimat yang sudah ada di PDF. Tidak ada API
              OpenAI/Anthropic/Gemini yang dipanggil, dan tidak ada kalimat yang ditulis ulang.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className="label">Data yang diproses</h3>
              <ul className="space-y-1.5 text-[12px] leading-relaxed text-pine-900/70">
                <li>• Nama file dan teks yang diekstrak dari PDF (untuk matriks & ekspor).</li>
                <li>• ID sesi acak di browser (bukan akun) untuk kuota dan kredit.</li>
                <li>• Log anonim: jenis peristiwa, jumlah paper, tier model, waktu.</li>
              </ul>
            </div>
            <div>
              <h3 className="label">Yang tidak kami minta</h3>
              <ul className="space-y-1.5 text-[12px] leading-relaxed text-pine-900/70">
                <li>• Nama, email, NIK, atau nomor telepon.</li>
                <li>• Data kartu atau rekening; QRIS diproses di luar aplikasi.</li>
                <li>• Riwayat pencarian atau profil iklan.</li>
              </ul>
            </div>
          </div>

          <div>
            <h3 className="label">Hak Anda</h3>
            <p className="text-[12.5px] leading-relaxed text-pine-900/70">
              Anda berhak mengakses, mengekspor, dan menghapus data. Tombol di bawah menghapus job,
              teks PDF, sesi, dan log anonim terkait dari database. Kode akses yang sudah dipakai tetap
              ditandai terpakai agar tidak bisa digunakan ulang. Sisa kredit pada sesi ini juga hilang
              dan tidak dapat dipulihkan. Kuota gratis tidak direset, sehingga penghapusan tidak dapat
              dipakai untuk membuka kuota baru.
            </p>
          </div>

          <div className="rounded-2xl border border-amber-500/25 bg-amber-50 p-4">
            <h3 className="text-sm font-extrabold text-amber-950">Hapus semua data saya</h3>
            <p className="mt-1 text-[12px] leading-relaxed text-amber-900/80">
              Tindakan ini permanen dan tidak dapat dibatalkan. Hasil matriks yang belum diekspor akan
              hilang.
            </p>

            {phase === "done" ? (
              <div className="mt-3 flex items-start gap-2 rounded-xl bg-white/70 p-3 text-[12px] text-pine-900">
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
                {phase === "deleting" ? "Menghapus…" : "Hapus Semua Data Saya"}
              </button>
            )}

            {phase === "error" && (
              <p role="alert" className="mt-2 text-[12px] font-semibold text-red-800">
                {message}
              </p>
            )}
          </div>

          <p className="prose-note">
            Pertanyaan atau keluhan dapat disampaikan melalui WhatsApp admin yang tercantum di halaman
            pembayaran. Permintaan penghapusan juga dapat dilakukan dengan mengirim ID sesi Anda.
          </p>
        </div>
      </div>
    </div>
  );
}
