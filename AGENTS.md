# AGENTS.md — Cursed Courier Architecture & Dual-Environment Protocol

This repository is engineered for seamless handoff between a **local Antigravity Desktop workspace** and **antigravity.google.com Remote Agents (cloud containers)** while shipping zero-bloat builds to **GitHub Pages**, **Poki**, and **CrazyGames**.

---

## 1. Dual-Environment & Remote Connectivity Rules

1. **Cloud Container Setup:** Always check for `node_modules` when booting in a fresh Remote Agent VM. If missing, run `npm ci` immediately before any typecheck, build, or dev command.
2. **Live Preview Compatibility:** `npm run dev` MUST remain bound to `127.0.0.1:5173` (`vite --host 127.0.0.1 --port 5173`) so starting the dev server in chat surfaces an interactive browser preview card inside `antigravity.google.com`.
3. **Cross-Platform Tooling:** Build scripts (`scripts/build-target.mjs`, `scripts/zip-portals.mjs`, `scripts/verify-physics.mjs`) run via Node so identical commands work on Windows PowerShell locally and Linux cloud containers remotely. Do not introduce bash-only (`VAR=val ...` or `zip -r`) or PowerShell-only scripts into `package.json`.
4. **Clean Handoff Protocol:** Never leave uncommitted work at the end of a milestone. Always verify:
   - `npm run typecheck`
   - `npm run verify:physics` (headless physics, suspension, ad-pacing & storage regression suite)
   - `npm run build:gh`
   - `npm run build:poki`
   - `npm run build:cg`
   pass with zero TypeScript or build errors, then stage, commit, and push to `origin/main` (or run `/sync-checkpoint`).

---

## 2. Atomized Architecture Boundaries

- `src/core/` — **100% platform-agnostic** game engine, physics, procedural terrain/traps, economy state, and Web Audio synthesizer.
  - **Forbidden:** Never import anything from `src/platform/` or reference `window.PokiSDK` / `window.CrazyGames` inside `src/core/`.
- `src/ui/` — Canvas renderer, HUD, shop modal, and mock debug inspector. Communicates with `GameEngine` and `PlatformAdapter` via explicit typed interfaces.
- `src/platform/` — Compile-time selected adapter (`PlatformFactory.ts` reading `__BUILD_TARGET__` / `VITE_TARGET`):
  - `gh` / `mock` -> `MockAdapter.ts`
  - `poki` -> `PokiAdapter.ts`
  - `cg` -> `CrazyGamesAdapter.ts`

---

## 3. Strict Web Portal QA & Compliance Invariants

1. **Zero External Runtime Requests:** Never load external fonts, CDNs, images, or audio at runtime. All visuals are Canvas 2D vector primitives and all audio is synthesized via Web Audio API. Total build size must stay under **5 MB** (verified automatically by `scripts/build-target.mjs`). Portal SDK `<script>` tags are injected only in `poki` and `cg` builds by `vite.config.ts`.
2. **Private/Incognito Storage Safety:** All `localStorage` access must go through `src/core/SafeStorage.ts` (`try/catch` + in-memory `Map` fallback). Never call `window.localStorage` directly.
3. **Deterministic Global Pause & Audio Mute:** `GameState.setSuspended(boolean, reason?)` must freeze the `requestAnimationFrame` delta-time accumulator and suspend/resume the `AudioContext` immediately on ad breaks, `visibilitychange`, `blur`, and `pagehide`. Each source uses its own reason (`'ad' | 'hidden' | 'blur' | 'user' | 'external'`; `'user'` is the player's P / Esc / HUD pause); the game resumes only when every reason has cleared. The player's mute preference persists via `SafeStorage` but never overrides forced muting during suspension.
4. **Universal Simultaneous Input & Responsive Scaling:** Support keyboard (`WASD`/Arrows/`Space`), mouse, and touch simultaneously via unified pointer + keyboard listeners. Never gate controls behind `'ontouchstart' in window`. Scale cleanly across 16:9 desktop and mobile viewports.
5. **No Outgoing Links or Custom Ads:** Zero external `<a href>` hyperlinks, social icons, or third-party ad scripts.
