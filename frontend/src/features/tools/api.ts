import { apiRequest } from "@/lib/api-client";
import type {
  CleanLinkResponse,
  CommissionLookupResponse,
  CreateShortLinkPayload,
  ShortLinkItem,
} from "@/features/tools/types";

export const toolsApi = {
  cleanLink: (url: string) =>
    apiRequest<CleanLinkResponse>("/api/tools/clean-link", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),

  createShortLink: (payload: CreateShortLinkPayload) =>
    apiRequest<ShortLinkItem>("/api/tools/short-link", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listShortLinks: () => apiRequest<ShortLinkItem[]>("/api/tools/short-links"),

  lookupCommission: (url: string) =>
    apiRequest<CommissionLookupResponse>("/api/tools/commission", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
};
