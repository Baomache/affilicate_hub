import { QrCode } from "lucide-react";
import { useDashboardLayout } from "@/components/layout/DashboardLayout";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { TransactionTable } from "@/features/billing/components/TransactionTable";
import { WalletSummaryCard } from "@/features/billing/components/WalletSummaryCard";

export function BillingPage() {
  const { user } = useAuth();
  const { openVipModal } = useDashboardLayout();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ví & Nạp tiền VietQR"
        description="Nâng cấp gói VIP hoặc mua thêm điểm qua chuyển khoản VietQR tự động."
        action={
          <Button type="button" onClick={() => openVipModal()}>
            <QrCode className="h-4 w-4" />
            Nạp VIP / Mua điểm
          </Button>
        }
      />
      <WalletSummaryCard
        pointsBalance={user?.points_balance ?? 0}
        isVip={Boolean(user?.is_vip)}
        vipExpiresAt={user?.vip_expires_at ?? null}
      />
      <TransactionTable />
    </div>
  );
}
