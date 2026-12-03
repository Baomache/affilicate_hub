import { Coins, MousePointerClick, ShoppingCart, Tag } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatCard } from "@/components/shared/StatCard";

export function DashboardPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Tổng quan Affiliate"
        description="Theo dõi hiệu suất LiveTag, lượt click và hoa hồng Shopee."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Lượt Click hôm nay" value="0" icon={MousePointerClick} />
        <StatCard title="Đơn hàng" value="0" icon={ShoppingCart} />
        <StatCard title="Hoa hồng ước tính" value="0 ₫" icon={Coins} />
        <StatCard title="Bộ sưu tập LiveTag" value="0" icon={Tag} />
      </div>
    </div>
  );
}
