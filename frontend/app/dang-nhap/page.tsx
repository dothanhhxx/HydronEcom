import type { Metadata } from "next";
import { Suspense } from "react";
import LoginPage from "@/components/account/LoginPage";
import { PageHeader } from "@/components/shell/PageHeader";

export const metadata: Metadata = { title: "Đăng nhập", robots: { index: false } };

export default function Page() {
  return (
    <>
      <PageHeader plain title="Đăng nhập" crumbs={[{ label: "Đăng nhập" }]} desc="Đăng nhập bằng số điện thoại hoặc email. Chưa có tài khoản? Tạo nhanh trong 30 giây." />
      <Suspense><LoginPage /></Suspense>
    </>
  );
}
