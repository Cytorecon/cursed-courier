import type { RenderSnapshot } from '../core/GameEngine';
import { PIXELS_PER_METER } from '../core/TerrainGenerator';
import type { HazardZone, SkinId } from '../core/types';
import { computeCameraFraming } from './CameraFraming';
import { drawVehicle } from './VehicleArt';

/** How far ahead (world px) an upcoming hazard starts being telegraphed on the HUD. */
const HAZARD_WARN_DISTANCE = 950;

const HAZARD_WARNINGS: Record<HazardZone['type'], { label: string; color: string }> = {
  bridge: { label: 'WEAK BRIDGE', color: '#f87171' },
  spring: { label: 'LAUNCH SPRING', color: '#fb923c' },
  wind: { label: 'HEADWIND', color: '#38bdf8' },
  lowg: { label: 'LOW-G ZONE', color: '#c084fc' },
  oil: { label: 'OIL SLICK', color: '#c084fc' },
  gate: { label: 'TOLL GATE', color: '#facc15' },
  boostpad: { label: 'FINISH LINE?!', color: '#4ade80' }
};

export class CanvasRenderer {
  private ctx: CanvasRenderingContext2D;
  private width = 1280;
  private height = 720;
  private dpr = 1;
  private zoom = 1;
  private anchorX = 0.3;
  private lastFrameTime = -1;
  private snapFraming = true;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error('Could not acquire 2D canvas context');
    }
    this.ctx = context;
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = Math.max(320, window.innerWidth);
    this.height = Math.max(240, window.innerHeight);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.snapFraming = true;
  }

  /** Eases zoom/anchor toward the viewport-aware target framing (snaps on first frame / resize). */
  private updateFraming(snapshot: RenderSnapshot): void {
    const target = computeCameraFraming(this.width, this.height, snapshot.cameraLead);
    const dt = this.lastFrameTime < 0 ? 0 : Math.max(0, snapshot.elapsedTime - this.lastFrameTime);
    this.lastFrameTime = snapshot.elapsedTime;
    if (this.snapFraming) {
      this.zoom = target.zoom;
      this.anchorX = target.anchorX;
      this.snapFraming = false;
      return;
    }
    const k = 1 - Math.exp(-4 * dt);
    this.zoom += (target.zoom - this.zoom) * k;
    this.anchorX += (target.anchorX - this.anchorX) * k;
  }

  render(snapshot: RenderSnapshot, activeSkinId: SkinId, cargoLevel: number, suspended: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Viewport-aware framing: truck pinned 25-30% from the left, zoomed out on portrait for look-ahead
    this.updateFraming(snapshot);
    const zoom = this.zoom;
    const anchorPx = this.width * this.anchorX;

    this.drawSky(ctx, snapshot);
    this.drawParallaxMountains(ctx, snapshot.cameraX);

    ctx.save();
    ctx.translate(anchorPx + snapshot.shakeX, this.height * 0.56 + snapshot.shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-snapshot.cameraX, -snapshot.cameraY);

    const viewLeft = snapshot.cameraX - anchorPx / zoom - 250;
    const viewRight = snapshot.cameraX + (this.width - anchorPx) / zoom + 500;

    this.drawHazardZonesBack(ctx, snapshot, viewLeft, viewRight);
    this.drawTerrain(ctx, snapshot, viewLeft, viewRight);
    this.drawCheckpoints(ctx, snapshot, viewLeft, viewRight);
    this.drawHazardsFront(ctx, snapshot, viewLeft, viewRight);
    this.drawCoins(ctx, snapshot, viewLeft, viewRight);
    this.drawTruck(ctx, snapshot, activeSkinId, cargoLevel);
    this.drawParticles(ctx, snapshot);

    ctx.restore();

    if (snapshot.phase === 'playing') {
      if (snapshot.inLowG) {
        this.drawZoneBadge(ctx, 'LOW-G ANOMALY', '#a855f7', 1);
      } else if (snapshot.inWind) {
        this.drawZoneBadge(ctx, 'GALE HEADWIND', '#0ea5e9', 1);
      } else {
        this.drawHazardAhead(ctx, snapshot);
      }
      this.drawLowTimeVignette(ctx, snapshot);
    }

    if (snapshot.flash) {
      ctx.save();
      ctx.globalAlpha = snapshot.flash.alpha;
      const edge = ctx.createRadialGradient(
        this.width * 0.5,
        this.height * 0.5,
        Math.min(this.width, this.height) * 0.25,
        this.width * 0.5,
        this.height * 0.5,
        Math.max(this.width, this.height) * 0.75
      );
      edge.addColorStop(0, 'rgba(0,0,0,0)');
      edge.addColorStop(1, snapshot.flash.color);
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }

    if (suspended) {
      ctx.fillStyle = 'rgba(10, 14, 24, 0.52)';
      ctx.fillRect(0, 0, this.width, this.height);
    }

    ctx.restore();
  }

  private drawSky(ctx: CanvasRenderingContext2D, snapshot: RenderSnapshot): void {
    const dist = Math.max(0, snapshot.truck.x / PIXELS_PER_METER);
    const duskBlend = Math.min(1, dist / 650);
    const grad = ctx.createLinearGradient(0, 0, 0, this.height);
    if (snapshot.inLowG) {
      grad.addColorStop(0, '#1e1b4b');
      grad.addColorStop(1, '#312e81');
    } else if (duskBlend < 0.5) {
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(0.55, '#1e3a5f');
      grad.addColorStop(1, '#334155');
    } else {
      grad.addColorStop(0, '#1e1b2e');
      grad.addColorStop(0.55, '#4c1d3d');
      grad.addColorStop(1, '#7c2d12');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Distant stylized sun/moon
    const sunX = this.width * 0.78 - (snapshot.cameraX * 0.01) % 180;
    const sunY = this.height * 0.22;
    ctx.fillStyle = snapshot.inLowG ? 'rgba(192, 132, 252, 0.28)' : 'rgba(251, 191, 36, 0.22)';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = snapshot.inLowG ? '#c084fc' : '#fde047';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawParallaxMountains(ctx: CanvasRenderingContext2D, cameraX: number): void {
    const layers = [
      { speed: 0.08, color: 'rgba(15, 23, 42, 0.45)', base: this.height * 0.72, amp: 55, freq: 0.004 },
      { speed: 0.16, color: 'rgba(15, 23, 42, 0.72)', base: this.height * 0.8, amp: 40, freq: 0.007 }
    ];

    for (const layer of layers) {
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.moveTo(0, this.height);
      for (let sx = 0; sx <= this.width + 24; sx += 24) {
        const wx = sx + cameraX * layer.speed;
        const y =
          layer.base +
          Math.sin(wx * layer.freq) * layer.amp +
          Math.cos(wx * layer.freq * 2.3) * (layer.amp * 0.45);
        ctx.lineTo(sx, y);
      }
      ctx.lineTo(this.width, this.height);
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawHazardZonesBack(
    ctx: CanvasRenderingContext2D,
    snapshot: RenderSnapshot,
    viewLeft: number,
    viewRight: number
  ): void {
    for (const h of snapshot.terrain.getHazards()) {
      if (h.type === 'lowg' && h.endX >= viewLeft && h.startX <= viewRight) {
        const w = h.endX - h.startX;
        const grad = ctx.createLinearGradient(h.startX, -200, h.startX, 650);
        grad.addColorStop(0, 'rgba(168, 85, 247, 0.04)');
        grad.addColorStop(0.5, 'rgba(168, 85, 247, 0.22)');
        grad.addColorStop(1, 'rgba(56, 189, 248, 0.28)');
        ctx.fillStyle = grad;
        ctx.fillRect(h.startX, -220, w, 900);

        ctx.strokeStyle = 'rgba(192, 132, 252, 0.5)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 8]);
        ctx.strokeRect(h.startX, -220, w, 900);
        ctx.setLineDash([]);

        // Floating upward motes inside low-G column
        ctx.fillStyle = 'rgba(216, 180, 254, 0.7)';
        for (let i = 0; i < 10; i++) {
          const mx = h.startX + ((i * 73 + snapshot.elapsedTime * 22) % w);
          const my = 460 - ((snapshot.elapsedTime * 95 + i * 65) % 440);
          ctx.beginPath();
          ctx.arc(mx, my, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (h.type === 'wind' && h.endX >= viewLeft && h.startX <= viewRight) {
        const w = h.endX - h.startX;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.fillRect(h.startX, -180, w, 820);

        // Animated wind streaks
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
        ctx.lineWidth = 2.5;
        const dir = h.forceX < 0 ? -1 : 1;
        for (let i = 0; i < 8; i++) {
          const spanOffset = ((snapshot.elapsedTime * 360 * dir + i * 87) % w + w) % w;
          const sx = h.startX + spanOffset;
          const sy = 150 + i * 38;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 48 * dir, sy - 6);
          ctx.stroke();
        }
      }
    }
  }

  private drawTerrain(
    ctx: CanvasRenderingContext2D,
    snapshot: RenderSnapshot,
    viewLeft: number,
    viewRight: number
  ): void {
    const hazards = snapshot.terrain.getHazards();
    const bridges = hazards.filter((h) => h.type === 'bridge' && h.endX >= viewLeft && h.startX <= viewRight);

    const step = 16;
    const isInsideBridge = (x: number) =>
      bridges.some((b) => b.type === 'bridge' && x > b.startX + 4 && x < b.endX - 4);

    // Draw contiguous terrain spans (leaving open canyon chasms under bridges!)
    let segStart = Math.floor(viewLeft / step) * step;
    while (segStart < viewRight) {
      while (segStart < viewRight && isInsideBridge(segStart)) {
        segStart += step;
      }
      if (segStart >= viewRight) break;

      let segEnd = segStart;
      while (segEnd < viewRight && !isInsideBridge(segEnd)) {
        segEnd += step;
      }

      // Soil fill
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(segStart, 1400);
      for (let x = segStart; x <= segEnd; x += step) {
        ctx.lineTo(x, snapshot.terrain.getGroundHeight(x));
      }
      ctx.lineTo(segEnd, 1400);
      ctx.closePath();
      ctx.fill();

      // Asphalt/dirt road ribbon (top edge aligned pixel-for-pixel to groundY)
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let x = segStart; x <= segEnd; x += step) {
        const y = snapshot.terrain.getGroundHeight(x);
        if (x === segStart) ctx.moveTo(x, y + 4);
        else ctx.lineTo(x, y + 4);
      }
      ctx.stroke();

      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let x = segStart; x <= segEnd; x += step) {
        const y = snapshot.terrain.getGroundHeight(x);
        if (x === segStart) ctx.moveTo(x, y + 2);
        else ctx.lineTo(x, y + 2);
      }
      ctx.stroke();

      segStart = segEnd + step;
    }

    // Starting depot sign
    if (viewLeft < 240) {
      const depotY = snapshot.terrain.getGroundHeight(70);
      ctx.fillStyle = '#334155';
      ctx.fillRect(36, depotY - 68, 8, 68);
      ctx.fillStyle = '#f97316';
      ctx.fillRect(14, depotY - 94, 72, 28);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DEPOT', 50, depotY - 76);
    }
  }

  private drawHazardsFront(
    ctx: CanvasRenderingContext2D,
    snapshot: RenderSnapshot,
    viewLeft: number,
    viewRight: number
  ): void {
    for (const h of snapshot.terrain.getHazards()) {
      if (h.type === 'bridge' && h.endX >= viewLeft && h.startX <= viewRight) {
        // Canyon cliff walls & support pilings under collapsing bridge
        const yLeft = snapshot.terrain.getGroundHeight(h.startX);
        const yRight = snapshot.terrain.getGroundHeight(h.endX);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(h.startX - 4, yLeft, 12, 420);
        ctx.fillRect(h.endX - 8, yRight, 12, 420);
        ctx.fillStyle = '#78350f';
        ctx.fillRect(h.startX + 4, yLeft + 6, 8, 120);
        ctx.fillRect(h.endX - 12, yRight + 6, 8, 120);

        // Roadside warning sign before the span: red while intact, grey once it has collapsed
        const intact = h.planks.some((p) => !p.fallen);
        const signX = h.startX - 46;
        const signY = snapshot.terrain.getGroundHeight(signX);
        ctx.fillStyle = '#475569';
        ctx.fillRect(signX - 2, signY - 46, 4, 46);
        ctx.fillStyle = intact ? '#dc2626' : '#64748b';
        ctx.fillRect(signX - 20, signY - 66, 40, 22);
        ctx.fillStyle = '#fef2f2';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('WEAK', signX, signY - 57);
        ctx.fillText('BRIDGE', signX, signY - 47);

        for (const plank of h.planks) {
          ctx.save();
          const drawY = plank.fallen ? plank.fallY : plank.y;
          const jitter = plank.triggered && !plank.fallen ? Math.sin(snapshot.elapsedTime * 75) * 3 : 0;
          ctx.translate(plank.x + plank.width * 0.5, drawY + 5 + jitter);
          ctx.rotate(plank.rot);
          ctx.fillStyle = plank.triggered ? '#dc2626' : '#b45309';
          ctx.fillRect(-plank.width * 0.48, -5, plank.width * 0.96, 10);
          ctx.fillStyle = '#fde68a';
          ctx.fillRect(-plank.width * 0.4, -3, 6, 3);
          ctx.fillRect(plank.width * 0.28, -3, 6, 3);
          ctx.restore();
        }
      } else if (h.type === 'spring' && h.x + 50 >= viewLeft && h.x - 50 <= viewRight) {
        const lift = h.triggered ? Math.sin((1 - h.animTimer / 0.55) * Math.PI) * 28 : 0;
        ctx.save();
        ctx.translate(h.x, h.y);
        // Coil spring lines
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, -6 - lift * 0.3);
        ctx.lineTo(-14, -10 - lift * 0.65);
        ctx.lineTo(14, -14 - lift);
        ctx.stroke();

        // Bright orange hazard launch plate
        ctx.fillStyle = '#f97316';
        ctx.fillRect(-h.width * 0.5, -18 - lift, h.width, 8);
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(-h.width * 0.35, -18 - lift, h.width * 0.7, 3);

        // Telegraphing bounce chevron when armed
        if (!h.triggered) {
          const bob = Math.sin(snapshot.elapsedTime * 8) * 4;
          ctx.fillStyle = '#fb923c';
          ctx.beginPath();
          ctx.moveTo(0, -40 + bob);
          ctx.lineTo(-8, -29 + bob);
          ctx.lineTo(8, -29 + bob);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else if (h.type === 'wind' && h.endX >= viewLeft && h.startX <= viewRight) {
        const poleY = snapshot.terrain.getGroundHeight(h.startX + 18);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(h.startX + 16, poleY - 64, 5, 64);
        const dir = h.forceX < 0 ? -1 : 1;
        const flap = Math.sin(snapshot.elapsedTime * 18) * 5;
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.moveTo(h.startX + 19, poleY - 62);
        ctx.lineTo(h.startX + 19 + 34 * dir, poleY - 56 + flap);
        ctx.lineTo(h.startX + 19 + 34 * dir, poleY - 46 + flap);
        ctx.lineTo(h.startX + 19, poleY - 46);
        ctx.closePath();
        ctx.fill();
      } else if (h.type === 'oil' && h.endX >= viewLeft && h.startX <= viewRight) {
        // Warning sign ahead of slick
        const signY = snapshot.terrain.getGroundHeight(h.startX - 10);
        ctx.fillStyle = '#475569';
        ctx.fillRect(h.startX - 12, signY - 38, 4, 38);
        ctx.fillStyle = '#a855f7';
        ctx.beginPath();
        ctx.moveTo(h.startX - 10, signY - 54);
        ctx.lineTo(h.startX - 22, signY - 34);
        ctx.lineTo(h.startX + 2, signY - 34);
        ctx.closePath();
        ctx.fill();

        // Glossy iridescent oil slick hugging terrain contour
        ctx.strokeStyle = '#1e1b4b';
        ctx.lineWidth = 9;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let x = h.startX; x <= h.endX; x += 12) {
          const y = snapshot.terrain.getGroundHeight(x);
          if (x === h.startX) ctx.moveTo(x, y + 1);
          else ctx.lineTo(x, y + 1);
        }
        ctx.stroke();

        ctx.strokeStyle = 'rgba(192, 132, 252, 0.78)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let x = h.startX + 8; x <= h.endX - 8; x += 12) {
          const y = snapshot.terrain.getGroundHeight(x);
          if (x === h.startX + 8) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (h.type === 'gate' && h.x + 80 >= viewLeft && h.x - 80 <= viewRight) {
        ctx.save();
        ctx.translate(h.x, h.y);
        ctx.fillStyle = '#334155';
        ctx.fillRect(-6, -82, 12, 82);
        const blink = Math.sin(snapshot.elapsedTime * 10) > 0;
        ctx.fillStyle = blink ? '#facc15' : '#b45309';
        ctx.beginPath();
        ctx.arc(0, -86, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.translate(0, -48);
        ctx.rotate(-h.swingAngle);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(-38, -6, 76, 12);
        ctx.fillStyle = '#0f172a';
        for (let sx = -32; sx <= 24; sx += 18) {
          ctx.fillRect(sx, -6, 9, 12);
        }
        ctx.restore();
        ctx.restore();
      } else if (h.type === 'boostpad' && h.x + 80 >= viewLeft && h.x - 80 <= viewRight) {
        ctx.save();
        ctx.translate(h.x, h.y);
        ctx.fillStyle = '#14532d';
        ctx.fillRect(-h.width * 0.5, -8, h.width, 8);
        ctx.fillStyle = h.triggered ? '#86efac' : '#22c55e';
        ctx.fillRect(-h.width * 0.45, -10, h.width * 0.9, 5);

        ctx.fillStyle = '#334155';
        ctx.fillRect(-4, -84, 6, 84);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(-32, -84, 66, 22);
        ctx.fillStyle = '#052e16';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('FINISH >>', 1, -69);
        ctx.restore();
      }
    }
  }

  private drawCheckpoints(
    ctx: CanvasRenderingContext2D,
    snapshot: RenderSnapshot,
    viewLeft: number,
    viewRight: number
  ): void {
    for (const cp of snapshot.terrain.getCheckpoints()) {
      if (cp.x < viewLeft || cp.x > viewRight) continue;
      ctx.save();
      ctx.translate(cp.x, cp.y);

      // Vertical beacon guide beam
      ctx.fillStyle = cp.reached ? 'rgba(34, 197, 94, 0.14)' : 'rgba(250, 204, 21, 0.12)';
      ctx.fillRect(-10, -240, 20, 240);

      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-3, -92, 6, 92);

      const flutter = Math.sin(snapshot.elapsedTime * 9) * 2;
      ctx.fillStyle = cp.reached ? '#22c55e' : '#facc15';
      ctx.fillRect(3, -90 + flutter * 0.3, 48, 25);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(cp.reached ? 'PAID!' : `+$${cp.payout}`, 27, -73 + flutter * 0.3);
      ctx.restore();
    }
  }

  private drawCoins(
    ctx: CanvasRenderingContext2D,
    snapshot: RenderSnapshot,
    viewLeft: number,
    viewRight: number
  ): void {
    for (const coin of snapshot.terrain.getCoins()) {
      if (coin.collected || coin.x < viewLeft || coin.x > viewRight) continue;
      const bob = Math.sin(snapshot.elapsedTime * 4.5 + coin.bobOffset) * 5;
      ctx.save();
      ctx.translate(coin.x, coin.y + bob);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#fef08a';
      ctx.stroke();
      ctx.fillStyle = '#854d0e';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('$', 0, 1);
      ctx.restore();
    }
  }

  private drawTruck(
    ctx: CanvasRenderingContext2D,
    snapshot: RenderSnapshot,
    activeSkinId: SkinId,
    cargoLevel: number
  ): void {
    const t = snapshot.truck;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);
    ctx.scale(t.squashX, t.squashY);
    drawVehicle(ctx, activeSkinId, {
      wheelRot: t.wheelRot,
      rearCompression: t.rearCompression,
      frontCompression: t.frontCompression,
      cargoLevel,
      time: snapshot.elapsedTime,
      boosting: snapshot.boosting
    });
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, snapshot: RenderSnapshot): void {
    for (const p of snapshot.particles.particles) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      if (p.glow) ctx.globalCompositeOperation = 'lighter';
      ctx.translate(p.x, p.y);
      ctx.fillStyle = p.color;
      if (p.shape === 'spark') {
        // Streak aligned with velocity
        ctx.rotate(Math.atan2(p.vy, p.vx));
        ctx.fillRect(-p.size, -1.2, p.size * 2, 2.4);
      } else if (p.shape === 'peel') {
        ctx.rotate(p.rot);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.5, Math.PI * 0.1, Math.PI * 0.9);
        ctx.stroke();
      } else if (p.shape === 'rect') {
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size * 0.7);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const pop of snapshot.particles.popups) {
      const alpha = Math.min(1, pop.life / pop.maxLife * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pop.x, pop.y);
      ctx.scale(pop.scale, pop.scale);
      ctx.font = '900 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#0f172a';
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
  }

  /** Telegraphs the nearest upcoming hazard with a pulsing badge that intensifies as it approaches. */
  private drawHazardAhead(ctx: CanvasRenderingContext2D, snapshot: RenderSnapshot): void {
    const truckX = snapshot.truck.x;
    let nearest: HazardZone | null = null;
    let nearestDist = HAZARD_WARN_DISTANCE;
    for (const h of snapshot.terrain.getHazards()) {
      const startX = 'startX' in h ? h.startX : h.x - ('width' in h ? h.width * 0.5 : 20);
      const dist = startX - truckX;
      if (dist > 60 && dist < nearestDist) {
        nearest = h;
        nearestDist = dist;
      }
    }
    if (!nearest) return;
    const warn = HAZARD_WARNINGS[nearest.type];
    const closeness = 1 - nearestDist / HAZARD_WARN_DISTANCE;
    const pulse = 0.55 + 0.45 * Math.abs(Math.sin(snapshot.elapsedTime * (4 + closeness * 8)));
    const meters = Math.max(1, Math.round(nearestDist / PIXELS_PER_METER));
    this.drawZoneBadge(ctx, `\u26A0 ${warn.label}  ${meters}m`, warn.color, Math.min(1, 0.35 + closeness) * pulse);
  }

  private drawLowTimeVignette(ctx: CanvasRenderingContext2D, snapshot: RenderSnapshot): void {
    if (snapshot.timeRemaining > 5) return;
    const urgency = 1 - snapshot.timeRemaining / 5;
    const pulse = 0.5 + 0.5 * Math.sin(snapshot.elapsedTime * (6 + urgency * 6));
    ctx.save();
    ctx.globalAlpha = 0.12 + urgency * 0.2 * pulse;
    const grad = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.5,
      Math.min(this.width, this.height) * 0.35,
      this.width * 0.5,
      this.height * 0.5,
      Math.max(this.width, this.height) * 0.7
    );
    grad.addColorStop(0, 'rgba(239, 68, 68, 0)');
    grad.addColorStop(1, 'rgba(239, 68, 68, 1)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.restore();
  }

  private drawZoneBadge(ctx: CanvasRenderingContext2D, label: string, color: string, alpha: number): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = 'bold 12px sans-serif';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    const w = Math.max(178, ctx.measureText(label).width + 36);
    const x = (this.width - w) * 0.5;
    // Matches .hud-topbar in style.css: below 760px the stat pills sit at 64px and may wrap to 2 rows
    const y = this.width < 760 ? 146 : 70;
    ctx.beginPath();
    ctx.roundRect(x, y, w, 28, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, this.width * 0.5, y + 14.5);
    ctx.restore();
  }
}
