"use client";

import { useState } from "react";
import { addSamples, type Sample } from "@/lib/api";
import type { Employee } from "@/lib/types";
import { Modal, Spinner, useToast } from "@/components/ui";
import FaceEnroll from "./FaceEnroll";

/** Bổ sung mẫu khuôn mặt cho nhân viên đã có */
export default function FaceModal({ employee, onClose }: { employee: Employee | null; onClose: () => void }) {
  if (!employee) return null;
  return <Inner key={employee.id} employee={employee} onClose={onClose} />;
}

function Inner({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const toast = useToast();
  const [samples, setSamples] = useState<Sample[]>([]);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const e = await addSamples(employee.id, samples);
      toast.push("ok", `Đã thêm ${samples.length} mẫu cho ${e.name} (tổng ${e.sampleCount})`);
      onClose();
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      width={760}
      title={`Khuôn mặt · ${employee.name}`}
      desc={`${employee.code} · hiện có ${employee.sampleCount} mẫu`}
      footer={
        <>
          <button onClick={onClose} className="btn btn-ghost">Huỷ</button>
          <button onClick={() => void save()} disabled={busy || samples.length === 0} className="btn btn-primary">
            {busy && <Spinner />} Lưu {samples.length} mẫu
          </button>
        </>
      }
    >
      <FaceEnroll samples={samples} onChange={setSamples} recommended={Math.max(1, 3 - employee.sampleCount)} />
    </Modal>
  );
}
