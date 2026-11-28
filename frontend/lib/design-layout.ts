// Hình học của lớp in quanh thân bình: dùng chung cho cảnh 3D (vẽ, bấm chọn, kéo thả) và trình thiết kế
// (tìm chỗ trống khi thêm sticker để các lớp không chồng lên nhau).
//
// Lớp in là một tấm canvas quấn 360° quanh thân: x ∈ [0, 1] là vòng quanh thân (0.5 = mặt trước, hướng về camera),
// y ∈ [0, 1] là chiều cao dải in (1 = trên cùng). Canvas có W × H pixel, pixel vuông trên bề mặt thật.
import type { CustomLayer } from "@/shared/types/product.types";

/** Kích thước bình (đơn vị cảnh 3D) theo dung tích. */
export const SIZE_DIMS: Record<string, { h: number; r: number }> = {
  "500": { h: 2.2, r: 0.37 },
  "700": { h: 2.48, r: 0.4 },
  "900": { h: 2.74, r: 0.445 },
};

/** Dải in trên thân: từ 12% tới 74% chiều cao bình (tránh đáy bo và vai bình). */
export const BAND = { bottom: 0.12, top: 0.74 };
export const PRINT_W = 2048;

export function printSize(size: string) {
  const { h, r } = SIZE_DIMS[size] ?? SIZE_DIMS["700"];
  const bandH = h * (BAND.top - BAND.bottom);
  return { W: PRINT_W, H: Math.round((PRINT_W * bandH) / (2 * Math.PI * r)) };
}

/* ---------- Phông chữ ---------- */

const FONT_VAR: Record<string, { v: string; w: number; f: string }> = {
  block: { v: "--font-display-face", w: 700, f: "sans-serif" },
  round: { v: "--font-body-face", w: 800, f: "sans-serif" },
  script: { v: "--font-script-face", w: 700, f: "cursive" },
};

/** Chuỗi font cho canvas. Canvas không hiểu var(--…) nên phải đọc giá trị thật của biến CSS. */
export function canvasFont(id: string | undefined) {
  const spec = FONT_VAR[id ?? "block"] ?? FONT_VAR.block;
  let fam = spec.f;
  if (typeof document !== "undefined") {
    fam = getComputedStyle(document.documentElement).getPropertyValue(spec.v).trim() || spec.f;
  }
  return { css: (px: number) => `${spec.w} ${Math.round(px)}px ${fam}`, fam, w: spec.w };
}

/* ---------- Kích thước từng lớp (pixel trên canvas in) ---------- */

