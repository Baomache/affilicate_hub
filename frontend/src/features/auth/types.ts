export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  points_balance: number;
  vip_expires_at: string | null;
  is_vip: boolean;
  created_at: string;
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  email: string;
  full_name: string;
  password: string;
}
