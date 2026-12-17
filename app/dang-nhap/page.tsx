import { Suspense } from "react";
import LoginView from "@/components/auth/LoginView";

export const metadata = { title: "Đăng nhập" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <LoginView />
    </Suspense>
  );
}
