import { JsonStore } from "../../infrastructure/persistence/json-store.js";
import type { Customer } from "../../shared/types/auth.types.js";

/** Bản ghi lưu trữ: thêm mật khẩu đã băm, không bao giờ trả ra ngoài. */
export type CustomerRecord = Customer & { passwordHash: string; updatedAt?: string };

const STREAM = "customers.jsonl";

/**
 * Tài khoản khách lưu dạng nhật ký chỉ-thêm (giống đơn hàng): mỗi lần tạo/sửa là một dòng mới,
 * dòng sau cùng của cùng `id` là bản hiện hành. Hợp với cả file local, Supabase lẫn Appwrite.
 */
export class CustomerRepository {
  static async findAll(): Promise<CustomerRecord[]> {
    const rows = await JsonStore.readJsonl<CustomerRecord>(STREAM);
    const latest = new Map<string, CustomerRecord>();
    for (const r of rows) if (r?.id) latest.set(r.id, r);
    return [...latest.values()];
  }

  static async findById(id: string): Promise<CustomerRecord | null> {
    return (await this.findAll()).find((c) => c.id === id) ?? null;
  }

  static async findByLogin(login: { phone?: string; email?: string }): Promise<CustomerRecord | null> {
    const all = await this.findAll();
    if (login.phone) return all.find((c) => c.phone === login.phone) ?? null;
    if (login.email) return all.find((c) => c.email?.toLowerCase() === login.email!.toLowerCase()) ?? null;
    return null;
  }

  static async save(record: CustomerRecord): Promise<void> {
    await JsonStore.appendJsonl(STREAM, record);
  }
}
