import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export function ShopeeStatusBanner() {
  return (
    <Card>
      <CardContent className="flex items-center justify-between p-4">
        <span className="text-sm font-medium">Shopee Affiliate Open API</span>
        <Badge variant="secondary">Sẵn sàng cấu hình</Badge>
      </CardContent>
    </Card>
  );
}
