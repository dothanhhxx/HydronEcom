"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { Skeleton } from "@/components/ds";
import { safeNext, useAccount } from "@/lib/account";
import AuthForm from "./AuthForm";

/** /dang-nhap?next=/thanh-toan: đăng nhập / đăng ký rồi quay lại trang đang dở. */
export default function LoginPage() {
  const params = useSearchParams();
  const router = useRouter();
  const { user, ready } = useAccount();
  const next = safeNext(params.get("next"));
  const toCheckout = next.startsWith("/thanh-toan");

  // Đã đăng nhập sẵn (mở lại link cũ, bấm Back): đi thẳng tới trang cần tới.
  useEffect(() => {
    if (ready && user) router.replace(next);
  }, [ready, user, next, router]);

  return (
    <div className="lt-container" style={{ paddingTop: 8, paddingBottom: 80, display: "flex", justifyContent: "center" }}>
      {!ready || user ? (
        <div style={{ width: "100%", maxWidth: 460, display: "flex", flexDirection: "column", gap: 14 }}>
          <Skeleton h={48} />
          <Skeleton h={48} />
          <Skeleton h={48} />
        </div>
      ) : (
        <AuthForm
          initialMode={params.get("tao") ? "register" : "login"}
          intro={toCheckout ? <>Đăng nhập để đặt hàng. Giỏ hàng và bản thiết kế của bạn vẫn được giữ nguyên.</> : undefined}
          onDone={() => router.replace(next)}
        />
      )}
    </div>
  );
}
