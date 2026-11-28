import { createHmac, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { ENV } from "../../config/env.js";
import { JsonStore } from "../../infrastructure/persistence/json-store.js";
import type { Customer } from "../../shared/types/auth.types.js";
import { isEmail, isPhone, normalizePhone } from "../../shared/checkout.js";
import { CustomerRepository, type CustomerRecord } from "./customer.repository.js";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number }) => Promise<Buffer>;

export const CUSTOMER_COOKIE_NAME = "hd_customer_session";
export const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;
export const PASSWORD_MIN = 8;
const SCRYPT = { N: 16384, r: 8, p: 1 };
const KEYLEN = 64;

/* ---------- Khoá ký phiên ---------- */

let secretPromise: Promise<string> | null = null;

/**
 * Khoá ký cookie phiên khách: ưu tiên CUSTOMER_SESSION_SECRET; không có thì tự sinh một lần và lưu vào kho dữ liệu
 * (dùng chung giữa các lần khởi động / nhiều máy chủ), để triển khai không phải thêm biến môi trường mới.
 */
function sessionSecret(): Promise<string> {
  if (ENV.CUSTOMER_SESSION_SECRET.length >= 32) return Promise.resolve(ENV.CUSTOMER_SESSION_SECRET);
  secretPromise ??= (async () => {
    const stored = await JsonStore.readJson<{ secret?: string }>("customer-secret.json", {});
    if (stored.secret && stored.secret.length >= 32) return stored.secret;
    const secret = randomBytes(48).toString("base64url");
    await JsonStore.writeJson("customer-secret.json", { secret, createdAt: new Date().toISOString() });
    return secret;
  })().catch((err) => {
    secretPromise = null; // lỗi mạng tới kho dữ liệu: lần sau thử lại
    throw err;
  });
  return secretPromise;
}

const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest("base64url");

