"use client";

// Chi tiết bản thiết kế của một bình trong đơn: xem 3D + từng chi tiết in (tên, số áo, sticker, ảnh) và vị trí.
// Dùng ở trang theo dõi đơn của khách và trong chi tiết đơn ở trang quản trị (kèm link tải ảnh gốc để in).
import { useState } from "react";
import Bottle3D from "@/components/bottle/Bottle3D";
import { StickerIcon } from "@/components/bottle/stickers";
import { Button, Icon } from "@/components/ds";
import type { CartItem } from "@/lib/checkout";
import { FONTS, INKS, stickerLabel, type CustomLayer } from "@/lib/products";

/** Vị trí quanh thân bình theo cách người xem hiểu (x = 0.5 là mặt trước). */
export function sideOf(x = 0.5) {
  const deg = (x - 0.5) * 360;
  if (Math.abs(deg) <= 45) return "Mặt trước";
  if (deg > 45 && deg < 135) return "Bên phải";
  if (deg < -45 && deg > -135) return "Bên trái";
  return "Mặt sau";
}

const TYPE_LABEL: Record<CustomLayer["type"], string> = { text: "Tên", number: "Số áo", sticker: "Sticker", image: "Ảnh / AI sticker" };

function LayerThumb({ l, ink }: { l: CustomLayer; ink: string }) {
  const box = { width: 44, height: 44, borderRadius: 8, flex: "none", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg-sunken)", overflow: "hidden" } as const;
  if (l.type === "image")
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={l.content} alt="" loading="lazy" style={{ ...box, objectFit: "contain", background: "repeating-conic-gradient(#eee 0 25%, #fff 0 50%) 0 0 / 12px 12px" }} />
    );
  if (l.type === "sticker")
    return (
      <span style={box}>
        <StickerIcon id={l.content} size={26} color={l.color && l.color !== "#FFFFFF" ? l.color : "var(--ink-900, #0B2A36)"} />
      </span>
    );
  const color = l.color ?? ink;
  return (
    <span style={{ ...box, background: color.toUpperCase() === "#FFFFFF" ? "var(--ink-900, #0B2A36)" : "var(--bg-sunken)", color, font: `800 ${l.type === "number" ? 18 : 12}px var(--font-display)` }}>
      {l.type === "number" ? l.content : "Aa"}
    </span>
  );
}

function layerDesc(l: CustomLayer, ink: string) {
  const parts: string[] = [];
  if (l.type === "text" || l.type === "number") {
    parts.push(`Kiểu chữ ${FONTS.find((f) => f.id === l.font)?.label ?? "Khối"}`);
    const c = l.color ?? ink;
    parts.push(`màu ${INKS.find((i) => i.id === c)?.label ?? c}`);
  }
  parts.push(`${sideOf(l.x)}, cao ${Math.round((l.y ?? 0.5) * 100)}%`);
  parts.push(`cỡ ${(l.scale ?? 1).toFixed(1)}×`);
  if (l.rotation) parts.push(`xoay ${l.rotation}°`);
  return parts.join(" · ");
}

export default function DesignDetails({ item, admin, preview3d = true }: { item: CartItem; admin?: boolean; preview3d?: boolean }) {
  const [show3d, setShow3d] = useState(false);
  const c = item.custom;
  if (!c) return null;
  const ink = c.ink || "#FFFFFF";
  // Đơn cũ (trước khi có lớp thiết kế): dựng danh sách từ các trường đơn giản.
  const layers: CustomLayer[] = c.layers?.length
    ? c.layers
    : [
        ...(c.text ? [{ id: "t", type: "text" as const, content: c.text, font: c.font, x: 0.5, y: 0.5 }] : []),
        ...(c.number ? [{ id: "n", type: "number" as const, content: c.number, font: c.numberFont, x: 0.5, y: 0.65 }] : []),
        ...(c.sticker ? [{ id: "s", type: "sticker" as const, content: c.sticker, x: 0.5, y: 0.3 }] : []),
        ...(c.uploadedImage ? [{ id: "i", type: "image" as const, content: c.uploadedImage, x: 0.5, y: 0.3 }] : []),
      ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "14px 16px", borderRadius: 12, border: "1px solid var(--border-hairline)", background: "var(--surface-card, #fff)" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <strong style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14.5, fontWeight: 600, color: "var(--text-strong)" }}>
          <Icon name="pencil" size={16} color="var(--primary)" />
          Thiết kế: {item.name} · {item.variant}
          {item.qty > 1 ? ` × ${item.qty}` : ""}
        </strong>
        {preview3d && (
          <Button variant="ghost" size="sm" iconLeft="rotate-ccw" onClick={() => setShow3d((v) => !v)}>
            {show3d ? "Ẩn bản 3D" : "Xem bản 3D"}
          </Button>
        )}
      </div>

      {show3d && (
        <div style={{ position: "relative", height: 300, borderRadius: 10, background: "radial-gradient(circle at 50% 45%, #fff 0%, var(--cream-100, #FDF2DF) 100%)", overflow: "hidden" }}>
          <Bottle3D shape={item.shape} hex={item.hex} size={item.size} custom={c} label={`Bản xem trước 3D thiết kế ${item.name}`} />
        </div>
      )}

      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        {layers.map((l, i) => (
          <li key={`${l.id}-${i}`} style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
            <LayerThumb l={l} ink={ink} />
            <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: 1 }}>
              <span style={{ fontSize: 14, color: "var(--text-strong)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                <span style={{ color: "var(--text-muted)" }}>{TYPE_LABEL[l.type]}: </span>
                <strong style={{ fontWeight: 600 }}>
                  {l.type === "text" || l.type === "number" ? `“${l.content}”` : l.type === "sticker" ? stickerLabel(l.content) : l.style && l.style !== "raw" ? `AI sticker (${l.style})` : "Ảnh gốc"}
                </strong>
              </span>
              <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>{layerDesc(l, ink)}</span>
            </span>
            {admin && l.type === "image" && !l.content.startsWith("data:") && (
              <a href={l.content} target="_blank" rel="noopener noreferrer" download style={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
                Tải ảnh in
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
