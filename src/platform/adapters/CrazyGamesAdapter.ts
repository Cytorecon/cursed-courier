import { SafeStorage } from '../../core/SafeStorage';
import type { PlatformAdapter, PlatformCallbacks } from '../PlatformAdapter';

interface CrazyGamesAdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (error: unknown) => void;
}

interface CrazyGamesSDKv3 {
  init(): Promise<void>;
  /** 'local' | 'crazygames' | 'disabled' — SDK calls throw when 'disabled' (game hosted elsewhere). */
  environment?: string;
  ad: {
    requestAd(type: 'midgame' | 'rewarded', callbacks: CrazyGamesAdCallbacks): void;
  };
  game: {
    loadingStart(): void;
    loadingStop(): void;
    gameplayStart(): void;
    gameplayStop(): void;
    settings?: {
      muteAudio?: boolean;
    };
    addSettingsChangeListener?: (listener: (settings: { muteAudio?: boolean }) => void) => void;
  };
  data: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
  };
}

declare global {
  interface Window {
    CrazyGames?: {
      SDK?: CrazyGamesSDKv3;
    };
  }
}

type AdKind = 'midgame' | 'rewarded';

export class CrazyGamesAdapter implements PlatformAdapter {
  readonly id = 'cg' as const;
  private callbacks: PlatformCallbacks | null = null;
  private muted = false;
  private gameplayActive = false;
  private loadedNotified = false;
  private adInFlight = false;
  private sdkReady = false;

  async init(callbacks: PlatformCallbacks): Promise<void> {
    this.callbacks = callbacks;
    const sdk = window.CrazyGames?.SDK;
    if (!sdk) return;
    try {
      await sdk.init();
      this.sdkReady = sdk.environment !== 'disabled';
      if (!this.sdkReady) return;
      sdk.game.loadingStart?.();
      this.muted = Boolean(sdk.game.settings?.muteAudio);
      callbacks.onMuteChange?.(this.muted);
      sdk.game.addSettingsChangeListener?.((settings) => {
        this.muted = Boolean(settings?.muteAudio);
        this.callbacks?.onMuteChange?.(this.muted);
      });
    } catch {
      // Continue cleanly if previewed outside CrazyGames host
      this.sdkReady = false;
    }
  }

  loadingFinished(): void {
    if (this.loadedNotified) return;
    this.loadedNotified = true;
    this.callSdk((sdk) => sdk.game.loadingStop());
  }

  gameplayStart(): void {
    if (this.gameplayActive) return;
    this.gameplayActive = true;
    this.callSdk((sdk) => sdk.game.gameplayStart());
  }

  gameplayStop(): void {
    if (!this.gameplayActive) return;
    this.gameplayActive = false;
    this.callSdk((sdk) => sdk.game.gameplayStop());
  }

  canShowAds(): boolean {
    return typeof this.getSdk()?.ad?.requestAd === 'function';
  }

  async showMidroll(): Promise<void> {
    await this.requestAd('midgame');
  }

  async showRewarded(): Promise<boolean> {
    return this.requestAd('rewarded');
  }

  async save(key: string, value: string): Promise<void> {
    SafeStorage.setItem(key, value);
    this.callSdk((sdk) => sdk.data.setItem(key, value));
  }

  async load(key: string): Promise<string | null> {
    try {
      const cloud = this.getSdk()?.data.getItem(key);
      if (cloud !== null && cloud !== undefined) {
        SafeStorage.setItem(key, cloud);
        return cloud;
      }
    } catch {
      // Fall back to SafeStorage
    }
    return SafeStorage.getItem(key);
  }

  isMuted(): boolean {
    return this.muted;
  }

  private getSdk(): CrazyGamesSDKv3 | null {
    return this.sdkReady ? (window.CrazyGames?.SDK ?? null) : null;
  }

  private callSdk(fn: (sdk: CrazyGamesSDKv3) => void): void {
    const sdk = this.getSdk();
    if (!sdk) return;
    try {
      fn(sdk);
    } catch {
      // Never let a portal SDK error break the game loop
    }
  }

  /** Stops gameplay, freezes game + audio for the whole break, and always resumes exactly once. */
  private requestAd(kind: AdKind): Promise<boolean> {
    const sdk = this.getSdk();
    if (!sdk || typeof sdk.ad?.requestAd !== 'function' || this.adInFlight) {
      return Promise.resolve(false);
    }
    this.gameplayStop();
    this.adInFlight = true;
    this.callbacks?.onSuspendChange(true);
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (granted: boolean) => {
        if (settled) return;
        settled = true;
        this.adInFlight = false;
        this.callbacks?.onSuspendChange(false);
        resolve(granted);
      };
      try {
        sdk.ad.requestAd(kind, {
          adStarted: () => this.callbacks?.onSuspendChange(true),
          adFinished: () => done(true),
          adError: () => done(false)
        });
      } catch {
        done(false);
      }
    });
  }
}
