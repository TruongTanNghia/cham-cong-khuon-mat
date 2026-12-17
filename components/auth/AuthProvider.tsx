"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ApiError, fetchMe, logout as apiLogout, setUnauthorizedHandler } from "@/lib/api";
import type { Me, Role } from "@/lib/types";

type AuthState = {
  me: Me | null;
  /** đang kiểm tra phiên lần đầu */
  loading: boolean;
  /** backend không kết nối được */
  offline: string | null;
  refresh: () => Promise<void>;
  setMe: (m: Me | null) => void;
  logout: () => Promise<void>;
  /** tiện ích vai trò */
  role: Role | null;
  is: (...roles: Role[]) => boolean;
  canManage: boolean; // admin | hr
  canView: boolean; // admin | hr | manager
};

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const m = await fetchMe();
      setMe(m);
      setOffline(null);
    } catch (e) {
      setMe(null);
      setOffline(e instanceof ApiError && e.status === 0 ? e.message : null);
    } finally {
      setLoading(false);
    }
  }, []);

  // kiểm tra phiên lần đầu (setState chỉ trong callback của promise)
  useEffect(() => {
    let alive = true;
    fetchMe()
      .then((m) => {
        if (!alive) return;
        setMe(m);
        setOffline(null);
      })
      .catch((e) => {
        if (!alive) return;
        setMe(null);
        setOffline(e instanceof ApiError && e.status === 0 ? e.message : null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // phiên hết hạn ở bất kỳ request nào → đưa về trạng thái chưa đăng nhập
  const handleUnauthorized = useCallback(() => setMe(null), []);
  useEffect(() => {
    setUnauthorizedHandler(handleUnauthorized);
    return () => setUnauthorizedHandler(null);
  }, [handleUnauthorized]);

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } catch {}
    setMe(null);
  }, []);

  const value = useMemo<AuthState>(() => {
    const role = me?.user.role ?? null;
    const is = (...roles: Role[]) => !!role && roles.includes(role);
    return {
      me,
      loading,
      offline,
      refresh,
      setMe,
      logout,
      role,
      is,
      canManage: is("admin", "hr"),
      canView: is("admin", "hr", "manager"),
    };
  }, [me, loading, offline, refresh, logout]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth phải nằm trong AuthProvider");
  return v;
}
