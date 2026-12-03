export interface CleanLinkResponse {
  original_url: string;
  resolved_url: string;
  clean_url: string;
  removed_params: string[];
}

export interface CreateShortLinkPayload {
  original_url: string;
  sub_id?: string;
  custom_slug?: string;
}

export interface ShortLinkItem {
  id: string;
  slug: string;
  short_url: string;
  original_url: string;
  affiliate_url: string;
  sub_id: string | null;
  clicks_count: number;
  created_at: string;
}

export interface CommissionLookupResponse {
  shop_id: number;
  item_id: number;
  product_name: string;
  price_vnd: number;
  commission_rate_percent: number;
  estimated_commission_vnd: number;
  shop_name: string | null;
  image_url: string | null;
  product_link: string | null;
  offer_link: string | null;
}
