import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthContext } from "@/contexts/AuthContext";

export function useAuth() {
  const navigate = useNavigate();
  const auth = useAuthContext();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (email: string, password: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await auth.login({ email, password });
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đăng nhập thất bại");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (email: string, fullName: string, password: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await auth.register({ email, full_name: fullName, password });
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đăng ký thất bại");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async (credential: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await auth.loginWithGoogle(credential);
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đăng nhập Google thất bại");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = () => {
    auth.logout();
    navigate("/login");
  };

  return {
    ...auth,
    loading: submitting,
    error,
    loginWithCredentials: handleLogin,
    registerAccount: handleRegister,
    loginWithGoogleAndRedirect: handleGoogleLogin,
    logoutAndRedirect: handleLogout,
  };
}
