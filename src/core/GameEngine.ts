import type { PlatformPort } from './PlatformPort';
import { AudioSynth } from './AudioSynth';
import { GameStateStore, SAVE_STORAGE_KEY } from './GameState';
import { ParticleSystem } from './Particles';
import { PhysicsEngine, type PhysicsEvents } from './PhysicsEngine';
import { PIXELS_PER_METER, TerrainGenerator } from './TerrainGenerator';
import type { GamePhase, InputState, SkinId, TruckState, UpgradeKey } from './types';

/** Midroll pacing: at most one commercial break every N completed runs AND every N ms (any ad counts). */
export const MIDROLL_EVERY_RUNS = 3;
export const MIDROLL_MIN_GAP_MS = 45000;
/** Ignore retry input briefly after a run ends so held keys / stray taps can't skip the summary. */
const SUMMARY_LOCK_CRASH_MS = 650;
const SUMMARY_LOCK_TIMEOUT_MS = 300;
/** Forward speed (px/s) at which the camera's look-ahead lead saturates at 1. */
const CAMERA_LEAD_FULL_SPEED = 650;

export interface ScreenFlash {
  color: string;
  alpha: number;
}

export interface RenderSnapshot {
  truck: TruckState;
  terrain: TerrainGenerator;
  particles: ParticleSystem;
  /** Camera focus X in world px: pinned to the truck so framing never lags at high speed. */
  cameraX: number;
  cameraY: number;
  /** Smoothed 0..1 forward-speed ratio; the renderer turns it into viewport-aware look-ahead. */
  cameraLead: number;
  shakeX: number;
  shakeY: number;
  elapsedTime: number;
  inLowG: boolean;
  inWind: boolean;
  phase: GamePhase;
  timeRemaining: number;
  boosting: boolean;
  flash: ScreenFlash | null;
}

export class GameEngine {
  readonly state: GameStateStore;
  readonly audio: AudioSynth;
  readonly terrain: TerrainGenerator;
  readonly physics: PhysicsEngine;
  readonly particles: ParticleSystem;

  truck: TruckState;
  input: InputState = { gas: false, brake: false, boost: false };

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private resetTiming = true;
  private physicsAccum = 0;
  private elapsedTime = 0;
  private hitStopTimer = 0;
  private shakeTrauma = 0;
  private exhaustTimer = 0;
  private cameraX = 0;
  private cameraY = 260;
  private cameraLead = 0;
  private transitionPending = false;
  private rewardedPending = false;
  private runsSinceMidroll = 0;
  private lastAdAtMs = Number.NEGATIVE_INFINITY;
  private summaryShownAtMs = 0;
  private flashColor = '#ffffff';
  private flashTimer = 0;
  private flashDuration = 1;
  private renderCallback: ((snapshot: RenderSnapshot) => void) | null = null;

  constructor(private readonly platform: PlatformPort) {
    this.state = new GameStateStore();
    // Synchronous device prefs first, so the persisted mute applies before any click or SDK boot
    this.state.loadPreferences();
    this.audio = new AudioSynth();
    this.terrain = new TerrainGenerator();
    this.physics = new PhysicsEngine();
    this.particles = new ParticleSystem();

    this.terrain.reset(101);
    this.truck = this.physics.createInitialTruck(this.terrain);
    this.cameraX = this.truck.x;
    this.cameraY = this.truck.y - 110;

    this.state.onSuspendChange((suspended) => {
      this.audio.setSuspended(suspended);
      this.audio.setMuted(this.state.isEffectivelyMuted());
      if (suspended) {
        this.clearInputs();
        // Portals expect gameplayStop whenever the player can't actively play (ads, hidden tab, blur)
        this.platform.gameplayStop();
      } else {
        if (this.state.phase === 'playing') {
          this.platform.gameplayStart();
        }
        // Ignore the first frame delta after unpausing so physics never tunnels
        this.resetTiming = true;
        this.physicsAccum = 0;
        this.lastTimestamp = performance.now();
      }
    });
  }

