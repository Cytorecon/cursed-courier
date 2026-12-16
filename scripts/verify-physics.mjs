/**
 * Headless regression suite for the platform-agnostic core (src/core).
 * Bundles the real TypeScript sources with esbuild (shipped with Vite) and runs them in Node, so the
 * same command works on Windows PowerShell and Linux cloud containers:  npm run verify:physics
 *
 * Covers: 240 Hz suspension rest stability, drop/landing without trampoline bounce, hard ground clamp
 * (no wheel tunneling), determinism, deterministic suspension freeze, midroll pacing, retry input lock,
 * rewarded-ad fallback, private/incognito-safe storage, persisted mute + player pause, and the
 * viewport-aware camera framing (truck anchored 25-30% from the left on every aspect ratio).
 */
import { build } from 'esbuild';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const entry = `
export { PhysicsEngine } from './core/PhysicsEngine';
export { TerrainGenerator } from './core/TerrainGenerator';
export { GameStateStore, createDefaultSave } from './core/GameState';
export { GameEngine, MIDROLL_EVERY_RUNS, MIDROLL_MIN_GAP_MS } from './core/GameEngine';
export { SafeStorage } from './core/SafeStorage';
export { computeCameraFraming, FRAMING } from './ui/CameraFraming';
`;

const result = await build({
  stdin: { contents: entry, resolveDir: join(root, 'src'), loader: 'ts', sourcefile: 'verify-entry.ts' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent'
});
const bundlePath = join(tmpdir(), `cursed-courier-verify-${process.pid}.mjs`);
writeFileSync(bundlePath, result.outputFiles[0].text);

// Minimal browser stubs: no localStorage, no AudioContext (exercises the incognito + no-audio paths)
globalThis.window = {
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  devicePixelRatio: 1
};

let core;
try {
  core = await import(pathToFileURL(bundlePath).href);
} finally {
  rmSync(bundlePath, { force: true });
}
const {
  PhysicsEngine,
  TerrainGenerator,
  GameStateStore,
  createDefaultSave,
  GameEngine,
  MIDROLL_EVERY_RUNS,
  SafeStorage,
  computeCameraFraming,
  FRAMING
} = core;

const DT = 1 / 240;
const WHEEL_BASE = 62;
const WHEEL_DROP = 20;
const WHEEL_RADIUS = 13;

let failures = 0;
let passes = 0;
function check(name, ok, detail = '') {
  if (ok) {
    passes++;
    console.log(`  PASS  ${name}${detail ? `  (${detail})` : ''}`);
  } else {
    failures++;
    console.error(`  FAIL  ${name}${detail ? `  (${detail})` : ''}`);
  }
}

function newEvents() {
  return {
    landedImpact: 0,
    woodSnapped: [],
    springTriggered: [],
    windEntered: [],
    oilEntered: [],
    gateSmashed: [],
    boostPadTriggered: [],
    coinCollected: [],
    checkpointReached: [],
    flipLanded: null,
    crashed: null
  };
}

function isFiniteTruck(t) {
  return [t.x, t.y, t.vx, t.vy, t.angle, t.angularVel].every(Number.isFinite);
}

/** Worst wheel penetration below the solid surface (ignores chasms where there is no ground). */
function wheelPenetration(t, terrain) {
  const cos = Math.cos(t.angle);
  const sin = Math.sin(t.angle);
  let worst = 0;
  for (const lx of [-WHEEL_BASE / 2, WHEEL_BASE / 2]) {
    const wx = t.x + lx * cos - WHEEL_DROP * sin;
    const wy = t.y + lx * sin + WHEEL_DROP * cos;
    const gy = terrain.getHeightAt(wx);
    if (gy < 1200) worst = Math.max(worst, wy + WHEEL_RADIUS - gy);
  }
  return worst;
}

function simulate({ seed, seconds, input, upgrades, dropHeight = 0 }) {
  const terrain = new TerrainGenerator();
  terrain.reset(seed);
  const physics = new PhysicsEngine();
  const save = createDefaultSave();
  if (upgrades) save.upgrades = { ...save.upgrades, ...upgrades };
  const truck = physics.createInitialTruck(terrain);
  truck.y -= dropHeight;

  const stats = { maxPen: 0, finite: true, crashed: null, minVyAfterLand: 0, landed: false, steps: 0, yLog: [] };
  const total = Math.round(seconds / DT);
  for (let i = 0; i < total; i++) {
    const events = newEvents();
    physics.step(truck, terrain, typeof input === 'function' ? input(i * DT) : input, save, DT, events);
    terrain.ensureGeneratedUntil(truck.x + 2600);
    stats.steps++;
    if (!isFiniteTruck(truck)) {
      stats.finite = false;
      break;
    }
    stats.maxPen = Math.max(stats.maxPen, wheelPenetration(truck, terrain));
    if (truck.rearGrounded || truck.frontGrounded) stats.landed = true;
    if (stats.landed) stats.minVyAfterLand = Math.min(stats.minVyAfterLand, truck.vy);
    if (i % 24 === 0) stats.yLog.push(truck.y);
    if (events.crashed) {
      stats.crashed = events.crashed;
      break;
    }
  }
  return { truck, stats };
}

const idle = { gas: false, brake: false, boost: false };
const gas = { gas: true, brake: false, boost: false };

console.log('\n[verify-physics] 240 Hz suspension rest stability');
for (const seed of [101, 7, 4242]) {
  const { truck, stats } = simulate({ seed, seconds: 6, input: idle });
  const lastSecond = stats.yLog.slice(-10);
  const drift = Math.max(...lastSecond) - Math.min(...lastSecond);
  check(
    `seed ${seed}: settles at rest without jitter`,
    stats.finite && !stats.crashed && Math.abs(truck.angle) < 0.15 && Math.abs(truck.vy) < 5 && drift < 1.5,
    `angle=${truck.angle.toFixed(3)} vy=${truck.vy.toFixed(2)} drift=${drift.toFixed(2)}px`
  );
  check(`seed ${seed}: no wheel penetration at rest`, stats.maxPen <= 2, `maxPen=${stats.maxPen.toFixed(2)}px`);
}

console.log('\n[verify-physics] drop test (over-damped landing, no trampoline bounce)');
for (const suspension of [1, 8]) {
  const { truck, stats } = simulate({ seed: 101, seconds: 4, input: idle, dropHeight: 220, upgrades: { suspension } });
  check(
    `suspension Lv.${suspension}: lands and settles`,
    stats.finite && stats.landed && !stats.crashed && Math.abs(truck.vy) < 5,
    `final vy=${truck.vy.toFixed(2)}`
  );
  check(
    `suspension Lv.${suspension}: rebound stays small`,
    stats.minVyAfterLand > -160,
    `max upward vy after landing=${(-stats.minVyAfterLand).toFixed(1)}`
  );
  check(`suspension Lv.${suspension}: hard ground clamp holds`, stats.maxPen <= 2, `maxPen=${stats.maxPen.toFixed(2)}px`);
}

console.log('\n[verify-physics] 30 s full-throttle runs across seeds (hazards, bridges, springs)');
const seeds = [101, 7, 42, 1337, 2024, 31337, 555, 9001, 77, 12345];
let farRuns = 0;
let worstPen = 0;
let allFinite = true;
for (const seed of seeds) {
  for (const torque of [1, 8]) {
    const { truck, stats } = simulate({
      seed,
      seconds: 30,
      upgrades: { torque, suspension: torque },
      input: (t) => ({ gas: true, brake: false, boost: t % 6 < 1.5 })
    });
    allFinite &&= stats.finite && isFiniteTruck(truck);
    worstPen = Math.max(worstPen, stats.maxPen);
    if (truck.x / 18 > 80) farRuns++;
  }
}
check('no NaN/Infinity in any run', allFinite);
check('wheels never tunnel into solid ground while driving', worstPen <= 3, `worst=${worstPen.toFixed(2)}px`);
check('runs make forward progress (>80 m)', farRuns >= Math.ceil(seeds.length * 2 * 0.6), `${farRuns}/${seeds.length * 2}`);

console.log('\n[verify-physics] determinism');
const a = simulate({ seed: 2024, seconds: 12, input: gas });
const b = simulate({ seed: 2024, seconds: 12, input: gas });
check(
  'identical seed + input => identical state',
  JSON.stringify(a.truck) === JSON.stringify(b.truck),
  `x=${a.truck.x.toFixed(3)}`
);

console.log('\n[verify-physics] GameState suspension reasons');
{
  const st = new GameStateStore();
  const seen = [];
  st.onSuspendChange((s) => seen.push(s));
  st.setSuspended(true, 'ad');
  st.setSuspended(true, 'hidden');
  st.setSuspended(false, 'ad');
  check('ad ending while tab hidden stays suspended', st.suspended === true);
  st.setSuspended(false, 'hidden');
  check('resumes once every reason clears', st.suspended === false);
  check('listeners fire once per real transition', JSON.stringify(seen) === '[true,false]', JSON.stringify(seen));
  GameStateStore.setSuspended(true);
  check('static GameState.setSuspended(true) still freezes', st.suspended === true);
  GameStateStore.setSuspended(false);
  check('static GameState.setSuspended(false) resumes', st.suspended === false);
  check('effective mute while suspended', (st.setSuspended(true, 'blur'), st.isEffectivelyMuted()) && (st.setSuspended(false, 'blur'), !st.isEffectivelyMuted()));
}

console.log('\n[verify-physics] engine freeze, pacing, retry lock, rewarded fallback');
function makeStubPlatform({ ads = true, rewardGranted = true } = {}) {
  const calls = [];
  let cb = null;
  return {
    calls,
    id: 'mock',
    async init(c) {
      cb = c;
      calls.push('init');
    },
    loadingFinished: () => calls.push('loadingFinished'),
    gameplayStart: () => calls.push('gameplayStart'),
    gameplayStop: () => calls.push('gameplayStop'),
    canShowAds: () => ads,
    async showMidroll() {
      calls.push('showMidroll');
      cb.onSuspendChange(true);
      await Promise.resolve();
      cb.onSuspendChange(false);
    },
    async showRewarded() {
      calls.push('showRewarded');
      if (!ads) return false;
      cb.onSuspendChange(true);
      await Promise.resolve();
      cb.onSuspendChange(false);
      return rewardGranted;
    },
    async save(k, v) {
      SafeStorage.setItem(k, v);
    },
    async load(k) {
      return SafeStorage.getItem(k);
    },
    isMuted: () => false
  };
}

{
  const platform = makeStubPlatform();
  const engine = new GameEngine(platform);
  await engine.boot();
  check('boot calls init then loadingFinished', platform.calls.join(',') === 'init,loadingFinished', platform.calls.join(','));

  engine.startRun();
  engine.input.gas = true;
  let now = 1000;
  for (let i = 0; i < 60; i++) engine['frame']((now += 1000 / 60));
  const xBefore = engine.truck.x;
  const timeBefore = engine.state.runTimeRemaining;
  engine.state.setSuspended(true, 'hidden');
  check('suspend clears held inputs', !engine.input.gas);
  check('suspend reports gameplayStop to portal', platform.calls.at(-1) === 'gameplayStop');
  engine.input.gas = true;
  for (let i = 0; i < 300; i++) engine['frame']((now += 1000 / 60));
  check(
    'physics + run timer frozen while suspended',
    engine.truck.x === xBefore && engine.state.runTimeRemaining === timeBefore,
    `dx=${(engine.truck.x - xBefore).toFixed(3)}`
  );
  engine.state.setSuspended(false, 'hidden');
  check('resume during a run re-reports gameplayStart', platform.calls.at(-1) === 'gameplayStart');
  now += 9000; // huge wall-clock gap (tab was hidden)
  engine['frame'](now);
  check('first frame after resume ignores the hidden-time gap', engine.state.runTimeRemaining === timeBefore);

  // Finish runs and exercise pacing + retry lock
  let midrolls = 0;
  const countMidrolls = () => platform.calls.filter((c) => c === 'showMidroll').length;
  engine['finishRun']('crashed');
  check('summary records a run and pays out', engine.state.phase === 'summary' && engine.state.lastSummary.baseEarnings >= 15);
  check('retry is locked right after a crash', (await engine.triggerPlayAgain()) === false && engine.state.phase === 'summary');
  engine['summaryShownAtMs'] = -1e9;
  check('retry works after the lock (single action)', (await engine.triggerPlayAgain()) === true && engine.state.phase === 'playing');
  for (let run = 2; run <= MIDROLL_EVERY_RUNS; run++) {
    engine['finishRun']('timeout');
    engine['summaryShownAtMs'] = -1e9;
    await engine.triggerPlayAgain();
  }
  midrolls = countMidrolls();
  check(`midroll plays after ${MIDROLL_EVERY_RUNS} runs`, midrolls === 1, `midrolls=${midrolls}`);
  check('engine resumes after midroll', engine.state.suspended === false && engine.state.phase === 'playing');
  for (let run = 0; run < MIDROLL_EVERY_RUNS; run++) {
    engine['finishRun']('timeout');
    engine['summaryShownAtMs'] = -1e9;
    await engine.triggerPlayAgain();
  }
  check('midroll respects the minimum time gap', countMidrolls() === 1, `midrolls=${countMidrolls()}`);

  // Rewarded 2x payout
  engine['finishRun']('timeout');
  const cashBefore = engine.state.saveData.cash;
  const base = engine.state.lastSummary.baseEarnings;
  check('rewarded grant doubles payout', (await engine.claimRewardedDoubleCash()) === true && engine.state.saveData.cash === cashBefore + base);
  check('rewarded cannot be claimed twice', (await engine.claimRewardedDoubleCash()) === false && engine.state.saveData.cash === cashBefore + base);
  check('rewarded ad counts toward midroll pacing', !engine.isMidrollDue(performance.now()));
}

{
  const platform = makeStubPlatform({ ads: false });
  const engine = new GameEngine(platform);
  await engine.boot();
  engine.startRun();
  engine['finishRun']('timeout');
  const cash = engine.state.saveData.cash;
  check('no-ads fallback hides rewarded offer', engine.canShowRewarded() === false);
  check('no-ads rewarded attempt grants nothing and never suspends', (await engine.claimRewardedDoubleCash()) === false && engine.state.saveData.cash === cash && !engine.state.suspended);
  engine['runsSinceMidroll'] = 99;
  engine['summaryShownAtMs'] = -1e9;
  await engine.triggerPlayAgain();
  check('no-ads retry skips midroll and starts instantly', !platform.calls.includes('showMidroll') && engine.state.phase === 'playing');
}

console.log('\n[verify-physics] persisted mute preference + player pause');
{
  const a = new GameStateStore();
  a.setUserMuted(true);
  const b = new GameStateStore();
  b.loadPreferences();
  check('mute preference survives a reload', b.userMuted === true);
  b.setSuspended(true, 'ad');
  b.setUserMuted(false);
  check('unmuting during an ad stays effectively muted', b.isEffectivelyMuted() === true);
  b.setSuspended(false, 'ad');
  check('audio returns once the ad ends', b.isEffectivelyMuted() === false);
  SafeStorage.setItem('cursed_courier_prefs_v1', '{broken');
  const c = new GameStateStore();
  c.loadPreferences();
  check('corrupt preferences fall back to sound on', c.userMuted === false);

  SafeStorage.setItem('cursed_courier_prefs_v1', JSON.stringify({ muted: true }));
  const engine = new GameEngine(makeStubPlatform());
  check('engine applies persisted mute before boot', engine.state.userMuted === true);
  await engine.boot();
  engine.setUserPaused(true);
  check('pause is ignored outside a run', engine.state.suspended === false);
  engine.startRun();
  engine.input.gas = true;
  let now = 5000;
  for (let i = 0; i < 30; i++) engine['frame']((now += 1000 / 60));
  engine.togglePause();
  const x = engine.truck.x;
  for (let i = 0; i < 120; i++) engine['frame']((now += 1000 / 60));
  check('P/Esc pause freezes the run', engine.state.isSuspendedBy('user') && engine.truck.x === x);
  engine.resumeFromUserGesture();
  check('a stray tap (blur resume) does not cancel a player pause', engine.state.suspended === true);
  engine.togglePause();
  check('toggling again resumes', engine.state.suspended === false);
  engine.togglePause();
  engine['finishRun']('timeout');
  engine['summaryShownAtMs'] = -1e9;
  engine.setUserPaused(false);
  await engine.triggerPlayAgain();
  check('a new run never inherits a pause', engine.state.phase === 'playing' && !engine.state.suspended);
  SafeStorage.setItem('cursed_courier_prefs_v1', JSON.stringify({ muted: false }));
}

console.log('\n[verify-physics] viewport-aware camera framing');
{
  const viewports = [
    ['desktop 1920x1080', 1920, 1080],
    ['desktop 1280x720', 1280, 720],
    ['tablet 768x1024', 768, 1024],
    ['phone landscape 812x375', 812, 375],
    ['phone portrait 390x844', 390, 844],
    ['phone portrait 360x740', 360, 740],
    ['tiny portrait 320x568', 320, 568]
  ];
  let anchorsOk = true;
  let aheadOk = true;
  let zoomOk = true;
  const notes = [];
  for (const [name, w, h] of viewports) {
    for (const lead of [0, 0.5, 1]) {
      const f = computeCameraFraming(w, h, lead);
      anchorsOk &&= f.anchorX >= 0.25 - 1e-9 && f.anchorX <= 0.3 + 1e-9;
      zoomOk &&= f.zoom >= FRAMING.minZoom - 1e-9 && f.zoom <= FRAMING.maxZoom + 1e-9;
      const required = FRAMING.aheadRest + (FRAMING.aheadFast - FRAMING.aheadRest) * lead;
      // Either the full look-ahead fits, or we are at the readability floor zoom
      const meets = f.aheadWorld >= required - 1e-6 || Math.abs(f.zoom - FRAMING.minZoom) < 1e-9;
      aheadOk &&= meets && f.aheadWorld >= 500;
      if (lead === 1) notes.push(`${name}: zoom ${f.zoom.toFixed(2)}, ${Math.round(f.aheadWorld)}px ahead`);
    }
  }
  check('truck anchored 25-30% from the left on every viewport/speed', anchorsOk);
  check('zoom stays within readable bounds', zoomOk);
  check('enough road visible ahead to react (>=500 world px)', aheadOk);
  for (const n of notes) console.log(`        ${n}`);
  const rest = computeCameraFraming(390, 844, 0);
  const fast = computeCameraFraming(390, 844, 1);
  check('look-ahead grows with speed on portrait', fast.aheadWorld > rest.aheadWorld && fast.anchorX < rest.anchorX);
  check('desktop keeps its comfort zoom at rest', computeCameraFraming(1280, 720, 0).zoom === FRAMING.maxZoom);
  check('framing tolerates NaN lead', Number.isFinite(computeCameraFraming(390, 844, NaN).zoom));

  // Engine side: camera focus pinned to the truck (no lag) and lead rises with speed
  const engine = new GameEngine(makeStubPlatform());
  await engine.boot();
  let snap = null;
  engine.setRenderer((s) => (snap = s));
  engine.startRun();
  engine.input.gas = true;
  engine.input.boost = true;
  let now = 20000;
  let maxLag = 0;
  for (let i = 0; i < 240; i++) {
    engine['frame']((now += 1000 / 60));
    if (snap) maxLag = Math.max(maxLag, Math.abs(snap.cameraX - snap.truck.x));
  }
  check('camera focus has zero horizontal lag at speed', maxLag === 0, `maxLag=${maxLag.toFixed(2)}px`);
  check('camera lead tracks speed', snap.cameraLead > 0.4 && snap.cameraLead <= 1, `lead=${snap.cameraLead.toFixed(2)}`);
}

console.log('\n[verify-physics] private/incognito-safe storage + save hydration');
{
  SafeStorage.setItem('k', 'v');
  check('SafeStorage works with no localStorage (memory fallback)', SafeStorage.getItem('k') === 'v');
  Object.defineProperty(globalThis.window, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('SecurityError: storage disabled');
    }
  });
  let threw = false;
  try {
    SafeStorage.setItem('k2', 'v2');
    check('SafeStorage survives a throwing localStorage getter', SafeStorage.getItem('k2') === 'v2');
    SafeStorage.removeItem('k2');
  } catch {
    threw = true;
  }
  check('SafeStorage never throws', !threw);

  const st = new GameStateStore();
  st.hydrateSave('{not json');
  check('corrupt save falls back to defaults', st.saveData.cash === 0 && st.saveData.activeSkin === 'van');
  st.hydrateSave(JSON.stringify({ cash: -50, upgrades: { torque: 99 }, unlockedSkins: ['hack'], activeSkin: 'tank' }));
  check(
    'hostile save values are clamped',
    st.saveData.cash === 0 && st.saveData.upgrades.torque === 8 && st.saveData.activeSkin === 'van' && st.saveData.unlockedSkins.join() === 'van'
  );
}

console.log(`\n[verify-physics] ${passes} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);
