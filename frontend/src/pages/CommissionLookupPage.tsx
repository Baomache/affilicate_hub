import { BadgePercent, Coins, Crown, ExternalLink, Loader2, Lock, Search } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useDashboardLayout } from "@/components/layout/DashboardLayout";
import { CopyButton } from "@/components/shared/CopyButton";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { toolsApi } from "@/features/tools/api";
import type { CommissionLookupResponse } from "@/features/tools/types";
import { ApiError } from "@/lib/api-client";
import { formatCurrencyVND } from "@/lib/utils";

export function CommissionLookupPage() {
  const { user, isAuthenticated } = useAuth();
  const { openVipModal } = useDashboardLayout();

  const [urlInput, setUrlInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CommissionLookupResponse | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      setError("Vui lòng đăng nhập tài khoản VIP để tra cứu hoa hồng Shopee.");
      return;
    }
    if (!user?.is_vip) {
      openVipModal("Tra cứu hoa hồng Shopee");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await toolsApi.lookupCommission(urlInput.trim());
      setResult(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        openVipModal("Tra cứu hoa hồng Shopee");
        return;
      }
      setError(err instanceof Error ? err.message : "Không thể tra cứu hoa hồng sản phẩm");
    } finally {
      setLoading(false);
    }
  };

  const summaryCopyText = result
    ? `${result.product_name} | Giá: ${formatCurrencyVND(result.price_vnd)} | Hoa hồng: ${result.commission_rate_percent}% (~${formatCurrencyVND(result.estimated_commission_vnd)})`
    : "";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Tra cứu hoa hồng Shopee"
        description="Phân tích Shop ID, Item ID và truy vấn tỷ lệ hoa hồng chính xác từ Shopee Affiliate Open API."
      />

      {!user?.is_vip ? (
        <Card className="border-amber-300 bg-amber-50/70">
          <CardContent className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-700">
                <Lock className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-amber-950">
                  Tính năng dành riêng cho thành viên VIP
                </p>
                <p className="text-xs text-amber-900/80">
                  Nâng cấp VIP để tra cứu không giới hạn tỷ lệ hoa hồng &amp; tiền thưởng Shopee.
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              className="shrink-0 bg-amber-600 text-white hover:bg-amber-700"
              onClick={() => openVipModal("Tra cứu hoa hồng Shopee")}
            >
              <Crown className="h-4 w-4" />
              Nâng cấp VIP
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dán link sản phẩm Shopee</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
            <Input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onClear={() => setUrlInput("")}
              clearLabel="Xóa link"
              placeholder="VD: https://shopee.vn/...-i.123456.987654321 hoặc https://s.shopee.vn/..."
              required
            />
            <Button type="submit" disabled={loading} className="shrink-0">
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang tra cứu...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  Tra cứu hoa hồng
                </>
              )}
            </Button>
          </form>

          {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
        </CardContent>
      </Card>

      {result ? (
        <Card>
          <CardContent className="space-y-5 p-6">
            <div className="flex flex-col gap-4 sm:flex-row">
              {result.image_url ? (
                <img
                  src={result.image_url}
                  alt={result.product_name}
                  className="h-28 w-28 shrink-0 rounded-xl border object-cover"
                />
              ) : null}

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {result.shop_name ? <Badge variant="secondary">{result.shop_name}</Badge> : null}
                  <Badge variant="outline" className="font-mono text-xs">
                    shop_id: {result.shop_id} · item_id: {result.item_id}
                  </Badge>
                </div>

                <h3 className="text-lg font-bold leading-snug text-foreground">
                  {result.product_name}
                </h3>

                <div className="flex flex-wrap gap-2 pt-1">
                  <CopyButton text={summaryCopyText} label="Copy thông số" />
                  {result.offer_link || result.product_link ? (
                    <>
                      <CopyButton
                        text={result.offer_link ?? result.product_link ?? ""}
                        label="Copy link SP"
                      />
                      <Button asChild size="sm" variant="outline">
                        <a
                          href={result.offer_link ?? result.product_link ?? "#"}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Xem trên Shopee
                        </a>
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="grid gap-4 border-t pt-4 sm:grid-cols-3">
              <div className="rounded-xl border bg-muted/30 p-4">
                <p className="text-xs text-muted-foreground">Giá bán niêm yết</p>
                <p className="mt-1 text-xl font-bold">{formatCurrencyVND(result.price_vnd)}</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                <p className="flex items-center gap-1 text-xs text-emerald-800">
                  <BadgePercent className="h-3.5 w-3.5" />
                  Tỷ lệ hoa hồng
                </p>
                <p className="mt-1 text-xl font-bold text-emerald-700">
                  {result.commission_rate_percent}%
                </p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                <p className="flex items-center gap-1 text-xs text-amber-800">
                  <Coins className="h-3.5 w-3.5" />
                  Hoa hồng ước tính / đơn
                </p>
                <p className="mt-1 text-xl font-bold text-amber-700">
                  {formatCurrencyVND(result.estimated_commission_vnd)}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
