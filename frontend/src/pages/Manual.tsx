import { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, BookOpen, Cpu, Download, ShieldCheck, Upload } from "lucide-react";
import BrandMark from "../components/BrandMark";
import PipelineDiagram from "../components/PipelineDiagram";

export default function Manual() {
  useEffect(() => {
    const prev = document.title;
    document.title = "Instruction Manual | SaringRiset AI";
    return () => {
      document.title = prev;
    };
  }, []);

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-hairline bg-canvas/95 backdrop-blur-sm">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link to="/" className="shrink-0">
              <BrandMark />
            </Link>
            <span className="hidden font-mono text-xs text-muted sm:inline">/ manual</span>
          </div>
          <Link to="/" className="btn-secondary btn-nav shrink-0 whitespace-nowrap">
            <ArrowLeft size={14} strokeWidth={1.6} aria-hidden="true" />
            <span className="hidden sm:inline">Back to</span> Workbench
          </Link>
        </div>
      </header>

      <main className="container-page max-w-4xl py-10 sm:py-14">
        <div className="border-b border-hairline pb-6">
          <p className="font-mono text-xs text-pine">
            COMP6065001 · Artificial Intelligence · Instruction Manual
          </p>
          <h1 className="mt-2 font-display text-3xl font-normal tracking-[-0.02em] text-ink sm:text-4xl">
            How to use and verify SaringRiset AI
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-secondary">
            SaringRiset AI addresses academic Information Overload by converting up to 10 English or
            Indonesian journal PDFs into a strictly extractive Literature Matrix — zero generative
            LLMs, zero rewritten quotes.
          </p>
        </div>

        <div className="mt-8 space-y-10">
          {/* Architecture diagram */}
          <section>
            <h2 className="mb-3 font-display text-2xl font-normal text-ink">
              1. System architecture
            </h2>
            <PipelineDiagram />
          </section>

          {/* Quick start steps */}
          <section>
            <h2 className="mb-4 font-display text-2xl font-normal text-ink">
              2. Quick start walkthrough
            </h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {[
                {
                  icon: Upload,
                  step: "01",
                  title: "Upload PDFs or run sample",
                  body: "Drop 1–10 text-based PDFs (≤15 MB each) or click Try Sample PDF to test live bilingual extraction with zero setup.",
                },
                {
                  icon: Cpu,
                  step: "02",
                  title: "Pick an ML algorithm",
                  body: "Choose Auto, PubMed LinearSVM (88.56%), CSAbstruct LinearSVM (for IEEE/CS), TF-IDF RandomForest, or EN/ID Rule Heuristic.",
                },
                {
                  icon: Download,
                  step: "03",
                  title: "Audit & export matrix",
                  body: "Click Audit on any quote to verify all 5 role scores and SHA-256 page hash, then export to .xlsx, .docx, .bib, or .ris.",
                },
              ].map(({ icon: Icon, step, title, body }) => (
                <div key={step} className="surface-card p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-muted">{step}</span>
                    <Icon size={16} strokeWidth={1.5} className="text-pine" aria-hidden="true" />
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-ink">{title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-secondary">{body}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Multi-algorithm comparison (LO 5) */}
          <section>
            <h2 className="mb-3 font-display text-2xl font-normal text-ink">
              3. Multi-algorithm guide (LO 5)
            </h2>
            <div className="surface-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-hairline bg-raised font-mono text-secondary">
                      <th className="px-4 py-3 font-medium">Model option</th>
                      <th className="px-4 py-3 font-medium">Algorithm</th>
                      <th className="px-4 py-3 font-medium">Benchmark</th>
                      <th className="px-4 py-3 font-medium">Best for</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    <tr>
                      <td className="px-4 py-3 font-mono font-medium text-ink">Auto</td>
                      <td className="px-4 py-3 text-secondary">Tiered router</td>
                      <td className="px-4 py-3 font-mono text-pine">88.56% (cloud) / 87.88% (ONNX)</td>
                      <td className="px-4 py-3 text-secondary">General EN &amp; ID batches</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-mono font-medium text-ink">pubmed-svm</td>
                      <td className="px-4 py-3 text-secondary">TF-IDF + LinearSVC + position</td>
                      <td className="px-4 py-3 font-mono text-pine">88.56% acc · 83.56% mF1</td>
                      <td className="px-4 py-3 text-secondary">Biomedical, nursing, clinical RCTs</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-mono font-medium text-ink">csabstruct-svm</td>
                      <td className="px-4 py-3 text-secondary">TF-IDF + LinearSVC (CSAbstruct)</td>
                      <td className="px-4 py-3 font-mono text-ink">77.98% acc · 76.44% mF1</td>
                      <td className="px-4 py-3 text-secondary">IEEE, ACM, computer science papers</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-mono font-medium text-ink">tfidf-rf</td>
                      <td className="px-4 py-3 text-secondary">TF-IDF + RandomForest</td>
                      <td className="px-4 py-3 font-mono text-ink">87.10% acc (PubMed)</td>
                      <td className="px-4 py-3 text-secondary">Tree-ensemble comparison</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-mono font-medium text-ink">heuristic</td>
                      <td className="px-4 py-3 text-secondary">Weighted cues + IMRaD headers</td>
                      <td className="px-4 py-3 font-mono text-muted">Zero-training rules</td>
                      <td className="px-4 py-3 text-secondary">Indonesian SINTA/Garuda journals</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Ethical AI & UU PDP (LO 6) */}
          <section>
            <h2 className="mb-3 font-display text-2xl font-normal text-ink">
              4. Ethical AI, auditability &amp; UU PDP No. 27/2022 (LO 6)
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="surface-card p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <ShieldCheck size={16} strokeWidth={1.6} className="text-pine" aria-hidden="true" />
                  Zero-hallucination verification
                </div>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-secondary">
                  <li>Every sentence passes a substring gate confirming it exists verbatim on its cited <span className="folio-tag">[Hal. X]</span>.</li>
                  <li>Click <strong>Audit</strong> on any quote to inspect all 5 class probabilities and the 16-char SHA-256 page hash.</li>
                  <li>Low-confidence cells stay flagged rather than fabricated or paraphrased.</li>
                </ul>
              </div>
              <div className="surface-card p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <BookOpen size={16} strokeWidth={1.6} className="text-pine" aria-hidden="true" />
                  Data minimization &amp; user accounts
                </div>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-secondary">
                  <li>Raw uploaded PDF bytes are discarded immediately in RAM after text extraction.</li>
                  <li>Anonymous sessions auto-purge after 24 hours; one-click purge is always available under <strong>Privasi &amp; Hapus</strong>.</li>
                  <li>Optional accounts store only a normalized identifier + scrypt password hash and support 1-click full account erasure.</li>
                </ul>
              </div>
            </div>
          </section>

          {/* Citation formats */}
          <section className="surface-card p-5">
            <h2 className="font-display text-xl font-normal text-ink">
              5. Export &amp; reference manager compatibility
            </h2>
            <div className="mt-3 grid gap-3 text-xs text-secondary sm:grid-cols-2">
              <div>
                <p className="font-mono font-medium text-ink">.xlsx &amp; .docx</p>
                <p className="mt-1">
                  Landscape Bab II Literature Matrix with live Excel summary formulas, AutoFilter,
                  Audit Trail sheet, and page-numbered Word tables.
                </p>
              </div>
              <div>
                <p className="font-mono font-medium text-ink">.bib, .ris &amp; APA 7th</p>
                <p className="mt-1">
                  Import directly into Mendeley, Zotero, EndNote, or LaTeX, or copy formatted APA
                  7th references per paper in one click.
                </p>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
