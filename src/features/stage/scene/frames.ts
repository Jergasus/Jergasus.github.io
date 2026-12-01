/*
 * The scene renders on demand (frameloop "demand"): a frame is drawn when the
 * page scrolls, the pointer moves or the view resizes (StageScene.tsx), and
 * for as long as something is still moving. Anything still easing toward its
 * goal this frame calls `keepRendering()`; the heartbeat, last in the frame,
 * asks for the next frame only then. A settled shop costs no GPU time.
 */
let busy = false;

/** Something is still moving: draw another frame after this one. */
export function keepRendering(): void {
  busy = true;
}

/** Whether anything asked for another frame since the last call (and reset). */
export function takeBusy(): boolean {
  const was = busy;
  busy = false;
  return was;
}
