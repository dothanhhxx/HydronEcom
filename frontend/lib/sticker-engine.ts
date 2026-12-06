// AI Sticker Maker chạy ngay trên trình duyệt: biến ảnh chụp (thú cưng, logo, hình vẽ, chân dung)
// thành sticker decal cắt bế (die-cut) — chủ thể tách nền, lọc màu theo phong cách, viền TRẮNG bo tròn đều bao quanh
// giống sticker dán thật, để hình nổi rõ trên nền sơn nhám của bình (kể cả bình màu tối).
//
// Quy trình: nạp & thu nhỏ ảnh → tách nền (loang từ mép ảnh) → lọc màu → cắt sát chủ thể →
// tạo viền trắng bằng biến đổi khoảng cách (EDT) → xuất WebP/PNG trong suốt.

export type StickerStyleId = "cute" | "bold" | "minimal" | "cartoon" | "anime" | "pixel" | "graffiti" | "sport" | "vintage" | "3d";

export type StickerStyleOption = {
  id: StickerStyleId;
  name: string;
  desc: string;
  tag: string;
  /** Độ dày viền trắng so với cỡ sticker (1 = chuẩn). Mọi phong cách đều viền trắng như decal cắt bế thật. */
  border: number;
};

export const STICKER_STYLES: StickerStyleOption[] = [
  { id: "cute", name: "Cute Dễ thương", desc: "Màu pastel ngọt ngào, viền trắng dày tròn trịa", tag: "🌸 Pastel", border: 1.15 },
  { id: "bold", name: "Bold Nổi bật", desc: "Màu rực rỡ, tương phản mạnh, viền trắng dày", tag: "⚡ Nổi bật", border: 1.2 },
  { id: "minimal", name: "Minimal Tối giản", desc: "Hai tông sạch sẽ, đường nét thanh lịch", tag: "✨ Tối giản", border: 0.85 },
  { id: "cartoon", name: "Cartoon Hoạt hình", desc: "Mảng màu phẳng kiểu truyện tranh", tag: "🎨 Comic", border: 1.1 },
  { id: "anime", name: "Anime Nhật Bản", desc: "Tone màu tươi sáng, ánh sáng mềm", tag: "✨ Anime", border: 1 },
  { id: "pixel", name: "Pixel 8-Bit", desc: "Điểm ảnh retro phong cách game cổ điển", tag: "👾 8-Bit", border: 0.9 },
  { id: "graffiti", name: "Graffiti Đường phố", desc: "Tương phản cao, vàng – đen kiểu street art", tag: "🔥 Street", border: 1.15 },
  { id: "sport", name: "Sport Thể thao", desc: "Màu đậm, sắc nét như huy hiệu câu lạc bộ", tag: "🏆 Thể thao", border: 1.1 },
  { id: "vintage", name: "Vintage Cổ điển", desc: "Sepia ấm kiểu phim cũ", tag: "🎞️ Retro", border: 1 },
  { id: "3d", name: "3D Phồng nổi", desc: "Sticker nổi bóng bẩy có độ dày và bóng đổ", tag: "💎 3D Puffy", border: 1.25 },
];

export class StickerError extends Error {}

/** Ảnh tải lên tối đa 15MB, định dạng trình duyệt đọc được. */
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
/** Cạnh dài tối đa của ảnh gốc lưu lại (dán "ảnh gốc" lên bình, gửi kèm đơn để in). */
const RAW_MAX = 1024;
/** Cạnh dài tối đa khi làm sticker: đủ nét cho bản in, đủ nhẹ để xử lý nhanh trên điện thoại. */
const WORK_MAX = 640;

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.decoding = "async";
    el.onload = () => (el.naturalWidth > 0 ? resolve(el) : reject(new StickerError("Ảnh rỗng hoặc bị hỏng.")));
    el.onerror = () => reject(new StickerError("Trình duyệt không đọc được ảnh này. Bạn chọn ảnh JPG, PNG hoặc WebP nhé."));
    el.src = src;
  });
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new StickerError("Thiết bị không hỗ trợ xử lý ảnh (canvas).");
  return { c, ctx };
}

function fit(w: number, h: number, max: number) {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Xuất WebP (nhẹ, giữ nền trong suốt); trình duyệt không hỗ trợ thì dùng PNG. */
function exportCanvas(c: HTMLCanvasElement, opaque = false) {
  const webp = c.toDataURL("image/webp", 0.92);
  if (webp.startsWith("data:image/webp")) return webp;
  return opaque ? c.toDataURL("image/jpeg", 0.9) : c.toDataURL("image/png");
}

function hasTransparency(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const d = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 250) return true;
  return false;
}

/**
 * Đọc file ảnh khách chọn → data URL đã thu nhỏ (≤ 1024px), giữ nền trong suốt nếu có.
 * Ảnh chụp điện thoại 12MP (~5MB) còn ~150KB: lưu giỏ hàng và gửi đơn không bị quá nặng.
 */
