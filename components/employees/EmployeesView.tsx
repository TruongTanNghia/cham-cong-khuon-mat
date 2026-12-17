"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { updateEmployee } from "@/lib/api";
import { useEmployees, useSettings } from "@/lib/hooks";
import { downloadCsv } from "@/lib/format";
import type { Employee } from "@/lib/types";
import { Avatar, EmptyState, ErrorBox, Icon, PageHeader, Pill, Skeleton, useToast } from "@/components/ui";
import EmployeeForm from "./EmployeeForm";
import FaceModal from "./FaceModal";
import { useAuth } from "@/components/auth/AuthProvider";

export default function EmployeesView() {
  const [showInactive, setShowInactive] = useState(false);
  const emps = useEmployees(showInactive);
  const settings = useSettings();
  const toast = useToast();
  const { canManage, role, me } = useAuth();
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [face, setFace] = useState<"" | "yes" | "no">("");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [faceFor, setFaceFor] = useState<Employee | null>(null);

  const shiftName = (id: string | null) => settings.data?.shifts.find((s) => s.id === id)?.name ?? "—";

  const list = useMemo(() => {
    const all = emps.data ?? [];
    const s = q.trim().toLowerCase();
    return all.filter(
      (e) =>
        (!s || e.name.toLowerCase().includes(s) || e.code.toLowerCase().includes(s) || e.email.toLowerCase().includes(s)) &&
        (!dept || e.department === dept) &&
        (!face || (face === "yes" ? e.sampleCount > 0 : e.sampleCount === 0))
    );
  }, [emps.data, q, dept, face]);

  const stats = useMemo(() => {
    const all = emps.data ?? [];
    return {
      total: all.filter((e) => e.active).length,
      noFace: all.filter((e) => e.active && e.sampleCount === 0).length,
    };
  }, [emps.data]);

  const toggleActive = async (e: Employee) => {
    try {
      await updateEmployee(e.id, { active: !e.active });
      toast.push("ok", e.active ? `${e.name} đã chuyển sang nghỉ việc` : `${e.name} đã kích hoạt lại`);
    } catch (err) {
      toast.push("err", err instanceof Error ? err.message : String(err));
    }
  };

  const exportCsv = () =>
    downloadCsv(
      "danh-sach-nhan-vien.csv",
      ["Mã NV", "Họ tên", "Phòng ban", "Chức vụ", "Ca làm việc", "Email", "Điện thoại", "Mẫu khuôn mặt", "Trạng thái"],
      list.map((e) => [e.code, e.name, e.department, e.position, shiftName(e.shiftId), e.email, e.phone, e.sampleCount, e.active ? "Đang làm" : "Đã nghỉ"])
    );

  return (
    <div>
      <PageHeader
        eyebrow={role === "manager" ? `Phòng ${me?.department ?? ""}` : "Nhân sự"}
        title={role === "manager" ? "Nhân viên trong phòng" : "Danh sách nhân viên"}
        desc={
          <>
            {stats.total} nhân viên đang làm việc
            {stats.noFace > 0 && (
              <>
                {" · "}
                <span className="text-warn">{stats.noFace} người chưa đăng ký khuôn mặt</span>
              </>
            )}
          </>
        }
        actions={
          <>
            <button onClick={exportCsv} disabled={list.length === 0} className="btn">
              <Icon name="download" size={16} /> Xuất CSV
            </button>
            {canManage && (
              <button onClick={() => setCreating(true)} className="btn btn-primary">
                <Icon name="plus" size={16} /> Thêm nhân viên
              </button>
            )}
          </>
        }
      />

      <div className="rise-1 card mb-4 flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-[220px] flex-1">
          <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mut" />
          <input className="input pl-9" placeholder="Tìm theo tên, mã, email…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {canManage && (
          <select className="select w-auto min-w-[170px]" value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">Tất cả phòng ban</option>
            {(settings.data?.departments ?? []).map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        )}
        <select className="select w-auto min-w-[170px]" value={face} onChange={(e) => setFace(e.target.value as typeof face)}>
          <option value="">Khuôn mặt: tất cả</option>
          <option value="yes">Đã đăng ký</option>
          <option value="no">Chưa đăng ký</option>
        </select>
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-[13px] text-ink-2">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="accent-[var(--brand)]" />
          Hiện người đã nghỉ
        </label>
      </div>

      {emps.error && <div className="mb-4"><ErrorBox>{emps.error}</ErrorBox></div>}

      <div className="rise-2 card overflow-hidden">
        {emps.loading && !emps.data ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            icon="users"
            title={emps.data?.length ? "Không có nhân viên khớp bộ lọc" : "Chưa có nhân viên nào"}
            desc={emps.data?.length ? "Thử đổi từ khoá hoặc bỏ bớt bộ lọc." : "Thêm nhân viên đầu tiên và đăng ký khuôn mặt để bắt đầu chấm công."}
            action={
              !emps.data?.length && canManage && (
                <button onClick={() => setCreating(true)} className="btn btn-primary">
                  <Icon name="plus" size={16} /> Thêm nhân viên
                </button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Nhân viên</th>
                  <th>Phòng ban</th>
                  <th>Chức vụ</th>
                  <th>Ca</th>
                  <th>Khuôn mặt</th>
                  <th>Trạng thái</th>
                  {canManage && <th className="text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id} className={e.active ? "" : "opacity-60"}>
                    <td>
                      <Link href={`/nhan-vien/${e.id}`} className="flex items-center gap-3 hover:text-brand">
                        <Avatar name={e.name} src={e.thumb} size={36} />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-ink">{e.name}</span>
                          <span className="num block text-xs text-mut">{e.code}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="text-ink-2">{e.department || <span className="text-mut">—</span>}</td>
                    <td className="text-ink-2">{e.position || <span className="text-mut">—</span>}</td>
                    <td className="text-ink-2">{shiftName(e.shiftId)}</td>
                    <td>
                      {e.sampleCount > 0 ? (
                        <Pill tone="good">✓ {e.sampleCount} mẫu</Pill>
                      ) : (
                        <Pill tone="warn">Chưa đăng ký</Pill>
                      )}
                    </td>
                    <td>{e.active ? <Pill tone="brand" dot>Đang làm</Pill> : <Pill tone="neutral" dot>Đã nghỉ</Pill>}</td>
                    {canManage && <td>
                      <div className="flex justify-end gap-1">
                        <button onClick={() => setFaceFor(e)} className="btn btn-ghost btn-sm" title="Thêm mẫu khuôn mặt">
                          <Icon name="camera" size={15} /> Mặt
                        </button>
                        <button onClick={() => setEditing(e)} className="btn btn-ghost btn-icon btn-sm" title="Sửa thông tin">
                          <Icon name="edit" size={15} />
                        </button>
                        <button
                          onClick={() => void toggleActive(e)}
                          className="btn btn-ghost btn-icon btn-sm"
                          title={e.active ? "Chuyển sang nghỉ việc" : "Kích hoạt lại"}
                        >
                          <Icon name={e.active ? "logout" : "login"} size={15} />
                        </button>
                      </div>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <EmployeeForm open={creating} onClose={() => setCreating(false)} />
      <EmployeeForm open={!!editing} employee={editing} onClose={() => setEditing(null)} />
      <FaceModal employee={faceFor} onClose={() => setFaceFor(null)} />
    </div>
  );
}
