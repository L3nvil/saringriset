import { memo, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { getBenchmarks, ROLES, type BenchmarkDataset, type BenchmarkModel } from "../lib/api";

const FALLBACK_DATASETS: Record<string, BenchmarkDataset> = {
  pubmed: {
    id: "pubmed",
    label: "PubMed 20k RCT",
    source: "pietrolesci/pubmed-20k-rct (Hugging Face)",
    split_note: "29,578 test sentences · doc-disjoint · >=85% target met",
    models: [
      {
        id: "scibert-doc",
        name: "SciBERT-doc (BiGRU, L4 BF16)",
        tag: "Best",
        accuracy: 93.25,
        macro_f1: 88.38,
        weighted_f1: 93.16,
        target_met: true,
        train_size: 176642,
        test_size: 29578,
        gpu: "NVIDIA L4",
        highlight: true,
        confusion_image: "/benchmarks/confusion_pubmed_scibert_doc.png",
        per_class: {
          BACKGROUND: { precision: 0.7563, recall: 0.8534, f1: 0.802, support: 3077 },
          OBJECTIVE: { precision: 0.7839, recall: 0.6344, f1: 0.7012, support: 2333 },
          METHODS: { precision: 0.9718, recall: 0.9781, f1: 0.9749, support: 9884 },
          RESULTS: { precision: 0.9794, recall: 0.9716, f1: 0.9755, support: 9713 },
          CONCLUSIONS: { precision: 0.9612, recall: 0.9696, f1: 0.9654, support: 4571 },
        },
      },
      {
        id: "tfidf-svm",
        name: "TF-IDF + LinearSVM",
        tag: "Cloud API · 2 ms",
        accuracy: 88.56,
        macro_f1: 83.56,
        weighted_f1: 88.45,
        target_met: true,
        train_size: 176642,
        test_size: 29578,
        gpu: "CPU",
        highlight: false,
        confusion_image: "/benchmarks/confusion_pubmed_tfidf_svm.png",
        per_class: {},
      },
      {
        id: "scibert",
        name: "SciBERT INT8 ONNX",
        tag: "Docker Tier-1",
        accuracy: 87.88,
        macro_f1: 82.24,
        weighted_f1: 87.64,
        target_met: true,
        train_size: 176642,
        test_size: 29578,
        gpu: "CPU INT8",
        highlight: false,
        confusion_image: "/benchmarks/confusion_pubmed_scibert.png",
        per_class: {},
      },
      {
        id: "tfidf-rf",
        name: "TF-IDF + RandomForest",
        tag: "Tree baseline",
        accuracy: 87.1,
        macro_f1: 82.56,
        weighted_f1: 87.13,
        target_met: true,
        train_size: 176642,
        test_size: 29578,
        gpu: "CPU",
        highlight: false,
        confusion_image: "/benchmarks/confusion_pubmed_tfidf_rf.png",
        per_class: {},
      },
    ],
  },
  csabstruct: {
    id: "csabstruct",
    label: "CSAbstruct",
    source: "CSAbstruct (Cohan et al., 2019)",
    split_note: "1,349 test sentences · doc-disjoint · Cohan-2019 SOTA 83.1%",
    models: [
      {
        id: "ensemble-seq-doc",
        name: "7-Backbone Calibrated Ensemble",
        tag: "+1.7 pts vs SOTA",
        accuracy: 84.8,
        macro_f1: 83.31,
        weighted_f1: 84.55,
        target_met: false,
        train_size: 11333,
        test_size: 1349,
        gpu: "NVIDIA L4",
        highlight: true,
        confusion_image: "/benchmarks/confusion_csabstruct_ensemble.png",
        per_class: {
          BACKGROUND: { precision: 0.901, recall: 0.9047, f1: 0.9028, support: 493 },
          OBJECTIVE: { precision: 0.7479, recall: 0.5742, f1: 0.6496, support: 155 },
          METHODS: { precision: 0.8588, recall: 0.8955, f1: 0.8767, support: 421 },
          RESULTS: { precision: 0.7851, recall: 0.8676, f1: 0.8243, support: 219 },
          CONCLUSIONS: { precision: 0.9231, recall: 0.9016, f1: 0.9122, support: 61 },
        },
      },
      {
        id: "scibert_doc_csabstruct",
        name: "SciBERT-doc (110M, single)",
        tag: "Best single",
        accuracy: 84.43,
        macro_f1: 82.54,
        weighted_f1: 84.17,
        target_met: false,
        train_size: 11333,
        test_size: 1349,
        gpu: "NVIDIA L4",
        highlight: false,
        confusion_image: "/benchmarks/confusion_csabstruct_scibert_doc_csabstruct.png",
        per_class: {},
      },
      {
        id: "deberta_v3_large_doc_csabstruct",
        name: "DeBERTa-v3-large-doc",
        tag: "Best Macro-F1",
        accuracy: 84.36,
        macro_f1: 83.44,
        weighted_f1: 84.18,
        target_met: false,
        train_size: 11333,
        test_size: 1349,
        gpu: "NVIDIA L4",
        highlight: false,
        confusion_image: "/benchmarks/confusion_csabstruct_deberta_v3_large_doc_csabstruct.png",
        per_class: {},
      },
      {
        id: "tfidf-svm",
        name: "TF-IDF + LinearSVM",
        tag: "CPU baseline",
        accuracy: 77.98,
        macro_f1: 76.44,
        weighted_f1: 77.9,
        target_met: false,
        train_size: 11333,
        test_size: 1349,
        gpu: "CPU",
        highlight: false,
        confusion_image: "/benchmarks/confusion_csabstruct_tfidf_svm.png",
        per_class: {},
      },
    ],
  },
};

function f1HeatBg(score: number): string {
  if (score >= 0.9) return "bg-pine text-surface";
  if (score >= 0.8) return "bg-pine-soft text-pine";
  if (score >= 0.7) return "bg-raised text-ink";
  return "bg-caution-soft text-caution";
}

const BenchmarkSection = memo(function BenchmarkSection() {
  const [datasets, setDatasets] = useState<Record<string, BenchmarkDataset>>(FALLBACK_DATASETS);
  const [datasetKey, setDatasetKey] = useState<"pubmed" | "csabstruct">("pubmed");
  const [selectedModelId, setSelectedModelId] = useState<string>("scibert-doc");
  const [detailTab, setDetailTab] = useState<"per-class" | "confusion">("per-class");

  useEffect(() => {
    let cancelled = false;
    getBenchmarks()
      .then((res) => {
        if (cancelled) return;
        if (res.datasets?.pubmed?.models?.length && res.datasets?.csabstruct?.models?.length) {
          setDatasets(res.datasets);
        }
      })
      .catch(() => {
        // Keep verified fallback
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeDataset = datasets[datasetKey] ?? FALLBACK_DATASETS[datasetKey];
  const models = activeDataset.models;
  const selectedModel: BenchmarkModel =
    models.find((m) => m.id === selectedModelId) ?? models[0];

  function switchDataset(next: "pubmed" | "csabstruct") {
    setDatasetKey(next);
    const first = (datasets[next] ?? FALLBACK_DATASETS[next]).models[0];
    if (first) setSelectedModelId(first.id);
  }

  const hasPerClass = Boolean(
    selectedModel?.per_class && Object.keys(selectedModel.per_class).length > 0,
  );

  return (
    <section id="benchmark" className="scroll-mt-20 border-t border-hairline bg-surface py-12 sm:py-16">
      <div className="container-page">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h2 className="font-display text-2xl font-normal tracking-[-0.02em] text-ink sm:text-3xl">
              Multi-algorithm ML benchmark
            </h2>
            <p className="mt-1.5 text-sm text-secondary">
              Official document-disjoint test splits with zero leakage. Select any model to inspect
              per-class F1 and confusion matrix.
            </p>
          </div>

          <div
            className="inline-flex self-start rounded-lg border border-action-border bg-white p-0.5 shadow-btn"
            role="group"
            aria-label="Benchmark dataset"
          >
            {(
              [
                ["pubmed", "PubMed 20k RCT"],
                ["csabstruct", "CSAbstruct"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => switchDataset(key)}
                aria-pressed={datasetKey === key}
                className={`min-h-[34px] cursor-pointer rounded-md px-3 text-xs font-medium transition-colors duration-150 ease-archival ${
                  datasetKey === key ? "bg-pine text-white" : "text-pine-ink hover:bg-pine-soft/60"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1.05fr_0.95fr]">
          {/* Left: Model leaderboard */}
          <div className="surface-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-raised px-4 py-2.5">
              <span className="font-mono text-xs text-secondary">{activeDataset.split_note}</span>
              <span className="font-mono text-[11px] text-muted">{models.length} models</span>
            </div>

            <div>
              {models.map((row, idx) => {
                const isSelected = row.id === selectedModel?.id;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSelectedModelId(row.id)}
                    aria-pressed={isSelected}
                    className={`block w-full cursor-pointer border-l-[3px] px-4 py-3 text-left transition-colors duration-150 ease-archival ${
                      idx > 0 ? "border-t border-t-hairline" : ""
                    } ${
                      isSelected
                        ? "border-l-pine bg-pine-soft/80"
                        : row.highlight
                          ? "border-l-transparent bg-pine-soft/30 hover:bg-pine-soft/55"
                          : "border-l-transparent bg-surface hover:bg-pine-soft/35"
                    }`}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-ink">{row.name}</p>
                      <div className="tabular flex items-center gap-2 font-mono text-xs font-medium text-ink">
                        <span>Acc {row.accuracy.toFixed(2)}%</span>
                        <span className="text-muted">·</span>
                        <span className="text-pine">mF1 {row.macro_f1.toFixed(2)}%</span>
                        <ChevronRight
                          size={14}
                          strokeWidth={1.75}
                          className={isSelected ? "text-pine" : "text-pine-ink/60"}
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-3">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
                        <div
                          className={`h-full w-full origin-left rounded-full transition-transform duration-300 ease-archival ${
                            isSelected || row.highlight ? "bg-pine" : "bg-pine/50"
                          }`}
                          style={{ transform: `scaleX(${row.accuracy / 100})` }}
                        />
                      </div>
                      <span className="shrink-0 cursor-default select-none rounded-md bg-raised px-2 py-0.5 font-mono text-[11px] text-secondary">
                        {row.tag}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-canvas px-4 py-2.5 font-mono text-[11px] text-muted">
              <span>Artifact: ml/artifacts/metrics.json</span>
              <span>Smoke test: python ml/train_benchmark.py --mode smoke</span>
            </div>
          </div>

          {/* Right: Selected Model Inspector (Per-Class F1 + Confusion Matrix PNG) */}
          {selectedModel && (
            <div className="surface-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-raised px-4 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-ink">{selectedModel.name}</p>
                  <p className="font-mono text-[11px] text-muted tabular">
                    Acc {selectedModel.accuracy.toFixed(2)}% · wF1 {selectedModel.weighted_f1.toFixed(2)}% · {selectedModel.gpu}
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-action-border bg-white p-0.5 shadow-btn">
                  <button
                    type="button"
                    onClick={() => setDetailTab("per-class")}
                    aria-pressed={detailTab === "per-class"}
                    className={`min-h-[28px] cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors ${
                      detailTab === "per-class"
                        ? "bg-pine text-white"
                        : "text-pine-ink hover:bg-pine-soft/60"
                    }`}
                  >
                    Per-class F1
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab("confusion")}
                    aria-pressed={detailTab === "confusion"}
                    className={`min-h-[28px] cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors ${
                      detailTab === "confusion"
                        ? "bg-pine text-white"
                        : "text-pine-ink hover:bg-pine-soft/60"
                    }`}
                  >
                    Confusion matrix
                  </button>
                </div>
              </div>

              {detailTab === "per-class" ? (
                <div className="p-4">
                  {hasPerClass ? (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-hairline font-mono text-[11px] text-secondary">
                            <th className="pb-2 font-medium">Role</th>
                            <th className="pb-2 text-right font-medium">Precision</th>
                            <th className="pb-2 text-right font-medium">Recall</th>
                            <th className="pb-2 text-right font-medium">F1</th>
                            <th className="pb-2 text-right font-medium">Support</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-hairline">
                          {ROLES.map((role) => {
                            const row = selectedModel.per_class[role.key];
                            if (!row) return null;
                            return (
                              <tr key={role.key}>
                                <td className="py-2.5 font-medium text-ink">{role.short}</td>
                                <td className="tabular py-2.5 text-right font-mono text-secondary">
                                  {(row.precision * 100).toFixed(1)}%
                                </td>
                                <td className="tabular py-2.5 text-right font-mono text-secondary">
                                  {(row.recall * 100).toFixed(1)}%
                                </td>
                                <td className="tabular py-2.5 text-right">
                                  <span
                                    className={`inline-block min-w-[54px] rounded-md px-2 py-0.5 text-center font-mono text-[11px] font-medium ${f1HeatBg(
                                      row.f1,
                                    )}`}
                                  >
                                    {(row.f1 * 100).toFixed(1)}%
                                  </span>
                                </td>
                                <td className="tabular py-2.5 text-right font-mono text-muted">
                                  {row.support.toLocaleString("en-US")}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="py-6 text-center text-xs text-muted">
                      Per-class metrics load automatically from the backend API.
                    </p>
                  )}
                  <p className="mt-3 border-t border-hairline pt-2.5 text-xs text-secondary">
                    Note: OBJECTIVE has lower recall than METHODS/RESULTS across all architectures
                    because objective statements often overlap rhetorically with Background.
                  </p>
                </div>
              ) : (
                <div className="p-4">
                  {selectedModel.confusion_image ? (
                    <img
                      src={selectedModel.confusion_image}
                      alt={`Confusion matrix for ${selectedModel.name} on ${activeDataset.label}`}
                      width={640}
                      height={520}
                      loading="lazy"
                      className="h-auto w-full rounded-lg border border-hairline bg-white object-contain"
                    />
                  ) : (
                    <div className="rounded-lg border border-dashed border-hairline-strong bg-canvas p-8 text-center text-xs text-muted">
                      Confusion matrix image available in <code className="font-mono">ml/artifacts/</code>.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
});

export default BenchmarkSection;
