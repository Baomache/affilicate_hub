import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Crown,
  Loader2,
  LogIn,
  QrCode,
  Sparkles,
} from "lucide-react";
import * as React from "react";
import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { paymentApi } from "@/features/billing/api";
import type {
  PackageType,
  PaymentOrder,
  TransactionStatus,
} from "@/features/billing/types";
import { cn, formatCurrencyVND } from "@/lib/utils";

interface UpgradeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lockedToolName?: string | null;
}

interface PackageOption {
  type: PackageType;
  title: string;
  subtitle: string;
  priceVnd: number;
  badge?: string;
  highlight?: boolean;
  icon: "vip" | "points";
}

const PACKAGE_OPTIONS: PackageOption[] = [
  {
    type: "VIP_1M",
    title: "VIP 1 Tháng",
    subtitle: "30 ngày mở khóa toàn bộ công cụ VIP",
    priceVnd: 29_000,
    badge: "Phổ biến",
    highlight: true,
    icon: "vip",
  },
  {
    type: "VIP_1Y",
    title: "VIP 1 Năm",
    subtitle: "365 ngày VIP — Tiết kiệm 19.000đ",
    priceVnd: 329_000,
    badge: "Tiết kiệm",
    icon: "vip",
  },
  {
    type: "POINTS_50K",
    title: "50.000 Điểm",
    subtitle: "Cộng ngay 50.000 điểm sử dụng công cụ",
    priceVnd: 50_000,
    icon: "points",
  },
];

const POLL_INTERVAL_MS = 5_000;

