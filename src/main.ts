import './style.css';
import { GameEngine } from './core/GameEngine';
import { GameState } from './core/GameState';
import { createPlatformAdapter } from './platform/PlatformFactory';
import { CanvasRenderer } from './ui/CanvasRenderer';
import { HUD } from './ui/HUD';
import { MockDebugOverlay } from './ui/MockDebugOverlay';
import { ShopModal } from './ui/ShopModal';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiLayer = document.getElementById('ui-layer') as HTMLElement | null;
  if (!canvas || !uiLayer) {
    throw new Error('Missing #game-canvas or #ui-layer root elements');
  }

  const platform = createPlatformAdapter();
  const engine = new GameEngine(platform);
  const renderer = new CanvasRenderer(canvas);
  const hud = new HUD(uiLayer, engine);
  new ShopModal(uiLayer, engine);

  if (platform.id === 'mock' || platform.id === 'gh') {
    new MockDebugOverlay(uiLayer, engine, platform);
  }

  engine.setRenderer((snapshot) => {
    renderer.render(
      snapshot,
      engine.state.saveData.activeSkin,
      engine.state.saveData.upgrades.cargo,
      engine.state.suspended
    );
  });

  // Responsive DPR resize
  window.addEventListener('resize', () => renderer.resize());

  // Global Pause & Audio Mute hooks (QA Compliance Rule 3)
  document.addEventListener('visibilitychange', () => {
    GameState.setSuspended(document.hidden);
  });
  window.addEventListener('blur', () => {
    engine.clearInputs();
  });
  window.addEventListener('pagehide', () => {
    GameState.setSuspended(true);
  });

  // Universal simultaneous keyboard input (WASD / Arrows / Space)
  const updateKey = (code: string, down: boolean): void => {
    if (code === 'KeyD' || code === 'ArrowRight' || code === 'KeyW' || code === 'ArrowUp') {
      engine.input.gas = down;
    } else if (code === 'KeyA' || code === 'ArrowLeft' || code === 'KeyS' || code === 'ArrowDown') {
      engine.input.brake = down;
    } else if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') {
      engine.input.boost = down;
    }
    hud.updatePedalVisuals();
  };

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    engine.unlockAudio();

    if (engine.state.phase === 'ready' && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyD' || e.code === 'ArrowRight')) {
      engine.startRun();
    }
    updateKey(e.code, true);
  });

  window.addEventListener('keyup', (e) => {
    updateKey(e.code, false);
  });

  // Canvas pointer support (simultaneous mouse & touch on left/right halves during active run)
  const activePointers = new Map<number, 'gas' | 'brake'>();
  const syncCanvasPointers = () => {
    let gas = false;
    let brake = false;
    for (const side of activePointers.values()) {
      if (side === 'gas') gas = true;
      else brake = true;
    }
    engine.input.gas = gas;
    engine.input.brake = brake;
    hud.updatePedalVisuals();
  };

  canvas.addEventListener('pointerdown', (e) => {
    engine.unlockAudio();
    if (engine.state.phase !== 'playing') return;
    canvas.setPointerCapture(e.pointerId);
    const side = e.clientX >= window.innerWidth * 0.45 ? 'gas' : 'brake';
    activePointers.set(e.pointerId, side);
    syncCanvasPointers();
  });

  const releaseCanvasPointer = (e: PointerEvent) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);
    syncCanvasPointers();
  };
  canvas.addEventListener('pointerup', releaseCanvasPointer);
  canvas.addEventListener('pointercancel', releaseCanvasPointer);
  canvas.addEventListener('lostpointercapture', releaseCanvasPointer);

  // Start RAF loop immediately so live scene boots with zero splash delay
  engine.startLoop();
  await engine.boot();
}

void bootstrap();
