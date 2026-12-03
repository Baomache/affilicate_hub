import { Chrome } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function GoogleOAuthButton() {
  const [hint, setHint] = useState<string | null>(null);
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  const handleGoogleClick = () => {
    if (!googleClientId) {
      setHint("Vui lòng cấu hình VITE_GOOGLE_CLIENT_ID để kích hoạt Google Identity Services.");
      return;
    }
    setHint("Sẵn sàng kết nối Google Sign-In SDK (POST /api/auth/google).");
  };

  return (
    <div className="space-y-1.5">
      <Button type="button" variant="outline" className="w-full" onClick={handleGoogleClick}>
        <Chrome className="h-4 w-4" />
        Tiếp tục với Google
      </Button>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
