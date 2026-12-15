import type { PlatformCallbacks, PlatformPort } from '../core/PlatformPort';

export type { PlatformCallbacks };

export type PlatformId = 'mock' | 'gh' | 'poki' | 'cg';

export interface MockAdEvent {
  active: boolean;
  kind: 'midroll' | 'rewarded' | null;
  remainingMs: number;
  resolveChoice?: (granted: boolean) => void;
}

/** Portal adapter = the core `PlatformPort` lifecycle contract plus identity and mock/debug hooks. */
export interface PlatformAdapter extends PlatformPort {
  readonly id: PlatformId;
  setDebugMute?(muted: boolean): void;
  onMockAdState?(listener: (event: MockAdEvent) => void): () => void;
  getLastLifecycleEvent?(): string;
}
