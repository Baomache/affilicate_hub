/**
 * MAIN-world interceptor injected into Shopee Live pages.
 * Captures Shopee Live cart/bag JSON payloads from native fetch & XMLHttpRequest
 * and forwards them safely to the isolated content script via window.postMessage.
 */

const MESSAGE_SOURCE = "AFFILIATEHUB_LIVE_INTERCEPTOR";
const PATCH_GUARD_KEY = "__AFFILIATEHUB_LIVE_PATCHED__";

function isInterestingShopeeUrl(url: string): boolean {
  const lowered = url.toLowerCase();
  return (
    lowered.includes("shopee") &&
    (lowered.includes("live") ||
      lowered.includes("bag") ||
      lowered.includes("cart") ||
      lowered.includes("item") ||
      lowered.includes("product") ||
      lowered.includes("gql") ||
      lowered.includes("offer") ||
      lowered.includes("session"))
  );
}

function emitCapturedPayload(url: string, payload: unknown): void {
  if (!payload || typeof payload !== "object") return;
  window.postMessage(
    {
      source: MESSAGE_SOURCE,
      url,
      payload,
    },
    window.location.origin
  );
}

function installInterceptors(): void {
  const win = window as unknown as Record<string, unknown>;
  if (win[PATCH_GUARD_KEY]) return;
  win[PATCH_GUARD_KEY] = true;

  // 1. Intercept window.fetch
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const response = await originalFetch(input, init);
    try {
      const requestUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;

      if (isInterestingShopeeUrl(requestUrl)) {
        const contentType = response.headers.get("content-type") || "";
        if (contentType.includes("application/json")) {
          const cloned = response.clone();
          void cloned
            .json()
            .then((data) => emitCapturedPayload(requestUrl, data))
            .catch(() => undefined);
        }
      }
    } catch {
      // Never interfere with host page fetch lifecycle
    }
    return response;
  };

  // 2. Intercept XMLHttpRequest
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (
    method: string,
    url: string | URL,
    asyncFlag?: boolean,
    username?: string | null,
    password?: string | null
  ): void {
    (this as XMLHttpRequest & { __ahUrl?: string }).__ahUrl = String(url);
    originalOpen.call(
      this,
      method,
      url,
      asyncFlag ?? true,
      username ?? null,
      password ?? null
    );
  };

  XMLHttpRequest.prototype.send = function (
    body?: Document | XMLHttpRequestBodyInit | null
  ): void {
    this.addEventListener("load", () => {
      try {
        const reqUrl = (this as XMLHttpRequest & { __ahUrl?: string }).__ahUrl || "";
        if (!isInterestingShopeeUrl(reqUrl)) return;
        if (this.responseType !== "" && this.responseType !== "text" && this.responseType !== "json") {
          return;
        }
        const raw =
          this.responseType === "json"
            ? this.response
            : typeof this.responseText === "string" && this.responseText.trim().startsWith("{")
              ? JSON.parse(this.responseText)
              : null;
        if (raw) {
          emitCapturedPayload(reqUrl, raw);
        }
      } catch {
        // Ignore non-JSON or inaccessible XHR responses
      }
    });
    originalSend.call(this, body);
  };
}

installInterceptors();
