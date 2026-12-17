"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { downloadTimesheetXlsx, fetchDayView, fetchTimesheet, lockMonth, unlockMonth } from "@/lib/api";
import { useAuth } from "@/components/auth/AuthProvider";
import { useApi, useSettings } from "@/lib/hooks";
import { downloadCsv, fmtClock, fmtDate, fmtLongDate, fmtMinutes, fmtMonthLabel, shiftDate, shiftMonth, toISODate, toISOMonth, WEEKDAY_SHORT } from "@/lib/format";
import { cellStyle, LEAVE_TYPE, STATUS } from "@/lib/status";
import type { DailyRecord, Employee } from "@/lib/types";
import { Avatar, Card, ConfirmButton, EmptyState, ErrorBox, Icon, PageHeader, Pill, Segmented, Skeleton, StatusPill, useToast } from "@/components/ui";
import ManualEventModal from "@/components/events/ManualEventModal";

type View = "month" | "day";

export default function TimesheetView() {
  const settings = useSettings();
  const { role, me } = useAuth();
  const [view, setView] = useState<View>("month");
  const [month, setMonth] = useState(toISOMonth());
  const [date, setDate] = useState(toISODate());
  const [dept, setDept] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);

  return (
    <div>
      <PageHeader
        eyebrow="Báo cáo"
        title="Bảng công"
        desc={role === "manager" ? `Bảng công phòng ${me?.department ?? ""}. Bấm vào tên để xem hồ sơ chi tiết.` : "Tổng hợp công theo tháng từ sự kiện chấm công, ca làm việc và đơn từ đã duyệt. Chốt công cuối tháng để khoá dữ liệu và chuyển kế toán."}
        actions={
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: "month", label: "Lưới tháng" },
              { value: "day", label: "Theo ngày" },
            ]}
          />
        }
      />

      <div className="rise-1 card mb-4 flex flex-wrap items-center gap-2 p-3">
        {view === "month" ? (
          <div className="flex items-center gap-1">
            <button onClick={() => setMonth((m) => shiftMonth(m, -1))} className="btn btn-icon" aria-label="Tháng trước"><Icon name="chevron-left" size={16} /></button>
            <input type="month" className="input w-[160px] text-center font-semibold" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
            <button onClick={() => setMonth((m) => shiftMonth(m, 1))} className="btn btn-icon" aria-label="Tháng sau"><Icon name="chevron-right" size={16} /></button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <button onClick={() => setDate((d) => shiftDate(d, -1))} className="btn btn-icon" aria-label="Hôm trước"><Icon name="chevron-left" size={16} /></button>
            <input type="date" className="input w-[160px] text-center font-semibold" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            <button onClick={() => setDate((d) => shiftDate(d, 1))} className="btn btn-icon" aria-label="Hôm sau"><Icon name="chevron-right" size={16} /></button>
            <button onClick={() => setDate(toISODate())} className="btn btn-ghost btn-sm">Hôm nay</button>
          </div>
        )}
        {role !== "manager" && (
          <select className="select w-auto min-w-[180px]" value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">Tất cả phòng ban</option>
            {(settings.data?.departments ?? []).map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        )}
        {view === "month" && (
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-2">
            <input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} className="accent-[var(--brand)]" />
            Gồm người đã nghỉ
          </label>
        )}
        <Legend />
      </div>

      {view === "month" ? <MonthGrid month={month} dept={dept} includeInactive={includeInactive} /> : <DayTable date={date} dept={dept} />}
    </div>
  );
}

function Legend() {
  const items: (keyof typeof STATUS)[] = ["on_time", "late", "early", "working", "missing_out", "absent", "leave"];
  return (
    <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-ink-2">
      {items.map((k) => {
        const c = cellStyle(k);
        return (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="num grid h-4 min-w-4 place-items-center rounded px-1 text-[10px] font-bold" style={{ background: c.bg, color: c.fg }}>{STATUS[k].short}</span>
            {STATUS[k].label}
          </span>
        );
      })}
    </div>
  );
}

/* ── lưới tháng ────────────────────────────────────────────── */