export async function prepareUpload(file: File): Promise<string> {
  if (/heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name)) {
    throw new StickerError("Ảnh HEIC (iPhone) chưa đọc được trên trình duyệt này. Bạn chụp màn hình ảnh hoặc chọn ảnh JPG/PNG nhé.");
  }
  if (file.type && !file.type.startsWith("image/")) throw new StickerError("File này không phải ảnh. Bạn chọn ảnh JPG, PNG hoặc WebP nhé.");
  if (file.size > MAX_UPLOAD_BYTES) throw new StickerError("Ảnh nặng quá 15MB. Bạn chọn ảnh nhỏ hơn nhé.");
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const { w, h } = fit(img.naturalWidth, img.naturalHeight, RAW_MAX);
    const { c, ctx } = makeCanvas(w, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);
    return exportCanvas(c, !hasTransparency(ctx, w, h));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ---------- Tách nền ---------- */

/** Khoảng cách màu có trọng số theo độ nhạy của mắt. */
const colorDist = (r1: number, g1: number, b1: number, r2: number, g2: number, b2: number) =>
  Math.sqrt(0.3 * (r1 - r2) ** 2 + 0.59 * (g1 - g2) ** 2 + 0.11 * (b1 - b2) ** 2);

/**
 * Tách nền bằng cách loang từ mép ảnh: chỉ xoá vùng nền NỐI LIỀN với mép (không đục lỗ phần chủ thể có màu
 * giống nền, như áo trắng trên nền trắng). Màu nền ước lượng bằng trung vị các điểm ở mép.
 * Trả về false khi không thấy nền rõ ràng (ảnh không có nền đồng màu) — khi đó giữ nguyên ảnh.
 */
function removeBackground(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const n = w * h;

  // Trung vị màu ở mép
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  const sample = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]);
  };
  const step = Math.max(1, Math.floor((w + h) / 200));
  for (let x = 0; x < w; x += step) { sample(x, 0); sample(x, h - 1); }
  for (let y = 0; y < h; y += step) { sample(0, y); sample(w - 1, y); }
  const med = (a: number[]) => [...a].sort((p, q) => p - q)[a.length >> 1];
  const br = med(rs), bg = med(gs), bb = med(bs);

  // Mép ảnh phải phần lớn giống màu nền, nếu không thì đây là ảnh không có nền đơn sắc.
  let borderLike = 0;
  for (let k = 0; k < rs.length; k++) if (colorDist(rs[k], gs[k], bs[k], br, bg, bb) < 40) borderLike++;
  if (borderLike / rs.length < 0.55) return false;

  const TOL = 38; // chắc chắn là nền
  const SOFT = 24; // vùng chuyển tiếp làm mờ mép
  const dist = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    dist[p] = colorDist(d[i], d[i + 1], d[i + 2], br, bg, bb);
  }

  const bgMask = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  const push = (p: number) => {
    if (!bgMask[p] && dist[p] < TOL) {
      bgMask[p] = 1;
      queue[tail++] = p;
    }
  };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (p >= w) push(p - w);
    if (p < n - w) push(p + w);
  }

  const removed = tail / n;
  if (removed < 0.02 || removed > 0.97) return false; // không có nền, hoặc nuốt mất cả chủ thể

  for (let p = 0; p < n; p++) {
    if (bgMask[p]) {
      d[p * 4 + 3] = 0;
      continue;
    }
    // Mép chủ thể sát nền: làm mờ dần để không lởm chởm răng cưa.
    const x = p % w;
    const nearBg = (x > 0 && bgMask[p - 1]) || (x < w - 1 && bgMask[p + 1]) || (p >= w && bgMask[p - w]) || (p < n - w && bgMask[p + w]);
    if (nearBg && dist[p] < TOL + SOFT) {
      const ratio = Math.min(1, Math.max(0, (dist[p] - TOL * 0.6) / (SOFT + TOL * 0.4)));
      d[p * 4 + 3] = Math.round(d[p * 4 + 3] * ratio);
    }
  }
  ctx.putImageData(img, 0, 0);
  return true;
}

/* ---------- Lọc màu theo phong cách ---------- */

