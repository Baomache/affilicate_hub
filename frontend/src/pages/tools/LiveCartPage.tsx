import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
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
import {
  type LiveCartItem,
  type LiveSession,
  liveVideoApi,
} from "@/features/tools/liveVideoApi";
import { cn } from "@/lib/utils";

interface ItemDraft {
  product_name: string;
  sale_price_note: string;
  gift_note: string;
}

export function LiveCartPage() {
  const { isAuthenticated } = useAuth();

  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Create session form
  const [newTitle, setNewTitle] = useState("");
  const [newPlatform, setNewPlatform] = useState<"shopee" | "tiktok">("shopee");
  const [newNotes, setNewNotes] = useState("");
  const [creatingSession, setCreatingSession] = useState(false);

  // Bulk URL paste form
  const [bulkUrlsText, setBulkUrlsText] = useState("");
  const [defaultSaleNote, setDefaultSaleNote] = useState("");
  const [defaultGiftNote, setDefaultGiftNote] = useState("");
  const [addingItems, setAddingItems] = useState(false);

  // Row edit drafts
  const [drafts, setDrafts] = useState<Record<string, ItemDraft>>({});
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);

  const syncDraftsFromSessions = useCallback((loaded: LiveSession[]) => {
    const nextDrafts: Record<string, ItemDraft> = {};
    for (const session of loaded) {
      for (const item of session.items) {
        nextDrafts[item.id] = {
          product_name: item.product_name,
          sale_price_note: item.sale_price_note ?? "",
          gift_note: item.gift_note ?? "",
        };
      }
    }
    setDrafts(nextDrafts);
  }, []);

  const fetchSessions = useCallback(async () => {
    if (!isAuthenticated) {
      setSessions([]);
      setSelectedSessionId(null);
      return;
    }
    setLoadingSessions(true);
    setError(null);
    try {
      const data = await liveVideoApi.listSessions();
      setSessions(data);
      syncDraftsFromSessions(data);
      setSelectedSessionId((prev) => {
        if (prev && data.some((s) => s.id === prev)) return prev;
        return data.find((s) => s.is_active)?.id ?? data[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách phiên Live");
    } finally {
      setLoadingSessions(false);
    }
  }, [isAuthenticated, syncDraftsFromSessions]);

  useEffect(() => {
    void fetchSessions();
  }, [fetchSessions]);

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  );

  const sortedItems = useMemo(() => {
    if (!selectedSession) return [];
    return [...selectedSession.items].sort((a, b) => a.sort_order - b.sort_order);
  }, [selectedSession]);

  const allAffiliateLinksText = useMemo(
    () => sortedItems.map((item) => item.affiliate_url || item.product_url).join("\n"),
    [sortedItems],
  );

  const fullPinSummaryText = useMemo(
    () =>
      sortedItems
        .map((item, idx) => {
          const parts = [`#${idx + 1} ${item.product_name}`];
          if (item.sale_price_note) parts.push(`Giá: ${item.sale_price_note}`);
          if (item.gift_note) parts.push(`Quà: ${item.gift_note}`);
          parts.push(item.affiliate_url || item.product_url);
          return parts.join(" | ");
        })
        .join("\n"),
    [sortedItems],
  );

  const handleCreateSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !isAuthenticated) return;
    setCreatingSession(true);
    setError(null);
    setStatusMessage(null);
    try {
      const created = await liveVideoApi.createSession({
        title: newTitle.trim(),
        platform: newPlatform,
        notes: newNotes.trim() || null,
        is_active: true,
      });
      setNewTitle("");
      setNewNotes("");
      setSelectedSessionId(created.id);
      await fetchSessions();
      setStatusMessage(`Đã tạo và kích hoạt phiên Live "${created.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tạo phiên Live");
    } finally {
      setCreatingSession(false);
    }
  };

  const handleSetActiveSession = async (session: LiveSession) => {
    setError(null);
    try {
      await liveVideoApi.updateSession(session.id, { is_active: true });
      setSelectedSessionId(session.id);
      await fetchSessions();
      setStatusMessage(
        `Đã đặt "${session.title}" làm phiên Live đang mở (Extension sẽ đẩy sản phẩm vào phiên này).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể kích hoạt phiên Live");
    }
  };

  const handleDeleteSession = async (session: LiveSession) => {
    setError(null);
    try {
      await liveVideoApi.deleteSession(session.id);
      if (selectedSessionId === session.id) {
        setSelectedSessionId(null);
      }
      await fetchSessions();
      setStatusMessage(`Đã xóa phiên Live "${session.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xóa phiên Live");
    }
  };

  const handleBulkAddUrls = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      setError("Vui lòng đăng nhập để lưu giỏ hàng LiveTag.");
      return;
    }

    const parsedUrls = bulkUrlsText
      .split(/[\r\n\s]+/)
      .map((line) => line.trim())
      .filter((line) => /^https?:\/\//i.test(line));

    if (parsedUrls.length === 0) {
      setError("Vui lòng dán ít nhất 1 đường link hợp lệ (bắt đầu bằng http:// hoặc https://).");
      return;
    }

    setAddingItems(true);
    setError(null);
    setStatusMessage(null);
    try {
      const added = await liveVideoApi.addItems({
        session_id: selectedSessionId,
        urls: parsedUrls,
        default_sale_price_note: defaultSaleNote.trim() || null,
        default_gift_note: defaultGiftNote.trim() || null,
      });
      setBulkUrlsText("");
      await fetchSessions();
      setStatusMessage(`Đã thêm ${added.length} sản phẩm vào giỏ LiveTag.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể thêm sản phẩm vào giỏ Live");
    } finally {
      setAddingItems(false);
    }
  };

  const updateDraftField = (itemId: string, field: keyof ItemDraft, value: string) => {
    setDrafts((prev) => ({
      ...prev,
      [itemId]: {
        product_name: prev[itemId]?.product_name ?? "",
        sale_price_note: prev[itemId]?.sale_price_note ?? "",
        gift_note: prev[itemId]?.gift_note ?? "",
        [field]: value,
      },
    }));
  };

  const handleSaveItem = async (item: LiveCartItem) => {
    const draft = drafts[item.id];
    if (!draft) return;
    setSavingItemId(item.id);
    setError(null);
    try {
      await liveVideoApi.updateItem(item.id, {
        product_name: draft.product_name.trim() || item.product_name,
        sale_price_note: draft.sale_price_note.trim() || null,
        gift_note: draft.gift_note.trim() || null,
      });
      await fetchSessions();
      setStatusMessage(`Đã lưu ghi chú cho "${draft.product_name.trim() || item.product_name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể cập nhật sản phẩm");
    } finally {
      setSavingItemId(null);
    }
  };

  const handleMoveItem = async (index: number, direction: -1 | 1) => {
    if (!selectedSession) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= sortedItems.length) return;

    const reordered = [...sortedItems];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    setReordering(true);
    setError(null);
    try {
      await liveVideoApi.reorderItems(
        selectedSession.id,
        reordered.map((item) => item.id),
      );
      await fetchSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể sắp xếp lại thứ tự ghim");
    } finally {
      setReordering(false);
    }
  };

  const handleDeleteItem = async (item: LiveCartItem) => {
    setError(null);
    try {
      await liveVideoApi.deleteItem(item.id);
      await fetchSessions();
      setStatusMessage(`Đã xóa "${item.product_name}" khỏi giỏ LiveTag.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xóa sản phẩm");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Quản lý Giỏ hàng LiveTag"
        description="Lưu danh sách sản phẩm Shopee theo từng phiên Live, sắp xếp thứ tự ghim, ghi chú giá sale/quà tặng và đồng bộ trực tiếp từ Chrome Extension."
        action={
          <Button variant="outline" size="sm" onClick={() => void fetchSessions()} disabled={loadingSessions}>
            <RefreshCw className={cn("h-3.5 w-3.5", loadingSessions && "animate-spin")} />
            Làm mới
          </Button>
        }
      />

      {!isAuthenticated ? (
        <Card className="border-orange-200 bg-orange-50/50">
          <CardContent className="flex flex-col items-start justify-between gap-3 p-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-semibold text-foreground">
                Đăng nhập để lưu trữ giỏ hàng LiveTag của riêng bạn
              </p>
              <p className="text-xs text-muted-foreground">
                Mọi phiên Live và link sản phẩm được đồng bộ an toàn theo tài khoản của bạn.
              </p>
            </div>
            <Button asChild size="sm">
              <Link to="/login">Đăng nhập ngay</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {statusMessage ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{statusMessage}</span>
        </div>
      ) : null}

      {/* Top Grid: Create session + Active session list */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="h-4 w-4 text-primary" />
              Tạo phiên Live mới
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateSession} className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Tên phiên Live</label>
                <Input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="VD: Mega Live 12.12 Săn Deal Mỹ Phẩm"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">Nền tảng</label>
                  <div className="flex gap-2">
                    {(["shopee", "tiktok"] as const).map((plat) => (
                      <button
                        key={plat}
                        type="button"
                        onClick={() => setNewPlatform(plat)}
                        className={cn(
                          "flex-1 rounded-md border px-3 py-2 text-xs font-medium transition-colors",
                          newPlatform === plat
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {plat === "shopee" ? "Shopee Live" : "TikTok Live"}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">Ghi chú khung giờ</label>
                  <Input
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                    placeholder="VD: 20h00 - Freeship 0đ"
                  />
                </div>
              </div>

              <Button type="submit" disabled={creatingSession || !isAuthenticated} className="w-full">
                {creatingSession ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang tạo phiên...
                  </>
                ) : (
                  <>
                    <Radio className="h-4 w-4" />
                    Tạo &amp; kích hoạt phiên Live
                  </>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">Danh sách phiên Live ({sessions.length})</CardTitle>
              <span className="text-xs text-muted-foreground">
                Phiên &ldquo;Đang mở&rdquo; nhận sản phẩm từ Chrome Extension
              </span>
            </div>
          </CardHeader>
          <CardContent>
            {sessions.length === 0 ? (
              <EmptyState
                icon={Radio}
                title="Chưa có phiên Live nào"
                description="Tạo phiên Live bên cạnh hoặc dán nhanh link Shopee ở khung bên dưới để tự động khởi tạo phiên đầu tiên."
              />
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {sessions.map((session) => {
                  const isSelected = session.id === selectedSessionId;
                  return (
                    <div
                      key={session.id}
                      onClick={() => setSelectedSessionId(session.id)}
                      className={cn(
                        "cursor-pointer rounded-xl border p-3.5 transition-all",
                        isSelected
                          ? "border-primary bg-orange-50/40 shadow-xs"
                          : "border-border bg-card hover:border-orange-200",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {session.title}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {session.notes || "Chưa có ghi chú khung giờ"}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteSession(session);
                          }}
                          className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          title="Xóa phiên Live"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline" className="text-[11px] uppercase">
                            {session.platform}
                          </Badge>
                          <Badge variant="secondary" className="text-[11px]">
                            {session.items.length} SP
                          </Badge>
                        </div>

                        {session.is_active ? (
                          <Badge className="bg-emerald-600 text-[11px] text-white">Đang mở</Badge>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[11px] text-primary hover:bg-orange-100/70"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleSetActiveSession(session);
                            }}
                          >
                            Đặt đang mở
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bulk URL paste card */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
            <span className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              Dán nhanh nhiều link sản phẩm vào giỏ LiveTag
            </span>
            {selectedSession ? (
              <Badge variant="outline" className="border-orange-200 bg-orange-50 text-orange-700">
                Đang chọn: {selectedSession.title}
              </Badge>
            ) : null}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleBulkAddUrls} className="space-y-3">
            <div className="relative">
              <textarea
                value={bulkUrlsText}
                onChange={(e) => setBulkUrlsText(e.target.value)}
                rows={4}
                placeholder={
                  "Dán mỗi dòng 1 link Shopee (hỗ trợ cả s.shopee.vn, shopee.vn/product/...)...\nhttps://shopee.vn/product/123456/987654321\nhttps://s.shopee.vn/abcXYZ"
                }
                className="w-full rounded-md border border-input bg-background px-3 py-2 pr-8 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {bulkUrlsText ? (
                <button
                  type="button"
                  onClick={() => setBulkUrlsText("")}
                  className="absolute right-2 top-2 rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  aria-label="Xóa danh sách link"
                  title="Xóa nhanh"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                value={defaultSaleNote}
                onChange={(e) => setDefaultSaleNote(e.target.value)}
                placeholder="Ghi chú giá sale mặc định (VD: 99k giờ vàng)"
              />
              <Input
                value={defaultGiftNote}
                onChange={(e) => setDefaultGiftNote(e.target.value)}
                placeholder="Quà tặng kèm mặc định (VD: Tặng 2 mặt nạ)"
              />
              <Button type="submit" disabled={addingItems || !isAuthenticated}>
                {addingItems ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang thêm...
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    Thêm hàng loạt vào giỏ Live
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* LiveTag Cart Table */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                Giỏ hàng gắn thẻ ({sortedItems.length} sản phẩm)
              </CardTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Sắp xếp thứ tự ghim bằng mũi tên, chỉnh sửa nhanh giá sale &amp; quà tặng rồi bấm lưu từng dòng.
              </p>
            </div>
            {sortedItems.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <CopyButton text={allAffiliateLinksText} label="Copy toàn bộ Link" />
                <CopyButton text={fullPinSummaryText} label="Copy Link + Ghi chú" />
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {sortedItems.length === 0 ? (
            <EmptyState
              icon={Radio}
              title="Giỏ LiveTag chưa có sản phẩm"
              description="Dán link Shopee ở khung phía trên hoặc bật Chrome Extension AffiliateHub trong phiên Shopee Live để đẩy sản phẩm trực tiếp về đây."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[88px]">Thứ tự</TableHead>
                    <TableHead className="min-w-[240px]">Sản phẩm &amp; Link</TableHead>
                    <TableHead className="min-w-[160px]">Giá Sale dự kiến</TableHead>
                    <TableHead className="min-w-[160px]">Quà tặng / Ghi chú</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedItems.map((item, idx) => {
                    const draft = drafts[item.id] ?? {
                      product_name: item.product_name,
                      sale_price_note: item.sale_price_note ?? "",
                      gift_note: item.gift_note ?? "",
                    };
                    const isSaving = savingItemId === item.id;
                    return (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Badge variant="outline" className="font-mono text-xs">
                              #{idx + 1}
                            </Badge>
                            <div className="flex flex-col">
                              <button
                                type="button"
                                disabled={idx === 0 || reordering}
                                onClick={() => void handleMoveItem(idx, -1)}
                                className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30"
                                title="Đưa lên trên"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === sortedItems.length - 1 || reordering}
                                onClick={() => void handleMoveItem(idx, 1)}
                                className="rounded p-0.5 text-muted-foreground hover:bg-muted disabled:opacity-30"
                                title="Đưa xuống dưới"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="space-y-1.5">
                          <Input
                            value={draft.product_name}
                            onChange={(e) =>
                              updateDraftField(item.id, "product_name", e.target.value)
                            }
                            className="h-8 text-xs font-medium"
                          />
                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                            <span className="max-w-[230px] truncate font-mono">
                              {item.affiliate_url || item.product_url}
                            </span>
                            <a
                              href={item.affiliate_url || item.product_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex shrink-0 items-center text-primary hover:underline"
                              title="Mở link sản phẩm"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Input
                            value={draft.sale_price_note}
                            onChange={(e) =>
                              updateDraftField(item.id, "sale_price_note", e.target.value)
                            }
                            placeholder="VD: 129k Freeship"
                            className="h-8 text-xs"
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            value={draft.gift_note}
                            onChange={(e) => updateDraftField(item.id, "gift_note", e.target.value)}
                            placeholder="VD: Tặng sample"
                            className="h-8 text-xs"
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isSaving}
                              onClick={() => void handleSaveItem(item)}
                              title="Lưu ghi chú"
                            >
                              {isSaving ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Save className="h-3.5 w-3.5" />
                              )}
                              Lưu
                            </Button>
                            <CopyButton
                              text={item.affiliate_url || item.product_url}
                              label="Copy"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="text-muted-foreground hover:text-destructive"
                              onClick={() => void handleDeleteItem(item)}
                              title="Xóa sản phẩm"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