function MonthGrid({ month, dept, includeInactive }: { month: string; dept: string; includeInactive: boolean }) {
  const ts = useApi(() => fetchTimesheet(month, dept || undefined, includeInactive), [month, dept, includeInactive]);
  const [hover, setHover] = useState<{ e: Employee; r: DailyRecord } | null>(null);
  const [xlsxBusy, setXlsxBusy] = useState(false);
  const { role, canManage } = useAuth();
  const toast = useToast();
  const data = ts.data;

  const exportXlsx = async () => {
    setXlsxBusy(true);
    try {
      await downloadTimesheetXlsx(month, dept || undefined, includeInactive);
      toast.push("ok", "Đã tải bảng công Excel");
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : String(e));
    } finally {
      setXlsxBusy(false);
    }
  };

  const doLock = async () => {
    try {
      await lockMonth(month);
      toast.push("ok", `Đã chốt công ${fmtMonthLabel(month).toLowerCase()}. Dữ liệu tháng này không thể sửa nữa.`);
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : String(e));
    }
  };
  const doUnlock = async () => {
    try {
      await unlockMonth(month);
      toast.push("ok", `Đã mở lại ${fmtMonthLabel(month).toLowerCase()}`);
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : String(e));
    }
  };

  const totals = useMemo(() => {
    if (!data) return null;
    return data.rows.reduce(
      (a, r) => ({
        workUnits: a.workUnits + r.summary.workUnits,
        late: a.late + r.summary.lateCount,
        absent: a.absent + r.summary.absentDays,
        leave: a.leave + r.summary.leaveDays,
      }),
      { workUnits: 0, late: 0, absent: 0, leave: 0 }
    );
  }, [data]);

  const exportDetail = () => {
    if (!data) return;
    const rows: (string | number | null)[][] = [];
    for (const { employee: e, records } of data.rows) {
      for (const r of records) {
        if (r.status === "off" || r.status === "future") continue;
        rows.push([
          e.code, e.name, e.department, fmtDate(r.date), STATUS[r.status].label + (r.excused ? " (có phép)" : ""),
          r.checkIn ? fmtClock(r.checkIn) : "", r.checkOut ? fmtClock(r.checkOut) : "",
          r.lateMinutes, r.earlyMinutes, r.workedMinutes, r.overtimeMinutes, r.workUnit, r.leaveType ? LEAVE_TYPE[r.leaveType] : "",
        ]);
      }
    }
    downloadCsv(`chi-tiet-cong-${data.month}.csv`, ["Mã NV", "Họ tên", "Phòng ban", "Ngày", "Trạng thái", "Giờ vào", "Giờ ra", "Phút muộn", "Phút về sớm", "Phút làm", "Phút tăng ca", "Công", "Loại nghỉ"], rows);
  };

  if (ts.error) return <ErrorBox>{ts.error}</ErrorBox>;

  return (
    <Card
      className="rise-2"
      title={
        <span className="flex items-center gap-2">
          {fmtMonthLabel(month)}
          {data?.locked ? <Pill tone="good">✓ Đã chốt công</Pill> : data ? <Pill tone="warn">Chưa chốt</Pill> : null}
        </span>
      }
      sub={
        data
          ? data.locked && data.lock
            ? `Chốt bởi ${data.lock.lockedByName} lúc ${fmtDate(data.lock.lockedAt)} · ${data.rows.length} nhân viên`
            : `${data.rows.length} nhân viên · ${data.days.filter((d) => d.isWorkDay).length} ngày làm việc`
          : undefined
      }
      padded={false}
      actions={
        <>
          <button onClick={exportDetail} disabled={!data} className="btn btn-sm"><Icon name="download" size={15} /> CSV</button>
          <button onClick={() => void exportXlsx()} disabled={!data || xlsxBusy} className="btn btn-sm btn-primary"><Icon name="download" size={15} /> {xlsxBusy ? "Đang xuất…" : "Xuất Excel"}</button>
          {canManage && data && !data.locked && month <= toISOMonth() && (
            <ConfirmButton className="btn btn-sm" confirmLabel="Bấm lần nữa để chốt" onConfirm={() => void doLock()}>
              <Icon name="check" size={15} /> Chốt công
            </ConfirmButton>
          )}
          {role === "admin" && data?.locked && (
            <ConfirmButton className="btn btn-sm btn-ghost text-bad" confirmLabel="Mở lại tháng?" onConfirm={() => void doUnlock()}>
              <Icon name="refresh" size={15} /> Mở lại
            </ConfirmButton>
          )}
        </>
      }
    >
      {!data ? (
        <div className="p-4"><Skeleton className="h-72" /></div>
      ) : data.rows.length === 0 ? (
        <EmptyState icon="users" title="Không có nhân viên" desc="Thêm nhân viên hoặc đổi bộ lọc phòng ban." />
      ) : (
        <>
          <div className="overflow-auto">
            <table className="border-collapse text-[12.5px]" style={{ minWidth: 900 }}>
              <thead>
                <tr>
                  <th className="sticky left-0 z-20 bg-surface-2 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-mut" style={{ minWidth: 210 }}>Nhân viên</th>
                  {data.days.map((d) => (
                    <th
                      key={d.date}
                      title={d.holiday ?? undefined}
                      className={`px-0.5 py-1.5 text-center ${d.isToday ? "bg-brand-soft" : d.isWorkDay ? "bg-surface-2" : "bg-surface-3"}`}
                      style={{ minWidth: 36 }}
                    >
                      <div className="num text-[12px] font-bold" style={{ color: d.isToday ? "var(--brand)" : d.holiday ? "var(--bad)" : d.isWorkDay ? "var(--ink)" : "var(--mut)" }}>{d.day}</div>
                      <div className="text-[9.5px] font-medium text-mut">{WEEKDAY_SHORT[d.weekday]}</div>
                    </th>
                  ))}
                  {["Công", "Muộn", "Vắng", "Phép"].map((h) => (
                    <th key={h} className="bg-surface-2 px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wide text-mut" style={{ minWidth: 52 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map(({ employee: e, records, summary: s }) => (
                  <tr key={e.id} className="border-t border-line">
                    <td className="sticky left-0 z-10 bg-surface px-3 py-1.5">
                      <Link href={`/nhan-vien/${e.id}`} className="flex items-center gap-2 hover:text-brand">
                        <Avatar name={e.name} src={e.thumb} size={28} />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-ink">{e.name}</span>
                          <span className="num block text-[10.5px] text-mut">{e.code}{e.department ? ` · ${e.department}` : ""}</span>
                        </span>
                      </Link>
                    </td>
                    {records.map((r, i) => {
                      const c = cellStyle(r.status);
                      const day = data.days[i];
                      return (
                        <td key={r.date} className={`p-0.5 ${day.isToday ? "bg-brand-soft/40" : !day.isWorkDay ? "bg-surface-3/60" : ""}`}>
                          <div
                            className="ts-cell"
                            style={{ background: c.bg, color: c.fg }}
                            onMouseEnter={() => setHover({ e, r })}
                            onMouseLeave={() => setHover(null)}
                            title={`${fmtDate(r.date)} · ${STATUS[r.status].label}${r.checkIn ? ` · Vào ${fmtClock(r.checkIn)}` : ""}${r.checkOut ? ` · Ra ${fmtClock(r.checkOut)}` : ""}`}
                          >
                            {r.status === "late" && r.excused ? "✓" : STATUS[r.status].short}
                          </div>
                        </td>
                      );
                    })}
                    <td className="num text-center font-bold text-brand">{s.workUnits}</td>
                    <td className={`num text-center ${s.lateCount ? "font-bold text-warn" : "text-mut"}`}>{s.lateCount || "–"}</td>
                    <td className={`num text-center ${s.absentDays ? "font-bold text-bad" : "text-mut"}`}>{s.absentDays || "–"}</td>
                    <td className={`num text-center ${s.leaveDays ? "font-bold text-ink" : "text-mut"}`}>{s.leaveDays || "–"}</td>
                  </tr>
                ))}
              </tbody>
              {totals && (
                <tfoot>
                  <tr className="border-t-2 border-line-strong bg-surface-2 font-semibold">
                    <td className="sticky left-0 z-10 bg-surface-2 px-3 py-2 text-[12px] uppercase tracking-wide text-mut">Tổng</td>
                    <td colSpan={data.days.length} />
                    <td className="num text-center text-brand">{Math.round(totals.workUnits * 10) / 10}</td>
                    <td className="num text-center text-warn">{totals.late}</td>
                    <td className="num text-center text-bad">{totals.absent}</td>
                    <td className="num text-center">{totals.leave}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <div className="border-t border-line bg-surface-2 px-4 py-2 text-[12.5px] text-ink-2">
            {hover ? (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <b className="text-ink">{hover.e.name}</b>
                <span>{fmtLongDate(hover.r.date)}</span>
                <StatusPill status={hover.r.status} excused={hover.r.excused} />
                {hover.r.checkIn && <span>Vào <b className="num">{fmtClock(hover.r.checkIn)}</b></span>}
                {hover.r.checkOut && <span>Ra <b className="num">{fmtClock(hover.r.checkOut)}</b></span>}
                {hover.r.lateMinutes > 0 && <span className="text-warn">Muộn {fmtMinutes(hover.r.lateMinutes)}{hover.r.excused && " (có phép)"}</span>}
                {hover.r.earlyMinutes > 0 && <span className="text-warn">Sớm {fmtMinutes(hover.r.earlyMinutes)}</span>}
                {hover.r.workedMinutes > 0 && <span>Làm {fmtMinutes(hover.r.workedMinutes)}</span>}
                {hover.r.overtimeMinutes > 0 && <span>Tăng ca {fmtMinutes(hover.r.overtimeMinutes)}</span>}
                {hover.r.leaveType && <span>{LEAVE_TYPE[hover.r.leaveType]}</span>}
                {hover.r.holiday && <span className="text-bad">{hover.r.holiday}</span>}
                <span className="text-mut">Công: {hover.r.workUnit}</span>
              </span>
            ) : (
              <span className="text-mut">Di chuột lên một ô để xem chi tiết ngày công.</span>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

/* ── theo ngày ─────────────────────────────────────────────── */

function DayTable({ date, dept }: { date: string; dept: string }) {
  const dv = useApi(() => fetchDayView(date, dept || undefined), [date, dept], 15000);
  const { canManage } = useAuth();
  const [manual, setManual] = useState<{ employeeId: string; type: "in" | "out" } | null>(null);
  const data = dv.data;

  const counts = useMemo(() => {
    if (!data) return null;
    const c = { present: 0, late: 0, absent: 0, leave: 0 };
    for (const { record: r } of data.rows) {
      if (["on_time", "late", "early", "late_early", "working", "missing_out", "missing_in"].includes(r.status)) c.present++;
      if (r.lateMinutes > 0 && !r.excused) c.late++;
      if (r.status === "absent") c.absent++;
      if (r.status === "leave") c.leave++;
    }
    return c;
  }, [data]);

  const exportDay = () => {
    if (!data) return;
    downloadCsv(
      `cong-ngay-${data.date}.csv`,
      ["Mã NV", "Họ tên", "Phòng ban", "Giờ vào", "Giờ ra", "Trạng thái", "Phút muộn", "Phút về sớm", "Phút làm", "Công"],
      data.rows.map(({ employee: e, record: r }) => [e.code, e.name, e.department, r.checkIn ? fmtClock(r.checkIn) : "", r.checkOut ? fmtClock(r.checkOut) : "", STATUS[r.status].label, r.lateMinutes, r.earlyMinutes, r.workedMinutes, r.workUnit])
    );
  };

  if (dv.error) return <ErrorBox>{dv.error}</ErrorBox>;

  return (
    <Card
      className="rise-2"
      title={fmtLongDate(date)}
      sub={
        data &&
        (data.holiday ? `Ngày lễ: ${data.holiday}` : !data.isWorkDay ? "Ngày nghỉ theo lịch công ty" : counts ? `${counts.present} có mặt · ${counts.late} muộn · ${counts.absent} vắng · ${counts.leave} nghỉ phép` : "")
      }
      padded={false}
      actions={<button onClick={exportDay} disabled={!data} className="btn btn-sm"><Icon name="download" size={15} /> Xuất CSV</button>}
    >
      {!data ? (
        <div className="p-4"><Skeleton className="h-64" /></div>
      ) : data.rows.length === 0 ? (
        <EmptyState icon="users" title="Không có nhân viên" />
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Nhân viên</th><th>Phòng ban</th><th>Giờ vào</th><th>Giờ ra</th><th>Giờ làm</th><th>Trạng thái</th><th className="text-right">Bổ sung</th></tr>
            </thead>
            <tbody>
              {data.rows.map(({ employee: e, record: r }) => (
                <tr key={e.id}>
                  <td>
                    <Link href={`/nhan-vien/${e.id}`} className="flex items-center gap-2.5 hover:text-brand">
                      <Avatar name={e.name} src={e.thumb} size={30} />
                      <span><span className="block font-semibold text-ink">{e.name}</span><span className="num block text-[11px] text-mut">{e.code}</span></span>
                    </Link>
                  </td>
                  <td className="text-ink-2">{e.department || "—"}</td>
                  <td className="num">{fmtClock(r.checkIn)}{r.lateMinutes > 0 && !r.excused && <span className="ml-1 text-[11px] text-warn">+{fmtMinutes(r.lateMinutes)}</span>}</td>
                  <td className="num">{fmtClock(r.checkOut)}{r.earlyMinutes > 0 && <span className="ml-1 text-[11px] text-warn">−{fmtMinutes(r.earlyMinutes)}</span>}</td>
                  <td className="num text-ink-2">{r.workedMinutes ? fmtMinutes(r.workedMinutes) : "—"}</td>
                  <td><StatusPill status={r.status} excused={r.excused} />{r.leaveType && <span className="ml-2 text-xs text-mut">{LEAVE_TYPE[r.leaveType]}</span>}</td>
                  <td>
                    <div className="flex justify-end gap-1">
                      {canManage && !r.checkIn && r.status !== "off" && r.status !== "leave" && (
                        <button onClick={() => setManual({ employeeId: e.id, type: "in" })} className="btn btn-ghost btn-sm"><Icon name="login" size={14} /> Vào</button>
                      )}
                      {canManage && r.checkIn && !r.checkOut && r.status !== "working" && (
                        <button onClick={() => setManual({ employeeId: e.id, type: "out" })} className="btn btn-ghost btn-sm"><Icon name="logout" size={14} /> Ra</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ManualEventModal open={!!manual} onClose={() => setManual(null)} preset={manual ? { ...manual, date } : undefined} />
    </Card>
  );
}
