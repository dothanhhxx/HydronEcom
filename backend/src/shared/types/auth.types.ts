// Shared Auth Types for Admin Portal

export type AdminSession = {
  authenticated: boolean;
  issuedAt: number;
  expiresAt: number;
  role: "admin";
};

export type AuthResult =
  | { ok: true; session: AdminSession }
  | { ok: false; error: string };

/** Tài khoản khách mua hàng (đăng nhập bằng số điện thoại hoặc email + mật khẩu). */
export type Customer = {
  id: string;
  name: string;
  phone: string;
  email?: string;
  createdAt: string;
};
