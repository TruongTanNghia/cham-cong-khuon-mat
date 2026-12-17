"use client";

import { useState } from "react";
import { createEmployeeAccounts, createUser, deleteUser, fetchUsers, updateUser } from "@/lib/api";
import { useApi, useEmployees } from "@/lib/hooks";
import { fmtDateTime } from "@/lib/format";
import type { Role, User } from "@/lib/types";
import { Avatar, Card, ConfirmButton, EmptyState, Field, Icon, Modal, Pill, Skeleton, Spinner, useToast } from "@/components/ui";
import { useAuth } from "@/components/auth/AuthProvider";

const ROLE_OPTS: { v: Role; l: string; d: string }[] = [
  { v: "admin", l: "Quản trị hệ thống", d: "Toàn quyền: cài đặt, tài khoản, mở lại tháng đã chốt, xoá dữ liệu" },
  { v: "hr", l: "Nhân sự", d: "Quản lý nhân viên, nhật ký, duyệt đơn, chốt công, xuất báo cáo" },
  { v: "manager", l: "Trưởng phòng", d: "Xem bảng công và duyệt đơn của nhân viên trong phòng mình" },
  { v: "employee", l: "Nhân viên", d: "Cổng cá nhân: xem công của mình, gửi đơn" },
];
const ROLE_TONE: Record<Role, "bad" | "brand" | "info" | "neutral"> = { admin: "bad", hr: "brand", manager: "info", employee: "neutral" };

