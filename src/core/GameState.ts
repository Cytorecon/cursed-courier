import { SafeStorage } from './SafeStorage';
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
/** Device-local UI preferences (kept out of the portal cloud save on purpose). */
const PREFS_STORAGE_KEY = 'cursed_courier_prefs_v1';

/**
 * Independent reasons the simulation can be frozen. The game stays suspended while ANY reason is
 * active, so an ad finishing while the tab is hidden (or a tab returning mid-ad) never resumes early.
 */
export type SuspendReason = 'ad' | 'hidden' | 'blur' | 'user' | 'external';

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
  /** Meters until the next unpaid delivery checkpoint (0 when none generated ahead). */
  runNextCheckpointMeters = 0;
  lastSummary: RunSummary | null = null;

  private suspendReasons = new Set<SuspendReason>();
  private listeners = new Set<() => void>();
  private suspendListeners = new Set<(suspended: boolean) => void>();

  constructor() {
    GameStateStore.activeInstance = this;
  }

  /**
   * Deterministic global pause & audio mute hook required by portal QA.
   * Freezes simulation delta-time accumulator and suspends AudioContext immediately.
   */
  static setSuspended(suspended: boolean, reason: SuspendReason = 'external'): void {
    GameStateStore.activeInstance?.setSuspended(suspended, reason);
  }

  setSuspended(suspended: boolean, reason: SuspendReason = 'external'): void {
    if (suspended) {
      this.suspendReasons.add(reason);
    } else {
      this.suspendReasons.delete(reason);
    }
    const next = this.suspendReasons.size > 0;
    if (this.suspended === next) return;
    this.suspended = next;
    for (const listener of this.suspendListeners) {
      listener(next);
    }
    this.notify();
  }

  isSuspendedBy(reason: SuspendReason): boolean {
    return this.suspendReasons.has(reason);
  }

  /**
   * Player's own mute toggle, persisted via SafeStorage. This is independent from forced muting:
   * `isEffectivelyMuted()` still stays true during ads / hidden tab / blur regardless of this value.
   */
  setUserMuted(muted: boolean): void {
    if (this.userMuted === muted) return;
    this.userMuted = muted;
    SafeStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ muted }));
    this.notify();
  }

  /** Restores persisted preferences; corrupt or missing data falls back to defaults (sound on). */
  loadPreferences(): void {
    let muted = false;
    try {
      const raw = SafeStorage.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { muted?: unknown };
        muted = parsed?.muted === true;
      }
    } catch {
      muted = false;
    }
    if (this.userMuted !== muted) {
      this.userMuted = muted;
      this.notify();
    }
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
export { SAVE_STORAGE_KEY, PREFS_STORAGE_KEY };
