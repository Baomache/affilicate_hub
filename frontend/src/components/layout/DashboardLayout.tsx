import {
  ChevronDown,
  Coins,
  CreditCard,
  Crown,
  FileSpreadsheet,
  Home,
  Link2,
  LogIn,
  LogOut,
  type LucideIcon,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Search,
  Settings,
  Tag,
  TicketPercent,
  UserCircle2,
  Video,
  X,
} from "lucide-react";
import * as React from "react";
import {
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useOutletContext,
  useSearchParams,
} from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { UpgradeModal } from "@/features/billing/components/UpgradeModal";
import { cn } from "@/lib/utils";

export interface DashboardOutletContext {
  openVipModal: (lockedToolName?: string) => void;
}

export function useDashboardLayout() {
  return useOutletContext<DashboardOutletContext>();
}

interface SidebarNavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  matchCategory?: string;
  matchPath?: string;
}

interface SidebarGroup {
  title: string;
  items: SidebarNavItem[];
}

const SIDEBAR_GROUPS: SidebarGroup[] = [
  {
    title: "Tổng quan",
    items: [
      { label: "Trang chủ", to: "/", icon: Home, matchPath: "/" },
    ],
  },
  {
    title: "Công cụ Creator",
    items: [
      { label: "Live", to: "/?category=Live", icon: Radio, matchCategory: "Live" },
      { label: "Video", to: "/?category=Video", icon: Video, matchCategory: "Video" },
      { label: "Link", to: "/?category=Link", icon: Link2, matchCategory: "Link" },
      {
        label: "Voucher & Giá",
        to: "/?category=Voucher%20%26%20Gi%C3%A1",
        icon: TicketPercent,
        matchCategory: "Voucher & Giá",
      },
    ],
  },
  {
    title: "Báo cáo & Hệ thống",
    items: [
      {
        label: "Báo cáo & Thuế",
        to: "/?category=B%C3%A1o%20c%C3%A1o",
        icon: FileSpreadsheet,
        matchCategory: "Báo cáo",
      },
      {
        label: "Tài khoản",
        to: "/settings",
        icon: UserCircle2,
        matchPath: "/settings",
      },
    ],
  },
];