/* ---------- Mật khẩu ---------- */

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, KEYLEN, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, saltB64, keyB64] = stored.split("$");
  if (algo !== "scrypt" || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64url");
  const key = await scrypt(password.normalize("NFKC"), Buffer.from(saltB64, "base64url"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** Băm giả để thời gian phản hồi khi sai tài khoản ≈ khi sai mật khẩu (không lộ SĐT nào đã đăng ký). */
const DUMMY_HASH = hashPassword(randomBytes(12).toString("hex"));

/* ---------- Chống dò mật khẩu ---------- */

const MAX_FAILS = 8;
const LOCK_MS = 15 * 60 * 1000;
const fails = new Map<string, { count: number; first: number }>();

function isLocked(key: string) {
  const f = fails.get(key);
  if (!f) return false;
  if (Date.now() - f.first > LOCK_MS) {
    fails.delete(key);
    return false;
  }
  return f.count >= MAX_FAILS;
}

function recordFail(key: string) {
  const f = fails.get(key);
  if (!f || Date.now() - f.first > LOCK_MS) fails.set(key, { count: 1, first: Date.now() });
  else f.count++;
  if (fails.size > 5000) fails.clear(); // không để bảng phình vô hạn
}

/* ---------- Dịch vụ ---------- */

export const toCustomer = ({ id, name, phone, email, createdAt }: CustomerRecord): Customer => ({
  id,
  name,
  phone,
  ...(email ? { email } : {}),
  createdAt,
});

/** Ô đăng nhập nhận SĐT hoặc email. */
export function parseLogin(raw: string): { phone?: string; email?: string } {
  const v = raw.trim();
  if (isPhone(v)) return { phone: normalizePhone(v) };
  if (isEmail(v)) return { email: v.toLowerCase() };
  return {};
}

// Ghi tuần tự các lần đăng ký trên một tiến trình để hai yêu cầu cùng SĐT không tạo hai tài khoản.
let registerQueue: Promise<unknown> = Promise.resolve();

export type RegisterInput = { name: string; phone: string; email?: string; password: string };
type Result<T> = { ok: true; value: T } | { ok: false; errors: Record<string, string>; status?: number };

export class CustomerService {
  static async register(input: RegisterInput): Promise<Result<Customer>> {
    const errors: Record<string, string> = {};
    const name = input.name.replace(/[\u0000-\u001F\u007F<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
    const phone = normalizePhone(input.phone);
    const email = input.email?.trim().toLowerCase() || undefined;
    if (name.length < 2) errors.name = "Bạn cho Hydron xin họ tên.";
    if (!isPhone(phone)) errors.phone = "Số điện thoại chưa đúng, ví dụ 0912 345 678.";
    if (email && !isEmail(email)) errors.email = "Email chưa đúng định dạng.";
    if (input.password.length < PASSWORD_MIN) errors.password = `Mật khẩu cần ít nhất ${PASSWORD_MIN} ký tự.`;
    else if (input.password.length > 128) errors.password = "Mật khẩu tối đa 128 ký tự.";
    if (Object.keys(errors).length) return { ok: false, errors };

    const run = registerQueue.then(async (): Promise<Result<Customer>> => {
      const all = await CustomerRepository.findAll();
      if (all.some((c) => c.phone === phone)) {
        return { ok: false, status: 409, errors: { phone: "Số điện thoại này đã có tài khoản. Bạn đăng nhập nhé." } };
      }
      if (email && all.some((c) => c.email?.toLowerCase() === email)) {
        return { ok: false, status: 409, errors: { email: "Email này đã có tài khoản. Bạn đăng nhập nhé." } };
      }
      const record: CustomerRecord = {
        id: randomUUID(),
        name,
        phone,
        ...(email ? { email } : {}),
        createdAt: new Date().toISOString(),
        passwordHash: await hashPassword(input.password),
      };
      await CustomerRepository.save(record);
      return { ok: true, value: toCustomer(record) };
    });
    registerQueue = run.catch(() => undefined);
    return run;
  }

  static async login(loginRaw: string, password: string, ip: string): Promise<Result<Customer>> {
    const login = parseLogin(loginRaw);
    if (!login.phone && !login.email) {
      return { ok: false, errors: { login: "Bạn nhập số điện thoại hoặc email đã đăng ký." } };
    }
    const idKey = `id:${login.phone ?? login.email}`;
    const ipKey = `ip:${ip}`;
    if (isLocked(idKey) || isLocked(ipKey)) {
      return { ok: false, status: 429, errors: { password: "Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút, hoặc nhắn Zalo để Hydron hỗ trợ." } };
    }
    const record = await CustomerRepository.findByLogin(login);
    const valid = record ? await verifyPassword(password, record.passwordHash) : (await verifyPassword(password, await DUMMY_HASH), false);
    if (!record || !valid) {
      recordFail(idKey);
      recordFail(ipKey);
      return { ok: false, status: 401, errors: { password: "Số điện thoại/email hoặc mật khẩu chưa đúng." } };
    }
    fails.delete(idKey);
    return { ok: true, value: toCustomer(record) };
  }

  static async updateProfile(id: string, patch: { name?: string; email?: string }): Promise<Result<Customer>> {
    const record = await CustomerRepository.findById(id);
    if (!record) return { ok: false, status: 404, errors: { name: "Không tìm thấy tài khoản." } };
    const errors: Record<string, string> = {};
    const name = patch.name !== undefined ? patch.name.replace(/[\u0000-\u001F\u007F<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 80) : record.name;
    const email = patch.email !== undefined ? patch.email.trim().toLowerCase() || undefined : record.email;
    if (name.length < 2) errors.name = "Bạn cho Hydron xin họ tên.";
    if (email && !isEmail(email)) errors.email = "Email chưa đúng định dạng.";
    if (email && email !== record.email && (await CustomerRepository.findByLogin({ email }))) {
      errors.email = "Email này đã dùng cho tài khoản khác.";
    }
    if (Object.keys(errors).length) return { ok: false, errors };
    const { email: _old, ...rest } = record;
    const next: CustomerRecord = { ...rest, name, ...(email ? { email } : {}), updatedAt: new Date().toISOString() };
    await CustomerRepository.save(next);
    return { ok: true, value: toCustomer(next) };
  }

  /** Cookie phiên: base64url(JSON) + "." + HMAC-SHA256. */
  static async createSession(customerId: string): Promise<string> {
    const payload = Buffer.from(JSON.stringify({ sub: customerId, exp: Date.now() + SESSION_MS })).toString("base64url");
    return `${payload}.${sign(payload, await sessionSecret())}`;
  }

  static async verifySession(token?: string | null): Promise<string | null> {
    if (!token || typeof token !== "string" || token.length > 512) return null;
    const [payload, sig] = token.split(".");
    if (!payload || !sig) return null;
    try {
      const expected = Buffer.from(sign(payload, await sessionSecret()));
      const given = Buffer.from(sig);
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
      const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: string; exp?: number };
      if (typeof data.sub !== "string" || typeof data.exp !== "number" || Date.now() > data.exp) return null;
      return data.sub;
    } catch {
      return null;
    }
  }

  /** Khách đang đăng nhập (đọc cookie) hoặc null. Tài khoản bị xoá khỏi kho thì coi như đã đăng xuất. */
  static async fromToken(token?: string | null): Promise<Customer | null> {
    const id = await this.verifySession(token);
    if (!id) return null;
    const record = await CustomerRepository.findById(id);
    return record ? toCustomer(record) : null;
  }
}
