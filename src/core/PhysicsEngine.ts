import type { InputState, SaveData, TruckState } from './types';
import { PIXELS_PER_METER, TerrainGenerator } from './TerrainGenerator';

export interface PhysicsEvents {
  landedImpact: number;
  woodSnapped: { x: number; y: number }[];
  springTriggered: { x: number; y: number }[];
  windEntered: { x: number; y: number }[];
  oilEntered: { x: number; y: number }[];
  gateSmashed: { x: number; y: number }[];
  boostPadTriggered: { x: number; y: number }[];
  coinCollected: { x: number; y: number; value: number }[];
  checkpointReached: { x: number; y: number; payout: number }[];
  flipLanded: { x: number; y: number } | null;
  crashed: 'crashed' | 'pit' | null;
}

const BASE_GRAVITY = 960;
const WHEEL_BASE = 62;
const WHEEL_DROP = 20;
const WHEEL_RADIUS = 13;
const CHASSIS_BELLY_OFFSET = 12;
const CHASSIS_ROOF_OFFSET = -24;
const CONTACT_EPS = 1.5;
const MAX_VY = 760;
const MAX_ANG_VEL = 5.5;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export class PhysicsEngine {
  createInitialTruck(terrain: TerrainGenerator): TruckState {
    const startX = 95;
    const startY = terrain.getHeightAt(startX) - WHEEL_DROP - WHEEL_RADIUS;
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

    const maxDriveSpeed = 430 + (torqueLvl - 1) * 48;
    const driveAccel = 760 + (torqueLvl - 1) * 105;
    const climbAssist = 1 + (torqueLvl - 1) * 0.08;
    const airTorque = 4.6 + (torqueLvl - 1) * 0.45;
    // Critically/over-damped suspension constants tuned for fixed 240 Hz sub-stepping
    const springStiffness = 160 + (suspLvl - 1) * 16;
    const springDamping = 46 + (suspLvl - 1) * 5;
    const groundAngularDamp = Math.pow(0.04, dt);
    const oilTraction = Math.min(0.68, 0.16 + (suspLvl - 1) * 0.075);

    let activeGravity = BASE_GRAVITY;
    let windForceX = 0;
    let windForceY = 0;
    let onOilSlick = false;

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
        if (!h.triggered && Math.abs(truck.x - h.x) < h.width * 0.72 && Math.abs(truck.y + 22 - h.y) < 38) {
          h.triggered = true;
          h.animTimer = 0.55;
          truck.vy = -640;
          truck.vx += 130;
          truck.angularVel = clamp(truck.angularVel - 4.0, -MAX_ANG_VEL, MAX_ANG_VEL);
          truck.squashX = 0.78;
          truck.squashY = 1.24;
          events.springTriggered.push({ x: h.x, y: h.y });
        }
      } else if (h.type === 'oil') {
        if (truck.x >= h.startX && truck.x <= h.endX) {
          onOilSlick = true;
          if (!h.triggered) {
            h.triggered = true;
            events.oilEntered.push({ x: truck.x, y: truck.y - 32 });
          }
        }
      } else if (h.type === 'gate') {
        if (h.smashed) {
          h.swingAngle = Math.min(Math.PI * 0.72, h.swingAngle + h.swingVel * dt);
          h.swingVel *= Math.pow(0.1, dt);
        } else if (Math.abs(truck.x - h.x) < 28 && truck.y - 24 < h.y - 10) {
          h.smashed = true;
          h.swingVel = 12;
          const knockResist = Math.min(0.84, 0.65 + (suspLvl - 1) * 0.025);
          truck.vx *= knockResist;
          truck.angularVel = clamp(truck.angularVel - (1.8 - (suspLvl - 1) * 0.14), -MAX_ANG_VEL, MAX_ANG_VEL);
          truck.squashX = 0.84;
          truck.squashY = 1.18;
          events.gateSmashed.push({ x: h.x, y: h.y - 38 });
        }
      } else if (h.type === 'boostpad') {
        if (h.triggered && h.flashTimer > 0) {
          h.flashTimer = Math.max(0, h.flashTimer - dt);
        }
        if (!h.triggered && Math.abs(truck.x - h.x) < h.width * 0.58 && Math.abs(truck.y + 22 - h.y) < 36) {
          h.triggered = true;
          h.flashTimer = 0.6;
          truck.vx = Math.max(truck.vx + 280, 680);
          truck.vy = Math.min(truck.vy, -145);
          truck.squashX = 1.25;
          truck.squashY = 0.8;
          events.boostPadTriggered.push({ x: h.x, y: h.y - 26 });
        }
      }
    }

    // 1. Apply gravity and wind forces, then integrate tentative position (semi-implicit Euler)
    truck.vy = clamp(truck.vy + (activeGravity + windForceY) * dt, -MAX_VY, MAX_VY);
    truck.vx += windForceX * dt;
    truck.angularVel = clamp(truck.angularVel, -MAX_ANG_VEL, MAX_ANG_VEL);

    truck.x = Math.max(40, truck.x + truck.vx * dt);
    truck.y += truck.vy * dt;
    const prevAngle = truck.angle;
    truck.angle += truck.angularVel * dt;

    if (truck.angle > Math.PI) truck.angle -= Math.PI * 2;
    if (truck.angle < -Math.PI) truck.angle += Math.PI * 2;

    // 2. Per-wheel ground contact & over-damped spring-damper response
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

    const rearGrounded = this.solveWheel(
      rearWX,
      rearWY,
      rearLocalX,
      truck,
      terrain,
      springStiffness,
      springDamping,
      dt
    );
    const frontGrounded = this.solveWheel(
      frontWX,
      frontWY,
      frontLocalX,
      truck,
      terrain,
      springStiffness,
      springDamping,
      dt
    );

    truck.rearGrounded = rearGrounded;
    truck.frontGrounded = frontGrounded;

    if (truck.rearGrounded || truck.frontGrounded) {
      this.checkBridgeTrigger(terrain, rearWX, frontWX);
    }

    const anyGrounded = truck.rearGrounded || truck.frontGrounded;
    if (!anyGrounded) {
      truck.airSpinAccum += truck.angle - prevAngle;
    }

    // 3. Drive traction & attitude control
    if (anyGrounded) {
      if (wasAirborne && truck.airTime > 0.32) {
        const impact = Math.min(1, Math.abs(truck.vy) / 560);
        if (impact > 0.18) {
          events.landedImpact = Math.max(events.landedImpact, impact);
          truck.squashX = 1 + impact * 0.22;
          truck.squashY = 1 - impact * 0.18;
        }
        const fullFlips = Math.floor(Math.abs(truck.airSpinAccum) / (Math.PI * 1.72));
        if (fullFlips >= 1) {
          events.flipLanded = { x: truck.x, y: truck.y - 45 };
        }
      }
      truck.airTime = 0;
      truck.airSpinAccum = 0;

      const avgNormal = terrain.getSurfaceNormal(truck.x);
      const tx = -avgNormal.ny;
      const ty = avgNormal.nx;
      const speedAlongSlope = truck.vx * tx + truck.vy * ty;
      const traction = onOilSlick ? oilTraction : 1;
      const uphillFactor = ty < -0.05 ? climbAssist : 1;

      if (input.gas) {
        const boostFactor = input.boost ? 1.28 : 1;
        if (speedAlongSlope < maxDriveSpeed * boostFactor) {
          truck.vx += tx * driveAccel * boostFactor * traction * uphillFactor * dt;
          truck.vy += ty * driveAccel * boostFactor * traction * uphillFactor * dt;
        }
        truck.angularVel -= 0.45 * dt;
      } else if (input.brake) {
        if (speedAlongSlope > -180) {
          truck.vx -= tx * driveAccel * 0.88 * traction * dt;
          truck.vy -= ty * driveAccel * 0.88 * traction * dt;
        }
        truck.angularVel += 0.45 * dt;
      } else if (!onOilSlick) {
        truck.vx *= Math.pow(0.24, dt);
      }

      if (onOilSlick && Math.abs(truck.vx) > 60) {
        const wobble = Math.max(0.4, 1.8 - (suspLvl - 1) * 0.18);
        truck.angularVel += Math.sin(truck.x * 0.08) * wobble * dt;
      }

      const slopeAngle = Math.atan2(ty, tx);
      let angleDiff = slopeAngle - truck.angle;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      if (Math.abs(angleDiff) < Math.PI * 0.45) {
        const stabilize = 16 + (suspLvl - 1) * 3.5;
        truck.angularVel += angleDiff * stabilize * dt;
      }

      truck.angularVel *= groundAngularDamp;
    } else {
      truck.airTime += dt;
      if (input.gas) {
        truck.angularVel -= airTorque * dt;
      }
      if (input.brake) {
        truck.angularVel += airTorque * dt;
      }
      truck.angularVel *= Math.pow(0.85, dt);
    }

    // 4. Final hard post-step ground contact clamp + velocity clamping
    truck.vy = clamp(truck.vy, -MAX_VY, MAX_VY);
    truck.angularVel = clamp(truck.angularVel, -MAX_ANG_VEL, MAX_ANG_VEL);
    this.enforceHardGroundClamp(truck, terrain);

    truck.wheelRot += (truck.vx / WHEEL_RADIUS) * dt;
    truck.speedKmh = (Math.abs(truck.vx) / PIXELS_PER_METER) * 3.6;

    // Spring-back squash & stretch
    truck.squashX += (1 - truck.squashX) * Math.min(1, dt * 14);
    truck.squashY += (1 - truck.squashY) * Math.min(1, dt * 14);

    // Roof crash detection (forgiving grace window unless upside down hard)
    const postCos = Math.cos(truck.angle);
    const postSin = Math.sin(truck.angle);
    const roofX = truck.x - CHASSIS_ROOF_OFFSET * postSin;
    const roofY = truck.y + CHASSIS_ROOF_OFFSET * postCos;
    const roofGroundY = terrain.getHeightAt(roofX);
    const upsideDown = Math.abs(truck.angle) > Math.PI * 0.58;

    if (roofGroundY < 1200 && roofY >= roofGroundY - 4 && upsideDown) {
      truck.roofContactTime += dt;
      truck.y -= Math.min(8, roofY - (roofGroundY - 4));
      truck.vy = Math.min(truck.vy, -25);
      truck.vx *= 0.92;
      const roofGrace = 0.26 + (suspLvl - 1) * 0.03;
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
  ): boolean {
    const groundY = terrain.getHeightAt(wx);
    if (groundY >= 1200) {
      return false;
    }

    const wheelBottomY = wy + WHEEL_RADIUS;
    const penetration = wheelBottomY - groundY;
    if (penetration < -CONTACT_EPS) {
      return false;
    }

    if (penetration > 0) {
      const normal = terrain.getSurfaceNormal(wx);
      const wheelVy = truck.vy + truck.angularVel * localX;
      // Project wheel velocity onto upward terrain normal; negative means moving into ground
      const vDotN = truck.vx * normal.nx + wheelVy * normal.ny;
      const vIntoGround = Math.max(0, -vDotN);

      const clampedPen = Math.min(14, penetration);
      // Over-damped normal response: absorbs downward impact without injecting bounce energy
      const rawAccel = clampedPen * stiffness + vIntoGround * damping;
      const maxNonBouncingImpulse = vIntoGround * 0.98 + clampedPen * stiffness * dt;
      const normalImpulse = Math.min(rawAccel * dt, maxNonBouncingImpulse);

      if (normalImpulse > 0) {
        truck.vx += normal.nx * normalImpulse * 0.55;
        truck.vy += normal.ny * normalImpulse * 0.55;
        truck.angularVel -= (localX * normalImpulse) / 2800;
      }
    }

    return true;
  }

  private enforceHardGroundClamp(truck: TruckState, terrain: TerrainGenerator): void {
    const cos = Math.cos(truck.angle);
    const sin = Math.sin(truck.angle);
    const halfBase = WHEEL_BASE * 0.5;

    const rearWX = truck.x - halfBase * cos - WHEEL_DROP * sin;
    const rearWY = truck.y - halfBase * sin + WHEEL_DROP * cos;
    const frontWX = truck.x + halfBase * cos - WHEEL_DROP * sin;
    const frontWY = truck.y + halfBase * sin + WHEEL_DROP * cos;

    const rearGroundY = terrain.getHeightAt(rearWX);
    const frontGroundY = terrain.getHeightAt(frontWX);

    const rearPen = rearGroundY < 1200 ? rearWY + WHEEL_RADIUS - rearGroundY : 0;
    const frontPen = frontGroundY < 1200 ? frontWY + WHEEL_RADIUS - frontGroundY : 0;

    // Also clamp chassis belly samples so crests between wheels cannot pierce the body
    let bellyPen = 0;
    for (const lx of [-34, 0, 34]) {
      const bx = truck.x + lx * cos - CHASSIS_BELLY_OFFSET * sin;
      const by = truck.y + lx * sin + CHASSIS_BELLY_OFFSET * cos;
      const gy = terrain.getHeightAt(bx);
      if (gy < 1200 && by > gy) {
        bellyPen = Math.max(bellyPen, by - gy);
      }
    }

    const maxPen = Math.max(0, rearPen, frontPen, bellyPen);
    if (maxPen > 0) {
      truck.y -= maxPen;
      if (truck.vy > 0) {
        truck.vy = 0;
      }
      if (rearPen > 0) truck.rearGrounded = true;
      if (frontPen > 0) truck.frontGrounded = true;
    }

    truck.rearCompression = rearPen > 0 ? clamp(rearPen / 8, 0, 0.35) : Math.max(0, truck.rearCompression - 0.08);
    truck.frontCompression = frontPen > 0 ? clamp(frontPen / 8, 0, 0.35) : Math.max(0, truck.frontCompression - 0.08);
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
