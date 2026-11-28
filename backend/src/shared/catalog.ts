// Giá, biến thể (dung tích × màu) và phần tự thiết kế.
// Dùng chung cho trình duyệt và backend (backend/src/shared/catalog.ts là bản sao, chỉ khác đuôi import).
import type { ColorOption, Customization, CustomLayer, FontId, LayerType, Product } from "./types/product.types.js";
import type { CartItem, CartLine } from "./types/order.types.js";

export const MAX_QTY = 99;
export const LOW_STOCK = 5;

/** Chênh lệch giá chuẩn so với dung tích nhỏ nhất, dùng khi sản phẩm không đặt giá riêng. */
export const SIZE_DELTA: Record<string, number> = { "500": 0, "700": 20000, "900": 40000 };

/** Bảng dung tích hiển thị ở trang sản phẩm. */
export const SIZE_INFO: Record<string, { height: string; diameter: string; weight: string; fits: string }> = {
  "500": { height: "22,5 cm", diameter: "7,2 cm", weight: "320 g", fits: "Túi xách, hộc xe máy, bàn học" },
  "700": { height: "25,8 cm", diameter: "7,8 cm", weight: "390 g", fits: "Ba lô đi làm, đi học cả ngày" },
  "900": { height: "28,6 cm", diameter: "8,6 cm", weight: "460 g", fits: "Phòng gym, đi phượt, dùng chung" },
};

export const sizeLabel = (s: string) => (s === "-" ? "Một cỡ" : `${s}ml`);

/* ---------- Tự thiết kế ---------- */

export const CUSTOM_TEXT_FEE = 30000;
export const CUSTOM_STICKER_FEE = 20000;
export const CUSTOM_TEXT_MAX = 14;

export const FONTS: { id: FontId; label: string }[] = [
  { id: "block", label: "Khối" },
  { id: "round", label: "Tròn" },
  { id: "script", label: "Viết tay" },
];

export const INKS: { id: string; label: string }[] = [
  { id: "#FFFFFF", label: "Trắng" },
  { id: "#0B2A36", label: "Đen mực" },
  { id: "#C8A15A", label: "Nhũ vàng" },
  { id: "#0688AE", label: "Xanh Hydron" },
  { id: "#E0603A", label: "Cam san hô" },
];

/** id sticker hợp lệ (hình vẽ nằm ở frontend/components/bottle/stickers.ts). */
export const STICKERS: { id: string; label: string }[] = [
  // Cổ điển & Tối giản
  { id: "song", label: "Sóng" },
  { id: "la", label: "Lá" },
  { id: "nui", label: "Núi" },
  { id: "sao", label: "Sao" },
  { id: "tim", label: "Tim" },
  { id: "set", label: "Tia sét" },
  { id: "mat-troi", label: "Mặt trời" },
  { id: "giot", label: "Giọt nước" },
  { id: "hinh-hoc", label: "Vòm cong" },
  // Linh vật & Thú cưng
  { id: "cho", label: "Cún cưng" },
  { id: "meo", label: "Mèo" },
  { id: "gau", label: "Gấu" },
  { id: "tho", label: "Thỏ" },
  { id: "capybara", label: "Capybara" },
  { id: "gau-truc", label: "Gấu trúc" },
  { id: "ho", label: "Hổ" },
  { id: "chim-canh-cut", label: "Chim cánh cụt" },
  { id: "khung-long", label: "Khủng long" },
  // Thể thao & Bóng đá
  { id: "bong-da", label: "Bóng đá" },
  { id: "cup", label: "Cúp" },
  { id: "ao-dau", label: "Áo đấu" },
  { id: "giay-da-bong", label: "Giày đinh" },
  { id: "khung-thanh", label: "Khung thành" },
  { id: "bong-ro", label: "Bóng rổ" },
  { id: "bong-chuyen", label: "Bóng chuyền" },
  { id: "tennis", label: "Tennis" },
  { id: "chay-bo", label: "Chạy bộ" },
  { id: "dap-xe", label: "Đạp xe" },
  { id: "gym", label: "Gym" },
  // Gaming
  { id: "tay-cam", label: "Tay cầm" },
  { id: "ban-phim", label: "Bàn phím" },
  { id: "chuot", label: "Chuột" },
  { id: "pixel-heart", label: "Tim 8-bit" },
  { id: "level-up", label: "Level Up" },
  // Ẩm thực
  { id: "ca-phe", label: "Cà phê" },
  { id: "tra-sua", label: "Trà sữa" },
  { id: "burger", label: "Burger" },
  { id: "pizza", label: "Pizza" },
  { id: "donut", label: "Donut" },
  { id: "kem", label: "Kem" },
  // Cute
  { id: "hoa", label: "Hoa" },
  { id: "may", label: "Mây" },
  { id: "cau-vong", label: "Cầu vồng" },
  { id: "mat-cuoi", label: "Mặt cười" },
  { id: "lap-lanh", label: "Lấp lánh" },
  // Cool
  { id: "lua", label: "Ngọn lửa" },
  { id: "dau-lau", label: "Đầu lâu" },
  { id: "doi-canh", label: "Đôi cánh" },
  { id: "vuong-mien", label: "Vương miện" },
  // Âm nhạc
  { id: "tai-nghe", label: "Tai nghe" },
  { id: "micro", label: "Micro" },
  { id: "guitar", label: "Guitar" },
  { id: "not-nhac", label: "Nốt nhạc" },
  { id: "loa", label: "Loa" },
  // Du lịch
  { id: "may-bay", label: "Máy bay" },
  { id: "may-anh", label: "Máy ảnh" },
  { id: "bai-bien", label: "Bãi biển" },
  { id: "la-ban", label: "La bàn" },
  // Vũ trụ
  { id: "hanh-tinh", label: "Hành tinh" },
  { id: "mat-trang", label: "Mặt trăng" },
  { id: "ten-lua", label: "Tên lửa" },
  { id: "phi-hanh-gia", label: "Phi hành gia" },
];

