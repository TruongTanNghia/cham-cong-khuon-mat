"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteEmployee, fetchEmployeeDetail, resetSamples, snapshotUrl, updateEmployee } from "@/lib/api";
import { useApi, useSettings } from "@/lib/hooks";
import { fmtClock, fmtDate, fmtDateTime, fmtMinutes, fmtMonthLabel, parseISODate, shiftMonth, toISOMonth, WEEKDAY_SHORT } from "@/lib/format";
import { cellStyle, LEAVE_TYPE, REQUEST_STATUS, REQUEST_TYPE, SOURCE, STATUS } from "@/lib/status";
import type { DailyRecord } from "@/lib/types";
import { Avatar, Card, ConfirmButton, EmptyState, ErrorBox, Icon, Pill, Skeleton, StatusPill, useToast } from "@/components/ui";
import EmployeeForm from "./EmployeeForm";
import FaceModal from "./FaceModal";
import { useAuth } from "@/components/auth/AuthProvider";

export default function EmployeeDetailView({ id, self = false, actions }: { id: string; self?: boolean; actions?: React.ReactNode }) {
  const router = useRouter();
  const toast = useToast();
  const settings = useSettings();
  const [month, setMonth] = useState(toISOMonth());
  const detail = useApi(() => fetchEmployeeDetail(id, month), [id, month]);
  const [editing, setEditing] = useState(false);
  const [face, setFace] = useState(false);
  const [hover, setHover] = useState<DailyRecord | null>(null);
  const { canManage } = useAuth();

  const d = detail.data;
  const emp = d?.employee;
  const shift = settings.data?.shifts.find((s) => s.id === emp?.shiftId);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.push("ok", ok);
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : String(e));
    }
  };

  if (detail.error) {
    return (
      <div>
        <Link href="/nhan-vien" className="btn btn-ghost btn-sm mb-4"><Icon name="chevron-left" size={16} /> Danh sách nhân viên</Link>
        <ErrorBox>{detail.error}</ErrorBox>
      </div>
    );
  }

  // lưới lịch tháng: pad đầu tháng cho đúng thứ
  const first = d ? parseISODate(d.records[0]?.date ?? `${month}-01`) : null;
  const padStart = first ? (first.getDay() + 6) % 7 : 0;

  return (
    <div>
      {self ? (
        <div className="rise mb-3 eyebrow">Cổng nhân viên · Bảng công cá nhân</div>
      ) : (
        <Link href="/nhan-vien" className="rise mb-3 inline-flex items-center gap-1 text-[13px] font-medium text-mut hover:text-ink">
          <Icon name="chevron-left" size={16} /> Danh sách nhân viên
        </Link>
      )}

      {/* hồ sơ */}
      <div className="rise card mb-5 p-5">
        {!emp ? (
          <div className="flex gap-4"><Skeleton className="h-20 w-20 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-4 w-1/2" /></div></div>
        ) : (
          <div className="flex flex-wrap items-start gap-5">
            <Avatar name={emp.name} src={emp.thumb} size={84} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-[26px] font-bold leading-tight text-ink">{emp.name}</h1>
                {emp.active ? <Pill tone="brand" dot>Đang làm việc</Pill> : <Pill tone="neutral" dot>Đã nghỉ việc</Pill>}
                {emp.sampleCount === 0 && <Pill tone="warn">Chưa đăng ký khuôn mặt</Pill>}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-2">
                <span><span className="text-mut">Mã</span> <b className="num">{emp.code}</b></span>
                <span><span className="text-mut">Phòng ban</span> <b>{emp.department || "—"}</b></span>
                <span><span className="text-mut">Chức vụ</span> <b>{emp.position || "—"}</b></span>
                <span><span className="text-mut">Ca</span> <b>{shift ? `${shift.name} (${shift.start}–${shift.end})` : "—"}</b></span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-2">
                <span><span className="text-mut">Email</span> {emp.email || "—"}</span>
                <span><span className="text-mut">Điện thoại</span> <span className="num">{emp.phone || "—"}</span></span>
                <span><span className="text-mut">Khuôn mặt</span> <b className="num">{emp.sampleCount}</b> mẫu</span>
                <span><span className="text-mut">Tạo</span> {fmtDate(emp.createdAt)}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {actions}
              {!self && canManage && (
                <>
                  <button onClick={() => setFace(true)} className="btn"><Icon name="camera" size={16} /> Thêm mẫu mặt</button>
                  <button onClick={() => setEditing(true)} className="btn"><Icon name="edit" size={16} /> Sửa</button>
                  <button
                    onClick={() => void run(() => updateEmployee(emp.id, { active: !emp.active }), emp.active ? "Đã chuyển sang nghỉ việc" : "Đã kích hoạt lại")}
                    className="btn"
                  >
                    <Icon name={emp.active ? "logout" : "login"} size={16} /> {emp.active ? "Nghỉ việc" : "Kích hoạt"}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          {/* bảng công tháng */}
          <Card
            className="rise-1"
            title="Bảng công cá nhân"
            sub={d ? `${d.summary.workDaysInMonth} ngày làm việc trong tháng` : undefined}
            actions={
              <div className="flex items-center gap-1">
                <button onClick={() => setMonth((m) => shiftMonth(m, -1))} className="btn btn-ghost btn-icon btn-sm"><Icon name="chevron-left" size={16} /></button>
                <span className="num min-w-[110px] text-center text-[13px] font-semibold">{fmtMonthLabel(month)}</span>
                <button onClick={() => setMonth((m) => shiftMonth(m, 1))} className="btn btn-ghost btn-icon btn-sm"><Icon name="chevron-right" size={16} /></button>
              </div>
            }
          >
            {!d ? (
              <Skeleton className="h-56" />
            ) : (
              <>
                <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Mini label="Công" value={d.summary.workUnits} tone="brand" />
                  <Mini label="Đi muộn" value={d.summary.lateCount} sub={fmtMinutes(d.summary.lateMinutes)} tone={d.summary.lateCount ? "warn" : undefined} />
                  <Mini label="Vắng" value={d.summary.absentDays} tone={d.summary.absentDays ? "bad" : undefined} />
                  <Mini label="Nghỉ phép" value={d.summary.leaveDays} />
                  <Mini label="Về sớm" value={d.summary.earlyCount} sub={fmtMinutes(d.summary.earlyMinutes)} />
                  <Mini label="Thiếu giờ" value={d.summary.missingCount} tone={d.summary.missingCount ? "bad" : undefined} />
                  <Mini label="Giờ làm" value={fmtMinutes(d.summary.workedMinutes)} />
                  <Mini label="Tăng ca" value={fmtMinutes(d.summary.overtimeMinutes)} />
                </div>

                <div className="grid grid-cols-7 gap-1.5">
                  {WEEKDAY_SHORT.map((w) => (
                    <div key={w} className="eyebrow pb-1 text-center">{w}</div>
                  ))}
                  {Array.from({ length: padStart }).map((_, i) => <div key={`p${i}`} />)}
                  {d.records.map((r) => {
                    const st = cellStyle(r.status);
                    const day = Number(r.date.slice(-2));
                    return (
                      <div
                        key={r.date}
                        onMouseEnter={() => setHover(r)}
                        onMouseLeave={() => setHover(null)}
                        className="relative flex aspect-square flex-col justify-between rounded-lg border border-line p-1.5 text-left"
                        style={{ background: st.bg }}
                      >
                        <span className="num text-[11px] font-semibold text-mut">{day}</span>
                        <span className="num text-[11px] font-bold" style={{ color: st.fg }}>
                          {r.status === "working" ? fmtClock(r.checkIn) : r.checkIn ? fmtClock(r.checkIn) : STATUS[r.status].short}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 min-h-[40px] rounded-lg bg-surface-2 px-3 py-2 text-[12.5px] text-ink-2">
                  {hover ? (
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <b className="text-ink">{fmtDate(hover.date)}</b>
                      <StatusPill status={hover.status} excused={hover.excused} />
                      {hover.checkIn && <span>Vào <b className="num">{fmtClock(hover.checkIn)}</b></span>}
                      {hover.checkOut && <span>Ra <b className="num">{fmtClock(hover.checkOut)}</b></span>}
                      {hover.lateMinutes > 0 && <span>Muộn {fmtMinutes(hover.lateMinutes)}</span>}
                      {hover.earlyMinutes > 0 && <span>Sớm {fmtMinutes(hover.earlyMinutes)}</span>}
                      {hover.workedMinutes > 0 && <span>Làm {fmtMinutes(hover.workedMinutes)}</span>}
                      {hover.leaveType && <span>{LEAVE_TYPE[hover.leaveType]}</span>}
                      {hover.holiday && <span>{hover.holiday}</span>}
                    </span>
                  ) : (
                    <span className="text-mut">Di chuột lên một ngày để xem chi tiết.</span>
                  )}
                </div>
              </>
            )}
          </Card>

          {/* sự kiện gần đây */}
          <Card className="rise-2" title="Sự kiện chấm công gần đây" padded={false}>
            {!d ? (
              <Skeleton className="m-4 h-32" />
            ) : d.recentEvents.length === 0 ? (
              <EmptyState icon="clock" title="Chưa có sự kiện chấm công" />
            ) : (
              <table className="table">
                <thead><tr><th>Thời gian</th><th>Loại</th><th>Nguồn</th><th>Tin cậy</th><th>Ghi chú</th></tr></thead>
                <tbody>
                  {d.recentEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="num">{fmtDateTime(ev.time)}</td>
                      <td>{ev.type === "in" ? <Pill tone="good">↓ Vào</Pill> : <Pill tone="info">↑ Ra</Pill>}</td>
                      <td className="text-ink-2">
                        <span className="flex items-center gap-2">
                          {ev.snapshot && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={snapshotUrl(ev.snapshot)!} alt="" className="h-7 w-7 rounded-md object-cover" />
                          )}
                          {SOURCE[ev.source]}
                        </span>
                      </td>
                      <td className="num text-ink-2">{ev.confidence ? `${Math.round(ev.confidence * 100)}%` : "—"}</td>
                      <td className="text-mut">{ev.note || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="rise-2" title="Đơn từ" sub="Nghỉ phép, bổ sung công, giải trình" padded={false}
            actions={<Link href="/don-tu" className="btn btn-ghost btn-sm">{self ? "Đơn từ của tôi" : "Xem tất cả"}</Link>}>
            {!d ? (
              <Skeleton className="m-4 h-24" />
            ) : d.requests.length === 0 ? (
              <EmptyState icon="inbox" title="Chưa có đơn nào" />
            ) : (
              <ul className="divide-y divide-line">
                {d.requests.slice(0, 8).map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-ink">{REQUEST_TYPE[r.type].label}</div>
                      <div className="text-xs text-mut">
                        {r.type === "leave" ? `${fmtDate(r.fromDate!)} → ${fmtDate(r.toDate!)} · ${LEAVE_TYPE[r.leaveType!]}` : fmtDate(r.date!)}
                      </div>
                    </div>
                    <Pill tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Pill>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {!self && canManage && <Card className="rise-3" title="Vùng nguy hiểm" sub="Các thao tác không thể hoàn tác">
            <div className="space-y-2">
              <ConfirmButton
                className="btn w-full"
                disabled={!emp || emp.sampleCount === 0}
                onConfirm={() => emp && void run(() => resetSamples(emp.id), "Đã xoá toàn bộ mẫu khuôn mặt")}
              >
                <Icon name="refresh" size={16} /> Xoá mẫu khuôn mặt, đăng ký lại
              </ConfirmButton>
              <ConfirmButton
                className="btn btn-danger w-full"
                disabled={!emp}
                confirmLabel="Bấm lần nữa — xoá vĩnh viễn"
                onConfirm={() =>
                  emp &&
                  void run(async () => {
                    await deleteEmployee(emp.id, true);
                    router.push("/nhan-vien");
                  }, `Đã xoá ${emp.name} cùng toàn bộ lịch sử`)
                }
              >
                <Icon name="trash" size={16} /> Xoá nhân viên & lịch sử chấm công
              </ConfirmButton>
              <p className="text-xs text-mut">Nhân viên nghỉ việc nên dùng “Nghỉ việc” để giữ lịch sử bảng công cho kế toán.</p>
            </div>
          </Card>}
        </div>
      </div>

      {emp && canManage && <EmployeeForm open={editing} employee={emp} onClose={() => setEditing(false)} />}
      {canManage && <FaceModal employee={face && emp ? emp : null} onClose={() => setFace(false)} />}
    </div>
  );
}

function Mini({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: string; tone?: "brand" | "warn" | "bad" }) {
  return (
    <div className="inset px-3 py-2.5">
      <div className="text-[11px] font-medium text-mut">{label}</div>
      <div className="num text-[20px] font-bold leading-tight" style={{ color: tone ? `var(--${tone})` : "var(--ink)" }}>{value}</div>
      {sub && <div className="text-[11px] text-mut">{sub}</div>}
    </div>
  );
}
