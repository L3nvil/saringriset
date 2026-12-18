export const ROLES = [
  { key: "BACKGROUND", label: "Background", short: "Background", hint: "Context, problem statement, research gap" },
  { key: "OBJECTIVE", label: "Objective", short: "Objective", hint: "Aim, purpose, research questions" },
  { key: "METHODS", label: "Methods", short: "Methods", hint: "Study design, sample, instruments, analysis" },
  { key: "RESULTS", label: "Results", short: "Results", hint: "Findings, metrics, statistical tests" },
  { key: "CONCLUSIONS", label: "Conclusions & Gaps", short: "Conclusions", hint: "Implications, recommendations, limitations" },
] as const;

export type RoleKey = (typeof ROLES)[number]["key"];
export type ExportFormat = "xlsx" | "docx" | "bib" | "ris";

export interface MatrixCell {
  text: string;
  page: number;
  confidence: number;
  sentence_index?: number;
  all_scores?: Partial<Record<RoleKey, number>>;
}

export interface MatrixPaper {
  filename: string;
  title?: string;
  authors?: string;
  year?: string;
  doi?: string;
  page_count: number;
  word_count?: number;
  language: string;
  language_label?: string;
  language_confidence?: number;
  source_sha256?: string;
  page_hashes?: string[];
  sentence_count?: number;
  warnings?: string[];
  engine?: string;
  requested_model?: string;
  roles: Partial<Record<RoleKey, MatrixCell[]>>;
}

export interface Balance {
  session_id?: string;
  free_used?: number;
  free_remaining: number;
  free_limit: number;
  paid_credits: number;
  total_remaining: number;
}

export interface Pack {
  price_idr: number;
  credits: number;
  qris_image_url: string;
  wa_number: string;
}

export interface AnalyzeError {
  filename: string;
  code: string;
  message: string;
}

export interface AnalyzeResponse {
  job_id: string;
  generated_at: string;
  papers: MatrixPaper[];
  errors: AnalyzeError[];
  balance: Balance;
  paywall: boolean;
  paywall_enabled?: boolean;
  paywall_detail?: { balance: Balance; pack: Pack; message: string };
  model_id?: string;
  is_sample?: boolean;
  processed: number;
  requested: number;
  processing_ms: number;
}

export interface CreditsResponse {
  balance: Balance;
  pack: Pack;
  free_pdf_limit: number;
  message?: string;
}

export interface PublicConfig {
  app_name: string;
  version: string;
  paywall_enabled: boolean;
  wa_number: string;
  qris_image_url: string;
  pack_price_idr: number;
  pack_credits: number;
  free_pdf_limit: number;
  max_pdf_mb: number;
  max_batch_files: number;
}

export interface ModelOption {
  id: string;
  label: string;
  algorithm: string;
  dataset: string;
  accuracy: number | null;
  macro_f1: number | null;
  languages: string[];
  available: boolean;
  is_default: boolean;
  description: string;
}

export interface PerClassMetric {
  precision: number;
  recall: number;
  f1: number;
  support: number;
}

export interface BenchmarkModel {
  id: string;
  name: string;
  tag: string;
  accuracy: number;
  macro_f1: number;
  weighted_f1: number;
  target_met: boolean;
  train_size: number;
  test_size: number;
  gpu: string;
  highlight: boolean;
  confusion_image: string | null;
  per_class: Partial<Record<RoleKey, PerClassMetric>>;
}

export interface BenchmarkDataset {
  id: string;
  label: string;
  source: string;
  split_note: string;
  models: BenchmarkModel[];
}

export interface BenchmarksResponse {
  updated_at: string | null;
  roles: RoleKey[];
  datasets: Record<string, BenchmarkDataset>;
}

export interface UserAccount {
  id: string;
  identifier: string;
  display_name: string;
  created_at: string;
  last_login_at: string;
  saved_jobs_count?: number;
}

export interface AuthResponse {
  user: UserAccount;
  token: string;
  token_type: string;
  expires_in: number;
  expires_at: number;
  attached_jobs?: number;
}

export interface SavedJobSummary {
  id: string;
  created_at: string;
  status: string;
  paper_count: number;
  title_preview: string;
  model_used: string;
  languages: string[];
}

export interface StoredJobDetail {
  id: string;
  created_at: string;
  status: string;
  paper_count: number;
  user_id?: string | null;
  result: AnalyzeResponse;
}

export interface AdminCode {
  id: number;
  code?: string;
  code_preview?: string;
  preview?: string;
  credits: number;
  price_idr: number;
  note: string;
  created_at: string;
  redeemed_at?: string | null;
  status: string;
}

