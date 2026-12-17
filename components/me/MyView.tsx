"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import EmployeeDetailView from "@/components/employees/EmployeeDetailView";
import RequestForm from "@/components/requests/RequestForm";
import { EmptyState, Icon } from "@/components/ui";

/** Cổng nhân viên: bảng công của chính mình + gửi đơn. */
export default function MyView() {
  const { me } = useAuth();
  const [creating, setCreating] = useState(false);
  if (!me?.employee) {
    return (
      <div className="card">
        <EmptyState
          icon="user"
          title="Tài khoản chưa gắn với hồ sơ nhân viên"
          desc="Liên hệ Phòng Hành chính - Nhân sự để gắn tài khoản của bạn với một nhân viên; sau đó bạn sẽ xem được bảng công cá nhân."
        />
      </div>
    );
  }
  return (
    <>
      <EmployeeDetailView
        id={me.employee.id}
        self
        actions={
          <button onClick={() => setCreating(true)} className="btn btn-primary">
            <Icon name="plus" size={16} /> Gửi đơn
          </button>
        }
      />
      <RequestForm open={creating} onClose={() => setCreating(false)} fixedEmployee={me.employee} />
    </>
  );
}
