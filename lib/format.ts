/* ── Thời gian ─────────────────────────────────────────────── */

const pad = (n: number) => String(n).padStart(2, "0");

export const WEEKDAY_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
export const WEEKDAY_LONG = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"];

/** 08:05 */
export const fmtClock = (t: number | Date | null | undefined, seconds = false) => {
  if (t === null || t === undefined) return "—";
  const d = typeof t === "number" ? new Date(t) : t;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}${seconds ? ":" + pad(d.getSeconds()) : ""}`;
};

/** 08/11/2026 */
export const fmtDate = (t: number | Date | string | null | undefined) => {
  if (t === null || t === undefined) return "—";
  const d = typeof t === "string" ? parseISODate(t) : typeof t === "number" ? new Date(t) : t;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

/** 08/11 */
export const fmtDayMonth = (t: number | Date | string) => {
  const d = typeof t === "string" ? parseISODate(t) : typeof t === "number" ? new Date(t) : t;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
};

/** 08/11/2026 08:05 */
export const fmtDateTime = (t: number | null | undefined) => (t ? `${fmtDate(t)} ${fmtClock(t)}` : "—");

/** Thứ Bảy, 08/11/2026 */
export const fmtLongDate = (t: number | Date | string) => {
  const d = typeof t === "string" ? parseISODate(t) : typeof t === "number" ? new Date(t) : t;
  return `${WEEKDAY_LONG[(d.getDay() + 6) % 7]}, ${fmtDate(d)}`;
};

/** "2026-11-08" (theo giờ địa phương) */
export const toISODate = (d: Date = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** "2026-11" */
export const toISOMonth = (d: Date = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

export const parseISODate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

/** "Tháng 11/2026" */
export const fmtMonthLabel = (ym: string) => {
  const [y, m] = ym.split("-");
  return `Tháng ${Number(m)}/${y}`;
};

export const shiftMonth = (ym: string, delta: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return toISOMonth(d);
};

export const shiftDate = (iso: string, delta: number) => {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + delta);
  return toISODate(d);
};

/** 95 → "1g 35p" */
export const fmtMinutes = (mins: number | null | undefined) => {
  if (!mins || mins <= 0) return "0p";
  const m = Math.round(mins);
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}p`;
  if (r === 0) return `${h}g`;
  return `${h}g ${r}p`;
};

/** 125 → "2.1h" */
export const fmtHours = (mins: number) => `${(mins / 60).toFixed(1).replace(/\.0$/, "")}h`;

/** "vừa xong", "3 phút trước", "2 giờ trước"… */
export const fmtRelative = (t: number, now = Date.now()) => {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "vừa xong";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} giờ trước`;
  const d = Math.round(h / 24);
  return `${d} ngày trước`;
};

export const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Chữ cái đầu để làm avatar: "Nguyễn Văn An" → "NA" */
export const initials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

/* ── CSV ───────────────────────────────────────────────────── */

const esc = (v: string | number | null | undefined) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

/** Tải CSV có BOM (Excel đọc đúng tiếng Việt) */
export function downloadCsv(filename: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const lines = [header.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))];
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  triggerDownload(blob, filename);
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  triggerDownload(blob, filename);
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