function getInitials(name?: string | null): string {
  if (!name) return "U";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatPoints(points: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(points)} điểm`;
}

export function DashboardLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, isAuthenticated, logoutAndRedirect } = useAuth();

  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = React.useState(false);
  const [vipModalOpen, setVipModalOpen] = React.useState(false);
  const [lockedToolName, setLockedToolName] = React.useState<string | null>(null);

  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const avatarMenuRef = React.useRef<HTMLDivElement>(null);

  const searchQuery = searchParams.get("q") ?? "";
  const activeCategory = searchParams.get("category") ?? "";

  const openVipModal = React.useCallback((toolName?: string) => {
    setLockedToolName(toolName ?? null);
    setVipModalOpen(true);
  }, []);

  // Keyboard shortcut Ctrl+K / Cmd+K to focus quick tool search
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      } else if (event.key === "Escape") {
        setAvatarMenuOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Close user menu on outside click
  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (avatarMenuRef.current && !avatarMenuRef.current.contains(event.target as Node)) {
        setAvatarMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSearchChange = (value: string) => {
    const next = new URLSearchParams(location.pathname === "/" ? searchParams : undefined);
    if (value.trim()) {
      next.set("q", value);
    } else {
      next.delete("q");
    }

    if (location.pathname !== "/") {
      const qs = next.toString();
      navigate(qs ? `/?${qs}` : "/");
      return;
    }
    setSearchParams(next, { replace: true });
  };

  const isNavItemActive = (item: SidebarNavItem): boolean => {
    if (item.matchCategory) {
      return location.pathname === "/" && activeCategory === item.matchCategory;
    }
    if (item.matchPath === "/") {
      return location.pathname === "/" && !activeCategory;
    }
    if (item.matchPath === "/settings") {
      return location.pathname === "/settings" || location.pathname === "/billing";
    }
    return location.pathname === item.matchPath;
  };

  const renderSidebarContent = (isMobile = false) => {
    const isCompact = collapsed && !isMobile;

    return (
      <div className="flex h-full flex-col">
        {/* Brand + Collapse Toggle */}
        <div
          className={cn(
            "flex h-16 items-center border-b px-4",
            isCompact ? "justify-center" : "justify-between"
          )}
        >
          <Link
            to="/"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 overflow-hidden"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <Tag className="h-4 w-4" />
            </div>
            {!isCompact ? (
              <span className="truncate text-base font-bold tracking-tight">
                AffiliateHub
              </span>
            ) : null}
          </Link>

          {isMobile ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setMobileOpen(false)}
              aria-label="Đóng menu"
            >
              <X className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn("hidden lg:inline-flex", isCompact && "hidden")}
              onClick={() => setCollapsed(true)}
              aria-label="Thu gọn sidebar"
            >
              <PanelLeftClose className="h-4 w-4 text-muted-foreground" />
            </Button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {SIDEBAR_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              {!isCompact ? (
                <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {group.title}
                </p>
              ) : null}

              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isNavItemActive(item);
                return (
                  <Link
                    key={item.label}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    title={isCompact ? item.label : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      isCompact && "justify-center px-2",
                      active
                        ? "bg-primary/10 text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!isCompact ? <span className="truncate">{item.label}</span> : null}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Expand Button (when collapsed) / VIP Banner (when expanded) */}
        <div className="border-t p-3">
          {isCompact ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="w-full"
              onClick={() => setCollapsed(false)}
              title="Mở rộng sidebar"
              aria-label="Mở rộng sidebar"
            >
              <PanelLeftOpen className="h-4 w-4 text-muted-foreground" />
            </Button>
          ) : !user?.is_vip ? (
            <div className="rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50 p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                <Crown className="h-4 w-4 text-amber-600" />
                Mở khóa toàn bộ tool VIP
              </div>
              <p className="mt-1 text-[11px] text-amber-800/80">
                Tra cứu hoa hồng &amp; đồng bộ đơn Shopee không giới hạn.
              </p>
              <Button
                type="button"
                size="sm"
                className="mt-2.5 h-7 w-full bg-amber-600 text-xs text-white hover:bg-amber-700"
                onClick={() => openVipModal()}
              >
                Nâng cấp VIP
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800">
              <Crown className="h-4 w-4 text-amber-600" />
              <span>Tài khoản VIP đang hoạt động</span>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-muted/30">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 border-r bg-card transition-all duration-200 lg:block",
          collapsed ? "w-[72px]" : "w-64"
        )}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-card shadow-xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b bg-card/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/80 sm:px-6">
          <div className="flex flex-1 items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Mở menu"
            >
              <Menu className="h-5 w-5" />
            </Button>

            {/* Quick Tool Search */}
            <div className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Tìm kiếm nhanh công cụ... (Ctrl + K)"
                className="h-9 bg-muted/40 pl-9 pr-8 text-sm"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => handleSearchChange("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Xóa tìm kiếm"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Right Action Cluster: Points, VIP Status/Upgrade, User Avatar Menu */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Points Balance Badge */}
            <Link to="/billing" title="Số điểm khả dụng">
              <Badge
                variant="secondary"
                className="h-8 gap-1.5 rounded-full border border-border/80 bg-muted/60 px-3 text-xs font-semibold hover:bg-muted"
              >
                <Coins className="h-3.5 w-3.5 text-amber-500" />
                <span>{formatPoints(user?.points_balance ?? 0)}</span>
              </Badge>
            </Link>

            {/* VIP Badge or Upgrade VIP Button */}
            {user?.is_vip ? (
              <Badge className="h-8 gap-1 rounded-full border border-amber-300 bg-amber-500/15 px-3 text-xs font-bold text-amber-700 hover:bg-amber-500/20">
                <Crown className="h-3.5 w-3.5 text-amber-600" />
                VIP
              </Badge>
            ) : (
              <Button
                type="button"
                size="sm"
                className="h-8 gap-1.5 rounded-full bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
                onClick={() => openVipModal()}
              >
                <Crown className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Nâng cấp VIP</span>
                <span className="sm:hidden">VIP</span>
              </Button>
            )}

            {/* User Avatar Dropdown or Login CTA */}
            {isAuthenticated && user ? (
              <div className="relative" ref={avatarMenuRef}>
                <button
                  type="button"
                  onClick={() => setAvatarMenuOpen((prev) => !prev)}
                  className="flex items-center gap-2 rounded-full border bg-background py-1 pl-1 pr-2.5 text-sm transition-colors hover:bg-muted/60"
                >
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                    {getInitials(user.full_name)}
                  </div>
                  <span className="hidden max-w-[120px] truncate text-xs font-medium md:inline">
                    {user.full_name}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                </button>

                {avatarMenuOpen ? (
                  <div className="absolute right-0 mt-2 w-60 rounded-xl border bg-card p-1.5 shadow-lg">
                    <div className="border-b px-3 py-2">
                      <p className="truncate text-sm font-semibold">{user.full_name}</p>
                      <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                    </div>
                    <div className="py-1">
                      <Link
                        to="/billing"
                        onClick={() => setAvatarMenuOpen(false)}
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium hover:bg-muted"
                      >
                        <CreditCard className="h-3.5 w-3.5 text-muted-foreground" />
                        Ví &amp; Nạp VietQR
                      </Link>
                      <Link
                        to="/settings"
                        onClick={() => setAvatarMenuOpen(false)}
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium hover:bg-muted"
                      >
                        <Settings className="h-3.5 w-3.5 text-muted-foreground" />
                        Cài đặt tài khoản
                      </Link>
                    </div>
                    <div className="border-t pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAvatarMenuOpen(false);
                          logoutAndRedirect();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-destructive hover:bg-destructive/10"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Đăng xuất
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 rounded-full text-xs">
                <Link to="/login">
                  <LogIn className="h-3.5 w-3.5" />
                  Đăng nhập
                </Link>
              </Button>
            )}
          </div>
        </header>

        {/* Route Content */}
        <main className="flex-1 p-4 sm:p-6">
          <Outlet context={{ openVipModal } satisfies DashboardOutletContext} />
        </main>
      </div>

      {/* Global VIP & Points Upgrade Modal */}
      <UpgradeModal
        open={vipModalOpen}
        onOpenChange={setVipModalOpen}
        lockedToolName={lockedToolName}
      />
    </div>
  );
}
