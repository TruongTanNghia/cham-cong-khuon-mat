/* ── Nhân viên ──────────────────────────────────────────────── */

export type Employee = {
  id: string;
  code: string;
  name: string;
  department: string;
  position: string;
  shiftId: string | null;
  email: string;
  phone: string;
  active: boolean;
  /** Số mẫu khuôn mặt đã lưu */
  sampleCount: number;
  thumb: string | null;
  createdAt: number;
  updatedAt: number;
};

export type EmployeeBrief = Pick<Employee, "id" | "code" | "name" | "department" | "thumb">;

/* ── Cài đặt ────────────────────────────────────────────────── */

export type Shift = {
  id: string;
  name: string;
  start: string; // "HH:MM"
  end: string;
  graceLateMin: number;
  earlyLeaveGraceMin: number;
  breakMin: number;
  overtimeAfterMin: number;
};

export type Holiday = { date: string; name: string };

export type Company = {
  name: string;
  shortName: string;
  legalName?: string;
  intlName?: string;
  taxCode?: string;
  address?: string;
  representative?: string;
  phone?: string;
  email?: string;
  website?: string;
  foundedDate?: string;
  industry?: string;
  businessType?: string;
  taxOffice?: string;
  logo?: string | null;
};

/* ── Tài khoản & phân quyền ─────────────────────────────────── */

export type Role = "admin" | "hr" | "manager" | "employee";

export type User = {
  id: string;
  username: string;
  name: string;
  role: Role;
  roleLabel: string;
  employeeId: string | null;
  active: boolean;
  mustChangePassword: boolean;
  createdAt: number | null;
  lastLoginAt: number | null;
  employee?: EmployeeBrief | null;
};

export type Me = { user: User; employee: EmployeeBrief | null; department: string | null };

export type AuditEntry = {
  id: string;
  time: number;
  userId: string | null;
  username: string;
  name: string;
  role: Role | null;
  action: string;
  target: string;
  detail: unknown;
};

export type MonthLock = { month: string; lockedAt: number; lockedBy: string; lockedByName: string; note: string };

export type Settings = {
  company: Company;
  /** 0 = Thứ Hai … 6 = Chủ nhật */
  workDays: number[];
  holidays: Holiday[];
  departments: string[];
  shifts: Shift[];
  defaultShiftId: string;
  kiosk: {
    cooldownSec: number;
    confirmBelow: number;
    minGapMin: number;
    snapshot: boolean;
    /** Chống giả mạo thụ động (MiniFASNet) */
    antiSpoof: boolean;
    antiSpoofThreshold: number;
    /** Xác thực chủ động tại kiosk */
    liveness: LivenessMode;
    /** Mặt phải rộng tối thiểu bằng tỉ lệ này của khung hình */
    minFaceRatio: number;
  };
};

export type LivenessMode = "off" | "blink" | "challenge";
export type ChallengeKind = "blink" | "turn_left" | "turn_right";

/* ── Sự kiện chấm công ──────────────────────────────────────── */

export type EventType = "in" | "out";
export type EventSource = "kiosk" | "kiosk-confirm" | "manual";

export type AttendanceEvent = {
  id: string;
  employeeId: string;
  time: number;
  type: EventType;
  confidence: number;
  source: EventSource;
  note: string;
  snapshot: string | null;
  /** Xác suất mặt thật 0..1 (null nếu tắt chống giả mạo / nhập tay) */
  liveness?: number | null;
  /** Thử thách đã vượt: blink | turn_left | turn_right */
  challenge?: string | null;
  employee?: EmployeeBrief | null;
};

export type SecurityAlert = {
  id: string;
  time: number;
  kind: "spoof";
  attack: "print" | "replay";
  liveness: number;
  employeeId: string | null;
  confidence: number;
  snapshot: string | null;
  employee?: EmployeeBrief | null;
};

/* ── Bảng công ──────────────────────────────────────────────── */

export type DayStatus =
  | "on_time"
  | "late"
  | "early"
  | "late_early"
  | "working"
  | "missing_out"
  | "missing_in"
  | "absent"
  | "leave"
  | "off"
  | "future";

export type LeaveType = "annual" | "sick" | "unpaid" | "remote" | "business";

