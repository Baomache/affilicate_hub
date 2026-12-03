import { apiRequest } from "@/lib/api-client";
import type { ConvertLinkRequest, ConvertLinkResponse } from "@/features/shopee/types";

export const shopeeApi = {
  convertLink: (payload: ConvertLinkRequest) =>
    apiRequest<ConvertLinkResponse>("/api/v1/shopee/short-link", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
