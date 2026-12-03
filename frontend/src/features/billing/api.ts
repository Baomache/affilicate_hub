import { apiRequest } from "@/lib/api-client";
import type {
  PackageType,
  PaymentOrder,
  PaymentStatusResult,
} from "@/features/billing/types";

export const paymentApi = {
  createOrder: (package_type: PackageType) =>
    apiRequest<PaymentOrder>("/api/payment/create-order", {
      method: "POST",
      body: JSON.stringify({ package_type }),
    }),

  getStatus: (paymentCode: string) =>
    apiRequest<PaymentStatusResult>(`/api/payment/status/${encodeURIComponent(paymentCode)}`),
};
