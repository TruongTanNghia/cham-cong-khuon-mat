"use client";

import { useState } from "react";
import { fetchAudit } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { downloadCsv, fmtDateTime } from "@/lib/format";
import type { AuditEntry } from "@/lib/types";
import { Card, EmptyState, ErrorBox, Icon, PageHeader, Pill, Skeleton } from "@/components/ui";

const ACTION: Record<string, { label: string; tone: "good" | "warn" | "bad" | "info" | "brand" | "neutral" }> = {
  login: { label: "Đăng nhập", tone: "info" },
  "login.failed": { label: "Đăng nhập thất bại", tone: "bad" },
  logout: { label: "Đăng xuất", tone: "neutral" },
  "password.change": { label: "Đổi mật khẩu", tone: "info" },
  "employee.create": { label: "Thêm nhân viên", tone: "good" },
  "employee.update": { label: "Sửa nhân viên", tone: "info" },
  "employee.delete": { label: "Xoá nhân viên", tone: "bad" },
  "employee.samples": { label: "Thêm mẫu khuôn mặt", tone: "info" },
  "employee.samples.reset": { label: "Xoá mẫu khuôn mặt", tone: "warn" },
  "event.manual": { label: "Bổ sung chấm công", tone: "warn" },
  "event.delete": { label: "Xoá sự kiện", tone: "bad" },
  "event.clear": { label: "Xoá toàn bộ nhật ký", tone: "bad" },
  "request.create": { label: "Tạo đơn", tone: "info" },
  "request.decide": { label: "Duyệt / từ chối đơn", tone: "brand" },
  "request.delete": { label: "Xoá / rút đơn", tone: "warn" },
  "settings.update": { label: "Sửa cài đặt", tone: "warn" },
  "settings.logo": { label: "Đổi logo", tone: "info" },
  "lock.create": { label: "Chốt công tháng", tone: "brand" },
  "lock.remove": { label: "Mở lại tháng", tone: "bad" },
  "export.timesheet": { label: "Xuất bảng công", tone: "info" },
  "alerts.clear": { label: "Xoá cảnh báo", tone: "warn" },
  "backup.download": { label: "Tải sao lưu", tone: "info" },
  "user.create": { label: "Tạo tài khoản", tone: "good" },
  "user.update": { label: "Sửa tài khoản", tone: "warn" },
  "user.delete": { label: "Xoá tài khoản", tone: "bad" },
  "user.bulk": { label: "Tạo tài khoản hàng loạt", tone: "good" },
};

const GROUPS = [
  { v: "", l: "Tất cả" },
  { v: "login", l: "Đăng nhập" },
  { v: "employee", l: "Nhân viên" },
  { v: "event", l: "Chấm công" },
  { v: "request", l: "Đơn từ" },
  { v: "lock", l: "Chốt công" },
  { v: "settings", l: "Cài đặt" },
  { v: "user", l: "Tài khoản" },
];

function detailText(d: unknown): string {
  if (!d || typeof d !== "object") return "";
  return Object.entries(d as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join(" · ");
}

export default function AuditView() {
  const [action, setAction] = useState("");
  const [q, setQ] = useState("");
  const audit = useApi(() => fetchAudit({ action, q, limit: 500 }), [action, q], 30000);
  const data = audit.data;

  const exportCsv = () =>
    data &&
    downloadCsv(
      "nhat-ky-he-thong.csv",
      ["Thời gian", "Tài khoản", "Họ tên", "Vai trò", "Hành động", "Đối tượng", "Chi tiết"],
      data.logs.map((l) => [fmtDateTime(l.time), l.username, l.name, l.role ?? "", ACTION[l.action]?.label ?? l.action, l.target, detailText(l.detail)])
    );

  return (
    <div>
      <PageHeader
        eyebrow="Quản trị"
        title="Nhật ký hệ thống"
        desc="Ai đã làm gì, khi nào: đăng nhập, thay đổi nhân viên, bổ sung chấm công, duyệt đơn, chốt công, cài đặt. Dùng để đối soát và kiểm toán nội bộ."
        actions={<button onClick={exportCsv} disabled={!data?.logs.length} className="btn"><Icon name="download" size={16} /> Xuất CSV</button>}
      />

      <div className="rise-1 card mb-4 flex flex-wrap items-center gap-2 p-3">
        <div className="flex flex-wrap gap-1">
          {GROUPS.map((g) => (
            <button key={g.v} onClick={() => setAction(g.v)} className={`btn btn-sm ${action === g.v ? "btn-primary" : "btn-ghost"}`}>{g.l}</button>
          ))}
        </div>
        <div className="relative ml-auto min-w-[220px]">
          <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mut" />
          <input className="input pl-9" placeholder="Tìm theo tài khoản, đối tượng…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {audit.error && <div className="mb-4"><ErrorBox>{audit.error}</ErrorBox></div>}

      <Card className="rise-2" title={data ? `${data.total} bản ghi` : "Bản ghi"} sub={data && data.total > data.logs.length ? `hiển thị ${data.logs.length} mới nhất` : undefined} padded={false}>
        {!data ? (
          <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : data.logs.length === 0 ? (
          <EmptyState icon="filter" title="Chưa có bản ghi" />
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="table">
              <thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Đối tượng</th><th>Chi tiết</th></tr></thead>
              <tbody>
                {data.logs.map((l: AuditEntry) => {
                  const a = ACTION[l.action] ?? { label: l.action, tone: "neutral" as const };
                  return (
                    <tr key={l.id}>
                      <td className="num whitespace-nowrap text-ink-2">{fmtDateTime(l.time)}</td>
                      <td>
                        <span className="block font-semibold text-ink">{l.name || l.username}</span>
                        <span className="num block text-[11px] text-mut">@{l.username}{l.role ? ` · ${l.role}` : ""}</span>
                      </td>
                      <td><Pill tone={a.tone}>{a.label}</Pill></td>
                      <td className="text-ink-2">{l.target || "—"}</td>
                      <td className="max-w-[360px] truncate text-xs text-mut" title={detailText(l.detail)}>{detailText(l.detail) || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
