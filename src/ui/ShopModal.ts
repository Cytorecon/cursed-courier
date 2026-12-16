import type { GameEngine } from '../core/GameEngine';
import { getUpgradeCost } from '../core/GameState';
import { SKINS, UPGRADE_CONFIGS, type RunSummary, type UpgradeKey } from '../core/types';
import { renderSkinThumbnail } from './VehicleArt';

const REVEAL_FADE_MS = 200;

export class ShopModal {
  private backdrop: HTMLDivElement;
  private headlineEl: HTMLDivElement;
  private statsEl: HTMLDivElement;
  private cashBadge: HTMLDivElement;
  private playAgainBtn: HTMLButtonElement;
  private doubleBtn: HTMLButtonElement;
  private upgradesContainer: HTMLDivElement;
  private skinsContainer: HTMLDivElement;
  private rewardedPending = false;
  private rewardedFailed = false;
  private lastSummaryRef: RunSummary | null = null;
  private revealTimers: number[] = [];

  constructor(private readonly container: HTMLElement, private readonly engine: GameEngine) {
    this.backdrop = document.createElement('div');
    this.backdrop.style.cssText =
      `position:absolute;inset:0;display:none;align-items:flex-start;justify-content:center;padding:calc(64px + env(safe-area-inset-top, 0px)) 12px calc(16px + env(safe-area-inset-bottom, 0px));background:rgba(8,12,22,0.78);z-index:15;overflow-y:auto;transition:opacity ${REVEAL_FADE_MS}ms ease;`;

    const card = document.createElement('div');
    card.style.cssText =
      'width:min(680px,100%);flex-shrink:0;background:#0f172a;border:2px solid rgba(251,191,36,0.45);border-radius:20px;padding:18px 20px;box-shadow:0 24px 60px rgba(0,0,0,0.65);display:flex;flex-direction:column;gap:12px;margin:auto;';

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;';

    const titleWrap = document.createElement('div');
    this.headlineEl = document.createElement('div');
    this.headlineEl.style.cssText = 'font-size:22px;font-weight:900;color:#fde047;';
    this.statsEl = document.createElement('div');
    this.statsEl.style.cssText = 'font-size:13px;font-weight:600;color:#cbd5e1;margin-top:2px;';
    titleWrap.append(this.headlineEl, this.statsEl);

    this.cashBadge = document.createElement('div');
    this.cashBadge.style.cssText =
      'padding:8px 16px;border-radius:12px;background:#1e293b;border:1px solid #facc15;font-size:18px;font-weight:900;color:#fde047;';

    header.append(titleWrap, this.cashBadge);

    // Primary action sits right under the result so retry is always one click/tap, no scrolling
    this.playAgainBtn = document.createElement('button');
    this.playAgainBtn.type = 'button';
    this.playAgainBtn.style.cssText =
      'min-height:60px;padding:14px 24px;border-radius:14px;background:linear-gradient(180deg,#22c55e,#16a34a);color:#fff;font-size:20px;font-weight:900;letter-spacing:1px;box-shadow:0 4px 0 #14532d;display:flex;flex-direction:column;align-items:center;gap:2px;';
    this.playAgainBtn.addEventListener('click', () => {
      void this.engine.triggerPlayAgain();
    });

    this.doubleBtn = document.createElement('button');
    this.doubleBtn.type = 'button';
    this.doubleBtn.style.cssText =
      'min-height:48px;padding:10px 16px;border-radius:12px;background:linear-gradient(90deg,#7c3aed,#2563eb);color:#fff;font-weight:900;font-size:14px;display:none;align-items:center;justify-content:center;gap:8px;';
    this.doubleBtn.addEventListener('click', () => {
      if (this.rewardedPending) return;
      this.rewardedPending = true;
      this.rewardedFailed = false;
      this.sync();
      void this.engine.claimRewardedDoubleCash().then((granted) => {
        this.rewardedPending = false;
        this.rewardedFailed = !granted;
        this.sync();
      });
    });

    const upgradesLabel = document.createElement('div');
    upgradesLabel.textContent = 'GARAGE UPGRADES';
    upgradesLabel.style.cssText = 'font-size:11px;font-weight:800;letter-spacing:1px;color:#94a3b8;';

    this.upgradesContainer = document.createElement('div');
    this.upgradesContainer.style.cssText =
      'display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:10px;';

    const skinsLabel = document.createElement('div');
    skinsLabel.textContent = 'RIG SKINS';
    skinsLabel.style.cssText = 'font-size:11px;font-weight:800;letter-spacing:1px;color:#94a3b8;';

    this.skinsContainer = document.createElement('div');
    this.skinsContainer.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;';

    card.append(
      header,
      this.playAgainBtn,
      this.doubleBtn,
      upgradesLabel,
      this.upgradesContainer,
      skinsLabel,
      this.skinsContainer
    );
    this.backdrop.appendChild(card);
    this.container.appendChild(this.backdrop);

    this.engine.state.subscribe(() => this.sync());
    this.sync();
  }

