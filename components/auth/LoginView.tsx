"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { fetchHealth, login, logoUrl } from "@/lib/api";
import { useApi, useTheme } from "@/lib/hooks";
import { fmtDate } from "@/lib/format";
import { Field, Icon, Spinner } from "@/components/ui";
import { useAuth } from "./AuthProvider";

export default function LoginView() {
  const router = useRouter();
  const params = useSearchParams();
  const auth = useAuth();
  const health = useApi(fetchHealth, [], 30000);
  const { dark, toggle } = useTheme();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const company = health.data?.company;
  const next = params.get("next") || null;

  // đã đăng nhập rồi thì đi thẳng vào hệ thống
  useEffect(() => {
    if (!auth.loading && auth.me) router.replace(next ?? (auth.me.user.role === "employee" ? "/toi" : "/"));
  }, [auth.loading, auth.me, next, router]);

  const submit = async () => {
    if (!username.trim() || !password) return setErr("Nhập tên đăng nhập và mật khẩu");
    setBusy(true);
    setErr(null);
    try {
      const me = await login(username.trim(), password);
      auth.setMe(me);
      router.replace(next ?? (me.user.role === "employee" ? "/toi" : "/"));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const logo = logoUrl(company?.logo);

  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* ── panel thương hiệu ── */}
      <aside className="relative hidden overflow-hidden bg-sidebar text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute -right-32 -top-32 h-[420px] w-[420px] rounded-full bg-[#3fb48a]/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -left-20 h-[380px] w-[380px] rounded-full bg-[#3fb48a]/10 blur-3xl" />
        <div className="relative flex items-center gap-4">
          {logo ? (
            <span className="grid h-14 w-14 place-items-center overflow-hidden rounded-2xl bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logo} alt="" className="h-full w-full object-contain p-1" />
            </span>
          ) : (
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[#3fb48a] font-display text-xl font-extrabold text-[#06110c]">{company?.shortName ?? "ĐM"}</span>
          )}
          <div>
            <div className="font-display text-[20px] font-bold leading-tight">{company?.name ?? "ĐIỂM MẶT"}</div>
            <div className="text-[12.5px] text-sidebar-mut">{company?.intlName || "Hệ thống chấm công khuôn mặt"}</div>
          </div>
        </div>

        <div className="relative max-w-md">
          <div className="eyebrow mb-3 !text-[#3fb48a]">Hệ thống chấm công nội bộ</div>
          <h1 className="font-display text-[40px] font-extrabold leading-[1.08] tracking-tight">
            Nhận diện khuôn mặt,
            <br />
            tính công <span className="text-[#3fb48a]">chuẩn xác</span>,
            <br />
            dữ liệu ở lại trong công ty.
          </h1>
          <ul className="mt-7 space-y-2.5 text-[13.5px] text-white/70">
            {[
              "Kiosk chấm công chống giả mạo 2 lớp (ảnh in, màn hình, video)",
              "Bảng công tự động theo ca, đơn từ duyệt trực tuyến, chốt công tháng",
              "Phân quyền Quản trị · Nhân sự · Trưởng phòng · Nhân viên",
              "Xuất Excel đúng mẫu doanh nghiệp, nhật ký thao tác đầy đủ",
            ].map((t) => (
              <li key={t} className="flex items-start gap-2.5">
                <span className="mt-0.5 grid h-4.5 w-4.5 shrink-0 place-items-center rounded-full bg-[#3fb48a]/20 text-[#3fb48a]" style={{ width: 18, height: 18 }}>
                  <Icon name="check" size={11} />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative text-[11.5px] leading-relaxed text-sidebar-mut">
          {company?.legalName && <div className="font-semibold text-white/80">{company.legalName}</div>}
          {company?.taxCode && <div>Mã số thuế: {company.taxCode}{company.foundedDate ? ` · Hoạt động từ ${fmtDate(company.foundedDate)}` : ""}</div>}
          {company?.address && <div>{company.address}</div>}
          {(company?.phone || company?.email || company?.website) && (
            <div>{[company.phone, company.email, company.website].filter(Boolean).join(" · ")}</div>
          )}
        </div>
      </aside>

      {/* ── form ── */}
      <main className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            {logo ? (
              <span className="grid h-11 w-11 place-items-center overflow-hidden rounded-xl bg-white shadow-card">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={logo} alt="" className="h-full w-full object-contain p-0.5" />
              </span>
            ) : null}
            <div>
              <div className="font-display text-[16px] font-bold text-ink">{company?.name ?? "ĐIỂM MẶT"}</div>
              <div className="text-xs text-mut">Hệ thống chấm công khuôn mặt</div>
            </div>
          </div>

          <div className="rise card p-7">
            <h2 className="font-display text-[24px] font-bold text-ink">Đăng nhập</h2>
            <p className="mt-1 text-[13px] text-mut">Dùng tài khoản do Nhân sự cấp. Nhân viên đăng nhập bằng mã nhân viên.</p>

            {health.error && (
              <div className="mt-4 rounded-xl border border-bad/30 bg-bad-soft px-3 py-2 text-[12.5px] text-bad">{health.error}</div>
            )}

            <form
              className="mt-5 grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <Field label="Tên đăng nhập">
                <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus placeholder="vd: admin hoặc nv001" />
              </Field>
              <Field label="Mật khẩu">
                <input type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="••••••••" />
              </Field>
              {err && <p className="text-[12.5px] text-bad">{err}</p>}
              <button type="submit" disabled={busy} className="btn btn-primary btn-lg w-full">
                {busy ? <Spinner /> : <Icon name="login" size={18} />} Đăng nhập
              </button>
            </form>

            {health.data?.setupHint && (
              <div className="mt-5 rounded-xl border border-warn/30 bg-warn-soft px-3.5 py-3 text-[12.5px] text-ink">
                <b>Thiết lập lần đầu:</b> tài khoản quản trị mặc định <code className="num">admin</code> / <code className="num">admin123</code>. Hệ thống sẽ yêu cầu đổi mật khẩu ngay sau khi đăng nhập.
              </div>
            )}
          </div>

          <div className="mt-5 flex items-center justify-between text-[12px] text-mut">
            <span>Quên mật khẩu? Liên hệ Phòng Hành chính - Nhân sự.</span>
            <button onClick={toggle} className="btn btn-ghost btn-sm" aria-label="Đổi giao diện">
              <Icon name={dark ? "sun" : "moon"} size={15} />
            </button>
          </div>
          <p className="mt-6 text-center text-[11px] text-mut lg:hidden">
            {company?.legalName}{company?.taxCode ? ` · MST ${company.taxCode}` : ""}
          </p>
        </div>
      </main>
    </div>
  );
}
