import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ShieldCheck, X } from "lucide-react";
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
        className="absolute inset-0 cursor-default bg-ink/50"
        aria-label="Tutup kebijakan privasi"
        onClick={onClose}
        tabIndex={-1}
      />
      <div className="relative z-10 max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-hairline bg-surface shadow-modal sm:rounded-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-hairline bg-surface px-6 py-4">
          <div>
            <p className="font-mono text-xs text-muted">UU PDP No. 27/2022</p>
            <h2 id="privacy-title" className="mt-0.5 font-display text-2xl font-normal text-ink">
              Privasi & kendali data Anda
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted transition-colors duration-150 ease-archival hover:bg-raised hover:text-ink"
            aria-label="Tutup"
            disabled={phase === "deleting"}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          <div className="rounded-xl border border-pine/20 bg-pine-soft/60 p-4">
            <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
              <ShieldCheck size={16} strokeWidth={1.5} className="text-pine" aria-hidden="true" />
              Tidak ada teks Anda yang dikirim ke LLM
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-secondary">
              SaringRiset AI hanya mengklasifikasikan kalimat yang sudah ada di PDF. Tidak ada API
              OpenAI, Anthropic, atau Gemini yang dipanggil, dan tidak ada kalimat yang ditulis
              ulang.
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <h3 className="field-label">Data yang diproses</h3>
              <ul className="space-y-2 text-sm leading-relaxed text-secondary">
                <li>Nama file dan teks yang diekstrak dari PDF untuk matriks dan ekspor.</li>
                <li>ID sesi acak di browser (bukan akun) untuk kuota dan kredit.</li>
                <li>Log anonim berisi jenis peristiwa, jumlah paper, tier model, dan waktu.</li>
              </ul>
            </div>
            <div>
              <h3 className="field-label">Yang tidak kami minta</h3>
              <ul className="space-y-2 text-sm leading-relaxed text-secondary">
                <li>Nama, email, NIK, atau nomor telepon.</li>
                <li>Data kartu atau rekening; QRIS diproses di luar aplikasi.</li>
                <li>Riwayat pencarian atau profil iklan.</li>
              </ul>
            </div>
          </div>

          <div>
            <h3 className="field-label">Hak Anda</h3>
            <p className="text-sm leading-relaxed text-secondary">
              Anda berhak mengakses, mengekspor, dan menghapus data. Tombol di bawah menghapus job,
              teks PDF, sesi, dan log anonim terkait dari database. Kode akses yang sudah dipakai
              tetap ditandai terpakai agar tidak bisa digunakan ulang. Sisa kredit pada sesi ini juga
              hilang dan tidak dapat dipulihkan, dan kuota gratis tidak direset.
            </p>
          </div>

          <div className="rounded-xl border border-caution/25 bg-caution-soft p-4">
            <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
              <AlertTriangle size={16} strokeWidth={1.5} className="text-caution" aria-hidden="true" />
              Hapus semua data saya
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-secondary">
              Tindakan ini permanen dan tidak dapat dibatalkan. Hasil matriks yang belum diekspor
              akan hilang.
            </p>

            {phase === "done" ? (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-hairline bg-surface p-3 text-xs text-ink">
                <CheckCircle2
                  size={16}
                  strokeWidth={1.5}
                  className="mt-0.5 shrink-0 text-positive"
                  aria-hidden="true"
                />
                <span>{message}</span>
              </div>
            ) : phase === "confirm" ? (
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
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
                  className="btn-secondary flex-1"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setPhase("confirm")}
                className="btn-danger mt-4 w-full sm:w-auto"
                disabled={phase === "deleting"}
              >
                {phase === "deleting" ? "Menghapus…" : "Hapus semua data saya"}
              </button>
            )}

            {phase === "error" && (
              <p role="alert" className="mt-2 text-xs font-medium text-danger">
                {message}
              </p>
            )}
          </div>

          <p className="text-xs leading-relaxed text-muted">
            Pertanyaan atau keluhan dapat disampaikan melalui WhatsApp admin yang tercantum di
            halaman pembayaran. Permintaan penghapusan juga dapat dilakukan dengan mengirim ID sesi
            Anda.
          </p>
        </div>
      </div>
    </div>
  );
}
