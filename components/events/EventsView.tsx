"use client";

import Link from "next/link";
import { useState } from "react";
import { clearAlerts, clearEvents, deleteEvent, fetchAlerts, fetchEvents, snapshotUrl } from "@/lib/api";
import { useApi, useEmployees } from "@/lib/hooks";
import { downloadCsv, fmtClock, fmtDate, fmtDateTime, shiftDate, toISODate } from "@/lib/format";
import { SOURCE } from "@/lib/status";
import { CHALLENGE } from "@/lib/liveness";
import type { ChallengeKind } from "@/lib/types";
import type { EventType } from "@/lib/types";
import { Avatar, Card, ConfirmButton, EmptyState, ErrorBox, Icon, PageHeader, Pill, Skeleton, useToast } from "@/components/ui";
import ManualEventModal from "./ManualEventModal";
import { useAuth } from "@/components/auth/AuthProvider";

export default function EventsView() {
  const emps = useEmployees(true);
  const toast = useToast();
  const { canManage, role } = useAuth();
  const [from, setFrom] = useState(shiftDate(toISODate(), -6));
  const [to, setTo] = useState(toISODate());
  const [employeeId, setEmployeeId] = useState("");
  const [type, setType] = useState<EventType | "">("");
  const [source, setSource] = useState("");
  const [manual, setManual] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  const ev = useApi(() => fetchEvents({ from, to, employeeId, type, source, limit: 1000 }), [from, to, employeeId, type, source], 15000);
  const data = ev.data;

  const exportCsv = () => {
    if (!data) return;
    downloadCsv(
      `nhat-ky-cham-cong-${from}_${to}.csv`,
      ["Thời gian", "Mã NV", "Họ tên", "Phòng ban", "Loại", "Nguồn", "Độ khớp (%)", "Ghi chú"],
      data.events.map((e) => [fmtDateTime(e.time), e.employee?.code ?? "", e.employee?.name ?? "(đã xoá)", e.employee?.department ?? "", e.type === "in" ? "Vào" : "Ra", SOURCE[e.source] ?? e.source, e.confidence ? Math.round(e.confidence * 100) : "", e.note])
    );
  };

  const remove = async (id: string) => {
    try {
      await deleteEvent(id);
      toast.push("ok", "Đã xoá sự kiện. Bảng công sẽ tính lại tự động.");
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Nhật ký"
        title="Nhật ký chấm công"
        desc="Toàn bộ sự kiện vào/ra thô từ kiosk, xác nhận tay và nhập tay. Bảng công được tính từ dữ liệu này."
        actions={
          <>
            <button onClick={exportCsv} disabled={!data?.events.length} className="btn"><Icon name="download" size={16} /> Xuất CSV</button>
            {canManage && <button onClick={() => setManual(true)} className="btn btn-primary"><Icon name="plus" size={16} /> Bổ sung sự kiện</button>}
          </>
        }
      />

      <div className="rise-1 card mb-4 flex flex-wrap items-center gap-2 p-3">
        <div className="flex items-center gap-1.5">
          <input type="date" className="input w-[150px]" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          <span className="text-mut">→</span>
          <input type="date" className="input w-[150px]" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </div>
        <div className="flex gap-1">
          {[
            { l: "Hôm nay", f: 0 },
            { l: "7 ngày", f: 6 },
            { l: "30 ngày", f: 29 },
          ].map((p) => (
            <button key={p.l} onClick={() => { setTo(toISODate()); setFrom(shiftDate(toISODate(), -p.f)); }} className="btn btn-ghost btn-sm">{p.l}</button>
          ))}
        </div>
        <select className="select w-auto min-w-[200px]" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
          <option value="">Tất cả nhân viên</option>
          {(emps.data ?? []).map((e) => <option key={e.id} value={e.id}>{e.code} · {e.name}</option>)}
        </select>
        <select className="select w-auto" value={type} onChange={(e) => setType(e.target.value as EventType | "")}>
          <option value="">Vào & Ra</option>
          <option value="in">Chỉ Vào</option>
          <option value="out">Chỉ Ra</option>
        </select>
        <select className="select w-auto" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">Mọi nguồn</option>
          {Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      {ev.error && <div className="mb-4"><ErrorBox>{ev.error}</ErrorBox></div>}

      <Card
        className="rise-2"
        title={data ? `${data.total} sự kiện` : "Sự kiện"}
        sub={`${fmtDate(from)} → ${fmtDate(to)}${data && data.total > data.events.length ? ` · hiển thị ${data.events.length} mới nhất` : ""}`}
        padded={false}
        actions={
          data && data.total > 0 && role === "admin" ? (
            <ConfirmButton className="btn btn-danger btn-sm" confirmLabel="Bấm lần nữa — xoá toàn bộ nhật ký" onConfirm={() => void clearEvents().then(() => toast.push("ok", "Đã xoá toàn bộ nhật ký chấm công")).catch((e) => toast.push("err", e.message))}>
              <Icon name="trash" size={14} /> Xoá tất cả
            </ConfirmButton>
          ) : undefined
        }
      >
        {!data ? (
          <div className="space-y-2 p-4">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-11" />)}</div>
        ) : data.events.length === 0 ? (
          <EmptyState icon="clock" title="Không có sự kiện trong khoảng này" desc="Thử mở rộng khoảng ngày hoặc bỏ bộ lọc." />
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="table">
              <thead>
                <tr><th>Thời gian</th><th>Nhân viên</th><th>Loại</th><th>Nguồn</th><th>Độ khớp</th><th>Kiểm chứng</th><th>Ghi chú</th><th /></tr>
              </thead>
              <tbody>
                {data.events.map((e) => (
                  <tr key={e.id}>
                    <td className="num whitespace-nowrap">
                      <span className="font-semibold text-ink">{fmtClock(e.time, true)}</span>
                      <span className="ml-2 text-xs text-mut">{fmtDate(e.time)}</span>
                    </td>
                    <td>
                      <span className="flex items-center gap-2.5">
                        {e.snapshot ? (
                          <button onClick={() => setPreview(snapshotUrl(e.snapshot))} className="shrink-0" title="Xem ảnh chấm công">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={snapshotUrl(e.snapshot)!} alt="" className="h-9 w-9 rounded-lg border border-line object-cover" />
                          </button>
                        ) : (
                          <Avatar name={e.employee?.name ?? "?"} src={e.employee?.thumb} size={36} />
                        )}
                        {e.employee ? (
                          <Link href={`/nhan-vien/${e.employee.id}`} className="hover:text-brand">
                            <span className="block font-semibold text-ink">{e.employee.name}</span>
                            <span className="num block text-[11px] text-mut">{e.employee.code}{e.employee.department ? ` · ${e.employee.department}` : ""}</span>
                          </Link>
                        ) : (
                          <span className="text-mut">Nhân viên đã xoá</span>
                        )}
                      </span>
                    </td>
                    <td>{e.type === "in" ? <Pill tone="good">↓ Vào</Pill> : <Pill tone="info">↑ Ra</Pill>}</td>
                    <td className="text-ink-2">
                      <Pill tone={e.source === "kiosk" ? "neutral" : "warn"}>{SOURCE[e.source] ?? e.source}</Pill>
                    </td>
                    <td className="num text-ink-2">{e.confidence ? `${Math.round(e.confidence * 100)}%` : "—"}</td>
                    <td>
                      <span className="flex flex-wrap gap-1">
                        {typeof e.liveness === "number" && (
                          <Pill tone={e.liveness >= 0.7 ? "good" : "warn"}>Thật {Math.round(e.liveness * 100)}%</Pill>
                        )}
                        {e.challenge && <Pill tone="brand">{CHALLENGE[e.challenge as ChallengeKind]?.title ?? e.challenge} ✓</Pill>}
                        {typeof e.liveness !== "number" && !e.challenge && <span className="text-mut">—</span>}
                      </span>
                    </td>
                    <td className="max-w-[220px] truncate text-mut" title={e.note}>{e.note || "—"}</td>
                    <td className="text-right">
                      {canManage && (
                        <ConfirmButton className="btn btn-ghost btn-sm text-bad" confirmLabel="Xoá?" onConfirm={() => void remove(e.id)}>
                          <Icon name="trash" size={14} />
                        </ConfirmButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {canManage && <AlertsCard from={from} to={to} onPreview={setPreview} />}

      <ManualEventModal open={manual} onClose={() => setManual(false)} />

      {preview && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-6" onClick={() => setPreview(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="Ảnh chấm công" className="pop max-h-[80vh] rounded-2xl border border-white/10 shadow-float" style={{ imageRendering: "auto", width: 384 }} />
        </div>
      )}
    </div>
  );
}

/* ── cảnh báo an ninh: lượt bị chặn vì nghi giả mạo ───────── */

function AlertsCard({ from, to, onPreview }: { from: string; to: string; onPreview: (url: string | null) => void }) {
  const toast = useToast();
  const al = useApi(() => fetchAlerts({ from, to, limit: 300 }), [from, to], 20000);
  const data = al.data;
  return (
    <div id="canh-bao" className="mt-5 scroll-mt-20">
      <Card
        className="rise-3"
        title={
          <span className="flex items-center gap-2">
            <span className="text-bad"><Icon name="alert" size={16} /></span> Cảnh báo an ninh
            {data && data.total > 0 && <Pill tone="bad">{data.total}</Pill>}
          </span>
        }
        sub="Lượt chấm công bị chặn vì model chống giả mạo nhận định là ảnh in / màn hình. Kèm ảnh để Nhân sự đối soát."
        padded={false}
        actions={
          data && data.total > 0 ? (
            <ConfirmButton className="btn btn-ghost btn-sm text-bad" confirmLabel="Bấm lần nữa — xoá cảnh báo" onConfirm={() => void clearAlerts().then(() => toast.push("ok", "Đã xoá toàn bộ cảnh báo"))}>
              <Icon name="trash" size={14} /> Xoá tất cả
            </ConfirmButton>
          ) : undefined
        }
      >
        {!data ? (
          <div className="p-4"><Skeleton className="h-16" /></div>
        ) : data.alerts.length === 0 ? (
          <EmptyState icon="check" title="Không có lượt nghi giả mạo trong khoảng này" />
        ) : (
          <ul className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {data.alerts.map((a) => (
              <li key={a.id} className="flex items-center gap-3 rounded-xl border border-bad/20 bg-bad-soft/40 p-3">
                {a.snapshot ? (
                  <button onClick={() => onPreview(snapshotUrl(a.snapshot))} className="shrink-0" title="Xem ảnh">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={snapshotUrl(a.snapshot)!} alt="" className="h-14 w-14 rounded-lg border border-line object-cover" />
                  </button>
                ) : (
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-surface text-bad"><Icon name="alert" /></span>
                )}
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-ink">{a.attack === "print" ? "Ảnh in / ảnh giấy" : "Màn hình / video"}</div>
                  <div className="num text-[11.5px] text-mut">{fmtDate(a.time)} {fmtClock(a.time, true)} · mặt thật {Math.round(a.liveness * 100)}%</div>
                  <div className="truncate text-[12px] text-ink-2">
                    {a.employee ? (
                      <>Giống <Link href={`/nhan-vien/${a.employee.id}`} className="font-medium hover:text-brand">{a.employee.name}</Link> ({Math.round(a.confidence * 100)}%)</>
                    ) : (
                      "Không khớp nhân viên nào"
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
