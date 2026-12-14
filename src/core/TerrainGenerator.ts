import type { BridgePlank, CheckpointGate, CoinItem, HazardZone } from './types';

export const PIXELS_PER_METER = 18;
const CHECKPOINT_INTERVAL_PX = 120 * PIXELS_PER_METER; // Every 120m
const HAZARD_INTERVAL_PX = 680; // ~38m between troll traps

export class TerrainGenerator {
  private seed = 1;
  private hazards: HazardZone[] = [];
  private coins: CoinItem[] = [];
  private checkpoints: CheckpointGate[] = [];
  private generatedUntilX = 0;
  private nextId = 1;
  private nextHazardX = 620;
  private nextCheckpointX = CHECKPOINT_INTERVAL_PX;
  private hazardCounter = 0;

  reset(seed = Math.floor(Math.random() * 100000) + 1): void {
    this.seed = seed;
    this.hazards = [];
    this.coins = [];
    this.checkpoints = [];
    this.generatedUntilX = 0;
    this.nextId = 1;
    this.nextHazardX = 660;
    this.nextCheckpointX = CHECKPOINT_INTERVAL_PX;
    this.hazardCounter = 0;
    this.ensureGeneratedUntil(3200);
  }

  ensureGeneratedUntil(targetX: number): void {
    while (this.generatedUntilX < targetX) {
      const chunkEnd = this.generatedUntilX + 900;

      // Spawn checkpoints at steady 120m intervals
      while (this.nextCheckpointX <= chunkEnd) {
        const cy = this.getGroundHeight(this.nextCheckpointX);
        const index = Math.round(this.nextCheckpointX / CHECKPOINT_INTERVAL_PX);
        this.checkpoints.push({
          id: this.nextId++,
          x: this.nextCheckpointX,
          y: cy,
          reached: false,
          payout: 30 + index * 15
        });
        this.nextCheckpointX += CHECKPOINT_INTERVAL_PX;
      }

      // Spawn procedural troll hazards & coin trails
      while (this.nextHazardX <= chunkEnd) {
        this.spawnNextHazard(this.nextHazardX);
        const jitter = this.hash(this.hazardCounter * 17 + 3) * 260;
        this.nextHazardX += HAZARD_INTERVAL_PX + jitter;
      }

      this.generatedUntilX = chunkEnd;
    }

    // Prune far-behind entities to keep frame times flat
    const pruneBefore = targetX - 5500;
    if (pruneBefore > 0) {
      this.hazards = this.hazards.filter((h) => ('endX' in h ? h.endX : h.x) > pruneBefore);
      this.coins = this.coins.filter((c) => !c.collected && c.x > pruneBefore);
      this.checkpoints = this.checkpoints.filter((cp) => cp.x > pruneBefore);
    }
  }

  getHazards(): readonly HazardZone[] {
    return this.hazards;
  }

  getCoins(): readonly CoinItem[] {
    return this.coins;
  }

  getCheckpoints(): readonly CheckpointGate[] {
    return this.checkpoints;
  }

  /**
   * Raw continuous terrain elevation (without bridge gaps carved out).
   * Higher Y is lower on screen.
   */
  getGroundHeight(x: number): number {
    if (x <= 180) {
      return 420;
    }
    const ramp = Math.min(1, (x - 180) / 1400);
    const difficulty = Math.min(2.1, 1 + x / 16000);
    const s = this.seed * 0.137;

    const rollingHills =
      Math.sin(x * 0.0032 + s) * 62 +
      Math.sin(x * 0.0079 + s * 1.9) * 32 +
      Math.sin(x * 0.0175 + s * 3.1) * 12;

    const gradualSlope = Math.sin(x * 0.0011 + s * 0.7) * 55;
    return 420 + (rollingHills * difficulty + gradualSlope) * ramp;
  }

  /**
   * Surface height including collapsing bridge planks and canyon pits.
   * Returns chasm floor (1350) if x falls inside an open/collapsed bridge chasm.
   */
  getHeightAt(x: number): number {
    return this.getSurfaceHeight(x);
  }