export interface AdminStats {
  codes: {
    generated: number;
    redeemed: number;
    unused: number;
    credits_redeemed: number;
    revenue_idr: number;
  };
  usage: {
    jobs: number;
    papers_processed: number;
    unique_sessions: number;
    events: { event: string; count: number }[];
    daily: { day: string; jobs: number; papers: number }[];
    recent_jobs: { id: string; created_at: string; status: string; paper_count: number }[];
  };
  revenue_proof: {
    code_preview: string;
    credits: number;
    price_idr: number;
    note: string;
    created_at: string;
    redeemed_at: string;
  }[];
  generated_at: string;
}

const SESSION_KEY = "saringriset.session.v1";
export const USER_TOKEN_KEY = "saringriset.user.token.v1";
export const ADMIN_TOKEN_KEY = "saringriset.admin.token";

let memorySession = "";

function randomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `sr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getSessionId(): string {
  if (memorySession) return memorySession;
  try {
    const existing = localStorage.getItem(SESSION_KEY);
    if (existing) {
      memorySession = existing;
      return existing;
    }
    const created = randomId();
    localStorage.setItem(SESSION_KEY, created);
    memorySession = created;
    return created;
  } catch {
    memorySession = randomId();
    return memorySession;
  }
}

export function getUserToken(): string | null {
  try {
    return localStorage.getItem(USER_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setUserToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(USER_TOKEN_KEY, token);
    else localStorage.removeItem(USER_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  code: string;
  payload: unknown;

  constructor(message: string, status: number, code = "API_ERROR", payload: unknown = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

interface RequestOptions extends RequestInit {
  adminToken?: string;
  skipUserAuth?: boolean;
}

async function parseError(response: Response): Promise<ApiError> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const detail = (payload as { detail?: unknown } | null)?.detail;
  if (detail && typeof detail === "object") {
    const obj = detail as { code?: string; message?: string };
    return new ApiError(obj.message || "Request failed.", response.status, obj.code || "API_ERROR", payload);
  }
  if (typeof detail === "string") {
    return new ApiError(detail, response.status, "API_ERROR", payload);
  }
  return new ApiError(`Request failed (HTTP ${response.status}).`, response.status, "API_ERROR", payload);
}

function headersFor(options: RequestOptions): Headers {
  const headers = new Headers(options.headers);
  headers.set("X-Session-ID", getSessionId());
  if (options.adminToken) {
    headers.set("Authorization", `Bearer ${options.adminToken}`);
  } else if (!options.skipUserAuth) {
    const userToken = getUserToken();
    if (userToken && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${userToken}`);
    }
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return headers;
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");

function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path}`;
}

async function rawRequest(path: string, options: RequestOptions = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), { ...options, headers: headersFor(options) });
  } catch {
    throw new ApiError(
      "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.",
      0,
      "NETWORK_ERROR",
    );
  }
  if (!response.ok) throw await parseError(response);
  return response;
}

async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await rawRequest(path, options);
  return (await response.json()) as T;
}

// ---------------------------------------------------------------------------
// Public config, models, benchmarks & credits
// ---------------------------------------------------------------------------
export function getPublicConfig(): Promise<PublicConfig> {
  return api<PublicConfig>("/api/config");
}

export function getCredits(): Promise<CreditsResponse> {
  return api<CreditsResponse>("/api/credits");
}

export function getModels(): Promise<{ active_tier: string; models: ModelOption[] }> {
  return api("/api/models");
}

export function getBenchmarks(): Promise<BenchmarksResponse> {
  return api<BenchmarksResponse>("/api/benchmarks");
}

// ---------------------------------------------------------------------------
// Analysis & Jobs
// ---------------------------------------------------------------------------
export function analyzePdfs(
  files: File[],
  consent: boolean,
  modelId = "auto",
): Promise<AnalyzeResponse> {
  const form = new FormData();
  files.forEach((file) => form.append("files", file, file.name));
  const value = consent ? "true" : "false";
  form.append("consent", value);
  form.append("consent_accepted", value);
  form.append("model_id", modelId);
  return api<AnalyzeResponse>("/api/analyze", {
    method: "POST",
    body: form,
    headers: { "X-Consent-Version": "UU-PDP-27-2022-v2" },
  });
}

export function analyzeSample(
  lang: "both" | "en" | "id" = "both",
  modelId = "auto",
): Promise<AnalyzeResponse> {
  return api<AnalyzeResponse>("/api/analyze/sample", {
    method: "POST",
    body: JSON.stringify({ lang, model_id: modelId }),
  });
}

export function listJobs(): Promise<{ jobs: SavedJobSummary[] }> {
  return api("/api/jobs");
}

export function getJob(jobId: string): Promise<StoredJobDetail> {
  return api(`/api/jobs/${encodeURIComponent(jobId)}`);
}

export function deleteJob(jobId: string): Promise<{ deleted: boolean; job_id: string }> {
  return api(`/api/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
}

