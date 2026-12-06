import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderLookup } from "@/components/order/OrderPages";
import { PageHeader } from "@/components/shell/PageHeader";

export const metadata: Metadata = { title: "Tra cứu đơn hàng", robots: { index: false } };

export default function Page() {
  return (
    <>
      <PageHeader plain title="Tra cứu đơn hàng" crumbs={[{ label: "Tra cứu đơn hàng" }]} desc="Tra cứu đơn nhanh bằng số điện thoại đặt hàng hoặc mã đơn hàng (không cần đăng nhập)." />
      <Suspense><OrderLookup /></Suspense>
    </>
  );
}