function applyStyleFilter(ctx: CanvasRenderingContext2D, w: number, h: number, style: StickerStyleId) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 10) continue;
    let r = d[i], g = d[i + 1], b = d[i + 2];
    const lum = r * 0.299 + g * 0.587 + b * 0.114;
    switch (style) {
      case "cute":
        r = r * 1.08 + 20; g = g * 1.04 + 14; b = b * 1.06 + 18;
        break;
      case "bold": {
        const avg = (r + g + b) / 3;
        r = avg + (r - avg) * 1.5; g = avg + (g - avg) * 1.5; b = avg + (b - avg) * 1.5;
        r = (r - 128) * 1.12 + 128; g = (g - 128) * 1.12 + 128; b = (b - 128) * 1.12 + 128;
        break;
      }
      case "minimal":
        // Hai tông mực xanh đậm / kem (không dùng trắng tinh để không lẫn vào viền trắng).
        if (lum > 140) { r = 240; g = 232; b = 216; } else { r = 14; g = 42; b = 54; }
        break;
      case "cartoon": {
        const s = 52;
        r = Math.round(r / s) * s; g = Math.round(g / s) * s; b = Math.round(b / s) * s;
        break;
      }
      case "anime":
        r = r * 1.06 + 12; g = g * 1.04 + 8; b = b * 1.12 + 18;
        break;
      case "pixel":
        r = Math.round(r / 40) * 40; g = Math.round(g / 40) * 40; b = Math.round(b / 40) * 40;
        break;
      case "graffiti":
        if (lum > 140) { r = 255; g = 214; b = 0; } else { r *= 0.55; g *= 0.55; b *= 0.6; }
        break;
      case "sport": {
        const avg = (r + g + b) / 3;
        r = avg + (r - avg) * 1.3; g = avg + (g - avg) * 1.3 + 6; b = avg + (b - avg) * 1.3 + 14;
        break;
      }
      case "vintage": {
        const tr = r * 0.393 + g * 0.769 + b * 0.189;
        const tg = r * 0.349 + g * 0.686 + b * 0.168;
        const tb = r * 0.272 + g * 0.534 + b * 0.131;
        r = tr * 0.92; g = tg * 0.92; b = tb * 0.92;
        break;
      }
      case "3d":
        break;
    }
    d[i] = clamp(r); d[i + 1] = clamp(g); d[i + 2] = clamp(b);
  }
  ctx.putImageData(img, 0, 0);

  if (style === "pixel") {
    const sw = Math.max(8, Math.floor(w / 6.5));
    const sh = Math.max(8, Math.floor(h / 6.5));
    const tmp = makeCanvas(sw, sh);
    tmp.ctx.imageSmoothingEnabled = false;
    tmp.ctx.drawImage(ctx.canvas, 0, 0, sw, sh);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp.c, 0, 0, sw, sh, 0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
  }
}

/* ---------- Cắt sát + viền trắng die-cut ---------- */

/** Khung bao phần không trong suốt. null nếu ảnh trống. */
function alphaBounds(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3] > 24) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Biến đổi khoảng cách Euclid 1 chiều (Felzenszwalb–Huttenlocher), dùng lặp theo hàng rồi theo cột. */
function edt1d(f: Float64Array, n: number, out: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    out[q] = (q - v[k]) ** 2 + f[v[k]];
  }
}

/** Khoảng cách (pixel) từ mỗi điểm tới điểm thuộc mặt nạ gần nhất. */
function distanceField(mask: Uint8Array, w: number, h: number) {
  const INF = 1e9;
  const grid = new Float32Array(w * h);
  for (let i = 0; i < grid.length; i++) grid[i] = mask[i] ? 0 : INF;
  const m = Math.max(w, h);
  const f = new Float64Array(m), out = new Float64Array(m), v = new Int32Array(m), z = new Float64Array(m + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, h, out, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = out[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    edt1d(f, w, out, v, z);
    for (let x = 0; x < w; x++) grid[y * w + x] = Math.sqrt(out[x]);
  }
  return grid;
}

/** Lấp lỗ bên trong chủ thể (sticker cắt bế thật không có lỗ thủng). */
function fillHoles(mask: Uint8Array, w: number, h: number) {
  const outside = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;
  const push = (p: number) => {
    if (!mask[p] && !outside[p]) {
      outside[p] = 1;
      queue[tail++] = p;
    }
  };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (p >= w) push(p - w);
    if (p < mask.length - w) push(p + w);
  }
  for (let p = 0; p < mask.length; p++) if (!outside[p]) mask[p] = 1;
}

/**
 * Tạo sticker die-cut: viền trắng dày đều, bo tròn theo hình chủ thể, mép mịn (khử răng cưa từ trường khoảng cách),
 * thêm một nét viền xám rất mảnh ngoài cùng để viền trắng vẫn rõ trên bình màu trắng/kem, và bóng đổ nhẹ.
 */
