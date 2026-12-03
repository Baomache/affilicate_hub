import { Crown, Loader2, Lock, MessageSquareQuote, Sparkles } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useDashboardLayout } from "@/components/layout/DashboardLayout";
import { CopyButton } from "@/components/shared/CopyButton";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { type LiveScriptResponse, liveVideoApi } from "@/features/tools/liveVideoApi";
import { ApiError } from "@/lib/api-client";
import { formatCurrencyVND } from "@/lib/utils";

export function LiveScriptPage() {
  const { user, isAuthenticated } = useAuth();
  const { openVipModal } = useDashboardLayout();

  const [productName, setProductName] = useState("");
  const [originalPrice, setOriginalPrice] = useState("399000");
  const [salePrice, setSalePrice] = useState("199000");
  const [voucherCount, setVoucherCount] = useState("30");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LiveScriptResponse | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      setError("Vui lòng đăng nhập tài khoản VIP để tạo kịch bản Livestream.");
      return;
    }
    if (!user?.is_vip) {
      openVipModal("Tạo Kịch bản & Thông báo Ghim Live");
      return;
    }

    const origNum = Number(originalPrice);
    const saleNum = Number(salePrice);
    const voucherNum = Number(voucherCount);
    if (!origNum || !saleNum || !voucherNum || saleNum <= 0 || origNum <= 0) {
      setError("Vui lòng nhập giá gốc, giá sale và số lượng voucher hợp lệ.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await liveVideoApi.generateLiveScript({
        product_name: productName.trim(),
        original_price_vnd: origNum,
        sale_price_vnd: saleNum,
        voucher_count: voucherNum,
      });
      setResult(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        openVipModal("Tạo Kịch bản & Thông báo Ghim Live");
        return;
      }
      setError(err instanceof Error ? err.message : "Không thể tạo kịch bản Live");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Tạo Kịch bản & Thông báo Ghim Live"
        description="Sinh kịch bản chốt đơn 30 giây theo cấu trúc Hook → Giá trị → Khan hiếm kèm câu ghim bình luận giữ mắt xem Livestream."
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
                  Nâng cấp VIP để tạo không giới hạn kịch bản chốt đơn 30s &amp; bộ câu ghim Livestream.
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              className="shrink-0 bg-amber-600 text-white hover:bg-amber-700"
              onClick={() => openVipModal("Tạo Kịch bản & Thông báo Ghim Live")}
            >
              <Crown className="h-4 w-4" />
              Nâng cấp VIP
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Thông tin sản phẩm sắp lên Deal</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Tên sản phẩm</label>
              <Input
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="VD: Son Kem Lì Black Rouge Air Fit Velvet Tint"
                required
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Giá gốc (VNĐ)</label>
                <Input
                  type="number"
                  min={1000}
                  value={originalPrice}
                  onChange={(e) => setOriginalPrice(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Giá Sale trên Live (VNĐ)</label>
                <Input
                  type="number"
                  min={1000}
                  value={salePrice}
                  onChange={(e) => setSalePrice(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Số lượng Voucher</label>
                <Input
                  type="number"
                  min={1}
                  value={voucherCount}
                  onChange={(e) => setVoucherCount(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang tạo kịch bản...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Tạo Kịch bản &amp; Câu Ghim
                  </>
                )}
              </Button>
            </div>
          </form>

          {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
        </CardContent>
      </Card>

      {result ? (
        <div className="space-y-5">
          <Card className="border-orange-200 bg-orange-50/30">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  Kịch bản nói 30 giây — {result.product_name}
                </CardTitle>
                <div className="flex items-center gap-2">
                  <Badge className="bg-primary text-white">
                    Giảm {result.discount_percent}%
                  </Badge>
                  <Badge variant="outline" className="border-emerald-300 text-emerald-700">
                    Tiết kiệm {formatCurrencyVND(result.savings_vnd)}
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3">
                {result.segments.map((seg) => (
                  <div
                    key={seg.timeframe}
                    className="rounded-lg border border-orange-200/70 bg-card p-3.5"
                  >
                    <div className="mb-1.5 flex items-center gap-2">
                      <Badge variant="secondary" className="font-mono text-xs text-primary">
                        {seg.timeframe}
                      </Badge>
                      <span className="text-xs font-semibold text-foreground">{seg.stage}</span>
                    </div>
                    <p className="text-sm leading-relaxed text-foreground">{seg.lines}</p>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between rounded-lg border bg-card px-4 py-3">
                <span className="text-xs text-muted-foreground">
                  Copy toàn bộ lời thoại 30 giây để đọc khi lên Live
                </span>
                <CopyButton text={result.full_script} label="Copy toàn bộ kịch bản" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageSquareQuote className="h-4 w-4 text-primary" />
                Mẫu Thông báo Ghim Bình luận (Pin Comment)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {result.pinned_comments.map((comment, idx) => (
                <div
                  key={comment}
                  className="flex flex-col justify-between gap-2 rounded-lg border bg-muted/20 p-3 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold uppercase text-primary">
                      Mẫu ghim #{idx + 1}
                    </span>
                    <p className="text-sm font-medium text-foreground">{comment}</p>
                  </div>
                  <CopyButton text={comment} label="Copy câu ghim" />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
