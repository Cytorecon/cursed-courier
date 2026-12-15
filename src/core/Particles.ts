import type { SkinId } from './types';

export type ParticleShape = 'circle' | 'rect' | 'spark' | 'peel';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  rot: number;
  vRot: number;
  shape: ParticleShape;
  /** Additive blending for neon / flame particles. */
  glow?: boolean;
  /** Size growth in px per second (smoke billows outward). */
  grow?: number;
}

export interface FloatingPopup {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export class ParticleSystem {
  particles: Particle[] = [];
  popups: FloatingPopup[] = [];

  clear(): void {
    this.particles = [];
    this.popups = [];
  }

  emitBurst(
    x: number,
    y: number,
    count: number,
    colors: string[],
    speedRange: [number, number],
    sizeRange: [number, number],
    gravity = 520,
    shape: 'circle' | 'rect' = 'circle'
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = speedRange[0] + Math.random() * (speedRange[1] - speedRange[0]);
      const life = 0.35 + Math.random() * 0.45;
      const size = sizeRange[0] + Math.random() * (sizeRange[1] - sizeRange[0]);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        size,
        color: colors[i % colors.length],
        alpha: 1,
        life,
        maxLife: life,
        gravity,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 14,
        shape
      });
    }
  }

  /**
   * Skin-themed exhaust so every rig reads differently even at a glance:
   * van = grey puffs + rust flakes, pickup = neon sparks, banana = sweet puffs + tumbling peels,
   * tank = heavy growing soot with a flame kick on boost.
   */
  emitExhaust(x: number, y: number, vxBase: number, boost: boolean, skinId: SkinId = 'van'): void {
    const r = Math.random;
    const life = 0.38 + r() * 0.22;
    const puff = (color: string, size: number, extra: Partial<Particle> = {}): void => {
      this.particles.push({
        x,
        y,
        vx: vxBase - 65 - r() * 55,
        vy: -25 - r() * 35,
        size,
        color,
        alpha: 0.75,
        life,
        maxLife: life,
        gravity: -40,
        rot: 0,
        vRot: 0,
        shape: 'circle',
        ...extra
      });
    };

    switch (skinId) {
      case 'pickup': {
        const sparkLife = life * 0.7;
        puff(boost ? '#22d3ee' : '#38bdf8', boost ? 14 : 9, {
          vx: vxBase - 150 - r() * 90,
          vy: (r() - 0.5) * 50,
          gravity: 0,
          life: sparkLife,
          maxLife: sparkLife,
          shape: 'spark',
          glow: true
        });
        if (boost) {
          puff('#e879f9', 10, {
            vx: vxBase - 120 - r() * 80,
            vy: (r() - 0.5) * 70,
            gravity: 0,
            life: sparkLife,
            maxLife: sparkLife,
            shape: 'spark',
            glow: true
          });
        }
        break;
      }
      case 'banana': {
        puff(boost ? '#fde047' : '#fef08a', boost ? 9 + r() * 5 : 6 + r() * 3, { grow: 10 });
        if (r() < (boost ? 0.35 : 0.12)) {
          puff('#facc15', 10, {
            vy: -110 - r() * 60,
            gravity: 420,
            life: 0.9,
            maxLife: 0.9,
            vRot: (r() - 0.5) * 16,
            shape: 'peel',
            alpha: 1
          });
        }
        break;
      }
      case 'tank': {
        const sootLife = life * 1.45;
        puff(boost ? '#334155' : '#475569', boost ? 13 + r() * 5 : 9 + r() * 4, {
          vx: vxBase - 40 - r() * 35,
          vy: -18 - r() * 20,
          life: sootLife,
          maxLife: sootLife,
          gravity: -25,
          grow: 16,
          alpha: 0.85
        });
        if (boost) {
          puff(r() < 0.5 ? '#f97316' : '#facc15', 7, { life: 0.18, maxLife: 0.18, glow: true });
        }
        break;
      }
      default: {
        puff(boost ? '#fb923c' : '#94a3b8', boost ? 8 + r() * 6 : 5 + r() * 4, { grow: 6, glow: boost });
        if (r() < 0.08) {
          puff('#9a3412', 4, { vy: -60, gravity: 520, vRot: (r() - 0.5) * 12, shape: 'rect', alpha: 1 });
        }
        break;
      }
    }
  }

  spawnPopup(x: number, y: number, text: string, color = '#fde047', scale = 1): void {
    this.popups.push({
      x,
      y,
      vy: -58,
      text,
      color,
      life: 1.05,
      maxLife: 1.05,
      scale
    });
  }

  update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vRot * dt;
      if (p.grow) p.size += p.grow * dt;
      p.alpha = Math.max(0, p.life / p.maxLife);
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y += pop.vy * dt;
      pop.vy *= 0.96;
    }
  }
}
