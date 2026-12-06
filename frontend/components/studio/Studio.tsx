"use client";

// HYDRO CUSTOM STUDIO - Trình thiết kế bình giữ nhiệt 3D.
// Trái: mô hình 3D xoay 360°, bấm chọn chi tiết ngay trên bình để kéo thả, xoay, phóng to/thu nhỏ.
// Phải: công cụ (Bình & Màu, Tên & Số áo, Thư viện sticker, Upload & AI sticker, AI Designer, Quản lý lớp).
//
// Nguồn dữ liệu duy nhất là danh sách `layers`: tên, số áo, sticker, ảnh đều là một lớp có vị trí riêng.

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Bottle3D, { type BottleSceneHandle } from "@/components/bottle/Bottle3D";
import BottleRender from "@/components/bottle/BottleRender";
import { ALL_STICKERS, STICKER_CATEGORIES, StickerIcon } from "@/components/bottle/stickers";
import { Button, Icon, QuantityStepper, formatVND } from "@/components/ds";
import { useCart } from "@/lib/cart";
import { CUSTOM_LEAD_TIME } from "@/lib/checkout";
import { findFreeSpot, findFreeSpotForBox, layerBox, printSize, unionBox, wrapDx } from "@/lib/design-layout";
import {
  CUSTOM_IMAGES_MAX,
  CUSTOM_LAYERS_MAX,
  CUSTOM_NUMBER_MAX,
  CUSTOM_STICKER_FEE,
  CUSTOM_TEXT_FEE,
  CUSTOM_TEXT_MAX,
  FONTS,
  INKS,
  cleanNumber,
  colorOf,
  customFee,
  defaultColor,
  defaultSize,
  maxQtyOf,
  normalizeCustom,
  sizeLabel,
  sizePrice,
  stickerLabel,
  variantLabel,
  type CustomLayer,
  type FontId,
  type Product,
} from "@/lib/products";
import { STICKER_STYLES, StickerError, makeSticker, prepareUpload, type StickerStyleId } from "@/lib/sticker-engine";
import { DESIGN_THEMES, generateAiDesign, type DesignThemeId } from "@/lib/ai-designer";

type StudioTab = "bottle" | "text" | "stickers" | "upload" | "ai" | "layers";
type PairLayout = "jersey" | "name-top" | "side";

const PAIR_LAYOUTS: { id: PairLayout; label: string }[] = [
  { id: "jersey", label: "Số trên · Tên dưới" },
  { id: "name-top", label: "Tên trên · Số dưới" },
  { id: "side", label: "Tên – Số ngang hàng" },
];

const fontCss = (f?: FontId) => (f === "script" ? "var(--font-script)" : f === "round" ? "var(--font-sans)" : "var(--font-display)");
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const isPrint = (l: CustomLayer) => l.type === "text" || l.type === "number";
const round4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const wrap01 = (x: number) => ((x % 1) + 1) % 1;

/** Tâm của cụm Tên + Số (trung bình vị trí hai lớp, tính đúng khi vắt qua đường nối phía sau). */
function pairAnchor(t?: CustomLayer, n?: CustomLayer) {
  const ls = [t, n].filter(Boolean) as CustomLayer[];
  if (!ls.length) return { x: 0.5, y: 0.5 };
  const x0 = ls[0].x ?? 0.5;
  const dx = ls.reduce((s, l) => s + wrapDx(l.x ?? 0.5, x0, 1), 0) / ls.length;
  return { x: wrap01(x0 + dx), y: ls.reduce((s, l) => s + (l.y ?? 0.5), 0) / ls.length };
}

/** Xếp Tên và Số áo thành một cụm cân đối quanh `anchor`, khoảng cách tính theo kích thước thật để không đè nhau. */
function arrangePair(layers: CustomLayer[], mode: PairLayout, size: string, anchor?: { x: number; y: number }): CustomLayer[] {
  const t = layers.find((l) => l.type === "text");
  const n = layers.find((l) => l.type === "number");
  if (!t || !n) return layers;
  const a = anchor ?? pairAnchor(t, n);
  const { W, H } = printSize(size);
  const bt = layerBox({ ...t, rotation: 0 }, W, H);
  const bn = layerBox({ ...n, rotation: 0 }, W, H);
  let pt: Partial<CustomLayer>, pn: Partial<CustomLayer>;
  if (mode === "side") {
    const wt = bt.w / W, wn = bn.w / W, gap = 0.014;
    const total = wt + gap + wn;
    pt = { x: wrap01(a.x - total / 2 + wt / 2), y: a.y };
    pn = { x: wrap01(a.x + total / 2 - wn / 2), y: a.y };
  } else {
    const ht = bt.h / H, hn = bn.h / H, gap = 0.035;
    const total = ht + gap + hn;
    const yTop = clamp(a.y + total / 2, total, 0.97);
    const topH = mode === "jersey" ? hn : ht;
    const topY = yTop - topH / 2;
    const bottomY = yTop - topH - gap - (mode === "jersey" ? ht : hn) / 2;
    pt = { x: a.x, y: mode === "jersey" ? bottomY : topY };
    pn = { x: a.x, y: mode === "jersey" ? topY : bottomY };
  }
  return layers.map((l) =>
    l.id === t.id ? { ...l, ...pt, x: round4(pt.x!), y: round4(clamp(pt.y!, 0.03, 0.97)), rotation: 0 }
    : l.id === n.id ? { ...l, ...pn, x: round4(pn.x!), y: round4(clamp(pn.y!, 0.03, 0.97)), rotation: 0 }
    : l
  );
}

/**
 * Xếp cụm Tên + Số rồi dời CẢ CỤM tới chỗ trống gần `anchor` nhất, để cụm (cao hơn từng chữ riêng lẻ)
 * không đè lên sticker / ảnh đã có.
 */
function placePair(layers: CustomLayer[], mode: PairLayout, size: string, anchor?: { x: number; y: number }): CustomLayer[] {
  const arranged = arrangePair(layers, mode, size, anchor);
  const pair = arranged.filter(isPrint);
  if (pair.length < 2) return arranged;
  const u = unionBox(pair, size);
  const spot = findFreeSpotForBox(arranged.filter((l) => !isPrint(l)), { w: u.w + 24, h: u.h + 24 }, size, anchor ?? { x: u.x, y: u.y });
  const dx = wrapDx(spot.x, u.x, 1);
  const dy = spot.y - u.y;
  return arranged.map((l) => (isPrint(l) ? { ...l, x: round4(wrap01((l.x ?? 0.5) + dx)), y: round4(clamp((l.y ?? 0.5) + dy, 0.03, 0.97)) } : l));
}

// Sticker mặc định nằm thấp ở mặt trước, chừa chính giữa cho cụm Tên + Số khi khách gõ vào.
const INITIAL_LAYERS: CustomLayer[] = [{ id: "init-sticker", type: "sticker", content: "song", x: 0.5, y: 0.22, scale: 0.9, rotation: 0 }];