/** Số lớp và ảnh tối đa trên một bình: đủ cho bố cục phong phú, chặn dữ liệu rác làm nặng đơn. */
export const CUSTOM_LAYERS_MAX = 12;
export const CUSTOM_IMAGES_MAX = 4;
export const CUSTOM_NUMBER_MAX = 3;

const LAYER_TYPES: readonly LayerType[] = ["text", "number", "sticker", "image"];
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

const cleanText = (v: unknown) =>
  String(v ?? "")
    .replace(/[\u0000-\u001F\u007F<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CUSTOM_TEXT_MAX);

/** Số áo: chỉ chữ số (0 – 999), giống số in trên áo đấu. */
export const cleanNumber = (v: unknown) => String(v ?? "").replace(/\D/g, "").slice(0, CUSTOM_NUMBER_MAX);

const clampNum = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(Math.min(hi, Math.max(lo, n)) * 10000) / 10000 : d;
};

/**
 * Ảnh trong thiết kế: data URL ảnh (khi khách vừa tạo trên trình duyệt) hoặc link ảnh đã lưu
 * (https://… trên kho ảnh, /uploads/… khi chạy local). Backend kiểm tra thêm nguồn https.
 */
export const isDataImage = (s: string) => /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(s);
export const isImageRef = (s: string) => isDataImage(s) || /^https:\/\/[^\s"'<>\\]+$/.test(s) || /^\/uploads\/[\w.-]+$/.test(s);

function normalizeLayer(l: Partial<CustomLayer> | null | undefined, i: number): CustomLayer | undefined {
  if (!l || typeof l !== "object" || !LAYER_TYPES.includes(l.type as LayerType)) return undefined;
  const type = l.type as LayerType;
  let content = typeof l.content === "string" ? l.content : "";
  if (type === "text") content = cleanText(content);
  else if (type === "number") content = cleanNumber(content);
  else if (type === "sticker") content = STICKERS.some((s) => s.id === content) ? content : "";
  else content = isImageRef(content) ? content : "";
  if (!content) return undefined;
  const isType = type === "text" || type === "number";
  return {
    id: String(l.id ?? "").replace(/[^\w-]/g, "").slice(0, 48) || `${type}-${i}`,
    type,
    content,
    ...(isType ? { font: FONTS.some((f) => f.id === l.font) ? (l.font as FontId) : "block" } : {}),
    ...(typeof l.color === "string" && HEX_COLOR.test(l.color) ? { color: l.color.toUpperCase() } : {}),
    ...(type === "image" && typeof l.style === "string" ? { style: l.style.replace(/[^\w-]/g, "").slice(0, 16) } : {}),
    x: clampNum(l.x, 0, 1, 0.5),
    y: clampNum(l.y, 0.02, 0.98, 0.5),
    scale: clampNum(l.scale, 0.3, 3, 1),
    rotation: Math.round(clampNum(l.rotation, -180, 180, 0)),
  };
}

/** Làm sạch các lớp thiết kế: bỏ lớp sai kiểu, giới hạn số lớp và số ảnh, kẹp vị trí/kích thước/góc xoay. */
export function normalizeLayers(raw: unknown): CustomLayer[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomLayer[] = [];
  let images = 0;
  for (let i = 0; i < raw.length && out.length < CUSTOM_LAYERS_MAX; i++) {
    const l = normalizeLayer(raw[i], i);
    if (!l) continue;
    if (l.type === "image" && ++images > CUSTOM_IMAGES_MAX) continue;
    out.push(l);
  }
  return out;
}

/**
 * Làm sạch phần thiết kế: cắt độ dài, chỉ nhận font/màu mực/sticker có trong danh sách.
 * Có `layers` (trình thiết kế 3D) thì tên, số, sticker suy ra từ chính các lớp để phí và mô tả luôn khớp
 * với thứ thật sự được in, không phụ thuộc các trường cũ.
 */
export function normalizeCustom(c: Partial<Customization> | undefined, p?: Pick<Product, "customizable">): Customization | undefined {
  if (!c || typeof c !== "object" || (p && !p.customizable)) return undefined;
  const ink = typeof c.ink === "string" && HEX_COLOR.test(c.ink) ? c.ink.toUpperCase() : INKS[0].id;
  const font = FONTS.some((f) => f.id === c.font) ? (c.font as FontId) : "block";

  const layers = normalizeLayers(c.layers);
  if (layers.length > 0) {
    const textLayer = layers.find((l) => l.type === "text");
    const numberLayer = layers.find((l) => l.type === "number");
    const stickerLayer = layers.find((l) => l.type === "sticker");
    return {
      text: textLayer?.content ?? "",
      font: textLayer?.font ?? font,
      ink,
      ...(numberLayer ? { number: numberLayer.content, numberFont: numberLayer.font ?? "block" } : {}),
      ...(stickerLayer ? { sticker: stickerLayer.content } : {}),
      layers,
    };
  }

  const text = cleanText(c.text);
  const number = cleanNumber(c.number);
  const sticker = c.sticker && STICKERS.some((s) => s.id === c.sticker) ? c.sticker : undefined;
  const uploadedImage = typeof c.uploadedImage === "string" && isImageRef(c.uploadedImage) ? c.uploadedImage : undefined;
  if (!text && !number && !sticker && !uploadedImage) return undefined;
  const numberFont = FONTS.some((f) => f.id === c.numberFont) ? (c.numberFont as FontId) : font;
  const imageStyle = cleanText(c.uploadedImageStyle).replace(/[^\w-]/g, "").slice(0, 16);
  return {
    text,
    font,
    ink,
    ...(number ? { number, numberFont } : {}),
    ...(sticker ? { sticker } : {}),
    ...(uploadedImage ? { uploadedImage, ...(imageStyle ? { uploadedImageStyle: imageStyle } : {}) } : {}),
  };
}

/** Có in chữ/số, có dán sticker/ảnh: mỗi nhóm tính phí một lần. */
function customParts(c: Customization) {
  if (c.layers && c.layers.length > 0) {
    return {
      print: c.layers.some((l) => l.type === "text" || l.type === "number"),
      art: c.layers.some((l) => l.type === "sticker" || l.type === "image"),
    };
  }
  return { print: !!(c.text || c.number), art: !!(c.sticker || c.uploadedImage) };
}

export const customFee = (c?: Customization) => {
  if (!c) return 0;
  const { print, art } = customParts(c);
  return (print ? CUSTOM_TEXT_FEE : 0) + (art ? CUSTOM_STICKER_FEE : 0);
};

const fontLabel = (f?: FontId) => FONTS.find((x) => x.id === f)?.label ?? "Khối";
const inkLabel = (hex?: string) => INKS.find((i) => i.id === hex)?.label ?? hex ?? "Trắng";
export const stickerLabel = (id: string) => STICKERS.find((s) => s.id === id)?.label ?? id;

export function customLabel(c?: Customization) {
  if (!c) return undefined;
  const parts: string[] = [];
  if (c.layers && c.layers.length > 0) {
    for (const l of c.layers.filter((x) => x.type === "text")) parts.push(`In “${l.content}” (${fontLabel(l.font)}, ${inkLabel(l.color ?? c.ink)})`);
    for (const l of c.layers.filter((x) => x.type === "number")) parts.push(`Số áo “${l.content}”`);
    const stickers = c.layers.filter((x) => x.type === "sticker").map((l) => stickerLabel(l.content));
    if (stickers.length) parts.push(`Sticker ${[...new Set(stickers)].join(", ")}`);
    const images = c.layers.filter((x) => x.type === "image").length;
    if (images) parts.push(images > 1 ? `${images} ảnh/AI sticker riêng` : "Ảnh/AI sticker riêng");
    return parts.join(" · ");
  }
  if (c.text) parts.push(`In “${c.text}” (${fontLabel(c.font)}, ${inkLabel(c.ink)})`);
  if (c.number) parts.push(`Số áo “${c.number}”`);
  if (c.sticker) parts.push(`Sticker ${stickerLabel(c.sticker)}`);
  if (c.uploadedImage) parts.push("Ảnh/AI sticker riêng");
  return parts.join(" · ");
}

/** Băm ngắn (FNV-1a) để hai thiết kế khác nhau không bị gộp chung một dòng giỏ hàng. */
function hashString(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

const customKey = (c?: Customization) => {
  if (!c) return "";
  const layers = c.layers?.map(({ id: _id, ...rest }) => rest) ?? [];
  return hashString(JSON.stringify([c.text, c.font, c.ink, c.sticker ?? "", c.number ?? "", c.uploadedImage ?? "", layers]));
};

/* ---------- Biến thể ---------- */

export const defaultSize = (p: Pick<Product, "sizes">) => p.sizes[0] ?? "-";
export const defaultColor = (p: Pick<Product, "colors">) => p.colors[0]?.id ?? "-";
export const colorOf = (p: Pick<Product, "colors">, id: string): ColorOption | undefined => p.colors.find((c) => c.id === id);

export function sizePrice(p: Pick<Product, "base" | "sizes" | "sizePrices">, size: string) {
  if (!p.sizes.length) return p.base;
  return p.sizePrices?.[size] ?? p.base + (SIZE_DELTA[size] ?? 0);
}

/** Đơn giá một biến thể, đã cộng phí tự thiết kế. */
export function priceOf(p: Product, size = defaultSize(p), custom?: Customization) {
  return sizePrice(p, size) + customFee(custom);
}

/** Giá trước khuyến mãi của một dung tích, nếu sản phẩm đang giảm giá. */
export function compareAtOf(p: Product, size = defaultSize(p)) {
  if (!p.compareAt || p.compareAt <= p.base) return undefined;
  return p.compareAt + (sizePrice(p, size) - p.base);
}

/** Giá thấp nhất – cao nhất trên các dung tích, để hiển thị "từ …". */
export function priceRange(p: Product): [number, number] {
  const all = (p.sizes.length ? p.sizes : ["-"]).map((s) => sizePrice(p, s));
  return [Math.min(...all), Math.max(...all)];
}

export const variantKey = (size: string, color: string) => `${size}|${color}`;

export function variantLabel(p: Product, size: string, color: string) {
  const parts: string[] = [];
  if (p.sizes.length) parts.push(sizeLabel(size));
  const c = colorOf(p, color);
  if (c) parts.push(c.name);
  return parts.join(" · ") || "Một cỡ";
}

/** Số lượng còn lại, hoặc undefined nếu còn nhiều. */
export const stockOf = (p: Product, size: string, color: string) => p.stock?.[variantKey(size, color)];

/** Số lượng tối đa được đặt cho một biến thể. */
export const maxQtyOf = (p: Product, size = defaultSize(p), color = defaultColor(p)) => Math.min(MAX_QTY, stockOf(p, size, color) ?? MAX_QTY);

export const isValidVariant = (p: Product, size: string, color: string) =>
  (p.sizes.length ? p.sizes.includes(size) : size === "-") && (p.colors.length ? p.colors.some((c) => c.id === color) : color === "-");

export const keyOf = (l: Pick<CartLine, "slug" | "size" | "color" | "custom">) => `${l.slug}|${l.size}|${l.color}|${customKey(l.custom)}`;

export function toItems(lines: CartLine[], products: Product[]): CartItem[] {
  return lines.flatMap((l) => {
    const p = products.find((x) => x.slug === l.slug);
    if (!p || p.deleted || !isValidVariant(p, l.size, l.color)) return [];
    const custom = normalizeCustom(l.custom, p);
    const unit = priceOf(p, l.size, custom);
    const max = maxQtyOf(p, l.size, l.color);
    const qty = Math.max(0, Math.min(max, Math.floor(l.qty)));
    if (qty < 1) return [];
    const line: CartLine = { slug: l.slug, size: l.size, color: l.color, qty, ...(custom ? { custom } : {}) };
    return [
      {
        ...line,
        key: keyOf(line),
        name: p.name,
        ph: p.ph,
        variant: variantLabel(p, l.size, l.color),
        hex: colorOf(p, l.color)?.hex ?? "#0688AE",
        shape: p.shape,
        customLabel: customLabel(custom),
        unit,
        total: unit * qty,
        max,
      },
    ];
  });
}

/** Số lượng còn lại thấp nhất trên mọi biến thể, để hiện "Sắp hết". */
export function totalStockLow(p: Product) {
  const vals = Object.values(p.stock ?? {});
  return vals.length > 0 && vals.every((v) => v <= LOW_STOCK);
}