export function UpgradeModal({
  open,
  onOpenChange,
  lockedToolName,
}: UpgradeModalProps) {
  const navigate = useNavigate();
  const { isAuthenticated, refreshUser } = useAuth();

  const [selectedPackage, setSelectedPackage] = React.useState<PackageType | null>(null);
  const [order, setOrder] = React.useState<PaymentOrder | null>(null);
  const [orderStatus, setOrderStatus] = React.useState<TransactionStatus>("PENDING");
  const [creating, setCreating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const resetModalState = React.useCallback(() => {
    setSelectedPackage(null);
    setOrder(null);
    setOrderStatus("PENDING");
    setCreating(false);
    setError(null);
    setCopied(false);
  }, []);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetModalState();
    }
    onOpenChange(nextOpen);
  };

  const handleSelectPackage = async (packageType: PackageType) => {
    if (!isAuthenticated) {
      onOpenChange(false);
      navigate("/login");
      return;
    }

    setSelectedPackage(packageType);
    setCreating(true);
    setError(null);

    try {
      const created = await paymentApi.createOrder(packageType);
      setOrder(created);
      setOrderStatus(created.status);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể tạo đơn thanh toán. Vui lòng thử lại."
      );
      setSelectedPackage(null);
    } finally {
      setCreating(false);
    }
  };

  // Poll payment status every 5 seconds while order is PENDING and modal is open
  React.useEffect(() => {
    if (!open || !order || orderStatus !== "PENDING") {
      return;
    }

    let cancelled = false;
    let inFlight = false;

    const checkStatus = async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      try {
        const res = await paymentApi.getStatus(order.payment_code);
        if (cancelled) return;

        if (res.status !== orderStatus) {
          setOrderStatus(res.status);
        }
        if (res.status === "PAID") {
          await refreshUser();
        }
      } catch {
        // Ignore transient polling failures and retry on next tick
      } finally {
        inFlight = false;
      }
    };

    const timerId = window.setInterval(() => {
      void checkStatus();
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timerId);
    };
  }, [open, order, orderStatus, refreshUser]);

  const handleCopyContent = async () => {
    if (!order) return;
    try {
      await navigator.clipboard.writeText(order.transfer_content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Không thể sao chép tự động, vui lòng copy thủ công mã nội dung.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl">
        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600">
            <Crown className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-tight">
              {orderStatus === "PAID"
                ? "Thanh toán thành công"
                : order
                  ? "Quét mã VietQR để thanh toán"
                  : "Nâng cấp VIP & Mua điểm"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {lockedToolName && !order
                ? `Công cụ "${lockedToolName}" yêu cầu gói VIP đang hoạt động.`
                : "Hệ thống tự động kích hoạt trong vài giây sau khi chuyển khoản."}
            </p>
          </div>
        </div>

        {error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        ) : null}

        {/* State 1: Paid Success */}
        {order && orderStatus === "PAID" ? (
          <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <div>
              <h3 className="text-base font-bold text-emerald-950">
                Kích hoạt {order.package_name} thành công!
              </h3>
              <p className="mt-1 text-xs text-emerald-800">
                Đơn hàng <span className="font-semibold">{order.payment_code}</span> đã được
                xác nhận và cập nhật vào tài khoản của bạn.
              </p>
            </div>
            <Button type="button" className="w-full" onClick={() => handleOpenChange(false)}>
              Hoàn tất
            </Button>
          </div>
        ) : order ? (
          /* State 2: VietQR Display & 5s Auto-Polling */
          <div className="space-y-4">
            <div className="grid gap-4 rounded-xl border bg-muted/20 p-4 sm:grid-cols-[200px_1fr]">
              <div className="flex flex-col items-center justify-center rounded-lg border bg-white p-2">
                <img
                  src={order.qr_url}
                  alt={`VietQR ${order.payment_code}`}
                  className="h-44 w-44 object-contain"
                />
              </div>

              <div className="flex flex-col justify-between space-y-3 text-sm">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Gói đã chọn</span>
                    <Badge variant="secondary" className="font-semibold">
                      {order.package_name}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Số tiền</span>
                    <span className="text-base font-bold text-primary">
                      {formatCurrencyVND(order.amount_vnd)}
                    </span>
                  </div>

                  {order.account_number ? (
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Số tài khoản</span>
                      <span className="font-mono text-xs font-semibold">
                        {order.bank_id} · {order.account_number}
                      </span>
                    </div>
                  ) : null}

                  <div className="rounded-lg border bg-card p-2.5">
                    <p className="text-[11px] text-muted-foreground">
                      Nội dung chuyển khoản (bắt buộc đúng):
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <code className="font-mono text-sm font-bold tracking-wider text-foreground">
                        {order.transfer_content}
                      </code>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 px-2.5 text-xs"
                        onClick={() => void handleCopyContent()}
                      >
                        {copied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            Đã copy
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800">
                  {orderStatus === "EXPIRED" ? (
                    <span>Đơn hàng đã hết hạn. Vui lòng tạo lại đơn mới.</span>
                  ) : (
                    <>
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-600" />
                      <span>Đang chờ thanh toán... Tự động kiểm tra mỗi 5 giây</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetModalState}
              >
                <ArrowLeft className="h-4 w-4" />
                Chọn gói khác
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => handleOpenChange(false)}>
                Đóng
              </Button>
            </div>
          </div>
        ) : (
          /* State 3: Package Selection */
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              {PACKAGE_OPTIONS.map((pkg) => {
                const isSelectedLoading = creating && selectedPackage === pkg.type;
                return (
                  <button
                    key={pkg.type}
                    type="button"
                    disabled={creating}
                    onClick={() => void handleSelectPackage(pkg.type)}
                    className={cn(
                      "flex flex-col justify-between rounded-xl border p-4 text-left transition-all hover:border-primary/60 hover:shadow-sm disabled:opacity-60",
                      pkg.highlight && "border-amber-300 bg-amber-50/50"
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        {pkg.icon === "vip" ? (
                          <Crown className="h-4 w-4 text-amber-600" />
                        ) : (
                          <Coins className="h-4 w-4 text-primary" />
                        )}
                        {pkg.badge ? (
                          <Badge
                            variant="outline"
                            className="border-amber-300 bg-amber-500/15 px-1.5 py-0 text-[10px] font-bold text-amber-700"
                          >
                            {pkg.badge}
                          </Badge>
                        ) : null}
                      </div>

                      <h3 className="mt-2.5 text-sm font-bold">{pkg.title}</h3>
                      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                        {pkg.subtitle}
                      </p>
                    </div>

                    <div className="mt-4 border-t pt-3">
                      <p className="text-base font-extrabold text-foreground">
                        {formatCurrencyVND(pkg.priceVnd)}
                      </p>
                      <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                        {isSelectedLoading ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Đang tạo QR...
                          </>
                        ) : (
                          <>
                            <QrCode className="h-3.5 w-3.5" />
                            Thanh toán VietQR
                          </>
                        )}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {!isAuthenticated ? (
              <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-xs">
                <span className="text-muted-foreground">
                  Vui lòng đăng nhập để tạo mã thanh toán riêng cho tài khoản của bạn.
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  onClick={() => {
                    handleOpenChange(false);
                    navigate("/login");
                  }}
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Đăng nhập
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                <span>Hỗ trợ mọi ứng dụng ngân hàng tại Việt Nam qua chuẩn VietQR 24/7.</span>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
