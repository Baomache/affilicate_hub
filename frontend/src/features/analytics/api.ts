import { apiRequest } from "@/lib/api-client";
import type { AnalyticsOverview } from "@/features/analytics/types";

export const analyticsApi = {
  getOverview: () => apiRequest<AnalyticsOverview>("/api/v1/analytics/overview"),
};
