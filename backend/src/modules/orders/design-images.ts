import { ENV } from "../../config/env.js";
import { FileStorage } from "../../infrastructure/storage/file-storage.js";
import { isDataImage } from "../../shared/catalog.js";
import type { CartLine } from "../../shared/types/order.types.js";

/** Ảnh tối đa mỗi lớp sau khi giải mã (trình thiết kế đã thu nhỏ ảnh ≤ 1024px nên thực tế < 1MB). */
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** Đoán định dạng theo chữ ký đầu file, không tin phần "data:image/…" do trình duyệt gửi. */
function sniff(buf: Buffer): "png" | "jpg" | "webp" | null {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return "png";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

/** Link https chỉ nhận khi trỏ về kho ảnh của chính shop (đơn "mua lại" dùng ảnh đã lưu từ đơn trước). */
function trustedUrl(url: string): boolean {
  if (url.startsWith("/uploads/")) return true;
  const roots = [ENV.APPWRITE_ENDPOINT && `${ENV.APPWRITE_ENDPOINT}/storage/`, ENV.SUPABASE_URL && `${ENV.SUPABASE_URL}/storage/`].filter(Boolean) as string[];
  return roots.some((r) => url.startsWith(r));
}

/**
 * Đổi ảnh dạng data URL trong thiết kế thành file trên kho ảnh (Appwrite / Supabase / uploads/),
 * để đơn hàng chỉ giữ link nhẹ và trang quản trị tải được ảnh gốc để in.
 * Ảnh hỏng, sai định dạng, quá nặng hoặc link lạ: bỏ lớp đó (gán rỗng để normalizeCustom loại ra).
 */
export async function persistDesignImages(lines: CartLine[]): Promise<CartLine[]> {
  // Cùng một ảnh dùng cho nhiều lớp chỉ lưu một lần. Giữ Promise (không phải kết quả) vì các lớp được xử lý song song.
  const saved = new Map<string, Promise<string>>();

  const save = async (ref: string): Promise<string> => {
    const buf = Buffer.from(ref.slice(ref.indexOf(",") + 1), "base64");
    const ext = buf.length <= MAX_IMAGE_BYTES ? sniff(buf) : null;
    return ext ? FileStorage.saveDesignImage(buf, ext) : "";
  };

  const store = (ref: string): Promise<string> => {
    if (!isDataImage(ref)) return Promise.resolve(trustedUrl(ref) ? ref : "");
    let job = saved.get(ref);
    if (!job) saved.set(ref, (job = save(ref)));
    return job;
  };

  const out: CartLine[] = [];
  for (const line of lines) {
    const c = line.custom;
    if (!c) {
      out.push(line);
      continue;
    }
    const layers = c.layers
      ? await Promise.all(c.layers.map(async (l) => (l.type === "image" ? { ...l, content: await store(l.content) } : l)))
      : undefined;
    const uploadedImage = c.uploadedImage ? await store(c.uploadedImage) : undefined;
    out.push({ ...line, custom: { ...c, ...(layers ? { layers } : {}), ...(c.uploadedImage ? { uploadedImage } : {}) } });
  }
  return out;
}
