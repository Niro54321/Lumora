// Frames of the playing video decoded by the preview cores, shared by the hover preview, the
// background prefetch and the content check. Keyed by whole seconds; cleared per session.

const frames = new Map<number, ImageData>();
let session = -1;

export function useSession(id: number) {
  if (id !== session) {
    frames.clear();
    session = id;
  }
}

export function putFrame(second: number, img: ImageData) {
  frames.set(Math.round(second), img);
  if (frames.size > 600) frames.delete(frames.keys().next().value as number);
}

export function getFrame(second: number): ImageData | undefined {
  return frames.get(Math.round(second));
}

/** The closest stored frame within `maxDistance` seconds (shown while the exact one loads). */
export function nearestFrame(second: number, maxDistance: number): { at: number; img: ImageData } | null {
  let best: { at: number; img: ImageData } | null = null;
  for (const [at, img] of frames) {
    const d = Math.abs(at - second);
    if (d <= maxDistance && (!best || d < Math.abs(best.at - second))) best = { at, img };
  }
  return best;
}

export function hasFrameNear(second: number, distance: number): boolean {
  for (const at of frames.keys()) if (Math.abs(at - second) <= distance) return true;
  return false;
}

/** RGBA frame from the preview core ([w u32, h u32, RGBA…]). */
export function frameOf(buf: ArrayBuffer): ImageData {
  const view = new DataView(buf);
  const w = view.getUint32(0, true);
  const h = view.getUint32(4, true);
  return new ImageData(new Uint8ClampedArray(buf, 8, w * h * 4), w, h);
}
