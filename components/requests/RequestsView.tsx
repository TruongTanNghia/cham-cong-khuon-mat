"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { decideRequest, deleteRequest, fetchRequests } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { LEAVE_TYPE, REQUEST_STATUS, REQUEST_TYPE } from "@/lib/status";
import type { LeaveRequest, RequestStatus } from "@/lib/types";
import { Avatar, Card, ConfirmButton, EmptyState, ErrorBox, Field, Icon, Modal, PageHeader, Pill, Segmented, Skeleton, useToast } from "@/components/ui";
import { useAuth } from "@/components/auth/AuthProvider";
import RequestForm from "./RequestForm";

type Tab = RequestStatus | "all";

export default function RequestsView() {
  const toast = useToast();
  const { me, role, canManage, canView } = useAuth();
  const [tab, setTab] = useState<Tab>("pending");
  const reqs = useApi(() => fetchRequests(tab === "all" ? "" : tab), [tab], 20000);
  const counts = useApi(() => fetchRequests(""), [], 20000);
  const [creating, setCreating] = useState(false);
  const [rejecting, setRejecting] = useState<LeaveRequest | null>(null);
  const [note, setNote] = useState("");
  const myEmployeeId = me?.employee?.id ?? null;
  const isEmployee = role === "employee";

  const n = useMemo(() => {
    const all = counts.data ?? [];
    return { pending: all.filter((r) => r.status === "pending").length, approved: all.filter((r) => r.status === "approved").length, rejected: all.filter((r) => r.status === "rejected").length, all: all.length };
  }, [counts.data]);

  const canDecide = (r: LeaveRequest) => canView && r.status === "pending" && !(role === "manager" && r.employeeId === myEmployeeId);
  const canDelete = (r: LeaveRequest) => (canManage && r.status !== "pending") || (r.employeeId === myEmployeeId && r.status === "pending" && !canManage);

  const decide = async (r: LeaveRequest, status: "approved" | "rejected", note = "") => {
    try {
      await decideRequest(r.id, status, note);
      toast.push("ok", status === "approved" ? `Đã duyệt đơn ${REQUEST_TYPE[r.type].label.toLowerCase()} của ${r.employee?.name}` : `Đã từ chối đơn của ${r.employee?.name}`);
      setRejecting(null);
      setNote("");
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Quy trình"
        title={isEmployee ? "Đơn từ của tôi" : "Đơn từ"}
        desc={
          isEmployee
            ? "Gửi đơn nghỉ phép, bổ sung công hoặc giải trình đi muộn. Trưởng phòng / Nhân sự duyệt, kết quả tự áp vào bảng công."
            : role === "manager"
              ? "Đơn của nhân viên trong phòng. Đơn của chính bạn do Nhân sự duyệt."
              : "Nghỉ phép, bổ sung công và giải trình đi muộn. Đơn được duyệt sẽ tự động áp dụng vào bảng công."
        }
        actions={
          (canManage || myEmployeeId) && (
            <button onClick={() => setCreating(true)} className="btn btn-primary"><Icon name="plus" size={16} /> {canManage ? "Tạo đơn" : "Gửi đơn"}</button>
          )
        }
      />

      <div className="rise-1 mb-4">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "pending", label: <>Chờ duyệt {n.pending > 0 && <span className="num ml-1 rounded-full bg-warn-soft px-1.5 text-[10.5px] text-warn">{n.pending}</span>}</> },
            { value: "approved", label: `Đã duyệt (${n.approved})` },
            { value: "rejected", label: `Từ chối (${n.rejected})` },
            { value: "all", label: `Tất cả (${n.all})` },
          ]}
        />
      </div>

      {reqs.error && <div className="mb-4"><ErrorBox>{reqs.error}</ErrorBox></div>}

      <Card className="rise-2" padded={false}>
        {!reqs.data ? (
          <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>
        ) : reqs.data.length === 0 ? (
          <EmptyState icon="inbox" title={tab === "pending" ? "Không có đơn chờ duyệt" : "Không có đơn nào"} desc={tab === "pending" ? "Mọi đơn đã được xử lý." : undefined} />
        ) : (
          <ul className="divide-y divide-line">
            {reqs.data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start gap-4 px-5 py-4">
                <Avatar name={r.employee?.name ?? "?"} src={r.employee?.thumb} size={40} />
                <div className="min-w-[240px] flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {r.employee ? (
                      canView ? (
                        <Link href={`/nhan-vien/${r.employee.id}`} className="font-semibold text-ink hover:text-brand">{r.employee.name}</Link>
                      ) : (
                        <span className="font-semibold text-ink">{r.employee.name}</span>
                      )
                    ) : (
                      <span className="text-mut">Nhân viên đã xoá</span>
                    )}
                    <span className="num text-xs text-mut">{r.employee?.code}</span>
                    <Pill tone="neutral">{REQUEST_TYPE[r.type].label}</Pill>
                    <Pill tone={REQUEST_STATUS[r.status].tone} dot>{REQUEST_STATUS[r.status].label}</Pill>
                  </div>
                  <div className="mt-1 text-[13px] text-ink-2">
                    {r.type === "leave" && (
                      <>
                        <b>{LEAVE_TYPE[r.leaveType!]}</b> · {fmtDate(r.fromDate!)}{r.fromDate !== r.toDate && <> → {fmtDate(r.toDate!)}</>}
                        <span className="text-mut"> ({daysBetween(r.fromDate!, r.toDate!)} ngày)</span>
                      </>
                    )}
                    {r.type === "adjust" && (
                      <>
                        Ngày <b>{fmtDate(r.date!)}</b>
                        {r.checkIn && <> · vào <b className="num">{r.checkIn}</b></>}
                        {r.checkOut && <> · ra <b className="num">{r.checkOut}</b></>}
                      </>
                    )}
                    {r.type === "late_excuse" && <>Ngày <b>{fmtDate(r.date!)}</b> · không tính đi muộn nếu được duyệt</>}
                  </div>
                  {r.reason && <p className="mt-1 text-[13px] text-mut">“{r.reason}”</p>}
                  <div className="mt-1.5 text-[11.5px] text-mut">
                    Tạo {fmtDateTime(r.createdAt)}{r.createdByName && <> bởi {r.createdByName}</>}
                    {r.decidedAt && <> · {r.status === "approved" ? "duyệt" : "từ chối"} {fmtDateTime(r.decidedAt)}{r.decidedByName && <> bởi {r.decidedByName}</>}</>}
                    {r.decisionNote && <> · ghi chú: {r.decisionNote}</>}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {canDecide(r) && (
                    <>
                      <button onClick={() => { setRejecting(r); setNote(""); }} className="btn btn-sm"><Icon name="x" size={14} /> Từ chối</button>
                      <button onClick={() => void decide(r, "approved")} className="btn btn-sm btn-primary"><Icon name="check" size={14} /> Duyệt</button>
                    </>
                  )}
                  {r.status === "pending" && role === "manager" && r.employeeId === myEmployeeId && <Pill tone="neutral">Chờ Nhân sự duyệt</Pill>}
                  {canDelete(r) && (
                    <ConfirmButton className="btn btn-ghost btn-sm text-bad" confirmLabel={r.status === "pending" ? "Rút đơn?" : "Xoá đơn?"} onConfirm={() => void deleteRequest(r.id).then(() => toast.push("ok", r.status === "pending" ? "Đã rút đơn" : "Đã xoá đơn"))}>
                      <Icon name="trash" size={14} />
                    </ConfirmButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <RequestForm open={creating} onClose={() => setCreating(false)} fixedEmployee={canManage ? null : me?.employee ?? null} />

      <Modal
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        title="Từ chối đơn"
        desc={rejecting ? `${REQUEST_TYPE[rejecting.type].label} · ${rejecting.employee?.name}` : undefined}
        width={460}
        footer={
          <>
            <button onClick={() => setRejecting(null)} className="btn btn-ghost">Huỷ</button>
            <button onClick={() => rejecting && void decide(rejecting, "rejected", note)} className="btn btn-danger"><Icon name="x" size={16} /> Từ chối đơn</button>
          </>
        }
      >
        <Field label="Lý do từ chối (tuỳ chọn)">
          <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Trùng lịch, thiếu người trực…" />
        </Field>
      </Modal>
    </div>
  );
}

function daysBetween(a: string, b: string) {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((new Date(y2, m2 - 1, d2).getTime() - new Date(y1, m1 - 1, d1).getTime()) / 86400000) + 1;
}
