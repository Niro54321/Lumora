// Source quality from what the add-on tells about a stream (name, title, description, file name,
// file size). Used to rank sources best-first, to show honest badges and to warn about "4K" that
// is really an upscale or a starved encode.
//
// "Native" means: not marked as an upscale, and when the size and runtime are known, a bitrate that
// a real master of that resolution has (4K ≥ 13 Mb/s, 1080p ≥ 4 Mb/s). After playback starts the
// player checks the decoded picture size too (`verifyDecoded`).

import type { StreamEntry } from "./types";

export type Resolution = 2160 | 1440 | 1080 | 720 | 480 | 0;

export interface Quality {
  resolution: Resolution;
  hdr: "DV" | "HDR10+" | "HDR" | null;
  codec: "AV1" | "HEVC" | "H.264" | null;
  source: "REMUX" | "BluRay" | "WEB-DL" | "WEBRip" | "HDTV" | "CAM" | null;
  sizeBytes: number | null;
  /** Average video bitrate in Mb/s, when both size and runtime are known. */
  mbps: number | null;
  upscaled: boolean;
  /** The resolution is real (see the file comment). */
  native: boolean;
  /** Labelled 4K/1080p but the numbers say otherwise. */
  suspicious: boolean;
  /** Torrent seeders as the add-on reports them (Torrentio "👤 18"), when known. */
  seeders: number | null;
  score: number;
}

const MIN_MBPS: Partial<Record<Resolution, number>> = { 2160: 13, 1440: 7, 1080: 4, 720: 2 };

function text(s: StreamEntry): string {
  return [s.name, s.title, s.description, s.filename].filter(Boolean).join(" \n ");
}

function resolutionOf(t: string): Resolution {
  if (/\b(2160p?|4k|uhd)\b/i.test(t)) return 2160;
  if (/\b(1440p|2k|qhd)\b/i.test(t)) return 1440;
  if (/\b(1080p|1080i|fhd|full ?hd)\b/i.test(t)) return 1080;
  if (/\b(720p|hd)\b/i.test(t)) return 720;
  if (/\b(480p|576p|sd|dvdrip)\b/i.test(t)) return 480;
  return 0;
}

function sizeOf(s: StreamEntry, t: string): number | null {
  if (s.videoSize && s.videoSize > 0) return s.videoSize;
  const m = /(\d+(?:[.,]\d+)?)\s*(TB|GB|MB|GiB|MiB)\b/i.exec(t);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  const unit = m[2].toUpperCase();
  const mult = unit.startsWith("T") ? 1024 ** 4 : unit.startsWith("G") ? 1024 ** 3 : 1024 ** 2;
  return Math.round(n * mult);
}

/** "2h 10min", "130 min", "1:52:00" → minutes. */
export function runtimeMinutes(runtime: string | null | undefined): number | null {
  if (!runtime) return null;
  const hm = /(\d+)\s*h(?:ours?)?\s*(\d+)?/i.exec(runtime);
  if (hm) return Number(hm[1]) * 60 + Number(hm[2] ?? 0);
  const clock = /(\d+):(\d{2})(?::\d{2})?/.exec(runtime);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const min = /(\d+)\s*m/i.exec(runtime) ?? /^(\d+)$/.exec(runtime.trim());
  return min ? Number(min[1]) : null;
}

