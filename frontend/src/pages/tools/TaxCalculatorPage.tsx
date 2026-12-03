import {
  Building2,
  Calculator,
  CheckCircle2,
  Download,
  Info,
  RotateCcw,
  User,
} from "lucide-react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  buildHouseholdTaxCsv,
  buildIndividualTaxCsv,
  calculateHouseholdBusinessTax,
  calculateIndividualPit,
  DEFAULT_DEPENDENT_DEDUCTION_2026,
  DEFAULT_SELF_DEDUCTION_2026,
  downloadCsvFile,
  HKD_PIT_RATE,
  HKD_VAT_RATE,
  type HouseholdPeriod,
  type TaxMode,
} from "@/features/tools/taxCalculator";
import { cn, formatCurrencyVND } from "@/lib/utils";

function parseNumericInput(raw: string): number {
  const digits = raw.replace(/[^\d]/g, "");
  return digits ? Number(digits) : 0;
}

export function TaxCalculatorPage() {
  const [mode, setMode] = useState<TaxMode>("individual");

  // Mode 1: Cá nhân làm Affiliate
  const [shopeeIncome, setShopeeIncome] = useState(25_000_000);
  const [tiktokIncome, setTiktokIncome] = useState(15_000_000);
  const [dependents, setDependents] = useState(1);
  const [selfDeduction, setSelfDeduction] = useState(DEFAULT_SELF_DEDUCTION_2026);
  const [dependentDeduction, setDependentDeduction] = useState(DEFAULT_DEPENDENT_DEDUCTION_2026);
  const [monthsInYear, setMonthsInYear] = useState(12);
  const [applyWithholdingOver2M, setApplyWithholdingOver2M] = useState(true);

  // Mode 2: Hộ kinh doanh (Sổ doanh thu S1a)
  const [hkdRevenue, setHkdRevenue] = useState(100_000_000);
  const [hkdPeriod, setHkdPeriod] = useState<HouseholdPeriod>("month");

  const individualInput = useMemo(
    () => ({
      shopeeMonthlyIncome: shopeeIncome,
      tiktokMonthlyIncome: tiktokIncome,
      dependents,
      selfDeductionMonthly: selfDeduction,
      dependentDeductionMonthly: dependentDeduction,
      monthsInYear,
      applyWithholdingOver2M,
    }),
    [
      shopeeIncome,
      tiktokIncome,
      dependents,
      selfDeduction,
      dependentDeduction,
      monthsInYear,
      applyWithholdingOver2M,
    ]
  );

  const individualResult = useMemo(
    () => calculateIndividualPit(individualInput),
    [individualInput]
  );

  const householdResult = useMemo(
    () =>
      calculateHouseholdBusinessTax({
        affiliateRevenue: hkdRevenue,
        period: hkdPeriod,
        vatRatePercent: HKD_VAT_RATE * 100,
        pitRatePercent: HKD_PIT_RATE * 100,
      }),
    [hkdRevenue, hkdPeriod]
  );

  const handleReset2026Defaults = () => {
    setSelfDeduction(DEFAULT_SELF_DEDUCTION_2026);
    setDependentDeduction(DEFAULT_DEPENDENT_DEDUCTION_2026);
  };

  const handleExportCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    if (mode === "individual") {
      const csv = buildIndividualTaxCsv(individualInput, individualResult);
      downloadCsvFile(`thue-tncn-2026-ca-nhan-${today}.csv`, csv);
      return;
    }
    const csv = buildHouseholdTaxCsv(householdResult);
    downloadCsvFile(`so-doanh-thu-s1a-hkd-${today}.csv`, csv);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Tính Thuế TNCN 2026 cho KOL/KOC Affiliate"
        description="Ước tính nhanh thuế tạm khấu trừ, quyết toán lũy tiến 5 bậc 2026 hoặc tính thuế Hộ kinh doanh theo Sổ doanh thu S1a."
        action={
          <Button type="button" onClick={handleExportCsv} className="gap-2">
            <Download className="h-4 w-4" />
            Xuất bảng tính CSV / Excel
          </Button>
        }
      />

      {/* Mode Selector Tabs */}
      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setMode("individual")}
          className={cn(
            "flex items-start gap-3 rounded-xl border p-4 text-left transition-all",
            mode === "individual"
              ? "border-primary bg-primary/5 ring-1 ring-primary"
              : "bg-card hover:bg-muted/40"
          )}
        >
          <div
            className={cn(
              "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
              mode === "individual"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground"
            )}
          >
            <User className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold">Cá nhân làm Affiliate</span>
              <Badge variant="secondary" className="text-[10px]">
                Khấu trừ 10% + Quyết toán
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Tính phần tạm khấu trừ tại nguồn (≥ 2 triệu) &amp; quyết toán cuối năm theo biểu 5 bậc 2026.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMode("household")}
          className={cn(
            "flex items-start gap-3 rounded-xl border p-4 text-left transition-all",
            mode === "household"
              ? "border-primary bg-primary/5 ring-1 ring-primary"
              : "bg-card hover:bg-muted/40"
          )}
        >
          <div
            className={cn(
              "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
              mode === "household"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground"
            )}
          >
            <Building2 className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold">Hộ kinh doanh (Sổ S1a)</span>
              <Badge variant="secondary" className="text-[10px]">
                5% GTGT + 2% TNCN
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Tính thuế theo tỷ lệ % trực tiếp trên doanh thu dịch vụ môi giới / tiếp thị liên kết.
            </p>
          </div>
        </button>
      </div>

      {/* Mode 1: Cá nhân làm Affiliate */}
      {mode === "individual" ? (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Input Form */}
            <Card className="lg:col-span-5">
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Calculator className="h-4 w-4 text-primary" />
                  Thông số thu nhập &amp; giảm trừ
                </CardTitle>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={handleReset2026Defaults}
                >
                  <RotateCcw className="h-3 w-3" />
                  Chuẩn 2026
                </Button>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Thu nhập Shopee Affiliate / tháng (VNĐ)
                  </label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    value={shopeeIncome.toLocaleString("vi-VN")}
                    onChange={(e) => setShopeeIncome(parseNumericInput(e.target.value))}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Thu nhập TikTok Affiliate / tháng (VNĐ)
                  </label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    value={tiktokIncome.toLocaleString("vi-VN")}
                    onChange={(e) => setTiktokIncome(parseNumericInput(e.target.value))}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Số người phụ thuộc
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={20}
                      value={dependents}
                      onChange={(e) => setDependents(Math.max(0, Number(e.target.value) || 0))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Số tháng trong năm
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={12}
                      value={monthsInYear}
                      onChange={(e) =>
                        setMonthsInYear(Math.min(12, Math.max(1, Number(e.target.value) || 1)))
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 border-t pt-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Giảm trừ bản thân / tháng
                    </label>
                    <Input
                      type="text"
                      inputMode="numeric"
                      value={selfDeduction.toLocaleString("vi-VN")}
                      onChange={(e) => setSelfDeduction(parseNumericInput(e.target.value))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Giảm trừ 1 NPT / tháng
                    </label>
                    <Input
                      type="text"
                      inputMode="numeric"
                      value={dependentDeduction.toLocaleString("vi-VN")}
                      onChange={(e) => setDependentDeduction(parseNumericInput(e.target.value))}
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 rounded-lg border bg-muted/30 p-2.5 text-xs">
                  <input
                    type="checkbox"
                    checked={applyWithholdingOver2M}
                    onChange={(e) => setApplyWithholdingOver2M(e.target.checked)}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                  <span>
                    Tự động tạm khấu trừ 10% cho mỗi nguồn chi trả ≥ 2.000.000đ/lần
                  </span>
                </label>
              </CardContent>
            </Card>

            {/* Summary KPIs */}
            <div className="space-y-4 lg:col-span-7">
              <div className="grid gap-4 sm:grid-cols-2">
                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-muted-foreground">
                      Tổng thu nhập gộp ({monthsInYear} tháng)
                    </p>
                    <p className="mt-1 text-2xl font-bold">
                      {formatCurrencyVND(individualResult.annualGross)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatCurrencyVND(individualResult.monthlyGross)} / tháng
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-muted-foreground">
                      Thuế 10% tạm khấu trừ tại nguồn
                    </p>
                    <p className="mt-1 text-2xl font-bold text-amber-600">
                      {formatCurrencyVND(individualResult.annualWithheldTax)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatCurrencyVND(individualResult.monthlyWithheldTax)} / tháng
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-muted-foreground">
                      Thuế quyết toán lũy tiến ({individualResult.effectiveRatePercent}%)
                    </p>
                    <p className="mt-1 text-2xl font-bold text-primary">
                      {formatCurrencyVND(individualResult.annualProgressiveTax)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Thu nhập tính thuế: {formatCurrencyVND(individualResult.annualTaxableIncome)}
                    </p>
                  </CardContent>
                </Card>

                <Card className="border-emerald-200 bg-emerald-50/50">
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-emerald-800">
                      Tổng thực nhận (Net sau quyết toán)
                    </p>
                    <p className="mt-1 text-2xl font-bold text-emerald-700">
                      {formatCurrencyVND(individualResult.annualFinalNet)}
                    </p>
                    <p className="mt-1 text-xs text-emerald-800/80">
                      Bình quân: {formatCurrencyVND(individualResult.monthlyFinalNet)} / tháng
                    </p>
                  </CardContent>
                </Card>
              </div>

              {/* Settlement Comparison Callout */}
              <Card
                className={cn(
                  individualResult.settlementDelta > 0
                    ? "border-orange-200 bg-orange-50/50"
                    : "border-sky-200 bg-sky-50/50"
                )}
              >
                <CardContent className="flex items-start gap-3 p-4 text-sm">
                  <CheckCircle2
                    className={cn(
                      "mt-0.5 h-5 w-5 shrink-0",
                      individualResult.settlementDelta > 0 ? "text-orange-600" : "text-sky-600"
                    )}
                  />
                  <div>
                    {individualResult.settlementDelta > 0 ? (
                      <>
                        <p className="font-semibold text-orange-950">
                          Dự kiến cần nộp thêm khi quyết toán:{" "}
                          {formatCurrencyVND(individualResult.settlementDelta)}
                        </p>
                        <p className="mt-0.5 text-xs text-orange-900/80">
                          Thuế lũy tiến cuối năm cao hơn số 10% đã tạm khấu trừ tại Shopee/TikTok.
                        </p>
                      </>
                    ) : individualResult.settlementDelta < 0 ? (
                      <>
                        <p className="font-semibold text-sky-950">
                          Dự kiến được hoàn thuế khi quyết toán:{" "}
                          {formatCurrencyVND(Math.abs(individualResult.settlementDelta))}
                        </p>
                        <p className="mt-0.5 text-xs text-sky-900/80">
                          Số tiền 10% đã tạm khấu trừ nhiều hơn nghĩa vụ thuế lũy tiến sau giảm trừ gia cảnh ({formatCurrencyVND(individualResult.annualDeductionTotal)}/năm).
                        </p>
                      </>
                    ) : (
                      <p className="font-semibold text-sky-950">
                        Số thuế tạm khấu trừ khớp hoàn toàn với số thuế quyết toán.
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>

          {/* 5-Bracket Progressive Table */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Bảng bóc tách chi tiết từng bậc thuế (Biểu lũy tiến 5 bậc 2026)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bậc thuế</TableHead>
                    <TableHead>Ngưỡng thu nhập tính thuế/tháng</TableHead>
                    <TableHead className="text-right">Thuế suất</TableHead>
                    <TableHead className="text-right">Thu nhập chịu thuế ở bậc (Năm)</TableHead>
                    <TableHead className="text-right">Thuế phải nộp / tháng</TableHead>
                    <TableHead className="text-right">Thuế phải nộp / năm</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {individualResult.brackets.map((row) => (
                    <TableRow
                      key={row.tier}
                      className={row.annualTaxableSlice > 0 ? "bg-primary/5" : undefined}
                    >
                      <TableCell className="font-medium">{row.label}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {row.monthlyCapLabel}
                      </TableCell>
                      <TableCell className="text-right font-semibold">{row.ratePercent}%</TableCell>
                      <TableCell className="text-right">
                        {formatCurrencyVND(row.annualTaxableSlice)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatCurrencyVND(row.monthlyTaxAmount)}
                      </TableCell>
                      <TableCell className="text-right font-semibold text-primary">
                        {formatCurrencyVND(row.annualTaxAmount)}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/50 font-bold">
                    <TableCell colSpan={3}>Tổng cộng quyết toán ({monthsInYear} tháng)</TableCell>
                    <TableCell className="text-right">
                      {formatCurrencyVND(individualResult.annualTaxableIncome)}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCurrencyVND(individualResult.monthlyProgressiveTax)}
                    </TableCell>
                    <TableCell className="text-right text-primary">
                      {formatCurrencyVND(individualResult.annualProgressiveTax)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      ) : (
        /* Mode 2: Hộ kinh doanh (Sổ doanh thu S1a) */
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Building2 className="h-4 w-4 text-primary" />
                  Khai báo doanh thu (Sổ S1a-HKD)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Kỳ tính doanh thu
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: "month", label: "Theo Tháng" },
                        { id: "quarter", label: "Theo Quý" },
                        { id: "year", label: "Theo Năm" },
                      ] as const
                    ).map((opt) => (
                      <Button
                        key={opt.id}
                        type="button"
                        size="sm"
                        variant={hkdPeriod === opt.id ? "default" : "outline"}
                        onClick={() => setHkdPeriod(opt.id)}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Doanh thu dịch vụ tiếp thị liên kết / kỳ (VNĐ)
                  </label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    value={hkdRevenue.toLocaleString("vi-VN")}
                    onChange={(e) => setHkdRevenue(parseNumericInput(e.target.value))}
                  />
                </div>

                <div className="flex items-start gap-2 rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>
                    Dịch vụ môi giới / tiếp thị liên kết áp dụng tỷ lệ <strong>5% GTGT</strong> +{" "}
                    <strong>2% TNCN</strong> trên doanh thu (tổng 7%). Ghi chép vào Sổ S1a-HKD theo Thông tư 152/2025/TT-BTC.
                  </span>
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
              <Card>
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-muted-foreground">
                    Doanh thu kỳ ({householdResult.periodLabel})
                  </p>
                  <p className="mt-1 text-2xl font-bold">
                    {formatCurrencyVND(householdResult.periodRevenue)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Quy đổi năm: {formatCurrencyVND(householdResult.annualizedRevenue)}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-muted-foreground">
                    Thuế GTGT (5%) + Thuế TNCN (2%)
                  </p>
                  <p className="mt-1 text-2xl font-bold text-primary">
                    {formatCurrencyVND(householdResult.totalTax)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Tổng tỷ lệ thuế: {householdResult.effectiveRatePercent}% doanh thu
                  </p>
                </CardContent>
              </Card>

              <Card className="border-emerald-200 bg-emerald-50/50 sm:col-span-2">
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-emerald-800">
                    Tổng thực nhận (Net sau thuế HKD)
                  </p>
                  <p className="mt-1 text-3xl font-extrabold text-emerald-700">
                    {formatCurrencyVND(householdResult.netRevenue)}
                  </p>
                  <p className="mt-1 text-xs text-emerald-800/80">
                    Bóc tách: GTGT {formatCurrencyVND(householdResult.vatAmount)} · TNCN{" "}
                    {formatCurrencyVND(householdResult.pitAmount)}
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Bảng bóc tách sắc thuế Hộ kinh doanh (Sổ doanh thu S1a)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mã sắc thuế</TableHead>
                    <TableHead>Diễn giải</TableHead>
                    <TableHead className="text-right">Doanh thu tính thuế</TableHead>
                    <TableHead className="text-right">Tỷ lệ</TableHead>
                    <TableHead className="text-right">Tiền thuế phải nộp</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {householdResult.rows.map((row) => (
                    <TableRow key={row.code}>
                      <TableCell>
                        <Badge variant="outline" className="font-mono">
                          {row.code}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell className="text-right">
                        {formatCurrencyVND(row.taxBase)}
                      </TableCell>
                      <TableCell className="text-right font-semibold">{row.ratePercent}%</TableCell>
                      <TableCell className="text-right font-semibold text-primary">
                        {formatCurrencyVND(row.taxAmount)}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/50 font-bold">
                    <TableCell colSpan={3}>Tổng cộng nghĩa vụ thuế &amp; Thực nhận Net</TableCell>
                    <TableCell className="text-right">
                      {householdResult.effectiveRatePercent}%
                    </TableCell>
                    <TableCell className="text-right text-primary">
                      {formatCurrencyVND(householdResult.totalTax)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