export type DailyRecord = {
  date: string;
  employeeId: string;
  shiftId: string;
  checkIn: number | null;
  checkOut: number | null;
  checkInId: string | null;
  checkOutId: string | null;
  lateMinutes: number;
  earlyMinutes: number;
  workedMinutes: number;
  overtimeMinutes: number;
  workUnit: number;
  status: DayStatus;
  excused: boolean;
  leaveType: LeaveType | null;
  holiday: string | null;
  events: number;
};

export type Summary = {
  workUnits: number;
  presentDays: number;
  onTimeDays: number;
  lateCount: number;
  lateMinutes: number;
  earlyCount: number;
  earlyMinutes: number;
  missingCount: number;
  absentDays: number;
  leaveDays: number;
  workedMinutes: number;
  overtimeMinutes: number;
  workDaysInMonth: number;
};

export type TimesheetDay = {
  date: string;
  day: number;
  weekday: number;
  isWorkDay: boolean;
  holiday: string | null;
  isToday: boolean;
};

export type Timesheet = {
  month: string;
  days: TimesheetDay[];
  rows: { employee: Employee; records: DailyRecord[]; summary: Summary }[];
  shifts: Shift[];
  locked: boolean;
  lock: MonthLock | null;
};

export type DayView = {
  date: string;
  isWorkDay: boolean;
  holiday: string | null;
  rows: { employee: Employee; record: DailyRecord }[];
};

export type EmployeeDetail = {
  employee: Employee;
  month: string;
  records: DailyRecord[];
  summary: Summary;
  recentEvents: AttendanceEvent[];
  requests: LeaveRequest[];
};

/* ── Tổng quan ──────────────────────────────────────────────── */

export type Dashboard = {
  date: string;
  serverTime: number;
  isWorkDay: boolean;
  holiday: string | null;
  totals: {
    employees: number;
    present: number;
    onTime: number;
    late: number;
    working: number;
    checkedOut: number;
    absent: number;
    notYet: number;
    leave: number;
    early: number;
  };
  byDepartment: { name: string; total: number; present: number; late: number; absent: number; leave: number }[];
  trend: { date: string; weekday: number; present: number; late: number; absent: number; leave: number; onTime: number }[];
  recent: AttendanceEvent[];
  today: { employee: EmployeeBrief; record: DailyRecord }[];
  pendingRequests: number;
  spoofAlertsToday: number;
  company: Settings["company"];
};

/* ── Đơn từ ─────────────────────────────────────────────────── */

export type RequestType = "leave" | "adjust" | "late_excuse";
export type RequestStatus = "pending" | "approved" | "rejected";

export type LeaveRequest = {
  id: string;
  employeeId: string;
  type: RequestType;
  reason: string;
  status: RequestStatus;
  createdAt: number;
  decidedAt: number | null;
  decisionNote: string;
  createdByName?: string;
  decidedByName?: string | null;
  fromDate?: string;
  toDate?: string;
  leaveType?: LeaveType;
  date?: string;
  checkIn?: string | null;
  checkOut?: string | null;
  employee?: EmployeeBrief | null;
};

/* ── Kiosk ──────────────────────────────────────────────────── */

export type KioskMode = "auto" | "in" | "out";

export type KioskFace = {
  x: number;
  y: number;
  w: number;
  h: number;
  employee: EmployeeBrief | null;
  confidence: number;
  inactive: boolean;
};

export type KioskResult =
  | { kind: "none" }
  | { kind: "quality"; reason: "small" | "dark" | "blur"; message: string }
  | { kind: "spoof"; score: number; attack: "print" | "replay"; employee: EmployeeBrief | null; message: string }
  | { kind: "unknown"; message?: string }
  | { kind: "inactive"; employee: EmployeeBrief; message: string }
  | { kind: "confirm"; employee: EmployeeBrief; confidence: number; mode: KioskMode; liveness: number | null; challenge: string | null }
  | { kind: "match"; employee: EmployeeBrief; confidence: number; liveness: number | null; needChallenge: boolean }
  | { kind: "cooldown" | "too_soon" | "already" | "done"; employee: EmployeeBrief; lastEvent: AttendanceEvent; message: string }
  | { kind: "locked"; employee: EmployeeBrief; message: string }
  | {
      kind: "ok";
      action: EventType;
      employee: EmployeeBrief;
      event: AttendanceEvent;
      record: DailyRecord;
      shift: Shift;
      greeting: string;
      warning: string | null;
    };

/** Kết quả /api/analyze — dùng khi đăng ký mẫu */
export type AnalyzedFace = { x: number; y: number; w: number; h: number; embedding: number[] };
