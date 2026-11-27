// Profile type, chosen when a profile is created: "anime" shows only anime catalogs with the
// anime look; "cinema" shows movies and series with the cinema look. Stored per computer and
// profile index; a profile without a choice is "cinema".

import type { HomeRow } from "./types";

export type ProfileMode = "anime" | "cinema";
const key = (index: number) => `lumora.mode.${index}`;

/** A profile without a saved choice whose name says "anime" starts in the anime look. */
const ANIME_NAME = /anime|animes|أنمي|انمي|انيمي/i;

export function profileMode(index: number | null | undefined, name?: string | null): ProfileMode {
  if (index == null) return "cinema";
  try {
    const saved = localStorage.getItem(key(index));
    if (saved === "anime" || saved === "cinema") return saved;
  } catch {
    /* storage unavailable */
  }
  return name && ANIME_NAME.test(name) ? "anime" : "cinema";
}

export function hasProfileMode(index: number): boolean {
  try {
    return localStorage.getItem(key(index)) !== null;
  } catch {
    return true;
  }
}

export function setProfileMode(index: number, mode: ProfileMode) {
  try {
    localStorage.setItem(key(index), mode);
  } catch {
    /* ignore */
  }
  applyMode(mode);
}

/** Colors and shapes of the whole interface follow the active profile's type. */
export function applyMode(mode: ProfileMode) {
  document.documentElement.dataset.mode = mode;
}

const ANIME = /anime|kitsu|anilist|myanimelist|\bmal\b|crunchy|animeworld|aniwave|hianime|zoro|gogo/i;

/** Anime catalog: anime type, or an anime source (Kitsu, AniList, MAL…) in its ids or names. */
export function isAnimeRow(row: HomeRow): boolean {
  if (row.contentType.toLowerCase() === "anime") return true;
  return ANIME.test(`${row.catalogId} ${row.title} ${row.addonName}`);
}

const TOP = /top|trend|popular|hot|week|semana|mais vistos|em alta/i;

/** Rows a profile of this type shows, with the weekly-top catalog first. */
export function rowsFor(mode: ProfileMode, rows: HomeRow[]): { top: HomeRow | null; rows: HomeRow[] } {
  const mine = rows.filter((r) => (mode === "anime" ? isAnimeRow(r) : !isAnimeRow(r)));
  const top = mine.find((r) => TOP.test(`${r.catalogId} ${r.title}`)) ?? null;
  return { top, rows: mine.filter((r) => r !== top) };
}

/** Public anime catalog add-on offered when an anime profile has no anime catalogs yet. */
export const ANIME_ADDON = "https://anime-kitsu.strem.fun/manifest.json";
