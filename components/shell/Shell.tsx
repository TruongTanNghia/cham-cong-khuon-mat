"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApi, useClock, useTheme } from "@/lib/hooks";
import { fetchHealth, fetchRequests, logoUrl } from "@/lib/api";
import { fmtClock, fmtLongDate } from "@/lib/format";
import type { Company, Role } from "@/lib/types";
import { Avatar, Icon, Skeleton, type IconName } from "@/components/ui";
import { useAuth } from "@/components/auth/AuthProvider";
import PasswordModal from "@/components/auth/PasswordModal";

type NavItem = { href: string; label: string; icon: IconName; roles: Role[]; badge?: "requests"; section: "work" | "admin" };

const NAV: NavItem[] = [
  { href: "/", label: "Tổng quan", icon: "dashboard", roles: ["admin", "hr", "manager"], section: "work" },
  { href: "/toi", label: "Của tôi", icon: "user", roles: ["manager", "employee"], section: "work" },
  { href: "/nhan-vien", label: "Nhân viên", icon: "users", roles: ["admin", "hr", "manager"], section: "work" },
  { href: "/bang-cong", label: "Bảng công", icon: "calendar", roles: ["admin", "hr", "manager"], section: "work" },
  { href: "/nhat-ky", label: "Nhật ký chấm công", icon: "list", roles: ["admin", "hr", "manager"], section: "work" },
  { href: "/don-tu", label: "Đơn từ", icon: "inbox", roles: ["admin", "hr", "manager", "employee"], badge: "requests", section: "work" },
  { href: "/cai-dat", label: "Cài đặt", icon: "settings", roles: ["admin", "hr"], section: "admin" },
  { href: "/nhat-ky-he-thong", label: "Nhật ký hệ thống", icon: "filter", roles: ["admin", "hr"], section: "admin" },
];

/** Trang đích mặc định theo vai trò */
export const homeFor = (role: Role | null) => (role === "employee" ? "/toi" : "/");

