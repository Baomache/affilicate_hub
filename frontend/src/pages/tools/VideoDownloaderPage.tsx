import {
  AlertTriangle,
  Coins,
  Download,
  ExternalLink,
  Film,
  Loader2,
  Sparkles,
} from "lucide-react";
import { type FormEvent, useState } from "react";
import { useDashboardLayout } from "@/components/layout/DashboardLayout";
import { CopyButton } from "@/components/shared/CopyButton";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { type VideoExtractResponse, liveVideoApi } from "@/features/tools/liveVideoApi";
import { API_BASE_URL, ApiError } from "@/lib/api-client";

const PLATFORM_LABELS: Record<VideoExtractResponse["platform"], string> = {
  tiktok: "TikTok Không Logo",
  shopee_video: "Shopee Video",
  other: "Video Link",
};

export function VideoDownloaderPage() {
  const { user, isAuthenticated, refreshUser } = useAuth();
  const { openVipModal } = useDashboardLayout();

  const [urlInput, setUrlInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VideoExtractResponse | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    if (!isAuthenticated) {
      setError("Vui lòng đăng nhập để sử dụng công cụ Tải Video không logo.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await liveVideoApi.extractVideo(urlInput.trim());
      setResult(data);
      await refreshUser();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        openVipModal("Tải Video Shopee / TikTok Không Logo");
      }
      setError(err instanceof Error ? err.message : "Không thể trích xuất link tải video");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Tải Video Shopee / TikTok Không Logo"
        description="Bóc tách metadata và liên kết MP4 không dính watermark từ TikTok hoặc Shopee Video để re-up và edit nhanh hơn."
        action={
          user ? (
            <Badge
              variant="outline"
              className="gap-1.5 border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-800"
            >
              <Coins className="h-3.5 w-3.5 text-primary" />
              {user.is_vip
                ? "VIP: Miễn phí lượt tải"
                : `Số dư: ${user.points_balance.toLocaleString("vi-VN")} điểm (10 điểm/lần)`}
            </Badge>
          ) : null
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dán link TikTok hoặc Shopee Video</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
            <Input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onClear={() => setUrlInput("")}
              clearLabel="Xóa link"
              placeholder="VD: https://vt.tiktok.com/... hoặc https://sv.shopee.vn/..."
              required
            />
            <Button type="submit" disabled={loading} className="shrink-0">
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang bóc tách...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Lấy Video MP4
                </>
              )}
            </Button>
          </form>

          {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
        </CardContent>
      </Card>

      {result ? (
        <Card className="border-orange-200 bg-orange-50/20">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Film className="h-4 w-4 text-primary" />
                Kết quả trích xuất video
              </CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  className={
                    result.is_watermark_free
                      ? "bg-emerald-600 text-white"
                      : "bg-amber-500 text-white"
                  }
                >
                  {result.is_watermark_free ? "Không Logo (Sạch)" : "Fallback / Link gốc"}
                </Badge>
                <Badge variant="outline" className="border-orange-300 bg-orange-50 text-orange-800">
                  {PLATFORM_LABELS[result.platform]}
                </Badge>
                <Badge variant="secondary">
                  {result.points_spent === 0
                    ? "VIP Free (0 điểm)"
                    : `Đã trừ ${result.points_spent} điểm`}
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {result.is_fallback && result.notice ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>{result.notice}</span>
              </div>
            ) : null}

            <div className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:flex-row sm:items-center">
              {result.thumbnail_url ? (
                <img
                  src={result.thumbnail_url}
                  alt={result.title}
                  className="h-32 w-24 shrink-0 rounded-lg border object-cover"
                />
              ) : (
                <div className="flex h-32 w-24 shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                  <Film className="h-8 w-8" />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm font-semibold text-foreground">{result.title}</p>
                <p className="break-all font-mono text-xs text-muted-foreground">
                  {result.download_url}
                </p>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button asChild size="sm">
                    <a
                      href={
                        result.proxy_download_url
                          ? `${API_BASE_URL}${result.proxy_download_url}`
                          : result.download_url
                      }
                      target="_blank"
                      rel="noreferrer"
                      download
                    >
                      <Download className="h-4 w-4" />
                      Tải Video MP4
                    </a>
                  </Button>
                  <CopyButton text={result.download_url} label="Copy link tải" />
                  <Button asChild size="sm" variant="outline">
                    <a href={result.resolved_url} target="_blank" rel="noreferrer">
                      <ExternalLink className="h-3.5 w-3.5" />
                      Mở link gốc
                    </a>
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
