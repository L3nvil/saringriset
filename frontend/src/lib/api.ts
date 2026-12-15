export const ROLES = [
  { key: "BACKGROUND", label: "Latar Belakang", short: "Latar", hint: "Konteks, masalah, celah penelitian" },
  { key: "OBJECTIVE", label: "Tujuan", short: "Tujuan", hint: "Aim, purpose, pertanyaan penelitian" },
  { key: "METHODS", label: "Metode", short: "Metode", hint: "Desain, sampel, instrumen, analisis" },
  { key: "RESULTS", label: "Hasil", short: "Hasil", hint: "Temuan, angka, uji statistik" },
  { key: "CONCLUSIONS", label: "Kesimpulan & Gap", short: "Kesimpulan", hint: "Implikasi, saran, keterbatasan" },
] as const;

export type RoleKey = (typeof ROLES)[number]["key"];

export interface MatrixCell {
  text: string;
  page: number;
  confidence: number;
  sentence_index?: number;
}

export interface MatrixPaper {
  filename: string;
  title?: string;
  authors?: string;
  year?: string;
  doi?: string;
  page_count: number;
  language: string;
  language_label?: string;
  language_confidence?: number;
  source_sha256?: string;
  page_hashes?: string[];
  sentence_count?: number;
  warnings?: string[];
  engine?: string;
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
  paywall_detail?: { balance: Balance; pack: Pack; message: string };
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
  wa_number: string;
  qris_image_url: string;
  pack_price_idr: number;
  pack_credits: number;
  free_pdf_limit: number;
  max_pdf_mb: number;
  max_batch_files: number;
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

export const ADMIN_TOKEN_KEY = "saringriset.admin.token";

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
    return new ApiError(obj.message || "Permintaan gagal.", response.status, obj.code || "API_ERROR", payload);
  }
  if (typeof detail === "string") {
    return new ApiError(detail, response.status, "API_ERROR", payload);
  }
  return new ApiError(`Permintaan gagal (HTTP ${response.status}).`, response.status, "API_ERROR", payload);
}

function headersFor(options: RequestOptions): Headers {
  const headers = new Headers(options.headers);
  headers.set("X-Session-ID", getSessionId());
  if (options.adminToken) headers.set("Authorization", `Bearer ${options.adminToken}`);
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

export function getPublicConfig(): Promise<PublicConfig> {
  return api<PublicConfig>("/api/config");
}

export function getCredits(): Promise<CreditsResponse> {
  return api<CreditsResponse>("/api/credits");
}

export function analyzePdfs(files: File[], consent: boolean): Promise<AnalyzeResponse> {
  const form = new FormData();
  files.forEach((file) => form.append("files", file, file.name));
  const value = consent ? "true" : "false";
  form.append("consent", value);
  form.append("consent_accepted", value);
  return api<AnalyzeResponse>("/api/analyze", {
    method: "POST",
    body: form,
    headers: { "X-Consent-Version": "UU-PDP-27-2022-v1" },
  });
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

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8?.[1]) return decodeURIComponent(utf8[1]);
  const simple = /filename="?([^";]+)"?/i.exec(header);
  return simple?.[1] || fallback;
}

export async function exportMatrix(
  format: "xlsx" | "docx",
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
    return new Intl.DateTimeFormat("id-ID", {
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
