import type { Metadata } from "next";
import { AccountOrderDetail } from "@/components/order/OrderPages";
import { PageHeader } from "@/components/shell/PageHeader";

export const metadata: Metadata = { title: "Chi tiết đơn hàng", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ ma: string }> }) {
  const { ma } = await params;
  const code = decodeURIComponent(ma).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  return (
    <>
      <PageHeader plain title={`Đơn ${code}`} crumbs={[{ label: "Tài khoản", href: "/tai-khoan" }, { label: `Đơn ${code}` }]} />
      <AccountOrderDetail code={code} />
    </>
  );
}
