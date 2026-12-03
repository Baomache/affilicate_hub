import { PageHeader } from "@/components/shared/PageHeader";
import { ProductSearchGrid } from "@/features/shopee/components/ProductSearchGrid";
import { ShopeeStatusBanner } from "@/features/shopee/components/ShopeeStatusBanner";

export function ShopeeFinderPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Tìm sản phẩm Shopee"
        description="Tra cứu sản phẩm có hoa hồng cao và chuyển đổi link Affiliate nhanh."
      />
      <ShopeeStatusBanner />
      <ProductSearchGrid />
    </div>
  );
}
