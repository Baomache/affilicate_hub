import type {
  AuthUser,
  CommissionResult,
  LiveCartPushItem,
  LoginResponse,
  ShortLinkCreateResponse,
} from "@/lib/types";

export const BACKEND_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");
export const DASHBOARD_BASE_URL = (
  import.meta.env.VITE_APP_URL || "http://localhost:5173"
).replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${BACKEND_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    const message =
      errorBody?.error?.message || errorBody?.detail || response.statusText;
    throw new ApiError(response.status, message);
  }

  return (await response.json()) as T;
}

export const extensionApi = {
  login: (email: string, password: string) =>
    requestJson<LoginResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  getMe: (token: string) =>
    requestJson<AuthUser>("/api/auth/me", { method: "GET" }, token),

  lookupCommission: (url: string, token: string) =>
    requestJson<CommissionResult>(
      "/api/tools/commission",
      {
        method: "POST",
        body: JSON.stringify({ url }),
      },
      token
    ),

  createShortLink: (originalUrl: string, token: string, subId?: string) =>
    requestJson<ShortLinkCreateResponse>(
      "/api/tools/short-link",
      {
        method: "POST",
        body: JSON.stringify({
          original_url: originalUrl,
          sub_id: subId,
        }),
      },
      token
    ),

  pushLiveCartItems: (items: LiveCartPushItem[], token: string) =>
    requestJson<Array<{ id: string }>>(
      "/api/live/items",
      {
        method: "POST",
        body: JSON.stringify({ items }),
      },
      token
    ),
};
