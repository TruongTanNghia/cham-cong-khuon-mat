"use client";

import { useEffect, useRef, useState } from "react";
import { analyzeImage, type Sample } from "@/lib/api";
import { cropThumb, fileToImage, largestFace, videoToBlob } from "@/lib/media";
import { useCamera } from "@/lib/useCamera";
import { Icon, Segmented, Spinner } from "@/components/ui";

type Mode = "webcam" | "upload";

/**
 * Thu mẫu khuôn mặt (webcam hoặc ảnh tải lên). Mỗi mẫu = embedding 128D + thumbnail.
 * Dùng chung cho tạo nhân viên mới và bổ sung mẫu.
 */
export default function FaceEnroll({
  samples,
  onChange,
  recommended = 3,
}: {
  samples: Sample[];
  onChange: (s: Sample[]) => void;
  recommended?: number;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const camera = useCamera(videoRef);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<Mode>("webcam");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    if (mode === "webcam") void camera.start();
    else camera.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const capture = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    setBusy(true);
    setMsg(null);
    try {
      const blob = await videoToBlob(video);
      if (!blob) throw new Error("Không chụp được khung hình");
      const faces = await analyzeImage(blob);
      if (faces.length > 1) {
        setMsg("Có nhiều hơn một khuôn mặt trong khung hình. Chỉ nên có đúng người cần đăng ký.");
        return;
      }
      const face = largestFace(faces);
      if (!face) {
        setMsg("Không thấy khuôn mặt. Hãy nhìn thẳng vào camera, đủ sáng, bỏ khẩu trang.");
        return;
      }
      setFlash(true);
      setTimeout(() => setFlash(false), 180);
      const thumb = cropThumb(video, { x: face.x, y: face.y, width: face.w, height: face.h }, 112, true);
      onChange([...samples, { embedding: face.embedding, thumb }]);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setMsg(null);
    const errors: string[] = [];
    const next = [...samples];
    try {
      for (const file of Array.from(files)) {
        try {
          const faces = await analyzeImage(file);
          const face = largestFace(faces);
          if (!face) {
            errors.push(`${file.name}: không thấy khuôn mặt`);
            continue;
          }
          const img = await fileToImage(file);
          const thumb = cropThumb(img, { x: face.x, y: face.y, width: face.w, height: face.h }, 112, false);
          URL.revokeObjectURL(img.src);
          next.push({ embedding: face.embedding, thumb });
        } catch (e) {
          errors.push(e instanceof Error ? e.message : String(e));
        }
      }
      onChange(next);
      if (errors.length) setMsg(errors.join(" · "));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="grid gap-4 md:grid-cols-[1fr_200px]">
      <div>
        <div className="mb-3 flex items-center justify-between gap-3">
          <Segmented
            size="sm"
            value={mode}
            onChange={setMode}
            options={[
              { value: "webcam", label: "Webcam" },
              { value: "upload", label: "Tải ảnh lên" },
            ]}
          />
          <span className="text-xs text-mut">
            Khuyến nghị <b className="text-ink">{recommended}–5 mẫu</b> ở các góc khác nhau
          </span>
        </div>

        {mode === "webcam" ? (
          <div className="relative overflow-hidden rounded-xl border border-line bg-black">
            <div className="relative aspect-[4/3]">
              <video ref={videoRef} muted playsInline className="absolute inset-0 h-full w-full object-cover [transform:scaleX(-1)]" />
              {flash && <div className="absolute inset-0 bg-white/70" />}
              {/* khung gợi ý vị trí mặt */}
              <div className="pointer-events-none absolute inset-0 grid place-items-center">
                <div className="h-[62%] w-[42%] rounded-[50%] border-2 border-dashed border-white/50" />
              </div>
              {camera.state !== "on" && (
                <div className="absolute inset-0 grid place-items-center bg-black/60 text-center text-sm text-white/80">
                  {camera.state === "starting" ? (
                    <span className="flex items-center gap-2"><Spinner /> Đang mở camera…</span>
                  ) : (
                    <div className="px-6">
                      <p>{camera.error ?? "Camera chưa bật"}</p>
                      <button onClick={() => void camera.start()} className="btn btn-sm mt-3">Thử lại</button>
                    </div>
                  )}
                </div>
              )}
              <div className="absolute inset-x-0 bottom-3 flex justify-center">
                <button
                  onClick={() => void capture()}
                  disabled={busy || camera.state !== "on"}
                  className="btn btn-primary shadow-float"
                >
                  {busy ? <Spinner /> : <Icon name="camera" size={16} />}
                  {busy ? "Đang xử lý…" : "Chụp mẫu"}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <label className="grid aspect-[4/3] cursor-pointer place-items-center rounded-xl border-2 border-dashed border-line-strong bg-surface-2 text-center transition-colors hover:border-brand">
            <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void handleFiles(e.target.files)} />
            <div className="px-6">
              <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-surface text-brand shadow-card">
                {busy ? <Spinner size={20} /> : <Icon name="upload" size={22} />}
              </span>
              <p className="text-[14px] font-semibold text-ink">{busy ? "Đang phân tích ảnh…" : "Bấm để chọn ảnh chân dung"}</p>
              <p className="mt-1 text-xs text-mut">Có thể chọn nhiều ảnh. Mỗi ảnh nên có đúng một khuôn mặt, rõ nét.</p>
            </div>
          </label>
        )}
        {msg && <p className="mt-2 text-xs text-bad">{msg}</p>}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="label !mb-0">Mẫu đã thu</span>
          <span className={`num text-xs font-bold ${samples.length >= recommended ? "text-good" : "text-mut"}`}>
            {samples.length}/{recommended}
          </span>
        </div>
        <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${Math.min(100, (samples.length / recommended) * 100)}%` }} />
        </div>
        {samples.length === 0 ? (
          <p className="inset p-3 text-xs text-mut">Chưa có mẫu. Chụp từ webcam hoặc tải ảnh lên.</p>
        ) : (
          <div className="grid grid-cols-4 gap-1.5 md:grid-cols-3">
            {samples.map((s, i) => (
              <div key={i} className="group relative">
                {s.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.thumb} alt={`Mẫu ${i + 1}`} className="aspect-square w-full rounded-lg border border-line object-cover" />
                ) : (
                  <div className="grid aspect-square w-full place-items-center rounded-lg border border-line bg-surface-2 text-xs text-mut">#{i + 1}</div>
                )}
                <button
                  type="button"
                  onClick={() => onChange(samples.filter((_, j) => j !== i))}
                  title="Xoá mẫu"
                  className="absolute -right-1 -top-1 hidden h-5 w-5 place-items-center rounded-full bg-bad text-white group-hover:grid"
                >
                  <Icon name="x" size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
