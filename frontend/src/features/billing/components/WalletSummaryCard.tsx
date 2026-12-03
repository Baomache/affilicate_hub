import { Coins, Crown } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface WalletSummaryCardProps {
  pointsBalance?: number;
  isVip?: boolean;
  vipExpiresAt?: string | null;
}

export function WalletSummaryCard({
  pointsBalance = 0,
  isVip = false,
  vipExpiresAt = null,
}: WalletSummaryCardProps) {
  const formattedPoints = new Intl.NumberFormat("vi-VN").format(pointsBalance);
  const expiryText = vipExpiresAt
    ? new Date(vipExpiresAt).toLocaleDateString("vi-VN")
    : null;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">Số dư điểm</CardTitle>
          <Coins className="h-4 w-4 text-amber-500" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{formattedPoints} điểm</div>
          <p className="mt-1 text-xs text-muted-foreground">
            Dùng cho các công cụ tự động hóa AffiliateHub
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">Gói tài khoản</CardTitle>
          <Crown className="h-4 w-4 text-amber-600" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{isVip ? "VIP Creator" : "Free"}</div>
          <p className="mt-1 text-xs text-muted-foreground">
            {isVip && expiryText ? `Hiệu lực đến ${expiryText}` : "Nâng cấp VIP để mở khóa toàn bộ tool"}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
