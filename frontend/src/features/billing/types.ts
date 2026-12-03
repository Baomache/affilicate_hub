export type PackageType = "VIP_1M" | "VIP_1Y" | "POINTS_50K";
export type TransactionStatus = "PENDING" | "PAID" | "EXPIRED";

export interface PaymentOrder {
  payment_code: string;
  package_type: PackageType;
  package_name: string;
  amount_vnd: number;
  status: TransactionStatus;
  qr_url: string;
  bank_id: string;
  account_number: string;
  account_name: string;
  transfer_content: string;
  created_at: string;
}

export interface PaymentStatusResult {
  payment_code: string;
  package_type: string;
  amount_vnd: number;
  status: TransactionStatus;
  created_at: string;
}
