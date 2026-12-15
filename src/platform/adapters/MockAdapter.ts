import { SafeStorage } from '../../core/SafeStorage';
import type { MockAdEvent, PlatformAdapter, PlatformCallbacks, PlatformId } from '../PlatformAdapter';

export class MockAdapter implements PlatformAdapter {
  readonly id: PlatformId;
  private callbacks: PlatformCallbacks | null = null;
  private muted = false;
  private lastEvent = 'constructed';
  private adListeners = new Set<(event: MockAdEvent) => void>();
  private currentAd: MockAdEvent = { active: false, kind: null, remainingMs: 0 };
  private gameplayActive = false;
  private loadedNotified = false;

  constructor(id: PlatformId = 'mock') {
    this.id = id;
  }

  async init(callbacks: PlatformCallbacks): Promise<void> {
    this.callbacks = callbacks;
    this.lastEvent = 'init()';
  }

  loadingFinished(): void {
    if (this.loadedNotified) return;
    this.loadedNotified = true;
    this.lastEvent = 'loadingFinished()';
  }

  gameplayStart(): void {
    if (this.gameplayActive) return;
    this.gameplayActive = true;
    this.lastEvent = 'gameplayStart()';
  }

  gameplayStop(): void {
    if (!this.gameplayActive) return;
    this.gameplayActive = false;
    this.lastEvent = 'gameplayStop()';
  }

  canShowAds(): boolean {
    return true;
  }

  async showMidroll(): Promise<void> {
    if (this.currentAd.active) return;
    this.gameplayStop();
    this.lastEvent = 'showMidroll() [suspended]';
    await this.simulateAd('midroll', 1600);
    this.lastEvent = 'showMidroll() [resumed]';
  }

  async showRewarded(): Promise<boolean> {
    if (this.currentAd.active) return false;
    this.gameplayStop();
    this.lastEvent = 'showRewarded() [suspended]';
    const granted = await this.simulateAd('rewarded', 2200);
    this.lastEvent = granted ? 'showRewarded() [granted]' : 'showRewarded() [skipped]';
    return granted;
  }

  async save(key: string, value: string): Promise<void> {
    SafeStorage.setItem(key, value);
    this.lastEvent = `save(${key})`;
  }

  async load(key: string): Promise<string | null> {
    this.lastEvent = `load(${key})`;
    return SafeStorage.getItem(key);
  }

  isMuted(): boolean {
    return this.muted;
  }

  setDebugMute(muted: boolean): void {
    this.muted = muted;
    this.lastEvent = `mute(${muted})`;
    this.callbacks?.onMuteChange?.(muted);
  }

  getLastLifecycleEvent(): string {
    return this.lastEvent;
  }

  onMockAdState(listener: (event: MockAdEvent) => void): () => void {
    this.adListeners.add(listener);
    listener(this.currentAd);
    return () => {
      this.adListeners.delete(listener);
    };
  }

  private emitAdState(event: MockAdEvent): void {
    this.currentAd = event;
    for (const listener of this.adListeners) {
      listener(event);
    }
  }

  private simulateAd(kind: 'midroll' | 'rewarded', durationMs: number): Promise<boolean> {
    this.callbacks?.onSuspendChange(true);
    return new Promise<boolean>((resolve) => {
      let finished = false;
      let remaining = durationMs;

      const finish = (granted: boolean) => {
        if (finished) return;
        finished = true;
        window.clearInterval(timer);
        this.emitAdState({ active: false, kind: null, remainingMs: 0 });
        this.callbacks?.onSuspendChange(false);
        resolve(granted);
      };

      this.emitAdState({
        active: true,
        kind,
        remainingMs: remaining,
        resolveChoice: finish
      });

      const timer = window.setInterval(() => {
        remaining = Math.max(0, remaining - 100);
        if (remaining <= 0) {
          finish(true);
        } else {
          this.emitAdState({
            active: true,
            kind,
            remainingMs: remaining,
            resolveChoice: finish
          });
        }
      }, 100);
    });
  }
}
