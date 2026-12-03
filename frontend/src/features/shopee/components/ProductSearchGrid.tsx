import { Search } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";

export function ProductSearchGrid() {
  return (
    <EmptyState
      icon={Search}
      title="Tìm sản phẩm hoa hồng cao"
      description="Kết nối Shopee Affiliate AppID & Secret để tìm kiếm offer và tỷ lệ hoa hồng."
    />
  );
}
