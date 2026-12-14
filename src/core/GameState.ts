import {
  SKINS,
  UPGRADE_CONFIGS,
  type GamePhase,
  type RunSummary,
  type SaveData,
  type SkinId,
  type UpgradeKey
} from './types';

const SAVE_STORAGE_KEY = 'cursed_courier_save_v1';

export function createDefaultSave(): SaveData {
  return {
    cash: 0,
    bestDistance: 0,
    runsCompleted: 0,
    upgrades: {
      torque: 1,
      suspension: 1,
      cargo: 1
    },
    unlockedSkins: ['van'],
    activeSkin: 'van'
  };
}

export function getUpgradeCost(key: UpgradeKey, currentLevel: number): number {
  const cfg = UPGRADE_CONFIGS[key];
  const step = Math.max(0, currentLevel - 1);
  const raw = cfg.baseCost * Math.pow(cfg.growth, step) + step * step * cfg.polyWeight;
  return Math.round(raw / 5) * 5;
}

export class GameStateStore {
  private static activeInstance: GameStateStore | null = null;

  phase: GamePhase = 'ready';
  suspended = false;
  userMuted = false;
  platformMuted = false;

  saveData: SaveData = createDefaultSave();
  runTimeRemaining = 30;
  runMaxTime = 30;
  runEarnings = 0;
  runCheckpoints = 0;
  runCoins = 0;
  runFlips = 0;
  runDistanceMeters = 0;
  lastSummary: RunSummary | null = null;

  private listeners = new Set<() => void>();
  private suspendListeners = new Set<(suspended: boolean) => void>();

  constructor() {
    GameStateStore.activeInstance = this;
  }

  /**
   * Deterministic global pause & audio mute hook required by portal QA.
   * Freezes simulation delta-time accumulator and suspends AudioContext immediately.
   */
  static setSuspended(suspended: boolean): void {
    GameStateStore.activeInstance?.setSuspended(suspended);
  }

  setSuspended(suspended: boolean): void {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    for (const listener of this.suspendListeners) {
      listener(suspended);
    }
    this.notify();
  }

  setUserMuted(muted: boolean): void {
    if (this.userMuted === muted) return;
    this.userMuted = muted;
    this.notify();
  }

  setPlatformMuted(muted: boolean): void {
    if (this.platformMuted === muted) return;
    this.platformMuted = muted;
    this.notify();
  }

  isEffectivelyMuted(): boolean {
    return this.suspended || this.userMuted || this.platformMuted;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onSuspendChange(listener: (suspended: boolean) => void): () => void {
    this.suspendListeners.add(listener);
    return () => {
      this.suspendListeners.delete(listener);
    };
  }

  notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  getCargoMultiplier(): number {
    return 1 + (this.saveData.upgrades.cargo - 1) * 0.3;
  }

  canAffordUpgrade(key: UpgradeKey): boolean {
    const level = this.saveData.upgrades[key];
    const cfg = UPGRADE_CONFIGS[key];
    if (level >= cfg.maxLevel) return false;
    return this.saveData.cash >= getUpgradeCost(key, level);
  }

  buyUpgrade(key: UpgradeKey): boolean {
    const level = this.saveData.upgrades[key];
    const cfg = UPGRADE_CONFIGS[key];
    if (level >= cfg.maxLevel) return false;
    const cost = getUpgradeCost(key, level);
    if (this.saveData.cash < cost) return false;
    this.saveData.cash -= cost;
    this.saveData.upgrades[key] = level + 1;
    this.notify();
    return true;
  }

  selectOrBuySkin(skinId: SkinId): 'selected' | 'bought' | 'insufficient' {
    if (this.saveData.unlockedSkins.includes(skinId)) {
      this.saveData.activeSkin = skinId;
      this.notify();
      return 'selected';
    }
    const def = SKINS.find((s) => s.id === skinId);
    if (!def || this.saveData.cash < def.cost) {
      return 'insufficient';
    }
    this.saveData.cash -= def.cost;
    this.saveData.unlockedSkins.push(skinId);
    this.saveData.activeSkin = skinId;
    this.notify();
    return 'bought';
  }

  serializeSave(): string {
    return JSON.stringify(this.saveData);
  }

  hydrateSave(raw: string | null): void {
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      const def = createDefaultSave();
      this.saveData = {
        cash: typeof parsed.cash === 'number' && Number.isFinite(parsed.cash) ? Math.max(0, Math.floor(parsed.cash)) : def.cash,
        bestDistance:
          typeof parsed.bestDistance === 'number' && Number.isFinite(parsed.bestDistance)
            ? Math.max(0, Math.floor(parsed.bestDistance))
            : def.bestDistance,
        runsCompleted:
          typeof parsed.runsCompleted === 'number' && Number.isFinite(parsed.runsCompleted)
            ? Math.max(0, Math.floor(parsed.runsCompleted))
            : def.runsCompleted,
        upgrades: {
          torque: clampLevel(parsed.upgrades?.torque, 8),
          suspension: clampLevel(parsed.upgrades?.suspension, 8),
          cargo: clampLevel(parsed.upgrades?.cargo, 8)
        },
        unlockedSkins: Array.isArray(parsed.unlockedSkins)
          ? parsed.unlockedSkins.filter((id): id is SkinId => SKINS.some((s) => s.id === id))
          : ['van'],
        activeSkin: SKINS.some((s) => s.id === parsed.activeSkin) ? (parsed.activeSkin as SkinId) : 'van'
      };
      if (!this.saveData.unlockedSkins.includes('van')) {
        this.saveData.unlockedSkins.unshift('van');
      }
      if (!this.saveData.unlockedSkins.includes(this.saveData.activeSkin)) {
        this.saveData.activeSkin = 'van';
      }
    } catch {
      this.saveData = createDefaultSave();
    }
    this.notify();
  }
}

function clampLevel(val: unknown, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 1;
  return Math.max(1, Math.min(max, Math.floor(val)));
}

export const GameState = GameStateStore;
export { SAVE_STORAGE_KEY };
