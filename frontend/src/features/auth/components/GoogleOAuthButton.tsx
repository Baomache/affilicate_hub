import { type CredentialResponse, GoogleLogin } from "@react-oauth/google";
import { Chrome } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/hooks/useAuth";

export function GoogleOAuthButton() {
  const { loginWithGoogleAndRedirect, error: authError } = useAuth();
  const [localError, setLocalError] = useState<string | null>(null);
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  const handleSuccess = (credentialResponse: CredentialResponse) => {
    if (!credentialResponse.credential) {
      setLocalError("Không nhận được Google ID token (credential).");
      return;
    }
    setLocalError(null);
    void loginWithGoogleAndRedirect(credentialResponse.credential);
  };

  if (!googleClientId) {
    return (
      <div className="space-y-1.5">
        <Button type="button" variant="outline" className="w-full" disabled>
          <Chrome className="h-4 w-4" />
          Đăng nhập với Google
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Cấu hình <code>VITE_GOOGLE_CLIENT_ID</code> trong <code>.env</code> để kích hoạt nút Google Sign-In.
        </p>
      </div>
    );
  }

  const displayError = localError || authError;

  return (
    <div className="space-y-2">
      <div className="flex justify-center">
        <GoogleLogin
          onSuccess={handleSuccess}
          onError={() => setLocalError("Xác thực Google thất bại hoặc đã bị hủy.")}
          theme="outline"
          size="large"
          text="continue_with"
          shape="rectangular"
        />
      </div>
      {displayError ? (
        <p className="text-center text-xs text-destructive">{displayError}</p>
      ) : null}
    </div>
  );
}