export default function UsersCard() {
  const { me } = useAuth();
  const toast = useToast();
  const users = useApi(fetchUsers, []);
  const emps = useEmployees(true);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const bulk = async () => {
    setBulkBusy(true);
    try {
      const r = await createEmployeeAccounts();
      toast.push("ok", r.created.length ? `Đã tạo ${r.created.length} tài khoản nhân viên (tên = mã NV, mật khẩu ${r.defaultPassword}, buộc đổi khi đăng nhập)` : "Mọi nhân viên đang làm đều đã có tài khoản");
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : String(e));
    } finally {
      setBulkBusy(false);
    }
  };

  const toggleActive = async (u: User) => {
    try {
      await updateUser(u.id, { active: !u.active });
      toast.push("ok", u.active ? `Đã khoá ${u.username}` : `Đã mở khoá ${u.username}`);
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Card
      className="rise-2 lg:col-span-2"
      title="Tài khoản & phân quyền"
      sub="Ai được đăng nhập và làm gì. Nhân viên đăng nhập bằng mã NV để xem công và gửi đơn."
      padded={false}
      actions={
        <>
          <button onClick={() => void bulk()} disabled={bulkBusy} className="btn btn-sm">{bulkBusy ? <Spinner /> : <Icon name="users" size={15} />} Tạo tài khoản cho mọi nhân viên</button>
          <button onClick={() => setCreating(true)} className="btn btn-sm btn-primary"><Icon name="plus" size={15} /> Thêm tài khoản</button>
        </>
      }
    >
      {!users.data ? (
        <div className="space-y-2 p-4">{[0, 1].map((i) => <Skeleton key={i} className="h-12" />)}</div>
      ) : users.data.length === 0 ? (
        <EmptyState icon="user" title="Chưa có tài khoản" />
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Tài khoản</th><th>Vai trò</th><th>Gắn nhân viên</th><th>Đăng nhập gần nhất</th><th>Trạng thái</th><th className="text-right">Thao tác</th></tr></thead>
            <tbody>
              {users.data.map((u) => (
                <tr key={u.id} className={u.active ? "" : "opacity-60"}>
                  <td>
                    <span className="flex items-center gap-2.5">
                      <Avatar name={u.name || u.username} src={u.employee?.thumb} size={32} />
                      <span>
                        <span className="block font-semibold text-ink">{u.name || u.username}{u.id === me?.user.id && <span className="ml-1 text-[11px] font-normal text-mut">(bạn)</span>}</span>
                        <span className="num block text-[11px] text-mut">@{u.username}</span>
                      </span>
                    </span>
                  </td>
                  <td><Pill tone={ROLE_TONE[u.role]}>{u.roleLabel}</Pill></td>
                  <td className="text-ink-2">{u.employee ? `${u.employee.code} · ${u.employee.name}` : <span className="text-mut">—</span>}</td>
                  <td className="num text-ink-2">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : <span className="text-mut">chưa đăng nhập</span>}</td>
                  <td>
                    {u.active ? <Pill tone="good" dot>Hoạt động</Pill> : <Pill tone="neutral" dot>Đã khoá</Pill>}
                    {u.mustChangePassword && <Pill tone="warn" className="ml-1">Mật khẩu mặc định</Pill>}
                  </td>
                  <td>
                    <div className="flex justify-end gap-1">
                      <button onClick={() => setEditing(u)} className="btn btn-ghost btn-sm"><Icon name="edit" size={14} /> Sửa</button>
                      {u.id !== me?.user.id && (
                        <>
                          <button onClick={() => void toggleActive(u)} className="btn btn-ghost btn-icon btn-sm" title={u.active ? "Khoá" : "Mở khoá"}><Icon name={u.active ? "logout" : "login"} size={14} /></button>
                          <ConfirmButton className="btn btn-ghost btn-sm text-bad" confirmLabel="Xoá?" onConfirm={() => void deleteUser(u.id).then(() => toast.push("ok", "Đã xoá tài khoản")).catch((e) => toast.push("err", e.message))}>
                            <Icon name="trash" size={14} />
                          </ConfirmButton>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(creating || editing) && <UserModal user={editing} onClose={() => { setCreating(false); setEditing(null); }} employees={emps.data ?? []} />}
    </Card>
  );
}

function UserModal({ user, onClose, employees }: { user: User | null; onClose: () => void; employees: { id: string; code: string; name: string; active: boolean }[] }) {
  const toast = useToast();
  const [username, setUsername] = useState(user?.username ?? "");
  const [name, setName] = useState(user?.name ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "employee");
  const [employeeId, setEmployeeId] = useState(user?.employeeId ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pickEmployee = (id: string) => {
    setEmployeeId(id);
    const e = employees.find((x) => x.id === id);
    if (e && !user) {
      if (!name) setName(e.name);
      if (!username) setUsername(e.code.toLowerCase());
    }
  };

  const save = async () => {
    if (!user && !/^[a-zA-Z0-9._-]{3,32}$/.test(username)) return setErr("Tên đăng nhập 3–32 ký tự, chỉ chữ, số, . _ -");
    if (!name.trim()) return setErr("Nhập họ tên");
    if (!user && password.length < 6) return setErr("Mật khẩu tối thiểu 6 ký tự");
    if (password && password.length < 6) return setErr("Mật khẩu tối thiểu 6 ký tự");
    if ((role === "manager" || role === "employee") && !employeeId) return setErr("Vai trò này phải gắn với một nhân viên");
    setBusy(true);
    setErr(null);
    try {
      if (user) {
        await updateUser(user.id, { name: name.trim(), role, employeeId: employeeId || null, ...(password ? { password } : {}) });
        toast.push("ok", `Đã cập nhật ${user.username}${password ? " và đặt lại mật khẩu" : ""}`);
      } else {
        await createUser({ username: username.trim().toLowerCase(), password, name: name.trim(), role, employeeId: employeeId || null });
        toast.push("ok", `Đã tạo tài khoản ${username.toLowerCase()}`);
      }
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
      width={560}
      title={user ? `Sửa tài khoản @${user.username}` : "Thêm tài khoản"}
      desc={user ? "Đặt mật khẩu mới sẽ buộc người dùng đổi lại khi đăng nhập." : "Người dùng sẽ phải đổi mật khẩu ở lần đăng nhập đầu tiên."}
      footer={
        <>
          <button onClick={onClose} className="btn btn-ghost">Huỷ</button>
          <button onClick={() => void save()} disabled={busy} className="btn btn-primary">{busy ? <Spinner /> : <Icon name="check" size={16} />} {user ? "Lưu" : "Tạo tài khoản"}</button>
        </>
      }
    >
      <div className="grid gap-4">
        <div>
          <span className="label">Vai trò</span>
          <div className="grid gap-2 sm:grid-cols-2">
            {ROLE_OPTS.map((o) => (
              <label key={o.v} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 ${role === o.v ? "border-brand bg-brand-soft" : "border-line hover:border-line-strong"}`}>
                <input type="radio" name="role" className="mt-1 accent-[var(--brand)]" checked={role === o.v} onChange={() => setRole(o.v)} />
                <span>
                  <span className={`block text-[13px] font-semibold ${role === o.v ? "text-brand" : "text-ink"}`}>{o.l}</span>
                  <span className="block text-[11.5px] text-mut">{o.d}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
        <Field label={role === "manager" || role === "employee" ? "Gắn với nhân viên" : "Gắn với nhân viên (tuỳ chọn)"} hint="Trưởng phòng được xác định phòng ban qua nhân viên gắn kèm.">
          <select className="select" value={employeeId} onChange={(e) => pickEmployee(e.target.value)}>
            <option value="">— Không gắn —</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.name}{e.active ? "" : " (đã nghỉ)"}</option>)}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tên đăng nhập">
            <input className="input font-mono" value={username} disabled={!!user} onChange={(e) => setUsername(e.target.value)} placeholder="vd: nv001, nhansu" />
          </Field>
          <Field label="Họ tên hiển thị">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
        <Field label={user ? "Đặt lại mật khẩu (bỏ trống nếu giữ nguyên)" : "Mật khẩu ban đầu"}>
          <input type="text" className="input font-mono" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="tối thiểu 6 ký tự" autoComplete="off" />
        </Field>
        {err && <p className="text-xs text-bad">{err}</p>}
      </div>
    </Modal>
  );
}
