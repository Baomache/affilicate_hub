import { apiRequest } from "@/lib/api-client";
import type {
  AuthTokenResponse,
  AuthUser,
  LoginPayload,
  RegisterPayload,
} from "@/features/auth/types";

export const authApi = {
  register: (payload: RegisterPayload) =>
    apiRequest<AuthTokenResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  login: (payload: LoginPayload) =>
    apiRequest<AuthTokenResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  googleLogin: (credential: string) =>
    apiRequest<AuthTokenResponse>("/api/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential }),
    }),

  me: () => apiRequest<AuthUser>("/api/auth/me"),
};
