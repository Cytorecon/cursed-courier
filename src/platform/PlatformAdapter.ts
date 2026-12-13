export type PlatformId = 'mock' | 'gh' | 'poki' | 'cg';

export interface MockAdEvent {
  active: boolean;
  kind: 'midroll' | 'rewarded' | null;
  remainingMs: number;
  resolveChoice?: (granted: boolean) => void;
}

export interface PlatformCallbacks {
  onSuspendChange: (suspended: boolean) => void;
  onMuteChange?: (muted: boolean) => void;
}

export interface PlatformAdapter {
  readonly id: PlatformId;
  init(callbacks: PlatformCallbacks): Promise<void>;
  loadingFinished(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  showMidroll(): Promise<void>;
  showRewarded(): Promise<boolean>;
  save(key: string, value: string): Promise<void>;
  load(key: string): Promise<string | null>;
  isMuted(): boolean;
  setDebugMute?(muted: boolean): void;
  onMockAdState?(listener: (event: MockAdEvent) => void): () => void;
  getLastLifecycleEvent?(): string;
}
