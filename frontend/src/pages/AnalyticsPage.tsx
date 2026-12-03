import { PageHeader } from "@/components/shared/PageHeader";
import { ConversionTable } from "@/features/analytics/components/ConversionTable";

export function AnalyticsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Thống kê hoa hồng"
        description="Đối soát đơn hàng Shopee Affiliate theo SubID."
      />
      <ConversionTable />
    </div>
  );
}
