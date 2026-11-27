// Development only (`npm run dev` in a normal browser): a fake Tauri runtime with sample data, so
// the interface can be designed and checked without the desktop shell. Never part of a build that
// runs inside Tauri (main.tsx loads it only when `window.__TAURI__` is missing in dev mode).

const art = (title: string, hue: number, w = 300, h = 450) =>
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,45%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},60%,12%)"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><text x="50%" y="88%" text-anchor="middle" font-family="sans-serif" font-size="${w / 11}" font-weight="700" fill="white">${title}</text></svg>`,
  );

const meta = (id: string, name: string, type: string, hue: number) => ({
  id, contentType: type, name, poster: art(name, hue), banner: art(name, hue, 1600, 900), logo: null, posterShape: "Poster",
  description: "A sample description long enough to show how the hero text wraps across two or three lines in the layout.",
  releaseInfo: "2025", imdbRating: "8.4", genres: ["Drama", "Sci-Fi", "Adventure"], landscapePoster: art(name, hue, 1600, 900), runtime: "2h 10min",
});

const movies = ["Northbound", "Glass Harbor", "The Quiet Orbit", "Ember Line", "Paper Moons", "Low Tide", "Signal", "Wildcard", "Atlas Room", "Dune Road", "Neon Saints", "Cold Open"];
const anime = ["Sky Ronin", "Petal Guard", "Mecha Bloom", "Spirit Lantern", "Tidal Blade", "Star Academy", "Ghost Ramen", "Moon Foxes", "Iron Sakura", "Cloud Atlasia"];

const profiles = {
  active: 1, locked: false, max: 6, colors: ["#E5413C", "#FF7A2F", "#2F9E6B", "#3B82F6", "#A855F7", "#EAB308"],
  profiles: [
    { index: 1, name: "Nader", avatarId: null, avatarColorHex: "#E5413C", usesPrimaryAddons: false, pinEnabled: false },
    { index: 2, name: "Anime", avatarId: null, avatarColorHex: "#FF7A2F", usesPrimaryAddons: true, pinEnabled: false },
  ],
};

const rows = [
  { key: "cinemeta/movie/top", title: "Popular - Movie", addonName: "Cinemeta", contentType: "movie", catalogId: "top", supportsPagination: false },
  { key: "cinemeta/series/top", title: "Popular - Series", addonName: "Cinemeta", contentType: "series", catalogId: "top", supportsPagination: false },
  { key: "cinemeta/movie/imdbRating", title: "Featured - Movie", addonName: "Cinemeta", contentType: "movie", catalogId: "imdbRating", supportsPagination: false },
  { key: "kitsu/anime/trending", title: "Kitsu Trending", addonName: "Anime Kitsu", contentType: "anime", catalogId: "kitsu-anime-trending", supportsPagination: false },
  { key: "kitsu/anime/airing", title: "Kitsu Top Airing", addonName: "Anime Kitsu", contentType: "anime", catalogId: "kitsu-anime-airing", supportsPagination: false },
];

const s = (name: string, description: string, gb: number) => ({ key: name + description, name, description, kind: "torrent", headerNames: [], notWebReady: false, title: null, filename: null, videoSize: Math.round(gb * 1024 ** 3) });

const listeners: Record<string, ((e: { payload: unknown }) => void)[]> = {};
const emit = (name: string, payload: unknown) => (listeners[name] ?? []).forEach((f) => f({ payload }));
const snap = { session: 1, loaded: true, ended: false, paused: false, buffering: false, timePos: 300, duration: 2700, cacheSeconds: 60, volume: 100, mute: false, speed: 1,
  subDelayMs: 0, audioDelayMs: 0, subVisible: true, hwdecCurrent: "d3d11va", videoCodec: "hevc", width: 1920, height: 1080, fps: 23.976, droppedFrames: 0,
  decoderDroppedFrames: 0, aid: "1", sid: null, tracks: [], pictureInPicture: false, error: null };
export const mockCommands: unknown[] = [];
setInterval(() => { if (!snap.paused) snap.timePos += snap.speed; emit("player-state", { ...snap }); }, 1000);

