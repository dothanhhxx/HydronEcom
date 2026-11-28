import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import type { Customer } from "../../shared/types/auth.types.js";
import { OrderService, toPublicOrder } from "../orders/order.service.js";
import { CUSTOMER_COOKIE_NAME, CustomerService, SESSION_DAYS } from "./customer.service.js";

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");

const cookieOpts = {
  path: "/",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
};

/** Khách đang đăng nhập theo cookie phiên, hoặc null. Dùng chung cho các route cần biết người mua. */
export function currentCustomer(request: FastifyRequest): Promise<Customer | null> {
  return CustomerService.fromToken(request.cookies[CUSTOMER_COOKIE_NAME]);
}

async function startSession(reply: FastifyReply, customer: Customer) {
  reply.setCookie(CUSTOMER_COOKIE_NAME, await CustomerService.createSession(customer.id), {
    ...cookieOpts,
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export const customersRoutes: FastifyPluginAsync = async (fastify) => {
  // Đăng ký nhanh: tên + SĐT (+ email) + mật khẩu, đăng nhập luôn sau khi tạo.
  fastify.post("/api/auth/register", async (request, reply) => {
    const b = (request.body as Record<string, unknown>) || {};
    if (b.hd_trap_k9) return reply.status(400).send({ error: "Không tạo được tài khoản. Bạn tải lại trang rồi thử lại." });
    const result = await CustomerService.register({
      name: str(b.name, 120),
      phone: str(b.phone, 20),
      email: str(b.email, 120) || undefined,
      password: str(b.password, 200),
    });
    if (!result.ok) return reply.status(result.status ?? 422).send({ errors: result.errors });
    await startSession(reply, result.value);
    return { user: result.value };
  });

  fastify.post("/api/auth/login", async (request, reply) => {
    const b = (request.body as Record<string, unknown>) || {};
    const result = await CustomerService.login(str(b.login, 120), str(b.password, 200), request.ip);
    if (!result.ok) return reply.status(result.status ?? 422).send({ errors: result.errors });
    await startSession(reply, result.value);
    return { user: result.value };
  });

  fastify.post("/api/auth/logout", async (_request, reply) => {
    reply.clearCookie(CUSTOMER_COOKIE_NAME, cookieOpts);
    return { ok: true };
  });

  // Luôn trả 200 để trình duyệt không ghi lỗi đỏ trong console khi khách chưa đăng nhập.
  fastify.get("/api/auth/me", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return { user: await currentCustomer(request) };
  });

  fastify.patch("/api/auth/me", async (request, reply) => {
    const me = await currentCustomer(request);
    if (!me) return reply.status(401).send({ error: "Bạn cần đăng nhập lại." });
    const b = (request.body as Record<string, unknown>) || {};
    const result = await CustomerService.updateProfile(me.id, {
      ...(typeof b.name === "string" ? { name: str(b.name, 120) } : {}),
      ...(typeof b.email === "string" ? { email: str(b.email, 120) } : {}),
    });
    if (!result.ok) return reply.status(result.status ?? 422).send({ errors: result.errors });
    return { user: result.value };
  });

  // Theo dõi đơn hàng của chính tài khoản: đầy đủ chi tiết (kể cả thiết kế), không che như tra cứu công khai.
  fastify.get("/api/me/orders", async (request, reply) => {
    const me = await currentCustomer(request);
    reply.header("Cache-Control", "no-store");
    if (!me) return reply.status(401).send({ error: "Bạn cần đăng nhập để xem đơn hàng." });
    const orders = await OrderService.getOrdersForCustomer(me.id);
    return { orders: orders.map(toPublicOrder) };
  });

  fastify.get("/api/me/orders/:code", async (request, reply) => {
    const me = await currentCustomer(request);
    reply.header("Cache-Control", "no-store");
    if (!me) return reply.status(401).send({ error: "Bạn cần đăng nhập để xem đơn hàng." });
    const code = str((request.params as { code?: string }).code, 20).toUpperCase();
    const order = (await OrderService.getOrdersForCustomer(me.id)).find((o) => o.code === code);
    if (!order) return reply.status(404).send({ error: "Không tìm thấy đơn này trong tài khoản của bạn." });
    return { order: toPublicOrder(order) };
  });
};
