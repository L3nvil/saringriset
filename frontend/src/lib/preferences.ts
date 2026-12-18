import type { ExportFormat } from "./api";

const MODEL_PREF_KEY = "saringriset.pref.model";
const EXPORT_PREF_KEY = "saringriset.pref.export";

const VALID_EXPORTS: readonly ExportFormat[] = ["xlsx", "docx", "bib", "ris"];

export function getPreferredModel(): string {
  try {
    return localStorage.getItem(MODEL_PREF_KEY) || "auto";
  } catch {
    return "auto";
  }
}

export function setPreferredModel(modelId: string): void {
  try {
    localStorage.setItem(MODEL_PREF_KEY, modelId);
  } catch {
    // ignore storage errors
  }
}

export function getPreferredExport(): ExportFormat {
  try {
    const raw = localStorage.getItem(EXPORT_PREF_KEY) as ExportFormat | null;
    return raw && VALID_EXPORTS.includes(raw) ? raw : "xlsx";
  } catch {
    return "xlsx";
  }
}

export function setPreferredExport(format: ExportFormat): void {
  try {
    localStorage.setItem(EXPORT_PREF_KEY, format);
  } catch {
    // ignore storage errors
  }
}
