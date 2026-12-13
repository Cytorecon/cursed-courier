import type { InputState, SaveData, TruckState } from './types';
import { PIXELS_PER_METER, TerrainGenerator } from './TerrainGenerator';

export interface PhysicsEvents {
  landedImpact: number;
  woodSnapped: { x: number; y: number }[];
  springTriggered: { x: number; y: number }[];
  windEntered: { x: number; y: number }[];
  coinCollected: { x: number; y: number; value: number }[];
  checkpointReached: { x: number; y: number; payout: number }[];
  flipLanded: { x: number; y: number } | null;
  crashed: 'crashed' | 'pit' | null;
}

const BASE_GRAVITY = 960;
const WHEEL_BASE = 62;
const WHEEL_DROP = 20;
const WHEEL_RADIUS = 13;
const CHASSIS_ROOF_OFFSET = -24;

export class PhysicsEngine {
  createInitialTruck(terrain: TerrainGenerator): TruckState {
    const startX = 95;
    const startY = terrain.getGroundHeight(startX) - WHEEL_DROP - WHEEL_RADIUS - 2;
    return {
      x: startX,
      y: startY,
      vx: 0,
      vy: 0,
      angle: 0,
      angularVel: 0,
      wheelRot: 0,
      rearGrounded: true,
      frontGrounded: true,
      rearCompression: 0,
      frontCompression: 0,
      squashX: 1,
      squashY: 1,
      roofContactTime: 0,
      airTime: 0,
      airSpinAccum: 0,
      speedKmh: 0
    };
  }

