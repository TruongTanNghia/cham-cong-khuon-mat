"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { fetchEmployees, fetchSettings, subscribeData } from "./api";
import type { Employee, Settings } from "./types";

export type AsyncState<T> = {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
};

type Box<T> = { key: string; data: T | null; error: string | null };

/**
 * Tải dữ liệu từ backend, tự tải lại khi có mutation (bus) và theo chu kỳ pollMs.
 * `key` thay đổi → tải lại (ví dụ đổi tháng, bộ lọc). Dữ liệu cũ được giữ
 * trong lúc tải để không nháy màn hình.
 */
export function useApi<T>(fetcher: () => Promise<T>, key: unknown[] = [], pollMs = 0): AsyncState<T> {
  const [tick, setTick] = useState(0);
  const reqKey = `${JSON.stringify(key)}|${tick}`;
  const [box, setBox] = useState<Box<T>>({ key: "", data: null, error: null });
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let alive = true;
    const load = () => {
      fetcherRef
        .current()
        .then((d) => {
          if (alive) setBox({ key: reqKey, data: d, error: null });
        })
        .catch((e) => {
          if (alive) setBox((b) => ({ key: reqKey, data: b.data, error: e instanceof Error ? e.message : String(e) }));
        });
    };
    load();
    const unsub = subscribeData(load);
    const timer = pollMs > 0 ? setInterval(load, pollMs) : null;
    return () => {
      alive = false;
      unsub();
      if (timer) clearInterval(timer);
    };
  }, [reqKey, pollMs]);

  return { data: box.data, error: box.error, loading: box.key !== reqKey, reload };
}

export const useEmployees = (all = false) => useApi<Employee[]>(() => fetchEmployees(all), [all]);
export const useSettings = () => useApi<Settings>(fetchSettings, []);

/** Đồng hồ chạy mỗi giây (null khi render phía server) */
export function useClock(intervalMs = 1000) {
  const tickNow = useSyncExternalStore(
    (cb) => {
      const t = setInterval(cb, intervalMs);
      return () => clearInterval(t);
    },
    () => Math.floor(Date.now() / intervalMs),
    () => null
  );
  return tickNow === null ? null : new Date();
}

/** Theme sáng/tối trên <html>.dark */
export function useTheme() {
  const dark = useSyncExternalStore(
    (cb) => {
      const mo = new MutationObserver(cb);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      return () => mo.disconnect();
    },
    () => document.documentElement.classList.contains("dark"),
    () => false
  );
  const toggle = useCallback(() => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("diemmat.theme", next ? "dark" : "light");
    } catch {}
  }, []);
  return { dark, toggle };
}
