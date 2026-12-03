import {
  BadgePercent,
  Calculator,
  ExternalLink,
  Film,
  Hash,
  Link2,
  MessageSquareQuote,
  Radio,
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
  {
    id: "live-cart-manager",
    name: "Quản lý Giỏ hàng LiveTag",
    description:
      "Tạo phiên Live, dán hàng loạt link Shopee, sắp xếp thứ tự ghim, ghi chú giá sale/quà và nhận dữ liệu trực tiếp từ Extension.",
    category: "Live",
    badges: ["FREE", "NEW"],
    isVip: false,
    icon: Radio,
    route: "/tools/live-cart",
  },
  {
    id: "live-script-generator",
    name: "Tạo Kịch bản & Thông báo Ghim Live",
    description:
      "Sinh tự động kịch bản chốt đơn 30 giây theo công thức Hook-Offer-CTA kèm bộ câu ghim bình luận hút mắt xem.",
    category: "Live",
    badges: ["VIP", "HOT"],
    isVip: true,
    icon: MessageSquareQuote,
    route: "/tools/live-script",
  },
  {
    id: "video-no-watermark",
    name: "Tải Video Shopee / TikTok Không Logo",
    description:
      "Lấy thông tin video và link tải MP4 không dính watermark từ Shopee Video hoặc TikTok (10 điểm/lần, VIP miễn phí).",
    category: "Video",
    badges: ["FREE", "HOT"],
    isVip: false,
    icon: Film,
    route: "/tools/video-downloader",
  },
  {
    id: "shopee-video-caption",
    name: "Tạo Caption & Hashtag Shopee Video",
    description:
      "Sinh nhanh 3 mẫu tiêu đề bắt trend, mô tả giữ chân người xem và bộ hashtag chuẩn đề xuất Shopee Video.",
    category: "Video",
    badges: ["FREE", "NEW"],
    isVip: false,
    icon: Hash,
    route: "/tools/video-caption",
  },
];
