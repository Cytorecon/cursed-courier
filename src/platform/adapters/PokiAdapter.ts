import { SafeStorage } from '../../core/SafeStorage';
import type { PlatformAdapter, PlatformCallbacks } from '../PlatformAdapter';

interface PokiSDKGlobal {
  init(): Promise<void>;
  gameLoadingFinished(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  commercialBreak(onStart?: () => void): Promise<void>;
  rewardedBreak(onStart?: () => void): Promise<boolean>;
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
  private loadedNotified = false;
  private adInFlight = false;
  private adsBlocked = false;

  async init(callbacks: PlatformCallbacks): Promise<void> {
    this.callbacks = callbacks;
    const sdk = window.PokiSDK;
    if (!sdk) {
      this.adsBlocked = true;
      return;
    }
    try {
      await sdk.init();
    } catch {
      // Poki SDK rejects when an adblocker is active: keep booting, but stop offering rewarded ads
      this.adsBlocked = true;
    }
  }

  loadingFinished(): void {
    if (this.loadedNotified) return;
    this.loadedNotified = true;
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

  canShowAds(): boolean {
    return Boolean(window.PokiSDK) && !this.adsBlocked;
  }

  async showMidroll(): Promise<void> {
    const sdk = window.PokiSDK;
    if (!sdk || this.adInFlight) return;
    await this.runBreak(async () => {
      await sdk.commercialBreak(() => this.callbacks?.onSuspendChange(true));
      return true;
    });
  }

  async showRewarded(): Promise<boolean> {
    const sdk = window.PokiSDK;
    if (!sdk || this.adInFlight || this.adsBlocked) return false;
    return this.runBreak(async () => Boolean(await sdk.rewardedBreak(() => this.callbacks?.onSuspendChange(true))));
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

  /** Stops gameplay, freezes game + audio for the whole break, and always resumes exactly once. */
  private async runBreak(request: () => Promise<boolean>): Promise<boolean> {
    this.gameplayStop();
    this.adInFlight = true;
    this.callbacks?.onSuspendChange(true);
    try {
      return await request();
    } catch {
      // Proceed cleanly even if the break fails or is blocked
      return false;
    } finally {
      this.adInFlight = false;
      this.callbacks?.onSuspendChange(false);
    }
  }
}