  async boot(): Promise<void> {
    await this.platform.init({
      onSuspendChange: (suspended) => this.state.setSuspended(suspended, 'ad'),
      onMuteChange: (muted) => {
        this.state.setPlatformMuted(muted);
        this.audio.setMuted(this.state.isEffectivelyMuted());
      }
    });

    const saved = await this.platform.load(SAVE_STORAGE_KEY);
    this.state.hydrateSave(saved);
    this.state.setPlatformMuted(this.platform.isMuted());
    this.audio.setMuted(this.state.isEffectivelyMuted());
    this.platform.loadingFinished();
  }

  setRenderer(callback: (snapshot: RenderSnapshot) => void): void {
    this.renderCallback = callback;
  }

  startLoop(): void {
    if (this.rafId !== null) return;
    this.resetTiming = true;
    this.physicsAccum = 0;
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      this.rafId = window.requestAnimationFrame(tick);
      this.frame(now);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  unlockAudio(): void {
    this.audio.unlock();
    this.audio.setMuted(this.state.isEffectivelyMuted());
  }

  toggleMute(): void {
    this.unlockAudio();
    this.state.setUserMuted(!this.state.userMuted);
    this.audio.setMuted(this.state.isEffectivelyMuted());
  }

  /** Player pause (P / Esc / HUD button). Only meaningful mid-run; ads/blur keep their own reasons. */
  setUserPaused(paused: boolean): void {
    if (paused && this.state.phase !== 'playing') return;
    this.state.setSuspended(paused, 'user');
  }

  togglePause(): void {
    this.setUserPaused(!this.state.isSuspendedBy('user'));
  }

  /** A real pointer/key gesture proves the game window has focus again, so lift any blur pause. */
  resumeFromUserGesture(): void {
    this.state.setSuspended(false, 'blur');
  }

  clearInputs(): void {
    this.input.gas = false;
    this.input.brake = false;
    this.input.boost = false;
  }

  startRun(): void {
    this.state.setSuspended(false, 'user');
    this.unlockAudio();
    this.terrain.reset();
    this.particles.clear();
    this.truck = this.physics.createInitialTruck(this.terrain);
    this.physicsAccum = 0;
    this.resetTiming = true;
    this.hitStopTimer = 0;
    this.shakeTrauma = 0;

    this.state.phase = 'playing';
    this.state.runTimeRemaining = this.state.runMaxTime;
    this.state.runEarnings = 0;
    this.state.runCheckpoints = 0;
    this.state.runCoins = 0;
    this.state.runFlips = 0;
    this.state.runDistanceMeters = 0;
    this.state.runNextCheckpointMeters = 0;
    this.state.lastSummary = null;
    this.flashTimer = 0;
    this.state.notify();

    if (!this.state.suspended) {
      this.platform.gameplayStart();
    }
  }

  isTransitionPending(): boolean {
    return this.transitionPending;
  }

  canShowRewarded(): boolean {
    return this.platform.canShowAds();
  }

  /** How long retry input stays locked after the summary appears (longer after a crash so it reads). */
  getSummaryInputLockMs(): number {
    const reason = this.state.lastSummary?.endReason;
    return reason === 'crashed' || reason === 'pit' ? SUMMARY_LOCK_CRASH_MS : SUMMARY_LOCK_TIMEOUT_MS;
  }

  canQuickRetry(now = performance.now()): boolean {
    return (
      this.state.phase === 'summary' &&
      !this.state.suspended &&
      !this.transitionPending &&
      !this.rewardedPending &&
      now - this.summaryShownAtMs >= this.getSummaryInputLockMs()
    );
  }

  isMidrollDue(now = performance.now()): boolean {
    return (
      this.runsSinceMidroll >= MIDROLL_EVERY_RUNS &&
      now - this.lastAdAtMs >= MIDROLL_MIN_GAP_MS &&
      this.platform.canShowAds()
    );
  }

  /** Single-click / single-key retry from the summary screen (plays a paced midroll first if due). */
  async triggerPlayAgain(): Promise<boolean> {
    const now = performance.now();
    if (!this.canQuickRetry(now)) return false;
    this.transitionPending = true;
    this.state.notify();
    try {
      this.unlockAudio();
      if (this.isMidrollDue(now)) {
        this.runsSinceMidroll = 0;
        this.lastAdAtMs = now;
        await this.platform.showMidroll();
      }
      this.startRun();
      return true;
    } finally {
      this.transitionPending = false;
      this.state.notify();
    }
  }

  async claimRewardedDoubleCash(): Promise<boolean> {
    const summary = this.state.lastSummary;
    if (
      !summary ||
      summary.doubledByAd ||
      summary.baseEarnings <= 0 ||
      this.rewardedPending ||
      this.transitionPending ||
      this.state.phase !== 'summary'
    ) {
      return false;
    }
    this.rewardedPending = true;
    let granted = false;
    try {
      granted = await this.platform.showRewarded();
    } catch {
      granted = false;
    } finally {
      this.rewardedPending = false;
      // A rewarded ad also counts toward pacing so players never see two ads back-to-back
      this.lastAdAtMs = performance.now();
    }
    // Guard against the summary changing underneath a slow ad
    if (!granted || this.state.lastSummary !== summary || summary.doubledByAd) {
      this.state.notify();
      return false;
    }

    this.state.saveData.cash += summary.baseEarnings;
    summary.doubledByAd = true;
    this.audio.playCheckpoint();
    this.state.notify();
    await this.persistSave();
    return true;
  }

  buyUpgrade(key: UpgradeKey): boolean {
    this.unlockAudio();
    const ok = this.state.buyUpgrade(key);
    if (ok) {
      this.audio.playUpgrade();
      void this.persistSave();
    }
    return ok;
  }

  selectOrBuySkin(skinId: SkinId): boolean {
    this.unlockAudio();
    const res = this.state.selectOrBuySkin(skinId);
    if (res === 'bought' || res === 'selected') {
      this.audio.playUpgrade();
      void this.persistSave();
      return true;
    }
    return false;
  }

  async resetSaveForDebug(): Promise<void> {
    this.state.hydrateSave(null);
    this.state.saveData.cash = 0;
    this.state.saveData.bestDistance = 0;
    this.state.saveData.runsCompleted = 0;
    this.state.saveData.upgrades = { torque: 1, suspension: 1, cargo: 1 };
    this.state.saveData.unlockedSkins = ['van'];
    this.state.saveData.activeSkin = 'van';
    this.state.notify();
    await this.persistSave();
  }

  private async persistSave(): Promise<void> {
    await this.platform.save(SAVE_STORAGE_KEY, this.state.serializeSave());
  }

  private frame(now: number): void {
    // Deterministic suspension: freeze accumulator and audio when suspended
    if (this.state.suspended) {
      this.resetTiming = true;
      this.lastTimestamp = now;
      this.emitRender();
      return;
    }

    if (this.resetTiming) {
      this.lastTimestamp = now;
      this.resetTiming = false;
    }

    const rawDt = Math.min(0.05, Math.max(0, (now - this.lastTimestamp) / 1000));
    this.lastTimestamp = now;
    this.elapsedTime += rawDt;

    // Hit-stop freeze frame decay for juicy crashes & impacts
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - rawDt);
      this.shakeTrauma = Math.max(0, this.shakeTrauma - rawDt * 1.4);
      this.emitRender();
      return;
    }

