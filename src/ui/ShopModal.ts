import type { GameEngine } from '../core/GameEngine';
import { getUpgradeCost } from '../core/GameState';
import { SKINS, UPGRADE_CONFIGS, type UpgradeKey } from '../core/types';

export class ShopModal {
  private backdrop: HTMLDivElement;
  private headlineEl: HTMLDivElement;
  private statsEl: HTMLDivElement;
  private cashBadge: HTMLDivElement;
  private doubleBtn: HTMLButtonElement;
  private upgradesContainer: HTMLDivElement;
  private skinsContainer: HTMLDivElement;
  private rewardedPending = false;
  private rewardedFailed = false;
  private lastSummaryRef: unknown = null;

  constructor(private readonly container: HTMLElement, private readonly engine: GameEngine) {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'interactive';
    this.backdrop.style.cssText =
      'position:absolute;inset:0;display:none;align-items:center;justify-content:center;padding:16px;background:rgba(8,12,22,0.78);z-index:15;overflow-y:auto;';

    const card = document.createElement('div');
    card.style.cssText =
      'width:min(680px,100%);background:#0f172a;border:2px solid rgba(251,191,36,0.45);border-radius:20px;padding:18px 20px;box-shadow:0 24px 60px rgba(0,0,0,0.65);display:flex;flex-direction:column;gap:14px;';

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

    this.doubleBtn = document.createElement('button');
    this.doubleBtn.type = 'button';
    this.doubleBtn.style.cssText =
      'padding:10px 16px;border-radius:12px;background:linear-gradient(90deg,#7c3aed,#2563eb);color:#fff;font-weight:900;font-size:14px;display:none;align-items:center;justify-content:center;gap:8px;';
    this.doubleBtn.addEventListener('click', () => {
      if (this.rewardedPending) return;
      this.rewardedPending = true;
      this.rewardedFailed = false;
      this.sync();
      void this.engine.claimRewardedDoubleCash().then((granted) => {
        this.rewardedPending = false;
        if (!granted) {
          this.rewardedFailed = true;
        }
        this.sync();
      });
    });

    this.upgradesContainer = document.createElement('div');
    this.upgradesContainer.style.cssText =
      'display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:10px;';

    const skinsLabel = document.createElement('div');
    skinsLabel.textContent = 'RIG SKINS';
    skinsLabel.style.cssText = 'font-size:11px;font-weight:800;letter-spacing:1px;color:#94a3b8;';

    this.skinsContainer = document.createElement('div');
    this.skinsContainer.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;';

    const playAgainBtn = document.createElement('button');
    playAgainBtn.type = 'button';
    playAgainBtn.textContent = 'DRIVE AGAIN';
    playAgainBtn.style.cssText =
      'padding:14px 24px;border-radius:14px;background:linear-gradient(180deg,#22c55e,#16a34a);color:#fff;font-size:18px;font-weight:900;letter-spacing:1px;box-shadow:0 4px 0 #14532d;';
    playAgainBtn.addEventListener('click', () => {
      void this.engine.triggerPlayAgain();
    });

    card.append(header, this.doubleBtn, this.upgradesContainer, skinsLabel, this.skinsContainer, playAgainBtn);
    this.backdrop.appendChild(card);
    this.container.appendChild(this.backdrop);

    this.engine.state.subscribe(() => this.sync());
    this.sync();
  }

