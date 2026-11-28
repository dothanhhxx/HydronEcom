// Tính tiền, phí ship, mã giảm giá, kiểm tra đơn: dùng chung với backend qua @/shared.
export * from "@/shared/checkout";
export { keyOf, toItems } from "@/shared/catalog";
export type { CartItem, CartLine, Order, OrderInput, PaymentMethod as Payment } from "@/shared/types/order.types";

export const ORDER_STEPS = ["Đã đặt hàng", "Đã xác nhận", "Đang giao", "Hoàn thành"] as const;

export type TrackStep = { label: string; icon: string; hint: string };
type Tone = "neutral" | "new" | "accent" | "success" | "sale";

/** Đơn có bình in riêng (tên, số áo, sticker, ảnh) hay không. */
export const hasDesign = (o: { items: { custom?: unknown }[] }) => o.items.some((i) => !!i.custom);

/**
 * Các bước khách thấy khi theo dõi đơn, theo mã trạng thái 0 → 3 của shop.
 * Đơn có thiết kế riêng: Chờ duyệt thiết kế → Đang in UV → Đang giao hàng → Đã giao.
 */
export function trackSteps(o: { items: { custom?: unknown }[] }): TrackStep[] {
  const design = hasDesign(o);
  return [
    design
      ? { label: "Chờ duyệt thiết kế", icon: "pencil", hint: "Hydron đang kiểm tra bản thiết kế và xác nhận đơn, sẽ nhắn Zalo nếu cần chỉnh." }
      : { label: "Chờ xác nhận", icon: "receipt", hint: "Hydron đang xác nhận đơn và thanh toán." },
    design
      ? { label: "Đang in UV", icon: "printer", hint: "Thiết kế đã duyệt, bình đang được in UV theo đúng bản xem trước 3D." }
      : { label: "Đang chuẩn bị hàng", icon: "package", hint: "Đơn đã xác nhận, đang đóng gói." },
    { label: "Đang giao hàng", icon: "truck", hint: "Đã bàn giao cho đơn vị vận chuyển." },
    { label: "Đã giao", icon: "circle-check", hint: "Bạn đã nhận hàng. Cảm ơn bạn đã chọn Hydron!" },
  ];
}

/** Nhãn trạng thái ngắn cho danh sách đơn. */
export function statusText(o: { status: number; items: { custom?: unknown }[] }): { label: string; tone: Tone } {
  if (o.status < 0) return { label: "Đã hủy", tone: "sale" };
  const tones: Tone[] = ["neutral", "new", "accent", "success"];
  const i = Math.min(3, Math.max(0, o.status));
  return { label: trackSteps(o)[i].label, tone: tones[i] };
}

export const formatDateTime = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())} · ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
};
