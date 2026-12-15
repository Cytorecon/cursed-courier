export type GamePhase = 'ready' | 'playing' | 'summary';

export type UpgradeKey = 'torque' | 'suspension' | 'cargo';

export type SkinId = 'van' | 'pickup' | 'banana' | 'tank';

export interface SkinDef {
  id: SkinId;
  name: string;
  cost: number;
  bodyColor: string;
  accentColor: string;
  cabColor: string;
}

export const SKINS: SkinDef[] = [
  {
    id: 'van',
    name: 'Rusty Van',
    cost: 0,
    bodyColor: '#ea580c',
    accentColor: '#fed7aa',
    cabColor: '#fb923c'
  },
  {
    id: 'pickup',
    name: 'Cyber Hauler',
    cost: 160,
    bodyColor: '#0284c7',
    accentColor: '#67e8f9',
    cabColor: '#38bdf8'
  },
  {
    id: 'banana',
    name: 'Banana Rig',
    cost: 420,
    bodyColor: '#eab308',
    accentColor: '#fef08a',
    cabColor: '#facc15'
  },
  {
    id: 'tank',
    name: 'Hazard Tank',
    cost: 950,
    bodyColor: '#65a30d',
    accentColor: '#d9f99d',
    cabColor: '#84cc16'
  }
];

export interface UpgradeConfig {
  key: UpgradeKey;
  label: string;
  subtitle: string;
  maxLevel: number;
  baseCost: number;
  growth: number;
  polyWeight: number;
}

export const UPGRADE_CONFIGS: Record<UpgradeKey, UpgradeConfig> = {
  torque: {
    key: 'torque',
    label: 'Engine Torque',
    subtitle: 'Top speed, steep hill climb & air flip',
    maxLevel: 8,
    baseCost: 35,
    growth: 1.48,
    polyWeight: 16
  },
  suspension: {
    key: 'suspension',
    label: 'Suspension',
    subtitle: 'Shock damping, oil grip & stability',
    maxLevel: 8,
    baseCost: 40,
    growth: 1.48,
    polyWeight: 18
  },
  cargo: {
    key: 'cargo',
    label: 'Cargo Multiplier',
    subtitle: '+30% cash per level & stacked crates',
    maxLevel: 8,
    baseCost: 50,
    growth: 1.54,
    polyWeight: 22
  }
};

export interface SaveData {
  cash: number;
  bestDistance: number;
  runsCompleted: number;
  upgrades: Record<UpgradeKey, number>;
  unlockedSkins: SkinId[];
  activeSkin: SkinId;
}

export interface InputState {
  gas: boolean;
  brake: boolean;
  boost: boolean;
}

export interface RunSummary {
  distanceMeters: number;
  checkpoints: number;
  coinsCollected: number;
  flipsLanded: number;
  baseEarnings: number;
  endReason: 'timeout' | 'crashed' | 'pit';
  doubledByAd: boolean;
  newBest: boolean;
}

export interface BridgePlank {
  x: number;
  width: number;
  y: number;
  triggered: boolean;
  triggerTimer: number;
  fallen: boolean;
  fallY: number;
  fallVy: number;
  rot: number;
}

export type HazardZone =
  | {
      id: number;
      type: 'bridge';
      startX: number;
      endX: number;
      deckY: number;
      planks: BridgePlank[];
    }
  | {
      id: number;
      type: 'wind';
      startX: number;
      endX: number;
      forceX: number;
      forceY: number;
      triggered: boolean;
    }
  | {
      id: number;
      type: 'spring';
      x: number;
      y: number;
      width: number;
      triggered: boolean;
      animTimer: number;
    }
  | {
      id: number;
      type: 'lowg';
      startX: number;
      endX: number;
      gravityScale: number;
    }
  | {
      id: number;
      type: 'oil';
      startX: number;
      endX: number;
      triggered: boolean;
    }
  | {
      id: number;
      type: 'gate';
      x: number;
      y: number;
      smashed: boolean;
      swingAngle: number;
      swingVel: number;
    }
  | {
      id: number;
      type: 'boostpad';
      x: number;
      y: number;
      width: number;
      triggered: boolean;
      flashTimer: number;
    };

export interface CoinItem {
  id: number;
  x: number;
  y: number;
  value: number;
  collected: boolean;
  bobOffset: number;
}

export interface CheckpointGate {
  id: number;
  x: number;
  y: number;
  reached: boolean;
  payout: number;
}

export interface TruckState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angularVel: number;
  wheelRot: number;
  rearGrounded: boolean;
  frontGrounded: boolean;
  rearCompression: number;
  frontCompression: number;
  squashX: number;
  squashY: number;
  roofContactTime: number;
  airTime: number;
  airSpinAccum: number;
  speedKmh: number;
}
