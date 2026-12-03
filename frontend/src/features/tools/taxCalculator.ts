export type TaxMode = "individual" | "household";
export type HouseholdPeriod = "month" | "quarter" | "year";

export const DEFAULT_SELF_DEDUCTION_2026 = 15_500_000;
export const DEFAULT_DEPENDENT_DEDUCTION_2026 = 6_200_000;
export const WITHHOLDING_THRESHOLD_VND = 2_000_000;
export const WITHHOLDING_RATE = 0.1;

export const HKD_VAT_RATE = 0.05; // 5% GTGT dịch vụ môi giới / tiếp thị liên kết
export const HKD_PIT_RATE = 0.02; // 2% TNCN dịch vụ môi giới / tiếp thị liên kết

export interface TaxBracketDefinition {
  tier: number;
  label: string;
  minMonthly: number;
  maxMonthly: number | null;
  rate: number;
}

/** Biểu thuế lũy tiến từng phần 5 bậc áp dụng cho kỳ tính thuế 2026 */
export const PIT_BRACKETS_2026: TaxBracketDefinition[] = [
  { tier: 1, label: "Bậc 1: Đến 10 triệu/tháng", minMonthly: 0, maxMonthly: 10_000_000, rate: 0.05 },
  {
    tier: 2,
    label: "Bậc 2: Trên 10 - 30 triệu/tháng",
    minMonthly: 10_000_000,
    maxMonthly: 30_000_000,
    rate: 0.1,
  },
  {
    tier: 3,
    label: "Bậc 3: Trên 30 - 60 triệu/tháng",
    minMonthly: 30_000_000,
    maxMonthly: 60_000_000,
    rate: 0.2,
  },
  {
    tier: 4,
    label: "Bậc 4: Trên 60 - 100 triệu/tháng",
    minMonthly: 60_000_000,
    maxMonthly: 100_000_000,
    rate: 0.3,
  },
  {
    tier: 5,
    label: "Bậc 5: Trên 100 triệu/tháng",
    minMonthly: 100_000_000,
    maxMonthly: null,
    rate: 0.35,
  },
];

export interface IndividualTaxInput {
  shopeeMonthlyIncome: number;
  tiktokMonthlyIncome: number;
  dependents: number;
  selfDeductionMonthly: number;
  dependentDeductionMonthly: number;
  monthsInYear: number;
  applyWithholdingOver2M: boolean;
}

export interface TaxBracketBreakdownRow {
  tier: number;
  label: string;
  ratePercent: number;
  monthlyCapLabel: string;
  annualTaxableSlice: number;
  annualTaxAmount: number;
  monthlyTaxAmount: number;
}

export interface IndividualTaxResult {
  monthlyGross: number;
  annualGross: number;
  monthlyWithheldTax: number;
  annualWithheldTax: number;
  monthlyNetAfterWithholding: number;
  monthlyDeductionTotal: number;
  annualDeductionTotal: number;
  monthlyTaxableIncome: number;
  annualTaxableIncome: number;
  annualProgressiveTax: number;
  monthlyProgressiveTax: number;
  settlementDelta: number; // > 0: phải nộp thêm; < 0: được hoàn thuế
  annualFinalNet: number;
  monthlyFinalNet: number;
  effectiveRatePercent: number;
  brackets: TaxBracketBreakdownRow[];
}

export interface HouseholdTaxInput {
  affiliateRevenue: number;
  period: HouseholdPeriod;
  vatRatePercent: number;
  pitRatePercent: number;
}

export interface HouseholdBreakdownRow {
  code: string;
  name: string;
  taxBase: number;
  ratePercent: number;
  taxAmount: number;
}

export interface HouseholdTaxResult {
  period: HouseholdPeriod;
  periodLabel: string;
  periodRevenue: number;
  annualizedRevenue: number;
  vatAmount: number;
  pitAmount: number;
  totalTax: number;
  netRevenue: number;
  effectiveRatePercent: number;
  rows: HouseholdBreakdownRow[];
}

function clampNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function formatBracketRangeLabel(bracket: TaxBracketDefinition): string {
  if (bracket.maxMonthly === null) {
    return `Trên ${(bracket.minMonthly / 1_000_000).toLocaleString("vi-VN")} tr`;
  }
  if (bracket.minMonthly === 0) {
    return `Đến ${(bracket.maxMonthly / 1_000_000).toLocaleString("vi-VN")} tr`;
  }
  return `Trên ${(bracket.minMonthly / 1_000_000).toLocaleString("vi-VN")} - ${(
    bracket.maxMonthly / 1_000_000
  ).toLocaleString("vi-VN")} tr`;
}

