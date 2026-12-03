const TOKEN_KEY = "access_token";
const IS_VIP_KEY = "is_vip";
const OVERLAY_KEY = "commissionOverlayEnabled";

export const extensionStorage = {
  async getAccessToken(): Promise<string | null> {
    const result = await chrome.storage.local.get(TOKEN_KEY);
    return typeof result[TOKEN_KEY] === "string" ? result[TOKEN_KEY] : null;
  },

  async setAccessToken(token: string): Promise<void> {
    await chrome.storage.local.set({ [TOKEN_KEY]: token });
  },

  async removeAccessToken(): Promise<void> {
    await chrome.storage.local.remove([TOKEN_KEY, IS_VIP_KEY]);
  },

  async getIsVip(): Promise<boolean> {
    const result = await chrome.storage.local.get(IS_VIP_KEY);
    return Boolean(result[IS_VIP_KEY]);
  },

  async setIsVip(isVip: boolean): Promise<void> {
    await chrome.storage.local.set({ [IS_VIP_KEY]: isVip });
  },

  async getOverlayEnabled(): Promise<boolean> {
    const result = await chrome.storage.local.get(OVERLAY_KEY);
    return typeof result[OVERLAY_KEY] === "boolean" ? result[OVERLAY_KEY] : true;
  },

  async setOverlayEnabled(enabled: boolean): Promise<void> {
    await chrome.storage.local.set({ [OVERLAY_KEY]: enabled });
  },
};
