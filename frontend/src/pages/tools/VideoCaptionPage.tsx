import { Hash, Loader2, Sparkles, Wand2 } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { CopyButton } from "@/components/shared/CopyButton";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { type VideoCaptionResponse, liveVideoApi } from "@/features/tools/liveVideoApi";
import { cn } from "@/lib/utils";

const TONE_OPTIONS = [
  { value: "review", label: "Review chân thật" },
  { value: "deal", label: "Săn deal sốc" },
  { value: "story", label: "Kể chuyện Drama" },
] as const;

export function VideoCaptionPage() {
  const { isAuthenticated } = useAuth();

  const [productName, setProductName] = useState("");
  const [productUrl, setProductUrl] = useState("");
  const [highlights, setHighlights] = useState("");
  const [tone, setTone] = useState<"review" | "deal" | "story">("review");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VideoCaptionResponse | null>(null);

  const hashtagText = useMemo(
    () => (result ? result.hashtags.join(" ") : ""),
    [result],
  );

  const fullPostText = useMemo(
    () => (result ? `${result.caption}\n\n${result.hashtags.join(" ")}` : ""),
    [result],
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!productName.trim() || !highlights.trim()) return;
    if (!isAuthenticated) {
      setError("Vui lòng đăng nhập để sử dụng công cụ Tạo Caption & Hashtag Shopee Video.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await liveVideoApi.generateVideoCaption({
        product_name: productName.trim(),
        product_url: productUrl.trim() || null,
        highlights: highlights.trim(),
        tone,
      });
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tạo caption Shopee Video");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Tạo Caption & Hashtag Shopee Video"
        description="Sinh nhanh 3 mẫu tiêu đề bắt trend, mô tả thu hút giữ chân người xem và bộ hashtag chuẩn đề xuất Shopee Video."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Thông tin sản phẩm gắn giỏ Video</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Tên sản phẩm</label>
                <Input
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  placeholder="VD: Quạt mini cầm tay tích điện 5000mAh"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Link sản phẩm (không bắt buộc)
                </label>
                <Input
                  type="url"
                  value={productUrl}
                  onChange={(e) => setProductUrl(e.target.value)}
                  placeholder="https://shopee.vn/..."
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Điểm nổi bật của sản phẩm (ngăn cách bằng dấu phẩy hoặc xuống dòng)
              </label>
              <textarea
                value={highlights}
                onChange={(e) => setHighlights(e.target.value)}
                rows={3}
                required
                placeholder="VD: Pin trâu dùng cả ngày, Gió mát êm không ồn, Gấp gọn bỏ túi, Bảo hành 12 tháng"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Phong cách nội dung</label>
              <div className="flex flex-wrap gap-2">
                {TONE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setTone(opt.value)}
                    className={cn(
                      "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                      tone === opt.value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:border-orange-200 hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang gợi ý nội dung...
                  </>
                ) : (
                  <>
                    <Wand2 className="h-4 w-4" />
                    Tạo Caption &amp; Hashtag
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
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-primary" />
                3 Mẫu tiêu đề Hook bắt trend
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {result.titles.map((title, idx) => (
                <div
                  key={title}
                  className="flex flex-col justify-between gap-2 rounded-lg border bg-card p-3 sm:flex-row sm:items-center"
                >
                  <div className="flex items-center gap-2.5">
                    <Badge variant="outline" className="shrink-0 font-mono text-xs text-primary">
                      Hook #{idx + 1}
                    </Badge>
                    <p className="text-sm font-medium text-foreground">{title}</p>
                  </div>
                  <CopyButton text={title} label="Copy tiêu đề" />
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">Caption đề xuất Shopee Video</CardTitle>
                <div className="flex items-center gap-2">
                  <CopyButton text={result.caption} label="Copy Caption" />
                  <CopyButton text={fullPostText} label="Copy Caption + Hashtag" />
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <pre className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-4 font-sans text-sm leading-relaxed text-foreground">
                {result.caption}
              </pre>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Hash className="h-4 w-4 text-primary" />
                  Bộ Hashtag chuẩn đề xuất ({result.hashtags.length})
                </CardTitle>
                <CopyButton text={hashtagText} label="Copy tất cả Hashtag" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                {result.hashtags.map((tag) => (
                  <Badge
                    key={tag}
                    variant="secondary"
                    className="border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-800"
                  >
                    {tag}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
