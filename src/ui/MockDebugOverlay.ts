import type { GameEngine } from '../core/GameEngine';
import type { MockAdEvent, PlatformAdapter } from '../platform/PlatformAdapter';

export class MockDebugOverlay {
  private panelOpen = false;
  private drawer: HTMLDivElement;
  private statusText: HTMLDivElement;
  private adModal: HTMLDivElement;
  private adTitle: HTMLDivElement;
  private adCountdown: HTMLDivElement;
  private skipBtn: HTMLButtonElement;
  private currentAdEvent: MockAdEvent = { active: false, kind: null, remainingMs: 0 };

  constructor(
    private readonly container: HTMLElement,
    private readonly engine: GameEngine,
    private readonly platform: PlatformAdapter
  ) {
    const wrapper = document.createElement('div');
    wrapper.style.cssText = 'position:absolute;top:14px;right:14px;z-index:30;display:flex;flex-direction:column;align-items:flex-end;gap:6px;';

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'interactive';
    toggleBtn.type = 'button';
    toggleBtn.textContent = `SDK: ${platform.id.toUpperCase()}`;
    toggleBtn.style.cssText =
      'padding:7px 11px;border-radius:10px;background:rgba(15,23,42,0.86);color:#38bdf8;border:1px solid rgba(56,189,248,0.45);font-size:11px;font-weight:800;';

    this.drawer = document.createElement('div');
    this.drawer.className = 'interactive';
    this.drawer.style.cssText =
      'display:none;width:230px;padding:10px;border-radius:12px;background:rgba(15,23,42,0.95);border:1px solid rgba(56,189,248,0.4);color:#e2e8f0;font-size:11px;flex-direction:column;gap:7px;box-shadow:0 12px 30px rgba(0,0,0,0.55);';

    this.statusText = document.createElement('div');
    this.statusText.style.cssText = 'font-family:monospace;font-size:11px;color:#94a3b8;line-height:1.4;';

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px;';

    const midrollBtn = this.makeActionBtn('Test Midroll', () => void this.platform.showMidroll());
    const rewardBtn = this.makeActionBtn('Test Rewarded', () => void this.platform.showRewarded());
    const muteBtn = this.makeActionBtn('SDK Mute', () => {
      this.platform.setDebugMute?.(!this.platform.isMuted());
      this.refreshStatus();
    });
    const resetBtn = this.makeActionBtn('Reset Save', () => void this.engine.resetSaveForDebug());

    btnRow.append(midrollBtn, rewardBtn, muteBtn, resetBtn);
    this.drawer.append(this.statusText, btnRow);

    toggleBtn.addEventListener('click', () => {
      this.panelOpen = !this.panelOpen;
      this.drawer.style.display = this.panelOpen ? 'flex' : 'none';
      this.refreshStatus();
    });

    wrapper.append(toggleBtn, this.drawer);
    this.container.appendChild(wrapper);

    // Simulated Ad Modal (triggers during MockAdapter showMidroll / showRewarded)
    this.adModal = document.createElement('div');
    this.adModal.className = 'interactive';
    this.adModal.style.cssText =
      'position:absolute;inset:0;z-index:50;display:none;align-items:center;justify-content:center;background:rgba(2,6,23,0.88);padding:20px;';

    const adBox = document.createElement('div');
    adBox.style.cssText =
      'width:min(360px,100%);background:#1e293b;border:2px solid #a855f7;border-radius:16px;padding:20px;text-align:center;display:flex;flex-direction:column;gap:12px;';

    this.adTitle = document.createElement('div');
    this.adTitle.style.cssText = 'font-size:18px;font-weight:900;color:#e9d5ff;';

    this.adCountdown = document.createElement('div');
    this.adCountdown.style.cssText = 'font-size:13px;color:#cbd5e1;font-weight:700;';

    this.skipBtn = document.createElement('button');
    this.skipBtn.type = 'button';
    this.skipBtn.textContent = 'Simulate Ad Skip / Fail';
    this.skipBtn.style.cssText =
      'padding:8px 12px;border-radius:9px;background:#475569;color:#fff;font-size:12px;font-weight:700;';
    this.skipBtn.addEventListener('click', () => {
      this.currentAdEvent.resolveChoice?.(false);
    });

    adBox.append(this.adTitle, this.adCountdown, this.skipBtn);
    this.adModal.appendChild(adBox);
    this.container.appendChild(this.adModal);

    this.platform.onMockAdState?.((evt) => {
      this.currentAdEvent = evt;
      if (evt.active) {
        this.adModal.style.display = 'flex';
        this.adTitle.textContent = evt.kind === 'rewarded' ? 'MOCK REWARDED AD' : 'MOCK COMMERCIAL BREAK';
        this.adCountdown.textContent = `Game & Audio Suspended • ${(evt.remainingMs / 1000).toFixed(1)}s`;
        this.skipBtn.style.display = evt.kind === 'rewarded' ? 'inline-block' : 'none';
      } else {
        this.adModal.style.display = 'none';
      }
      this.refreshStatus();
    });

    this.engine.state.subscribe(() => this.refreshStatus());
    this.refreshStatus();
  }

  private makeActionBtn(label: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText =
      'padding:6px 8px;border-radius:7px;background:#1e293b;color:#f8fafc;border:1px solid #475569;font-size:11px;font-weight:700;';
    btn.addEventListener('click', onClick);
    return btn;
  }

  private refreshStatus(): void {
    if (!this.panelOpen) return;
    const s = this.engine.state;
    const lastEvt = this.platform.getLastLifecycleEvent?.() ?? 'n/a';
    this.statusText.innerHTML =
      `phase: <b>${s.phase}</b><br>` +
      `suspended: <b>${String(s.suspended)}</b><br>` +
      `sdkMuted: <b>${String(this.platform.isMuted())}</b><br>` +
      `lastCall: <b>${lastEvt}</b>`;
  }
}
