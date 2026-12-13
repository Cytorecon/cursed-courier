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
  shape: 'circle' | 'rect';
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

  emitExhaust(x: number, y: number, vxBase: number, boost: boolean): void {
    const life = 0.38 + Math.random() * 0.22;
    this.particles.push({
      x,
      y,
      vx: vxBase - 65 - Math.random() * 55,
      vy: -25 - Math.random() * 35,
      size: boost ? 8 + Math.random() * 6 : 5 + Math.random() * 4,
      color: boost ? '#fb923c' : '#94a3b8',
      alpha: 0.75,
      life,
      maxLife: life,
      gravity: -40,
      rot: 0,
      vRot: 0,
      shape: 'circle'
    });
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
