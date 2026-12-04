import { apiRequest } from "@/lib/api-client";

export interface LiveCartItem {
  id: string;
  session_id: string;
  product_name: string;
  product_url: string;
  affiliate_url: string;
  shop_id: string | null;
  item_id: string | null;
  sale_price_note: string | null;
  gift_note: string | null;
  sort_order: number;
  created_at: string;
}

export interface LiveSession {
  id: string;
  title: string;
  platform: "shopee" | "tiktok";
  notes: string | null;
  is_active: boolean;
  created_at: string;
  items: LiveCartItem[];
}

export interface CreateLiveSessionPayload {
  title: string;
  platform?: "shopee" | "tiktok";
  notes?: string | null;
  is_active?: boolean;
}

export interface UpdateLiveSessionPayload {
  title?: string;
  notes?: string | null;
  is_active?: boolean;
}

export interface LiveItemInputPayload {
  product_name?: string | null;
  product_url: string;
  affiliate_url?: string | null;
  sale_price_note?: string | null;
  gift_note?: string | null;
}

export interface CreateLiveItemsPayload {
  session_id?: string | null;
  items?: LiveItemInputPayload[];
  urls?: string[];
  default_sale_price_note?: string | null;
  default_gift_note?: string | null;
}

export interface UpdateLiveItemPayload {
  product_name?: string;
  affiliate_url?: string;
  sale_price_note?: string | null;
  gift_note?: string | null;
  sort_order?: number;
}

export interface ScriptSegment {
  timeframe: string;
  stage: string;
  lines: string;
}

export interface LiveScriptResponse {
  product_name: string;
  discount_percent: number;
  savings_vnd: number;
  segments: ScriptSegment[];
  full_script: string;
  pinned_comments: string[];
}

export interface VideoExtractResponse {
  platform: "tiktok" | "shopee_video" | "other";
  title: string;
  thumbnail_url: string | null;
  download_url: string;
  proxy_download_url: string | null;
  original_url: string;
  resolved_url: string;
  points_spent: number;
  remaining_points: number;
  is_fallback: boolean;
  is_watermark_free: boolean;
  source: string | null;
  notice: string | null;
}

export interface VideoCaptionResponse {
  product_name: string;
  titles: string[];
  caption: string;
  hashtags: string[];
}

export const liveVideoApi = {
  // Live sessions & LiveTag cart items
  listSessions: () => apiRequest<LiveSession[]>("/api/live/sessions"),

  createSession: (payload: CreateLiveSessionPayload) =>
    apiRequest<LiveSession>("/api/live/sessions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateSession: (sessionId: string, payload: UpdateLiveSessionPayload) =>
    apiRequest<LiveSession>(`/api/live/sessions/${sessionId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteSession: (sessionId: string) =>
    apiRequest<void>(`/api/live/sessions/${sessionId}`, {
      method: "DELETE",
    }),

  addItems: (payload: CreateLiveItemsPayload) =>
    apiRequest<LiveCartItem[]>("/api/live/items", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateItem: (itemId: string, payload: UpdateLiveItemPayload) =>
    apiRequest<LiveCartItem>(`/api/live/items/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  reorderItems: (sessionId: string, orderedItemIds: string[]) =>
    apiRequest<LiveCartItem[]>("/api/live/items/reorder", {
      method: "PUT",
      body: JSON.stringify({
        session_id: sessionId,
        ordered_item_ids: orderedItemIds,
      }),
    }),

  deleteItem: (itemId: string) =>
    apiRequest<void>(`/api/live/items/${itemId}`, {
      method: "DELETE",
    }),

  // VIP Live closing script generator
  generateLiveScript: (payload: {
    product_name: string;
    original_price_vnd: number;
    sale_price_vnd: number;
    voucher_count: number;
  }) =>
    apiRequest<LiveScriptResponse>("/api/live/script", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Video tools
  extractVideo: (url: string) =>
    apiRequest<VideoExtractResponse>("/api/video/extract", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),

  generateVideoCaption: (payload: {
    product_name: string;
    product_url?: string | null;
    highlights: string;
    tone: "review" | "deal" | "story";
  }) =>
    apiRequest<VideoCaptionResponse>("/api/video/caption", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
