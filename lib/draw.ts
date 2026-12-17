export type HudBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  sub?: string;
  /** known: xanh, unknown: vàng, inactive: đỏ, pending: xám */
  kind: "known" | "unknown" | "inactive" | "pending";
};

const COLORS: Record<HudBox["kind"], string> = {
  known: "#3fb48a",
  unknown: "#f0b429",
  inactive: "#ee6b7f",
  pending: "#8aa0b0",
};

let fontCache: string | null = null;
function hudFont(size: number): string {
  if (fontCache === null) {
    const fam = getComputedStyle(document.documentElement).getPropertyValue("--font-bevn").trim();
    fontCache = fam || "sans-serif";
  }
  return `600 ${Math.round(size)}px ${fontCache}, sans-serif`;
}

/**
 * Vẽ khung góc vuông + nhãn tên. mirror=true khi video hiển thị lật gương.
 */
export function drawHudBoxes(ctx: CanvasRenderingContext2D, boxes: HudBox[], mirror: boolean, scale = 1) {
  const W = ctx.canvas.width;
  ctx.clearRect(0, 0, W, ctx.canvas.height);

  for (const b of boxes) {
    const x = mirror ? W - b.x - b.width : b.x;
    const { y, width: w, height: h } = b;
    const color = COLORS[b.kind];
    const c = Math.max(10, Math.min(w, h) * 0.22);

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5 * scale;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x, y + c); ctx.lineTo(x, y); ctx.lineTo(x + c, y);
    ctx.moveTo(x + w - c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + c);
    ctx.moveTo(x + w, y + h - c); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - c, y + h);
    ctx.moveTo(x + c, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - c);
    ctx.stroke();

    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1 * scale;
    ctx.strokeRect(x, y, w, h);
    ctx.globalAlpha = 1;

    const text = b.sub ? `${b.label}  ${b.sub}` : b.label;
    ctx.font = hudFont(14 * scale);
    const tw = ctx.measureText(text).width;
    const pad = 8 * scale;
    const lh = 24 * scale;
    const ly = y - lh - 6 * scale < 4 ? y + h + 8 * scale : y - lh - 6 * scale;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x - 1, ly, tw + pad * 2, lh, 6 * scale);
    ctx.fill();
    ctx.fillStyle = "#06110c";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x - 1 + pad, ly + lh / 2);
  }
}
