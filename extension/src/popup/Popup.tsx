import {
  BadgePercent,
  Coins,
  Crown,
  ExternalLink,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShoppingBag,
  Tag,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  ApiError,
  BACKEND_BASE_URL,
  DASHBOARD_BASE_URL,
  extensionApi,
} from "@/lib/api";
import { extensionStorage } from "@/lib/storage";
import type { AuthUser } from "@/lib/types";

export function Popup() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [overlayEnabled, setOverlayEnabled] = useState(false);

  // Login form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const hydrateSession = useCallback(async () => {
    setLoadingSession(true);
    setError(null);
    try {
      const [token, savedOverlay] = await Promise.all([
        extensionStorage.getAccessToken(),
        extensionStorage.getOverlayEnabled(),
      ]);
      setOverlayEnabled(savedOverlay);

      if (!token) {
        setUser(null);
        return;
      }

      const me = await extensionApi.getMe(token);
      await extensionStorage.setIsVip(Boolean(me.is_vip));
      setUser(me);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await extensionStorage.removeAccessToken();
        setUser(null);
      } else {
        setError(`Không thể kết nối tới Backend (${BACKEND_BASE_URL}).`);
      }
    } finally {
      setLoadingSession(false);
    }
  }, []);

  useEffect(() => {
    void hydrateSession();
  }, [hydrateSession]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setStatusMessage(null);

    try {
      const loginData = await extensionApi.login(email.trim(), password);
      await extensionStorage.setAccessToken(loginData.access_token);

      // Gọi GET /api/auth/me để lấy Email, điểm và trạng thái VIP mới nhất
      const me = await extensionApi.getMe(loginData.access_token);
      await extensionStorage.setIsVip(Boolean(me.is_vip));
      setUser(me);
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đăng nhập thất bại");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await extensionStorage.removeAccessToken();
    setUser(null);
    setStatusMessage(null);
    setError(null);
  };

  const handleToggleCommissionOverlay = async () => {
    const nextEnabled = !overlayEnabled;
    setOverlayEnabled(nextEnabled);
    await extensionStorage.setOverlayEnabled(nextEnabled);
    setStatusMessage(null);

    const [activeTab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (activeTab?.id && activeTab.url?.includes("shopee.vn")) {
      try {
        await chrome.tabs.sendMessage(activeTab.id, {
          type: "TOGGLE_COMMISSION_OVERLAY",
          enabled: nextEnabled,
        });
        setStatusMessage(
          nextEnabled
            ? "Đã bật khung xem Hoa hồng trên tab Shopee."
            : "Đã tắt khung xem Hoa hồng."
        );
      } catch {
        setStatusMessage(
          "Đã lưu trạng thái. Hãy tải lại (F5) tab Shopee nếu chưa thấy khung."
        );
      }
    } else {
      setStatusMessage(
        nextEnabled
          ? "Đã bật khung Hoa hồng (tự hiển thị khi mở shopee.vn)."
          : "Đã tắt khung xem Hoa hồng."
      );
    }
  };

  const handleOpenLiveCartModal = async () => {
    if (!user?.is_vip) {
      return;
    }
    setStatusMessage(null);

    const [activeTab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!activeTab?.id || !activeTab.url?.includes("shopee.vn")) {
      setStatusMessage("Vui lòng mở tab shopee.vn để hiển thị bảng Xuất/Lọc giỏ Live.");
      return;
    }

    try {
      await chrome.tabs.sendMessage(activeTab.id, { type: "OPEN_LIVE_CART_MODAL" });
      setStatusMessage("Đã mở bảng Xuất/Lọc giỏ Live trên Shopee.");
    } catch {
      setStatusMessage("Hãy mở trang Shopee Live (live.shopee.vn) và tải lại tab.");
    }
  };

  const openExternalPage = (path: string) => {
    void chrome.tabs.create({ url: `${DASHBOARD_BASE_URL}${path}` });
  };

  return (
    <div className="flex min-h-[340px] flex-col bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EE4D2D] text-white shadow-sm">
            <Tag className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold leading-none">AffiliateHub</h1>
            <p className="mt-0.5 text-[10px] text-slate-500">Shopee Companion MV3</p>
          </div>
        </div>

        {user ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void hydrateSession()}
              title="Làm mới thông tin"
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Đăng xuất"
              className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
      </header>

      {/* Body */}
      <main className="flex-1 p-4">
        {loadingSession ? (
          <div className="flex h-52 flex-col items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-[#EE4D2D]" />
            <span>Đang đồng bộ tài khoản...</span>
          </div>
        ) : user ? (
          <div className="space-y-3.5">
            {/* Account Summary Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900">
                    {user.full_name}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">{user.email}</p>
                </div>

                {user.is_vip ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                    <Crown className="h-3 w-3 text-amber-600" />
                    VIP
                  </span>
                ) : (
                  <span className="inline-flex shrink-0 items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                    FREE
                  </span>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <Coins className="h-3.5 w-3.5 text-amber-500" />
                  {new Intl.NumberFormat("vi-VN").format(user.points_balance)} điểm
                </span>
                <button
                  type="button"
                  onClick={() => openExternalPage("/billing")}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#EE4D2D] hover:underline"
                >
                  {user.is_vip ? "Quản lý gói" : "Nâng cấp VIP"}
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            </div>

            {/* 2 Main Action Buttons */}
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => void handleToggleCommissionOverlay()}
                className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                  overlayEnabled
                    ? "border-[#EE4D2D] bg-[#EE4D2D]/10 text-[#EE4D2D]"
                    : "border-slate-200 bg-white text-slate-800 hover:bg-slate-100"
                }`}
              >
                <span className="flex items-center gap-2">
                  <BadgePercent className="h-4 w-4 shrink-0" />
                  <span>Bật/Tắt khung xem Hoa hồng trên Shopee</span>
                </span>
                <span
                  className={`ml-2 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    overlayEnabled
                      ? "bg-[#EE4D2D] text-white"
                      : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {overlayEnabled ? "BẬT" : "TẮT"}
                </span>
              </button>

              <button
                type="button"
                disabled={!user.is_vip}
                onClick={() => void handleOpenLiveCartModal()}
                className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                  user.is_vip
                    ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                    : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                }`}
              >
                <span className="flex items-center gap-2">
                  {user.is_vip ? (
                    <ShoppingBag className="h-4 w-4 shrink-0 text-amber-600" />
                  ) : (
                    <Lock className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span>Mở bảng Xuất/Lọc giỏ Live</span>
                </span>
                {!user.is_vip ? (
                  <span className="ml-2 shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                    VIP
                  </span>
                ) : null}
              </button>

              {!user.is_vip ? (
                <p className="text-[11px] text-slate-500">
                  Tính năng Xuất/Lọc giỏ Live bị khóa ở gói FREE.{" "}
                  <button
                    type="button"
                    onClick={() => openExternalPage("/billing")}
                    className="font-semibold text-[#EE4D2D] hover:underline"
                  >
                    Nâng cấp VIP ngay
                  </button>
                </p>
              ) : null}
            </div>

            {statusMessage ? (
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
                {statusMessage}
              </div>
            ) : null}

            {error ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
                {error}
              </div>
            ) : null}
          </div>
        ) : (
          /* Login Form */
          <form onSubmit={handleLogin} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Đăng nhập tài khoản</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Sử dụng tài khoản AffiliateHub của bạn để đồng bộ điểm &amp; VIP.
              </p>
            </div>

            <div className="space-y-2">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#EE4D2D] focus:outline-none"
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mật khẩu"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#EE4D2D] focus:outline-none"
              />
            </div>

            {error ? <p className="text-[11px] text-red-600">{error}</p> : null}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#EE4D2D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#D73211] disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang đăng nhập...
                </>
              ) : (
                "Đăng nhập"
              )}
            </button>

            <div className="text-center text-[11px] text-slate-500">
              Chưa có tài khoản?{" "}
              <button
                type="button"
                onClick={() => openExternalPage("/login")}
                className="font-semibold text-[#EE4D2D] hover:underline"
              >
                Đăng ký trên Web
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
