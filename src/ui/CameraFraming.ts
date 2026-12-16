/**
 * Pure, DOM-free camera framing math (unit-tested by scripts/verify-physics.mjs).
 *
 * The truck is pinned at a screen-space anchor 30% (at rest) → 25% (at speed) from the left edge on
 * every viewport, and the world zoom is lowered on narrow/portrait screens until enough road is
 * visible ahead of the truck to read incoming hazard telegraphs in time to react.
 */
export const FRAMING = {
  anchorRest: 0.3,
  anchorFast: 0.25,
  /** World px of road that should be visible ahead of the truck at rest / at full speed. */
  aheadRest: 520,
  aheadFast: 820,
  /** Comfort zoom derived from a 960x540 reference viewport. */
  refWidth: 960,
  refHeight: 540,
  minBaseZoom: 0.58,
  maxZoom: 1.25,
  /** Hard floor so the rig never shrinks into an unreadable speck on tiny portrait phones. */
  minZoom: 0.42
} as const;

export interface CameraFraming {
  /** World → screen scale. */
  zoom: number;
  /** Truck's horizontal screen position as a fraction of viewport width. */
  anchorX: number;
  /** World px visible ahead of the truck with this framing. */
  aheadWorld: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * @param width  viewport width in CSS px
 * @param height viewport height in CSS px
 * @param lead   smoothed speed ratio 0 (stopped) … 1 (full speed) from the engine
 */
export function computeCameraFraming(width: number, height: number, lead: number): CameraFraming {
  const l = clamp(Number.isFinite(lead) ? lead : 0, 0, 1);
  const anchorX = FRAMING.anchorRest + (FRAMING.anchorFast - FRAMING.anchorRest) * l;

  const baseZoom = clamp(
    Math.min(width / FRAMING.refWidth, height / FRAMING.refHeight),
    FRAMING.minBaseZoom,
    FRAMING.maxZoom
  );
  const requiredAhead = FRAMING.aheadRest + (FRAMING.aheadFast - FRAMING.aheadRest) * l;
  const aheadScreenPx = width * (1 - anchorX);
  const zoom = clamp(Math.min(baseZoom, aheadScreenPx / requiredAhead), FRAMING.minZoom, FRAMING.maxZoom);

  return { zoom, anchorX, aheadWorld: aheadScreenPx / zoom };
}
