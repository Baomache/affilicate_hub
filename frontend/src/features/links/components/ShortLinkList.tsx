import { Link2 } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import type { ShortLinkItem } from "@/features/links/types";

interface ShortLinkListProps {
  items: ShortLinkItem[];
}

export function ShortLinkList({ items }: ShortLinkListProps) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={Link2}
        title="Chưa có link rút gọn nào"
        description="Dán link sản phẩm Shopee ở trên để tạo shortlink và theo dõi SubID."
      />
    );
  }

  return (
    <div className="space-y-2">
      {items.map((item) => (
        <div
          key={item.id}
          className="flex items-center justify-between rounded-lg border bg-card p-4 text-sm"
        >
          <span className="font-medium">/{item.slug}</span>
          <span className="text-muted-foreground">{item.click_count} clicks</span>
        </div>
      ))}
    </div>
  );
}