function dieCut(subject: HTMLCanvasElement, style: StickerStyleOption): HTMLCanvasElement {
  const sw = subject.width, sh = subject.height;
  const R = Math.max(6, Math.min(30, Math.round(Math.max(sw, sh) * 0.04 * style.border)));
  const EDGE = Math.max(1.2, R * 0.12);
  const shadow = style.id === "3d" ? Math.round(R * 0.9) : Math.round(R * 0.45);
  const P = R + Math.ceil(EDGE) + shadow + 4;
  const W = sw + P * 2, H = sh + P * 2;

  const sctx = subject.getContext("2d", { willReadFrequently: true })!;
  const sd = sctx.getImageData(0, 0, sw, sh).data;
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) if (sd[(y * sw + x) * 4 + 3] > 40) mask[(y + P) * W + x + P] = 1;
  fillHoles(mask, W, H);
  const dist = distanceField(mask, W, H);

  // Lớp viền: alpha theo khoảng cách → mép tròn, mịn.
  const out = makeCanvas(W, H);
  const border = out.ctx.createImageData(W, H);
  const bd = border.data;
  for (let p = 0; p < W * H; p++) {
    const dd = dist[p];
    const white = Math.min(1, Math.max(0, R + 0.5 - dd));
    const edge = Math.min(1, Math.max(0, R + EDGE + 0.5 - dd));
    if (edge <= 0) continue;
    // Pha: trong viền trắng là trắng; vành ngoài mảnh là xám xanh nhạt.
    const a = white + (1 - white) * edge * 0.32;
    const k = a > 0 ? white / a : 1;
    bd[p * 4] = Math.round(255 * k + 150 * (1 - k));
    bd[p * 4 + 1] = Math.round(255 * k + 168 * (1 - k));
    bd[p * 4 + 2] = Math.round(255 * k + 176 * (1 - k));
    bd[p * 4 + 3] = Math.round(a * 255);
  }
  const borderCanvas = makeCanvas(W, H);
  borderCanvas.ctx.putImageData(border, 0, 0);

  // Bóng đổ nhẹ như decal dán nổi trên bề mặt.
  out.ctx.save();
  out.ctx.shadowColor = "rgba(11, 42, 54, 0.28)";
  out.ctx.shadowBlur = shadow;
  out.ctx.shadowOffsetY = Math.round(shadow * 0.45);
  out.ctx.drawImage(borderCanvas.c, 0, 0);
  out.ctx.restore();
  out.ctx.drawImage(borderCanvas.c, 0, 0);

  out.ctx.drawImage(subject, P, P);

  if (style.id === "3d") {
    out.ctx.save();
    out.ctx.globalCompositeOperation = "source-atop";
    const g = out.ctx.createLinearGradient(0, 0, W * 0.8, H * 0.8);
    g.addColorStop(0, "rgba(255,255,255,0.45)");
    g.addColorStop(0.32, "rgba(255,255,255,0.12)");
    g.addColorStop(0.55, "rgba(255,255,255,0)");
    g.addColorStop(1, "rgba(0,0,0,0.14)");
    out.ctx.fillStyle = g;
    out.ctx.fillRect(0, 0, W, H);
    out.ctx.restore();
  }
  return out.c;
}

export type StickerResult = { dataUrl: string; bgRemoved: boolean };

/**
 * Ảnh (data URL) → sticker die-cut viền trắng.
 * @param removeBg tách nền. Ảnh không có nền đồng màu thì giữ nguyên khung ảnh (viền trắng bo theo khung).
 */
export async function makeSticker(src: string, styleId: StickerStyleId = "cute", options?: { removeBg?: boolean }): Promise<StickerResult> {
  const style = STICKER_STYLES.find((s) => s.id === styleId) ?? STICKER_STYLES[0];
  const img = await loadImage(src);
  await nextFrame(); // nhường một khung hình để giao diện kịp hiện "Đang xử lý"
  const { w, h } = fit(img.naturalWidth, img.naturalHeight, WORK_MAX);
  const work = makeCanvas(w, h);
  work.ctx.imageSmoothingQuality = "high";
  work.ctx.drawImage(img, 0, 0, w, h);

  let bgRemoved = false;
  const transparent = hasTransparency(work.ctx, w, h);
  if (options?.removeBg !== false && !transparent) bgRemoved = removeBackground(work.ctx, w, h);

  applyStyleFilter(work.ctx, w, h, style.id);

  const box = alphaBounds(work.ctx, w, h);
  if (!box) throw new StickerError("Ảnh gần như trong suốt hoàn toàn, không có gì để làm sticker.");
  const pad = 2;
  const crop = makeCanvas(box.w + pad * 2, box.h + pad * 2);
  crop.ctx.drawImage(work.c, box.x, box.y, box.w, box.h, pad, pad, box.w, box.h);

  await nextFrame();
  const sticker = dieCut(crop.c, style);
  return { dataUrl: exportCanvas(sticker), bgRemoved: bgRemoved || transparent };
}

/** Giữ API cũ: trả về data URL sticker. */
export async function processImageToSticker(src: string, styleId: StickerStyleId = "cute", options?: { removeBg?: boolean; maxWidth?: number }) {
  return (await makeSticker(src, styleId, options)).dataUrl;
}