const handlers: Record<string, (a: Record<string, unknown>) => unknown> = {
  stream_play: () => { setTimeout(() => emit("player-state", { ...snap }), 100); return { session: 1, libmpvApi: "mock" }; },
  player_command: (a) => {
    const c = a.command as Record<string, unknown>;
    mockCommands.push(c);
    if (c.type === "togglePause") snap.paused = !snap.paused;
    if (c.type === "setPaused") snap.paused = !!c.paused;
    if (c.type === "setSpeed") snap.speed = Number(c.speed);
    if (c.type === "seek") snap.timePos = c.relative ? snap.timePos + Number(c.seconds) : Number(c.seconds);
    emit("player-state", { ...snap });
    return null;
  },
  player_snapshot: () => ({ ...snap }),
  player_video_rect: () => null,
  player_close: () => null,
  torrent_prepare: () => ({ ready: true }),

  app_mode: () => "app",
  window_ready: () => null,
  app_bootstrap: () => ({ activeProfile: 1, profiles: profiles.profiles, addonsEnabled: 7, addonsFailed: 1, migration: null }),
  profiles_list: () => profiles,
  profile_switch: (a) => ({ ...profiles, active: a.index }),
  home_rows: () => ({ heroEnabled: true, rows }),
  catalog_page: (a) => {
    const key = String(a.key);
    const list = key.startsWith("kitsu") ? anime : movies;
    const type = key.startsWith("kitsu") ? "anime" : key.includes("series") ? "series" : "movie";
    const shift = key.length % 5;
    return { items: list.map((_n, i) => meta(`${key}-${i}`, list[(i + shift) % list.length], type, (i * 37 + shift * 50) % 360)), rawItemCount: list.length, nextSkip: null };
  },
  library_continue_watching: () => [],
  library_favorite_keys: () => [],
  library_title_progress: () => ({ entries: [], resume: null }),
  account_status: () => ({ configured: false, signedIn: false, email: null, state: "notConfigured", pending: 0, lastSyncEpochMs: 0, lastError: null, lastReport: null, linkQuestion: null }),
  avatars_catalog: () => [],
  update_status: () => ({ configured: false, repository: null, currentVersion: "0.2.0", available: null, lastCheck: null, checking: false, installing: null, error: null }),
  meta_details: (a) => ({
    meta: { ...meta(String(a.id), "Northbound", "movie", 12), background: art("Northbound", 12, 1600, 900), director: ["A. Director"], cast: [], writer: [], country: "US", language: "en", awards: null, website: null, status: null, ageRating: "PG-13", videos: [], defaultVideoId: null },
    seasons: [], addonName: "Cinemeta", trailer: null,
  }),
  title_streams: () => [
    { addonName: "Torrentio", error: null, streams: [
      s("Torrentio\n1080p", "Northbound.2025.1080p.WEBRip.x264\n👤 120 💾 1.6 GB", 1.6),
      s("Torrentio\n4k", "Northbound.2025.2160p.AI.Upscale.x265\n👤 40 💾 4.1 GB", 4.1),
      s("Torrentio\n4k DV | HDR", "Northbound.2025.2160p.UHD.BluRay.REMUX.DV.HDR.HEVC\n👤 18 💾 58.2 GB", 58.2),
      s("Torrentio\n1080p", "Northbound.2025.1080p.BluRay.x264\n👤 75 💾 14.5 GB", 14.5),
    ] },
  ],
};

export function installDevMock() {
  (window as unknown as { __TAURI__: unknown }).__TAURI__ = {
    core: {
      invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
        await new Promise((r) => setTimeout(r, 60));
        const h = handlers[cmd];
        if (!h) throw `mock: ${cmd} not available`;
        return h(args);
      },
    },
    event: { listen: async (name: string, f: (e: { payload: unknown }) => void) => { (listeners[name] ??= []).push(f); return () => {}; } },
  };
  (window as unknown as { mockCommands: unknown[] }).mockCommands = mockCommands;
}