    this.shakeTrauma = Math.max(0, this.shakeTrauma - rawDt * 1.9);
    this.flashTimer = Math.max(0, this.flashTimer - rawDt);

    if (this.state.phase === 'ready') {
      // Live idle preview animation before player presses PLAY
      this.truck.squashY = 1 + Math.sin(this.elapsedTime * 14) * 0.015;
      this.truck.squashX = 1 - Math.sin(this.elapsedTime * 14) * 0.01;
      this.exhaustTimer += rawDt;
      if (this.exhaustTimer > 0.2) {
        this.exhaustTimer = 0;
        this.particles.emitExhaust(this.truck.x - 42, this.truck.y + 8, 0, false, this.state.saveData.activeSkin);
      }
      this.particles.update(rawDt);
      this.audio.updateEngine(0.05, false, false);
      this.updateCamera(rawDt);
      this.emitRender();
      return;
    }

    if (this.state.phase === 'playing') {
      this.state.runTimeRemaining = Math.max(0, this.state.runTimeRemaining - rawDt);

      const FIXED_DT = 1 / 240;
      this.physicsAccum = Math.min(0.05, this.physicsAccum + rawDt);

      const events: PhysicsEvents = {
        landedImpact: 0,
        woodSnapped: [],
        springTriggered: [],
        windEntered: [],
        oilEntered: [],
        gateSmashed: [],
        boostPadTriggered: [],
        coinCollected: [],
        checkpointReached: [],
        flipLanded: null,
        crashed: null
      };

      while (this.physicsAccum >= FIXED_DT) {
        this.physics.step(
          this.truck,
          this.terrain,
          this.input,
          this.state.saveData,
          FIXED_DT,
          events
        );
        this.physicsAccum -= FIXED_DT;
        if (events.crashed) break;
      }

      this.terrain.ensureGeneratedUntil(this.truck.x + 2600);
      this.processPhysicsEvents(events);

      const meters = Math.max(0, Math.floor((this.truck.x - 95) / PIXELS_PER_METER));
      this.state.runDistanceMeters = Math.max(this.state.runDistanceMeters, meters);
      this.state.runNextCheckpointMeters = this.computeNextCheckpointMeters();

      // Exhaust & tire dirt particles
      this.exhaustTimer += rawDt;
      if (this.exhaustTimer > (this.input.gas ? 0.045 : 0.14)) {
        this.exhaustTimer = 0;
        const cos = Math.cos(this.truck.angle);
        const sin = Math.sin(this.truck.angle);
        const exX = this.truck.x - 42 * cos - 8 * sin;
        const exY = this.truck.y - 42 * sin + 8 * cos;
        this.particles.emitExhaust(
          exX,
          exY,
          this.truck.vx * 0.25,
          this.input.boost,
          this.state.saveData.activeSkin
        );

        if ((this.truck.rearGrounded || this.truck.frontGrounded) && Math.abs(this.truck.vx) > 95) {
          this.particles.emitBurst(
            this.truck.x - 24 * cos,
            this.truck.y + 26,
            2,
            ['#a16207', '#ca8a04', '#78350f'],
            [35, 110],
            [3, 5],
            360
          );
        }
      }

      this.audio.updateEngine(Math.abs(this.truck.vx) / 550, this.input.gas, true);

      if (events.crashed) {
        this.finishRun(events.crashed);
      } else if (this.state.runTimeRemaining <= 0) {
        this.finishRun('timeout');
      }
      this.state.notify();
    } else {
      this.audio.updateEngine(0, false, false);
    }

