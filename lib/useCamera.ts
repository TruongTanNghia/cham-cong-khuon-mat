"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

export type CameraState = "idle" | "starting" | "on" | "error";

/**
 * Quản lý webcam: xin quyền, gắn stream vào <video>, dọn dẹp khi unmount.
 * Component tự tạo videoRef và truyền vào để hook không phải trả ref ra ngoài.
 */
export function useCamera(videoRef: RefObject<HTMLVideoElement | null>) {
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<CameraState>("idle");
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setState("idle");
  }, [videoRef]);

  const start = useCallback(async () => {
    setState("starting");
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: "user",
        },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((t) => t.stop());
        setState("idle");
        return;
      }
      video.srcObject = stream;
      await video.play();
      setState("on");
    } catch (e) {
      const err = e as DOMException;
      setError(
        err?.name === "NotAllowedError"
          ? "Bạn đã từ chối quyền camera. Hãy cấp quyền trong cài đặt trình duyệt rồi thử lại."
          : err?.name === "NotFoundError"
            ? "Không tìm thấy webcam trên máy này."
            : `Không mở được camera: ${err?.message ?? String(e)}`
      );
      setState("error");
    }
  }, [videoRef]);

  useEffect(() => stop, [stop]);

  return { state, error, start, stop };
}
