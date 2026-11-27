// Optional "hide sexual content", fully on this computer (nothing is uploaded):
// - NudeNet 320n (AGPL-3.0, notAI-tech/NudeNet v3.4), an object detector that finds exposed body
//   parts, run with ONNX Runtime Web (WebAssembly). Bundled in web/public; loaded only when the
//   option is on. A 16:9 frame is checked as two overlapping squares so people are not tiny.
// - For anime profiles, nsfwjs' "Hentai" class as well (NudeNet is trained on photos).
//
// Levels: "normal" hides exposed breasts, genitals, buttocks; "strict" also hides underwear /
// covered intimate areas.

export type CensorLevel = "off" | "normal" | "strict";
const KEY = "lumora.censor";

export function censorLevel(): CensorLevel {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "normal" || v === "strict") return v;
  } catch {
    /* default */
  }
  return "off";
}

export function setCensorLevel(v: CensorLevel) {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* ignore */
  }
}

// NudeNet class order (nudenet.py __labels).
const EXPOSED = [2, 3, 4, 6, 14]; // buttocks, female breast, female genitalia, anus, male genitalia
const COVERED = [0, 16, 17]; // female genitalia / breast / buttocks covered
const SIZE = 320;
const ANCHORS = 2100;

type Session = { run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>>; inputNames: string[]; outputNames: string[] };
let detector: Promise<{ ort: typeof import("onnxruntime-web/wasm"); session: Session }> | null = null;

function loadDetector() {
  if (!detector) {
    detector = (async () => {
      const ort = await import("onnxruntime-web/wasm");
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths = { mjs: new URL("./ort/ort-wasm-simd-threaded.mjs", document.baseURI).href, wasm: new URL("./ort/ort-wasm-simd-threaded.wasm", document.baseURI).href };
      const model = await (await fetch("./models/320n.onnx")).arrayBuffer();
      const session = (await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ["wasm"] })) as unknown as Session;
      return { ort, session };
    })();
    detector.catch(() => {
      detector = null;
    });
  }
  return detector;
}

let canvas: OffscreenCanvas | null = null;
let source: OffscreenCanvas | null = null;

/** Square crops of the frame, scaled to 320×320 (padding like NudeNet: black at the end). */
function crops(img: ImageData): Float32Array[] {
  source ??= new OffscreenCanvas(img.width, img.height);
  if (source.width !== img.width || source.height !== img.height) {
    source.width = img.width;
    source.height = img.height;
  }
  source.getContext("2d")!.putImageData(img, 0, 0);
  canvas ??= new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const side = Math.min(img.width, img.height);
  const boxes: [number, number][] = img.width > img.height * 1.2 ? [[0, 0], [img.width - side, 0], [(img.width - side) / 2, 0]] : [[0, 0]];
  return boxes.map(([x, y]) => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, SIZE, SIZE);
    if (boxes.length === 1) {
      const scale = SIZE / Math.max(img.width, img.height);
      ctx.drawImage(source!, 0, 0, img.width, img.height, 0, 0, img.width * scale, img.height * scale);
    } else {
      ctx.drawImage(source!, x, y, side, side, 0, 0, SIZE, SIZE);
    }
    const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
    const chw = new Float32Array(3 * SIZE * SIZE);
    for (let i = 0, p = 0; i < SIZE * SIZE; i++, p += 4) {
      chw[i] = px[p] / 255;
      chw[SIZE * SIZE + i] = px[p + 1] / 255;
      chw[2 * SIZE * SIZE + i] = px[p + 2] / 255;
    }
    return chw;
  });
}

let hentai: Promise<{ classify(img: ImageData, k?: number): Promise<{ className: string; probability: number }[]> }> | null = null;
function loadHentai() {
  hentai ??= (async () => {
    const tf = await import("@tensorflow/tfjs");
    await tf.ready();
    const { load } = await import("nsfwjs/core");
    const { MobileNetV2MidModel } = await import("nsfwjs/models/mobilenet_v2_mid");
    return (await load("MobileNetV2Mid", { modelDefinitions: [MobileNetV2MidModel] })) as never;
  })();
  return hentai;
}

/** 0–1: how sure the check is that this frame should be hidden at `level`. */
export async function explicitScore(img: ImageData, level: CensorLevel, anime: boolean): Promise<number> {
  if (level === "off") return 0;
  const { ort, session } = await loadDetector();
  const classes = level === "strict" ? [...EXPOSED, ...COVERED] : EXPOSED;
  let best = 0;
  for (const chw of crops(img)) {
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", chw, [1, 3, SIZE, SIZE]) });
    const data = out[session.outputNames[0]].data;
    for (const c of classes) {
      const row = (4 + c) * ANCHORS;
      for (let i = 0; i < ANCHORS; i++) if (data[row + i] > best) best = data[row + i];
    }
  }
  if (anime) {
    try {
      const p = Object.fromEntries((await (await loadHentai()).classify(img, 5)).map((x) => [x.className, x.probability]));
      // Drawn explicit content: only a confident "Hentai" counts (dark scenes fool lower values).
      if ((p.Hentai ?? 0) >= 0.85) best = Math.max(best, p.Hentai);
    } catch {
      /* the drawn-content check is optional */
    }
  }
  return best;
}

/** Hover preview: whether a single frame should be hidden. */
export async function isExplicit(img: ImageData, level: CensorLevel, anime = false): Promise<boolean> {
  return (await explicitScore(img, level, anime)) >= 0.5;
}

export { frameOf } from "./frames";
