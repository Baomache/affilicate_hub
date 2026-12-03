import { Navigate, Route, Routes } from "react-router-dom";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { AnalyticsPage } from "@/pages/AnalyticsPage";
import { BillingPage } from "@/pages/BillingPage";
import { CleanLinkPage } from "@/pages/CleanLinkPage";
import { CommissionLookupPage } from "@/pages/CommissionLookupPage";
import { HomePage } from "@/pages/HomePage";
import { LinksPage } from "@/pages/LinksPage";
import { LoginPage } from "@/pages/LoginPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { LiveCartPage } from "@/pages/tools/LiveCartPage";
import { LiveScriptPage } from "@/pages/tools/LiveScriptPage";
import { TaxCalculatorPage } from "@/pages/tools/TaxCalculatorPage";
import { VideoCaptionPage } from "@/pages/tools/VideoCaptionPage";
import { VideoDownloaderPage } from "@/pages/tools/VideoDownloaderPage";

export function AppRouter() {
  return (
    <Routes>
      <Route element={<AuthLayout />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>

      <Route element={<DashboardLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/tools/clean-link" element={<CleanLinkPage />} />
        <Route path="/tools/short-link" element={<LinksPage />} />
        <Route path="/tools/commission" element={<CommissionLookupPage />} />
        <Route path="/tools/tax-calculator" element={<TaxCalculatorPage />} />
        <Route path="/tools/live-cart" element={<LiveCartPage />} />
        <Route path="/tools/live-script" element={<LiveScriptPage />} />
        <Route path="/tools/video-downloader" element={<VideoDownloaderPage />} />
        <Route path="/tools/video-caption" element={<VideoCaptionPage />} />
        <Route path="/live" element={<Navigate to="/?category=Live" replace />} />
        <Route path="/video" element={<Navigate to="/?category=Video" replace />} />
        <Route path="/links" element={<LinksPage />} />
        <Route path="/shopee" element={<CommissionLookupPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/billing" element={<BillingPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
