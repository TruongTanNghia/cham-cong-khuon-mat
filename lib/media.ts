/** Tiện ích ảnh phía UI — mọi suy luận khuôn mặt nằm ở backend Python */

/** Đọc File ảnh thành HTMLImageElement đã decode xong */
export function fileToImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Không đọc được ảnh: ${file.name}`));
    };
    img.src = url;
  });
}

/** Chụp khung hình hiện tại của video thành JPEG, thu nhỏ về maxW để gửi nhanh */
export function grabFrame(
  video: HTMLVideoElement,
  work: HTMLCanvasElement,
  maxW = 480,
  quality = 0.75
): Promise<{ blob: Blob; scale: number } | null> {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return Promise.resolve(null);
  const scale = Math.min(1, maxW / vw);
  work.width = Math.round(vw * scale);
  work.height = Math.round(vh * scale);
  const ctx = work.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(video, 0, 0, work.width, work.height);
  return new Promise((resolve) =>
    work.toBlob(
      (b) => resolve(b ? { blob: b, scale } : null),
      "image/jpeg",
      quality
    )
  );
}

/** Chụp khung hình video ở độ phân giải gốc (dùng khi đăng ký mẫu) */
export function videoToBlob(
  video: HTMLVideoElement,
  quality = 0.9
): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.width) return Promise.resolve(null);
  ctx.drawImage(video, 0, 0);
  return new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/jpeg", quality)
  );
}

/** Cắt vùng khuôn mặt từ nguồn (video/ảnh) thành thumbnail dataURL */
export function cropThumb(
  source: HTMLVideoElement | HTMLImageElement,
  box: { x: number; y: number; width: number; height: number },
  size = 112,
  mirror = false
): string | null {
  const sw =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source.naturalWidth;
  const sh =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source.naturalHeight;
  const pad = 0.25;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const side = Math.max(box.width, box.height) * (1 + pad);
  const sx = Math.max(0, cx - side / 2);
  const sy = Math.max(0, cy - side / 2);
  const s = Math.min(side, sw - sx, sh - sy);
  if (s <= 0) return null;

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  if (mirror) {
    ctx.translate(size, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, sx, sy, s, s, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", 0.82);
}

/** Chọn khuôn mặt lớn nhất trong danh sách (khi ảnh có nhiều mặt) */
export function largestFace<T extends { w: number; h: number }>(
  faces: T[]
): T | null {
  let best: T | null = null;
  for (const f of faces) {
    if (!best || f.w * f.h > best.w * best.h) best = f;
  }
  return best;
}
