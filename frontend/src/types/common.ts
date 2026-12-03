export interface ApiHealthResponse {
  status: "ok" | "degraded";
  service: string;
  environment: string;
  checks: {
    database: string;
    redis: string;
  };
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
