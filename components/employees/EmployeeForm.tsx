"use client";

import { useEffect, useState } from "react";
import { createEmployee, fetchNextCode, updateEmployee, type Sample } from "@/lib/api";
import { useSettings } from "@/lib/hooks";
import type { Employee, Settings } from "@/lib/types";
import { Field, Icon, Modal, Spinner, useToast } from "@/components/ui";
import FaceEnroll from "./FaceEnroll";

type Draft = {
  code: string;
  name: string;
  department: string;
  position: string;
  shiftId: string;
  email: string;
  phone: string;
};

/**
 * Tạo mới (2 bước: thông tin → khuôn mặt) hoặc sửa thông tin nhân viên.
 * Phần form được mount lại mỗi lần mở nên state luôn sạch.
 */
export default function EmployeeForm({
  open,
  onClose,
  employee,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  employee?: Employee | null;
  onSaved?: (e: Employee) => void;
}) {
  const settings = useSettings();
  if (!open || !settings.data) return null;
  return <FormInner settings={settings.data} employee={employee ?? null} onClose={onClose} onSaved={onSaved} />;
}

function FormInner({
  settings,
  employee,
  onClose,
  onSaved,
}: {
  settings: Settings;
  employee: Employee | null;
  onClose: () => void;
  onSaved?: (e: Employee) => void;
}) {
  const toast = useToast();
  const editing = !!employee;
  const [draft, setDraft] = useState<Draft>(() =>
    employee
      ? {
          code: employee.code,
          name: employee.name,
          department: employee.department,
          position: employee.position,
          shiftId: employee.shiftId ?? "",
          email: employee.email,
          phone: employee.phone,
        }
      : { code: "", name: "", department: settings.departments[0] ?? "", position: "", shiftId: settings.defaultShiftId, email: "", phone: "" }
  );
  const [samples, setSamples] = useState<Sample[]>([]);
  const [step, setStep] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // gợi ý mã nhân viên kế tiếp khi tạo mới
  useEffect(() => {
    if (editing) return;
    let alive = true;
    fetchNextCode()
      .then((r) => alive && setDraft((d) => (d.code ? d : { ...d, code: r.code })))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [editing]);

  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft((d) => ({ ...d, [k]: e.target.value }));

  const validate = () => {
    if (!draft.code.trim()) return "Mã nhân viên không được để trống";
    if (!draft.name.trim()) return "Họ tên không được để trống";
    if (draft.email && !/^\S+@\S+\.\S+$/.test(draft.email)) return "Email không hợp lệ";
    return null;
  };

  const next = () => {
    const v = validate();
    if (v) return setErr(v);
    setErr(null);
    setStep(2);
  };

  const save = async (skipFace = false) => {
    const v = validate();
    if (v) return setErr(v);
    setBusy(true);
    setErr(null);
    try {
      let saved: Employee;
      if (employee) {
        saved = await updateEmployee(employee.id, { ...draft, shiftId: draft.shiftId || null });
        toast.push("ok", `Đã cập nhật ${saved.name}`);
      } else {
        saved = await createEmployee({ ...draft, shiftId: draft.shiftId || null, samples: skipFace ? [] : samples });
        toast.push(
          "ok",
          samples.length && !skipFace
            ? `Đã thêm ${saved.name} với ${samples.length} mẫu khuôn mặt`
            : `Đã thêm ${saved.name}. Chưa có khuôn mặt — hãy bổ sung sau.`
        );
      }
      onSaved?.(saved);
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
      width={step === 2 ? 760 : 600}
      title={editing ? "Sửa thông tin nhân viên" : "Thêm nhân viên mới"}
      desc={
        editing ? (
          `Mã ${employee?.code}`
        ) : (
          <span className="flex items-center gap-2">
            <StepDot n={1} cur={step} /> Thông tin <span className="text-line-strong">—</span> <StepDot n={2} cur={step} /> Khuôn mặt
          </span>
        )
      }
      footer={
        step === 1 ? (
          <>
            <button onClick={onClose} className="btn btn-ghost">Huỷ</button>
            {editing ? (
              <button onClick={() => void save()} disabled={busy} className="btn btn-primary">
                {busy && <Spinner />} Lưu thay đổi
              </button>
            ) : (
              <button onClick={next} className="btn btn-primary">
                Tiếp: đăng ký khuôn mặt <Icon name="chevron-right" size={16} />
              </button>
            )}
          </>
        ) : (
          <>
            <button onClick={() => setStep(1)} className="btn btn-ghost">
              <Icon name="chevron-left" size={16} /> Quay lại
            </button>
            <button onClick={() => void save(true)} disabled={busy} className="btn">Lưu, đăng ký mặt sau</button>
            <button onClick={() => void save()} disabled={busy || samples.length === 0} className="btn btn-primary">
              {busy && <Spinner />} Lưu nhân viên ({samples.length} mẫu)
            </button>
          </>
        )
      }
    >
      {step === 1 ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Mã nhân viên">
            <input className="input font-mono uppercase" value={draft.code} onChange={set("code")} placeholder="NV001" />
          </Field>
          <Field label="Họ và tên">
            <input className="input" value={draft.name} onChange={set("name")} placeholder="Nguyễn Văn An" autoFocus />
          </Field>
          <Field label="Phòng ban">
            <select className="select" value={draft.department} onChange={set("department")}>
              <option value="">— Chưa phân —</option>
              {settings.departments.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
              {draft.department && !settings.departments.includes(draft.department) && <option value={draft.department}>{draft.department}</option>}
            </select>
          </Field>
          <Field label="Chức vụ">
            <input className="input" value={draft.position} onChange={set("position")} placeholder="Nhân viên kinh doanh" />
          </Field>
          <Field label="Ca làm việc" hint="Dùng để tính đi muộn / về sớm">
            <select className="select" value={draft.shiftId} onChange={set("shiftId")}>
              {settings.shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.start}–{s.end})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Số điện thoại">
            <input className="input font-mono" value={draft.phone} onChange={set("phone")} placeholder="09xx xxx xxx" />
          </Field>
          <Field label="Email" className="sm:col-span-2">
            <input className="input" type="email" value={draft.email} onChange={set("email")} placeholder="an.nguyen@congty.vn" />
          </Field>
          {err && <p className="text-xs text-bad sm:col-span-2">{err}</p>}
        </div>
      ) : (
        <div>
          <div className="mb-4 flex items-center gap-3 rounded-xl bg-brand-soft px-4 py-3 text-[13px] text-ink">
            <Icon name="info" size={16} className="shrink-0 text-brand" />
            <span>
              Đăng ký khuôn mặt cho <b>{draft.name}</b> ({draft.code}). Nhìn thẳng, hơi nghiêng trái/phải, có và không có kính để nhận diện chính xác hơn.
            </span>
          </div>
          <FaceEnroll samples={samples} onChange={setSamples} />
          {err && <p className="mt-3 text-xs text-bad">{err}</p>}
        </div>
      )}
    </Modal>
  );
}

function StepDot({ n, cur }: { n: number; cur: number }) {
  return (
    <span
      className={`grid place-items-center rounded-full text-[10px] font-bold ${n <= cur ? "bg-brand text-brand-ink" : "bg-surface-3 text-mut"}`}
      style={{ width: 18, height: 18 }}
    >
      {n}
    </span>
  );
}
