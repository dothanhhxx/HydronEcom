"use client";

// Tài khoản khách: đọc phiên từ cookie httpOnly do backend đặt (/api/auth/*), chia sẻ cho cả trang qua context.
// Trình duyệt không bao giờ thấy token, chỉ biết "đang đăng nhập là ai".
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { postJSON, type ApiResult } from "./api";
import type { Customer } from "@/shared/types/auth.types";

export type { Customer };

type AuthResult = ApiResult<{ user: Customer }>;

type AccountCtx = {
  user: Customer | null;
  /** false cho tới khi biết chắc đã/chưa đăng nhập: tránh nháy form đăng nhập với người đã đăng nhập. */
  ready: boolean;
  login: (login: string, password: string) => Promise<AuthResult>;
  register: (input: { name: string; phone: string; email?: string; password: string; hd_trap_k9?: string }) => Promise<AuthResult>;
  logout: () => Promise<void>;
  /** Hỏi lại backend (vd. khi API báo phiên hết hạn). */
  refresh: () => Promise<Customer | null>;
  setUser: (u: Customer | null) => void;
};

const Ctx = createContext<AccountCtx | null>(null);

async function fetchMe(): Promise<Customer | null> {
  try {
    const r = await fetch("/api/auth/me", { cache: "no-store", credentials: "same-origin" });
    if (!r.ok) return null;
    return ((await r.json()) as { user?: Customer | null }).user ?? null;
  } catch {
    return null;
  }
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Customer | null>(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    const u = await fetchMe();
    setUser(u);
    setReady(true);
    return u;
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = useCallback(async (login: string, password: string) => {
    const r = await postJSON<{ user: Customer }>("/api/auth/login", { login, password });
    if (r.ok) setUser(r.data.user);
    return r;
  }, []);

  const register = useCallback(async (input: Parameters<AccountCtx["register"]>[0]) => {
    const r = await postJSON<{ user: Customer }>("/api/auth/register", input);
    if (r.ok) setUser(r.data.user);
    return r;
  }, []);

  const logout = useCallback(async () => {
    await postJSON("/api/auth/logout", {});
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, ready, login, register, logout, refresh, setUser }), [user, ready, login, register, logout, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAccount() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAccount phải nằm trong <AccountProvider>");
  return c;
}

/** Chỉ cho phép quay lại đường dẫn nội bộ sau khi đăng nhập (chặn ?next=https://trang-la.com). */
export function safeNext(next: string | null | undefined, fallback = "/tai-khoan") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
