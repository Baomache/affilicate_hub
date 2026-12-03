import { PageHeader } from "@/components/shared/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function SettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Cài đặt" description="Cấu hình tài khoản và khóa Shopee Affiliate API." />
      <Card>
        <CardHeader>
          <CardTitle>Tích hợp Shopee Affiliate</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Cấu hình AppID và Secret để tự động đồng bộ đơn hàng và chuyển đổi link.
        </CardContent>
      </Card>
    </div>
  );
}