export function calculateIndividualPit(input: IndividualTaxInput): IndividualTaxResult {
  const shopee = clampNonNegative(input.shopeeMonthlyIncome);
  const tiktok = clampNonNegative(input.tiktokMonthlyIncome);
  const dependents = Math.max(0, Math.floor(input.dependents || 0));
  const selfDeduction = clampNonNegative(input.selfDeductionMonthly);
  const depDeduction = clampNonNegative(input.dependentDeductionMonthly);
  const months = Math.min(12, Math.max(1, Math.floor(input.monthsInYear || 12)));

  const monthlyGross = shopee + tiktok;
  const annualGross = monthlyGross * months;

  // Khấu trừ 10% tại nguồn với từng khoản chi trả >= 2.000.000 VNĐ
  let monthlyWithheldTax = 0;
  if (input.applyWithholdingOver2M) {
    if (shopee >= WITHHOLDING_THRESHOLD_VND) {
      monthlyWithheldTax += Math.round(shopee * WITHHOLDING_RATE);
    }
    if (tiktok >= WITHHOLDING_THRESHOLD_VND) {
      monthlyWithheldTax += Math.round(tiktok * WITHHOLDING_RATE);
    }
  }
  const annualWithheldTax = monthlyWithheldTax * months;
  const monthlyNetAfterWithholding = Math.max(0, monthlyGross - monthlyWithheldTax);

  const monthlyDeductionTotal = selfDeduction + dependents * depDeduction;
  const annualDeductionTotal = monthlyDeductionTotal * months;

  const annualTaxableIncome = Math.max(0, annualGross - annualDeductionTotal);
  const monthlyTaxableIncome = Math.round(annualTaxableIncome / months);

  let annualProgressiveTax = 0;
  const brackets: TaxBracketBreakdownRow[] = PIT_BRACKETS_2026.map((bracket) => {
    const annualMin = bracket.minMonthly * months;
    const annualMax = bracket.maxMonthly !== null ? bracket.maxMonthly * months : null;

    let slice = 0;
    if (annualTaxableIncome > annualMin) {
      const upperBound = annualMax !== null ? Math.min(annualTaxableIncome, annualMax) : annualTaxableIncome;
      slice = Math.max(0, upperBound - annualMin);
    }

    const taxForTier = Math.round(slice * bracket.rate);
    annualProgressiveTax += taxForTier;

    return {
      tier: bracket.tier,
      label: bracket.label,
      ratePercent: Math.round(bracket.rate * 100),
      monthlyCapLabel: formatBracketRangeLabel(bracket),
      annualTaxableSlice: slice,
      annualTaxAmount: taxForTier,
      monthlyTaxAmount: Math.round(taxForTier / months),
    };
  });

  const monthlyProgressiveTax = Math.round(annualProgressiveTax / months);
  const settlementDelta = annualProgressiveTax - annualWithheldTax;
  const annualFinalNet = Math.max(0, annualGross - annualProgressiveTax);
  const monthlyFinalNet = Math.round(annualFinalNet / months);
  const effectiveRatePercent =
    annualGross > 0 ? Number(((annualProgressiveTax / annualGross) * 100).toFixed(2)) : 0;

  return {
    monthlyGross,
    annualGross,
    monthlyWithheldTax,
    annualWithheldTax,
    monthlyNetAfterWithholding,
    monthlyDeductionTotal,
    annualDeductionTotal,
    monthlyTaxableIncome,
    annualTaxableIncome,
    annualProgressiveTax,
    monthlyProgressiveTax,
    settlementDelta,
    annualFinalNet,
    monthlyFinalNet,
    effectiveRatePercent,
    brackets,
  };
}

export function calculateHouseholdBusinessTax(input: HouseholdTaxInput): HouseholdTaxResult {
  const revenue = clampNonNegative(input.affiliateRevenue);
  const vatRate = clampNonNegative(input.vatRatePercent) / 100;
  const pitRate = clampNonNegative(input.pitRatePercent) / 100;

  const multiplier = input.period === "month" ? 12 : input.period === "quarter" ? 4 : 1;
  const periodLabel =
    input.period === "month" ? "Tháng" : input.period === "quarter" ? "Quý" : "Năm";

  const vatAmount = Math.round(revenue * vatRate);
  const pitAmount = Math.round(revenue * pitRate);
  const totalTax = vatAmount + pitAmount;
  const netRevenue = Math.max(0, revenue - totalTax);
  const effectiveRatePercent =
    revenue > 0 ? Number(((totalTax / revenue) * 100).toFixed(2)) : 0;

  const rows: HouseholdBreakdownRow[] = [
    {
      code: "GTGT",
      name: "Thuế Giá trị gia tăng (GTGT) - Dịch vụ môi giới / Affiliate",
      taxBase: revenue,
      ratePercent: input.vatRatePercent,
      taxAmount: vatAmount,
    },
    {
      code: "TNCN",
      name: "Thuế Thu nhập cá nhân (TNCN) - Dịch vụ môi giới / Affiliate",
      taxBase: revenue,
      ratePercent: input.pitRatePercent,
      taxAmount: pitAmount,
    },
  ];

  return {
    period: input.period,
    periodLabel,
    periodRevenue: revenue,
    annualizedRevenue: revenue * multiplier,
    vatAmount,
    pitAmount,
    totalTax,
    netRevenue,
    effectiveRatePercent,
    rows,
  };
}

