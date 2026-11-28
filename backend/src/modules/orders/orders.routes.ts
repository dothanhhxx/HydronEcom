import type { FastifyPluginAsync } from "fastify";
import { adminAuthGuard } from "../../middleware/auth-guard.js";
import { OrderService, toPublicOrder } from "./order.service.js";
import type { OrderInput, OrderStatus } from "../../shared/types/order.types.js";
import { isPhone, normalizePhone } from "../../shared/checkout.js";
import { normalizeCustom } from "../../shared/catalog.js";
import { currentCustomer } from "../customers/customers.routes.js";

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function sanitizeOrderInput(b: Record<string, any>): OrderInput {
  const lines = Array.isArray(b.lines) ? b.lines.slice(0, 50) : [];
  return {
    code: str(b.code, 12).toUpperCase() || undefined,
    lines: lines.map((l: any) => {
      // normalizeCustom tự cắt độ dài, kiểm font/màu/sticker và làm sạch từng lớp (tên, số áo, sticker, ảnh).
      const custom = l?.custom && typeof l.custom === "object" ? normalizeCustom(l.custom) : undefined;
      return {
        slug: str(l?.slug, 80),
        size: str(l?.size, 4),
        color: str(l?.color, 40),
        qty: Number(l?.qty) || 0,
        ...(custom ? { custom } : {}),
      };
    }),
    buyer: {
      name: str(b.buyer?.name, 80),
      phone: normalizePhone(str(b.buyer?.phone, 20)),
      email: str(b.buyer?.email, 120) || undefined,
    },
    recipient: b.recipient
      ? { name: str(b.recipient.name, 80), phone: normalizePhone(str(b.recipient.phone, 20)) }
      : undefined,
    province: str(b.province, 40),
    address: str(b.address, 300),
    express: !!b.express,
    gift: b.gift
      ? { wrap: !!b.gift.wrap, message: str(b.gift.message, 300) || undefined, hidePrice: !!b.gift.hidePrice }
      : undefined,
    payment: b.payment === "cod" ? "cod" : "vietqr",
    coupon: str(b.coupon, 30) || undefined,
    note: str(b.note, 500) || undefined,
  };
}

export const ordersRoutes: FastifyPluginAsync = async (fastify) => {
  // Khách đã đăng nhập: đặt hàng mới. Đơn gắn với tài khoản để lưu thiết kế và theo dõi trạng thái.
  // Giới hạn 12MB vì thiết kế có thể kèm vài ảnh/AI sticker (data URL), backend lưu thành file rồi chỉ giữ link.
  fastify.post("/api/orders", { bodyLimit: 12 * 1024 * 1024 }, async (request, reply) => {
    const customer = await currentCustomer(request);
    if (!customer) {
      return reply.status(401).send({ error: "Bạn cần đăng nhập để đặt hàng.", needLogin: true });
    }
    const body = (request.body as Record<string, any>) || {};
    // Bẫy bot. Không dùng tên "website": trình duyệt tự điền ô đó và chặn nhầm khách thật.
    if (body.hd_trap_k9) {
      request.log.warn({ ip: request.ip }, "honeypot triggered on /api/orders");
      return reply.status(400).send({ error: "Không gửi được đơn. Bạn tải lại trang rồi thử lại, hoặc nhắn Zalo để đặt trực tiếp." });
    }

    const input = sanitizeOrderInput(body);
    const result = await OrderService.createOrder(input, customer.id);

    if (!result.ok) {
      return reply.status(422).send({ errors: result.errors });
    }

    return { order: toPublicOrder(result.order) };
  });

  // Public: Tra cứu đơn hàng (hỗ trợ cả /api/orders và /api/orders/lookup, hỗ trợ tham số ma/sdt hoặc code/phone)
  const lookupHandler = async (request: any, reply: any) => {
    const query = (request.query as Record<string, string>) || {};
    const code = str(query.ma || query.code, 20).toUpperCase();
    const phone = normalizePhone(str(query.sdt || query.phone, 20));

    if (!code || !phone) {
      return reply.status(400).send({ error: "Thiếu mã đơn hoặc số điện thoại." });
    }

    const order = await OrderService.lookupOrder(code, phone);
    if (!order) {
      return reply.status(404).send({ error: "Không tìm thấy đơn hàng." });
    }

    return { order: toPublicOrder(order) };
  };

  fastify.get("/api/orders", lookupHandler);
  fastify.get("/api/orders/lookup", lookupHandler);

  // Public: Liệt kê đơn theo số điện thoại (dữ liệu đã che, xem OrderService.lookupByPhone)
  fastify.get("/api/orders/by-phone", async (request, reply) => {
    const query = (request.query as Record<string, string>) || {};
    const phone = normalizePhone(str(query.sdt || query.phone, 20));
    if (!isPhone(phone)) {
      return reply.status(400).send({ error: "Số điện thoại chưa đúng." });
    }
    return { orders: await OrderService.lookupByPhone(phone) };
  });

  // Public: Khách xác nhận đã thanh toán VietQR
  fastify.patch("/api/orders", async (request, reply) => {
    const body = (request.body as Record<string, any>) || {};
    const code = str(body.code, 20).toUpperCase();
    const phone = normalizePhone(str(body.phone, 20));

    if (!code || !phone) {
      return reply.status(400).send({ error: "Thiếu thông tin xác nhận." });
    }

    await OrderService.claimPayment(code, phone);
    return { ok: true, code, phone, paidClaimedAt: new Date().toISOString() };
  });

  // Admin: Lấy danh sách đơn hàng và thống kê
  fastify.get("/api/admin/orders", { preHandler: [adminAuthGuard] }, async (request) => {
    const query = (request.query as Record<string, string>) || {};
    const statusParam = query.status;
    const search = query.search || undefined;
    const status = statusParam !== undefined && statusParam !== "" ? (Number(statusParam) as OrderStatus) : undefined;

    const [orders, metrics] = await Promise.all([
      OrderService.getOrdersForAdmin({ status, search }),
      OrderService.getMetrics(),
    ]);

    return {
      ok: true,
      orders,
      metrics,
    };
  });

  // Admin: Cập nhật trạng thái đơn hàng
  fastify.patch("/api/admin/orders", { preHandler: [adminAuthGuard] }, async (request, reply) => {
    const body = (request.body as { code?: string; status?: number; note?: string }) || {};
    const { code, status, note } = body;

    if (!code || status === undefined) {
      return reply.status(400).send({ ok: false, error: "Thiếu mã đơn hoặc trạng thái mới." });
    }

    const result = await OrderService.updateOrderStatusByAdmin(code, status as OrderStatus, note);
    if (!result.ok) {
      return reply.status(404).send({ ok: false, error: result.error });
    }

    return { ok: true, order: result.order };
  });
};