  step(
    truck: TruckState,
    terrain: TerrainGenerator,
    input: InputState,
    save: SaveData,
    dt: number,
    events: PhysicsEvents
  ): void {
    const torqueLvl = save.upgrades.torque;
    const suspLvl = save.upgrades.suspension;

    const maxDriveSpeed = 420 + (torqueLvl - 1) * 44;
    const driveAccel = 740 + (torqueLvl - 1) * 95;
    const airTorque = 4.9 + (torqueLvl - 1) * 0.48;
    const springStiffness = 220 + (suspLvl - 1) * 16;
    const springDamping = 26 + (suspLvl - 1) * 2.5;
    const stabilityDamp = 0.988 - (suspLvl - 1) * 0.002;

    // Update bridge plank collapse timers & falling planks
    let activeGravity = BASE_GRAVITY;
    let windForceX = 0;
    let windForceY = 0;

    for (const h of terrain.getHazards()) {
      if (h.type === 'bridge') {
        for (const plank of h.planks) {
          if (plank.triggered && !plank.fallen) {
            plank.triggerTimer -= dt;
            if (plank.triggerTimer <= 0) {
              plank.fallen = true;
              plank.fallY = plank.y;
              plank.fallVy = 40;
              events.woodSnapped.push({ x: plank.x + plank.width * 0.5, y: plank.y });
            }
          } else if (plank.fallen) {
            plank.fallVy += 920 * dt;
            plank.fallY += plank.fallVy * dt;
            plank.rot += 2.6 * dt;
          }
        }
      } else if (h.type === 'lowg') {
        if (truck.x >= h.startX && truck.x <= h.endX) {
          activeGravity = BASE_GRAVITY * h.gravityScale;
        }
      } else if (h.type === 'wind') {
        if (truck.x >= h.startX && truck.x <= h.endX) {
          windForceX += h.forceX;
          windForceY += h.forceY;
          if (!h.triggered) {
            h.triggered = true;
            events.windEntered.push({ x: truck.x, y: truck.y - 35 });
          }
        }
      } else if (h.type === 'spring') {
        if (h.triggered && h.animTimer > 0) {
          h.animTimer = Math.max(0, h.animTimer - dt);
        }
        if (!h.triggered && Math.abs(truck.x - h.x) < h.width * 0.68 && Math.abs(truck.y + 22 - h.y) < 34) {
          h.triggered = true;
          h.animTimer = 0.55;
          truck.vy = -660;
          truck.vx += 130;
          truck.angularVel -= 5.2;
          truck.squashX = 0.76;
          truck.squashY = 1.28;
          events.springTriggered.push({ x: h.x, y: h.y });
        }
      }
    }

    // Apply gravity and wind forces
    truck.vy += (activeGravity + windForceY) * dt;
    truck.vx += windForceX * dt;

    const cos = Math.cos(truck.angle);
    const sin = Math.sin(truck.angle);
    const halfBase = WHEEL_BASE * 0.5;

    const rearLocalX = -halfBase;
    const frontLocalX = halfBase;

    const rearWX = truck.x + rearLocalX * cos - WHEEL_DROP * sin;
    const rearWY = truck.y + rearLocalX * sin + WHEEL_DROP * cos;

    const frontWX = truck.x + frontLocalX * cos - WHEEL_DROP * sin;
    const frontWY = truck.y + frontLocalX * sin + WHEEL_DROP * cos;

    const wasAirborne = !truck.rearGrounded && !truck.frontGrounded;

    const rearHit = this.solveWheel(
      rearWX,
      rearWY,
      rearLocalX,
      truck,
      terrain,
      springStiffness,
      springDamping,
      dt
    );
    const frontHit = this.solveWheel(
      frontWX,
      frontWY,
      frontLocalX,
      truck,
      terrain,
      springStiffness,
      springDamping,
      dt
    );

    truck.rearGrounded = rearHit.grounded;
    truck.frontGrounded = frontHit.grounded;
    truck.rearCompression = rearHit.compression;
    truck.frontCompression = frontHit.compression;

    // Trigger bridge planks under grounded wheels
    if (truck.rearGrounded || truck.frontGrounded) {
      this.checkBridgeTrigger(terrain, rearWX, frontWX);
    }

    const anyGrounded = truck.rearGrounded || truck.frontGrounded;

    if (anyGrounded) {
      // Landing squash & flip bonus check
      if (wasAirborne && truck.airTime > 0.32) {
        const impact = Math.min(1, Math.abs(truck.vy) / 560);
        if (impact > 0.18) {
          events.landedImpact = Math.max(events.landedImpact, impact);
          truck.squashX = 1 + impact * 0.24;
          truck.squashY = 1 - impact * 0.2;
        }
        const fullFlips = Math.floor(Math.abs(truck.airSpinAccum) / (Math.PI * 1.72));
        if (fullFlips >= 1) {
          events.flipLanded = { x: truck.x, y: truck.y - 45 };
        }
      }
      truck.airTime = 0;
      truck.airSpinAccum = 0;

      // Drive force along terrain slope tangent
      const avgNormal = terrain.getSurfaceNormal(truck.x);
      const tx = -avgNormal.ny;
      const ty = avgNormal.nx;
      const speedAlongSlope = truck.vx * tx + truck.vy * ty;

      if (input.gas) {
        const boostFactor = input.boost ? 1.28 : 1;
        if (speedAlongSlope < maxDriveSpeed * boostFactor) {
          truck.vx += tx * driveAccel * boostFactor * dt;
          truck.vy += ty * driveAccel * boostFactor * dt;
        }
        // Subtle wheelie torque when flooring gas
        truck.angularVel -= 1.45 * dt;
      } else if (input.brake) {
        if (speedAlongSlope > -180) {
          truck.vx -= tx * driveAccel * 0.88 * dt;
          truck.vy -= ty * driveAccel * 0.88 * dt;
        }
        truck.angularVel += 1.4 * dt;
      } else {
        // Gentle rolling friction
        truck.vx *= Math.pow(0.86, dt * 10);
      }

      // Keep angular velocity bounded smoothly
      truck.angularVel *= stabilityDamp;
    } else {
      // Airborne flip/tilt control
      truck.airTime += dt;
      if (input.gas) {
        truck.angularVel -= airTorque * dt;
      }
      if (input.brake) {
        truck.angularVel += airTorque * dt;
      }
      truck.angularVel = Math.max(-7.5, Math.min(7.5, truck.angularVel * 0.995));
    }

    // Integrate chassis position & orientation
    truck.x = Math.max(40, truck.x + truck.vx * dt);
    truck.y += truck.vy * dt;
    const prevAngle = truck.angle;
    truck.angle += truck.angularVel * dt;
    if (!anyGrounded) {
      truck.airSpinAccum += truck.angle - prevAngle;
    }

    // Normalize angle to [-PI, PI] for roof collision checks
    if (truck.angle > Math.PI) truck.angle -= Math.PI * 2;
    if (truck.angle < -Math.PI) truck.angle += Math.PI * 2;

    truck.wheelRot += (truck.vx / WHEEL_RADIUS) * dt;
    truck.speedKmh = Math.abs(truck.vx) / PIXELS_PER_METER * 3.6;

    // Spring-back squash & stretch
    truck.squashX += (1 - truck.squashX) * Math.min(1, dt * 14);
    truck.squashY += (1 - truck.squashY) * Math.min(1, dt * 14);

    // Roof crash detection (forgiving grace window unless upside down hard)
    const roofX = truck.x - CHASSIS_ROOF_OFFSET * sin;
    const roofY = truck.y + CHASSIS_ROOF_OFFSET * cos;
    const roofGroundY = terrain.getSurfaceHeight(roofX);
    const upsideDown = Math.abs(truck.angle) > Math.PI * 0.56;

    if (roofY >= roofGroundY - 4 && upsideDown) {
      truck.roofContactTime += dt;
      truck.y -= Math.min(8, roofY - (roofGroundY - 4));
      truck.vy = Math.min(truck.vy, -30);
      truck.vx *= 0.92;
      const roofGrace = 0.24 + (suspLvl - 1) * 0.03;
      if (truck.roofContactTime >= roofGrace) {
        events.crashed = 'crashed';
      }
    } else {
      truck.roofContactTime = Math.max(0, truck.roofContactTime - dt * 2);
    }

    // Pit / chasm fall check
    if (truck.y > 1020) {
      events.crashed = 'pit';
    }

    // Collect coins
    for (const coin of terrain.getCoins()) {
      if (coin.collected) continue;
      if (Math.hypot(truck.x - coin.x, truck.y - coin.y) < 42) {
        coin.collected = true;
        events.coinCollected.push({ x: coin.x, y: coin.y, value: coin.value });
      }
    }

    // Trigger checkpoints
    for (const cp of terrain.getCheckpoints()) {
      if (!cp.reached && truck.x >= cp.x) {
        cp.reached = true;
        events.checkpointReached.push({ x: cp.x, y: cp.y - 60, payout: cp.payout });
      }
    }
  }

