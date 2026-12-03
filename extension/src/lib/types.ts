export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  points_balance: number;
  vip_expires_at: string | null;
  is_vip: boolean;
  created_at: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

export interface CommissionResult {
  shop_id: number;
  item_id: number;
  product_name: string;
  price_vnd: number;
  commission_rate_percent: number;
  estimated_commission_vnd: number;
  source?: "affiliate_session" | "affiliatehub_api";
}

export interface ShortLinkCreateResponse {
  id: string;
  slug: string;
  short_url: string;
  original_url: string;
  affiliate_url: string;
  sub_id: string | null;
  clicks_count: number;
}

export interface LiveCartPushItem {
  product_name: string;
  product_url: string;
  affiliate_url?: string | null;
  sale_price_note?: string | null;
  gift_note?: string | null;
}

export type ExtensionMessage =
  | { type: "TOGGLE_COMMISSION_OVERLAY"; enabled: boolean }
  | { type: "OPEN_LIVE_CART_MODAL" }
  | {
      type: "FETCH_SHOPEE_SESSION_COMMISSION";
      shopId: number;
      itemId: number;
      url: string;
    }
  | {
      type: "CREATE_FAST_SHORT_LINK";
      originalUrl: string;
      subId?: string;
    }
  | {
      type: "PUSH_LIVE_CART_ITEMS";
      items: LiveCartPushItem[];
    };
