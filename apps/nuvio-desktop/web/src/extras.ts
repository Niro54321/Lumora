// Extra facts for a title from free public sources (no keys), asked only for the hero and the
// details page and cached on this computer for a week:
// - MyAnimeList score, studios and producers through Jikan (api.jikan.moe). Kitsu ids are mapped
//   to MAL with Kitsu's own mapping (kitsu.io); "mal:" ids are used as is; other anime are found
//   by title.
// - TV network / streaming service of a series through TVmaze (lookup by IMDb id).

export interface Extras {
  malScore: number | null;
  malUrl: string | null;
  studios: string[];
  producers: string[];
  network: string | null;
}

const EMPTY: Extras = { malScore: null, malUrl: null, studios: [], producers: [], network: null };
const WEEK = 7 * 24 * 3600 * 1000;
const memory = new Map<string, Promise<Extras>>();

function cached(key: string): Extras | null {
  try {
    const raw = localStorage.getItem(`lumora.x.${key}`);
    if (!raw) return null;
    const { at, v } = JSON.parse(raw) as { at: number; v: Extras };
    return Date.now() - at < WEEK ? v : null;
  } catch {
    return null;
  }
}

function store(key: string, v: Extras) {
  try {
    localStorage.setItem(`lumora.x.${key}`, JSON.stringify({ at: Date.now(), v }));
  } catch {
    /* full or unavailable */
  }
}

async function json(url: string): Promise<any> {
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

// Jikan allows ~3 requests per second: requests are queued.
let chain: Promise<unknown> = Promise.resolve();
function jikan(path: string): Promise<any> {
  const next = chain.then(() => new Promise((r) => setTimeout(r, 380))).then(() => json(`https://api.jikan.moe/v4${path}`));
  chain = next.catch(() => {});
  return next;
}

export async function malIdOf(id: string, name: string): Promise<number | null> {
  if (id.startsWith("mal:")) return Number(id.split(":")[1]) || null;
  if (id.startsWith("kitsu:")) {
    const kitsu = id.split(":")[1];
    const m = await json(`https://kitsu.app/api/edge/anime/${encodeURIComponent(kitsu)}/mappings?filter%5BexternalSite%5D=myanimelist%2Fanime`);
    const ext = m?.data?.[0]?.attributes?.externalId;
    return ext ? Number(ext) : null;
  }
  const s = await jikan(`/anime?q=${encodeURIComponent(name)}&limit=1&order_by=members&sort=desc`);
  return s?.data?.[0]?.mal_id ?? null;
}

/** Facts for a title. `anime`: the title is anime (anime profile, anime type or genre). */
export function extrasFor(item: { id: string; contentType: string; name: string; anime: boolean }): Promise<Extras> {
  const baseId = item.id.split(":").slice(0, item.id.startsWith("tt") ? 1 : 2).join(":");
  const key = `${item.contentType}:${baseId}`;
  const hit = cached(key);
  if (hit) return Promise.resolve(hit);
  let p = memory.get(key);
  if (p) return p;
  p = (async () => {
    const out: Extras = { ...EMPTY, studios: [], producers: [] };
    if (item.anime || baseId.startsWith("kitsu:") || baseId.startsWith("mal:")) {
      try {
        const malId = await malIdOf(baseId, item.name);
        if (malId) {
          const a = (await jikan(`/anime/${malId}`))?.data;
          out.malScore = typeof a?.score === "number" ? a.score : null;
          out.malUrl = a?.url ?? null;
          out.studios = (a?.studios ?? []).map((s: { name: string }) => s.name);
          out.producers = (a?.producers ?? []).slice(0, 3).map((s: { name: string }) => s.name);
        }
      } catch {
        /* source unavailable */
      }
    }
    if (item.contentType !== "movie" && baseId.startsWith("tt")) {
      try {
        const show = await json(`https://api.tvmaze.com/lookup/shows?imdb=${baseId}`);
        out.network = show?.network?.name ?? show?.webChannel?.name ?? null;
      } catch {
        /* not on TVmaze */
      }
    }
    store(key, out);
    return out;
  })();
  memory.set(key, p);
  return p;
}
