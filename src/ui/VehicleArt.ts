import { SKINS, type SkinDef, type SkinId } from '../core/types';

/**
 * 100% procedural vehicle art shared by the in-game renderer and the shop thumbnails.
 * Origin is the chassis center in truck-local space (x forward, y down); wheels sit at x = ±31.
 */
export interface VehicleDrawOptions {
  wheelRot: number;
  rearCompression: number;
  frontCompression: number;
  cargoLevel: number;
  time: number;
  boosting?: boolean;
  headlights?: boolean;
}

const WHEEL_X = 31;
const WHEEL_R = 13;

export function getSkinDef(skinId: SkinId): SkinDef {
  return SKINS.find((s) => s.id === skinId) ?? SKINS[0];
}

export function drawVehicle(ctx: CanvasRenderingContext2D, skinId: SkinId, o: VehicleDrawOptions): void {
  const skin = getSkinDef(skinId);
  const rearWheelY = 20 - o.rearCompression * 7;
  const frontWheelY = 20 - o.frontCompression * 7;

  if (skinId === 'tank') {
    drawTreads(ctx, rearWheelY, frontWheelY, o.wheelRot);
  }

  // Suspension struts
  ctx.strokeStyle = skinId === 'pickup' ? '#0ea5e9' : skinId === 'tank' ? '#3f6212' : '#94a3b8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-26, 4);
  ctx.lineTo(-WHEEL_X, rearWheelY);
  ctx.moveTo(26, 4);
  ctx.lineTo(WHEEL_X, frontWheelY);
  ctx.stroke();

  drawCargo(ctx, skinId, skin, o.cargoLevel, o.time);

  if (o.boosting) {
    drawBoostFlame(ctx, skinId, o.time);
  }

  switch (skinId) {
    case 'pickup':
      drawCyberBody(ctx, skin, o.time);
      break;
    case 'banana':
      drawBananaBody(ctx, skin);
      break;
    case 'tank':
      drawTankBody(ctx, skin, o.time);
      break;
    default:
      drawVanBody(ctx, skin, o.time);
      break;
  }

  if (o.headlights !== false) {
    const beam =
      skinId === 'pickup'
        ? 'rgba(103, 232, 249, 0.28)'
        : skinId === 'tank'
          ? 'rgba(248, 250, 252, 0.18)'
          : skinId === 'banana'
            ? 'rgba(254, 249, 195, 0.26)'
            : 'rgba(254, 240, 138, 0.25)';
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(42, -2);
    ctx.lineTo(118, skinId === 'tank' ? -12 : -22);
    ctx.lineTo(118, skinId === 'tank' ? 8 : 18);
    ctx.closePath();
    ctx.fill();
  }

  drawWheel(ctx, -WHEEL_X, rearWheelY, o.wheelRot, skinId, skin);
  drawWheel(ctx, WHEEL_X, frontWheelY, o.wheelRot, skinId, skin);
}

function drawCargo(ctx: CanvasRenderingContext2D, skinId: SkinId, skin: SkinDef, cargoLevel: number, time: number): void {
  const crates = Math.min(4, 1 + Math.floor(cargoLevel / 2));
  for (let i = 0; i < crates; i++) {
    const cx = -34 + (i % 2) * 14;
    const cy = -18 - Math.floor(i / 2) * 12;
    if (skinId === 'banana') {
      // Banana bunches instead of boxes
      ctx.strokeStyle = i % 2 === 0 ? '#facc15' : '#fde047';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      for (let b = 0; b < 3; b++) {
        ctx.beginPath();
        ctx.arc(cx + 6.5, cy - 2 + b * 3, 6, Math.PI * 0.15, Math.PI * 0.85);
        ctx.stroke();
      }
      ctx.fillStyle = '#78350f';
      ctx.fillRect(cx + 5, cy - 1, 3, 3);
    } else if (skinId === 'pickup') {
      // Glowing data cubes
      ctx.fillStyle = '#0e7490';
      ctx.fillRect(cx, cy, 13, 12);
      ctx.strokeStyle = skin.accentColor;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx, cy, 13, 12);
      ctx.fillStyle = `rgba(165, 243, 252, ${0.45 + 0.4 * Math.sin(time * 6 + i)})`;
      ctx.fillRect(cx + 4, cy + 3.5, 5, 5);
    } else if (skinId === 'tank') {
      // Olive ammo crates stamped with a hazard triangle
      ctx.fillStyle = '#365314';
      ctx.fillRect(cx, cy, 13, 12);
      ctx.strokeStyle = '#1a2e05';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx, cy, 13, 12);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(cx + 6.5, cy + 2.5);
      ctx.lineTo(cx + 10.5, cy + 9.5);
      ctx.lineTo(cx + 2.5, cy + 9.5);
      ctx.closePath();
      ctx.fill();
    } else {
      // Taped cardboard parcels
      ctx.fillStyle = i % 2 === 0 ? '#d97706' : '#b45309';
      ctx.fillRect(cx, cy, 13, 12);
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx, cy, 13, 12);
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(cx + 5.5, cy, 2, 12);
    }
  }
}

