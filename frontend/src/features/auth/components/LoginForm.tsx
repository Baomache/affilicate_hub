import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { GoogleOAuthButton } from "@/features/auth/components/GoogleOAuthButton";
import { useAuth } from "@/features/auth/hooks/useAuth";

export function LoginForm() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { loginWithCredentials, registerAccount, loading, error } = useAuth();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (mode === "login") {
      void loginWithCredentials(email, password);
    } else {
      void registerAccount(email, fullName, password);
    }
  };

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="text-xl">
          {mode === "login" ? "Đăng nhập AffiliateHub" : "Tạo tài khoản mới"}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {mode === "login"
            ? "Quản lý LiveTag, link rút gọn & doanh thu Shopee"
            : "Nhận ngay 10.000 điểm trải nghiệm miễn phí"}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "register" ? (
            <Input
              type="text"
              placeholder="Họ và tên"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              minLength={2}
              required
            />
          ) : null}
          <Input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Input
            type="password"
            placeholder="Mật khẩu (tối thiểu 8 ký tự)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
          />
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading
              ? "Đang xử lý..."
              : mode === "login"
                ? "Đăng nhập"
                : "Đăng ký & nhận 10.000 điểm"}
          </Button>
        </form>

        <div className="relative my-2">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-card px-2 text-muted-foreground">Hoặc</span>
          </div>
        </div>

        <GoogleOAuthButton />

        <div className="text-center text-sm text-muted-foreground">
          {mode === "login" ? (
            <>
              Chưa có tài khoản?{" "}
              <button
                type="button"
                className="font-medium text-primary hover:underline"
                onClick={() => setMode("register")}
              >
                Đăng ký ngay
              </button>
            </>
          ) : (
            <>
              Đã có tài khoản?{" "}
              <button
                type="button"
                className="font-medium text-primary hover:underline"
                onClick={() => setMode("login")}
              >
                Đăng nhập
              </button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
