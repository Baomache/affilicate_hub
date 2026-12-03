import { Search, Sparkles, X } from "lucide-react";
import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useDashboardLayout } from "@/components/layout/DashboardLayout";
import { EmptyState } from "@/components/shared/EmptyState";
import { ToolCard } from "@/components/shared/ToolCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  TOOL_CATEGORIES,
  TOOLS_CONFIG,
  type ToolCategory,
  type ToolItem,
} from "@/config/toolsConfig";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { cn } from "@/lib/utils";

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

export function HomePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { openVipModal } = useDashboardLayout();

  const rawCategory = searchParams.get("category") ?? "Tất cả";
  const selectedCategory: ToolCategory = TOOL_CATEGORIES.includes(rawCategory as ToolCategory)
    ? (rawCategory as ToolCategory)
    : "Tất cả";
  const searchQuery = searchParams.get("q") ?? "";

  const updateFilter = (nextCategory: ToolCategory, nextQuery: string) => {
    const params = new URLSearchParams();
    if (nextCategory !== "Tất cả") {
      params.set("category", nextCategory);
    }
    if (nextQuery.trim()) {
      params.set("q", nextQuery);
    }
    setSearchParams(params, { replace: true });
  };

  const filteredTools = useMemo(() => {
    const normalizedQuery = normalizeText(searchQuery);
    return TOOLS_CONFIG.filter((tool) => {
      const matchesCategory =
        selectedCategory === "Tất cả" || tool.category === selectedCategory;
      if (!matchesCategory) return false;
      if (!normalizedQuery) return true;

      const haystack = normalizeText(`${tool.name} ${tool.description} ${tool.category}`);
      return haystack.includes(normalizedQuery);
    });
  }, [selectedCategory, searchQuery]);

  const handleUseTool = (tool: ToolItem) => {
    if (tool.isVip && !user?.is_vip) {
      openVipModal(tool.name);
      return;
    }
    navigate(tool.route);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Compact SaaS Welcome Strip */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-5 sm:flex-row sm:items-center">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
            <Sparkles className="h-3.5 w-3.5" />
            Bộ công cụ Affiliate Giai đoạn 1
          </div>
          <h1 className="mt-2 text-xl font-bold tracking-tight sm:text-2xl">
            Trung tâm công cụ Shopee Affiliate
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Tối ưu tốc độ xử lý link, tra cứu hoa hồng và ước tính thuế cho Creator.
          </p>
        </div>

        {/* Realtime Search Input */}
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => updateFilter(selectedCategory, e.target.value)}
            placeholder="Lọc công cụ theo tên, mô tả..."
            className="pl-9 pr-8"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => updateFilter(selectedCategory, "")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Xóa từ khóa lọc"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {TOOL_CATEGORIES.map((category) => {
          const isActive = selectedCategory === category;
          const count =
            category === "Tất cả"
              ? TOOLS_CONFIG.length
              : TOOLS_CONFIG.filter((t) => t.category === category).length;

          return (
            <button
              key={category}
              type="button"
              onClick={() => updateFilter(category, searchQuery)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                isActive
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <span>{category}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                  isActive ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tools Grid */}
      {filteredTools.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredTools.map((tool) => (
            <ToolCard
              key={tool.id}
              tool={tool}
              userIsVip={Boolean(user?.is_vip)}
              onUseTool={handleUseTool}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <EmptyState
            icon={Search}
            title="Không tìm thấy công cụ phù hợp"
            description={
              searchQuery
                ? `Không có công cụ nào khớp với "${searchQuery}" trong danh mục ${selectedCategory}.`
                : `Danh mục "${selectedCategory}" đang được cập nhật công cụ mới trong giai đoạn tiếp theo.`
            }
          />
          <div className="flex justify-center">
            <Button
              type="button"
              variant="outline"
              onClick={() => updateFilter("Tất cả", "")}
            >
              Xem tất cả công cụ
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
