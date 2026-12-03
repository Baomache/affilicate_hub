export interface ConvertLinkRequest {
  origin_url: string;
  sub_ids: string[];
}

export interface ConvertLinkResponse {
  origin_url: string;
  short_link: string;
  sub_ids: string[];
}
