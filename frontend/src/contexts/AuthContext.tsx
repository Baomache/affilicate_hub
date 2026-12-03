import * as React from "react";
import { authApi } from "@/features/auth/api";
import type { AuthUser, LoginPayload, RegisterPayload } from "@/features/auth/types";

const ACCESS_TOKEN_KEY = "access_token";

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (payload: LoginPayload) => Promise<void>;
  register: (payload: RegisterPayload) => Promise<void>;
  loginWithGoogle: (idToken: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => void;
}

const AuthContext = React.createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = React.useState<string | null>(() =>
    localStorage.getItem(ACCESS_TOKEN_KEY)
  );
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = React.useState<boolean>(() =>
    Boolean(localStorage.getItem(ACCESS_TOKEN_KEY))
  );

  const persistSession = React.useCallback((accessToken: string, nextUser: AuthUser) => {
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    setToken(accessToken);
    setUser(nextUser);
  }, []);

  const logout = React.useCallback(() => {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const refreshUser = React.useCallback(async () => {
    const storedToken = localStorage.getItem(ACCESS_TOKEN_KEY);
    if (!storedToken) {
      setUser(null);
      setToken(null);
      setIsLoading(false);
      return;
    }

    try {
      const me = await authApi.me();
      setToken(storedToken);
      setUser(me);
    } catch {
      // Token invalid or expired -> clear stale session
      localStorage.removeItem(ACCESS_TOKEN_KEY);
      setToken(null);
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = React.useCallback(
    async (payload: LoginPayload) => {
      const data = await authApi.login(payload);
      persistSession(data.access_token, data.user);
    },
    [persistSession]
  );

  const register = React.useCallback(
    async (payload: RegisterPayload) => {
      const data = await authApi.register(payload);
      persistSession(data.access_token, data.user);
    },
    [persistSession]
  );

  const loginWithGoogle = React.useCallback(
    async (idToken: string) => {
      const data = await authApi.googleLogin(idToken);
      persistSession(data.access_token, data.user);
    },
    [persistSession]
  );

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isAuthenticated: Boolean(user && token),
      isLoading,
      login,
      register,
      loginWithGoogle,
      refreshUser,
      logout,
    }),
    [user, token, isLoading, login, register, loginWithGoogle, refreshUser, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuthContext must be used inside AuthProvider");
  }
  return ctx;
}