  private sync(): void {
    const s = this.engine.state;
    if (s.phase !== 'summary') {
      this.backdrop.style.display = 'none';
      return;
    }
    this.backdrop.style.display = 'flex';

    const sum = s.lastSummary;
    if (sum !== this.lastSummaryRef) {
      this.lastSummaryRef = sum;
      this.rewardedPending = false;
      this.rewardedFailed = false;
    }

    if (sum) {
      const reasonTitle =
        sum.endReason === 'timeout'
          ? 'SHIFT COMPLETE!'
          : sum.endReason === 'pit'
            ? 'BRIDGE SNAPPED!'
            : 'RIG WRECKED!';
      const displayEarned = sum.doubledByAd ? sum.baseEarnings * 2 : sum.baseEarnings;
      this.headlineEl.textContent = `${reasonTitle}  +$${displayEarned}${sum.doubledByAd ? ' (2x!)' : ''}`;
      this.statsEl.textContent = `${sum.distanceMeters}m (Best ${s.saveData.bestDistance}m)  •  ${sum.checkpoints} Deliveries  •  ${sum.flipsLanded} Flips`;

      if (!sum.doubledByAd && sum.baseEarnings > 0) {
        this.doubleBtn.style.display = 'flex';
        this.doubleBtn.disabled = this.rewardedPending;
        this.doubleBtn.style.opacity = this.rewardedPending ? '0.7' : '1';
        this.doubleBtn.textContent = this.rewardedPending
          ? 'LOADING AD...'
          : this.rewardedFailed
            ? `AD SKIPPED — RETRY 2x PAYOUT (+$${sum.baseEarnings})`
            : `2x PAYOUT (WATCH AD) -> +$${sum.baseEarnings} BONUS`;
      } else {
        this.doubleBtn.style.display = 'none';
      }
    }

    this.cashBadge.textContent = `CASH: $${s.saveData.cash}`;

    // Render 3 upgrade cards
    this.upgradesContainer.innerHTML = '';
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
      const name = document.createElement('div');
      name.textContent = `${cfg.label} (Lv.${level})`;
      name.style.cssText = 'font-weight:800;font-size:14px;color:#f8fafc;';
      const sub = document.createElement('div');
      sub.textContent = `${cfg.subtitle} • ${this.formatStatPreview(key, level)}`;
      sub.style.cssText = 'font-size:11px;color:#94a3b8;margin-top:2px;';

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
      btn.style.cssText = `padding:8px 10px;border-radius:9px;font-weight:800;font-size:12px;color:#0f172a;background:${
        maxed ? '#64748b' : affordable ? '#facc15' : '#475569'
      };opacity:${affordable || maxed ? '1' : '0.65'};cursor:${affordable ? 'pointer' : 'not-allowed'};`;
      btn.addEventListener('click', () => {
        this.engine.buyUpgrade(key);
      });

      box.append(top, btn);
      this.upgradesContainer.appendChild(box);
    }

    // Render skins
    this.skinsContainer.innerHTML = '';
    for (const skin of SKINS) {
      const unlocked = s.saveData.unlockedSkins.includes(skin.id);
      const active = s.saveData.activeSkin === skin.id;
      const canBuy = !unlocked && s.saveData.cash >= skin.cost;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.cssText = `padding:8px 10px;border-radius:10px;display:flex;align-items:center;justify-content:space-between;gap:6px;background:${
        active ? '#1d4ed8' : '#1e293b'
      };border:2px solid ${active ? '#60a5fa' : 'rgba(148,163,184,0.22)'};color:#f8fafc;font-size:12px;font-weight:700;`;

      const swatch = document.createElement('span');
      swatch.style.cssText = `width:14px;height:14px;border-radius:4px;background:${skin.bodyColor};flex-shrink:0;`;

      const label = document.createElement('span');
      label.textContent = skin.name;
      label.style.cssText = 'flex:1;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';

      const tag = document.createElement('span');
      tag.textContent = active ? 'ON' : unlocked ? 'USE' : `$${skin.cost}`;
      tag.style.cssText = `font-size:11px;font-weight:800;color:${
        active ? '#93c5fd' : unlocked ? '#4ade80' : canBuy ? '#fde047' : '#94a3b8'
      };`;

      btn.append(swatch, label, tag);
      btn.addEventListener('click', () => {
        this.engine.selectOrBuySkin(skin.id);
      });
      this.skinsContainer.appendChild(btn);
    }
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
