import { extensionApi } from "@/lib/api";
import { extensionStorage } from "@/lib/storage";
import type { CommissionResult, ExtensionMessage } from "@/lib/types";

const SHOPEE_AFFILIATE_GQL_URL = "https://affiliate.shopee.vn/api/v3/gql?q=productOffer";

chrome.runtime.onInstalled.addListener(() => {
  void chrome.storage.local.get("commissionOverlayEnabled").then((res) => {
    if (typeof res.commissionOverlayEnabled !== "boolean") {
      return chrome.storage.local.set({ commissionOverlayEnabled: true });
    }
    return undefined;
  });
});

function toNumeric(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/,/g, "").trim());
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function normalizeShopeePrice(rawPrice: unknown): number {
  const num = toNumeric(rawPrice, 0);
  // Shopee internal APIs sometimes return 1e5-scaled integer prices (e.g. 24900000000)
  return num >= 10_000_000_000 ? Math.round(num / 100_000) : num;
}

/**
 * Gọi API nội bộ của affiliate.shopee.vn bằng chính session cookie đang đăng nhập
 * trên trình duyệt người dùng (credentials: 'include').
 */
async function fetchFromShopeeAffiliateSession(
  shopId: number,
  itemId: number
): Promise<CommissionResult> {
  const query = `
    query ProductOfferDetail($itemId: Int64, $shopId: Int64) {
      productOfferV2(itemId: $itemId, shopId: $shopId, limit: 1) {
        nodes {
          itemId
          shopId
          productName
          price
          priceMin
          commissionRate
          commission
        }
      }
    }
  `;

  const response = await fetch(SHOPEE_AFFILIATE_GQL_URL, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      operationName: "ProductOfferDetail",
      query,
      variables: { itemId, shopId },
    }),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} từ affiliate.shopee.vn`);
  }

  const json = (await response.json()) as {
    data?: {
      productOfferV2?: {
        nodes?: Array<Record<string, unknown>>;
      };
    };
    errors?: Array<{ message?: string }>;
  };

  if (json.errors && json.errors.length > 0) {
    throw new Error(json.errors[0].message || "Phiên affiliate.shopee.vn chưa đăng nhập");
  }

  const node = json.data?.productOfferV2?.nodes?.[0];
  if (!node) {
    throw new Error("Không tìm thấy sản phẩm trong chương trình Affiliate");
  }

  const priceVnd = normalizeShopeePrice(node.price ?? node.priceMin);
  const rawRate = toNumeric(node.commissionRate, 0);
  const ratePercent = rawRate <= 1 ? Number((rawRate * 100).toFixed(2)) : Number(rawRate.toFixed(2));
  const rawCommission = normalizeShopeePrice(node.commission);
  const estimatedCommission =
    rawCommission > 0
      ? rawCommission
      : Math.round(priceVnd * (ratePercent / 100));

  return {
    shop_id: shopId,
    item_id: itemId,
    product_name: String(node.productName || `Sản phẩm #${itemId}`),
    price_vnd: priceVnd,
    commission_rate_percent: ratePercent,
    estimated_commission_vnd: estimatedCommission,
    source: "affiliate_session",
  };
}

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, _sender, sendResponse) => {
    if (message.type === "FETCH_SHOPEE_SESSION_COMMISSION") {
      void (async () => {
        try {
          const data = await fetchFromShopeeAffiliateSession(
            message.shopId,
            message.itemId
          );
          sendResponse({ ok: true, data });
          return;
        } catch (sessionErr) {
          // Fallback sang Backend AffiliateHub nếu user chưa đăng nhập affiliate.shopee.vn
          try {
            const token = await extensionStorage.getAccessToken();
            if (token) {
              const apiData = await extensionApi.lookupCommission(message.url, token);
              sendResponse({
                ok: true,
                data: { ...apiData, source: "affiliatehub_api" as const },
              });
              return;
            }
          } catch {
            // Fall through to clear session login guidance
          }

          const reason =
            sessionErr instanceof Error
              ? sessionErr.message
              : "Chưa đăng nhập phiên affiliate.shopee.vn";
          sendResponse({
            ok: false,
            error: `Không lấy được hoa hồng (${reason}). Hãy đăng nhập affiliate.shopee.vn hoặc đăng nhập VIP trên Extension.`,
          });
        }
      })();
      return true;
    }

    if (message.type === "CREATE_FAST_SHORT_LINK") {
      void (async () => {
        try {
          const token = await extensionStorage.getAccessToken();
          if (!token) {
            sendResponse({
              ok: false,
              error: "Vui lòng đăng nhập Extension trước khi tạo Short-Link.",
            });
            return;
          }
          const created = await extensionApi.createShortLink(
            message.originalUrl,
            token,
            message.subId
          );
          sendResponse({ ok: true, data: created });
        } catch (err) {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : "Không thể tạo Short-Link",
          });
        }
      })();
      return true;
    }

    if (message.type === "PUSH_LIVE_CART_ITEMS") {
      void (async () => {
        try {
          const token = await extensionStorage.getAccessToken();
          if (!token) {
            sendResponse({
              ok: false,
              error: "Vui lòng đăng nhập Extension trước khi đẩy vào Giỏ Live AffiliateHub.",
            });
            return;
          }
          const created = await extensionApi.pushLiveCartItems(message.items, token);
          sendResponse({ ok: true, count: created.length });
        } catch (err) {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : "Không thể đồng bộ giỏ Live lên hệ thống",
          });
        }
      })();
      return true;
    }

    return false;
  }
);
