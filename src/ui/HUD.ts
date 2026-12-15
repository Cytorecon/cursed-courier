import type { GameEngine } from '../core/GameEngine';

export class HUD {
  private root: HTMLDivElement;
  private readyOverlay: HTMLDivElement;
  private playingHud: HTMLDivElement;
  private cashEl: HTMLSpanElement;
  private distEl: HTMLSpanElement;
  private timerFill: HTMLDivElement;
  private timerText: HTMLSpanElement;
  private timerWrap: HTMLDivElement;
  private nextDropEl: HTMLSpanElement;
  private pauseOverlay: HTMLDivElement;
  private lastCheckpointCount = 0;
  private pulseTimer: number | null = null;
  private muteBtn: HTMLButtonElement;
  private brakePedal: HTMLButtonElement;
  private gasPedal: HTMLButtonElement;

  constructor(private readonly container: HTMLElement, private readonly engine: GameEngine) {
    this.root = document.createElement('div');
    this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;';

    // Top-left Audio Mute button (always accessible)
    this.muteBtn = document.createElement('button');
    this.muteBtn.className = 'interactive';
    this.muteBtn.type = 'button';
    this.muteBtn.style.cssText =
      'position:absolute;top:14px;left:14px;z-index:20;padding:8px 12px;border-radius:10px;background:rgba(15,23,42,0.82);color:#f8fafc;border:1px solid rgba(148,163,184,0.35);font-weight:700;font-size:13px;';
    this.muteBtn.addEventListener('click', () => this.engine.toggleMute());

    // Ready state: zero splash screens, live background + floating PLAY trigger
    this.readyOverlay = document.createElement('div');
    this.readyOverlay.style.cssText =
      'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:16px;';

    const title = document.createElement('div');
    title.textContent = 'CURSED COURIER';
    title.style.cssText =
      'font-size:clamp(28px,5vw,48px);font-weight:900;letter-spacing:1.5px;color:#fde047;text-shadow:0 4px 0 #7c2d12,0 8px 24px rgba(0,0,0,0.65);text-align:center;';

    const subtitle = document.createElement('div');
    subtitle.textContent = '30s Troll-Physics Delivery Run';
    subtitle.style.cssText =
      'font-size:14px;font-weight:700;color:#e2e8f0;background:rgba(15,23,42,0.72);padding:5px 14px;border-radius:999px;border:1px solid rgba(255,255,255,0.12);';

    const playBtn = document.createElement('button');
    playBtn.className = 'interactive';
    playBtn.type = 'button';
    playBtn.textContent = 'PLAY';
    playBtn.style.cssText =
      'margin-top:4px;padding:16px 52px;font-size:24px;font-weight:900;letter-spacing:1.5px;border-radius:16px;background:linear-gradient(180deg,#fb923c,#ea580c);color:#fff;box-shadow:0 6px 0 #9a3412,0 14px 28px rgba(0,0,0,0.45);transition:transform 0.08s ease;';
    playBtn.addEventListener('pointerdown', () => {
      playBtn.style.transform = 'translateY(3px)';
    });
    playBtn.addEventListener('pointerup', () => {
      playBtn.style.transform = 'translateY(0)';
    });
    playBtn.addEventListener('click', () => this.engine.startRun());

    const hint = document.createElement('div');
    hint.textContent = 'D / → / Right Pedal = Gas   •   A / ← / Left Pedal = Brake & Tilt';
    hint.style.cssText =
      'font-size:12px;font-weight:600;color:#cbd5e1;background:rgba(15,23,42,0.68);padding:6px 12px;border-radius:8px;text-align:center;';

    this.readyOverlay.append(title, subtitle, playBtn, hint);

    // Active run HUD
    this.playingHud = document.createElement('div');
    this.playingHud.style.cssText = 'position:absolute;inset:0;display:none;pointer-events:none;';

    const topBar = document.createElement('div');
    topBar.style.cssText =
      'position:absolute;top:14px;left:98px;right:14px;display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;';

    const cashPill = document.createElement('div');
    cashPill.style.cssText =
      'padding:7px 14px;border-radius:10px;background:rgba(15,23,42,0.82);border:1px solid rgba(250,204,21,0.45);font-weight:900;font-size:15px;color:#fde047;';
    this.cashEl = document.createElement('span');
    cashPill.append(this.cashEl);

    const distPill = document.createElement('div');
    distPill.style.cssText =
      'padding:7px 14px;border-radius:10px;background:rgba(15,23,42,0.82);border:1px solid rgba(56,189,248,0.45);font-weight:900;font-size:15px;color:#38bdf8;';
    this.distEl = document.createElement('span');
    distPill.append(this.distEl);

    const timerWrap = document.createElement('div');
    this.timerWrap = timerWrap;
    timerWrap.style.cssText =
      'position:relative;width:150px;height:32px;border-radius:10px;background:rgba(15,23,42,0.85);border:1px solid rgba(255,255,255,0.2);overflow:hidden;display:flex;align-items:center;justify-content:center;transition:box-shadow 0.15s ease,transform 0.15s ease;';
    this.timerFill = document.createElement('div');
    this.timerFill.style.cssText =
      'position:absolute;left:0;top:0;bottom:0;width:100%;background:linear-gradient(90deg,#22c55e,#eab308);transition:width 0.08s linear;';
    this.timerText = document.createElement('span');
    this.timerText.style.cssText = 'position:relative;z-index:1;font-weight:900;font-size:14px;color:#fff;text-shadow:0 1px 2px #000;';
    timerWrap.append(this.timerFill, this.timerText);

    const dropPill = document.createElement('div');
    dropPill.style.cssText =
      'padding:7px 12px;border-radius:10px;background:rgba(15,23,42,0.82);border:1px solid rgba(74,222,128,0.45);font-weight:900;font-size:13px;color:#4ade80;';
    this.nextDropEl = document.createElement('span');
    dropPill.append(this.nextDropEl);

    topBar.append(cashPill, distPill, timerWrap, dropPill);

    // Tap-to-resume overlay for blur/visibility pauses (ads draw their own UI, so not shown for ads)
    this.pauseOverlay = document.createElement('div');
    this.pauseOverlay.className = 'interactive';
    this.pauseOverlay.style.cssText =
      'position:absolute;inset:0;z-index:25;display:none;align-items:center;justify-content:center;flex-direction:column;gap:8px;background:rgba(2,6,23,0.35);';
    const pausedTitle = document.createElement('div');
    pausedTitle.textContent = 'PAUSED';
    pausedTitle.style.cssText = 'font-size:34px;font-weight:900;letter-spacing:3px;color:#f8fafc;text-shadow:0 3px 0 #0f172a;';
    const pausedHint = document.createElement('div');
    pausedHint.textContent = 'Click or tap to resume';
    pausedHint.style.cssText =
      'font-size:13px;font-weight:700;color:#cbd5e1;background:rgba(15,23,42,0.8);padding:6px 14px;border-radius:999px;';
    this.pauseOverlay.append(pausedTitle, pausedHint);
    this.pauseOverlay.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.engine.resumeFromUserGesture();
    });

    // Universal tactile pedals (simultaneous pointer/touch + keyboard feedback)
    this.brakePedal = this.createPedal('BRAKE / TILT', 'left:18px;', '#ef4444');
    this.gasPedal = this.createPedal('GAS / FLIP', 'right:18px;', '#22c55e');

    this.bindPedal(this.brakePedal, 'brake');
    this.bindPedal(this.gasPedal, 'gas');

    this.playingHud.append(topBar, this.brakePedal, this.gasPedal);
    this.root.append(this.muteBtn, this.readyOverlay, this.playingHud, this.pauseOverlay);
    this.container.appendChild(this.root);

    this.engine.state.subscribe(() => this.sync());
    this.sync();
  }

  updatePedalVisuals(): void {
    this.brakePedal.style.transform = this.engine.input.brake ? 'scale(0.94) translateY(3px)' : 'scale(1)';
    this.brakePedal.style.opacity = this.engine.input.brake ? '1' : '0.82';
    this.gasPedal.style.transform = this.engine.input.gas ? 'scale(0.94) translateY(3px)' : 'scale(1)';
    this.gasPedal.style.opacity = this.engine.input.gas ? '1' : '0.82';
  }

  private createPedal(label: string, sideCss: string, accent: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.className = 'interactive';
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = `position:absolute;bottom:18px;${sideCss}width:clamp(108px,18vw,152px);height:66px;border-radius:14px;background:rgba(15,23,42,0.82);border:2px solid ${accent};color:#f8fafc;font-weight:900;font-size:13px;letter-spacing:0.5px;box-shadow:0 6px 18px rgba(0,0,0,0.45);transition:transform 0.06s ease;`;
    return btn;
  }

  private bindPedal(btn: HTMLButtonElement, key: 'gas' | 'brake'): void {
    const release = () => {
      this.engine.input[key] = false;
      this.updatePedalVisuals();
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.engine.unlockAudio();
      btn.setPointerCapture(e.pointerId);
      this.engine.input[key] = true;
      this.updatePedalVisuals();
    });
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
  }

  private sync(): void {
    const s = this.engine.state;
    const muted = s.userMuted || s.platformMuted;
    this.muteBtn.textContent = muted ? 'AUDIO: OFF' : 'AUDIO: ON';

    this.readyOverlay.style.display = s.phase === 'ready' ? 'flex' : 'none';
    this.playingHud.style.display = s.phase === 'playing' ? 'block' : 'none';
    this.pauseOverlay.style.display =
      s.phase === 'playing' && s.suspended && !s.isSuspendedBy('ad') ? 'flex' : 'none';

    if (s.phase !== 'playing') {
      this.lastCheckpointCount = 0;
    } else if (s.runCheckpoints > this.lastCheckpointCount) {
      this.lastCheckpointCount = s.runCheckpoints;
      this.pulseTimerBar();
    }

    if (s.phase === 'playing') {
      const totalRunCash = s.saveData.cash + s.runEarnings;
      this.cashEl.textContent = `$${totalRunCash} (+$${s.runEarnings})`;
      this.distEl.textContent = `${s.runDistanceMeters}m`;

      const pct = Math.max(0, Math.min(100, (s.runTimeRemaining / s.runMaxTime) * 100));
      this.timerFill.style.width = `${pct}%`;
      this.timerFill.style.background =
        s.runTimeRemaining <= 6
          ? 'linear-gradient(90deg,#ef4444,#f97316)'
          : 'linear-gradient(90deg,#22c55e,#eab308)';
      this.timerText.textContent = `${s.runTimeRemaining.toFixed(1)}s`;
      this.nextDropEl.textContent = s.runNextCheckpointMeters > 0 ? `NEXT DROP ${s.runNextCheckpointMeters}m` : 'NEXT DROP —';
    }
  }

  /** Green glow + pop on the timer when a delivery adds bonus seconds. */
  private pulseTimerBar(): void {
    this.timerWrap.style.boxShadow = '0 0 0 3px #4ade80, 0 0 18px rgba(74,222,128,0.8)';
    this.timerWrap.style.transform = 'scale(1.12)';
    if (this.pulseTimer !== null) window.clearTimeout(this.pulseTimer);
    this.pulseTimer = window.setTimeout(() => {
      this.timerWrap.style.boxShadow = 'none';
      this.timerWrap.style.transform = 'scale(1)';
      this.pulseTimer = null;
    }, 420);
  }
}
