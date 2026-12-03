import { apiRequest } from "@/lib/api-client";
import type { CreateShortLinkPayload, ShortLinkItem } from "@/features/links/types";

export const linksApi = {
  list: () => apiRequest<ShortLinkItem[]>("/api/v1/links"),
  create: (payload: CreateShortLinkPayload) =>
    apiRequest<ShortLinkItem>("/api/v1/links", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
