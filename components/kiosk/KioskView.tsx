"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { fetchHealth, fetchKioskRecent, kioskConfirm, kioskRecognize, snapshotUrl } from "@/lib/api";
import { drawHudBoxes, type HudBox } from "@/lib/draw";
import { fmtClock, fmtLongDate, fmtMinutes, toISODate } from "@/lib/format";
import { useApi, useClock, useSettings } from "@/lib/hooks";
import { CHALLENGE, ChallengeTracker, getLandmarker, pickChallenge, type TrackStatus } from "@/lib/liveness";
import { grabFrame } from "@/lib/media";
import { useCamera } from "@/lib/useCamera";
import type { AttendanceEvent, ChallengeKind, EmployeeBrief, KioskMode, KioskResult, LivenessMode } from "@/lib/types";
import { Avatar, Icon, Spinner } from "@/components/ui";
import { BrandMark } from "@/components/shell/Shell";

const SEND_WIDTH = 480;
const SHOW_OK_MS = 4500;
const SHOW_INFO_MS = 3200;
const CONFIRM_TIMEOUT_S = 12;
const CHALLENGE_TIMEOUT_MS = 10000;
const CHALLENGE_LOST_FACE_MS = 2500;
const SUPPRESS_AFTER_CANCEL_MS = 20000;
const SUPPRESS_AFTER_FAIL_MS = 6000;
const SPOOF_STREAK = 2;

type Banner =
  | { kind: "ok"; r: Extract<KioskResult, { kind: "ok" }> }
  | { kind: "info"; tone: "warn" | "bad" | "neutral" | "good"; title: string; desc?: string; employee?: EmployeeBrief | null; soft?: boolean }
  | { kind: "confirm"; employee: EmployeeBrief; confidence: number; mode: KioskMode; liveness: number | null; challenge: string | null }
  | { kind: "challenge"; employee: EmployeeBrief; challenge: ChallengeKind; status: TrackStatus; progress: number; secondsLeft: number };

function nextFrame() {
  return new Promise<number>((r) => requestAnimationFrame(r));
}

function beep(kind: "ok" | "warn") {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    o.type = "sine";
    o.frequency.value = kind === "ok" ? 880 : 330;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (kind === "ok" ? 0.18 : 0.3));
    o.start();
    o.stop(ctx.currentTime + 0.35);
    setTimeout(() => void ctx.close(), 500);
  } catch {}
}

type LoopCtx = {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  work: HTMLCanvasElement;
  runningRef: RefObject<boolean>;
  pausedRef: RefObject<boolean>;
  modeRef: RefObject<KioskMode>;
  suppressRef: RefObject<Map<string, number>>;
  onResult: (r: KioskResult) => void;
  onStats: (fps: number, faces: number) => void;
  onError: (msg: string) => void;
};

/** Vòng quét: gửi khung hình (không ghi công) → vẽ khung → giao kết quả cho handleResult. */
async function runLoop(ctx: LoopCtx) {
  const { video, canvas, work, runningRef, pausedRef, modeRef, suppressRef, onResult, onStats, onError } = ctx;
  const c2d = canvas.getContext("2d");
  if (!c2d) return;
  let fps = 0;
  let lastUi = 0;
  let errStreak = 0;

  while (runningRef.current) {
    if (video.readyState < 2 || video.videoWidth === 0 || pausedRef.current) {
      await nextFrame();
      continue;
    }
    if (canvas.width !== video.videoWidth) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    const t0 = performance.now();
    const grabbed = await grabFrame(video, work, SEND_WIDTH, 0.8);
    if (!grabbed) {
      await nextFrame();
      continue;
    }
    try {
      const { faces, result } = await kioskRecognize(grabbed.blob, modeRef.current ?? "auto", { commit: false });
      errStreak = 0;
      const s = 1 / grabbed.scale;
      const boxes: HudBox[] = faces.map((f) => ({
        x: f.x * s,
        y: f.y * s,
        width: f.w * s,
        height: f.h * s,
        label: f.inactive ? "Đã nghỉ việc" : f.employee ? f.employee.name : "Chưa nhận diện",
        sub: f.employee ? `${Math.round(f.confidence * 100)}%` : undefined,
        kind: f.inactive ? "inactive" : f.employee ? "known" : "unknown",
      }));
      drawHudBoxes(c2d, boxes, true);

      const empId = "employee" in result && result.employee ? result.employee.id : null;
      const until = empId ? (suppressRef.current?.get(empId) ?? 0) : 0;
      if (!(empId && Date.now() < until && result.kind !== "spoof")) onResult(result);

      const dt = Math.max(1, performance.now() - t0);
      fps = fps ? fps * 0.85 + (1000 / dt) * 0.15 : 1000 / dt;
      if (t0 - lastUi > 500) {
        lastUi = t0;
        onStats(Math.round(fps), faces.length);
      }
    } catch (e) {
      if (++errStreak >= 3) {
        onError(e instanceof Error ? e.message : String(e));
        break;
      }
    }
    await nextFrame();
  }
  c2d.clearRect(0, 0, canvas.width, canvas.height);
}