export function redeemCode(code: string): Promise<CreditsResponse> {
  return api<CreditsResponse>("/api/credits/redeem", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export function deleteMyData(): Promise<{
  deleted: boolean;
  jobs_deleted: number;
  usage_logs_deleted: number;
  session_deleted: boolean;
  message: string;
  notice: string;
}> {
  return api("/api/session/data", { method: "DELETE" });
}

// ---------------------------------------------------------------------------
// Optional User Accounts
// ---------------------------------------------------------------------------
export function authRegister(payload: {
  identifier: string;
  password: string;
  display_name?: string;
}): Promise<AuthResponse> {
  return api<AuthResponse>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
    skipUserAuth: true,
  });
}

export function authLogin(payload: {
  identifier: string;
  password: string;
}): Promise<AuthResponse> {
  return api<AuthResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
    skipUserAuth: true,
  });
}

export function authMe(): Promise<{ user: UserAccount }> {
  return api("/api/auth/me");
}

export function authDeleteAccount(): Promise<{
  deleted: boolean;
  account_deleted: boolean;
  jobs_deleted: number;
  usage_logs_deleted: number;
  message: string;
}> {
  return api("/api/auth/account", { method: "DELETE" });
}

// ---------------------------------------------------------------------------
// Exports (.xlsx, .docx, .bib, .ris) & APA 7th citation formatting
// ---------------------------------------------------------------------------
function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8?.[1]) return decodeURIComponent(utf8[1]);
  const simple = /filename="?([^";]+)"?/i.exec(header);
  return simple?.[1] || fallback;
}

export async function exportMatrix(
  format: ExportFormat,
  papers: MatrixPaper[],
  jobId?: string,
): Promise<void> {
  const response = jobId
    ? await rawRequest(`/api/jobs/${encodeURIComponent(jobId)}/export?format=${format}`)
    : await rawRequest(`/api/export/${format}`, {
        method: "POST",
        body: JSON.stringify({ papers }),
      });
  const blob = await response.blob();
  const filename = filenameFromDisposition(
    response.headers.get("Content-Disposition"),
    `SaringRiset_Literature_Matrix.${format}`,
  );
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function formatApa7(paper: MatrixPaper): string {
  const raw = (paper.authors || "").split("·")[0].split("\n")[0].trim();
  const parts = raw
    ? raw
        .split(/\s*(?:;|,\s*(?:and|dan)\s+|\s+(?:and|dan)\s+|,)\s*/i)
        .map((s) => s.replace(/\s+/g, " ").replace(/^[.,;\s]+|[.,;\s]+$/g, ""))
        .filter((s) => s.length >= 2 && !/^(department|faculty|universit|institut)\b/i.test(s))
    : [];

  let authorText = "Unknown Author.";
  if (parts.length > 0) {
    const formatted = parts.slice(0, 20).map((name) => {
      const tokens = name.split(" ").filter(Boolean);
      if (tokens.length < 2) return name;
      const surname = tokens[tokens.length - 1];
      const initials = tokens
        .slice(0, -1)
        .map((t) => `${t[0].toUpperCase()}.`)
        .join(" ");
      return `${surname}, ${initials}`;
    });
    if (formatted.length === 1) authorText = formatted[0];
    else if (formatted.length === 2) authorText = `${formatted[0]}, & ${formatted[1]}`;
    else authorText = `${formatted.slice(0, -1).join(", ")}, & ${formatted[formatted.length - 1]}`;
  }

  const yearMatch = (paper.year || "").match(/\d{4}/);
  const year = yearMatch ? yearMatch[0] : "n.d.";
  const title = (paper.title || paper.filename || "Untitled").trim().replace(/\.$/, "");
  const doi = (paper.doi || "").trim();
  return doi ? `${authorText} (${year}). ${title}. https://doi.org/${doi}` : `${authorText} (${year}). ${title}.`;
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------
export function adminLogin(password: string): Promise<{
  token: string;
  expires_in: number;
  warning?: string | null;
}> {
  return api("/api/admin/login", {
    method: "POST",
    body: JSON.stringify({ password }),
    skipUserAuth: true,
  });
}

export async function downloadAdminLogs(token: string): Promise<void> {
  const response = await rawRequest("/api/admin/logs.csv", { adminToken: token });
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "saringriset_usage_logs.csv";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function adminStats(token: string): Promise<AdminStats> {
  return api("/api/admin/stats", { adminToken: token });
}

export function adminCodes(token: string, limit = 100): Promise<{ codes: AdminCode[]; count: number }> {
  return api(`/api/admin/codes?limit=${limit}`, { adminToken: token });
}

export function adminGenerateCodes(
  token: string,
  payload: { count: number; credits: number; note: string },
): Promise<{ codes: AdminCode[]; count: number; warning: string }> {
  return api("/api/admin/codes", {
    method: "POST",
    adminToken: token,
    body: JSON.stringify(payload),
  });
}

export function formatIDR(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export function whatsappLink(waNumber: string, message: string): string {
  const digits = waNumber.replace(/[^\d]/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