export function BrandMark({ company, size = 40, className = "" }: { company?: Company | null; size?: number; className?: string }) {
  const src = logoUrl(company?.logo);
  if (src) {
    return (
      <span className={`grid shrink-0 place-items-center overflow-hidden rounded-xl bg-white ${className}`} style={{ width: size, height: size }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={company?.name ?? "Logo"} className="h-full w-full object-contain p-0.5" />
      </span>
    );
  }
  return (
    <span className={`grid shrink-0 place-items-center rounded-xl bg-[#3fb48a] font-display font-extrabold text-[#06110c] ${className}`} style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {company?.shortName?.slice(0, 2).toUpperCase() || "ĐM"}
    </span>
  );
}

function Logo({ company, href }: { company?: Company | null; href: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 px-2">
      <BrandMark company={company} size={44} />
      <span className="min-w-0">
        <span className="block font-display text-[14px] font-bold leading-[1.15] text-white">{company?.name || "ĐIỂM MẶT"}</span>
        <span className="block text-[11px] leading-tight text-sidebar-mut">Hệ thống chấm công khuôn mặt</span>
      </span>
    </Link>
  );
}

function SidebarContent({ pending, company, onNavigate }: { pending: number; company?: Company | null; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { me, role, canView, logout } = useAuth();
  const items = NAV.filter((n) => role && n.roles.includes(role));
  const work = items.filter((n) => n.section === "work");
  const admin = items.filter((n) => n.section === "admin");

  const renderItem = (n: NavItem) => {
    const active = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
    return (
      <Link key={n.href} href={n.href} onClick={onNavigate} className={`nav-item ${active ? "active" : ""}`}>
        <Icon name={n.icon} className="nav-ico" />
        <span className="flex-1">{n.label}</span>
        {n.badge === "requests" && pending > 0 && canView && (
          <span className="num rounded-full bg-[#f0b429] px-1.5 py-0.5 text-[10.5px] font-bold text-[#1a1200]">{pending}</span>
        )}
      </Link>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="px-3 pb-5 pt-5">
        <Logo company={company} href={homeFor(role)} />
      </div>

      {canView && (
        <div className="px-3">
          <Link
            href="/kiosk"
            onClick={onNavigate}
            className="group flex items-center gap-3 rounded-xl border border-[#3fb48a]/30 bg-[#3fb48a]/10 px-3 py-2.5 text-[13.5px] font-semibold text-white transition-colors hover:bg-[#3fb48a]/20"
          >
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#3fb48a] text-[#06110c]">
              <Icon name="kiosk" size={17} />
            </span>
            <span className="flex-1">
              Mở Kiosk chấm công
              <span className="block text-[11px] font-normal text-sidebar-mut">Màn hình camera tại cổng</span>
            </span>
            <Icon name="external" size={14} className="text-sidebar-mut group-hover:text-white" />
          </Link>
        </div>
      )}

      <nav className="mt-5 flex-1 space-y-0.5 px-3">
        <div className="eyebrow mb-2 px-3 !text-sidebar-mut">{role === "employee" ? "Cá nhân" : "Nghiệp vụ"}</div>
        {work.map(renderItem)}
        {admin.length > 0 && (
          <>
            <div className="eyebrow mb-2 mt-5 px-3 !text-sidebar-mut">Quản trị</div>
            {admin.map(renderItem)}
          </>
        )}
      </nav>

      <div className="border-t border-[var(--sidebar-line)] p-4">
        <div className="flex items-center gap-3">
          <Avatar name={me?.user.name || me?.user.username || "?"} src={me?.employee?.thumb} size={36} className="!bg-white/10 !text-white" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold text-white">{me?.user.name || me?.user.username}</div>
            <div className="truncate text-[11px] text-sidebar-mut">
              {me?.user.roleLabel}
              {me?.department ? ` · ${me.department}` : ""}
            </div>
          </div>
          <button onClick={() => void logout()} className="text-sidebar-mut hover:text-white" title="Đăng xuất" aria-label="Đăng xuất">
            <Icon name="logout" size={16} />
          </button>
        </div>
        <p className="mt-3 text-[10.5px] leading-snug text-sidebar-mut">
          {company?.legalName ? `© ${company.legalName}` : "Dữ liệu lưu nội bộ"}
          {company?.taxCode && <> · MST {company.taxCode}</>}
        </p>
      </div>
    </div>
  );
}

function UserMenu() {
  const { me, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  if (!me) return null;
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-xl border border-line bg-surface px-2 py-1 hover:bg-surface-2" aria-haspopup="menu" aria-expanded={open}>
        <Avatar name={me.user.name || me.user.username} src={me.employee?.thumb} size={28} />
        <span className="hidden text-left sm:block">
          <span className="block text-[12.5px] font-semibold leading-tight text-ink">{me.user.name || me.user.username}</span>
          <span className="block text-[10.5px] leading-tight text-mut">{me.user.roleLabel}</span>
        </span>
        <Icon name="chevron-right" size={14} className={`text-mut transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <div role="menu" className="pop absolute right-0 mt-2 w-56 overflow-hidden rounded-xl border border-line bg-surface shadow-float">
          <div className="border-b border-line px-3.5 py-2.5">
            <div className="text-[13px] font-semibold text-ink">{me.user.name || me.user.username}</div>
            <div className="num text-[11px] text-mut">@{me.user.username}{me.employee ? ` · ${me.employee.code}` : ""}</div>
          </div>
          {me.employee && (
            <Link href="/toi" onClick={() => setOpen(false)} className="flex items-center gap-2 px-3.5 py-2.5 text-[13px] text-ink hover:bg-surface-2">
              <Icon name="user" size={15} /> Bảng công của tôi
            </Link>
          )}
          <button onClick={() => { setOpen(false); setPw(true); }} className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-[13px] text-ink hover:bg-surface-2">
            <Icon name="settings" size={15} /> Đổi mật khẩu
          </button>
          <button onClick={() => void logout()} className="flex w-full items-center gap-2 border-t border-line px-3.5 py-2.5 text-left text-[13px] text-bad hover:bg-bad-soft">
            <Icon name="logout" size={15} /> Đăng xuất
          </button>
        </div>
      )}
      <PasswordModal open={pw} onClose={() => setPw(false)} />
    </div>
  );
}

function Topbar({ onMenu, backendOk, engine }: { onMenu: () => void; backendOk: boolean | null; engine?: string }) {
  const { dark, toggle } = useTheme();
  const now = useClock();
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-line bg-surface/85 px-4 backdrop-blur-md sm:px-6">
      <button onClick={onMenu} className="btn btn-ghost btn-icon lg:hidden" aria-label="Mở menu">
        <Icon name="menu" />
      </button>
      <div className="hidden min-w-0 sm:block">
        <div className="truncate text-[13px] font-medium text-ink">{now ? fmtLongDate(now) : " "}</div>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <span
          className={`hidden items-center gap-2 rounded-full border px-2.5 py-1 text-[11.5px] font-medium md:inline-flex ${
            backendOk === null ? "border-line text-mut" : backendOk ? "border-good/30 bg-good-soft text-good" : "border-bad/40 bg-bad-soft text-bad"
          }`}
          title={engine}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${backendOk ? "bg-good" : backendOk === null ? "bg-mut" : "bg-bad"}`} />
          {backendOk === null ? "Đang kết nối…" : backendOk ? "Máy chủ sẵn sàng" : "Mất kết nối máy chủ"}
        </span>
        <span className="num hidden rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[13px] font-semibold text-ink sm:inline-block">
          {now ? fmtClock(now, true) : "--:--:--"}
        </span>
        <button onClick={toggle} className="btn btn-ghost btn-icon" aria-label={dark ? "Chuyển nền sáng" : "Chuyển nền tối"} title={dark ? "Nền sáng" : "Nền tối"}>
          <Icon name={dark ? "sun" : "moon"} />
        </button>
        <UserMenu />
      </div>
    </header>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const { me, loading, offline, role, canView, refresh } = useAuth();

  const health = useApi(fetchHealth, [], 15000);
  const pending = useApi(() => (canView ? fetchRequests("pending") : Promise.resolve([])), [canView], 30000);
  const backendOk = health.loading && !health.data ? null : !health.error;

  // chưa đăng nhập → trang đăng nhập (nhớ trang đang mở)
  useEffect(() => {
    if (!loading && !me && !offline) router.replace(`/dang-nhap${pathname && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : ""}`);
  }, [loading, me, offline, pathname, router]);

  // vào trang không thuộc vai trò → về trang mặc định
  useEffect(() => {
    if (!me || !role) return;
    const item = NAV.find((n) => (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)));
    if (item && !item.roles.includes(role)) router.replace(homeFor(role));
  }, [me, role, pathname, router]);

  if (offline) {
    return (
      <div className="grid min-h-screen place-items-center bg-bg p-6">
        <div className="card max-w-md p-6 text-center">
          <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-bad-soft text-bad"><Icon name="alert" size={22} /></span>
          <h1 className="font-display text-xl font-bold text-ink">Không kết nối được máy chủ</h1>
          <p className="mt-1 text-[13px] text-mut">{offline}</p>
          <button onClick={() => location.reload()} className="btn btn-primary mt-4"><Icon name="refresh" size={16} /> Thử lại</button>
        </div>
      </div>
    );
  }

  if (loading || !me) {
    return (
      <div className="flex min-h-screen">
        <div className="hidden w-[256px] bg-sidebar lg:block" />
        <div className="flex-1 p-8">
          <Skeleton className="mb-6 h-8 w-1/3" />
          <div className="grid gap-3 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-[256px] shrink-0 bg-sidebar lg:block">
        <SidebarContent pending={pending.data?.length ?? 0} company={health.data?.company} />
      </aside>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[280px] bg-sidebar shadow-float">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-4 text-sidebar-mut hover:text-white" aria-label="Đóng menu">
              <Icon name="x" />
            </button>
            <SidebarContent pending={pending.data?.length ?? 0} company={health.data?.company} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onMenu={() => setOpen(true)} backendOk={backendOk} engine={health.data?.engine} />
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>

      {/* buộc đổi mật khẩu mặc định */}
      <PasswordModal open={!!me.user.mustChangePassword} forced onClose={() => {}} onChanged={() => void refresh()} />
    </div>
  );
}
