// Frame preview over the timeline: follows the mouse, shows the time and the video frame at that
// time (decoded by the preview core in Rust, 320 px wide). Only one request is in flight; when it
// returns, the latest hovered second is requested next, so moving fast never queues work.

import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { formatTime } from "./PlayerControls";
import { censorLevel, isExplicit } from "../nsfwGuard";
import { frameOf, getFrame, nearestFrame, putFrame } from "../frames";

interface Props {
  /** Hovered fraction of the timeline (0–1), or null when the mouse is outside. */
  fraction: number | null;
  duration: number;
  /** Frames for this session only; a new session clears the cache. */
  session: number;
}

const cache = new Map<string, ImageData>();

export function SeekPreview({ fraction, duration, session }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const busy = useRef(false);
  const wanted = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(false);
  const second = fraction === null ? null : Math.round(fraction * duration);

  useEffect(() => {
    cache.clear();
  }, [session]);

  useEffect(() => {
    wanted.current = second;
    if (second === null) return;
    const draw = (img: ImageData) => {
      const c = canvas.current;
      if (!c) return;
      c.width = img.width;
      c.height = img.height;
      c.getContext("2d")?.putImageData(img, 0, 0);
      setReady(true);
      const level = censorLevel();
      setHidden(level !== "off");
      if (level !== "off") void isExplicit(img, level, document.documentElement.dataset.mode === "anime").then(setHidden, () => setHidden(false));
    };
    // Frames are cached at 2-second steps, so sliding back and forth reuses them.
    const slot = (s: number) => `${session}:${Math.round(s / 2)}`;
    const hit = cache.get(slot(second)) ?? getFrame(second);
    if (hit) {
      draw(hit);
      return;
    }
    // Something at once: the closest frame already decoded (prefetch every 15 s).
    const near = nearestFrame(second, 90);
    if (near) draw(near.img);
    if (!near) setReady(false);
    const pump = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        while (wanted.current !== null) {
          const target = wanted.current;
          const key = slot(target);
          let img = cache.get(key);
          if (!img) {
            // The quick 320 px core first; if it cannot read this part (still downloading), the
            // background core; if both fail, wait a moment and try again — the card never goes away.
            let buf: ArrayBuffer | null = null;
            for (let attempt = 0; attempt < 3 && !buf; attempt++) {
              buf = await api.playerThumbnail(target).catch(() => api.playerThumbnail(target, true)).catch(() => null);
              if (!buf) {
                await new Promise((r) => setTimeout(r, 700));
                if (wanted.current === null || slot(wanted.current) !== key) break;
              }
            }
            if (!buf) {
              if (wanted.current !== null && slot(wanted.current) === key) break;
              continue;
            }
            img = frameOf(buf);
            putFrame(target, img);
            if (cache.size > 240) cache.delete(cache.keys().next().value as string);
            cache.set(key, img);
          }
          if (wanted.current !== null && slot(wanted.current) === key) {
            draw(img);
            break;
          }
        }
      } catch {
        /* keep the nearest frame on screen */
      } finally {
        busy.current = false;
      }
    };
    void pump();
  }, [second, session]);

  if (fraction === null || duration <= 0) return null;
  // Keep the card inside the timeline: 112 px is half of its width.
  const left = `clamp(112px, ${(fraction * 100).toFixed(3)}%, calc(100% - 112px))`;
  return (
    <>
      <div className="timeline-hover" style={{ left: `${(fraction * 100).toFixed(3)}%` }} />
      <div className="seek-preview" style={{ left }}>
        <div className={`seek-preview-frame ${ready ? "" : "loading"}`}>
          <canvas ref={canvas} style={hidden ? { filter: "blur(14px) brightness(.6)" } : undefined} />
        </div>
        <span className="seek-preview-time">{formatTime(second ?? 0)}</span>
      </div>
    </>
  );
}
