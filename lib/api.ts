import type {
  AnalyzedFace,
  AttendanceEvent,
  AuditEntry,
  Me,
  MonthLock,
  Role,
  User,
  Dashboard,
  DayView,
  Employee,
  EmployeeDetail,
  EventType,
  KioskFace,
  KioskMode,
  KioskResult,
  LeaveRequest,
  LeaveType,
  RequestStatus,
  RequestType,
  SecurityAlert,
  Settings,
  Timesheet,
} from "./types";

/**
 * Backend Python (FastAPI + OpenCV) — toàn bộ nghiệp vụ & nhận diện chạy ở đây.
 * Mặc định "" = cùng origin: Next.js proxy /api, /snapshots, /alerts, /branding sang backend
 * (xem next.config.ts) nên chỉ cần mở một cổng / một tunnel. Đặt NEXT_PUBLIC_API_URL để gọi thẳng.
 */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

/** Đường dẫn ảnh chụp lúc chấm công → URL tuyệt đối */
export const snapshotUrl = (path: string | null | undefined) => (path ? API_URL + path : null);
/** Logo: /branding/... nằm trên backend, còn lại là file tĩnh trong public/ */
export const logoUrl = (path: string | null | undefined) => (!path ? null : path.startsWith("/branding/") ? API_URL + path : path);

/* ── bus: mọi màn hình tự refresh sau mỗi mutation ─────────── */

