import type { RenderSnapshot } from '../core/GameEngine';
import { PIXELS_PER_METER } from '../core/TerrainGenerator';
import { SKINS, type SkinDef, type SkinId } from '../core/types';

export class CanvasRenderer {
  private ctx: CanvasRenderingContext2D;
  private width = 1280;
  private height = 720;
  private dpr = 1;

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
  }

  render(snapshot: RenderSnapshot, activeSkinId: SkinId, cargoLevel: number, suspended: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Responsive world zoom so 16:9 desktop and portrait/landscape mobile frame the truck cleanly
    const baseZoom = Math.min(this.width / 960, this.height / 540);
    const zoom = Math.max(0.58, Math.min(1.25, baseZoom));

    this.drawSky(ctx, snapshot);
    this.drawParallaxMountains(ctx, snapshot.cameraX);

    ctx.save();
    ctx.translate(
      this.width * 0.5 + snapshot.shakeX,
      this.height * 0.56 + snapshot.shakeY
    );
    ctx.scale(zoom, zoom);
    ctx.translate(-snapshot.cameraX - this.width * 0.24 / zoom, -snapshot.cameraY);

    const viewLeft = snapshot.cameraX - this.width / zoom - 250;
    const viewRight = snapshot.cameraX + this.width / zoom + 500;

    this.drawHazardZonesBack(ctx, snapshot, viewLeft, viewRight);
    this.drawTerrain(ctx, snapshot, viewLeft, viewRight);
    this.drawCheckpoints(ctx, snapshot, viewLeft, viewRight);
    this.drawHazardsFront(ctx, snapshot, viewLeft, viewRight);
    this.drawCoins(ctx, snapshot, viewLeft, viewRight);
    this.drawTruck(ctx, snapshot, activeSkinId, cargoLevel);
    this.drawParticles(ctx, snapshot);

    ctx.restore();

    if (snapshot.inLowG) {
      this.drawZoneBadge(ctx, 'LOW-G ANOMALY', '#a855f7');
    } else if (snapshot.inWind) {
      this.drawZoneBadge(ctx, 'GALE HEADWIND', '#0ea5e9');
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

        ctx.strokeStyle = 'rgba(192, 132, 252, 0.72)';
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
        // Gantry post
        ctx.fillStyle = '#334155';
        ctx.fillRect(-6, -82, 12, 82);
        // Flashing amber warning beacon
        const blink = Math.sin(snapshot.elapsedTime * 10) > 0;
        ctx.fillStyle = blink ? '#facc15' : '#b45309';
        ctx.beginPath();
        ctx.arc(0, -86, 6, 0, Math.PI * 2);
        ctx.fill();

        // Hinged striped toll barrier arm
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
        // Flashy fake FINISH arch + turbo chevrons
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
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-3, -88, 6, 88);

      ctx.fillStyle = cp.reached ? '#22c55e' : '#facc15';
      ctx.fillRect(3, -86, 44, 24);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(cp.reached ? 'PAID' : `+$${cp.payout}`, 25, -70);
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
    const skin: SkinDef = SKINS.find((s) => s.id === activeSkinId) ?? SKINS[0];

    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);
    ctx.scale(t.squashX, t.squashY);

    // Suspension struts
    const rearWheelY = 20 - t.rearCompression * 7;
    const frontWheelY = 20 - t.frontCompression * 7;
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-26, 4);
    ctx.lineTo(-31, rearWheelY);
    ctx.moveTo(26, 4);
    ctx.lineTo(31, frontWheelY);
    ctx.stroke();

    // Stacked cargo crates in truck bed (scales with Cargo Multiplier level)
    const crates = Math.min(4, 1 + Math.floor(cargoLevel / 2));
    for (let i = 0; i < crates; i++) {
      const cx = -34 + (i % 2) * 14;
      const cy = -18 - Math.floor(i / 2) * 12;
      ctx.fillStyle = i % 2 === 0 ? '#d97706' : '#b45309';
      ctx.fillRect(cx, cy, 13, 12);
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx, cy, 13, 12);
    }

    // Truck bed + body
    ctx.fillStyle = skin.bodyColor;
    ctx.beginPath();
    ctx.roundRect(-42, -8, 66, 20, 4);
    ctx.fill();

    // Cab
    ctx.fillStyle = skin.cabColor;
    ctx.beginPath();
    ctx.roundRect(6, -24, 34, 24, [8, 10, 4, 4]);
    ctx.fill();

    // Windshield
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(16, -20);
    ctx.lineTo(34, -20);
    ctx.lineTo(38, -8);
    ctx.lineTo(16, -8);
    ctx.closePath();
    ctx.fill();

    // Accent racing stripe & bumper
    ctx.fillStyle = skin.accentColor;
    ctx.fillRect(-38, -2, 76, 4);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(36, 4, 8, 8);
    ctx.fillRect(-45, 4, 6, 8);

    // Headlight beam
    ctx.fillStyle = 'rgba(254, 240, 138, 0.25)';
    ctx.beginPath();
    ctx.moveTo(42, -2);
    ctx.lineTo(118, -22);
    ctx.lineTo(118, 18);
    ctx.closePath();
    ctx.fill();

    // Wheels
    this.drawWheel(ctx, -31, rearWheelY, 13, t.wheelRot, skin.accentColor);
    this.drawWheel(ctx, 31, frontWheelY, 13, t.wheelRot, skin.accentColor);

    ctx.restore();
  }

  private drawWheel(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    rot: number,
    rimColor: string
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = rimColor;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.4, 0);
    ctx.lineTo(radius * 0.4, 0);
    ctx.moveTo(0, -radius * 0.4);
    ctx.lineTo(0, radius * 0.4);
    ctx.stroke();

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, snapshot: RenderSnapshot): void {
    for (const p of snapshot.particles.particles) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'rect') {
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

  private drawZoneBadge(ctx: CanvasRenderingContext2D, label: string, color: string): void {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    const w = 178;
    const x = (this.width - w) * 0.5;
    const y = 70;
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
