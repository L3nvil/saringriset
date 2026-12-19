import { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, BookOpen, Cpu, Download, ShieldCheck, Upload } from "lucide-react";
import BrandMark from "../components/BrandMark";
import LanguageSwitcher from "../components/LanguageSwitcher";
import PipelineDiagram from "../components/PipelineDiagram";
import { useLanguage } from "../lib/i18n";

const STEP_ICONS = [Upload, Cpu, Download] as const;

export default function Manual() {
  const { t } = useLanguage();
  const m = t.manual;

  useEffect(() => {
    const prev = document.title;
    document.title = m.documentTitle;
    return () => {
      document.title = prev;
    };
  }, [m.documentTitle]);

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-hairline bg-canvas/95 backdrop-blur-sm">
        <div className="container-page flex h-16 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link to="/" className="shrink-0">
              <BrandMark />
            </Link>
            <span className="hidden whitespace-nowrap font-mono text-xs text-muted sm:inline">
              {m.breadcrumb}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <LanguageSwitcher variant="navbar" withDivider />
            <Link to="/" className="btn-secondary btn-nav shrink-0 whitespace-nowrap">
              <ArrowLeft size={14} strokeWidth={1.6} aria-hidden="true" />
              <span className="hidden sm:inline">{m.backPrefix}</span> {m.workbenchWord}
            </Link>
          </div>
        </div>
      </header>

      <main className="container-page max-w-4xl flex-1 py-10 sm:py-14">
        <div className="border-b border-hairline pb-6">
          <p className="font-mono text-xs text-pine">{m.eyebrow}</p>
          <h1 className="mt-2 font-display text-3xl font-normal tracking-[-0.02em] text-ink sm:text-4xl">
            {m.title}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-secondary">{m.intro}</p>
        </div>

        <div className="mt-8 space-y-10">
          {/* Architecture diagram */}
          <section>
            <h2 className="mb-3 font-display text-2xl font-normal text-ink">{m.sec1Title}</h2>
            <PipelineDiagram />
          </section>

          {/* Quick start steps */}
          <section>
            <h2 className="mb-4 font-display text-2xl font-normal text-ink">{m.sec2Title}</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {m.steps.map(({ step, title, body }, idx) => {
                const Icon = STEP_ICONS[idx] ?? Upload;
                return (
                  <div key={step} className="surface-card p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-muted">{step}</span>
                      <Icon size={16} strokeWidth={1.5} className="text-pine" aria-hidden="true" />
                    </div>
                    <h3 className="mt-3 text-sm font-semibold text-ink">{title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-secondary">{body}</p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Multi-algorithm comparison (LO 5) */}
          <section>
            <h2 className="mb-3 font-display text-2xl font-normal text-ink">{m.sec3Title}</h2>
            <div className="surface-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-hairline bg-raised font-mono text-secondary">
                      <th className="px-4 py-3 font-medium">{m.colModel}</th>
                      <th className="px-4 py-3 font-medium">{m.colAlgorithm}</th>
                      <th className="px-4 py-3 font-medium">{m.colBenchmark}</th>
                      <th className="px-4 py-3 font-medium">{m.colBestFor}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {m.models.map((row, idx) => (
                      <tr key={row.id}>
                        <td className="px-4 py-3 font-mono font-medium text-ink">{row.id}</td>
                        <td className="px-4 py-3 text-secondary">{row.algorithm}</td>
                        <td
                          className={`px-4 py-3 font-mono ${
                            idx < 2 ? "text-pine" : idx === 4 ? "text-muted" : "text-ink"
                          }`}
                        >
                          {row.benchmark}
                        </td>
                        <td className="px-4 py-3 text-secondary">{row.bestFor}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Ethical AI & UU PDP (LO 6) */}
          <section>
            <h2 className="mb-3 font-display text-2xl font-normal text-ink">{m.sec4Title}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="surface-card p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <ShieldCheck size={16} strokeWidth={1.6} className="text-pine" aria-hidden="true" />
                  {m.zeroHallucinationTitle}
                </div>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-secondary">
                  {m.zeroHallucinationItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="surface-card p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <BookOpen size={16} strokeWidth={1.6} className="text-pine" aria-hidden="true" />
                  {m.dataMinTitle}
                </div>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-secondary">
                  {m.dataMinItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* Citation formats */}
          <section className="surface-card p-5">
            <h2 className="font-display text-xl font-normal text-ink">{m.sec5Title}</h2>
            <div className="mt-3 grid gap-3 text-xs text-secondary sm:grid-cols-2">
              <div>
                <p className="font-mono font-medium text-ink">.xlsx &amp; .docx</p>
                <p className="mt-1">{m.officeDesc}</p>
              </div>
              <div>
                <p className="font-mono font-medium text-ink">.bib, .ris &amp; APA 7th</p>
                <p className="mt-1">{m.citationDesc}</p>
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-hairline bg-canvas">
        <div className="container-page flex flex-col items-start justify-between gap-4 py-6 text-xs text-secondary sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-display text-sm font-medium text-ink">SaringRiset AI</span>
            <span className="text-muted">·</span>
            <span>{t.footer.privacyLaw}</span>
            <span className="text-muted">·</span>
            <span>{t.footer.zeroLlm}</span>
          </div>
          <LanguageSwitcher variant="footer" />
        </div>
      </footer>
    </div>
  );
}