const listeners = new Set<() => void>();
export function subscribeData(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function notifyData() {
  for (const fn of listeners) fn();
}

/* ── fetch helper ──────────────────────────────────────────── */

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Được Shell đăng ký để chuyển về trang đăng nhập khi phiên hết hạn */
let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: (() => void) | null) => {
  onUnauthorized = fn;
};

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, { cache: "no-store", credentials: "include", ...init });
  } catch {
    throw new ApiError(`Không kết nối được máy chủ chấm công${API_URL ? ` tại ${API_URL}` : ""}. Hãy chạy: npm run backend`, 0);
  }
  if (!res.ok) {
    let detail = `Lỗi ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: unknown };
      if (typeof body.detail === "string") detail = body.detail;
      else if (Array.isArray(body.detail)) detail = "Dữ liệu gửi lên không hợp lệ";
    } catch {}
    if (res.status === 401 && !path.startsWith("/api/auth/")) onUnauthorized?.();
    throw new ApiError(detail, res.status);
  }
  return res.json() as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const qs = (params: Record<string, string | number | boolean | undefined | null>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") u.set(k, String(v));
  }
  const s = u.toString();
  return s ? `?${s}` : "";
};

async function mutate<T>(p: Promise<T>): Promise<T> {
  const r = await p;
  notifyData();
  return r;
}

/* ── hệ thống ──────────────────────────────────────────────── */

export const fetchHealth = () =>
  req<{ status: string; engine: string; employees: number; threshold: number; antiSpoofAvailable: boolean; company: Settings["company"]; serverTime: number; setupHint: boolean }>(
    "/api/health"
  );

/* ── xác thực & tài khoản ──────────────────────────────────── */

export const login = (username: string, password: string) => req<Me>("/api/auth/login", json("POST", { username, password }));
export const logout = () => req<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
export const fetchMe = () => req<Me>("/api/auth/me");
export const changePassword = (current: string, next: string) => req<{ ok: boolean }>("/api/auth/password", json("POST", { current, new: next }));

export const fetchUsers = () => req<User[]>("/api/users");
export const createUser = (body: { username: string; password: string; name: string; role: Role; employeeId: string | null }) =>
  mutate(req<User>("/api/users", json("POST", body)));
export const updateUser = (id: string, body: Partial<{ name: string; role: Role; employeeId: string | null; active: boolean; password: string }>) =>
  mutate(req<User>(`/api/users/${id}`, json("PATCH", body)));
export const deleteUser = (id: string) => mutate(req(`/api/users/${id}`, { method: "DELETE" }));
export const createEmployeeAccounts = () =>
  mutate(req<{ created: { username: string; name: string; code: string }[]; defaultPassword: string }>("/api/users/bulk-employees", { method: "POST" }));

/* ── chốt công & nhật ký thao tác ──────────────────────────── */

export const fetchLocks = () => req<MonthLock[]>("/api/locks");
export const lockMonth = (month: string, note = "") => mutate(req<MonthLock>("/api/locks", json("POST", { month, note })));
export const unlockMonth = (month: string) => mutate(req(`/api/locks/${month}`, { method: "DELETE" }));
export const fetchAudit = (f: { limit?: number; action?: string; userId?: string; q?: string } = {}) =>
  req<{ total: number; logs: AuditEntry[] }>(`/api/audit${qs(f)}`);

/** Tải bảng công Excel (cookie phiên tự gửi kèm) */
export async function downloadTimesheetXlsx(month: string, department?: string, all = false) {
  const res = await fetch(`${API_URL}/api/export/timesheet.xlsx${qs({ month, department, all })}`, { credentials: "include" });
  if (!res.ok) {
    let detail = `Lỗi ${res.status}`;
    try {
      detail = ((await res.json()) as { detail?: string }).detail ?? detail;
    } catch {}
    throw new ApiError(detail, res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `bang-cong-${month}${department ? "-" + department : ""}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Danh sách vừa chấm công hôm nay cho kiosk (không cần đăng nhập) */
export const fetchKioskRecent = (limit = 8) => req<{ events: AttendanceEvent[] }>(`/api/kiosk/recent${qs({ limit })}`);
export const fetchSettings = () => req<Settings>("/api/settings");
export const saveSettings = (s: Settings) => mutate(req<Settings>("/api/settings", json("PUT", s)));
export async function uploadLogo(file: File) {
  const fd = new FormData();
  fd.append("image", file, file.name);
  return mutate(req<{ logo: string }>("/api/settings/logo", { method: "POST", body: fd }));
}
export const fetchDashboard = () => req<Dashboard>("/api/dashboard");
export const fetchBackup = () => req<unknown>("/api/backup");

/* ── nhân viên ─────────────────────────────────────────────── */

export type Sample = { embedding: number[]; thumb: string | null };

export const fetchEmployees = (all = false) => req<Employee[]>(`/api/employees${qs({ all })}`);
export const fetchNextCode = () => req<{ code: string }>("/api/employees/next-code");
export const fetchEmployeeDetail = (id: string, month?: string) =>
  req<EmployeeDetail>(`/api/employees/${id}${qs({ month })}`);

export type EmployeeInput = {
  code: string;
  name: string;
  department: string;
  position: string;
  shiftId: string | null;
  email: string;
  phone: string;
  samples?: Sample[];
};

export const createEmployee = (body: EmployeeInput) => mutate(req<Employee>("/api/employees", json("POST", body)));
export const updateEmployee = (id: string, body: Partial<Omit<EmployeeInput, "samples">> & { active?: boolean }) =>
  mutate(req<Employee>(`/api/employees/${id}`, json("PATCH", body)));
export const addSamples = (id: string, samples: Sample[]) =>
  mutate(req<Employee>(`/api/employees/${id}/samples`, json("POST", { samples })));
export const resetSamples = (id: string) => mutate(req<Employee>(`/api/employees/${id}/samples`, { method: "DELETE" }));
export const deleteEmployee = (id: string, purge = false) =>
  mutate(req(`/api/employees/${id}${qs({ purge })}`, { method: "DELETE" }));

/* ── nhận diện ─────────────────────────────────────────────── */

/** Dò mặt + trích embedding 128D — dùng khi thu mẫu khuôn mặt */
export async function analyzeImage(image: Blob): Promise<AnalyzedFace[]> {
  const fd = new FormData();
  fd.append("image", image, "frame.jpg");
  const r = await req<{ faces: AnalyzedFace[] }>("/api/analyze", { method: "POST", body: fd });
  return r.faces;
}

/**
 * Kiosk: chất lượng → chống giả mạo → so khớp → (thử thách) → ghi công.
 * commit=false chỉ nhận diện; liveness=true báo kiosk đã vượt thử thách `challenge`.
 */
export async function kioskRecognize(
  image: Blob,
  mode: KioskMode,
  opts: { commit?: boolean; liveness?: boolean; challenge?: string } = {}
) {
  const fd = new FormData();
  fd.append("image", image, "frame.jpg");
  fd.append("mode", mode);
  fd.append("commit", opts.commit ? "1" : "0");
  fd.append("liveness", opts.liveness ? "1" : "0");
  fd.append("challenge", opts.challenge ?? "");
  const r = await req<{ faces: KioskFace[]; result: KioskResult }>("/api/kiosk/recognize", { method: "POST", body: fd });
  if (r.result.kind === "ok") notifyData();
  return r;
}

export async function kioskConfirm(employeeId: string, mode: KioskMode, confidence: number, liveness: number | null = null, challenge: string | null = null) {
  const r = await req<{ result: KioskResult }>("/api/kiosk/confirm", json("POST", { employeeId, mode, confidence, liveness, challenge }));
  if (r.result.kind === "ok") notifyData();
  return r.result;
}

/* ── cảnh báo an ninh ──────────────────────────────────────── */

export const fetchAlerts = (f: { from?: string; to?: string; limit?: number } = {}) =>
  req<{ total: number; alerts: SecurityAlert[] }>(`/api/alerts${qs(f)}`);
export const clearAlerts = () => mutate(req("/api/alerts", { method: "DELETE" }));

/* ── sự kiện ───────────────────────────────────────────────── */

export type EventFilter = {
  from?: string;
  to?: string;
  employeeId?: string;
  type?: EventType | "";
  source?: string;
  limit?: number;
};

export const fetchEvents = (f: EventFilter = {}) =>
  req<{ total: number; events: AttendanceEvent[] }>(`/api/events${qs(f)}`);
export const addManualEvent = (body: { employeeId: string; time: number; type: EventType; note: string }) =>
  mutate(req<AttendanceEvent>("/api/events", json("POST", body)));
export const deleteEvent = (id: string) => mutate(req(`/api/events/${id}`, { method: "DELETE" }));
export const clearEvents = () => mutate(req("/api/events", { method: "DELETE" }));

/* ── bảng công ─────────────────────────────────────────────── */

export const fetchTimesheet = (month: string, department?: string, all = false) =>
  req<Timesheet>(`/api/timesheet${qs({ month, department, all })}`);
export const fetchDayView = (date: string, department?: string) =>
  req<DayView>(`/api/timesheet/day${qs({ date, department })}`);

/* ── đơn từ ────────────────────────────────────────────────── */

export type RequestInput = {
  employeeId: string;
  type: RequestType;
  fromDate?: string;
  toDate?: string;
  leaveType?: LeaveType;
  date?: string;
  checkIn?: string | null;
  checkOut?: string | null;
  reason: string;
};

export const fetchRequests = (status?: RequestStatus | "", employeeId?: string) =>
  req<LeaveRequest[]>(`/api/requests${qs({ status, employeeId })}`);
export const createRequest = (body: RequestInput) => mutate(req<LeaveRequest>("/api/requests", json("POST", body)));
export const decideRequest = (id: string, status: "approved" | "rejected", note = "") =>
  mutate(req<LeaveRequest>(`/api/requests/${id}`, json("PATCH", { status, note })));
export const deleteRequest = (id: string) => mutate(req(`/api/requests/${id}`, { method: "DELETE" }));
