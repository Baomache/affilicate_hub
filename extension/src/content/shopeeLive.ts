import { DASHBOARD_BASE_URL } from "@/lib/api";
import { extensionStorage } from "@/lib/storage";
import type { ExtensionMessage } from "@/lib/types";

const FLOAT_BTN_HOST_ID = "affiliatehub-live-float-btn-host";
const MODAL_HOST_ID = "affiliatehub-live-modal-host";
const INTERCEPTOR_SOURCE = "AFFILIATEHUB_LIVE_INTERCEPTOR";

export interface CapturedLiveItem {
  key: string;
  shopId: number;
  itemId: number;
  name: string;
  priceVnd: number;
  commissionRatePercent: number;
  estimatedCommissionVnd: number;
  stock: number | null;
  isSoldOut: boolean;
  cleanUrl: string;
}

interface FilterState {
  searchText: string;
  minPrice: number | null;
  maxPrice: number | null;
  minCommissionPercent: number | null;
  excludeSoldOut: boolean;
  deduplicate: boolean;
}

const capturedRawItems: CapturedLiveItem[] = [];
let floatCountBadgeEl: HTMLElement | null = null;
let modalBodyRefreshFn: (() => void) | null = null;

// ---------------------------------------------------------------------------
// 1. Parse & normalize Shopee Live JSON payloads
// ---------------------------------------------------------------------------

function toNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const cleaned = val.replace(/,/g, "").trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizePriceVnd(raw: unknown): number {
  const num = toNumber(raw);
  if (num === null || num <= 0) return 0;
  // Shopee internal JSON often encodes prices scaled by 100,000
  if (num >= 1_000_000_000 && num % 100_000 === 0) {
    return Math.round(num / 100_000);
  }
  return Math.round(num);
}

function normalizeCommissionRate(raw: unknown): number {
  const num = toNumber(raw);
  if (num === null || num <= 0) return 0;
  if (num <= 1) return Number((num * 100).toFixed(2));
  if (num > 100) return Number((num / 100).toFixed(2));
  return Number(num.toFixed(2));
}

function parseCandidateObject(obj: Record<string, unknown>): CapturedLiveItem | null {
  const itemId = toNumber(obj.item_id ?? obj.itemid ?? obj.itemId);
  const shopId = toNumber(obj.shop_id ?? obj.shopid ?? obj.shopId) ?? 0;
  const rawName = obj.name ?? obj.title ?? obj.product_name ?? obj.productName;

  if (!itemId || itemId <= 0 || typeof rawName !== "string" || !rawName.trim()) {
    return null;
  }

  const priceVnd = normalizePriceVnd(
    obj.price ?? obj.price_min ?? obj.priceMin ?? obj.discount_price ?? obj.min_price
  );
  const commissionRatePercent = normalizeCommissionRate(
    obj.commission_rate ??
      obj.comm_rate ??
      obj.commissionRate ??
      obj.affiliate_commission_rate ??
      obj.max_commission_rate
  );
  const explicitCommission = normalizePriceVnd(obj.commission ?? obj.est_commission);
  const estimatedCommissionVnd =
    explicitCommission > 0
      ? explicitCommission
      : Math.round(priceVnd * (commissionRatePercent / 100));

  const stock = toNumber(obj.stock ?? obj.quantity ?? obj.normal_stock);
  const isSoldOut =
    Boolean(obj.is_sold_out ?? obj.sold_out) ||
    (stock !== null && stock <= 0) ||
    obj.status === 0;

  const cleanUrl =
    shopId > 0
      ? `https://shopee.vn/product/${shopId}/${itemId}`
      : `https://shopee.vn/product/0/${itemId}`;

  return {
    key: `${shopId}_${itemId}`,
    shopId,
    itemId,
    name: rawName.trim(),
    priceVnd,
    commissionRatePercent,
    estimatedCommissionVnd,
    stock,
    isSoldOut,
    cleanUrl,
  };
}

