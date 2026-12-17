import { memo } from "react";

/**
 * Branded archival SVG pipeline diagram (cathrynlavery/diagram-design standards):
 * - Archival tokens only (#f7f4ee, #fdfbf7, #efe9df, #1f1b16, focal #1c4538 pine)
 * - Crisp hairline borders, max rx=8, zero drop shadows
 * - Orthogonal connectors with masked arrow labels
 * - Sans for node titles, mono for technical tags only
 */
const PipelineDiagram = memo(function PipelineDiagram() {
  return (
    <figure className="surface-card overflow-hidden p-4 sm:p-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <figcaption className="text-sm font-medium text-ink">
          Extractive AI pipeline — zero generative rewriting
        </figcaption>
        <span className="font-mono text-xs text-muted">
          10 PDFs → 5 rhetorical roles · [Hal. X] anchored
        </span>
      </div>

      <div className="overflow-x-auto scrollbar-thin">
        <svg
          viewBox="0 0 960 198"
          className="h-auto w-full min-w-[700px]"
          role="img"
          aria-label="SaringRiset AI extractive pipeline: Academic PDFs to Two-Column Parser to Multi-Algorithm Classifier to Verbatim Literature Matrix"
        >
          <defs>
            <marker
              id="sr-arrow"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto"
            >
              <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="#575046" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
            <marker
              id="sr-arrow-pine"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto"
            >
              <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="#155e49" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          </defs>

          {/* Subtle archival backing frame */}
          <rect x="0.5" y="0.5" width="959" height="197" rx="8" fill="#f7f4ee" stroke="rgba(31,27,22,0.09)" />

          {/* Node 1: Academic PDFs (Input) */}
          <g transform="translate(20, 26)">
            <rect width="176" height="106" rx="8" fill="#fdfbf7" stroke="rgba(31,27,22,0.18)" strokeWidth="1" />
            <text x="16" y="24" fontFamily="IBM Plex Mono, monospace" fontSize="10" fill="#6e665c">01 · INPUT</text>
            <text x="16" y="47" fontFamily="Instrument Sans, sans-serif" fontSize="14" fontWeight="600" fill="#1f1b16">Academic PDFs</text>
            <text x="16" y="68" fontFamily="Instrument Sans, sans-serif" fontSize="11.5" fill="#575046">EN (IEEE, PubMed)</text>
            <text x="16" y="85" fontFamily="Instrument Sans, sans-serif" fontSize="11.5" fill="#575046">ID (SINTA, Garuda)</text>
          </g>

          {/* Connector 1 -> 2 */}
          <line x1="196" y1="79" x2="246" y2="79" stroke="#575046" strokeWidth="1.25" markerEnd="url(#sr-arrow)" />
          <rect x="202" y="62" width="38" height="14" fill="#f7f4ee" />
          <text x="221" y="72" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="9.5" fill="#6e665c">fitz</text>

          {/* Node 2: Page-Anchored Parser */}
          <g transform="translate(250, 26)">
            <rect width="194" height="106" rx="8" fill="#fdfbf7" stroke="rgba(31,27,22,0.18)" strokeWidth="1" />
            <text x="16" y="24" fontFamily="IBM Plex Mono, monospace" fontSize="10" fill="#6e665c">02 · PARSE</text>
            <text x="16" y="47" fontFamily="Instrument Sans, sans-serif" fontSize="14" fontWeight="600" fill="#1f1b16">Page-Anchored Split</text>
            <text x="16" y="68" fontFamily="Instrument Sans, sans-serif" fontSize="11.5" fill="#575046">2-column order + DOI</text>
            <text x="16" y="85" fontFamily="IBM Plex Mono, monospace" fontSize="10.5" fill="#155e49">[Hal. X] + SHA-256</text>
          </g>

          {/* Connector 2 -> 3 */}
          <line x1="444" y1="79" x2="494" y2="79" stroke="#155e49" strokeWidth="1.4" markerEnd="url(#sr-arrow-pine)" />
          <rect x="448" y="62" width="42" height="14" fill="#f7f4ee" />
          <text x="469" y="72" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="9.5" fill="#155e49">sents</text>

          {/* Node 3: Focal Node — Multi-Algorithm Classifier */}
          <g transform="translate(498, 22)">
            <rect width="196" height="114" rx="8" fill="#eaf4f0" stroke="#155e49" strokeWidth="1.5" />
            <text x="16" y="24" fontFamily="IBM Plex Mono, monospace" fontSize="10" fontWeight="500" fill="#155e49">03 · CLASSIFY (LO 5)</text>
            <text x="16" y="47" fontFamily="Instrument Sans, sans-serif" fontSize="14" fontWeight="600" fill="#1f1b16">Multi-Algorithm ML</text>
            <text x="16" y="68" fontFamily="Instrument Sans, sans-serif" fontSize="11.5" fill="#1f1b16">SciBERT · LinearSVM</text>
            <text x="16" y="85" fontFamily="Instrument Sans, sans-serif" fontSize="11.5" fill="#1f1b16">RandomForest · Rules</text>
            <text x="16" y="102" fontFamily="IBM Plex Mono, monospace" fontSize="10" fill="#155e49">P(role) across 5 classes</text>
          </g>

          {/* Connector 3 -> 4 */}
          <line x1="694" y1="79" x2="736" y2="79" stroke="#155e49" strokeWidth="1.4" markerEnd="url(#sr-arrow-pine)" />
          <rect x="698" y="62" width="34" height="14" fill="#f7f4ee" />
          <text x="715" y="72" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="9.5" fill="#155e49">gate</text>

          {/* Node 4: Verbatim Literature Matrix (Output) */}
          <g transform="translate(740, 26)">
            <rect width="200" height="106" rx="8" fill="#efe9df" stroke="#155e49" strokeWidth="1.5" />
            <text x="16" y="24" fontFamily="IBM Plex Mono, monospace" fontSize="10" fontWeight="500" fill="#155e49">04 · OUTPUT</text>
            <text x="16" y="47" fontFamily="Instrument Sans, sans-serif" fontSize="14" fontWeight="600" fill="#1f1b16">Verbatim Matrix</text>
            <text x="16" y="68" fontFamily="Instrument Sans, sans-serif" fontSize="11.5" fill="#575046">Exact quotes + score</text>
            <text x="16" y="87" fontFamily="IBM Plex Mono, monospace" fontSize="10" fill="#155e49">.xlsx · .docx · .bib · .ris</text>
          </g>

          {/* Bottom Ethical AI & Privacy guardrail strip */}
          <line x1="20" y1="154" x2="940" y2="154" stroke="rgba(31,27,22,0.12)" strokeDasharray="4 4" />
          <text x="20" y="177" fontFamily="IBM Plex Mono, monospace" fontSize="10.5" fill="#575046">
            ETHICAL GUARDRAIL (LO 6):
          </text>
          <text x="195" y="177" fontFamily="Instrument Sans, sans-serif" fontSize="11.5" fill="#1f1b16">
            Raw PDF bytes deleted in memory right after parse · Substring gate blocks invented words · UU PDP No. 27/2022 purge
          </text>
        </svg>
      </div>
    </figure>
  );
});

export default PipelineDiagram;
