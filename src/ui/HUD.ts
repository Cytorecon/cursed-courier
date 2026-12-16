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
  private pauseHint: HTMLDivElement;
  private lastCheckpointCount = 0;
  private pulseTimer: number | null = null;
  private muteBtn: HTMLButtonElement;
  private pauseBtn: HTMLButtonElement;
  private brakePedal: HTMLButtonElement;
  private gasPedal: HTMLButtonElement;

  constructor(private readonly container: HTMLElement, private readonly engine: GameEngine) {
    this.root = document.createElement('div');
    this.root.style.cssText = 'position:absolute;inset:0;pointer-events:none;';

    // Top-left controls: mute (always) + pause (during a run). Both >= 44px touch targets.
    const controls = document.createElement('div');
    controls.className = 'hud-controls';

    this.muteBtn = this.createHudButton('Toggle sound (M)');
    this.muteBtn.addEventListener('click', () => this.engine.toggleMute());

    this.pauseBtn = this.createHudButton('Pause (P / Esc)');
    this.pauseBtn.textContent = 'II';
    this.pauseBtn.style.fontSize = '16px';
    this.pauseBtn.addEventListener('click', () => this.engine.togglePause());

    controls.append(this.muteBtn, this.pauseBtn);

    // Ready state: zero splash screens, live background + floating PLAY trigger
    this.readyOverlay = document.createElement('div');
    this.readyOverlay.style.cssText =
      'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:72px 16px 16px;';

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
      'margin-top:4px;min-height:60px;padding:16px 52px;font-size:24px;font-weight:900;letter-spacing:1.5px;border-radius:16px;background:linear-gradient(180deg,#fb923c,#ea580c);color:#fff;box-shadow:0 6px 0 #9a3412,0 14px 28px rgba(0,0,0,0.45);transition:transform 0.08s ease;';
    playBtn.addEventListener('pointerdown', () => {
      playBtn.style.transform = 'translateY(3px)';
    });
    playBtn.addEventListener('pointerup', () => {
      playBtn.style.transform = 'translateY(0)';
    });
    playBtn.addEventListener('click', () => this.engine.startRun());

    const hint = document.createElement('div');
    hint.textContent =
      'D / → / Right Pedal = Gas   •   A / ← / Left Pedal = Brake & Tilt   •   M = Sound   •   P / Esc = Pause';
    hint.style.cssText =
      'max-width:560px;font-size:12px;font-weight:600;color:#cbd5e1;background:rgba(15,23,42,0.68);padding:6px 12px;border-radius:8px;text-align:center;line-height:1.5;';

    this.readyOverlay.append(title, subtitle, playBtn, hint);

    // Active run HUD
    this.playingHud = document.createElement('div');
    this.playingHud.style.cssText = 'position:absolute;inset:0;display:none;pointer-events:none;';

    const topBar = document.createElement('div');
    topBar.className = 'hud-topbar';

    const cashPill = this.createPill('rgba(250,204,21,0.45)', '#fde047');
    this.cashEl = document.createElement('span');
    cashPill.append(this.cashEl);

    const distPill = this.createPill('rgba(56,189,248,0.45)', '#38bdf8');
    this.distEl = document.createElement('span');
    distPill.append(this.distEl);

    const timerWrap = document.createElement('div');
    this.timerWrap = timerWrap;
    timerWrap.className = 'hud-timer';
    timerWrap.style.cssText =
      'position:relative;border-radius:10px;background:rgba(15,23,42,0.85);border:1px solid rgba(255,255,255,0.2);overflow:hidden;display:flex;align-items:center;justify-content:center;transition:box-shadow 0.15s ease,transform 0.15s ease;';
    this.timerFill = document.createElement('div');
    this.timerFill.style.cssText =
      'position:absolute;left:0;top:0;bottom:0;width:100%;background:linear-gradient(90deg,#22c55e,#eab308);transition:width 0.08s linear;';
    this.timerText = document.createElement('span');
    this.timerText.style.cssText = 'position:relative;z-index:1;font-weight:900;font-size:14px;color:#fff;text-shadow:0 1px 2px #000;';
    timerWrap.append(this.timerFill, this.timerText);

    const dropPill = this.createPill('rgba(74,222,128,0.45)', '#4ade80');
    dropPill.style.fontSize = '13px';
    this.nextDropEl = document.createElement('span');
    dropPill.append(this.nextDropEl);

    topBar.append(cashPill, distPill, timerWrap, dropPill);

    // Pause overlay: player pause (P/Esc/II) or blur/visibility pause. Ads draw their own UI.
    this.pauseOverlay = document.createElement('div');
    this.pauseOverlay.className = 'interactive';
    this.pauseOverlay.style.cssText =
      'position:absolute;inset:0;z-index:25;display:none;align-items:center;justify-content:center;flex-direction:column;gap:12px;background:rgba(2,6,23,0.45);padding:16px;';
    const pausedTitle = document.createElement('div');
    pausedTitle.textContent = 'PAUSED';
    pausedTitle.style.cssText = 'font-size:34px;font-weight:900;letter-spacing:3px;color:#f8fafc;text-shadow:0 3px 0 #0f172a;';
    const resumeBtn = document.createElement('button');
    resumeBtn.type = 'button';
    resumeBtn.textContent = '▶ RESUME';
    resumeBtn.style.cssText =
      'min-height:56px;min-width:180px;padding:12px 28px;border-radius:14px;background:linear-gradient(180deg,#22c55e,#16a34a);color:#fff;font-size:20px;font-weight:900;letter-spacing:1px;box-shadow:0 4px 0 #14532d;';
    this.pauseHint = document.createElement('div');
    this.pauseHint.style.cssText =
      'font-size:13px;font-weight:700;color:#cbd5e1;background:rgba(15,23,42,0.8);padding:6px 14px;border-radius:999px;text-align:center;';
    this.pauseOverlay.append(pausedTitle, resumeBtn, this.pauseHint);
    // Tapping anywhere on the overlay resumes: it clears both the blur and the player pause
    this.pauseOverlay.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.engine.resumeFromUserGesture();
      this.engine.setUserPaused(false);
    });

    // Universal tactile pedals (simultaneous pointer/touch + keyboard feedback)
    this.brakePedal = this.createPedal('BRAKE / TILT', 'left', '#ef4444');
    this.gasPedal = this.createPedal('GAS / FLIP', 'right', '#22c55e');

    this.bindPedal(this.brakePedal, 'brake');
    this.bindPedal(this.gasPedal, 'gas');

    this.playingHud.append(topBar, this.brakePedal, this.gasPedal);
    this.root.append(this.readyOverlay, this.playingHud, this.pauseOverlay, controls);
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

  private createHudButton(label: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.className = 'interactive hud-btn';
    btn.type = 'button';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    return btn;
  }

  private createPill(border: string, color: string): HTMLDivElement {
    const pill = document.createElement('div');
    pill.className = 'hud-pill';
    pill.style.border = `1px solid ${border}`;
    pill.style.color = color;
    return pill;
  }

  private createPedal(label: string, side: 'left' | 'right', accent: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.className = `interactive hud-pedal ${side}`;
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = `border-radius:14px;background:rgba(15,23,42,0.82);border:2px solid ${accent};color:#f8fafc;font-weight:900;font-size:13px;letter-spacing:0.5px;box-shadow:0 6px 18px rgba(0,0,0,0.45);transition:transform 0.06s ease;`;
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
    this.muteBtn.textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
    this.muteBtn.setAttribute('aria-pressed', String(muted));

    const playing = s.phase === 'playing';
    const userPaused = s.isSuspendedBy('user');
    this.readyOverlay.style.display = s.phase === 'ready' ? 'flex' : 'none';
    this.playingHud.style.display = playing ? 'block' : 'none';
    this.pauseBtn.style.display = playing ? '' : 'none';
    this.pauseBtn.textContent = userPaused ? '▶' : 'II';

    // Suspension clears held inputs; keep the pedal visuals in step
    this.updatePedalVisuals();

    const showPause = playing && s.suspended && !s.isSuspendedBy('ad');
    this.pauseOverlay.style.display = showPause ? 'flex' : 'none';
    if (showPause) {
      this.pauseHint.textContent = userPaused ? 'Tap, P or Esc to resume' : 'Click or tap to resume';
    }

    if (!playing) {
      this.lastCheckpointCount = 0;
    } else if (s.runCheckpoints > this.lastCheckpointCount) {
      this.lastCheckpointCount = s.runCheckpoints;
      this.pulseTimerBar();
    }

    if (playing) {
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
