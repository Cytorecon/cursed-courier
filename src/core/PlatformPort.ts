/**
 * Platform-agnostic port the core engine talks to. Concrete portal adapters live in `src/platform/`
 * and implement this contract; `src/core/` never imports from `src/platform/`.
 *
 * Every implementation guarantees:
 * - `loadingFinished`, `gameplayStart`, `gameplayStop` are idempotent (duplicate calls are dropped).
 * - `showMidroll` / `showRewarded` call `gameplayStop()` first, raise `onSuspendChange(true)` before the
 *   ad and `onSuspendChange(false)` exactly once after it, never reject, and refuse to overlap.
 * - `showRewarded` resolves `true` only when the reward was actually earned.
 * - `save` / `load` never throw (SafeStorage fallback for private/incognito modes).
 */
export interface PlatformCallbacks {
  onSuspendChange: (suspended: boolean) => void;
  onMuteChange?: (muted: boolean) => void;
}

export interface PlatformPort {
  init(callbacks: PlatformCallbacks): Promise<void>;
  loadingFinished(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  /** False when no SDK is present, it failed to init, or an adblocker is active. */
  canShowAds(): boolean;
  showMidroll(): Promise<void>;
  showRewarded(): Promise<boolean>;
  save(key: string, value: string): Promise<void>;
  load(key: string): Promise<string | null>;
  isMuted(): boolean;
}
