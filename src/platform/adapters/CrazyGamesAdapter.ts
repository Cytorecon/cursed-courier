import { SafeStorage } from '../../core/SafeStorage';
import type { PlatformAdapter, PlatformCallbacks } from '../PlatformAdapter';

interface CrazyGamesAdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (error: unknown) => void;
}

interface CrazyGamesSDKv3 {
  init(): Promise<void>;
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

export class CrazyGamesAdapter implements PlatformAdapter {
  readonly id = 'cg' as const;
  private callbacks: PlatformCallbacks | null = null;
  private muted = false;
  private gameplayActive = false;

  async init(callbacks: PlatformCallbacks): Promise<void> {
    this.callbacks = callbacks;
    const sdk = window.CrazyGames?.SDK;
    if (!sdk) return;
    try {
      await sdk.init();
      sdk.game.loadingStart?.();
      this.muted = Boolean(sdk.game.settings?.muteAudio);
      callbacks.onMuteChange?.(this.muted);
      sdk.game.addSettingsChangeListener?.((settings) => {
        this.muted = Boolean(settings?.muteAudio);
        this.callbacks?.onMuteChange?.(this.muted);
      });
    } catch {
      // Continue cleanly if previewed outside CrazyGames host
    }
  }

  loadingFinished(): void {
    try {
      window.CrazyGames?.SDK?.game.loadingStop();
    } catch {
      // Ignore
    }
  }

  gameplayStart(): void {
    if (this.gameplayActive) return;
    this.gameplayActive = true;
    try {
      window.CrazyGames?.SDK?.game.gameplayStart();
    } catch {
      // Ignore
    }
  }

  gameplayStop(): void {
    if (!this.gameplayActive) return;
    this.gameplayActive = false;
    try {
      window.CrazyGames?.SDK?.game.gameplayStop();
    } catch {
      // Ignore
    }
  }

  async showMidroll(): Promise<void> {
    const sdk = window.CrazyGames?.SDK;
    if (!sdk) return;
    this.callbacks?.onSuspendChange(true);
    await new Promise<void>((resolve) => {
      try {
        sdk.ad.requestAd('midgame', {
          adStarted: () => this.callbacks?.onSuspendChange(true),
          adFinished: () => {
            this.callbacks?.onSuspendChange(false);
            resolve();
          },
          adError: () => {
            this.callbacks?.onSuspendChange(false);
            resolve();
          }
        });
      } catch {
        this.callbacks?.onSuspendChange(false);
        resolve();
      }
    });
  }

  async showRewarded(): Promise<boolean> {
    const sdk = window.CrazyGames?.SDK;
    if (!sdk) return false;
    this.callbacks?.onSuspendChange(true);
    return new Promise<boolean>((resolve) => {
      try {
        sdk.ad.requestAd('rewarded', {
          adStarted: () => this.callbacks?.onSuspendChange(true),
          adFinished: () => {
            this.callbacks?.onSuspendChange(false);
            resolve(true);
          },
          adError: () => {
            this.callbacks?.onSuspendChange(false);
            resolve(false);
          }
        });
      } catch {
        this.callbacks?.onSuspendChange(false);
        resolve(false);
      }
    });
  }

  async save(key: string, value: string): Promise<void> {
    SafeStorage.setItem(key, value);
    try {
      window.CrazyGames?.SDK?.data.setItem(key, value);
    } catch {
      // Fallback already persisted in SafeStorage
    }
  }

  async load(key: string): Promise<string | null> {
    try {
      const cloud = window.CrazyGames?.SDK?.data.getItem(key);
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
}