function extractShopeeLiveItems(root: unknown): CapturedLiveItem[] {
  const found: CapturedLiveItem[] = [];
  const stack: Array<{ node: unknown; depth: number }> = [{ node: root, depth: 0 }];
  const visited = new Set<object>();

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || current.depth > 10) continue;
    const { node, depth } = current;

    if (!node || typeof node !== "object") continue;
    if (visited.has(node)) continue;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const entry of node) {
        stack.push({ node: entry, depth: depth + 1 });
      }
      continue;
    }

    const record = node as Record<string, unknown>;
    const candidate = parseCandidateObject(record);
    if (candidate) {
      found.push(candidate);
    }

    for (const val of Object.values(record)) {
      if (val && typeof val === "object") {
        stack.push({ node: val, depth: depth + 1 });
      }
    }
  }

  return found;
}

function getUniqueCount(): number {
  return new Set(capturedRawItems.map((item) => item.key)).size;
}

function updateFloatingCounter(): void {
  if (!floatCountBadgeEl) return;
  floatCountBadgeEl.textContent = String(getUniqueCount());
}

window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window) return;
  const data = event.data as { source?: string; payload?: unknown } | undefined;
  if (!data || data.source !== INTERCEPTOR_SOURCE || !data.payload) return;

  const items = extractShopeeLiveItems(data.payload);
  if (items.length === 0) return;

  capturedRawItems.push(...items);
  updateFloatingCounter();
  modalBodyRefreshFn?.();
});

// ---------------------------------------------------------------------------
// 3. Utilities (Formatting, Clipboard, CSV Export)
// ---------------------------------------------------------------------------

