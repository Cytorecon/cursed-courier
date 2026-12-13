const memoryFallback = new Map<string, string>();

/**
 * Private/incognito-safe storage wrapper.
 * Never throws even when localStorage is blocked in sandboxed iframes or strict privacy modes.
 */
export const SafeStorage = {
  getItem(key: string): string | null {
    try {
      const value = window.localStorage.getItem(key);
      if (value !== null) {
        memoryFallback.set(key, value);
        return value;
      }
    } catch {
      // Blocked localStorage: fall back silently to in-memory map
    }
    return memoryFallback.get(key) ?? null;
  },

  setItem(key: string, value: string): void {
    memoryFallback.set(key, value);
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Blocked localStorage: state remains preserved in memoryFallback for this session
    }
  },

  removeItem(key: string): void {
    memoryFallback.delete(key);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore blocked localStorage
    }
  }
};