    this.particles.update(rawDt);
    this.updateCamera(rawDt);
    this.emitRender();
  }

  private processPhysicsEvents(events: PhysicsEvents): void {
    const mult = this.state.getCargoMultiplier();

    if (events.landedImpact > 0.18) {
      this.audio.playSuspensionCreak(events.landedImpact);
      this.shakeTrauma = Math.min(1, this.shakeTrauma + events.landedImpact * 0.35);
      this.particles.emitBurst(
        this.truck.x,
        this.truck.y + 26,
        7,
        ['#d97706', '#92400e', '#fde68a'],
        [60, 170],
        [3, 6]
      );
    }

    for (const snap of events.woodSnapped) {
      this.audio.playWoodSnap();
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.18);
      this.particles.emitBurst(
        snap.x,
        snap.y,
        9,
        ['#92400e', '#b45309', '#78350f'],
        [70, 210],
        [4, 8],
        640,
        'rect'
      );
    }

    for (const spr of events.springTriggered) {
      this.audio.playSpring();
      this.hitStopTimer = 0.04;
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.45);
      this.particles.emitBurst(
        spr.x,
        spr.y - 10,
        14,
        ['#f97316', '#facc15', '#ffffff'],
        [120, 320],
        [4, 8]
      );
      this.particles.spawnPopup(spr.x, spr.y - 45, 'BOING!', '#fb923c', 1.2);
    }

    for (const w of events.windEntered) {
      this.audio.playGust();
      this.particles.spawnPopup(w.x, w.y - 25, 'HEADWIND!', '#38bdf8', 1.05);
    }

    for (const oil of events.oilEntered) {
      this.audio.playSkid();
      this.particles.emitBurst(
        oil.x,
        oil.y + 38,
        8,
        ['#a855f7', '#312e81', '#0f172a'],
        [45, 130],
        [3, 6]
      );
      this.particles.spawnPopup(oil.x, oil.y - 24, 'OIL SLICK!', '#c084fc', 1.08);
    }

    for (const gate of events.gateSmashed) {
      this.audio.playGateSmash();
      this.hitStopTimer = 0.03;
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.35);
      this.particles.emitBurst(
        gate.x,
        gate.y,
        12,
        ['#facc15', '#ef4444', '#1e293b'],
        [80, 240],
        [4, 8],
        520,
        'rect'
      );
      this.particles.spawnPopup(gate.x, gate.y - 25, 'TOLL SMASHED!', '#f87171', 1.15);
    }

    for (const pad of events.boostPadTriggered) {
      this.audio.playBoostPad();
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.3);
      this.particles.emitBurst(
        pad.x,
        pad.y,
        14,
        ['#4ade80', '#fde047', '#ffffff'],
        [100, 280],
        [4, 7]
      );
      this.particles.spawnPopup(pad.x, pad.y - 32, 'FAKE FINISH! TURBO!', '#4ade80', 1.2);
    }

    for (const coin of events.coinCollected) {
      const earned = Math.round(coin.value * mult);
      this.state.runEarnings += earned;
      this.state.runCoins += 1;
      this.audio.playCoin();
      this.particles.emitBurst(
        coin.x,
        coin.y,
        8,
        ['#fde047', '#facc15', '#ffffff'],
        [60, 180],
        [3, 6],
        240
      );
      this.particles.spawnPopup(coin.x, coin.y - 18, `+$${earned}`, '#fde047', 1);
    }

    for (const cp of events.checkpointReached) {
      const earned = Math.round(cp.payout * mult);
      this.state.runEarnings += earned;
      this.state.runCheckpoints += 1;
      // Grant +3.5s momentum bonus on checkpoint so skilled runs chain further!
      this.state.runTimeRemaining = Math.min(this.state.runMaxTime, this.state.runTimeRemaining + 3.5);
      this.audio.playCheckpoint();
      this.hitStopTimer = 0.035;
      this.particles.emitBurst(
        cp.x,
        cp.y,
        18,
        ['#4ade80', '#fde047', '#38bdf8'],
        [100, 260],
        [4, 8],
        340,
        'rect'
      );
      this.particles.spawnPopup(cp.x, cp.y - 25, `DELIVERY +$${earned} (+3.5s)`, '#4ade80', 1.25);
      this.triggerFlash('#4ade80', 0.45);
    }

    if (events.flipLanded) {
      const bonus = Math.round(25 * mult);
      this.state.runEarnings += bonus;
      this.state.runFlips += 1;
      this.audio.playFlipBonus();
      this.particles.spawnPopup(events.flipLanded.x, events.flipLanded.y, `SICK FLIP! +$${bonus}`, '#f472b6', 1.15);
    }
  }

  private finishRun(reason: 'timeout' | 'crashed' | 'pit'): void {
    this.platform.gameplayStop();
    this.clearInputs();

    if (reason === 'crashed' || reason === 'pit') {
      this.audio.playCrash();
      this.hitStopTimer = 0.085;
      this.shakeTrauma = 1;
      this.triggerFlash('#ef4444', 0.5);
      this.particles.emitBurst(
        this.truck.x,
        this.truck.y,
        28,
        ['#ef4444', '#f97316', '#facc15', '#475569'],
        [120, 420],
        [5, 11],
        620,
        'rect'
      );
    } else {
      this.audio.playCheckpoint();
    }

    // Always award distance payout so even chaotic 10-second crashes feel rewarding
    const distBonus = Math.round(this.state.runDistanceMeters * 0.3 * this.state.getCargoMultiplier());
    const totalBase = Math.max(15, this.state.runEarnings + distBonus);

    const previousBest = this.state.saveData.bestDistance;
    this.state.saveData.cash += totalBase;
    this.state.saveData.bestDistance = Math.max(this.state.saveData.bestDistance, this.state.runDistanceMeters);
    this.state.saveData.runsCompleted += 1;

    this.state.lastSummary = {
      distanceMeters: this.state.runDistanceMeters,
      checkpoints: this.state.runCheckpoints,
      coinsCollected: this.state.runCoins,
      flipsLanded: this.state.runFlips,
      baseEarnings: totalBase,
      endReason: reason,
      doubledByAd: false,
      newBest: this.state.runDistanceMeters > previousBest && this.state.runDistanceMeters > 0
    };
    this.runsSinceMidroll += 1;
    this.summaryShownAtMs = performance.now();
    this.state.phase = 'summary';
    this.state.notify();
    void this.persistSave();
  }

  private triggerFlash(color: string, duration: number): void {
    this.flashColor = color;
    this.flashDuration = duration;
    this.flashTimer = duration;
  }

  private computeNextCheckpointMeters(): number {
    let best = Number.POSITIVE_INFINITY;
    for (const cp of this.terrain.getCheckpoints()) {
      if (!cp.reached && cp.x > this.truck.x && cp.x < best) {
        best = cp.x;
      }
    }
    return Number.isFinite(best) ? Math.ceil((best - this.truck.x) / PIXELS_PER_METER) : 0;
  }

  private updateCamera(dt: number): void {
    // Horizontal focus tracks the truck exactly (a lerp here lags ~v/k px and shoves the rig toward
    // the right edge on narrow screens). Only the speed-based lead is smoothed, so zoom/anchor ease.
    this.cameraX = this.truck.x;
    const leadTarget = Math.max(0, Math.min(1, this.truck.vx / CAMERA_LEAD_FULL_SPEED));
    this.cameraLead += (leadTarget - this.cameraLead) * (1 - Math.exp(-2.5 * dt));
    const targetCamY = Math.min(360, this.truck.y - 40);
    const lerp = Math.min(1, dt * 7.5);
    this.cameraY += (targetCamY - this.cameraY) * lerp;
  }

  private emitRender(): void {
    if (!this.renderCallback) return;
    const shakeMag = this.shakeTrauma * this.shakeTrauma * 16;
    const shakeX = (Math.random() * 2 - 1) * shakeMag;
    const shakeY = (Math.random() * 2 - 1) * shakeMag;

    let inLowG = false;
    let inWind = false;
    for (const h of this.terrain.getHazards()) {
      if (h.type === 'lowg' && this.truck.x >= h.startX && this.truck.x <= h.endX) {
        inLowG = true;
      } else if (h.type === 'wind' && this.truck.x >= h.startX && this.truck.x <= h.endX) {
        inWind = true;
      }
    }

    this.renderCallback({
      truck: this.truck,
      terrain: this.terrain,
      particles: this.particles,
      cameraX: this.cameraX,
      cameraY: this.cameraY,
      cameraLead: this.cameraLead,
      shakeX,
      shakeY,
      elapsedTime: this.elapsedTime,
      inLowG,
      inWind,
      phase: this.state.phase,
      timeRemaining: this.state.runTimeRemaining,
      boosting: this.state.phase === 'playing' && this.input.boost && this.input.gas,
      flash:
        this.flashTimer > 0
          ? { color: this.flashColor, alpha: (this.flashTimer / this.flashDuration) * 0.35 }
          : null
    });
  }
}