  private sync(): void {
    const s = this.engine.state;
    if (s.phase !== 'summary') {
      this.clearRevealTimers();
      this.backdrop.style.display = 'none';
      this.lastSummaryRef = null;
      return;
    }

    const sum = s.lastSummary;
    if (sum !== this.lastSummaryRef) {
      this.lastSummaryRef = sum;
      this.rewardedPending = false;
      this.rewardedFailed = false;
      this.beginReveal();
    }
    this.backdrop.style.display = 'flex';

    const transitioning = this.engine.isTransitionPending();
    this.playAgainBtn.disabled = transitioning;
    this.playAgainBtn.style.opacity = transitioning ? '0.7' : '1';
    this.playAgainBtn.replaceChildren(
      this.makeSpan(transitioning ? 'AD BREAK…' : 'DRIVE AGAIN ▶', ''),
      this.makeSpan('SPACE / ENTER / TAP', 'font-size:10px;font-weight:800;letter-spacing:1.5px;opacity:0.8;')
    );

    if (sum) {
      const reasonTitle =
        sum.endReason === 'timeout'
          ? 'SHIFT COMPLETE!'
          : sum.endReason === 'pit'
            ? 'BRIDGE SNAPPED!'
            : 'RIG WRECKED!';
      const displayEarned = sum.doubledByAd ? sum.baseEarnings * 2 : sum.baseEarnings;
      this.headlineEl.textContent = `${reasonTitle}  +$${displayEarned}${sum.doubledByAd ? ' (2x!)' : ''}`;
      this.statsEl.textContent =
        `${sum.distanceMeters}m${sum.newBest ? ' — NEW BEST!' : ` (Best ${s.saveData.bestDistance}m)`}` +
        `  •  ${sum.checkpoints} Deliveries  •  ${sum.coinsCollected} Coins  •  ${sum.flipsLanded} Flips`;
      this.statsEl.style.color = sum.newBest ? '#4ade80' : '#cbd5e1';

      const offerRewarded = !sum.doubledByAd && sum.baseEarnings > 0 && this.engine.canShowRewarded();
      if (offerRewarded) {
        this.doubleBtn.style.display = 'flex';
        this.doubleBtn.disabled = this.rewardedPending || transitioning;
        this.doubleBtn.style.opacity = this.rewardedPending ? '0.7' : '1';
        this.doubleBtn.textContent = this.rewardedPending
          ? 'LOADING AD...'
          : this.rewardedFailed
            ? `NO REWARD — TRY 2x AGAIN (+$${sum.baseEarnings})`
            : `2x PAYOUT (WATCH AD) -> +$${sum.baseEarnings} BONUS`;
      } else {
        this.doubleBtn.style.display = 'none';
      }
    }

    this.cashBadge.textContent = `CASH: $${s.saveData.cash}`;
    this.renderUpgrades();
    this.renderSkins();
  }

  /** Fade the summary in after the crash beat; block clicks until the engine's retry lock expires. */
  private beginReveal(): void {
    this.clearRevealTimers();
    const lockMs = this.engine.getSummaryInputLockMs();
    this.backdrop.style.opacity = '0';
    this.backdrop.style.pointerEvents = 'none';
    this.revealTimers.push(
      window.setTimeout(() => {
        this.backdrop.style.opacity = '1';
      }, Math.max(0, lockMs - REVEAL_FADE_MS)),
      window.setTimeout(() => {
        this.backdrop.style.pointerEvents = 'auto';
      }, lockMs)
    );
  }

  private clearRevealTimers(): void {
    for (const id of this.revealTimers) window.clearTimeout(id);
    this.revealTimers = [];
  }

