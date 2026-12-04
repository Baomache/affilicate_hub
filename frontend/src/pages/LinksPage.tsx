import { ExternalLink, Link2, Loader2, MousePointerClick, RefreshCw } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CopyButton } from "@/components/shared/CopyButton";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { toolsApi } from "@/features/tools/api";
import type { ShortLinkItem } from "@/features/tools/types";

export function LinksPage() {
  const [searchParams] = useSearchParams();
  const { isAuthenticated } = useAuth();

  const [originalUrl, setOriginalUrl] = useState(() => searchParams.get("url") ?? "");
  const [subId, setSubId] = useState("");
  const [customSlug, setCustomSlug] = useState("");

  const [creating, setCreating] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestCreated, setLatestCreated] = useState<ShortLinkItem | null>(null);
  const [links, setLinks] = useState<ShortLinkItem[]>([]);

  const fetchLinks = useCallback(async () => {
    if (!isAuthenticated) {
      setLinks([]);
      return;
    }
    setLoadingList(true);
    try {
      const items = await toolsApi.listShortLinks();
      setLinks(items);
    } catch {
      // Ignore silent list errors on initial mount
    } finally {
      setLoadingList(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void fetchLinks();
  }, [fetchLinks]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      setError("Vui lòng đăng nhập để tạo và lưu trữ Short-Link.");
      return;
    }

    setCreating(true);
    setError(null);
    try {
      const created = await toolsApi.createShortLink({
        original_url: originalUrl.trim(),
        sub_id: subId.trim() || undefined,
        custom_slug: customSlug.trim() || undefined,
      });
      setLatestCreated(created);
      setLinks((prev) => [created, ...prev]);
      setOriginalUrl("");
      setSubId("");
      setCustomSlug("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tạo Short-Link");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Tạo link rút gọn & Theo dõi Click"
        description="Rút gọn link Affiliate kèm SubID, cache Redis tốc độ cao (302 Redirect) và thống kê lượt click."
      />

      {/* ShortLink Creation Form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Tạo Short-Link mới</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="grid gap-3 md:grid-cols-12">
            <Input
              type="url"
              containerClassName="md:col-span-5"
              value={originalUrl}
              onChange={(e) => setOriginalUrl(e.target.value)}
              onClear={() => setOriginalUrl("")}
              clearLabel="Xóa link"
              placeholder="Dán link đích (VD: https://shopee.vn/...)"
              required
            />
            <Input
              type="text"
              className="md:col-span-3"
              value={subId}
              onChange={(e) => setSubId(e.target.value)}
              placeholder="SubID (tùy chọn, vd: live_20h)"
            />
            <Input
              type="text"
              className="md:col-span-2"
              value={customSlug}
              onChange={(e) => setCustomSlug(e.target.value)}
              placeholder="Slug (tự sinh 6 ký tự)"
            />
            <Button type="submit" disabled={creating} className="md:col-span-2">
              {creating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang tạo...
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4" />
                  Rút gọn
                </>
              )}
            </Button>
          </form>

          {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}

          {latestCreated ? (
            <div className="mt-4 flex flex-col justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <p className="text-xs font-medium text-emerald-800">Tạo Short-Link thành công:</p>
                <p className="truncate font-mono text-sm font-bold text-foreground">
                  {latestCreated.short_url}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <CopyButton text={latestCreated.short_url} label="Copy Short-Link" />
                <Button asChild size="sm" variant="outline">
                  <a href={latestCreated.short_url} target="_blank" rel="noreferrer">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Mở thử
                  </a>
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* History Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Lịch sử Short-Link đã tạo</CardTitle>
            <p className="text-xs text-muted-foreground">
              Theo dõi hiệu suất click trên từng liên kết rút gọn của bạn.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loadingList || !isAuthenticated}
            onClick={() => void fetchLinks()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`} />
            Làm mới
          </Button>
        </CardHeader>
        <CardContent>
          {links.length === 0 ? (
            <EmptyState
              icon={Link2}
              title="Chưa có Short-Link nào"
              description="Nhập đường dẫn ở biểu mẫu phía trên để tạo link rút gọn đầu tiên của bạn."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Short-Link</TableHead>
                  <TableHead>URL gốc</TableHead>
                  <TableHead>SubID</TableHead>
                  <TableHead className="text-right">Lượt click</TableHead>
                  <TableHead className="text-right">Ngày tạo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {links.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <a
                          href={item.short_url}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono text-xs font-semibold text-primary hover:underline"
                        >
                          /s/{item.slug}
                        </a>
                        <CopyButton text={item.short_url} label="Copy" />
                      </div>
                    </TableCell>
                    <TableCell className="max-w-xs truncate text-xs text-muted-foreground" title={item.original_url}>
                      {item.original_url}
                    </TableCell>
                    <TableCell>
                      {item.sub_id ? (
                        <Badge variant="secondary" className="text-xs">
                          {item.sub_id}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <MousePointerClick className="h-3.5 w-3.5 text-primary" />
                        {new Intl.NumberFormat("vi-VN").format(item.clicks_count)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">
                      {new Date(item.created_at).toLocaleDateString("vi-VN")}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
