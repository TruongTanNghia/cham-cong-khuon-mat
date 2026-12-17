"use client";

import Link from "next/link";
import { useState } from "react";
import { fetchDashboard, snapshotUrl } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtClock, fmtDayMonth, fmtLongDate, fmtMinutes, fmtRelative, WEEKDAY_SHORT } from "@/lib/format";
import type { Dashboard } from "@/lib/types";
import { Avatar, Card, EmptyState, ErrorBox, Icon, PageHeader, Pill, Skeleton, Stat, StatusPill } from "@/components/ui";

export default function DashboardView() {
  const dash = useApi(fetchDashboard, [], 10000);
  const d = dash.data;

  return (
    <div>
      <PageHeader
        eyebrow={d ? fmtLongDate(d.date) : "Hôm nay"}
        title={
          <>
            Tổng quan <span className="text-brand">chấm công</span>
          </>
        }
        desc={
          d &&
          (d.holiday ? (
            <>Hôm nay là ngày lễ <b className="text-ink">{d.holiday}</b> — không tính vắng mặt.</>
          ) : !d.isWorkDay ? (
            <>Hôm nay là ngày nghỉ theo lịch công ty — không tính vắng mặt.</>
          ) : (
            <>Theo dõi hiện diện theo thời gian thực. Số liệu tự cập nhật mỗi 10 giây.</>
          ))
        }
        actions={
          <>
            <Link href="/kiosk" className="btn btn-primary">
              <Icon name="kiosk" size={16} /> Mở kiosk
            </Link>
            <Link href="/bang-cong" className="btn">
              <Icon name="calendar" size={16} /> Bảng công
            </Link>
          </>
        }
      />

      {dash.error && <div className="mb-5"><ErrorBox>{dash.error}</ErrorBox></div>}

      {/* KPI */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {!d ? (
          Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[92px]" />)
        ) : (
          <>
            <Stat className="rise" icon="users" label="Nhân sự" value={d.totals.employees} sub="đang làm việc" />
            <Stat className="rise-1" icon="check" tone="good" label="Có mặt" value={d.totals.present} sub={d.totals.employees ? `${Math.round((d.totals.present / d.totals.employees) * 100)}% quân số` : "—"} />
            <Stat className="rise-1" icon="clock" tone="warn" label="Đi muộn" value={d.totals.late} sub={d.totals.early ? `${d.totals.early} về sớm` : "không ai về sớm"} />
            <Stat className="rise-2" icon="alert" tone="bad" label="Vắng" value={d.totals.absent} sub={d.totals.notYet ? `${d.totals.notYet} chưa tới giờ` : "không phép"} />
            <Stat className="rise-2" icon="inbox" tone="brand" label="Nghỉ phép" value={d.totals.leave} sub="có đơn duyệt" />
            <Stat className="rise-3" icon="login" tone="info" label="Đang làm việc" value={d.totals.working} sub={`${d.totals.checkedOut} đã ra ca`} />
          </>
        )}
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <Card className="rise-2" title="Xu hướng 7 ngày làm việc" sub="Đúng giờ · Đi muộn · Vắng không phép, theo ngày">
            {!d ? <Skeleton className="h-56" /> : <TrendChart data={d.trend} />}
          </Card>

          <Card className="rise-3" title="Hiện diện hôm nay" sub="Danh sách toàn bộ nhân viên và trạng thái" padded={false}>
            {!d ? (
              <Skeleton className="m-4 h-40" />
            ) : d.today.length === 0 ? (
              <EmptyState icon="users" title="Chưa có nhân viên" desc="Thêm nhân viên và đăng ký khuôn mặt để bắt đầu." action={<Link href="/nhan-vien" className="btn btn-primary">Thêm nhân viên</Link>} />
            ) : (
              <div className="max-h-[420px] overflow-auto">
                <table className="table">
                  <thead>
                    <tr><th>Nhân viên</th><th>Phòng ban</th><th>Vào</th><th>Ra</th><th>Trạng thái</th></tr>
                  </thead>
                  <tbody>
                    {[...d.today]
                      .sort((a, b) => rank(a.record.status) - rank(b.record.status))
                      .map(({ employee: e, record: r }) => (
                        <tr key={e.id}>
                          <td>
                            <Link href={`/nhan-vien/${e.id}`} className="flex items-center gap-2.5 hover:text-brand">
                              <Avatar name={e.name} src={e.thumb} size={30} />
                              <span>
                                <span className="block font-semibold text-ink">{e.name}</span>
                                <span className="num block text-[11px] text-mut">{e.code}</span>
                              </span>
                            </Link>
                          </td>
                          <td className="text-ink-2">{e.department || "—"}</td>
                          <td className="num">{fmtClock(r.checkIn)}{r.lateMinutes > 0 && !r.excused && <span className="ml-1 text-[11px] text-warn">+{fmtMinutes(r.lateMinutes)}</span>}</td>
                          <td className="num">{fmtClock(r.checkOut)}{r.earlyMinutes > 0 && <span className="ml-1 text-[11px] text-warn">−{fmtMinutes(r.earlyMinutes)}</span>}</td>
                          <td><StatusPill status={r.status} excused={r.excused} /></td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          {d && d.spoofAlertsToday > 0 && (
            <Link href="/nhat-ky#canh-bao" className="rise-2 flex items-center gap-3 rounded-2xl border border-bad/30 bg-bad-soft px-4 py-3 transition-colors hover:border-bad">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-surface text-bad"><Icon name="alert" size={18} /></span>
              <span className="flex-1 text-[13.5px] text-ink">
                <b>{d.spoofAlertsToday} lượt</b> nghi giả mạo bị chặn hôm nay
              </span>
              <Icon name="chevron-right" size={16} className="text-mut" />
            </Link>
          )}

          {d && d.pendingRequests > 0 && (
            <Link href="/don-tu" className="rise-2 flex items-center gap-3 rounded-2xl border border-warn/30 bg-warn-soft px-4 py-3 transition-colors hover:border-warn">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-surface text-warn"><Icon name="inbox" size={18} /></span>
              <span className="flex-1 text-[13.5px] text-ink">
                <b>{d.pendingRequests} đơn</b> đang chờ duyệt
              </span>
              <Icon name="chevron-right" size={16} className="text-mut" />
            </Link>
          )}

          <Card className="rise-3" title="Theo phòng ban" sub="Có mặt / tổng số">
            {!d ? (
              <Skeleton className="h-40" />
            ) : d.byDepartment.length === 0 ? (
              <p className="text-sm text-mut">Chưa có dữ liệu.</p>
            ) : (
              <ul className="space-y-3">
                {d.byDepartment.map((dep) => {
                  const p = dep.total ? dep.present / dep.total : 0;
                  return (
                    <li key={dep.name}>
                      <div className="mb-1 flex items-center justify-between text-[13px]">
                        <span className="font-medium text-ink">{dep.name}</span>
                        <span className="num text-ink-2">
                          {dep.present}/{dep.total}
                          {dep.late > 0 && <span className="ml-2 text-warn">{dep.late} muộn</span>}
                          {dep.absent > 0 && <span className="ml-2 text-bad">{dep.absent} vắng</span>}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-surface-3">
                        <div className="h-full rounded-full bg-brand transition-all duration-700" style={{ width: `${p * 100}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card className="rise-4" title="Hoạt động gần đây" sub="Sự kiện chấm công mới nhất" padded={false}
            actions={<Link href="/nhat-ky" className="btn btn-ghost btn-sm">Nhật ký</Link>}>
            {!d ? (
              <Skeleton className="m-4 h-40" />
            ) : d.recent.length === 0 ? (
              <EmptyState icon="clock" title="Chưa có lượt chấm công" desc="Mở kiosk để nhân viên bắt đầu chấm công." />
            ) : (
              <ul className="divide-y divide-line">
                {d.recent.map((ev) => (
                  <li key={ev.id} className="flex items-center gap-3 px-5 py-2.5">
                    {ev.snapshot ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={snapshotUrl(ev.snapshot)!} alt="" className="h-9 w-9 rounded-lg object-cover" />
                    ) : (
                      <Avatar name={ev.employee?.name ?? "?"} src={ev.employee?.thumb} size={36} />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold text-ink">{ev.employee?.name ?? "Nhân viên đã xoá"}</div>
                      <div className="text-[11.5px] text-mut">{fmtDayMonth(ev.time)} · {fmtRelative(ev.time, d.serverTime)}</div>
                    </div>
                    <div className="text-right">
                      <Pill tone={ev.type === "in" ? "good" : "info"}>{ev.type === "in" ? "↓ Vào" : "↑ Ra"}</Pill>
                      <div className="num mt-0.5 text-[12px] text-ink-2">{fmtClock(ev.time)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

const ORDER = ["late_early", "late", "missing_in", "missing_out", "absent", "early", "working", "on_time", "leave", "future", "off"];
const rank = (s: string) => ORDER.indexOf(s);

/* ── biểu đồ cột chồng (SVG thuần) ─────────────────────────── */

function TrendChart({ data }: { data: Dashboard["trend"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 220;
  const padL = 28;
  const padB = 26;
  const padT = 18;
  const max = Math.max(1, ...data.map((t) => t.onTime + t.late + t.absent));
  const innerW = W - padL - 8;
  const innerH = H - padT - padB;
  const slot = innerW / Math.max(1, data.length);
  const barW = Math.min(44, slot * 0.56);
  const y = (v: number) => padT + innerH - (v / max) * innerH;
  const gridVals = niceTicks(max);
  const GAP = 2;

  const SERIES = [
    { key: "onTime", label: "Đúng giờ", color: "var(--good)" },
    { key: "late", label: "Đi muộn", color: "var(--warn)" },
    { key: "absent", label: "Vắng", color: "var(--bad)" },
  ] as const;

  const h = hover !== null ? data[hover] : null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-[12px] text-ink-2">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} /> {s.label}
          </span>
        ))}
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Biểu đồ hiện diện 7 ngày">
          {gridVals.map((g) => (
            <g key={g}>
              <line x1={padL} x2={W - 8} y1={y(g)} y2={y(g)} stroke="var(--line)" strokeWidth="1" />
              <text x={padL - 6} y={y(g) + 3.5} textAnchor="end" fontSize="10" fill="var(--mut)" className="num">{g}</text>
            </g>
          ))}
          <line x1={padL} x2={W - 8} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" />
          {data.map((t, i) => {
            const cx = padL + slot * i + slot / 2;
            const x = cx - barW / 2;
            let cursor = 0;
            const total = t.onTime + t.late + t.absent;
            const segs = SERIES.map((s) => {
              const v = t[s.key];
              const y0 = y(cursor + v);
              const y1 = y(cursor);
              cursor += v;
              return { ...s, v, y0, y1 };
            });
            const dim = hover !== null && hover !== i;
            return (
              <g key={t.date} opacity={dim ? 0.45 : 1} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={padL + slot * i} y={padT} width={slot} height={innerH} fill="transparent" />
                {segs.map((s) =>
                  s.v > 0 ? (
                    <rect key={s.key} x={x} y={s.y0 + (s.y1 - s.y0 > GAP ? GAP / 2 : 0)} width={barW} height={Math.max(1, s.y1 - s.y0 - GAP)} rx="3" fill={s.color} />
                  ) : null
                )}
                {total > 0 && (
                  <text x={cx} y={y(total) - 5} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--ink-2)" className="num">{total}</text>
                )}
                <text x={cx} y={H - 10} textAnchor="middle" fontSize="11" fill="var(--mut)">
                  {WEEKDAY_SHORT[t.weekday]} {fmtDayMonth(t.date)}
                </text>
              </g>
            );
          })}
        </svg>
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 w-[170px] -translate-x-1/2 rounded-xl border border-line bg-surface p-3 text-[12px] shadow-float"
            style={{ left: `${((padL + slot * hover + slot / 2) / W) * 100}%` }}
          >
            <div className="mb-1.5 font-semibold text-ink">{WEEKDAY_SHORT[h.weekday]}, {fmtDayMonth(h.date)}</div>
            {SERIES.map((s) => (
              <div key={s.key} className="flex items-center justify-between py-0.5 text-ink-2">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />{s.label}</span>
                <b className="num text-ink">{h[s.key]}</b>
              </div>
            ))}
            {h.leave > 0 && <div className="mt-1 border-t border-line pt-1 text-mut">Nghỉ phép: {h.leave}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

function niceTicks(max: number): number[] {
  const step = max <= 5 ? 1 : max <= 10 ? 2 : max <= 25 ? 5 : max <= 50 ? 10 : Math.ceil(max / 5 / 10) * 10;
  const out: number[] = [];
  for (let v = step; v <= max; v += step) out.push(v);
  return out;
}