function formatVnd(amount: number): string {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  }).format(amount);
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand("copy");
      textarea.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function escapeCsvCell(raw: string | number): string {
  const str = String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function exportLiveCartCsv(items: CapturedLiveItem[]): void {
  const headers = [
    "STT",
    "Shop ID",
    "Item ID",
    "Tên sản phẩm",
    "Giá bán (VNĐ)",
    "Hoa hồng (%)",
    "Tiền hoa hồng dự kiến (VNĐ)",
    "Tồn kho",
    "Trạng thái",
    "Link sản phẩm",
  ];

  const rows = items.map((item, idx) => [
    idx + 1,
    item.shopId,
    item.itemId,
    item.name,
    item.priceVnd,
    `${item.commissionRatePercent}%`,
    item.estimatedCommissionVnd,
    item.stock ?? "N/A",
    item.isSoldOut ? "Hết hàng" : "Còn hàng",
    item.cleanUrl,
  ]);

  const csvContent = [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(","))
    .join("\r\n");

  const blob = new Blob([`\uFEFF${csvContent}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `shopee-live-cart-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// 4. Shadow DOM UI: Floating Button + VIP Gate / Export & Filter Modal
// ---------------------------------------------------------------------------

function closeLiveModal(): void {
  modalBodyRefreshFn = null;
  document.getElementById(MODAL_HOST_ID)?.remove();
}

function renderUpgradeRequiredModal(): void {
  closeLiveModal();

  const host = document.createElement("div");
  host.id = MODAL_HOST_ID;
  host.style.position = "fixed";
  host.style.inset = "0";
  host.style.zIndex = "2147483647";

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      .backdrop {
        position: fixed; inset: 0; background: rgba(15, 23, 42, 0.55);
        backdrop-filter: blur(2px); display: flex; align-items: center; justify-content: center; padding: 16px;
      }
      .card {
        width: 100%; max-width: 420px; background: #ffffff; border-radius: 14px;
        border: 1px solid #fde68a; box-shadow: 0 20px 45px rgba(15, 23, 42, 0.25); padding: 20px; color: #0f172a;
      }
      .title { font-size: 16px; font-weight: 700; color: #b45309; margin: 0 0 8px 0; }
      .desc { font-size: 13px; color: #475569; line-height: 1.5; margin: 0 0 16px 0; }
      .actions { display: flex; justify-content: flex-end; gap: 8px; }
      .btn {
        border-radius: 8px; padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer;
        border: 1px solid #e2e8f0; background: #ffffff; color: #334155; text-decoration: none;
      }
      .btn-vip { background: #d97706; border-color: #d97706; color: #ffffff; }
      .btn-vip:hover { background: #b45309; }
    </style>
    <div class="backdrop" id="ah-backdrop">
      <div class="card">
        <h2 class="title">🔒 Yêu cầu tài khoản VIP</h2>
        <p class="desc">
          Tính năng <b>Xuất &amp; Lọc Giỏ Live Shopee</b> chỉ khả dụng cho thành viên VIP.
          Hãy nâng cấp gói VIP trên trang chủ AffiliateHub (và bấm Làm mới trên Popup Extension) để mở khóa.
        </p>
        <div class="actions">
          <button type="button" class="btn" id="ah-close">Đóng</button>
          <a class="btn btn-vip" href="${DASHBOARD_BASE_URL}/billing" target="_blank" rel="noopener noreferrer">
            Nâng cấp VIP ngay
          </a>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(host);
  shadow.getElementById("ah-close")?.addEventListener("click", closeLiveModal);
  shadow.getElementById("ah-backdrop")?.addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeLiveModal();
  });
}

function applyItemFilters(rawItems: CapturedLiveItem[], filters: FilterState): CapturedLiveItem[] {
  let working = rawItems;

  if (filters.deduplicate) {
    const map = new Map<string, CapturedLiveItem>();
    for (const item of working) {
      const prev = map.get(item.key);
      if (!prev) {
        map.set(item.key, item);
      } else {
        // Merge fresher non-zero fields when duplicate captured across pagination
        map.set(item.key, {
          ...prev,
          ...item,
          priceVnd: item.priceVnd > 0 ? item.priceVnd : prev.priceVnd,
          commissionRatePercent:
            item.commissionRatePercent > 0
              ? item.commissionRatePercent
              : prev.commissionRatePercent,
          estimatedCommissionVnd:
            item.estimatedCommissionVnd > 0
              ? item.estimatedCommissionVnd
              : prev.estimatedCommissionVnd,
        });
      }
    }
    working = Array.from(map.values());
  }

  const query = filters.searchText.trim().toLowerCase();
  return working.filter((item) => {
    if (filters.excludeSoldOut && item.isSoldOut) return false;
    if (filters.minPrice !== null && item.priceVnd < filters.minPrice) return false;
    if (filters.maxPrice !== null && item.priceVnd > filters.maxPrice) return false;
    if (
      filters.minCommissionPercent !== null &&
      item.commissionRatePercent < filters.minCommissionPercent
    ) {
      return false;
    }
    if (query && !item.name.toLowerCase().includes(query)) return false;
    return true;
  });
}

function renderLiveExporterModal(): void {
  closeLiveModal();

  const filters: FilterState = {
    searchText: "",
    minPrice: null,
    maxPrice: null,
    minCommissionPercent: null,
    excludeSoldOut: true,
    deduplicate: true,
  };

  const host = document.createElement("div");
  host.id = MODAL_HOST_ID;
  host.style.position = "fixed";
  host.style.inset = "0";
  host.style.zIndex = "2147483647";

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      .backdrop {
        position: fixed; inset: 0; background: rgba(15, 23, 42, 0.55);
        backdrop-filter: blur(2px); display: flex; align-items: center; justify-content: center; padding: 16px;
      }
      .modal {
        width: 100%; max-width: 880px; max-height: 88vh; display: flex; flex-direction: column;
        background: #ffffff; border-radius: 14px; border: 1px solid #e2e8f0;
        box-shadow: 0 22px 50px rgba(15, 23, 42, 0.28); color: #0f172a; overflow: hidden;
      }
      .head {
        display: flex; align-items: center; justify-content: space-between; padding: 14px 18px;
        border-bottom: 1px solid #e2e8f0; background: #fffbf7;
      }
      .head-title { font-size: 15px; font-weight: 700; color: #ee4d2d; }
      .head-sub { font-size: 11px; color: #64748b; margin-top: 2px; }
      .close-btn {
        border: none; background: transparent; font-size: 18px; color: #64748b; cursor: pointer; padding: 4px;
      }
      .filters {
        display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px;
        padding: 12px 18px; border-bottom: 1px solid #e2e8f0; background: #f8fafc;
      }
      .field label { display: block; font-size: 11px; font-weight: 600; color: #475569; margin-bottom: 4px; }
      .field input {
        width: 100%; box-sizing: border-box; padding: 6px 8px; border: 1px solid #cbd5e1;
        border-radius: 7px; font-size: 12px; background: #fff;
      }
      .checks {
        grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 16px; font-size: 12px;
      }
      .checks label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; color: #334155; }
      .body { flex: 1; overflow-y: auto; padding: 0 18px; }
      table { width: 100%; border-collapse: collapse; font-size: 12px; }
      th {
        position: sticky; top: 0; background: #ffffff; text-align: left; padding: 10px 8px;
        border-bottom: 1px solid #e2e8f0; color: #64748b; font-size: 11px; font-weight: 700;
      }
      td { padding: 9px 8px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
      .num { text-align: right; white-space: nowrap; }
      .pill-ok {
        display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 700;
        background: #dcfce7; color: #166534;
      }
      .pill-out {
        display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 700;
        background: #fee2e2; color: #991b1b;
      }
      .empty {
        padding: 36px 16px; text-align: center; color: #64748b; font-size: 13px; line-height: 1.5;
      }
      .foot {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
        padding: 12px 18px; border-top: 1px solid #e2e8f0; background: #ffffff;
      }
      .count { font-size: 12px; font-weight: 600; color: #334155; }
      .btn-group { display: flex; gap: 8px; }
      .btn {
        border: 1px solid #cbd5e1; background: #ffffff; color: #0f172a; border-radius: 8px;
        padding: 8px 12px; font-size: 12px; font-weight: 600; cursor: pointer;
      }
      .btn:hover { background: #f8fafc; }
      .btn-primary { background: #ee4d2d; border-color: #ee4d2d; color: #ffffff; }
      .btn-primary:hover { background: #d73211; }
      .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    </style>
    <div class="backdrop" id="ah-backdrop">
      <div class="modal">
        <div class="head">
          <div>
            <div class="head-title">VIP · Xuất &amp; Lọc Giỏ Live Shopee</div>
            <div class="head-sub">Tự động bắt dữ liệu khi bạn mở hoặc cuộn danh sách sản phẩm giỏ Live</div>
          </div>
          <button type="button" class="close-btn" id="ah-close" title="Đóng">✕</button>
        </div>

        <div class="filters">
          <div class="field">
            <label>Tìm tên sản phẩm</label>
            <input type="search" id="f-search" placeholder="Từ khóa tên SP..." />
          </div>
          <div class="field">
            <label>Giá từ (VNĐ)</label>
            <input type="number" id="f-min-price" min="0" placeholder="VD: 50000" />
          </div>
          <div class="field">
            <label>Giá đến (VNĐ)</label>
            <input type="number" id="f-max-price" min="0" placeholder="VD: 500000" />
          </div>
          <div class="field">
            <label>Hoa hồng tối thiểu (%)</label>
            <input type="number" id="f-min-comm" min="0" max="100" step="0.5" placeholder="VD: 5" />
          </div>
          <div class="checks">
            <label><input type="checkbox" id="f-no-soldout" checked /> Lọc bỏ sản phẩm hết hàng</label>
            <label><input type="checkbox" id="f-dedupe" checked /> Lọc bỏ sản phẩm trùng lặp</label>
          </div>
        </div>

        <div class="body" id="ah-table-container"></div>

        <div class="foot">
          <div class="count" id="ah-summary">0 sản phẩm</div>
          <div class="btn-group">
            <button type="button" class="btn" id="ah-copy-links">Copy danh sách Link sản phẩm</button>
            <button type="button" class="btn" id="ah-push-live">Đẩy vào phiên Live AffiliateHub</button>
            <button type="button" class="btn btn-primary" id="ah-export-csv">Xuất file CSV / Excel</button>
          </div>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(host);

  const tableContainer = shadow.getElementById("ah-table-container");
  const summaryEl = shadow.getElementById("ah-summary");
  const copyBtn = shadow.getElementById("ah-copy-links") as HTMLButtonElement | null;
  const pushLiveBtn = shadow.getElementById("ah-push-live") as HTMLButtonElement | null;
  const exportBtn = shadow.getElementById("ah-export-csv") as HTMLButtonElement | null;

  let currentFiltered: CapturedLiveItem[] = [];

  const renderRows = () => {
    if (!tableContainer || !summaryEl) return;
    currentFiltered = applyItemFilters(capturedRawItems, filters);
    summaryEl.textContent = `Hiển thị ${currentFiltered.length} / ${capturedRawItems.length} gói dữ liệu đã bắt (${getUniqueCount()} SP duy nhất)`;

    if (copyBtn) copyBtn.disabled = currentFiltered.length === 0;
    if (pushLiveBtn) pushLiveBtn.disabled = currentFiltered.length === 0;
    if (exportBtn) exportBtn.disabled = currentFiltered.length === 0;

    if (currentFiltered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent =
        capturedRawItems.length === 0
          ? "Chưa bắt được dữ liệu sản phẩm nào. Hãy mở giỏ hàng Live hoặc cuộn danh sách sản phẩm trên phiên Live để Extension tự động thu thập."
          : "Không có sản phẩm nào khớp với bộ lọc hiện tại.";
      tableContainer.replaceChildren(empty);
      return;
    }

    const table = document.createElement("table");
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    for (const col of ["#", "Sản phẩm", "Giá bán", "Hoa hồng", "Tiền HH", "Trạng thái"]) {
      const th = document.createElement("th");
      th.textContent = col;
      if (col === "Giá bán" || col === "Hoa hồng" || col === "Tiền HH") th.className = "num";
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);

    const tbody = document.createElement("tbody");
    currentFiltered.forEach((item, index) => {
      const tr = document.createElement("tr");

      const tdIdx = document.createElement("td");
      tdIdx.textContent = String(index + 1);

      const tdName = document.createElement("td");
      const link = document.createElement("a");
      link.href = item.cleanUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = item.name;
      link.style.color = "#0f172a";
      link.style.fontWeight = "600";
      link.style.textDecoration = "none";
      tdName.appendChild(link);

      const tdPrice = document.createElement("td");
      tdPrice.className = "num";
      tdPrice.textContent = item.priceVnd > 0 ? formatVnd(item.priceVnd) : "—";

      const tdRate = document.createElement("td");
      tdRate.className = "num";
      tdRate.style.color = "#15803d";
      tdRate.style.fontWeight = "700";
      tdRate.textContent =
        item.commissionRatePercent > 0 ? `${item.commissionRatePercent}%` : "—";

      const tdMoney = document.createElement("td");
      tdMoney.className = "num";
      tdMoney.style.color = "#ee4d2d";
      tdMoney.style.fontWeight = "700";
      tdMoney.textContent =
        item.estimatedCommissionVnd > 0 ? formatVnd(item.estimatedCommissionVnd) : "—";

      const tdStatus = document.createElement("td");
      const badge = document.createElement("span");
      badge.className = item.isSoldOut ? "pill-out" : "pill-ok";
      badge.textContent = item.isSoldOut
        ? "Hết hàng"
        : item.stock !== null
          ? `Còn ${item.stock}`
          : "Còn hàng";
      tdStatus.appendChild(badge);

      tr.append(tdIdx, tdName, tdPrice, tdRate, tdMoney, tdStatus);
      tbody.appendChild(tr);
    });

    table.append(thead, tbody);
    tableContainer.replaceChildren(table);
  };

  modalBodyRefreshFn = renderRows;
  renderRows();

  // Filter listeners
  shadow.getElementById("f-search")?.addEventListener("input", (e) => {
    filters.searchText = (e.target as HTMLInputElement).value;
    renderRows();
  });
  shadow.getElementById("f-min-price")?.addEventListener("input", (e) => {
    filters.minPrice = toNumber((e.target as HTMLInputElement).value);
    renderRows();
  });
  shadow.getElementById("f-max-price")?.addEventListener("input", (e) => {
    filters.maxPrice = toNumber((e.target as HTMLInputElement).value);
    renderRows();
  });
  shadow.getElementById("f-min-comm")?.addEventListener("input", (e) => {
    filters.minCommissionPercent = toNumber((e.target as HTMLInputElement).value);
    renderRows();
  });
  shadow.getElementById("f-no-soldout")?.addEventListener("change", (e) => {
    filters.excludeSoldOut = (e.target as HTMLInputElement).checked;
    renderRows();
  });
  shadow.getElementById("f-dedupe")?.addEventListener("change", (e) => {
    filters.deduplicate = (e.target as HTMLInputElement).checked;
    renderRows();
  });

  // Export actions
  copyBtn?.addEventListener("click", () => {
    if (currentFiltered.length === 0) return;
    const text = currentFiltered.map((item) => item.cleanUrl).join("\n");
    void copyToClipboard(text).then((ok) => {
      if (!ok) return;
      copyBtn.textContent = `✓ Đã copy ${currentFiltered.length} link!`;
      window.setTimeout(() => {
        copyBtn.textContent = "Copy danh sách Link sản phẩm";
      }, 2200);
    });
  });

  exportBtn?.addEventListener("click", () => {
    if (currentFiltered.length === 0) return;
    exportLiveCartCsv(currentFiltered);
  });

  pushLiveBtn?.addEventListener("click", () => {
    if (currentFiltered.length === 0) return;
    pushLiveBtn.disabled = true;
    pushLiveBtn.textContent = "Đang đồng bộ...";

    const itemsPayload = currentFiltered.map((item) => ({
      product_name: item.name,
      product_url: item.cleanUrl,
      affiliate_url: item.cleanUrl,
      sale_price_note: item.priceVnd > 0 ? formatVnd(item.priceVnd) : null,
      gift_note:
        item.commissionRatePercent > 0 ? `HH ${item.commissionRatePercent}%` : null,
    }));

    chrome.runtime.sendMessage(
      {
        type: "PUSH_LIVE_CART_ITEMS",
        items: itemsPayload,
      },
      (res?: { ok: boolean; count?: number; error?: string }) => {
        pushLiveBtn.disabled = currentFiltered.length === 0;
        if (chrome.runtime.lastError || !res?.ok) {
          const errText =
            chrome.runtime.lastError?.message ||
            res?.error ||
            "Không thể đồng bộ lên AffiliateHub";
          if (summaryEl) summaryEl.textContent = errText;
          pushLiveBtn.textContent = "Đẩy vào phiên Live AffiliateHub";
          return;
        }
        const pushedCount = res.count ?? itemsPayload.length;
        pushLiveBtn.textContent = `✓ Đã đẩy ${pushedCount} SP lên Web!`;
        window.setTimeout(() => {
          pushLiveBtn.textContent = "Đẩy vào phiên Live AffiliateHub";
        }, 2600);
      }
    );
  });

  shadow.getElementById("ah-close")?.addEventListener("click", closeLiveModal);
  shadow.getElementById("ah-backdrop")?.addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeLiveModal();
  });
}

async function handleOpenLiveModalRequest(): Promise<void> {
  const isVip = await extensionStorage.getIsVip();
  if (!isVip) {
    renderUpgradeRequiredModal();
    return;
  }
  renderLiveExporterModal();
}

function injectFloatingLiveButton(): void {
  if (!document.body || document.getElementById(FLOAT_BTN_HOST_ID)) return;

  const host = document.createElement("div");
  host.id = FLOAT_BTN_HOST_ID;
  host.style.position = "fixed";
  host.style.right = "20px";
  host.style.top = "50%";
  host.style.transform = "translateY(-50%)";
  host.style.zIndex = "2147483646";

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      .fab {
        display: inline-flex; align-items: center; gap: 8px;
        background: linear-gradient(135deg, #ee4d2d 0%, #d73211 100%);
        color: #ffffff; border: none; border-radius: 999px;
        padding: 10px 16px; font-size: 13px; font-weight: 700; cursor: pointer;
        box-shadow: 0 8px 24px rgba(238, 77, 45, 0.35);
      }
      .fab:hover { filter: brightness(1.06); }
      .cnt {
        background: rgba(255, 255, 255, 0.24); border-radius: 999px;
        padding: 2px 7px; font-size: 11px; font-weight: 800;
      }
    </style>
    <button type="button" class="fab" id="ah-live-fab">
      <span>Xuất &amp; Lọc Giỏ Live</span>
      <span class="cnt" id="ah-live-cnt">0</span>
    </button>
  `;

  floatCountBadgeEl = shadow.getElementById("ah-live-cnt");
  updateFloatingCounter();

  shadow.getElementById("ah-live-fab")?.addEventListener("click", () => {
    void handleOpenLiveModalRequest();
  });

  document.body.appendChild(host);
}

// ---------------------------------------------------------------------------
// 4. Bootstrap (liveInterceptor runs natively in MAIN world via manifest)
// ---------------------------------------------------------------------------

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", injectFloatingLiveButton, { once: true });
} else {
  injectFloatingLiveButton();
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage) => {
  if (message.type === "OPEN_LIVE_CART_MODAL") {
    void handleOpenLiveModalRequest();
  }
});