export function qualityOf(s: StreamEntry, minutes: number | null): Quality {
  const t = text(s);
  const resolution = resolutionOf(t);
  const hdr = /\b(dolby ?vision|dovi|\bdv\b)/i.test(t) ? "DV" : /hdr10\+|hdr10plus/i.test(t) ? "HDR10+" : /\bhdr(10)?\b/i.test(t) ? "HDR" : null;
  const codec = /\bav1\b/i.test(t) ? "AV1" : /\b(hevc|x265|h\.?265)\b/i.test(t) ? "HEVC" : /\b(x264|h\.?264|avc)\b/i.test(t) ? "H.264" : null;
  const source = /\bremux\b/i.test(t)
    ? "REMUX"
    : /\b(blu-?ray|bdrip|brrip|bdremux)\b/i.test(t)
      ? "BluRay"
      : /\bweb-?dl\b/i.test(t)
        ? "WEB-DL"
        : /\bweb-?rip\b|\bweb\b/i.test(t)
          ? "WEBRip"
          : /\bhdtv\b/i.test(t)
            ? "HDTV"
            : /\b(cam|hdcam|ts|telesync|tc|telecine|hdts)\b/i.test(t)
              ? "CAM"
              : null;
  const upscaled = /upscal|ai[ ._-]?(enhanc|upscal|4k)|\bregrade\b|\bfake\b|\bsdr2hdr\b/i.test(t);
  const sizeBytes = sizeOf(s, t);
  const mbps = sizeBytes && minutes && minutes > 5 ? (sizeBytes * 8) / (minutes * 60) / 1_000_000 : null;
  const floor = MIN_MBPS[resolution];
  const starved = floor !== undefined && mbps !== null && mbps < floor;
  const native = resolution >= 1080 && !upscaled && !starved && source !== "CAM";
  const suspicious = resolution >= 1080 && (upscaled || starved);

  let score = resolution * 10;
  if (native) score += 4000;
  if (suspicious) score -= resolution >= 2160 ? 9000 : 4000;
  if (mbps !== null) score += Math.min(mbps, 120) * 40;
  const SOURCE_BONUS: Record<string, number> = { REMUX: 1500, BluRay: 1100, "WEB-DL": 800, WEBRip: 400, HDTV: 100, CAM: -30000 };
  score += source ? SOURCE_BONUS[source] : 0;
  if (hdr === "DV") score += 600;
  else if (hdr) score += 500;
  if (s.kind !== "direct" && s.kind !== "torrent") score -= 100000;
  // A torrent is only as fast as the people sharing it: few seeders = endless loading, whatever
  // the quality. Direct (HTTP / debrid) sources stream at the connection's speed.
  const seedMatch = /(?:👤|🌱|seed(?:er)?s?\s*[:=]?)\s*(\d+)/iu.exec(t);
  const seeders = seedMatch ? Number(seedMatch[1]) : null;
  if (s.kind === "direct") score += 3000;
  if (s.kind === "torrent") {
    if (seeders === null) score -= 1500;
    else if (seeders < 3) score -= 30000;
    else if (seeders < 8) score -= 12000;
    else if (seeders < 20) score -= 4000;
    else score += Math.min(Math.log2(seeders) * 500, 4000);
    // A heavy file (high bitrate) needs a well-seeded swarm to play without stalls.
    if (mbps !== null && mbps > 35 && (seeders ?? 0) < 40) score -= 6000;
  }
  return { resolution, hdr, codec, source, sizeBytes, mbps, upscaled, native, suspicious, seeders, score };
}

/** Sources sorted best first (stable for equal scores). */
export function rankStreams<T extends StreamEntry>(streams: T[], minutes: number | null): { stream: T; q: Quality }[] {
  return streams
    .map((stream, i) => ({ stream, q: qualityOf(stream, minutes), i }))
    .sort((a, b) => b.q.score - a.q.score || a.i - b.i)
    .map(({ stream, q }) => ({ stream, q }));
}

export function resolutionLabel(r: Resolution): string {
  return r === 2160 ? "4K" : r === 1440 ? "2K" : r === 1080 ? "FHD" : r === 720 ? "HD" : r === 480 ? "SD" : "";
}

export function sizeLabel(bytes: number): string {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

/** Resolution class of the decoded picture (what mpv really shows). */
export function decodedClass(width: number, height: number): Resolution {
  const w = Math.max(width, (height * 16) / 9);
  if (w >= 3500) return 2160;
  if (w >= 2400) return 1440;
  if (w >= 1800) return 1080;
  if (w >= 1200) return 720;
  return w > 0 ? 480 : 0;
}
