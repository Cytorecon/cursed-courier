import { SafeStorage } from '../../core/SafeStorage';
import type { PlatformAdapter, PlatformCallbacks } from '../PlatformAdapter';

interface PokiSDKGlobal {
  init(): Promise<void>;
  gameLoadingFinished(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  commercialBreak(callback?: () => void): Promise<void>;
  rewardedBreak(callback?: () => void): Promise<boolean>;
}

declare global {
  interface Window {
    PokiSDK?: PokiSDKGlobal;
  }
}

export class PokiAdapter implements PlatformAdapter {
  readonly id = 'poki' as const;
  private callbacks: PlatformCallbacks | null = null;
  private gameplayActive = false;

  async init(callbacks: PlatformCallbacks): Promise<void> {
    this.callbacks = callbacks;
    const sdk = window.PokiSDK;
    if (!sdk) return;
    try {
      await sdk.init();
    } catch {
      // Poki SDK rejects when adblock is active; continue booting smoothly
    }
  }

  loadingFinished(): void {
    try {
      window.PokiSDK?.gameLoadingFinished();
    } catch {
      // Ignore SDK errors outside Poki host
    }
  }

  gameplayStart(): void {
    if (this.gameplayActive) return;
    this.gameplayActive = true;
    try {
      window.PokiSDK?.gameplayStart();
    } catch {
      // Ignore
    }
  }

  gameplayStop(): void {
    if (!this.gameplayActive) return;
    this.gameplayActive = false;
    try {
      window.PokiSDK?.gameplayStop();
    } catch {
      // Ignore
    }
  }

  async showMidroll(): Promise<void> {
    const sdk = window.PokiSDK;
    if (!sdk) return;
    this.callbacks?.onSuspendChange(true);
    try {
      await sdk.commercialBreak(() => {
        this.callbacks?.onSuspendChange(true);
      });
    } catch {
      // Proceed cleanly even if commercialBreak fails or is blocked
    } finally {
      this.callbacks?.onSuspendChange(false);
    }
  }

  async showRewarded(): Promise<boolean> {
    const sdk = window.PokiSDK;
    if (!sdk) return false;
    this.callbacks?.onSuspendChange(true);
    try {
      const rewarded = await sdk.rewardedBreak(() => {
        this.callbacks?.onSuspendChange(true);
      });
      return Boolean(rewarded);
    } catch {
      return false;
    } finally {
      this.callbacks?.onSuspendChange(false);
    }
  }

  async save(key: string, value: string): Promise<void> {
    SafeStorage.setItem(key, value);
  }

  async load(key: string): Promise<string | null> {
    return SafeStorage.getItem(key);
  }

  isMuted(): boolean {
    return false;
  }
}