  getSurfaceHeight(x: number): number {
    for (const h of this.hazards) {
      if (h.type === 'bridge' && x >= h.startX && x <= h.endX) {
        for (const plank of h.planks) {
          if (x >= plank.x && x <= plank.x + plank.width) {
            return plank.fallen ? 1350 : plank.y;
          }
        }
        return 1350;
      }
    }
    return this.getGroundHeight(x);
  }

  getSurfaceNormal(x: number): { nx: number; ny: number } {
    const dx = 4;
    const yL = this.getSurfaceHeight(x - dx);
    const yR = this.getSurfaceHeight(x + dx);
    if (yL > 1200 || yR > 1200) {
      return { nx: 0, ny: -1 };
    }
    const slopeX = dx * 2;
    const slopeY = yR - yL;
    const len = Math.hypot(slopeX, slopeY) || 1;
    // Normal pointing upward from terrain
    return { nx: slopeY / len, ny: -slopeX / len };
  }

  private spawnNextHazard(startX: number): void {
    this.hazardCounter++;
    const roll = this.hash(this.hazardCounter * 31 + this.seed);
    let kind: HazardZone['type'];
    if (this.hazardCounter === 1) {
      kind = 'spring';
    } else if (this.hazardCounter === 2) {
      kind = 'bridge';
    } else if (roll < 0.28) {
      kind = 'bridge';
    } else if (roll < 0.54) {
      kind = 'spring';
    } else if (roll < 0.78) {
      kind = 'wind';
    } else {
      kind = 'lowg';
    }

    if (kind === 'bridge') {
      const span = 210 + Math.floor(this.hash(this.hazardCounter * 7) * 85);
      const endX = startX + span;
      const yStart = this.getGroundHeight(startX);
      const yEnd = this.getGroundHeight(endX);
      const deckY = (yStart + yEnd) * 0.5;
      const plankCount = 6;
      const plankW = span / plankCount;
      const planks: BridgePlank[] = [];
      for (let i = 0; i < plankCount; i++) {
        const t = (i + 0.5) / plankCount;
        planks.push({
          x: startX + i * plankW,
          width: plankW + 1,
          y: yStart + (yEnd - yStart) * t,
          triggered: false,
          triggerTimer: 0,
          fallen: false,
          fallY: 0,
          fallVy: 0,
          rot: 0
        });
      }
      this.hazards.push({
        id: this.nextId++,
        type: 'bridge',
        startX,
        endX,
        deckY,
        planks
      });
      this.spawnCoinArc(startX + 35, endX - 35, Math.min(yStart, yEnd) - 85, 4);
    } else if (kind === 'spring') {
      const y = this.getGroundHeight(startX);
      this.hazards.push({
        id: this.nextId++,
        type: 'spring',
        x: startX,
        y,
        width: 46,
        triggered: false,
        animTimer: 0
      });
      this.spawnCoinArc(startX + 40, startX + 240, y - 165, 4);
    } else if (kind === 'wind') {
      const endX = startX + 300;
      const headwind = this.hash(this.hazardCounter * 13) > 0.35;
      this.hazards.push({
        id: this.nextId++,
        type: 'wind',
        startX,
        endX,
        forceX: headwind ? -520 : 420,
        forceY: -220,
        triggered: false
      });
      const midY = this.getGroundHeight(startX + 150);
      this.spawnCoinArc(startX + 60, endX - 40, midY - 105, 3);
    } else {
      const endX = startX + 360;
      this.hazards.push({
        id: this.nextId++,
        type: 'lowg',
        startX,
        endX,
        gravityScale: 0.38
      });
      const midY = this.getGroundHeight(startX + 180);
      this.spawnCoinArc(startX + 50, endX - 50, midY - 140, 5);
    }
  }

  private spawnCoinArc(startX: number, endX: number, peakY: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const cx = startX + (endX - startX) * t;
      const arcOffset = Math.sin(t * Math.PI) * 52;
      const groundY = this.getGroundHeight(cx);
      const cy = Math.min(groundY - 34, peakY - arcOffset + 35);
      this.coins.push({
        id: this.nextId++,
        x: cx,
        y: cy,
        value: 10,
        collected: false,
        bobOffset: i * 0.8
      });
    }
  }

  private hash(n: number): number {
    const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }
}
