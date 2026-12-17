"use client";

import { useState } from "react";
import { addManualEvent } from "@/lib/api";
import { fmtClock, toISODate } from "@/lib/format";
import { useEmployees } from "@/lib/hooks";
import type { EventType } from "@/lib/types";
import { Field, Icon, Modal, Segmented, Spinner, useToast } from "@/components/ui";

type Preset = { employeeId?: string; date?: string; type?: EventType };

/**
 * Nhập tay một sự kiện vào/ra (quản trị viên). Dùng khi nhân viên quên chấm
 * hoặc kiosk gặp sự cố. Sự kiện được đánh dấu nguồn "manual" để truy vết.
 */
export default function ManualEventModal({ open, onClose, preset }: { open: boolean; onClose: () => void; preset?: Preset }) {
  if (!open) return null;
  return <Inner onClose={onClose} preset={preset} />;
}

function Inner({ onClose, preset }: { onClose: () => void; preset?: Preset }) {
  const emps = useEmployees();
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState(preset?.employeeId ?? "");
  const [date, setDate] = useState(preset?.date ?? toISODate());
  const [type, setType] = useState<EventType>(preset?.type ?? "in");
  const [time, setTime] = useState(preset?.type === "out" ? "17:30" : "08:30");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (!employeeId) return setErr("Chọn nhân viên");
    if (!note.trim()) return setErr("Nhập lý do bổ sung để lưu vết kiểm tra");
    const [h, m] = time.split(":").map(Number);
    const [y, mo, d] = date.split("-").map(Number);
    const t = new Date(y, mo - 1, d, h, m).getTime();
    if (t > Date.now()) return setErr("Không thể ghi công cho thời điểm trong tương lai");
    setBusy(true);
    setErr(null);
    try {
      const ev = await addManualEvent({ employeeId, time: t, type, note: note.trim() });
      toast.push("ok", `Đã ghi giờ ${type === "in" ? "vào" : "ra"} ${fmtClock(ev.time)} cho ${ev.employee?.name}`);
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
      title="Bổ sung sự kiện chấm công"
      desc="Sự kiện nhập tay được đánh dấu nguồn “Nhập tay” và lưu lý do để đối soát."
      footer={
        <>
          <button onClick={onClose} className="btn btn-ghost">Huỷ</button>
          <button onClick={() => void save()} disabled={busy} className="btn btn-primary">
            {busy ? <Spinner /> : <Icon name="check" size={16} />} Ghi sự kiện
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nhân viên" className="sm:col-span-2">
          <select className="select" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">— Chọn nhân viên —</option>
            {(emps.data ?? []).map((e) => (
              <option key={e.id} value={e.id}>
                {e.code} · {e.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Loại">
          <Segmented
            value={type}
            onChange={(v) => {
              setType(v);
              setTime(v === "out" ? "17:30" : "08:30");
            }}
            options={[
              { value: "in", label: "↓ Giờ vào" },
              { value: "out", label: "↑ Giờ ra" },
            ]}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ngày">
            <input type="date" className="input" value={date} max={toISODate()} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Giờ">
            <input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
        <Field label="Lý do" className="sm:col-span-2">
          <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Quên chấm công, có xác nhận của trưởng phòng…" />
        </Field>
        {err && <p className="text-xs text-bad sm:col-span-2">{err}</p>}
      </div>
    </Modal>
  );
}