export default function KioskView() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const workRef = useRef<HTMLCanvasElement | null>(null);
  const camera = useCamera(videoRef);
  const now = useClock();
  const health = useApi(fetchHealth, [], 20000);
  const settings = useSettings();
  const today = toISODate();
  const todayEvents = useApi(() => fetchKioskRecent(8), [today], 15000);

  const runningRef = useRef(false);
  const pausedRef = useRef(false);
  const modeRef = useRef<KioskMode>("auto");
  const suppressRef = useRef<Map<string, number>>(new Map());
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const spoofStreak = useRef(0);
  const livenessModeRef = useRef<LivenessMode>("off");

  const [mode, setMode] = useState<KioskMode>("auto");
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState<"" | "camera" | "liveness" | "server">("");
  const [error, setError] = useState<string | null>(null);
  const [fps, setFps] = useState(0);
  const [faceCount, setFaceCount] = useState(0);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  const livenessMode: LivenessMode = settings.data?.kiosk.liveness ?? "off";
  const antiSpoofOn = !!settings.data?.kiosk.antiSpoof && !!health.data?.antiSpoofAvailable;
  useEffect(() => {
    livenessModeRef.current = livenessMode;
  }, [livenessMode]);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      runningRef.current = false;
    };
  }, []);

  const activeBannerRef = useRef(false);

  /** Hiện thông báo; ms > 0 → tự ẩn. soft = không tạm dừng vòng quét. */
  const showBanner = useCallback((b: Banner, ms: number, soft = false) => {
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    if (!soft) {
      pausedRef.current = true;
      activeBannerRef.current = true;
    }
    setBanner(b);
    if (ms > 0) {
      bannerTimer.current = setTimeout(() => {
        setBanner(null);
        activeBannerRef.current = false;
        pausedRef.current = false;
      }, ms);
    }
  }, []);

  const dismiss = useCallback(() => {
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    setBanner(null);
    activeBannerRef.current = false;
    pausedRef.current = false;
  }, []);

  // đếm ngược hộp xác nhận
  useEffect(() => {
    if (banner?.kind !== "confirm") return;
    const t = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          clearInterval(t);
          suppressRef.current.set(banner.employee.id, Date.now() + SUPPRESS_AFTER_CANCEL_MS);
          dismiss();
          return 0;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [banner, dismiss]);

  /** Thông báo mềm: không tạm dừng, chỉ thay nội dung; tự ẩn khi khung hình sạch (kind none). */
  const softInfo = useCallback((tone: "warn" | "bad" | "neutral", title: string, desc?: string, employee?: EmployeeBrief | null) => {
    setBanner((b) => (b && b.kind !== "info" ? b : { kind: "info", tone, title, desc, employee, soft: true }));
  }, []);

  // Các hàm dưới đây chỉ dùng ref + setter ổn định nên vòng quét (khởi động một lần)
  // gọi phiên bản nào cũng được; khai báo dạng function để tham chiếu chéo nhau.

  /** Ghi công cuối cùng (sau thử thách) rồi hiển thị kết quả. */
  async function commit(expected: EmployeeBrief, challenge: ChallengeKind | null) {
    const video = videoRef.current;
    const work = workRef.current;
    if (!video || !work) return;
    pausedRef.current = true;
    try {
      const grabbed = await grabFrame(video, work, SEND_WIDTH, 0.85);
      if (!grabbed) return;
      const { result } = await kioskRecognize(grabbed.blob, modeRef.current ?? "auto", {
        commit: true,
        liveness: !!challenge,
        challenge: challenge ?? undefined,
      });
      if (result.kind === "match" || ("employee" in result && result.employee && result.employee.id !== expected.id)) {
        showBanner({ kind: "info", tone: "warn", title: "Chưa xác nhận được", desc: "Khuôn mặt thay đổi trong lúc kiểm tra. Vui lòng thử lại." }, SHOW_INFO_MS);
        return;
      }
      handleResult(result);
    } catch (e) {
      showBanner({ kind: "info", tone: "bad", title: "Không ghi được công", desc: e instanceof Error ? e.message : String(e) }, SHOW_INFO_MS);
    } finally {
      if (!activeBannerRef.current) pausedRef.current = false;
    }
  }

  /** Thử thách chớp mắt / quay đầu bằng MediaPipe, chạy ở ~30 khung/giây tại trình duyệt. */
  async function runChallenge(employee: EmployeeBrief, kind: ChallengeKind) {
    const video = videoRef.current;
    if (!video) return;
    pausedRef.current = true;
    activeBannerRef.current = true;
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    const tracker = new ChallengeTracker(kind);
    const start = performance.now();
    let lastFace = start;
    setBanner({ kind: "challenge", employee, challenge: kind, status: "center", progress: 0, secondsLeft: CHALLENGE_TIMEOUT_MS / 1000 });
    try {
      const lm = await getLandmarker();
      while (runningRef.current) {
        const t = performance.now();
        if (t - start > CHALLENGE_TIMEOUT_MS) throw new Error("timeout");
        if (t - lastFace > CHALLENGE_LOST_FACE_MS) throw new Error("lost");
        const res = lm.detectForVideo(video, t);
        const status = tracker.update(res);
        if (status !== "no_face") lastFace = t;
        setBanner({ kind: "challenge", employee, challenge: kind, status, progress: tracker.progress, secondsLeft: Math.ceil((CHALLENGE_TIMEOUT_MS - (t - start)) / 1000) });
        if (status === "pass") {
          beep("ok");
          activeBannerRef.current = false;
          await commit(employee, kind);
          return;
        }
        await nextFrame();
      }
      dismiss();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      suppressRef.current.set(employee.id, Date.now() + SUPPRESS_AFTER_FAIL_MS);
      beep("warn");
      showBanner(
        {
          kind: "info",
          tone: "warn",
          title: msg === "lost" ? "Mất dấu khuôn mặt" : msg === "timeout" ? "Hết thời gian xác thực" : "Không chạy được bộ xác thực",
          desc: msg === "lost" || msg === "timeout" ? `${CHALLENGE[kind].title} rồi nhìn lại camera để thử lại` : msg,
          employee,
        },
        SHOW_INFO_MS
      );
    }
  }

  function handleResult(r: KioskResult) {
    if (r.kind !== "spoof") spoofStreak.current = 0;
    switch (r.kind) {
      case "ok":
        beep("ok");
        showBanner({ kind: "ok", r }, SHOW_OK_MS);
        todayEvents.reload();
        break;
      case "match": {
        // đã qua chất lượng + chống giả mạo + so khớp → thử thách (nếu bật) rồi ghi công
        if (activeBannerRef.current) break;
        const lm = livenessModeRef.current;
        if (r.needChallenge && lm !== "off") void runChallenge(r.employee, pickChallenge(lm));
        else void commit(r.employee, null);
        break;
      }
      case "confirm":
        beep("warn");
        setCountdown(CONFIRM_TIMEOUT_S);
        showBanner({ kind: "confirm", employee: r.employee, confidence: r.confidence, mode: r.mode, liveness: r.liveness, challenge: r.challenge }, 0);
        break;
      case "spoof":
        if (++spoofStreak.current >= SPOOF_STREAK) {
          spoofStreak.current = 0;
          beep("warn");
          showBanner(
            {
              kind: "info",
              tone: "bad",
              title: "Phát hiện giả mạo",
              desc: `${r.attack === "print" ? "Ảnh in" : "Màn hình / video"} (độ thật ${Math.round(r.score * 100)}%). ${r.message}`,
              employee: r.employee,
            },
            SHOW_INFO_MS + 800
          );
        }
        break;
      case "quality":
        softInfo("neutral", r.message, r.reason === "small" ? "Đứng cách camera khoảng một sải tay" : undefined);
        break;
      case "cooldown":
      case "too_soon":
      case "already":
      case "done":
        showBanner(
          {
            kind: "info",
            tone: r.kind === "done" ? "good" : "neutral",
            title: r.kind === "done" ? "Hôm nay đã chấm đủ" : r.kind === "already" ? "Đã chấm công rồi" : r.kind === "cooldown" ? "Bạn vừa chấm công" : "Chưa thể chấm ra",
            desc: r.message,
            employee: r.employee,
          },
          SHOW_INFO_MS
        );
        break;
      case "inactive":
      case "locked":
        beep("warn");
        showBanner({ kind: "info", tone: "bad", title: r.kind === "locked" ? "Kiosk tạm khoá" : "Không thể chấm công", desc: r.message, employee: r.employee }, SHOW_INFO_MS);
        break;
      case "unknown":
        softInfo("warn", "Chưa nhận diện được", "Nhìn thẳng vào camera, bỏ khẩu trang. Nếu chưa đăng ký, liên hệ Nhân sự.");
        break;
      case "none":
        setBanner((b) => (b?.kind === "info" && b.soft ? null : b));
        break;
    }
  }

  const start = async () => {
    setError(null);
    setStarting("camera");
    await camera.start();
    try {
      setStarting("server");
      await fetchHealth();
      if (livenessModeRef.current !== "off") {
        setStarting("liveness");
        await getLandmarker();
      }
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas) return;
      if (!workRef.current) workRef.current = document.createElement("canvas");
      runningRef.current = true;
      pausedRef.current = false;
      setRunning(true);
      void runLoop({
        video,
        canvas,
        work: workRef.current,
        runningRef,
        pausedRef,
        modeRef,
        suppressRef,
        onResult: handleResult,
        onStats: (f, n) => {
          setFps(f);
          setFaceCount(n);
        },
        onError: (msg) => {
          runningRef.current = false;
          setRunning(false);
          setError(msg);
        },
      });
    } catch (e) {
      camera.stop();
      setError(e instanceof Error ? `Không khởi động được kiosk: ${e.message}` : String(e));
    } finally {
      setStarting("");
    }
  };

  const stop = () => {
    runningRef.current = false;
    setRunning(false);
    setFps(0);
    setFaceCount(0);
    dismiss();
    camera.stop();
  };

  const confirm = async () => {
    if (banner?.kind !== "confirm") return;
    try {
      const r = await kioskConfirm(banner.employee.id, banner.mode, banner.confidence, banner.liveness, banner.challenge);
      handleResult(r);
    } catch (e) {
      showBanner({ kind: "info", tone: "bad", title: "Không ghi được công", desc: e instanceof Error ? e.message : String(e) }, SHOW_INFO_MS);
    }
  };

  const cancelConfirm = () => {
    if (banner?.kind === "confirm") suppressRef.current.set(banner.employee.id, Date.now() + SUPPRESS_AFTER_CANCEL_MS);
    dismiss();
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => {});
  };

  const camErr = camera.error ?? error;

  return (
    <div className="kiosk-bg flex min-h-screen flex-col text-white">
      {/* thanh trên */}
      <header className="flex items-center gap-3 px-5 py-3 sm:px-8">
        <BrandMark company={health.data?.company} size={42} />
        <div className="min-w-0">
          <div className="truncate font-display text-[15px] font-bold leading-tight">{health.data?.company.name ?? "ĐIỂM MẶT"}</div>
          <div className="text-[11.5px] text-white/50">Kiosk chấm công khuôn mặt{health.data?.company.website ? ` · ${health.data.company.website}` : ""}</div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {settings.data && (
            <span className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11.5px] text-white/70 lg:inline-flex" title="Cấu hình kiểm chứng (đổi trong Cài đặt)">
              <span className={`h-1.5 w-1.5 rounded-full ${antiSpoofOn ? "bg-[#3fb48a]" : "bg-white/30"}`} />
              Chống giả mạo {antiSpoofOn ? "bật" : "tắt"}
              <span className="text-white/30">·</span>
              Xác thực {livenessMode === "off" ? "tắt" : livenessMode === "blink" ? "chớp mắt" : "ngẫu nhiên"}
            </span>
          )}
          {running && (
            <span className="hidden items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[12px] text-white/70 sm:inline-flex">
              <span className="pulse-dot" /> <span className="num">{fps}</span> khung/giây · {faceCount} mặt
            </span>
          )}
          <button onClick={toggleFullscreen} className="btn btn-sm border-white/15 bg-white/5 text-white hover:bg-white/10" title="Toàn màn hình">
            <Icon name="fullscreen" size={15} /> {fullscreen ? "Thoát" : "Toàn màn hình"}
          </button>
          <Link href="/" className="btn btn-sm border-white/15 bg-white/5 text-white hover:bg-white/10" title="Về trang quản trị">
            <Icon name="dashboard" size={15} /> <span className="hidden sm:inline">Quản trị</span>
          </Link>
        </div>
      </header>

      <main className="grid flex-1 gap-5 px-5 pb-6 sm:px-8 lg:grid-cols-[1fr_380px]">
        {/* camera */}
        <section className="rise flex flex-col">
          <div className="kiosk-frame relative flex-1 overflow-hidden rounded-3xl border border-white/10 bg-black/60">
            <span className="kc" />
            <div className="relative h-full min-h-[360px] lg:min-h-[520px]">
              <video ref={videoRef} muted playsInline className="absolute inset-0 h-full w-full object-cover [transform:scaleX(-1)]" />
              <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
              {running && (!banner || banner.kind === "info") && <div className="scanline" />}

              {!running && (
                <div className="absolute inset-0 z-10 grid place-items-center bg-[#0a1411]/80 backdrop-blur-sm">
                  <div className="max-w-sm px-6 text-center">
                    {health.data?.company.logo ? (
                      <BrandMark company={health.data.company} size={112} className="mx-auto mb-4 !rounded-3xl shadow-float" />
                    ) : (
                      <span className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-[#3fb48a]/15 text-[#3fb48a]">
                        <Icon name="camera" size={30} />
                      </span>
                    )}
                    <div className="text-[13px] font-semibold uppercase tracking-wide text-[#3fb48a]">{health.data?.company.name}</div>
                    <h2 className="font-display text-2xl font-bold">Kiosk chấm công</h2>
                    <p className="mt-1 text-[13.5px] text-white/60">
                      Bật camera để nhân viên chấm công bằng khuôn mặt. Hệ thống kiểm tra mặt thật, yêu cầu chớp mắt / quay đầu và chỉ ghi một lượt vào, một lượt ra mỗi ngày.
                    </p>
                    {camErr && <p className="mt-3 rounded-xl border border-[#ee6b7f]/40 bg-[#ee6b7f]/10 px-3 py-2 text-[13px] text-[#ffb3bf]">{camErr}</p>}
                    <button onClick={() => void start()} disabled={!!starting} className="btn btn-lg mt-5 border-transparent bg-[#3fb48a] text-[#06110c] hover:bg-[#55c49b]">
                      {starting ? <Spinner /> : <Icon name="camera" size={18} />}{" "}
                      {starting === "camera" ? "Đang mở camera…" : starting === "server" ? "Đang kết nối máy chủ…" : starting === "liveness" ? "Đang nạp bộ xác thực…" : "Bật kiosk"}
                    </button>
                  </div>
                </div>
              )}

              {running && banner && <ResultOverlay banner={banner} countdown={countdown} onConfirm={() => void confirm()} onCancel={cancelConfirm} />}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-xl border border-white/10 bg-white/5 p-1">
              {(
                [
                  { v: "auto", l: "Tự động" },
                  { v: "in", l: "Chỉ VÀO" },
                  { v: "out", l: "Chỉ RA" },
                ] as { v: KioskMode; l: string }[]
              ).map((o) => (
                <button
                  key={o.v}
                  onClick={() => setMode(o.v)}
                  className={`rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${mode === o.v ? "bg-[#3fb48a] text-[#06110c]" : "text-white/60 hover:text-white"}`}
                >
                  {o.l}
                </button>
              ))}
            </div>
            <span className="text-[12px] text-white/50">
              {mode === "auto" ? "Lượt đầu trong ngày là VÀO, lượt sau là RA. Mỗi ngày một lượt mỗi loại." : mode === "in" ? "Chỉ ghi giờ VÀO (một lần/ngày)." : "Chỉ ghi giờ RA (một lần/ngày)."}
            </span>
            {running && (
              <button onClick={stop} className="btn btn-sm ml-auto border-white/15 bg-white/5 text-white hover:bg-white/10">
                <Icon name="x" size={15} /> Tắt kiosk
              </button>
            )}
          </div>
        </section>

        {/* cột phải */}
        <aside className="rise-1 flex flex-col gap-4">
          <div className="rounded-3xl border border-white/10 bg-white/5 p-6 text-center">
            <div className="num font-display text-[64px] font-bold leading-none tracking-tight">{now ? fmtClock(now) : "--:--"}</div>
            <div className="num mt-1 text-[22px] text-[#3fb48a]">{now ? `:${String(now.getSeconds()).padStart(2, "0")}` : ""}</div>
            <div className="mt-2 text-[14px] text-white/60">{now ? fmtLongDate(now) : " "}</div>
          </div>

          <div className="flex-1 rounded-3xl border border-white/10 bg-white/5 p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-[14px] font-semibold">Vừa chấm công</h3>
              <span className="text-[11.5px] text-white/40">hôm nay</span>
            </div>
            {!todayEvents.data ? (
              <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-12 rounded-xl bg-white/5" />)}</div>
            ) : todayEvents.data.events.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-white/40">Chưa có ai chấm công hôm nay.</p>
            ) : (
              <ul className="space-y-1.5">
                {todayEvents.data.events.map((ev: AttendanceEvent) => (
                  <li key={ev.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-white/5">
                    {ev.snapshot ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={snapshotUrl(ev.snapshot)!} alt="" className="h-9 w-9 rounded-lg object-cover" />
                    ) : (
                      <Avatar name={ev.employee?.name ?? "?"} src={ev.employee?.thumb} size={36} className="!bg-white/10 !text-white" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold">{ev.employee?.name ?? "—"}</div>
                      <div className="num text-[11px] text-white/40">{ev.employee?.code}</div>
                    </div>
                    <div className="text-right">
                      <span className={`text-[11px] font-bold ${ev.type === "in" ? "text-[#3fb48a]" : "text-[#7fb2ff]"}`}>{ev.type === "in" ? "VÀO" : "RA"}</span>
                      <div className="num text-[13px]">{fmtClock(ev.time)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="px-2 text-center text-[11px] leading-relaxed text-white/35">
            Khuôn mặt được xử lý trên máy chủ nội bộ. Không gửi dữ liệu ra ngoài.
            {health.data?.company.legalName && (
              <>
                <br />© {new Date().getFullYear()} {health.data.company.legalName}
                {health.data.company.taxCode && <> · MST {health.data.company.taxCode}</>}
              </>
            )}
          </p>
        </aside>
      </main>
    </div>
  );
}

/* ── overlay kết quả ───────────────────────────────────────── */

function ResultOverlay({ banner, countdown, onConfirm, onCancel }: { banner: Banner; countdown: number; onConfirm: () => void; onCancel: () => void }) {
  if (banner.kind === "challenge") {
    const c = CHALLENGE[banner.challenge];
    const statusText =
      banner.status === "no_face"
        ? "Không thấy khuôn mặt — nhìn vào camera"
        : banner.status === "center"
          ? "Nhìn thẳng vào camera để bắt đầu…"
          : banner.status === "pass"
            ? "Đã xác thực, đang ghi công…"
            : "Đang kiểm tra…";
    return (
      <div className="pop absolute inset-0 z-20 flex flex-col items-center justify-end bg-gradient-to-t from-[#0a1411]/95 via-[#0a1411]/40 to-transparent p-6">
        <div className="w-full max-w-md rounded-3xl border border-[#3fb48a]/40 bg-[#0a1411]/85 p-5 text-center backdrop-blur-md">
          <div className="flex items-center justify-center gap-3">
            <Avatar name={banner.employee.name} src={banner.employee.thumb} size={44} />
            <div className="text-left">
              <div className="text-[12px] text-white/50">Xin chào</div>
              <div className="font-display text-[18px] font-bold leading-tight">{banner.employee.name}</div>
            </div>
          </div>
          <div className="mt-4 text-[40px] leading-none">{c.icon}</div>
          <h2 className="mt-2 font-display text-[28px] font-bold leading-tight text-[#3fb48a]">{c.title}</h2>
          <p className="mt-1 text-[13px] text-white/60">{c.hint}</p>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-[#3fb48a] transition-all duration-150" style={{ width: `${Math.round(banner.progress * 100)}%` }} />
          </div>
          <div className="mt-2 flex items-center justify-between text-[12px] text-white/50">
            <span>{statusText}</span>
            <span className="num">{banner.secondsLeft}s</span>
          </div>
        </div>
      </div>
    );
  }

  if (banner.kind === "ok") {
    const { r } = banner;
    const isIn = r.action === "in";
    const late = r.record.lateMinutes > 0 && !r.record.excused;
    const early = r.record.earlyMinutes > 0 && r.action === "out";
    const tone = late || early ? "#f0b429" : "#3fb48a";
    return (
      <div className="pop absolute inset-0 z-20 grid place-items-center bg-[#0a1411]/85 p-6 backdrop-blur-md">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto mb-4 grid h-24 w-24 place-items-center rounded-full border-4" style={{ borderColor: tone }}>
            {r.event.snapshot ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={snapshotUrl(r.event.snapshot)!} alt="" className="h-full w-full rounded-full object-cover" />
            ) : (
              <Avatar name={r.employee.name} src={r.employee.thumb} size={88} />
            )}
          </div>
          <div className="text-[14px] text-white/60">{r.greeting},</div>
          <h2 className="font-display text-[34px] font-bold leading-tight">{r.employee.name}</h2>
          <div className="num text-[13px] text-white/50">{r.employee.code} · {r.employee.department || "—"}</div>

          <div className="mt-5 inline-flex items-center gap-3 rounded-2xl px-5 py-3" style={{ background: `${tone}22`, border: `1px solid ${tone}55` }}>
            <span className="shrink-0" style={{ color: tone }}>
              <Icon name={isIn ? "login" : "logout"} size={22} />
            </span>
            <div className="text-left">
              <div className="font-display text-[20px] font-bold leading-tight">
                {isIn ? "Vào ca" : "Ra ca"} <span className="num">{fmtClock(r.event.time)}</span>
              </div>
              <div className="text-[13px]" style={{ color: tone }}>
                {isIn
                  ? late
                    ? `Đi muộn ${fmtMinutes(r.record.lateMinutes)} (ca ${r.shift.start})`
                    : `Đúng giờ · ca ${r.shift.name} ${r.shift.start}–${r.shift.end}`
                  : early
                    ? `Về sớm ${fmtMinutes(r.record.earlyMinutes)} (ca kết thúc ${r.shift.end})`
                    : r.record.overtimeMinutes > 0
                      ? `Tăng ca ${fmtMinutes(r.record.overtimeMinutes)} · làm ${fmtMinutes(r.record.workedMinutes)}`
                      : `Đã làm ${fmtMinutes(r.record.workedMinutes)} hôm nay`}
              </div>
            </div>
          </div>
          {r.warning && <p className="mt-3 text-[12.5px] text-[#f0b429]">{r.warning}</p>}
          <p className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[12px] text-white/40">
            <span>Khớp khuôn mặt {Math.round(r.event.confidence * 100)}%</span>
            {typeof r.event.liveness === "number" && <span>· Mặt thật {Math.round(r.event.liveness * 100)}%</span>}
            {r.event.challenge && <span>· {CHALLENGE[r.event.challenge as ChallengeKind]?.title ?? r.event.challenge} ✓</span>}
          </p>
        </div>
      </div>
    );
  }

  if (banner.kind === "confirm") {
    return (
      <div className="pop absolute inset-0 z-20 grid place-items-center bg-[#0a1411]/85 p-6 backdrop-blur-md">
        <div className="w-full max-w-md text-center">
          <Avatar name={banner.employee.name} src={banner.employee.thumb} size={88} className="mx-auto mb-4 border-4 border-[#f0b429]" />
          <div className="text-[14px] text-white/60">Độ khớp chưa cao ({Math.round(banner.confidence * 100)}%). Bạn có phải là</div>
          <h2 className="font-display text-[32px] font-bold leading-tight">{banner.employee.name}?</h2>
          <div className="num text-[13px] text-white/50">{banner.employee.code} · {banner.employee.department || "—"}</div>
          <div className="mt-6 flex justify-center gap-3">
            <button onClick={onCancel} className="btn btn-lg border-white/20 bg-white/5 text-white hover:bg-white/10">
              <Icon name="x" size={18} /> Không phải tôi
            </button>
            <button onClick={onConfirm} className="btn btn-lg border-transparent bg-[#3fb48a] text-[#06110c] hover:bg-[#55c49b]">
              <Icon name="check" size={18} /> Đúng, chấm công
            </button>
          </div>
          <p className="mt-4 text-[12px] text-white/40">Tự huỷ sau <span className="num">{countdown}</span>s · lượt này sẽ ghi “xác nhận tay” để Nhân sự kiểm tra</p>
        </div>
      </div>
    );
  }

  const color = banner.tone === "bad" ? "#ee6b7f" : banner.tone === "warn" ? "#f0b429" : banner.tone === "good" ? "#3fb48a" : "#9fb3aa";
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 p-4">
      <div className="pop mx-auto flex max-w-lg items-center gap-3 rounded-2xl border bg-[#0a1411]/85 px-4 py-3 backdrop-blur-md" style={{ borderColor: `${color}66` }}>
        {banner.employee ? (
          <Avatar name={banner.employee.name} src={banner.employee.thumb} size={40} />
        ) : (
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full" style={{ background: `${color}22`, color }}>
            <Icon name={banner.tone === "neutral" ? "info" : "alert"} size={18} />
          </span>
        )}
        <div className="min-w-0">
          <div className="font-display text-[15px] font-bold" style={{ color }}>{banner.title}</div>
          {banner.desc && <div className="text-[12.5px] text-white/70">{banner.desc}</div>}
        </div>
      </div>
    </div>
  );
}