  private renderUpgrades(): void {
    const s = this.engine.state;
    this.upgradesContainer.replaceChildren();
    const keys: UpgradeKey[] = ['torque', 'suspension', 'cargo'];
    for (const key of keys) {
      const cfg = UPGRADE_CONFIGS[key];
      const level = s.saveData.upgrades[key];
      const maxed = level >= cfg.maxLevel;
      const cost = getUpgradeCost(key, level);
      const affordable = !maxed && s.saveData.cash >= cost;

      const box = document.createElement('div');
      box.style.cssText =
        'background:#1e293b;border:1px solid rgba(148,163,184,0.25);border-radius:14px;padding:11px;display:flex;flex-direction:column;justify-content:space-between;gap:8px;';

      const top = document.createElement('div');
      const name = this.makeSpan(`${cfg.label} (Lv.${level})`, 'display:block;font-weight:800;font-size:14px;color:#f8fafc;');
      const sub = this.makeSpan(
        `${cfg.subtitle} • ${this.formatStatPreview(key, level)}`,
        'display:block;font-size:11px;color:#94a3b8;margin-top:2px;'
      );

      const pips = document.createElement('div');
      pips.style.cssText = 'display:flex;gap:3px;margin-top:6px;';
      for (let i = 1; i <= cfg.maxLevel; i++) {
        const pip = document.createElement('div');
        pip.style.cssText = `flex:1;height:5px;border-radius:3px;background:${i <= level ? '#fbbf24' : '#334155'};`;
        pips.appendChild(pip);
      }
      top.append(name, sub, pips);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.disabled = !affordable;
      btn.textContent = maxed ? 'MAXED' : `UPGRADE $${cost}`;
      btn.style.cssText = `min-height:44px;padding:8px 10px;border-radius:9px;font-weight:800;font-size:13px;color:#0f172a;background:${
        maxed ? '#64748b' : affordable ? '#facc15' : '#475569'
      };opacity:${affordable || maxed ? '1' : '0.65'};cursor:${affordable ? 'pointer' : 'not-allowed'};`;
      btn.addEventListener('click', () => {
        this.engine.buyUpgrade(key);
      });

      box.append(top, btn);
      this.upgradesContainer.appendChild(box);
    }
  }

  private renderSkins(): void {
    const s = this.engine.state;
    this.skinsContainer.replaceChildren();
    for (const skin of SKINS) {
      const unlocked = s.saveData.unlockedSkins.includes(skin.id);
      const active = s.saveData.activeSkin === skin.id;
      const canBuy = !unlocked && s.saveData.cash >= skin.cost;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.cssText = `min-height:44px;padding:6px 8px;border-radius:12px;display:flex;flex-direction:column;align-items:stretch;gap:4px;background:${
        active ? '#1d4ed8' : '#1e293b'
      };border:2px solid ${active ? '#60a5fa' : canBuy ? 'rgba(250,204,21,0.55)' : 'rgba(148,163,184,0.22)'};color:#f8fafc;font-size:12px;font-weight:700;`;

      const thumb = document.createElement('canvas');
      thumb.style.cssText = `display:block;margin:0 auto;${unlocked || canBuy ? '' : 'opacity:0.45;filter:grayscale(0.6);'}`;
      renderSkinThumbnail(thumb, skin.id, 112, 56);

      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;';
      const label = this.makeSpan(skin.name, 'flex:1;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;');
      const tag = this.makeSpan(
        active ? 'ON' : unlocked ? 'USE' : `$${skin.cost}`,
        `font-size:11px;font-weight:800;color:${active ? '#93c5fd' : unlocked ? '#4ade80' : canBuy ? '#fde047' : '#94a3b8'};`
      );
      row.append(label, tag);

      btn.append(thumb, row);
      btn.addEventListener('click', () => {
        this.engine.selectOrBuySkin(skin.id);
      });
      this.skinsContainer.appendChild(btn);
    }
  }

  private makeSpan(text: string, css: string): HTMLSpanElement {
    const span = document.createElement('span');
    span.textContent = text;
    if (css) span.style.cssText = css;
    return span;
  }

  private formatStatPreview(key: UpgradeKey, level: number): string {
    if (key === 'torque') {
      return `${430 + (level - 1) * 48} max`;
    }
    if (key === 'suspension') {
      return `${Math.round(Math.min(68, 16 + (level - 1) * 7.5))}% oil grip`;
    }
    return `${(1 + (level - 1) * 0.3).toFixed(2)}x cash`;
  }
}