/** Cỡ chữ gốc (scale = 1). Số áo to hơn tên, giống áo đấu. */
export const basePx = (type: "text" | "number", H: number) => (type === "number" ? Math.min(H * 0.32, 280) : Math.min(H * 0.22, 190));
export const baseSticker = (W: number, H: number) => Math.min(H * 0.35, W * 0.18);
export const baseImage = (W: number, H: number) => Math.min(H * 0.45, W * 0.24);

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, font: string) {
  if (typeof document === "undefined") return text.length * 0.6;
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * 0.6;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

/** Tỉ lệ khung ảnh (rộng / cao) đã biết, để khung chọn ôm sát ảnh. Cảnh 3D cập nhật khi ảnh tải xong. */
const imageAspect = new Map<string, number>();
export const setImageAspect = (src: string, aspect: number) => imageAspect.set(src, aspect);

export type Box = { cx: number; cy: number; w: number; h: number; rot: number };

/** Khung (đã nhân scale, chưa xoay) của một lớp trên canvas in, tâm tại (cx, cy). */
export function layerBox(l: CustomLayer, W: number, H: number): Box {
  const scale = l.scale ?? 1;
  const cx = (l.x ?? 0.5) * W;
  const cy = (1 - (l.y ?? 0.5)) * H;
  const rot = l.rotation ?? 0;
  if (l.type === "text" || l.type === "number") {
    const px = basePx(l.type, H) * scale;
    const w = textWidth(l.content, canvasFont(l.font).css(px));
    return { cx, cy, w: Math.max(w, px * 0.6), h: px * 0.92, rot };
  }
  if (l.type === "sticker") {
    const s = baseSticker(W, H) * scale;
    return { cx, cy, w: s, h: s, rot };
  }
  const s = baseImage(W, H) * scale;
  const a = imageAspect.get(l.content) ?? 1;
  return a >= 1 ? { cx, cy, w: s, h: s / a, rot } : { cx, cy, w: s * a, h: s, rot };
}

/** Khoảng cách ngang ngắn nhất quanh thân (lớp nằm sát mép trái và mép phải canvas là kề nhau). */
export const wrapDx = (a: number, b: number, W: number) => {
  let d = a - b;
  if (d > W / 2) d -= W;
  if (d < -W / 2) d += W;
  return d;
};

/** Điểm (px, py) có nằm trong khung đã xoay của lớp không (cộng thêm lề pad để dễ bấm trên điện thoại). */
export function inBox(b: Box, px: number, py: number, W: number, pad = 0) {
  const dx = wrapDx(px, b.cx, W);
  const dy = py - b.cy;
  const t = (-b.rot * Math.PI) / 180;
  const lx = dx * Math.cos(t) - dy * Math.sin(t);
  const ly = dx * Math.sin(t) + dy * Math.cos(t);
  return Math.abs(lx) <= b.w / 2 + pad && Math.abs(ly) <= b.h / 2 + pad;
}

/** Lớp trên cùng tại điểm bấm (lớp vẽ sau nằm trên). */
export function hitLayer(layers: CustomLayer[], px: number, py: number, W: number, H: number, pad = 0): CustomLayer | undefined {
  for (let i = layers.length - 1; i >= 0; i--) {
    if (inBox(layerBox(layers[i], W, H), px, py, W, pad)) return layers[i];
  }
  return undefined;
}

/** Hình chữ nhật bao (không xoay) của khung đã xoay: dùng để ước lượng chồng lấn. */
function aabb(b: Box) {
  const t = (b.rot * Math.PI) / 180;
  const c = Math.abs(Math.cos(t));
  const s = Math.abs(Math.sin(t));
  return { w: b.w * c + b.h * s, h: b.w * s + b.h * c };
}

function overlapArea(a: Box, b: Box, W: number) {
  const A = aabb(a);
  const B = aabb(b);
  const ox = (A.w + B.w) / 2 - Math.abs(wrapDx(a.cx, b.cx, W));
  const oy = (A.h + B.h) / 2 - Math.abs(a.cy - b.cy);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

/**
 * Chỗ đặt (tâm, toạ độ chuẩn hoá) cho một khung kích thước `probe` (pixel) sao cho không đè lên `others`:
 * thử lưới vị trí ở nửa mặt trước bình, chọn chỗ ít chồng lấn nhất, hoà thì chọn chỗ gần điểm mong muốn.
 * Hết chỗ trống thì chọn chỗ chồng ít nhất.
 */
export function findFreeSpotForBox(
  others: CustomLayer[],
  probe: { w: number; h: number; rot?: number },
  size: string,
  prefer: { x: number; y: number } = { x: 0.5, y: 0.5 }
): { x: number; y: number } {
  const { W, H } = printSize(size);
  const boxes = others.map((l) => layerBox(l, W, H));
  if (boxes.length === 0) return prefer;
  const pb: Box = { cx: 0, cy: 0, w: probe.w, h: probe.h, rot: probe.rot ?? 0 };
  const halfY = aabb(pb).h / 2 / H;
  const yMin = Math.min(0.5, 0.04 + halfY);
  const yMax = Math.max(0.5, 0.96 - halfY);
  const area = pb.w * pb.h || 1;

  let best = prefer;
  let bestScore = Infinity;
  // Thử cả vòng thân bình (±0.5): mặt trước được ưu tiên nhờ điểm phạt khoảng cách, mặt trước kín chỗ thì
  // chi tiết mới sang hai bên / mặt sau thay vì đè lên nhau.
  for (let dxStep = 0; dxStep <= 28; dxStep++) {
    const dx = (dxStep % 2 === 0 ? 1 : -1) * Math.ceil(dxStep / 2) * 0.035;
    const x = prefer.x + dx;
    for (let y = yMin; y <= yMax + 1e-6; y += 0.02) {
      const box = { ...pb, cx: x * W, cy: (1 - y) * H };
      const overlap = boxes.reduce((sum, o) => sum + overlapArea(box, o, W), 0) / area;
      const dist = Math.hypot(dx * 2, y - prefer.y);
      const score = overlap * 10 + dist;
      if (score < bestScore - 1e-9) {
        bestScore = score;
        best = { x: ((x % 1) + 1) % 1, y };
      }
    }
  }
  return { x: Math.round(best.x * 10000) / 10000, y: Math.round(best.y * 10000) / 10000 };
}

/** Chỗ đặt một lớp mới không đè lên các lớp có sẵn (xem findFreeSpotForBox). */
export function findFreeSpot(
  layers: CustomLayer[],
  candidate: CustomLayer,
  size: string,
  prefer: { x: number; y: number } = { x: 0.5, y: 0.5 }
): { x: number; y: number } {
  const { W, H } = printSize(size);
  const probe = layerBox({ ...candidate, x: 0.5, y: 0.5 }, W, H);
  return findFreeSpotForBox(layers.filter((l) => l.id !== candidate.id), probe, size, prefer);
}

/** Khung bao chung (pixel, không xoay) của nhiều lớp, và tâm của nó theo toạ độ chuẩn hoá. */
export function unionBox(layers: CustomLayer[], size: string) {
  const { W, H } = printSize(size);
  const bs = layers.map((l) => {
    const b = layerBox(l, W, H);
    const a = aabb(b);
    return { cx: b.cx, cy: b.cy, w: a.w, h: a.h };
  });
  const ref = bs[0]?.cx ?? W / 2;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const b of bs) {
    const cx = ref + wrapDx(b.cx, ref, W);
    x0 = Math.min(x0, cx - b.w / 2);
    x1 = Math.max(x1, cx + b.w / 2);
    y0 = Math.min(y0, b.cy - b.h / 2);
    y1 = Math.max(y1, b.cy + b.h / 2);
  }
  return { w: x1 - x0, h: y1 - y0, x: ((((x0 + x1) / 2 / W) % 1) + 1) % 1, y: 1 - (y0 + y1) / 2 / H };
}
