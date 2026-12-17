import type { DayStatus, EventSource, LeaveType, RequestStatus, RequestType } from "./types";

export type Tone = "good" | "warn" | "bad" | "info" | "brand" | "neutral";

export const STATUS: Record<DayStatus, { label: string; short: string; tone: Tone; icon: string }> = {
  on_time: { label: "Đúng giờ", short: "✓", tone: "good", icon: "✓" },
  late: { label: "Đi muộn", short: "M", tone: "warn", icon: "⏰" },
  early: { label: "Về sớm", short: "S", tone: "warn", icon: "↩" },
  late_early: { label: "Muộn & về sớm", short: "MS", tone: "warn", icon: "⏰" },
  working: { label: "Đang làm việc", short: "●", tone: "info", icon: "●" },
  missing_out: { label: "Thiếu giờ ra", short: "?R", tone: "bad", icon: "!" },
  missing_in: { label: "Thiếu giờ vào", short: "?V", tone: "bad", icon: "!" },
  absent: { label: "Vắng", short: "V", tone: "bad", icon: "✕" },
  leave: { label: "Nghỉ có phép", short: "P", tone: "brand", icon: "P" },
  off: { label: "Ngày nghỉ", short: "", tone: "neutral", icon: "" },
  future: { label: "Chưa tới", short: "", tone: "neutral", icon: "" },
};

export const LEAVE_TYPE: Record<LeaveType, string> = {
  annual: "Nghỉ phép năm",
  sick: "Nghỉ ốm",
  unpaid: "Nghỉ không lương",
  remote: "Làm việc từ xa",
  business: "Công tác",
};

export const REQUEST_TYPE: Record<RequestType, { label: string; desc: string }> = {
  leave: { label: "Nghỉ phép", desc: "Xin nghỉ một hoặc nhiều ngày" },
  adjust: { label: "Bổ sung công", desc: "Quên chấm công, bổ sung giờ vào/ra" },
  late_excuse: { label: "Giải trình đi muộn", desc: "Đi muộn có lý do, không tính vi phạm" },
};

export const REQUEST_STATUS: Record<RequestStatus, { label: string; tone: Tone }> = {
  pending: { label: "Chờ duyệt", tone: "warn" },
  approved: { label: "Đã duyệt", tone: "good" },
  rejected: { label: "Từ chối", tone: "bad" },
};

export const SOURCE: Record<EventSource, string> = {
  kiosk: "Kiosk khuôn mặt",
  "kiosk-confirm": "Kiosk (xác nhận tay)",
  manual: "Nhập tay / đơn từ",
};

export const toneClass = (t: Tone) => `pill-${t}`;

/** Màu nền ô bảng công */
export const cellStyle = (s: DayStatus): { bg: string; fg: string } => {
  switch (STATUS[s].tone) {
    case "good":
      return { bg: "var(--good-soft)", fg: "var(--good)" };
    case "warn":
      return { bg: "var(--warn-soft)", fg: "color-mix(in srgb, var(--warn) 85%, var(--ink))" };
    case "bad":
      return { bg: "var(--bad-soft)", fg: "var(--bad)" };
    case "info":
      return { bg: "var(--info-soft)", fg: "var(--info)" };
    case "brand":
      return { bg: "var(--brand-soft)", fg: "var(--brand)" };
    default:
      return { bg: "transparent", fg: "var(--mut)" };
  }
};
