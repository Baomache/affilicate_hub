import type {
  CommissionResult,
  ExtensionMessage,
  ShortLinkCreateResponse,
} from "@/lib/types";

const WIDGET_HOST_ID = "affiliatehub-product-widget-host";

const SHOPEE_ID_PATTERNS = [/-i\.(\d+)\.(\d+)/, /\/product\/(\d+)\/(\d+)/];

const TRACKING_PREFIXES = ["utm_", "af_", "aff_", "fb_", "ga_"];
const TRACKING_KEYS = new Set([
  "sp_atk",
  "xptdk",
  "uls_trackid",
  "fbclid",
  "gclid",
  "ttclid",
  "msclkid",
  "dsource",
  "mmp_pid",
  "share_channel_code",
  "is_from_login",
  "sender_device",
  "smtt",
  "sub_id",
  "publish_id",
  "from_source",
  "clicktime",
]);

interface ProductIds {
  shopId: number;
  itemId: number;
}

let activeRenderToken = 0;
let lastObservedUrl = window.location.href;

export function extractShopeeProductIds(url: string): ProductIds | null {
  for (const pattern of SHOPEE_ID_PATTERNS) {
    const match = url.match(pattern);
    if (match) {
      return {
        shopId: Number(match[1]),
        itemId: Number(match[2]),
      };
    }
  }
  return null;
}

export function buildCleanShopeeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const cleanParams = new URLSearchParams();
    parsed.searchParams.forEach((value, key) => {
      const lowered = key.toLowerCase();
      const isTracked =
        TRACKING_KEYS.has(lowered) ||
        TRACKING_PREFIXES.some((prefix) => lowered.startsWith(prefix));
      if (!isTracked) {
        cleanParams.append(key, value);
      }
    });
    const qs = cleanParams.toString();
    return `${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ""}`;
  } catch {
    return rawUrl;
  }
}

function formatVnd(amount: number): string {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  }).format(amount);
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      return copied;
    } catch {
      return false;
    }
  }
}

function removeElementById(id: string): void {
  document.getElementById(id)?.remove();
}

/**
 * Tìm phần tử hiển thị giá sản phẩm trên Shopee PDP để chèn widget ngay bên dưới.
 */
function findShopeePriceContainer(): HTMLElement | null {
  const knownSelectors = [
    '[data-testid="pdp-product-price"]',
    ".IZPeQz.B67UQ0",
    ".pqTWkA",
    ".G27FPf",
    '[class*="pdp-price"]',
  ];

  for (const selector of knownSelectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el && el.offsetParent !== null) {
      return el.parentElement ?? el;
    }
  }

  // Fallback heuristic: tìm vùng giá có ký hiệu '₫' trong phần chính của PDP
  const scope =
    document.querySelector<HTMLElement>(".product-briefing") ??
    document.querySelector<HTMLElement>("main") ??
    document.body;

  const candidates = scope.querySelectorAll<HTMLElement>("div, span");
  for (const node of candidates) {
    if (node.children.length > 3) continue;
    const text = (node.textContent ?? "").trim();
    if (/^₫\s*[\d.,]+(\s*-\s*₫\s*[\d.,]+)?$/.test(text) && node.offsetParent !== null) {
      return node.closest("div")?.parentElement ?? node.parentElement ?? node;
    }
  }

  return null;
}

function waitForPriceContainer(timeoutMs = 5000): Promise<HTMLElement | null> {
  const immediate = findShopeePriceContainer();
  if (immediate) return Promise.resolve(immediate);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (el: HTMLElement | null) => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearTimeout(timer);
      resolve(el);
    };

    const observer = new MutationObserver(() => {
      const found = findShopeePriceContainer();
      if (found) finish(found);
    });

    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(() => finish(null), timeoutMs);
  });
}

function requestCommission(
  ids: ProductIds,
  url: string
): Promise<{ ok: boolean; data?: CommissionResult; error?: string }> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      {
        type: "FETCH_SHOPEE_SESSION_COMMISSION",
        shopId: ids.shopId,
        itemId: ids.itemId,
        url,
      } satisfies ExtensionMessage,
      (response: { ok: boolean; data?: CommissionResult; error?: string } | undefined) => {
        if (chrome.runtime.lastError) {
          resolve({
            ok: false,
            error: chrome.runtime.lastError.message || "Mất kết nối service worker",
          });
          return;
        }
        resolve(response ?? { ok: false, error: "Không nhận được phản hồi" });
      }
    );
  });
}

