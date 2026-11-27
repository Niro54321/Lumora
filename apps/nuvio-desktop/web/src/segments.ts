// Parts of an episode: opening, ending, recap, preview — for the "Skip intro" button and the
// coloured marks on the timeline. Two sources, best first:
// 1. AniSkip (api.aniskip.com, free, community-made opening/ending times per anime episode),
//    asked with the episode's MyAnimeList id (Kitsu ids are mapped through Kitsu; "mal:" ids as
//    is; season 1 of an IMDb-id anime by its title).
// 2. The file's own chapters ("Opening", "OP", "Ending", "ED", "Recap", "Preview"…).

import { malIdOf } from "./extras";

export type SegmentKind = "op" | "ed" | "recap" | "preview";
export interface Segment {
  kind: SegmentKind;
  start: number;
  end: number;
  source: "aniskip" | "chapters";
}

const KIND_OF_CHAPTER: [RegExp, SegmentKind][] = [
  [/\b(op|opening|intro)\b|オープニング/i, "op"],
  [/\b(ed|ending|outro|credits|end credits|エンディング)\b/i, "ed"],
  [/\b(recap|previously|résumé|resumen)\b/i, "recap"],
  [/\b(preview|next episode|next time|予告)\b/i, "preview"],
];

export function fromChapters(chapters: { title: string; time: number }[] | undefined, duration: number): Segment[] {
  if (!chapters?.length || duration <= 0) return [];
  const out: Segment[] = [];
  chapters.forEach((c, i) => {
    const kind = KIND_OF_CHAPTER.find(([re]) => re.test(c.title.trim()))?.[1];
    if (!kind) return;
    const end = chapters[i + 1]?.time ?? duration;
    if (end - c.time >= 10 && end - c.time <= 240) out.push({ kind, start: c.time, end, source: "chapters" });
  });
  return out;
}

const memo = new Map<string, Promise<Segment[]>>();

/** `videoId`: "kitsu:ID:EP", "mal:ID:EP" or "tt…:SEASON:EP". */
export function fromAniSkip(videoId: string, name: string, duration: number): Promise<Segment[]> {
  const parts = videoId.split(":");
  let baseId: string;
  let episode: number;
  if (parts[0] === "kitsu" || parts[0] === "mal") {
    baseId = `${parts[0]}:${parts[1]}`;
    episode = Number(parts[2] ?? 1);
  } else if (parts[0].startsWith("tt") && Number(parts[1]) === 1) {
    baseId = parts[0];
    episode = Number(parts[2] ?? 1);
  } else {
    return Promise.resolve([]);
  }
  if (!episode || duration <= 0) return Promise.resolve([]);
  const key = `${baseId}:${episode}`;
  let p = memo.get(key);
  if (p) return p;
  p = (async () => {
    try {
      const mal = await malIdOf(baseId, name);
      if (!mal) return [];
      const types = ["op", "ed", "mixed-op", "mixed-ed", "recap"].map((x) => `types[]=${x}`).join("&");
      const r = await fetch(`https://api.aniskip.com/v2/skip-times/${mal}/${episode}?${types}&episodeLength=${Math.round(duration)}`);
      if (!r.ok) return [];
      const data = await r.json();
      return (data?.results ?? [])
        .map((x: { skipType: string; interval: { startTime: number; endTime: number } }) => ({
          kind: (x.skipType.endsWith("op") ? "op" : x.skipType.endsWith("ed") ? "ed" : "recap") as SegmentKind,
          start: x.interval.startTime,
          end: x.interval.endTime,
          source: "aniskip" as const,
        }))
        .filter((s: Segment) => s.end > s.start);
    } catch {
      return [];
    }
  })();
  memo.set(key, p);
  return p;
}