  private solveWheel(
    wx: number,
    wy: number,
    localX: number,
    truck: TruckState,
    terrain: TerrainGenerator,
    stiffness: number,
    damping: number,
    dt: number
  ): { grounded: boolean; compression: number } {
    const surfaceY = terrain.getSurfaceHeight(wx);
    const bottomY = wy + WHEEL_RADIUS;
    const penetration = bottomY - surfaceY;

    if (penetration <= 0) {
      return { grounded: false, compression: 0 };
    }

    const normal = terrain.getSurfaceNormal(wx);
    const clampedPen = Math.min(28, penetration);

    // Relative vertical velocity at wheel contact
    const wheelVy = truck.vy + truck.angularVel * localX;
    const springForce = clampedPen * stiffness - wheelVy * damping * 0.35;

    if (springForce > 0) {
      truck.vx += normal.nx * springForce * dt * 2.4;
      truck.vy += normal.ny * springForce * dt * 3.1;
      // Positional correction to prevent sinking on harsh landings
      truck.y -= Math.max(0, penetration - 10) * 0.32;
      // Torque from wheel lever arm
      truck.angularVel -= (localX * springForce * dt) / 1450;
    }

    return {
      grounded: true,
      compression: Math.min(1, clampedPen / 18)
    };
  }

  private checkBridgeTrigger(terrain: TerrainGenerator, rearWX: number, frontWX: number): void {
    for (const h of terrain.getHazards()) {
      if (h.type !== 'bridge') continue;
      for (const plank of h.planks) {
        if (plank.triggered || plank.fallen) continue;
        const onPlank =
          (rearWX >= plank.x - 8 && rearWX <= plank.x + plank.width + 8) ||
          (frontWX >= plank.x - 8 && frontWX <= plank.x + plank.width + 8);
        if (onPlank) {
          plank.triggered = true;
          plank.triggerTimer = 0.24;
        }
      }
    }
  }
}
