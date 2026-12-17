"use client";

/**
 * Xác thực chủ động (active liveness) ngay trong trình duyệt bằng
 * MediaPipe Face Landmarker (Google) — 478 điểm mốc + blendshapes.
 * Ảnh in / ảnh trên điện thoại không thể chớp mắt hay quay đầu "thật"
 * (xoay một tấm ảnh phẳng không làm mũi dịch so với hai mắt).
 *
 * Tài nguyên được phục vụ nội bộ từ /public để kiosk chạy offline:
 *   /mediapipe/wasm/*  (runtime)   ·  /models/face_landmarker.task (model)
 */

import type { FaceLandmarker, FaceLandmarkerResult } from "@mediapipe/tasks-vision";
import type { ChallengeKind, LivenessMode } from "./types";

export const CHALLENGE: Record<ChallengeKind, { title: string; hint: string; icon: string }> = {
  blink: { title: "Hãy chớp mắt", hint: "Nhìn thẳng vào camera và chớp mắt một lần", icon: "👁" },
  turn_left: { title: "Quay đầu sang TRÁI", hint: "Quay chậm sang trái của bạn rồi nhìn lại camera", icon: "⟵" },
  turn_right: { title: "Quay đầu sang PHẢI", hint: "Quay chậm sang phải của bạn rồi nhìn lại camera", icon: "⟶" },
};

export function pickChallenge(mode: LivenessMode): ChallengeKind {
  if (mode === "blink") return "blink";
  const pool: ChallengeKind[] = ["blink", "blink", "turn_left", "turn_right"];
  return pool[Math.floor(Math.random() * pool.length)];
}

let landmarkerPromise: Promise<FaceLandmarker> | null = null;

/** Nạp (một lần) Face Landmarker; thử GPU trước, lỗi thì dùng CPU. */
export function getLandmarker(): Promise<FaceLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const { FilesetResolver, FaceLandmarker } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
      const make = (delegate: "GPU" | "CPU") =>
        FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: "/models/face_landmarker.task", delegate },
          runningMode: "VIDEO",
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: false,
        });
      try {
        return await make("GPU");
      } catch {
        return await make("CPU");
      }
    })().catch((e) => {
      landmarkerPromise = null;
      throw e;
    });
  }
  return landmarkerPromise;
}

export type TrackStatus = "no_face" | "center" | "progress" | "pass";

/**
 * Máy trạng thái cho một thử thách. Gọi update() mỗi khung hình.
 *  - blink: mở → nhắm (cả hai mắt) → mở lại
 *  - turn_*: nhìn thẳng → mũi lệch khỏi trung điểm hai mắt quá ngưỡng về đúng hướng
 */
export class ChallengeTracker {
  readonly kind: ChallengeKind;
  progress = 0;
  private sawOpen = false;
  private sawClosed = false;
  private centered = false;

  constructor(kind: ChallengeKind) {
    this.kind = kind;
  }

  update(res: FaceLandmarkerResult): TrackStatus {
    const lm = res.faceLandmarks?.[0];
    if (!lm || lm.length < 300) return "no_face";

    if (this.kind === "blink") {
      const cats = res.faceBlendshapes?.[0]?.categories ?? [];
      const get = (n: string) => cats.find((c) => c.categoryName === n)?.score ?? 0;
      const blink = (get("eyeBlinkLeft") + get("eyeBlinkRight")) / 2;
      if (!this.sawOpen) {
        if (blink < 0.3) this.sawOpen = true;
        return "center";
      }
      if (!this.sawClosed) {
        if (blink > 0.5) {
          this.sawClosed = true;
          this.progress = 0.6;
        } else this.progress = Math.max(this.progress, Math.min(0.5, blink));
        return "progress";
      }
      if (blink < 0.3) {
        this.progress = 1;
        return "pass";
      }
      return "progress";
    }

    // quay đầu: tỉ lệ lệch mũi so với trung điểm hai khoé mắt ngoài
    // (toạ độ ảnh gốc, chưa lật gương: quay sang trái của người → mũi dịch sang phải ảnh)
    const rightOuter = lm[33]; // khoé ngoài mắt phải (bên trái ảnh)
    const leftOuter = lm[263]; // khoé ngoài mắt trái (bên phải ảnh)
    const nose = lm[1];
    const eyeW = Math.abs(leftOuter.x - rightOuter.x) || 1e-6;
    const ratio = (nose.x - (leftOuter.x + rightOuter.x) / 2) / eyeW;
    const want = this.kind === "turn_left" ? 1 : -1;
    const signed = ratio * want;
    if (!this.centered) {
      if (Math.abs(ratio) < 0.12) this.centered = true;
      return "center";
    }
    this.progress = Math.max(this.progress, Math.min(1, Math.max(0, signed / 0.28)));
    if (signed >= 0.28) {
      this.progress = 1;
      return "pass";
    }
    return "progress";
  }
}
