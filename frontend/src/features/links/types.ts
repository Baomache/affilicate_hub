export interface ShortLinkItem {
  id: string;
  slug: string;
  target_url: string;
  sub_id: string | null;
  click_count: number;
  created_at: string;
}

export interface CreateShortLinkPayload {
  target_url: string;
  custom_slug?: string;
  sub_id?: string;
}
