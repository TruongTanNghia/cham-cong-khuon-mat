"use client";

import { useState } from "react";
import { changePassword } from "@/lib/api";
import { Field, Icon, Modal, Spinner, useToast } from "@/components/ui";

/** Đổi mật khẩu của chính mình. `forced` = bắt buộc (mật khẩu mặc định), không cho đóng. */
export default function PasswordModal({ open, onClose, forced = false, onChanged }: { open: boolean; onClose: () => void; forced?: boolean; onChanged?: () => void }) {
  if (!open) return null;
  return <Inner onClose={onClose} forced={forced} onChanged={onChanged} />;
}

function Inner({ onClose, forced, onChanged }: { onClose: () => void; forced: boolean; onChanged?: () => void }) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    if (next.length < 6) return setErr("Mật khẩu mới tối thiểu 6 ký tự");
    if (next !== again) return setErr("Nhập lại mật khẩu chưa khớp");
    if (next === current) return setErr("Mật khẩu mới phải khác mật khẩu hiện tại");
    setBusy(true);
    setErr(null);
    try {
      await changePassword(current, next);
      toast.push("ok", "Đã đổi mật khẩu");
      onChanged?.();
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
      onClose={forced ? () => {} : onClose}
      width={440}
      title={forced ? "Đổi mật khẩu để tiếp tục" : "Đổi mật khẩu"}
      desc={forced ? "Tài khoản đang dùng mật khẩu mặc định. Vì an toàn, hãy đặt mật khẩu riêng trước khi sử dụng." : "Mật khẩu mới tối thiểu 6 ký tự."}
      footer={
        <>
          {!forced && <button onClick={onClose} className="btn btn-ghost">Để sau</button>}
          <button onClick={() => void submit()} disabled={busy} className="btn btn-primary">
            {busy ? <Spinner /> : <Icon name="check" size={16} />} Lưu mật khẩu
          </button>
        </>
      }
    >
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Mật khẩu hiện tại">
          <input type="password" className="input" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" autoFocus />
        </Field>
        <Field label="Mật khẩu mới">
          <input type="password" className="input" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        </Field>
        <Field label="Nhập lại mật khẩu mới">
          <input type="password" className="input" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        </Field>
        {err && <p className="text-xs text-bad">{err}</p>}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
