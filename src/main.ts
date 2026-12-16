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
    uiLayer.classList.add('has-debug-overlay');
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

  // Global Pause & Audio Mute hooks (QA Compliance Rule 3). Each source owns its own suspend reason,
  // so e.g. returning to the tab mid-ad never resumes the game underneath the ad.
  document.addEventListener('visibilitychange', () => {
    GameState.setSuspended(document.hidden, 'hidden');
  });
  window.addEventListener('pagehide', () => {
    GameState.setSuspended(true, 'hidden');
  });
  window.addEventListener('pageshow', () => {
    // Back/forward-cache restore: pagehide suspended us, so resume if we are actually visible
    GameState.setSuspended(document.hidden, 'hidden');
  });
  window.addEventListener('blur', () => {
    engine.clearInputs();
    GameState.setSuspended(true, 'blur');
  });
  window.addEventListener('focus', () => {
    GameState.setSuspended(false, 'blur');
  });
  // Any real gesture inside the game proves focus; lift a blur pause before other handlers run
  window.addEventListener('pointerdown', () => engine.resumeFromUserGesture(), { capture: true });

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
    engine.resumeFromUserGesture();

    // Global shortcuts: M = sound, P / Esc = pause (mid-run only). Ignore auto-repeat toggling.
    if (e.code === 'KeyM') {
      if (!e.repeat) engine.toggleMute();
      return;
    }
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (!e.repeat && engine.state.phase === 'playing') {
        e.preventDefault();
        engine.togglePause();
      }
      return;
    }

    engine.unlockAudio();

    // Auto-repeat from a key held through a crash must never skip the summary or auto-start a run
    if (!e.repeat) {
      if (
        engine.state.phase === 'ready' &&
        !engine.state.suspended &&
        (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyD' || e.code === 'ArrowRight')
      ) {
        engine.startRun();
      } else if (engine.state.phase === 'summary' && (e.code === 'Space' || e.code === 'Enter')) {
        // triggerPlayAgain enforces the post-run input lock, ad-in-flight and suspension guards
        e.preventDefault();
        void engine.triggerPlayAgain();
        return;
      }
    }
    // Don't latch drive inputs while paused; held keys re-arm via auto-repeat after resuming
    if (engine.state.phase !== 'playing' || engine.state.suspended) return;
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