function drawVanBody(ctx: CanvasRenderingContext2D, skin: SkinDef, time: number): void {
  ctx.fillStyle = skin.bodyColor;
  ctx.beginPath();
  ctx.roundRect(-42, -8, 66, 20, 4);
  ctx.fill();
  ctx.fillStyle = skin.cabColor;
  ctx.beginPath();
  ctx.roundRect(6, -24, 34, 24, [8, 10, 4, 4]);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(16, -20);
  ctx.lineTo(34, -20);
  ctx.lineTo(38, -8);
  ctx.lineTo(16, -8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = skin.accentColor;
  ctx.fillRect(-38, -2, 76, 4);
  // Rust patches
  ctx.fillStyle = '#9a3412';
  for (const [rx, ry, rr] of [
    [-30, 6, 3],
    [-12, 7, 2.2],
    [10, 5, 2.6]
  ]) {
    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.fill();
  }
  // Blinking courier roof beacon
  ctx.fillStyle = Math.sin(time * 9) > 0 ? '#facc15' : '#b45309';
  ctx.fillRect(16, -28, 8, 4);
  drawBumpers(ctx, '#cbd5e1');
}

function drawCyberBody(ctx: CanvasRenderingContext2D, skin: SkinDef, time: number): void {
  // Pulsing neon underglow
  ctx.fillStyle = `rgba(56, 189, 248, ${0.22 + 0.14 * Math.sin(time * 5)})`;
  ctx.fillRect(-40, 10, 80, 6);
  ctx.fillStyle = skin.bodyColor;
  ctx.beginPath();
  ctx.moveTo(-42, 11);
  ctx.lineTo(-42, -5);
  ctx.lineTo(2, -5);
  ctx.lineTo(22, -25);
  ctx.lineTo(42, -6);
  ctx.lineTo(42, 11);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(14, -18);
  ctx.lineTo(22, -22);
  ctx.lineTo(36, -8);
  ctx.lineTo(14, -8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = skin.accentColor;
  ctx.fillRect(-38, -2, 76, 3);
  // Front light bar
  ctx.fillStyle = '#a5f3fc';
  ctx.fillRect(38, -4, 5, 3);
  drawBumpers(ctx, '#0ea5e9');
}

function drawBananaBody(ctx: CanvasRenderingContext2D, skin: SkinDef): void {
  ctx.fillStyle = skin.bodyColor;
  ctx.beginPath();
  ctx.moveTo(-44, -6);
  ctx.quadraticCurveTo(0, 18, 44, -10);
  ctx.quadraticCurveTo(38, -24, 10, -20);
  ctx.quadraticCurveTo(-18, -6, -44, -6);
  ctx.closePath();
  ctx.fill();
  // Ripe speckles
  ctx.fillStyle = '#a16207';
  for (const [sx, sy] of [
    [-26, 1],
    [-8, 4],
    [14, 0],
    [26, -6]
  ]) {
    ctx.beginPath();
    ctx.arc(sx, sy, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Highlight
  ctx.strokeStyle = skin.accentColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-34, -4);
  ctx.quadraticCurveTo(0, 10, 32, -10);
  ctx.stroke();
  // Stem & tip
  ctx.fillStyle = '#78350f';
  ctx.fillRect(-48, -10, 7, 6);
  ctx.fillStyle = '#65a30d';
  ctx.fillRect(38, -16, 7, 5);
  // Windshield visor
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(12, -18, 18, 10, 4);
  ctx.fill();
  drawBumpers(ctx, '#fef9c3');
}

function drawTankBody(ctx: CanvasRenderingContext2D, skin: SkinDef, time: number): void {
  ctx.fillStyle = '#3f6212';
  ctx.fillRect(-44, -9, 86, 21);
  ctx.fillStyle = skin.cabColor;
  ctx.beginPath();
  ctx.moveTo(-6, -24);
  ctx.lineTo(28, -24);
  ctx.lineTo(40, -9);
  ctx.lineTo(-6, -9);
  ctx.closePath();
  ctx.fill();
  // Armored slit window
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(14, -19, 18, 7);
  // Hazard-striped skirt (yellow/black diagonals)
  ctx.save();
  ctx.beginPath();
  ctx.rect(-42, 2, 84, 6);
  ctx.clip();
  ctx.fillStyle = '#facc15';
  ctx.fillRect(-42, 2, 84, 6);
  ctx.fillStyle = '#0f172a';
  for (let sx = -48; sx < 46; sx += 10) {
    ctx.beginPath();
    ctx.moveTo(sx, 8);
    ctx.lineTo(sx + 5, 8);
    ctx.lineTo(sx + 11, 2);
    ctx.lineTo(sx + 6, 2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  // Rivets
  ctx.fillStyle = skin.accentColor;
  for (let rx = -38; rx <= 36; rx += 12) {
    ctx.fillRect(rx, -6, 2, 2);
  }
  // Roof hatch + whip antenna with blinking tip
  ctx.fillStyle = '#365314';
  ctx.fillRect(2, -28, 12, 4);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-2, -24);
  ctx.lineTo(-8, -42);
  ctx.stroke();
  ctx.fillStyle = Math.sin(time * 7) > 0 ? '#ef4444' : '#7f1d1d';
  ctx.beginPath();
  ctx.arc(-8, -43, 2.2, 0, Math.PI * 2);
  ctx.fill();
  drawBumpers(ctx, '#64748b');
}

function drawBumpers(ctx: CanvasRenderingContext2D, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(36, 4, 8, 8);
  ctx.fillRect(-45, 4, 6, 8);
}

function drawBoostFlame(ctx: CanvasRenderingContext2D, skinId: SkinId, time: number): void {
  const flicker = 0.75 + 0.25 * Math.sin(time * 60);
  const [outer, inner] =
    skinId === 'pickup'
      ? ['#22d3ee', '#e0f2fe']
      : skinId === 'banana'
        ? ['#facc15', '#fefce8']
        : skinId === 'tank'
          ? ['#ea580c', '#fde047']
          : ['#f97316', '#fef3c7'];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.moveTo(-44, 2);
  ctx.lineTo(-44 - 26 * flicker, 6);
  ctx.lineTo(-44, 10);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.moveTo(-44, 4);
  ctx.lineTo(-44 - 13 * flicker, 6);
  ctx.lineTo(-44, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTreads(ctx: CanvasRenderingContext2D, rearY: number, frontY: number, wheelRot: number): void {
  const r = WHEEL_R + 3;
  ctx.save();
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(-WHEEL_X, rearY - r);
  ctx.lineTo(WHEEL_X, frontY - r);
  ctx.arc(WHEEL_X, frontY, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(-WHEEL_X, rearY + r);
  ctx.arc(-WHEEL_X, rearY, r, Math.PI / 2, Math.PI * 1.5);
  ctx.closePath();
  ctx.fill();
  // Scrolling tread lugs along the bottom run
  ctx.fillStyle = '#64748b';
  const offset = (((wheelRot * WHEEL_R) % 10) + 10) % 10;
  for (let lx = -WHEEL_X + offset - 10; lx <= WHEEL_X; lx += 10) {
    if (lx < -WHEEL_X) continue;
    const t = (lx + WHEEL_X) / (WHEEL_X * 2);
    const y = rearY + (frontY - rearY) * t + r - 2;
    ctx.fillRect(lx, y - 1, 4, 3);
  }
  ctx.restore();
}

function drawWheel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rot: number,
  skinId: SkinId,
  skin: SkinDef
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  ctx.fillStyle = skinId === 'tank' ? '#1e293b' : '#0f172a';
  ctx.beginPath();
  ctx.arc(0, 0, WHEEL_R, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = skinId === 'pickup' ? '#0ea5e9' : skinId === 'tank' ? '#65a30d' : skinId === 'banana' ? '#a16207' : '#334155';
  ctx.lineWidth = skinId === 'tank' ? 4 : 3;
  ctx.stroke();

  if (skinId === 'pickup') {
    // Glowing turbine rim: neon ring + 3 curved blades
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = skin.accentColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, WHEEL_R * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = skin.accentColor;
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(4, -3, 2, -7);
      ctx.lineTo(-1, -6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  } else if (skinId === 'banana') {
    // Peel-petal rim
    ctx.fillStyle = skin.accentColor;
    ctx.beginPath();
    ctx.arc(0, 0, WHEEL_R * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#78350f';
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 5);
      ctx.beginPath();
      ctx.ellipse(0, -3.5, 1.4, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (skinId === 'tank') {
    // Olive drive sprocket with 6 bolts
    ctx.fillStyle = '#4d7c0f';
    ctx.beginPath();
    ctx.arc(0, 0, WHEEL_R * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = skin.accentColor;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      ctx.fillRect(Math.cos(a) * 4.5 - 1, Math.sin(a) * 4.5 - 1, 2, 2);
    }
  } else {
    // Classic rusty hubcap cross
    ctx.fillStyle = skin.accentColor;
    ctx.beginPath();
    ctx.arc(0, 0, WHEEL_R * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-WHEEL_R * 0.4, 0);
    ctx.lineTo(WHEEL_R * 0.4, 0);
    ctx.moveTo(0, -WHEEL_R * 0.4);
    ctx.lineTo(0, WHEEL_R * 0.4);
    ctx.stroke();
  }

  ctx.restore();
}

/** Renders a static shop thumbnail of a skin into a small canvas (DPR-aware). */
export function renderSkinThumbnail(canvas: HTMLCanvasElement, skinId: SkinId, cssWidth: number, cssHeight: number): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(cssWidth * dpr);
  canvas.height = Math.floor(cssHeight * dpr);
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  // Art spans roughly x -48..44 and y -44..36 (tank antenna to tread bottom)
  const scale = Math.min(cssWidth / 100, cssHeight / 84);
  ctx.translate(cssWidth * 0.5 + 2 * scale, cssHeight * 0.5 + 4 * scale);
  ctx.scale(scale, scale);
  drawVehicle(ctx, skinId, {
    wheelRot: 0.3,
    rearCompression: 0,
    frontCompression: 0,
    cargoLevel: 3,
    time: 0.12,
    headlights: false
  });
}