function requestFastShortLink(
  originalUrl: string
): Promise<{ ok: boolean; data?: ShortLinkCreateResponse; error?: string }> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      {
        type: "CREATE_FAST_SHORT_LINK",
        originalUrl,
      } satisfies ExtensionMessage,
      (
        response:
          | { ok: boolean; data?: ShortLinkCreateResponse; error?: string }
          | undefined
      ) => {
        if (chrome.runtime.lastError) {
          resolve({
            ok: false,
            error: chrome.runtime.lastError.message || "Mất kết nối service worker",
          });
          return;
        }
        resolve(response ?? { ok: false, error: "Không thể tạo Short-Link" });
      }
    );
  });
}

async function renderProductWidget(): Promise<void> {
  const renderToken = ++activeRenderToken;
  removeElementById(WIDGET_HOST_ID);

  const storageRes = await chrome.storage.local.get("commissionOverlayEnabled");
  const enabled =
    typeof storageRes.commissionOverlayEnabled === "boolean"
      ? storageRes.commissionOverlayEnabled
      : true;
  if (!enabled || renderToken !== activeRenderToken) return;

  const ids = extractShopeeProductIds(window.location.href);
  if (!ids) return;

  const priceContainer = await waitForPriceContainer(5000);
  if (renderToken !== activeRenderToken) return;

  const host = document.createElement("div");
  host.id = WIDGET_HOST_ID;

  if (priceContainer) {
    host.style.margin = "10px 0 12px 0";
    host.style.display = "block";
    priceContainer.insertAdjacentElement("afterend", host);
  } else {
    // Fallback nổi góc phải nếu Shopee đổi layout chưa khớp selector giá
    host.style.position = "fixed";
    host.style.bottom = "20px";
    host.style.right = "20px";
    host.style.zIndex = "2147483647";
    document.body.appendChild(host);
  }

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .ah-card {
        width: 100%;
        max-width: 440px;
        box-sizing: border-box;
        background: linear-gradient(135deg, #fffbf7 0%, #ffffff 100%);
        border: 1px solid #fed7aa;
        border-radius: 10px;
        padding: 12px 14px;
        box-shadow: 0 4px 14px rgba(238, 77, 45, 0.08);
        color: #0f172a;
        font-size: 13px;
      }
      .ah-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 10px;
      }
      .ah-brand {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-weight: 700;
        color: #ee4d2d;
        font-size: 13px;
      }
      .ah-badge {
        font-size: 10px;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 999px;
        background: #ffedd5;
        color: #9a3412;
      }
      .ah-stats {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin-bottom: 10px;
      }
      .ah-stat-box {
        background: #ffffff;
        border: 1px solid #f1f5f9;
        border-radius: 8px;
        padding: 8px 10px;
      }
      .ah-stat-label {
        font-size: 11px;
        color: #64748b;
      }
      .ah-stat-val {
        margin-top: 2px;
        font-size: 15px;
        font-weight: 800;
      }
      .ah-rate {
        color: #15803d;
      }
      .ah-money {
        color: #ee4d2d;
      }
      .ah-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .ah-btn {
        border: 1px solid #e2e8f0;
        background: #ffffff;
        color: #0f172a;
        border-radius: 8px;
        padding: 8px 10px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .ah-btn:hover {
        background: #f8fafc;
      }
      .ah-btn-primary {
        background: #ee4d2d;
        border-color: #ee4d2d;
        color: #ffffff;
      }
      .ah-btn-primary:hover {
        background: #d73211;
      }
      .ah-btn:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
      .ah-status {
        margin-top: 8px;
        font-size: 11px;
        color: #475569;
        word-break: break-all;
      }
      .ah-status-err {
        color: #b91c1c;
      }
    </style>
    <div class="ah-card">
      <div class="ah-top">
        <span class="ah-brand">AffiliateHub · Hoa hồng dự kiến</span>
        <span class="ah-badge" id="ah-source">Đang tải...</span>
      </div>
      <div class="ah-stats">
        <div class="ah-stat-box">
          <div class="ah-stat-label">Tỷ lệ hoa hồng</div>
          <div class="ah-stat-val ah-rate" id="ah-rate-val">...</div>
        </div>
        <div class="ah-stat-box">
          <div class="ah-stat-label">Nhận được / đơn</div>
          <div class="ah-stat-val ah-money" id="ah-money-val">...</div>
        </div>
      </div>
      <div class="ah-actions">
        <button type="button" class="ah-btn" id="ah-copy-clean">Copy Link Sạch</button>
        <button type="button" class="ah-btn ah-btn-primary" id="ah-fast-short">Tạo Short-Link nhanh</button>
      </div>
      <div class="ah-status" id="ah-status"></div>
    </div>
  `;

  const sourceEl = shadow.getElementById("ah-source");
  const rateEl = shadow.getElementById("ah-rate-val");
  const moneyEl = shadow.getElementById("ah-money-val");
  const statusEl = shadow.getElementById("ah-status");
  const copyCleanBtn = shadow.getElementById("ah-copy-clean") as HTMLButtonElement | null;
  const fastShortBtn = shadow.getElementById("ah-fast-short") as HTMLButtonElement | null;

  const setStatus = (msg: string, isError = false) => {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.className = isError ? "ah-status ah-status-err" : "ah-status";
  };

  // Button 1: Copy Link Sạch
  copyCleanBtn?.addEventListener("click", () => {
    const cleanUrl = buildCleanShopeeUrl(window.location.href);
    void copyToClipboard(cleanUrl).then((ok) => {
      if (ok) {
        copyCleanBtn.textContent = "✓ Đã copy Link Sạch";
        setStatus(`Link sạch: ${cleanUrl}`);
        window.setTimeout(() => {
          copyCleanBtn.textContent = "Copy Link Sạch";
        }, 2000);
      } else {
        setStatus("Không thể ghi vào clipboard.", true);
      }
    });
  });

  // Button 2: Tạo Short-Link nhanh
  fastShortBtn?.addEventListener("click", () => {
    const cleanUrl = buildCleanShopeeUrl(window.location.href);
    fastShortBtn.disabled = true;
    fastShortBtn.textContent = "Đang tạo...";
    setStatus("");

    void requestFastShortLink(cleanUrl).then(async (resp) => {
      fastShortBtn.disabled = false;
      fastShortBtn.textContent = "Tạo Short-Link nhanh";

      if (!resp.ok || !resp.data) {
        setStatus(resp.error || "Không thể tạo Short-Link.", true);
        return;
      }

      const copied = await copyToClipboard(resp.data.short_url);
      if (copied) {
        fastShortBtn.textContent = "✓ Đã copy Short-Link";
        setStatus(`Đã tạo & copy: ${resp.data.short_url}`);
        window.setTimeout(() => {
          fastShortBtn.textContent = "Tạo Short-Link nhanh";
        }, 2200);
      } else {
        setStatus(`Short-Link: ${resp.data.short_url}`);
      }
    });
  });

  // Fetch commission from user's affiliate.shopee.vn session (with backend fallback)
  const commResp = await requestCommission(ids, window.location.href);
  if (renderToken !== activeRenderToken) return;

  if (!commResp.ok || !commResp.data) {
    if (sourceEl) sourceEl.textContent = "Chưa kết nối";
    if (rateEl) rateEl.textContent = "--%";
    if (moneyEl) moneyEl.textContent = "-- ₫";
    setStatus(commResp.error || "Không lấy được hoa hồng sản phẩm.", true);
    return;
  }

  if (sourceEl) {
    sourceEl.textContent =
      commResp.data.source === "affiliate_session"
        ? "affiliate.shopee.vn"
        : "AffiliateHub API";
  }
  if (rateEl) rateEl.textContent = `${commResp.data.commission_rate_percent}%`;
  if (moneyEl) moneyEl.textContent = formatVnd(commResp.data.estimated_commission_vnd);
}

function handleUrlChange(): void {
  if (window.location.href === lastObservedUrl) return;
  lastObservedUrl = window.location.href;
  void renderProductWidget();
}

function setupSpaNavigationListener(): void {
  const originalPushState = history.pushState.bind(history);
  const originalReplaceState = history.replaceState.bind(history);

  history.pushState = (...args: Parameters<History["pushState"]>) => {
    originalPushState(...args);
    handleUrlChange();
  };
  history.replaceState = (...args: Parameters<History["replaceState"]>) => {
    originalReplaceState(...args);
    handleUrlChange();
  };

  window.addEventListener("popstate", handleUrlChange);

  // Fallback check when React Router updates URL asynchronously
  const urlObserver = new MutationObserver(() => handleUrlChange());
  urlObserver.observe(document.documentElement, { childList: true, subtree: true });
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && "commissionOverlayEnabled" in changes) {
    if (changes.commissionOverlayEnabled.newValue) {
      void renderProductWidget();
    } else {
      activeRenderToken++;
      removeElementById(WIDGET_HOST_ID);
    }
  }
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage) => {
  if (message.type === "TOGGLE_COMMISSION_OVERLAY") {
    if (message.enabled) {
      void renderProductWidget();
    } else {
      activeRenderToken++;
      removeElementById(WIDGET_HOST_ID);
    }
  }
});

setupSpaNavigationListener();
void renderProductWidget();
