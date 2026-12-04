import { ExternalLink, Link2, Loader2, Sparkles } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { CopyButton } from "@/components/shared/CopyButton";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { toolsApi } from "@/features/tools/api";
import type { CleanLinkResponse } from "@/features/tools/types";

export function CleanLinkPage() {
  const { isAuthenticated } = useAuth();
  const [urlInput, setUrlInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CleanLinkResponse | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    if (!isAuthenticated) {
      setError("Vui lòng đăng nhập để sử dụng công cụ Lấy link gốc.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await toolsApi.cleanLink(urlInput.trim());
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tách link gốc");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Lấy link gốc sạch"
        description="Giải mã link rút gọn Shopee, TikTok, Lazada (shope.ee, s.shopee.vn, vt.tiktok.com) và gỡ bỏ toàn bộ tham số tracking."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Nhập liên kết cần làm sạch</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
            <Input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onClear={() => setUrlInput("")}
              clearLabel="Xóa link"
              placeholder="VD: https://s.shopee.vn/... hoặc https://vt.tiktok.com/..."
              required
            />
            <Button type="submit" disabled={loading} className="shrink-0">
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang giải mã...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Lấy link gốc
                </>
              )}
            </Button>
          </form>

          {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
        </CardContent>
      </Card>

      {result ? (
        <Card className="border-emerald-200 bg-emerald-50/30">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base text-emerald-950">Link gốc sạch</CardTitle>
              <Badge variant="secondary" className="text-xs">
                Đã gỡ {result.removed_params.length} tham số tracking
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-2 rounded-lg border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="break-all font-mono text-sm font-medium text-foreground">
                {result.clean_url}
              </p>
              <div className="flex shrink-0 items-center gap-2">
                <CopyButton text={result.clean_url} label="Copy link sạch" />
                <Button asChild size="sm" variant="outline">
                  <a href={result.clean_url} target="_blank" rel="noreferrer">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Mở
                  </a>
                </Button>
              </div>
            </div>

            {result.removed_params.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">
                  Tham số tracking đã xóa:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {result.removed_params.map((param, idx) => (
                    <Badge key={`${param}-${idx}`} variant="outline" className="font-mono text-[11px]">
                      {param}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="flex justify-end border-t pt-3">
              <Button asChild size="sm" variant="secondary">
                <Link to={`/links?url=${encodeURIComponent(result.clean_url)}`}>
                  <Link2 className="h-3.5 w-3.5" />
                  Tạo link rút gọn từ URL này
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
