"use client";

import { useState } from "react";
import { clearEvents, fetchBackup, logoUrl, saveSettings, uploadLogo } from "@/lib/api";
import { useSettings } from "@/lib/hooks";
import { downloadJson, fmtDate, toISODate, WEEKDAY_LONG } from "@/lib/format";
import type { Settings, Shift } from "@/lib/types";
import { Card, ConfirmButton, ErrorBox, Field, Icon, PageHeader, Skeleton, Spinner, useToast } from "@/components/ui";
import { useAuth } from "@/components/auth/AuthProvider";
import UsersCard from "./UsersCard";

export default function SettingsView() {
  const remote = useSettings();
  if (remote.error) return <ErrorBox>{remote.error}</ErrorBox>;
  if (!remote.data) return <div className="space-y-4"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-48" /><Skeleton className="h-48" /></div>;
  return <Editor remote={remote.data} />;
}

function Editor({ remote }: { remote: Settings }) {
  const toast = useToast();
  const { role } = useAuth();
  const setCompany = (k: keyof Settings["company"]) => (e: React.ChangeEvent<HTMLInputElement>) =>
    up((s) => ((s.company as Record<string, unknown>)[k] = e.target.value));
  const [draft, setDraft] = useState<Settings>(() => structuredClone(remote));
  const [busy, setBusy] = useState(false);
  const [newDept, setNewDept] = useState("");
  const [newHoliday, setNewHoliday] = useState({ date: toISODate(), name: "" });

  const dirty = JSON.stringify(draft) !== JSON.stringify(remote);

  const save = async () => {
    setBusy(true);
    try {
      const s = await saveSettings(draft);
      setDraft(structuredClone(s));
      toast.push("ok", "Đã lưu cài đặt. Bảng công sẽ tính lại theo cấu hình mới.");
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const up = (fn: (s: Settings) => void) =>
    setDraft((d) => {
      const n = structuredClone(d);
      fn(n);
      return n;
    });

  const backup = async () => {
    try {
      downloadJson(`diemmat-backup-${toISODate()}.json`, await fetchBackup());
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="pb-20">
      <PageHeader eyebrow="Hệ thống" title="Cài đặt" desc="Thông tin công ty, lịch làm việc, ca, phòng ban và quy tắc kiosk. Thay đổi áp dụng ngay cho việc tính công." />

      <div className="grid gap-5 lg:grid-cols-2">
        {/* công ty */}
        <Card className="rise lg:col-span-2" title="Thông tin doanh nghiệp" sub="Hồ sơ pháp nhân dùng cho giao diện, kiosk và báo cáo xuất ra">
          <div className="flex flex-wrap items-start gap-5">
            <div className="flex flex-col items-center gap-2">
              <span className="grid h-28 w-28 place-items-center overflow-hidden rounded-2xl border border-line bg-white">
                {logoUrl(draft.company.logo) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl(draft.company.logo)!} alt="Logo" className="h-full w-full object-contain p-1" />
                ) : (
                  <span className="font-display text-3xl font-extrabold text-brand">{draft.company.shortName || "ĐM"}</span>
                )}
              </span>
              <label className="btn btn-sm cursor-pointer">
                <Icon name="upload" size={14} /> Đổi logo
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/svg+xml,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    uploadLogo(f)
                      .then((r) => {
                        up((s) => (s.company.logo = r.logo));
                        toast.push("ok", "Đã cập nhật logo");
                      })
                      .catch((err) => toast.push("err", err instanceof Error ? err.message : String(err)));
                  }}
                />
              </label>
            </div>
            <div className="grid min-w-[260px] flex-1 gap-4 sm:grid-cols-2">
              <Field label="Tên hiển thị" hint="Dùng trên sidebar, kiosk">
                <input className="input" value={draft.company.name} onChange={setCompany("name")} />
              </Field>
              <Field label="Viết tắt" hint="Dùng khi không có logo">
                <input className="input uppercase" maxLength={3} value={draft.company.shortName} onChange={(e) => up((s) => (s.company.shortName = e.target.value.toUpperCase()))} />
              </Field>
              <Field label="Tên pháp nhân (theo ĐKKD)">
                <input className="input" value={draft.company.legalName ?? ""} onChange={setCompany("legalName")} placeholder="CÔNG TY TNHH …" />
              </Field>
              <Field label="Tên quốc tế">
                <input className="input" value={draft.company.intlName ?? ""} onChange={setCompany("intlName")} placeholder="… COMPANY LIMITED" />
              </Field>
              <Field label="Mã số thuế">
                <input className="input font-mono" value={draft.company.taxCode ?? ""} onChange={setCompany("taxCode")} />
              </Field>
              <Field label="Người đại diện pháp luật">
                <input className="input" value={draft.company.representative ?? ""} onChange={setCompany("representative")} />
              </Field>
              <Field label="Địa chỉ trụ sở" className="sm:col-span-2">
                <input className="input" value={draft.company.address ?? ""} onChange={setCompany("address")} />
              </Field>
              <Field label="Điện thoại">
                <input className="input font-mono" value={draft.company.phone ?? ""} onChange={setCompany("phone")} />
              </Field>
              <Field label="Email">
                <input className="input" value={draft.company.email ?? ""} onChange={setCompany("email")} placeholder="hr@congty.vn" />
              </Field>
              <Field label="Website">
                <input className="input" value={draft.company.website ?? ""} onChange={setCompany("website")} placeholder="www.congty.vn" />
              </Field>
              <Field label="Ngày hoạt động">
                <input type="date" className="input" value={draft.company.foundedDate ?? ""} onChange={setCompany("foundedDate")} />
              </Field>
              <Field label="Ngành nghề chính">
                <input className="input" value={draft.company.industry ?? ""} onChange={setCompany("industry")} />
              </Field>
              <Field label="Loại hình doanh nghiệp">
                <input className="input" value={draft.company.businessType ?? ""} onChange={setCompany("businessType")} />
              </Field>
              <Field label="Cơ quan thuế quản lý" className="sm:col-span-2">
                <input className="input" value={draft.company.taxOffice ?? ""} onChange={setCompany("taxOffice")} />
              </Field>
            </div>
          </div>
          <p className="mt-3 text-xs text-mut">Tên pháp nhân, mã số thuế, địa chỉ và người đại diện được in lên tiêu đề và phần chữ ký của bảng công Excel.</p>
        </Card>

        {role === "admin" && <UsersCard />}

        {/* kiosk */}
        <Card className="rise-1" title="Quy tắc kiosk" sub="Chống chấm trùng và xác nhận khi độ khớp thấp">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Thời gian chờ giữa 2 lượt (giây)" hint="Trong khoảng này, cùng một người không ghi thêm lượt">
              <input type="number" min={10} max={3600} className="input" value={draft.kiosk.cooldownSec} onChange={(e) => up((s) => (s.kiosk.cooldownSec = Number(e.target.value)))} />
            </Field>
            <Field label="Khoảng cách tối thiểu vào → ra (phút)" hint="Tránh ghi “ra” ngay sau khi vừa “vào”">
              <input type="number" min={0} max={240} className="input" value={draft.kiosk.minGapMin} onChange={(e) => up((s) => (s.kiosk.minGapMin = Number(e.target.value)))} />
            </Field>
            <Field label={`Yêu cầu xác nhận khi độ khớp dưới ${Math.round(draft.kiosk.confirmBelow * 100)}%`} hint="Thấp hơn ngưỡng → nhân viên bấm “Đúng, chấm công”. 50% là ngưỡng nhận diện tối thiểu." className="sm:col-span-2">
              <input type="range" min={0.5} max={0.95} step={0.01} className="w-full accent-[var(--brand)]" value={draft.kiosk.confirmBelow} onChange={(e) => up((s) => (s.kiosk.confirmBelow = Number(e.target.value)))} />
            </Field>
            <Field label={`Khoảng cách: mặt chiếm tối thiểu ${Math.round(draft.kiosk.minFaceRatio * 100)}% chiều rộng khung hình`} hint="Xa quá thì ảnh nhỏ, nhận diện kém và dễ bị qua mặt bằng ảnh. 14% ≈ một sải tay với webcam thường." className="sm:col-span-2">
              <input type="range" min={0.08} max={0.35} step={0.01} className="w-full accent-[var(--brand)]" value={draft.kiosk.minFaceRatio} onChange={(e) => up((s) => (s.kiosk.minFaceRatio = Number(e.target.value)))} />
            </Field>
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-line px-4 py-3 sm:col-span-2">
              <input type="checkbox" className="accent-[var(--brand)]" checked={draft.kiosk.snapshot} onChange={(e) => up((s) => (s.kiosk.snapshot = e.target.checked))} />
              <span>
                <span className="block text-[13.5px] font-semibold text-ink">Lưu ảnh khuôn mặt mỗi lượt chấm</span>
                <span className="block text-xs text-mut">Ảnh nhỏ 128px để Nhân sự đối soát; lưu nội bộ trong backend/data/snapshots.</span>
              </span>
            </label>
          </div>
        </Card>

        {/* kiểm chứng khuôn mặt thật */}
        <Card className="rise-1 lg:col-span-2" title="Kiểm chứng khuôn mặt thật" sub="Chặn ảnh in, ảnh/video trên điện thoại. Hai lớp độc lập, nên bật cả hai.">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-line p-4">
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" className="mt-1 accent-[var(--brand)]" checked={draft.kiosk.antiSpoof} onChange={(e) => up((s) => (s.kiosk.antiSpoof = e.target.checked))} />
                <span>
                  <span className="block text-[13.5px] font-semibold text-ink">Lớp 1 · Chống giả mạo thụ động (máy chủ)</span>
                  <span className="block text-xs text-mut">Model MiniFASNet (Silent-Face-Anti-Spoofing) phân loại mặt thật / ảnh in / màn hình trên mỗi khung hình, không cần nhân viên làm gì. Lượt bị chặn được lưu vào Cảnh báo an ninh kèm ảnh.</span>
                </span>
              </label>
              <Field label={`Ngưỡng “mặt thật” tối thiểu: ${Math.round(draft.kiosk.antiSpoofThreshold * 100)}%`} hint="Cao hơn = an toàn hơn nhưng dễ từ chối nhầm khi thiếu sáng / webcam kém. Khuyến nghị 60–80%." className="mt-3">
                <input type="range" min={0.3} max={0.95} step={0.01} disabled={!draft.kiosk.antiSpoof} className="w-full accent-[var(--brand)]" value={draft.kiosk.antiSpoofThreshold} onChange={(e) => up((s) => (s.kiosk.antiSpoofThreshold = Number(e.target.value)))} />
              </Field>
            </div>
            <div className="rounded-xl border border-line p-4">
              <span className="block text-[13.5px] font-semibold text-ink">Lớp 2 · Xác thực chủ động (tại kiosk)</span>
              <span className="mb-3 block text-xs text-mut">MediaPipe Face Landmarker chạy trong trình duyệt kiosk (~30 khung/giây), yêu cầu nhân viên thực hiện một động tác trước khi ghi công. Ảnh và video phát lại không vượt qua được thử thách ngẫu nhiên.</span>
              <div className="grid gap-2">
                {(
                  [
                    { v: "off", l: "Tắt", d: "Chỉ dựa vào lớp 1. Nhanh nhất, kém an toàn nhất." },
                    { v: "blink", l: "Chớp mắt", d: "Yêu cầu chớp mắt một lần. Cân bằng tốc độ và an toàn (khuyến nghị)." },
                    { v: "challenge", l: "Thử thách ngẫu nhiên", d: "Chớp mắt hoặc quay đầu trái/phải, chọn ngẫu nhiên mỗi lượt. Chống video phát lại." },
                  ] as { v: Settings["kiosk"]["liveness"]; l: string; d: string }[]
                ).map((o) => (
                  <label key={o.v} className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 transition-colors ${draft.kiosk.liveness === o.v ? "border-brand bg-brand-soft" : "border-line hover:border-line-strong"}`}>
                    <input type="radio" name="liveness" className="mt-1 accent-[var(--brand)]" checked={draft.kiosk.liveness === o.v} onChange={() => up((s) => (s.kiosk.liveness = o.v))} />
                    <span>
                      <span className={`block text-[13px] font-semibold ${draft.kiosk.liveness === o.v ? "text-brand" : "text-ink"}`}>{o.l}</span>
                      <span className="block text-xs text-mut">{o.d}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </Card>

        {/* lịch làm việc */}
        <Card className="rise-1" title="Lịch làm việc" sub="Ngày không chọn và ngày lễ không tính vắng">
          <div className="mb-4 flex flex-wrap gap-2">
            {WEEKDAY_LONG.map((w, i) => {
              const on = draft.workDays.includes(i);
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => up((s) => (s.workDays = on ? s.workDays.filter((d) => d !== i) : [...s.workDays, i].sort()))}
                  className={`rounded-lg border px-3 py-1.5 text-[13px] font-semibold transition-colors ${on ? "border-brand bg-brand-soft text-brand" : "border-line text-mut hover:border-line-strong"}`}
                >
                  {w}
                </button>
              );
            })}
          </div>
          <span className="label">Ngày lễ</span>
          <ul className="mb-3 divide-y divide-line rounded-xl border border-line">
            {draft.holidays.length === 0 && <li className="px-3 py-2 text-xs text-mut">Chưa có ngày lễ nào.</li>}
            {[...draft.holidays].sort((a, b) => a.date.localeCompare(b.date)).map((h) => (
              <li key={h.date} className="flex items-center gap-3 px-3 py-2 text-[13px]">
                <span className="num w-[90px] text-ink-2">{fmtDate(h.date)}</span>
                <span className="flex-1 font-medium text-ink">{h.name}</span>
                <button onClick={() => up((s) => (s.holidays = s.holidays.filter((x) => x.date !== h.date)))} className="btn btn-ghost btn-icon btn-sm text-mut hover:text-bad" aria-label="Xoá"><Icon name="x" size={14} /></button>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <input type="date" className="input w-[150px]" value={newHoliday.date} onChange={(e) => setNewHoliday((h) => ({ ...h, date: e.target.value }))} />
            <input className="input flex-1" placeholder="Tên ngày lễ" value={newHoliday.name} onChange={(e) => setNewHoliday((h) => ({ ...h, name: e.target.value }))} />
            <button
              disabled={!newHoliday.name.trim() || !newHoliday.date}
              onClick={() => {
                up((s) => (s.holidays = [...s.holidays.filter((x) => x.date !== newHoliday.date), { date: newHoliday.date, name: newHoliday.name.trim() }]));
                setNewHoliday({ date: toISODate(), name: "" });
              }}
              className="btn"
            >
              <Icon name="plus" size={15} /> Thêm
            </button>
          </div>
        </Card>

        {/* phòng ban */}
        <Card className="rise-2" title="Phòng ban" sub="Dùng để lọc báo cáo và phân nhóm">
          <div className="mb-3 flex flex-wrap gap-2">
            {draft.departments.map((d) => (
              <span key={d} className="pill pill-neutral !py-1.5 !pl-3 !pr-1.5 text-[13px]">
                {d}
                <button onClick={() => up((s) => (s.departments = s.departments.filter((x) => x !== d)))} className="ml-1 grid h-5 w-5 place-items-center rounded-full hover:bg-bad-soft hover:text-bad" aria-label={`Xoá ${d}`}><Icon name="x" size={12} /></button>
              </span>
            ))}
            {draft.departments.length === 0 && <span className="text-xs text-mut">Chưa có phòng ban.</span>}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const v = newDept.trim();
              if (!v || draft.departments.includes(v)) return;
              up((s) => s.departments.push(v));
              setNewDept("");
            }}
          >
            <input className="input flex-1" placeholder="Tên phòng ban mới" value={newDept} onChange={(e) => setNewDept(e.target.value)} />
            <button type="submit" disabled={!newDept.trim()} className="btn"><Icon name="plus" size={15} /> Thêm</button>
          </form>
          <p className="mt-2 text-xs text-mut">Xoá phòng ban không ảnh hưởng nhân viên đã gán; họ vẫn giữ tên phòng ban cũ.</p>
        </Card>

        {/* ca làm việc */}
        <Card className="rise-2 lg:col-span-2" title="Ca làm việc" sub="Giờ chuẩn để tính đi muộn, về sớm, tăng ca" padded={false}
          actions={
            <button
              onClick={() =>
                up((s) =>
                  s.shifts.push({ id: Math.random().toString(36).slice(2, 8), name: "Ca mới", start: "08:00", end: "17:00", graceLateMin: 5, earlyLeaveGraceMin: 0, breakMin: 60, overtimeAfterMin: 30 })
                )
              }
              className="btn btn-sm"
            >
              <Icon name="plus" size={15} /> Thêm ca
            </button>
          }
        >
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Mặc định</th><th>Tên ca</th><th>Bắt đầu</th><th>Kết thúc</th><th>Cho phép muộn (phút)</th><th>Cho phép sớm (phút)</th><th>Nghỉ giữa ca (phút)</th><th>Tăng ca từ (phút)</th><th />
                </tr>
              </thead>
              <tbody>
                {draft.shifts.map((sh, i) => {
                  const set = <K extends keyof Shift>(k: K, v: Shift[K]) => up((s) => ((s.shifts[i] as Shift)[k] = v));
                  return (
                    <tr key={sh.id}>
                      <td><input type="radio" name="defaultShift" className="accent-[var(--brand)]" checked={draft.defaultShiftId === sh.id} onChange={() => up((s) => (s.defaultShiftId = sh.id))} /></td>
                      <td><input className="input min-w-[140px]" value={sh.name} onChange={(e) => set("name", e.target.value)} /></td>
                      <td><input type="time" className="input w-[110px]" value={sh.start} onChange={(e) => set("start", e.target.value)} /></td>
                      <td><input type="time" className="input w-[110px]" value={sh.end} onChange={(e) => set("end", e.target.value)} /></td>
                      <td><input type="number" min={0} className="input w-[90px]" value={sh.graceLateMin} onChange={(e) => set("graceLateMin", Number(e.target.value))} /></td>
                      <td><input type="number" min={0} className="input w-[90px]" value={sh.earlyLeaveGraceMin} onChange={(e) => set("earlyLeaveGraceMin", Number(e.target.value))} /></td>
                      <td><input type="number" min={0} className="input w-[90px]" value={sh.breakMin} onChange={(e) => set("breakMin", Number(e.target.value))} /></td>
                      <td><input type="number" min={0} className="input w-[90px]" value={sh.overtimeAfterMin} onChange={(e) => set("overtimeAfterMin", Number(e.target.value))} /></td>
                      <td>
                        <button
                          disabled={draft.shifts.length <= 1}
                          onClick={() => up((s) => (s.shifts = s.shifts.filter((x) => x.id !== sh.id)))}
                          className="btn btn-ghost btn-icon btn-sm text-mut hover:text-bad"
                          aria-label="Xoá ca"
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-3 text-xs text-mut">
            Nhân viên gán ca đã xoá sẽ tự dùng ca mặc định. Công = 1 khi làm ≥ 50% thời lượng ca, = 0,5 khi ít hơn hoặc thiếu giờ vào/ra.
          </p>
        </Card>

        {/* dữ liệu */}
        {role === "admin" && <Card className="rise-3 lg:col-span-2" title="Dữ liệu" sub="Sao lưu và dọn dẹp (chỉ quản trị viên)">
          <div className="flex flex-wrap gap-2">
            <button onClick={() => void backup()} className="btn"><Icon name="download" size={16} /> Tải bản sao lưu (JSON)</button>
            <ConfirmButton className="btn btn-danger" confirmLabel="Bấm lần nữa — xoá toàn bộ nhật ký chấm công" onConfirm={() => void clearEvents().then(() => toast.push("ok", "Đã xoá toàn bộ nhật ký chấm công")).catch((e) => toast.push("err", e.message))}>
              <Icon name="trash" size={16} /> Xoá toàn bộ nhật ký chấm công
            </ConfirmButton>
          </div>
          <p className="mt-3 text-xs text-mut">Bản sao lưu gồm cài đặt, nhân viên (kèm dữ liệu khuôn mặt), nhật ký và đơn từ. Lưu ở nơi an toàn — đây là dữ liệu cá nhân.</p>
        </Card>}
      </div>

      {/* thanh lưu */}
      <div className={`fixed inset-x-0 bottom-0 z-40 transition-transform lg:left-[256px] ${dirty ? "translate-y-0" : "translate-y-full"}`}>
        <div className="mx-auto flex max-w-[1400px] items-center gap-3 border-t border-line bg-surface/95 px-6 py-3 backdrop-blur-md">
          <Icon name="alert" size={16} className="text-warn" />
          <span className="flex-1 text-[13px] text-ink">Bạn có thay đổi chưa lưu.</span>
          <button onClick={() => setDraft(structuredClone(remote))} className="btn btn-ghost">Huỷ</button>
          <button onClick={() => void save()} disabled={busy} className="btn btn-primary">{busy ? <Spinner /> : <Icon name="check" size={16} />} Lưu thay đổi</button>
        </div>
      </div>
    </div>
  );
}