function escapeCsvCell(raw: string | number): string {
  const str = String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsvLines(rows: Array<Array<string | number>>): string {
  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");
}

export function buildIndividualTaxCsv(
  input: IndividualTaxInput,
  result: IndividualTaxResult
): string {
  const rows: Array<Array<string | number>> = [
    ["BÁO CÁO TÍNH THUẾ TNCN 2026 - CÁ NHÂN LÀM AFFILIATE"],
    ["Ngày xuất báo cáo", new Date().toLocaleString("vi-VN")],
    [],
    ["1. THÔNG SỐ ĐẦU VÀO", "Giá trị (VNĐ / Số lượng)"],
    ["Thu nhập Shopee / tháng", input.shopeeMonthlyIncome],
    ["Thu nhập TikTok / tháng", input.tiktokMonthlyIncome],
    ["Số tháng tính quyết toán", input.monthsInYear],
    ["Số người phụ thuộc", input.dependents],
    ["Giảm trừ bản thân / tháng", input.selfDeductionMonthly],
    ["Giảm trừ người phụ thuộc / tháng", input.dependentDeductionMonthly],
    [],
    ["2. TỔNG HỢP KẾT QUẢ", "Theo tháng (VNĐ)", "Cả năm (VNĐ)"],
    ["Tổng thu nhập gộp (Gross)", result.monthlyGross, result.annualGross],
    ["Tạm khấu trừ 10% tại nguồn", result.monthlyWithheldTax, result.annualWithheldTax],
    ["Tổng giảm trừ gia cảnh", result.monthlyDeductionTotal, result.annualDeductionTotal],
    ["Thu nhập tính thuế", result.monthlyTaxableIncome, result.annualTaxableIncome],
    ["Thuế TNCN theo biểu lũy tiến 2026", result.monthlyProgressiveTax, result.annualProgressiveTax],
    [
      result.settlementDelta > 0
        ? "Số thuế cần nộp thêm khi quyết toán"
        : "Số thuế dự kiến được hoàn lại",
      "-",
      Math.abs(result.settlementDelta),
    ],
    ["Tổng thực nhận (Net)", result.monthlyFinalNet, result.annualFinalNet],
    [],
    ["3. BÓC TÁCH CHI TIẾT TỪNG BẬC THUẾ (BIỂU 5 BẬC 2026)"],
    [
      "Bậc thuế",
      "Ngưỡng tháng",
      "Thuế suất (%)",
      "Thu nhập chịu thuế ở bậc (Năm)",
      "Tiền thuế phải nộp (Tháng)",
      "Tiền thuế phải nộp (Năm)",
    ],
    ...result.brackets.map((b) => [
      b.label,
      b.monthlyCapLabel,
      `${b.ratePercent}%`,
      b.annualTaxableSlice,
      b.monthlyTaxAmount,
      b.annualTaxAmount,
    ]),
  ];

  return toCsvLines(rows);
}

export function buildHouseholdTaxCsv(result: HouseholdTaxResult): string {
  const rows: Array<Array<string | number>> = [
    ["SỔ DOANH THU S1A-HKD & TÍNH THUẾ HỘ KINH DOANH AFFILIATE 2026"],
    ["Ngày xuất hồ sơ", new Date().toLocaleString("vi-VN")],
    ["Kỳ kê khai", result.periodLabel],
    [],
    ["1. TỔNG HỢP DOANH THU & THỰC NHẬN", "Số tiền (VNĐ)"],
    [`Doanh thu kỳ (${result.periodLabel})`, result.periodRevenue],
    ["Doanh thu quy đổi 12 tháng", result.annualizedRevenue],
    ["Thuế GTGT phải nộp (5%)", result.vatAmount],
    ["Thuế TNCN phải nộp (2%)", result.pitAmount],
    ["Tổng thuế phải nộp", result.totalTax],
    ["Tổng thực nhận (Net)", result.netRevenue],
    [],
    ["2. BÓC TÁCH CHI TIẾT SẮC THUẾ (MẪU S1A-HKD)"],
    ["Mã sắc thuế", "Diễn giải", "Doanh thu tính thuế (VNĐ)", "Tỷ lệ (%)", "Tiền thuế (VNĐ)"],
    ...result.rows.map((r) => [
      r.code,
      r.name,
      r.taxBase,
      `${r.ratePercent}%`,
      r.taxAmount,
    ]),
  ];

  return toCsvLines(rows);
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([`\uFEFF${csvContent}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
