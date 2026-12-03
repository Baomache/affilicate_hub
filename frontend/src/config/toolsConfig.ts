import {
  BadgePercent,
  Calculator,
  ExternalLink,
  Link2,
  type LucideIcon,
} from "lucide-react";

export const TOOL_CATEGORIES = [
  "Tất cả",
  "Link",
  "Báo cáo",
  "Live",
  "Video",
  "Voucher & Giá",
] as const;

export type ToolCategory = (typeof TOOL_CATEGORIES)[number];
export type ToolFilterableCategory = Exclude<ToolCategory, "Tất cả">;
export type ToolStatusBadge = "FREE" | "VIP" | "NEW" | "HOT";

export interface ToolItem {
  id: string;
  name: string;
  description: string;
  category: ToolFilterableCategory;
  badges: ToolStatusBadge[];
  isVip: boolean;
  icon: LucideIcon;
  route: string;
}

export const TOOLS_CONFIG: ToolItem[] = [
  {
    id: "get-original-link",
    name: "Lấy link gốc",
    description: "Giải mã link rút gọn Shopee về URL gốc sản phẩm chỉ trong 1 giây.",
    category: "Link",
    badges: ["FREE", "HOT"],
    isVip: false,
    icon: ExternalLink,
    route: "/tools/clean-link",
  },
  {
    id: "create-short-link",
    name: "Tạo link rút gọn",
    description: "Tạo shortlink Affiliate gắn SubID đo lường lượt click realtime.",
    category: "Link",
    badges: ["FREE", "NEW"],
    isVip: false,
    icon: Link2,
    route: "/links",
  },
  {
    id: "shopee-commission-lookup",
    name: "Tra cứu hoa hồng Shopee",
    description: "Kiểm tra tỷ lệ hoa hồng, thưởng thêm và nhãn sản phẩm Shopee.",
    category: "Voucher & Giá",
    badges: ["VIP", "HOT"],
    isVip: true,
    icon: BadgePercent,
    route: "/tools/commission",
  },
  {
    id: "pit-tax-2026",
    name: "Tính Thuế TNCN 2026",
    description: "Ước tính nhanh thuế thu nhập cá nhân KOL/Affiliate theo biểu thuế 2026.",
    category: "Báo cáo",
    badges: ["FREE", "NEW"],
    isVip: false,
    icon: Calculator,
    route: "/tools/tax-calculator",
  },
];