export default function Studio({ products: initial }: { products: Product[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const { add, products: live } = useCart();
  const models = (live.length ? live : initial).filter((p) => p.customizable && p.active !== false && !p.deleted);
  const first = models.find((p) => p.slug === params.get("sp")) ?? models[0];

  const [slug, setSlug] = useState(first?.slug ?? "");
  const p = models.find((m) => m.slug === slug) ?? first;
  const [size, setSize] = useState(() => (first && first.sizes.includes(params.get("size") ?? "") ? params.get("size")! : first ? defaultSize(first) : "700"));
  const [color, setColor] = useState(() => (first && first.colors.some((c) => c.id === params.get("mau")) ? params.get("mau")! : first ? defaultColor(first) : ""));

  const [activeTab, setActiveTab] = useState<StudioTab>("bottle");
  const [font, setFont] = useState<FontId>("block");
  const [numberFont, setNumberFont] = useState<FontId>("block");
  const [ink, setInk] = useState(INKS[0].id);
  const [pairLayout, setPairLayout] = useState<PairLayout>("jersey");

  const [selectedCategory, setSelectedCategory] = useState("sports");

  // Upload ảnh & AI Sticker Maker
  const [uploadedRawImg, setUploadedRawImg] = useState<string | null>(null);
  const [aiStickerImg, setAiStickerImg] = useState<string | null>(null);
  const [aiStyle, setAiStyle] = useState<StickerStyleId>("cute");
  const [removeBg, setRemoveBg] = useState(true);
  const [isProcessingSticker, setIsProcessingSticker] = useState(false);
  const [uploadError, setUploadError] = useState<string>();
  const [bgNote, setBgNote] = useState<string>();
  const stickerJob = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [layers, setLayers] = useState<CustomLayer[]>(INITIAL_LAYERS);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>("init-sticker");
  const [notice, setNotice] = useState<string>();

  // AI Design for Me
  const [aiTheme, setAiTheme] = useState<DesignThemeId>("football");
  const [aiNameInput, setAiNameInput] = useState("");
  const [aiNumberInput, setAiNumberInput] = useState("10");
  const [aiStylePref, setAiStylePref] = useState<"cute" | "bold" | "minimal" | "sport">("sport");

  const [isSpinning, setIsSpinning] = useState(false);
  const [qty, setQty] = useState(1);
  const scene = useRef<BottleSceneHandle>(null);

  const textLayer = layers.find((l) => l.type === "text");
  const numberLayer = layers.find((l) => l.type === "number");
  const text = textLayer?.content ?? "";
  const number = numberLayer?.content ?? "";

  // Đổi mẫu bình đồng bộ: cập nhật luôn dung tích & màu hợp lệ trong cùng một nhịp render (không nháy/trễ màu).
  const selectModel = (nextSlug: string) => {
    const next = models.find((m) => m.slug === nextSlug);
    setSlug(nextSlug);
    if (!next) return;
    if (!next.sizes.includes(size)) setSize(defaultSize(next));
    if (!next.colors.some((c) => c.id === color)) setColor(defaultColor(next));
  };

  useEffect(() => {
    if (!p) return;
    if (!p.sizes.includes(size)) setSize(defaultSize(p));
    if (!p.colors.some((c) => c.id === color)) setColor(defaultColor(p));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const activeColor = p ? (p.colors.some((c) => c.id === color) ? color : defaultColor(p)) : color;
  const activeColorObj = p ? colorOf(p, activeColor) : undefined;
  const hex = activeColorObj?.hex ?? "#0688AE";
  const lid = activeColorObj?.lid;
  const lightBody = useMemo(() => {
    const n = parseInt(hex.slice(1), 16);
    return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 170;
  }, [hex]);

  // Bình sáng màu mà mực trắng (hoặc ngược lại) thì đổi mực cho đọc được (cả chữ, số lẫn sticker vector cùng màu mực cũ).
  useEffect(() => {
    const prevInk = lightBody && ink === "#FFFFFF" ? "#FFFFFF" : !lightBody && ink === "#0B2A36" ? "#0B2A36" : null;
    const nextInk = prevInk === "#FFFFFF" ? "#0B2A36" : prevInk === "#0B2A36" ? "#FFFFFF" : null;
    if (nextInk && prevInk) {
      setInk(nextInk);
      setLayers((prev) =>
        prev.map((l) =>
          isPrint(l) || (l.type === "sticker" && (!l.color || l.color.toUpperCase() === prevInk))
            ? { ...l, color: nextInk }
            : l
        )
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lightBody]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(undefined), 4500);
    return () => clearTimeout(t);
  }, [notice]);

  /** Thêm lớp mới vào chỗ trống trên bình (không đè lớp có sẵn), tôn trọng giới hạn số lớp/ảnh. */
  const addLayer = (layer: CustomLayer, prefer?: { x: number; y: number }) => {
    if (layers.length >= CUSTOM_LAYERS_MAX) {
      setNotice(`Mỗi bình tối đa ${CUSTOM_LAYERS_MAX} chi tiết. Bạn xoá bớt ở tab Lớp nhé.`);
      return false;
    }
    if (layer.type === "image" && layers.filter((l) => l.type === "image").length >= CUSTOM_IMAGES_MAX) {
      setNotice(`Mỗi bình tối đa ${CUSTOM_IMAGES_MAX} ảnh / AI sticker.`);
      return false;
    }
    const spot = findFreeSpot(layers, layer, size, prefer);
    const placed = { ...layer, ...spot };
    setLayers((prev) => [...prev, placed]);
    setSelectedLayerId(placed.id);
    scene.current?.face(placed.x ?? 0.5);
    return true;
  };

  const applyInk = (id: string) => {
    setInk(id);
    setLayers((prev) => prev.map((l) => (isPrint(l) ? { ...l, color: id } : l)));
  };

  /** Tên hoặc Số vừa được thêm: đặt cụm cạnh lớp còn lại (nếu có) theo bố cục đang chọn, không thì tìm chỗ trống. */
  const upsertPrint = (type: "text" | "number", value: string, f: FontId) => {
    const idx = layers.findIndex((l) => l.type === type);
    if (!value) {
      if (idx >= 0) setLayers(layers.filter((l) => l.type !== type));
      return;
    }
    if (idx >= 0) {
      setLayers(layers.map((l, i) => (i === idx ? { ...l, content: value, font: f } : l)));
      return;
    }
    if (layers.length >= CUSTOM_LAYERS_MAX) {
      setNotice(`Mỗi bình tối đa ${CUSTOM_LAYERS_MAX} chi tiết. Bạn xoá bớt ở tab Lớp nhé.`);
      return;
    }
    const layer: CustomLayer = { id: uid(type), type, content: value, font: f, color: ink, x: 0.5, y: 0.5, scale: type === "number" ? 1.3 : 1.1, rotation: 0 };
    const other = layers.find((l) => l.type === (type === "text" ? "number" : "text"));
    const next = other
      ? placePair([...layers, { ...layer, x: other.x, y: other.y }], pairLayout, size, { x: other.x ?? 0.5, y: other.y ?? 0.5 })
      : [...layers, { ...layer, ...findFreeSpot(layers, layer, size, { x: 0.5, y: 0.55 }) }];
    setLayers(next);
    setSelectedLayerId(layer.id);
  };

  const handleUpdateText = (val: string, f = font) => upsertPrint("text", val.replace(/[\u0000-\u001F<>]/g, "").slice(0, CUSTOM_TEXT_MAX), f);
  const handleUpdateNumber = (val: string, f = numberFont) => upsertPrint("number", cleanNumber(val), f);

  /** Phóng to/thu nhỏ hoặc dời cả cụm Tên + Số cùng lúc, giữ nguyên khoảng cách và tỉ lệ tương đối. */
  const transformPair = (op: { factor?: number; dx?: number; y?: number }) => {
    setLayers((prev) => {
      const t = prev.find((l) => l.type === "text");
      const n = prev.find((l) => l.type === "number");
      const pair = [t, n].filter(Boolean) as CustomLayer[];
      if (!pair.length) return prev;
      const a = pairAnchor(t, n);
      let safeFactor = op.factor;
      if (safeFactor !== undefined) {
        const minF = Math.max(...pair.map((l) => 0.3 / (l.scale ?? 1)));
        const maxF = Math.min(...pair.map((l) => 3 / (l.scale ?? 1)));
        safeFactor = clamp(safeFactor, minF, maxF);
      }
      return prev.map((l) => {
        if (l !== t && l !== n) return l;
        let x = l.x ?? 0.5, y = l.y ?? 0.5, scale = l.scale ?? 1;
        if (safeFactor !== undefined) {
          scale = clamp(scale * safeFactor, 0.3, 3);
          x = wrap01(a.x + wrapDx(x, a.x, 1) * safeFactor);
          y = a.y + (y - a.y) * safeFactor;
        }
        if (op.dx !== undefined) x = wrap01(x + op.dx);
        if (op.y !== undefined) y = y + (op.y - a.y);
        return { ...l, x: round4(x), y: round4(clamp(y, 0.03, 0.97)), scale: Math.round(scale * 100) / 100 };
      });
    });
  };

  const handleSelectSticker = (stickerId: string) => {
    addLayer({ id: uid(`sticker-${stickerId}`), type: "sticker", content: stickerId, color: ink, x: 0.5, y: 0.5, scale: 1.1, rotation: 0 });
  };

  /** Tạo AI sticker từ ảnh đã tải; chỉ nhận kết quả của lần bấm sau cùng (bấm đổi phong cách liên tục không bị lẫn). */
  const generateSticker = async (src: string, style: StickerStyleId, bg: boolean) => {
    const job = ++stickerJob.current;
    setIsProcessingSticker(true);
    setUploadError(undefined);
    try {
      const res = await makeSticker(src, style, { removeBg: bg });
      if (job !== stickerJob.current) return;
      setAiStickerImg(res.dataUrl);
      setBgNote(bg && !res.bgRemoved ? "Ảnh không có nền đơn sắc để tách, nên sticker giữ nguyên khung ảnh và viền trắng bo theo khung." : undefined);
    } catch (err) {
      if (job !== stickerJob.current) return;
      setAiStickerImg(null);
      setUploadError(err instanceof StickerError ? err.message : "Chưa tạo được sticker từ ảnh này. Bạn thử ảnh khác hoặc tắt tách nền nhé.");
    } finally {
      if (job === stickerJob.current) setIsProcessingSticker(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // chọn lại cùng một file vẫn chạy
    if (!file) return;
    setUploadError(undefined);
    setIsProcessingSticker(true);
    try {
      const raw = await prepareUpload(file);
      setUploadedRawImg(raw);
      await generateSticker(raw, aiStyle, removeBg);
    } catch (err) {
      setIsProcessingSticker(false);
      setUploadError(err instanceof StickerError ? err.message : "Chưa đọc được ảnh này. Bạn chọn ảnh JPG, PNG hoặc WebP nhé.");
    }
  };

  const handleApplyImageToBottle = (imgUrl: string, isAi: boolean) => {
    addLayer({ id: uid("img"), type: "image", content: imgUrl, style: isAi ? aiStyle : "raw", x: 0.5, y: 0.5, scale: 1.1, rotation: 0 });
  };

  const handleRunAiDesigner = () => {
    const res = generateAiDesign({ name: aiNameInput || text || "HYDRON", number: aiNumberInput || number, themeId: aiTheme, style: aiStylePref }, models, p);
    if (res.recommendedColorId) setColor(res.recommendedColorId);
    if (res.custom.font) setFont(res.custom.font);
    if (res.custom.ink) setInk(res.custom.ink);
    const generated = res.custom.layers ?? [];
    // Cụm Tên + Số xếp chuẩn ở mặt trước, sau đó từng sticker tìm chỗ trống gần vị trí AI gợi ý.
    let placed = placePair(generated.filter(isPrint), "jersey", size, { x: 0.5, y: 0.56 });
    for (const st of generated.filter((l) => !isPrint(l))) {
      placed = [...placed, { ...st, ...findFreeSpot(placed, st, size, { x: st.x ?? 0.5, y: st.y ?? 0.5 }) }];
    }
    setLayers(placed);
    setSelectedLayerId(null);
    setPairLayout("jersey");
    setIsSpinning(false);
    scene.current?.front();
    setNotice("Đã tạo bố cục AI. Bấm vào chi tiết trên bình để kéo chỉnh hoặc sang tab Lớp để xóa bớt.");
  };

  const updateLayer = (id: string, updates: Partial<CustomLayer>) => setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...updates } : l)));
  const updateSelectedLayer = (updates: Partial<CustomLayer>) => selectedLayerId && updateLayer(selectedLayerId, updates);

  const handleDeleteLayer = (id: string) => {
    setLayers((prev) => prev.filter((l) => l.id !== id));
    if (selectedLayerId === id) setSelectedLayerId(null);
  };

  const handleDuplicateLayer = (layer: CustomLayer) => {
    if (layer.type === "text" || layer.type === "number") {
      setNotice("Mỗi bình in một tên và một số áo. Muốn đổi chữ, bạn sửa ở tab Tên & Số.");
      return;
    }
    addLayer({ ...layer, id: uid(layer.type) }, { x: wrap01((layer.x ?? 0.5) + 0.06), y: layer.y ?? 0.5 });
  };

  /** Đưa lớp lên trên / xuống dưới (lớp sau vẽ đè lớp trước). */
  const moveLayer = (id: string, dir: "up" | "down" | "top") => {
    setLayers((prev) => {
      const i = prev.findIndex((l) => l.id === id);
      if (i < 0) return prev;
      const copy = [...prev];
      const [it] = copy.splice(i, 1);
      const j = dir === "top" ? copy.length : dir === "up" ? Math.min(copy.length, i + 1) : Math.max(0, i - 1);
      copy.splice(j, 0, it);
      return copy;
    });
  };

  const selectLayer = (id: string | null, face = true) => {
    setSelectedLayerId(id);
    const l = layers.find((x) => x.id === id);
    if (l && face) scene.current?.face(l.x ?? 0.5);
  };

  // Thiết kế gửi đi: chỉ dựa trên các lớp (không còn trường cũ nào in thêm ngoài ý muốn).
  const custom = useMemo(() => normalizeCustom({ text: "", font, ink, layers }, p), [font, ink, layers, p]);

  if (!p) return <p className="lt-container" style={{ padding: "64px 0" }}>Chưa có mẫu bình nào cho phép tự thiết kế.</p>;

  const base = sizePrice(p, size);
  const fee = customFee(custom);
  const unit = base + fee;
  const max = maxQtyOf(p, size, color);
  const hasPrint = layers.some(isPrint);
  const hasArt = layers.some((l) => !isPrint(l));
  const selectedLayer = layers.find((l) => l.id === selectedLayerId);
  const layerName = (l: CustomLayer) =>
    l.type === "text" ? `Tên “${l.content}”` : l.type === "number" ? `Số áo ${l.content}` : l.type === "sticker" ? `Sticker ${stickerLabel(l.content)}` : l.style === "raw" ? "Ảnh gốc" : "AI sticker";

  const download = () => {
    const url = scene.current?.snapshot();
    if (!url) return setNotice("Chưa lưu được ảnh 3D trên thiết bị này. Bạn chụp màn hình giúp Hydron nhé.");
    const a = document.createElement("a");
    a.href = url;
    a.download = `hydron-${p.slug}-${text || number || "thiet-ke"}.png`;
    a.click();
  };

  const addToCart = (go?: boolean) => {
    if (add({ slug: p.slug, size, color, qty, custom }) && go) router.push("/thanh-toan");
  };

  // Phím tắt khi đang chọn một chi tiết trên bình
  const onStageKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!selectedLayer) return;
    const l = selectedLayer;
    const step = e.shiftKey ? 5 : 1;
    const map: Record<string, () => void> = {
      ArrowLeft: () => updateSelectedLayer({ x: round4(wrap01((l.x ?? 0.5) - 0.005 * step)) }),
      ArrowRight: () => updateSelectedLayer({ x: round4(wrap01((l.x ?? 0.5) + 0.005 * step)) }),
      ArrowUp: () => updateSelectedLayer({ y: round4(clamp((l.y ?? 0.5) + 0.01 * step, 0.03, 0.97)) }),
      ArrowDown: () => updateSelectedLayer({ y: round4(clamp((l.y ?? 0.5) - 0.01 * step, 0.03, 0.97)) }),
      "+": () => updateSelectedLayer({ scale: clamp(Math.round(((l.scale ?? 1) + 0.05) * 100) / 100, 0.3, 3) }),
      "=": () => updateSelectedLayer({ scale: clamp(Math.round(((l.scale ?? 1) + 0.05) * 100) / 100, 0.3, 3) }),
      "-": () => updateSelectedLayer({ scale: clamp(Math.round(((l.scale ?? 1) - 0.05) * 100) / 100, 0.3, 3) }),
      "[": () => updateSelectedLayer({ rotation: ((l.rotation ?? 0) - 5 * step + 540) % 360 - 180 }),
      "]": () => updateSelectedLayer({ rotation: ((l.rotation ?? 0) + 5 * step + 540) % 360 - 180 }),
      Delete: () => handleDeleteLayer(l.id),
      Backspace: () => handleDeleteLayer(l.id),
      Escape: () => setSelectedLayerId(null),
    };
    const fn = map[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };

  const tabs: { id: StudioTab; label: string }[] = [
    { id: "bottle", label: "🎨 Mẫu & Màu" },
    { id: "text", label: "✍️ Tên & Số" },
    { id: "stickers", label: `🏷️ Thư viện (${ALL_STICKERS.length})` },
    { id: "upload", label: "📷 Upload & AI" },
    { id: "ai", label: "✨ AI Designer" },
    { id: "layers", label: `📑 Lớp (${layers.length})` },
  ];
  const pairScale = textLayer?.scale ?? numberLayer?.scale ?? 1;
  const anchor = pairAnchor(textLayer, numberLayer);

  return (
    <div className="hd-studio-container">
      <div className="hd-studio-header">
        <div>
          <span className="hd-badge hd-badge-accent">
            <Icon name="sparkles" size={14} /> HYDRO CUSTOM STUDIO
          </span>
          <h1>Tạo chiếc bình độc bản mang dấu ấn của bạn</h1>
          <p>Bấm vào sticker, tên hay số ngay trên bình để kéo thả, xoay và phóng to. Tự tạo AI sticker viền trắng từ ảnh của bạn hoặc để AI phối bố cục.</p>
        </div>
        <div className="hd-studio-header-actions">
          <Button variant="ghost" size="sm" onClick={() => { setIsSpinning(false); scene.current?.front(); }} iconLeft="rotate-ccw">Mặt trước</Button>
          <Button variant="ghost" size="sm" onClick={download} iconLeft="download">Lưu ảnh 3D</Button>
        </div>
      </div>

      <div className="hd-studio">
        {/* VIEWPORT 3D */}
        <div
          className="hd-studio-stage"
          tabIndex={0}
          onKeyDown={onStageKey}
          aria-label="Bình 3D. Bấm chọn chi tiết rồi kéo để di chuyển. Phím mũi tên: di chuyển, + −: phóng to thu nhỏ, [ ]: xoay, Delete: xoá."
        >
          <Bottle3D
            ref={scene}
            shape={p.shape}
            hex={hex}
            lid={lid}
            size={size}
            custom={custom}
            editable
            selectedId={selectedLayerId}
            onSelect={(id) => {
              selectLayer(id, false);
              setIsSpinning(false);
            }}
            onLayerChange={updateLayer}
            onLayerDelete={handleDeleteLayer}
            label={`Mô hình 3D ${p.name} ${variantLabel(p, size, color)}. Kéo để xoay 360°, bấm vào chi tiết để chỉnh.`}
          />

          <div className="hd-studio-controls-bar">
            <div className="hd-studio-angles" role="group" aria-label="Góc nhìn 3D">
              <button type="button" className="hd-angle-btn" title="Mặt trước (đặt lại góc nhìn)" onClick={() => { setIsSpinning(false); scene.current?.front(); }}>Trước</button>
              <button type="button" className="hd-angle-btn" title="Mặt sau" onClick={() => { setIsSpinning(false); scene.current?.back(); }}>Sau</button>
              <button type="button" className="hd-angle-btn" title="Mặt trái" onClick={() => { setIsSpinning(false); scene.current?.left(); }}>Trái</button>
              <button type="button" className="hd-angle-btn" title="Mặt phải" onClick={() => { setIsSpinning(false); scene.current?.right(); }}>Phải</button>
            </div>
            <div className="hd-studio-zoom-tools">
              <button type="button" className="hd-angle-btn" title="Phóng to" aria-label="Phóng to bình" onClick={() => scene.current?.zoomIn()}><Icon name="plus" size={15} /></button>
              <button type="button" className="hd-angle-btn" title="Thu nhỏ" aria-label="Thu nhỏ bình" onClick={() => scene.current?.zoomOut()}><Icon name="minus" size={15} /></button>
              <button type="button" className="hd-angle-btn" title="Tự động xoay 360°" data-active={isSpinning} onClick={() => setIsSpinning(!!scene.current?.toggleSpin())}>
                <Icon name="rotate-ccw" size={15} /> 360°
              </button>
            </div>
          </div>

          {selectedLayer ? (
            <div className="hd-layer-toolbar" role="toolbar" aria-label={`Chỉnh ${layerName(selectedLayer)}`}>
              <span className="hd-layer-toolbar-name">{layerName(selectedLayer)}</span>
              <button type="button" title="Thu nhỏ" aria-label="Thu nhỏ chi tiết" onClick={() => updateSelectedLayer({ scale: clamp(Math.round(((selectedLayer.scale ?? 1) - 0.1) * 100) / 100, 0.3, 3) })}><Icon name="minus" size={16} /></button>
              <button type="button" title="Phóng to" aria-label="Phóng to chi tiết" onClick={() => updateSelectedLayer({ scale: clamp(Math.round(((selectedLayer.scale ?? 1) + 0.1) * 100) / 100, 0.3, 3) })}><Icon name="plus" size={16} /></button>
              <button type="button" title="Xoay trái 15°" aria-label="Xoay trái" onClick={() => updateSelectedLayer({ rotation: ((selectedLayer.rotation ?? 0) - 15 + 540) % 360 - 180 })}><Icon name="rotate-ccw" size={16} /></button>
              <button type="button" title="Xoay phải 15°" aria-label="Xoay phải" onClick={() => updateSelectedLayer({ rotation: ((selectedLayer.rotation ?? 0) + 15 + 540) % 360 - 180 })}><span style={{ display: "inline-flex", transform: "scaleX(-1)" }}><Icon name="rotate-ccw" size={16} /></span></button>
              <button type="button" title="Đưa lên trên cùng" aria-label="Đưa lên trên cùng" onClick={() => moveLayer(selectedLayer.id, "top")}><Icon name="layers" size={16} /></button>
              {!isPrint(selectedLayer) && <button type="button" title="Nhân bản" aria-label="Nhân bản" onClick={() => handleDuplicateLayer(selectedLayer)}><Icon name="copy" size={16} /></button>}
              <button type="button" title="Xoá" aria-label="Xoá chi tiết" className="is-danger" onClick={() => handleDeleteLayer(selectedLayer.id)}><Icon name="trash-2" size={16} /></button>
              <button type="button" title="Bỏ chọn" aria-label="Bỏ chọn" onClick={() => setSelectedLayerId(null)}><Icon name="x" size={16} /></button>
            </div>
          ) : (
            <span className="hd-studio-hint">
              <Icon name="move" size={14} />
              Bấm vào chi tiết trên bình để kéo thả · Kéo chỗ trống để xoay bình
            </span>
          )}
          {notice && <div className="hd-studio-notice" role="status">{notice}</div>}
        </div>

        {/* CÔNG CỤ */}
        <div className="hd-studio-panel">
          <nav className="hd-studio-tabs" role="tablist" aria-label="Công cụ thiết kế">
            {tabs.map((t) => (
              <button key={t.id} type="button" role="tab" className="hd-studio-tab" aria-selected={activeTab === t.id} onClick={() => setActiveTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>

          <div className="hd-studio-scroll">
          {activeTab === "bottle" && (
            <div className="hd-studio-pane animate-fade-in">
              <fieldset>
                <legend>1. Kiểu dáng nắp <span>{p.kind}</span></legend>
                <div className="hd-models" role="radiogroup" aria-label="Mẫu bình">
                  {models.map((m) => (
                    <button key={m.slug} type="button" role="radio" aria-checked={m.slug === p.slug} className="hd-model" onClick={() => selectModel(m.slug)}>
                      <span style={{ width: 44, height: 56, display: "block" }}>
                        <BottleRender
                          shape={m.shape}
                          hex={m.slug === p.slug ? hex : colorOf(m, defaultColor(m))?.hex ?? "#0688AE"}
                          lid={m.slug === p.slug ? lid : colorOf(m, defaultColor(m))?.lid}
                          size={defaultSize(m)}
                          label=""
                          viewBox="110 40 180 430"
                          noShadow
                        />
                      </span>
                      {m.name.replace("Hydron ", "")}
                    </button>
                  ))}
                </div>
              </fieldset>

              {p.sizes.length > 1 && (
                <fieldset style={{ marginTop: 20 }}>
                  <legend>2. Dung tích <span>{sizeLabel(size)}</span></legend>
                  <div className="hd-pills" role="radiogroup" aria-label="Dung tích">
                    {p.sizes.map((s) => (
                      <button key={s} type="button" role="radio" aria-checked={s === size} className="hd-pill" onClick={() => setSize(s)}>
                        {s}ml <span style={{ opacity: 0.7, fontSize: 13 }}>{formatVND(sizePrice(p, s))}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              <fieldset style={{ marginTop: 20 }}>
                <legend>3. Màu sơn tĩnh điện <span>{colorOf(p, color)?.name}</span></legend>
                <div className="hd-colors-pick" role="radiogroup" aria-label="Màu bình">
                  {p.colors.map((c) => (
                    <button key={c.id} type="button" role="radio" aria-checked={c.id === color} aria-label={c.name} title={c.name} className="hd-color-btn" data-out={maxQtyOf(p, size, c.id) < 1} style={{ background: c.hex }} onClick={() => setColor(c.id)} />
                  ))}
                </div>
              </fieldset>
            </div>
          )}

          {activeTab === "text" && (
            <div className="hd-studio-pane animate-fade-in">
              <fieldset>
                <legend>
                  In Tên & Số áo
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                    +{formatVND(CUSTOM_TEXT_FEE)}
                    {(textLayer || numberLayer) && (
                      <button
                        type="button"
                        className="hd-linklike"
                        style={{ fontSize: 12.5, color: "var(--danger)" }}
                        onClick={() => {
                          setLayers((prev) => prev.filter((l) => !isPrint(l)));
                          if (selectedLayer && isPrint(selectedLayer)) setSelectedLayerId(null);
                        }}
                      >
                        Xóa chữ/số
                      </button>
                    )}
                  </span>
                </legend>
                <div className="hd-name-number">
                  <label className="hd-name-field">
                    <span>Tên</span>
                    <span style={{ position: "relative", display: "block" }}>
                      <input
                        className="lt-field hd-text-input"
                        value={text}
                        maxLength={CUSTOM_TEXT_MAX}
                        onChange={(e) => handleUpdateText(e.target.value)}
                        placeholder="VD: VINH"
                        aria-label="Tên in lên bình"
                        style={{ fontFamily: fontCss(font) }}
                      />
                      <span className="hd-count-hint">{text.length}/{CUSTOM_TEXT_MAX}</span>
                    </span>
                  </label>
                  <label className="hd-number-field">
                    <span>Số áo</span>
                    <input
                      className="lt-field hd-text-input hd-number-input"
                      value={number}
                      maxLength={CUSTOM_NUMBER_MAX}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      onChange={(e) => handleUpdateNumber(e.target.value)}
                      placeholder="10"
                      aria-label="Số áo in lên bình"
                      style={{ fontFamily: fontCss(numberFont) }}
                    />
                  </label>
                </div>
                {(text || number) && (
                  <p className="hd-pair-preview" data-layout={pairLayout} aria-hidden>
                    {pairLayout === "side" ? (
                      <>
                        <span style={{ fontFamily: fontCss(font) }}>{text}</span> <strong style={{ fontFamily: fontCss(numberFont) }}>{number}</strong>
                      </>
                    ) : pairLayout === "jersey" ? (
                      <>
                        <strong style={{ fontFamily: fontCss(numberFont) }}>{number}</strong>
                        <span style={{ fontFamily: fontCss(font) }}>{text}</span>
                      </>
                    ) : (
                      <>
                        <span style={{ fontFamily: fontCss(font) }}>{text}</span>
                        <strong style={{ fontFamily: fontCss(numberFont) }}>{number}</strong>
                      </>
                    )}
                  </p>
                )}

                <div className="hd-subfield">
                  <span>Kiểu chữ tên</span>
                  <div className="hd-pills" role="radiogroup" aria-label="Kiểu chữ tên">
                    {FONTS.map((f) => (
                      <button key={f.id} type="button" role="radio" aria-checked={f.id === font} className="hd-pill" onClick={() => { setFont(f.id); handleUpdateText(text, f.id); }} style={{ fontFamily: fontCss(f.id), fontSize: f.id === "script" ? 17 : 14 }}>
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="hd-subfield">
                  <span>Kiểu chữ số</span>
                  <div className="hd-pills" role="radiogroup" aria-label="Kiểu chữ số áo">
                    {FONTS.map((f) => (
                      <button key={f.id} type="button" role="radio" aria-checked={f.id === numberFont} className="hd-pill" onClick={() => { setNumberFont(f.id); handleUpdateNumber(number, f.id); }} style={{ fontFamily: fontCss(f.id), fontSize: f.id === "script" ? 17 : 14 }}>
                        10 · {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              </fieldset>

              {(textLayer || numberLayer) && (
                <fieldset>
                  <legend>Bố cục cụm Tên & Số</legend>
                  {textLayer && numberLayer && (
                    <div className="hd-pills" role="radiogroup" aria-label="Bố cục tên và số">
                      {PAIR_LAYOUTS.map((m) => (
                        <button key={m.id} type="button" role="radio" aria-checked={pairLayout === m.id} className="hd-pill" onClick={() => { setPairLayout(m.id); setLayers((prev) => placePair(prev, m.id, size, pairAnchor(prev.find((l) => l.type === "text"), prev.find((l) => l.type === "number")))); }}>
                          {m.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="hd-slider-row">
                    <label><span>🔍 Kích thước cụm</span><span className="hd-slider-val">{pairScale.toFixed(2)}×</span></label>
                    <input type="range" min={0.3} max={2.6} step={0.05} value={clamp(pairScale, 0.3, 2.6)} onChange={(e) => transformPair({ factor: parseFloat(e.target.value) / pairScale })} aria-label="Kích thước cụm tên và số" />
                  </div>
                  <div className="hd-slider-row">
                    <label><span>↔️ Vị trí quanh thân</span><span className="hd-slider-val">{Math.round((anchor.x - 0.5) * 360)}°</span></label>
                    <input type="range" min={0} max={1} step={0.005} value={anchor.x} onChange={(e) => transformPair({ dx: parseFloat(e.target.value) - anchor.x })} onPointerUp={() => scene.current?.face(anchor.x)} aria-label="Vị trí cụm quanh thân bình" />
                  </div>
                  <div className="hd-slider-row">
                    <label><span>↕️ Độ cao</span><span className="hd-slider-val">{Math.round(anchor.y * 100)}%</span></label>
                    <input type="range" min={0.1} max={0.9} step={0.01} value={anchor.y} onChange={(e) => transformPair({ y: parseFloat(e.target.value) })} aria-label="Độ cao cụm tên và số" />
                  </div>
                  <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-muted)" }}>Muốn chỉnh riêng tên hoặc số: bấm vào chữ đó ngay trên bình rồi kéo.</p>
                </fieldset>
              )}

              <fieldset>
                <legend>Màu mực in UV</legend>
                <div className="hd-colors-pick" role="radiogroup" aria-label="Màu mực in">
                  {INKS.map((i) => (
                    <button key={i.id} type="button" role="radio" aria-checked={i.id === ink} aria-label={i.label} title={i.label} className="hd-color-btn" style={{ background: i.id, width: 34, height: 34 }} onClick={() => applyInk(i.id)} />
                  ))}
                </div>
              </fieldset>
            </div>
          )}

          {activeTab === "stickers" && (
            <div className="hd-studio-pane animate-fade-in">
              <div className="hd-category-scroll" role="tablist">
                {STICKER_CATEGORIES.map((cat) => (
                  <button key={cat.id} type="button" className="hd-cat-chip" data-active={selectedCategory === cat.id} onClick={() => setSelectedCategory(cat.id)}>
                    <span>{cat.icon}</span> {cat.name}
                  </button>
                ))}
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-muted)" }}>Sticker mới tự tìm chỗ trống trên bình, không đè lên chi tiết khác. Kéo trên bình để đổi vị trí.</p>
              <div className="hd-stickers-grid" role="group" aria-label="Danh sách Sticker">
                {STICKER_CATEGORIES.find((c) => c.id === selectedCategory)?.items.map((s) => (
                  <button key={s.id} type="button" className="hd-sticker-card" title={`Thêm sticker ${s.label}`} onClick={() => handleSelectSticker(s.id)}>
                    <span className="hd-sticker-preview"><StickerIcon id={s.id} size={32} color={ink === "#FFFFFF" ? "#0B2A36" : ink} /></span>
                    <span className="hd-sticker-label">{s.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab === "upload" && (
            <div className="hd-studio-pane animate-fade-in">
              <input ref={fileInputRef} type="file" accept="image/png, image/jpeg, image/webp" style={{ display: "none" }} onChange={handleFileUpload} />
              {!uploadedRawImg && (
                <div
                  className="hd-upload-dropzone"
                  role="button"
                  tabIndex={0}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileInputRef.current?.click()}
                >
                  <span className="hd-upload-icon"><Icon name="upload" size={26} /></span>
                  <strong>Tải ảnh của bạn lên</strong>
                  <p>Ảnh thú cưng, logo, nhân vật yêu thích, chữ viết tay. Ảnh nền trơn tách nền đẹp nhất.</p>
                  <span className="hd-btn hd-btn-sm hd-btn-surface">Chọn file từ máy</span>
                </div>
              )}

              {uploadError && (
                <div role="alert" style={{ display: "flex", gap: 8, fontSize: 13.5, lineHeight: 1.5, color: "var(--danger)" }}>
                  <Icon name="triangle-alert" size={18} />
                  {uploadError}
                </div>
              )}

              {uploadedRawImg && (
                <div className="hd-ai-sticker-box">
                  <div className="hd-ai-sticker-header">
                    <h4>✨ AI Sticker viền trắng</h4>
                    <div className="hd-ai-sticker-head-actions">
                      <button type="button" className="hd-linklike" style={{ fontSize: 12.5 }} onClick={() => fileInputRef.current?.click()}>
                        Đổi ảnh khác
                      </button>
                      <button
                        type="button"
                        className="hd-btn-icon"
                        title="Đóng xem trước ảnh"
                        aria-label="Đóng xem trước ảnh"
                        onClick={() => {
                          stickerJob.current++;
                          setUploadedRawImg(null);
                          setAiStickerImg(null);
                          setUploadError(undefined);
                          setBgNote(undefined);
                          setIsProcessingSticker(false);
                        }}
                      >
                        <Icon name="x" size={14} />
                      </button>
                    </div>
                  </div>
                  <label className="hd-switch-label">
                    <input
                      type="checkbox"
                      checked={removeBg}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setRemoveBg(next);
                        generateSticker(uploadedRawImg, aiStyle, next);
                      }}
                    />
                    <span>Tách nền thông minh</span>
                  </label>

                  <div className="hd-style-chips">
                    {STICKER_STYLES.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        className="hd-style-chip"
                        data-active={aiStyle === st.id}
                        title={st.desc}
                        onClick={() => {
                          setAiStyle(st.id);
                          generateSticker(uploadedRawImg, st.id, removeBg);
                        }}
                      >
                        {st.tag}
                      </button>
                    ))}
                  </div>

                  <div className="hd-ai-preview-row">
                    <div className="hd-ai-preview-canvas" style={{ background: hex }} title="Xem trước trên màu bình đang chọn">
                      {isProcessingSticker ? (
                        <div className="hd-loading-spinner">Đang tạo sticker…</div>
                      ) : aiStickerImg ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={aiStickerImg} alt="Xem trước AI sticker" style={{ maxWidth: "100%", maxHeight: 120, objectFit: "contain" }} />
                      ) : null}
                    </div>
                    <div className="hd-ai-actions">
                      <Button size="md" variant="primary" iconLeft="sparkles" disabled={isProcessingSticker || !aiStickerImg} onClick={() => aiStickerImg && handleApplyImageToBottle(aiStickerImg, true)}>
                        Dán AI sticker lên bình
                      </Button>
                      <Button size="sm" variant="secondary" disabled={isProcessingSticker || !uploadedRawImg} onClick={() => uploadedRawImg && handleApplyImageToBottle(uploadedRawImg, false)}>
                        Dán ảnh gốc (không viền)
                      </Button>
                    </div>
                  </div>
                  {bgNote && <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: "var(--text-muted)" }}>{bgNote}</p>}
                </div>
              )}
            </div>
          )}

          {activeTab === "ai" && (
            <div className="hd-studio-pane animate-fade-in">
              <div className="hd-ai-assistant-card">
                <div className="hd-ai-assistant-head">
                  <span className="hd-ai-badge">✨ AI Co-pilot</span>
                  <h3>Trợ lý AI thiết kế bố cục tự động</h3>
                  <p>Chọn chủ đề và tên, AI phối màu, chọn sticker và căn cụm Tên + Số áo cân đối, sticker tự né nhau không chồng lên chữ.</p>
                </div>
                <div className="hd-form-group">
                  <label>Tên của bạn hoặc Team</label>
                  <input className="lt-field" value={aiNameInput} onChange={(e) => setAiNameInput(e.target.value)} placeholder="VD: VINH, TUẤN ANH" maxLength={CUSTOM_TEXT_MAX} />
                </div>
                <div className="hd-form-group">
                  <label>Số áo may mắn</label>
                  <input className="lt-field" value={aiNumberInput} inputMode="numeric" onChange={(e) => setAiNumberInput(cleanNumber(e.target.value))} placeholder="VD: 10, 7, 99" maxLength={CUSTOM_NUMBER_MAX} />
                </div>
                <div className="hd-form-group">
                  <label>Sở thích & Chủ đề phong cách</label>
                  <div className="hd-theme-grid">
                    {DESIGN_THEMES.map((th) => (
                      <button key={th.id} type="button" className="hd-theme-card" data-active={aiTheme === th.id} onClick={() => setAiTheme(th.id)}>
                        <span style={{ fontSize: 22 }}>{th.icon}</span>
                        <strong>{th.name}</strong>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="hd-form-group">
                  <label>Cảm hứng thiết kế</label>
                  <div className="hd-pills">
                    {([
                      { id: "sport", label: "🏆 Năng động Sport" },
                      { id: "cute", label: "🌸 Dễ thương Cute" },
                      { id: "bold", label: "🔥 Cá tính Bold" },
                      { id: "minimal", label: "✨ Tối giản Minimal" },
                    ] as const).map((m) => (
                      <button key={m.id} type="button" className="hd-pill" data-active={aiStylePref === m.id} aria-pressed={aiStylePref === m.id} onClick={() => setAiStylePref(m.id)}>
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <Button size="lg" fullWidth variant="primary" iconLeft="sparkles" onClick={handleRunAiDesigner}>Tạo thiết kế AI ngay</Button>
              </div>
            </div>
          )}

          {activeTab === "layers" && (
            <div className="hd-studio-pane animate-fade-in">
              <div className="hd-layers-header">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <h4>Các chi tiết trên bình ({layers.length}/{CUSTOM_LAYERS_MAX})</h4>
                  {layers.length > 0 && (
                    <button
                      type="button"
                      className="hd-linklike"
                      style={{ fontSize: 12.5, color: "var(--danger)" }}
                      onClick={() => {
                        setLayers([]);
                        setSelectedLayerId(null);
                      }}
                    >
                      Xóa tất cả
                    </button>
                  )}
                </div>
                <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Bấm một lớp để xoay bình tới chi tiết đó. Lớp ở cuối danh sách nằm trên cùng.</span>
              </div>

              <div className="hd-layers-list">
                {layers.length === 0 ? (
                  <p style={{ fontSize: 13.5, color: "var(--text-muted)", padding: "16px 0" }}>Chưa có chi tiết nào. Hãy chọn Sticker, in Tên & Số hoặc tải ảnh!</p>
                ) : (
                  layers.map((l, idx) => (
                    <div
                      key={l.id}
                      className="hd-layer-row"
                      data-active={selectedLayerId === l.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => selectLayer(l.id)}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), selectLayer(l.id))}
                    >
                      <div className="hd-layer-info">
                        <span className="hd-layer-badge">{l.type === "text" ? "✍️ Tên" : l.type === "number" ? "🔢 Số" : l.type === "sticker" ? "🏷️ Sticker" : "📷 Ảnh"}</span>
                        <strong className="hd-layer-title">{l.type === "text" || l.type === "number" ? l.content : l.type === "sticker" ? stickerLabel(l.content) : l.style === "raw" ? "Ảnh gốc" : "AI sticker"}</strong>
                      </div>
                      <div className="hd-layer-tools" onClick={(e) => e.stopPropagation()}>
                        <button type="button" className="hd-btn-icon" title="Lên trên" aria-label="Lên trên" disabled={idx === layers.length - 1} onClick={() => moveLayer(l.id, "up")}><Icon name="arrow-up" size={14} /></button>
                        <button type="button" className="hd-btn-icon" title="Xuống dưới" aria-label="Xuống dưới" disabled={idx === 0} onClick={() => moveLayer(l.id, "down")}><Icon name="arrow-down" size={14} /></button>
                        {!isPrint(l) && <button type="button" className="hd-btn-icon" title="Nhân bản" aria-label="Nhân bản" onClick={() => handleDuplicateLayer(l)}><Icon name="copy" size={14} /></button>}
                        <button type="button" className="hd-btn-icon text-danger" title="Xóa" aria-label="Xóa" onClick={() => handleDeleteLayer(l.id)}><Icon name="trash" size={14} /></button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {selectedLayer && (
                <div className="hd-layer-inspector">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <h5>Điều chỉnh: {layerName(selectedLayer)}</h5>
                    <button type="button" className="hd-btn-icon" title="Đóng bảng chỉnh" aria-label="Bỏ chọn lớp" onClick={() => setSelectedLayerId(null)}>
                      <Icon name="x" size={14} />
                    </button>
                  </div>
                  <div className="hd-slider-row">
                    <label><span>↔️ Vị trí quanh thân bình</span><span className="hd-slider-val">{Math.round(((selectedLayer.x ?? 0.5) - 0.5) * 360)}°</span></label>
                    <input type="range" min={0} max={1} step={0.005} value={selectedLayer.x ?? 0.5} onChange={(e) => updateSelectedLayer({ x: parseFloat(e.target.value) })} onPointerUp={() => scene.current?.face(selectedLayer.x ?? 0.5)} />
                  </div>
                  <div className="hd-slider-row">
                    <label><span>↕️ Độ cao trên bình</span><span className="hd-slider-val">{Math.round((selectedLayer.y ?? 0.5) * 100)}%</span></label>
                    <input type="range" min={0.03} max={0.97} step={0.01} value={selectedLayer.y ?? 0.5} onChange={(e) => updateSelectedLayer({ y: parseFloat(e.target.value) })} />
                  </div>
                  <div className="hd-slider-row">
                    <label><span>🔍 Kích thước</span><span className="hd-slider-val">{(selectedLayer.scale ?? 1).toFixed(2)}×</span></label>
                    <input type="range" min={0.3} max={3} step={0.05} value={selectedLayer.scale ?? 1} onChange={(e) => updateSelectedLayer({ scale: parseFloat(e.target.value) })} />
                  </div>
                  <div className="hd-slider-row">
                    <label><span>🔄 Xoay góc</span><span className="hd-slider-val">{selectedLayer.rotation ?? 0}°</span></label>
                    <input type="range" min={-180} max={180} step={1} value={selectedLayer.rotation ?? 0} onChange={(e) => updateSelectedLayer({ rotation: parseInt(e.target.value, 10) })} />
                  </div>
                  {selectedLayer.type !== "image" && (
                    <div className="hd-slider-row">
                      <label><span>🎨 Màu mực lớp này</span></label>
                      <div className="hd-colors-pick" role="radiogroup" aria-label="Màu mực lớp đang chọn">
                        {INKS.map((i) => (
                          <button
                            key={i.id}
                            type="button"
                            role="radio"
                            aria-checked={(selectedLayer.color ?? ink) === i.id}
                            aria-label={i.label}
                            title={i.label}
                            className="hd-color-btn"
                            style={{ background: i.id, width: 30, height: 30 }}
                            onClick={() => updateSelectedLayer({ color: i.id })}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          </div>

          <div className="hd-studio-bottom-checkout">
            <div className="hd-studio-total">
              <div>
                <span className="hd-studio-total-label">{p.name} {variantLabel(p, size, color)}</span>
                <span className="hd-studio-fee-detail">
                  {formatVND(base)}
                  {hasPrint && <> · Tên/Số +{formatVND(CUSTOM_TEXT_FEE)}</>}
                  {hasArt && <> · Sticker/Ảnh +{formatVND(CUSTOM_STICKER_FEE)}</>}
                </span>
              </div>
              <strong className="hd-studio-total-price" aria-live="polite">{formatVND(unit * qty)}</strong>
            </div>
            <div className="hd-studio-buy-row">
              <QuantityStepper value={Math.min(qty, Math.max(max, 1))} max={Math.max(max, 1)} onChange={setQty} />
              <Button type="button" size="lg" variant="secondary" disabled={max < 1} iconLeft="shopping-bag" onClick={() => addToCart(false)}>
                {max < 1 ? "Tạm hết màu này" : "Thêm vào giỏ"}
              </Button>
              <Button type="button" size="lg" variant="primary" fullWidth disabled={max < 1} onClick={() => addToCart(true)} style={{ gridColumn: "1 / -1" }}>Đặt bình này</Button>
            </div>
            <p className="hd-studio-guarantee">
              <Icon name="shield-check" size={15} />
              In UV siêu bền màu theo đúng bản xem trước 3D · Giao hàng sau {CUSTOM_LEAD_TIME} · <Link href="/chinh-sach#doi-tra">Bảo hành 12 tháng</Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
