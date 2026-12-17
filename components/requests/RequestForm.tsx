"use client";

import { useState } from "react";
import { createRequest, type RequestInput } from "@/lib/api";
import { toISODate } from "@/lib/format";
import { useEmployees } from "@/lib/hooks";
import { LEAVE_TYPE, REQUEST_TYPE } from "@/lib/status";
import type { EmployeeBrief, LeaveType, RequestType } from "@/lib/types";
import { Avatar, Field, Icon, Modal, Spinner, useToast } from "@/components/ui";

/**
 * Tạo đơn. `fixedEmployee` = nhân viên tự gửi đơn cho mình (cổng nhân viên),
 * không có → Nhân sự chọn nhân viên.
 */
export default function RequestForm({ open, onClose, fixedEmployee }: { open: boolean; onClose: () => void; fixedEmployee?: EmployeeBrief | null }) {
  if (!open) return null;
  return <Inner onClose={onClose} fixedEmployee={fixedEmployee ?? null} />;
}

function Inner({ onClose, fixedEmployee }: { onClose: () => void; fixedEmployee: EmployeeBrief | null }) {
  const emps = useEmployees();
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState(fixedEmployee?.id ?? "");
  const [type, setType] = useState<RequestType>("leave");
  const [fromDate, setFromDate] = useState(toISODate());
  const [toDate, setToDate] = useState(toISODate());
  const [leaveType, setLeaveType] = useState<LeaveType>("annual");
  const [date, setDate] = useState(toISODate());
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    if (!employeeId) return setErr("Chọn nhân viên");
    if (type === "adjust" && !checkIn && !checkOut) return setErr("Nhập ít nhất một mốc giờ vào hoặc ra");
    if (type === "leave" && fromDate > toDate) return setErr("Từ ngày phải trước hoặc bằng đến ngày");
    if (!reason.trim()) return setErr("Nhập lý do");
    const body: RequestInput = { employeeId, type, reason: reason.trim() };
    if (type === "leave") Object.assign(body, { fromDate, toDate, leaveType });
    else if (type === "adjust") Object.assign(body, { date, checkIn: checkIn || null, checkOut: checkOut || null });
    else Object.assign(body, { date });
    setBusy(true);
    setErr(null);
    try {
      await createRequest(body);
      toast.push("ok", fixedEmployee ? "Đã gửi đơn, chờ cấp trên duyệt" : "Đã tạo đơn, đang chờ duyệt");
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={fixedEmployee ? "Gửi đơn" : "Tạo đơn"}
      desc={fixedEmployee ? "Đơn sẽ được Trưởng phòng hoặc Nhân sự duyệt; kết quả hiển thị trong mục Đơn từ." : "Nhân sự tạo đơn thay nhân viên hoặc nhập từ đơn giấy."}
      width={600}
      footer={
        <>
          <button onClick={onClose} className="btn btn-ghost">Huỷ</button>
          <button onClick={() => void submit()} disabled={busy} className="btn btn-primary">{busy ? <Spinner /> : <Icon name="check" size={16} />} Gửi đơn</button>
        </>
      }
    >
      <div className="grid gap-4">
        {fixedEmployee ? (
          <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5">
            <Avatar name={fixedEmployee.name} src={fixedEmployee.thumb} size={34} />
            <div>
              <div className="text-[13px] font-semibold text-ink">{fixedEmployee.name}</div>
              <div className="num text-[11px] text-mut">{fixedEmployee.code}{fixedEmployee.department ? ` · ${fixedEmployee.department}` : ""}</div>
            </div>
          </div>
        ) : (
          <Field label="Nhân viên">
            <select className="select" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">— Chọn nhân viên —</option>
              {(emps.data ?? []).map((e) => <option key={e.id} value={e.id}>{e.code} · {e.name}</option>)}
            </select>
          </Field>
        )}

        <div>
          <span className="label">Loại đơn</span>
          <div className="grid gap-2 sm:grid-cols-3">
            {(Object.keys(REQUEST_TYPE) as RequestType[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setType(k)}
                className={`rounded-xl border p-3 text-left transition-colors ${type === k ? "border-brand bg-brand-soft" : "border-line hover:border-line-strong"}`}
              >
                <div className={`text-[13px] font-semibold ${type === k ? "text-brand" : "text-ink"}`}>{REQUEST_TYPE[k].label}</div>
                <div className="mt-0.5 text-[11.5px] text-mut">{REQUEST_TYPE[k].desc}</div>
              </button>
            ))}
          </div>
        </div>

        {type === "leave" && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Từ ngày"><input type="date" className="input" value={fromDate} onChange={(e) => { setFromDate(e.target.value); if (e.target.value > toDate) setToDate(e.target.value); }} /></Field>
            <Field label="Đến ngày"><input type="date" className="input" value={toDate} min={fromDate} onChange={(e) => setToDate(e.target.value)} /></Field>
            <Field label="Loại nghỉ">
              <select className="select" value={leaveType} onChange={(e) => setLeaveType(e.target.value as LeaveType)}>
                {(Object.keys(LEAVE_TYPE) as LeaveType[]).map((k) => <option key={k} value={k}>{LEAVE_TYPE[k]}</option>)}
              </select>
            </Field>
          </div>
        )}
        {type === "adjust" && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Ngày"><input type="date" className="input" value={date} max={toISODate()} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Giờ vào" hint="Bỏ trống nếu không bổ sung"><input type="time" className="input" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} /></Field>
            <Field label="Giờ ra" hint="Bỏ trống nếu không bổ sung"><input type="time" className="input" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} /></Field>
          </div>
        )}
        {type === "late_excuse" && (
          <Field label="Ngày đi muộn" hint="Khi duyệt, lượt muộn ngày này không bị tính vi phạm">
            <input type="date" className="input sm:w-1/3" value={date} max={toISODate()} onChange={(e) => setDate(e.target.value)} />
          </Field>
        )}

        <Field label="Lý do">
          <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Mô tả ngắn gọn lý do…" />
        </Field>
        {err && <p className="text-xs text-bad">{err}</p>}
      </div>
    </Modal>
  );
}
