// Whole-window player: the video uses the full client area (rect `null`); the chrome fades out
// after 3 s without mouse movement (never while a panel is open).
//
// Keyboard: Space/K play-pause, ←/→ J/L 10 s, ↑/↓ volume, M mute, F full screen, Esc back,
// 0–9 jump to 0–90 %, [ / ] speed, , / . frame step (paused), S screenshot, I video info,
// C subtitles panel, N next episode, ? shortcuts.
//
// Lumora:
// - Subtitles of the subtitle add-ons are fetched when playback starts. If the file has no
//   subtitle in the interface language and an add-on has one, it is added and selected.
// - If no subtitle in that language exists anywhere and AI subtitles are set up (own API key,
//   "automatic" on), they start by themselves: translating the best other subtitle, or listening.
// - Series: episodes panel, next-episode button and a Netflix-style "next episode" card with a
//   countdown at the end.
// - The real picture size is checked against the source's label once per session.

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { api, errorText } from "../api";
import { usePlayer } from "./PlayerContext";
import { P2pStats } from "./P2pStats";
import { PlayerControls } from "./PlayerControls";
import { AudioPanel, EpisodesPanel, SettingsPanel, SubtitlesPanel, addonTrackTitle, type PanelName } from "./Panels";
import { t } from "../i18n";
import { BackIcon, CameraIcon, CheckIcon, InfoIcon, NextIcon, SparkAiIcon } from "../components/Icons";
import { decodedClass, resolutionLabel } from "../quality";
import { langNameEnglish, normLang, sameLang, subtitleLang } from "../langcodes";
import { listen } from "../tauri";
import type { AddonSubtitle, AiRun, AiStatus, MetaVideo, ResizeMode } from "../types";
import { fromAniSkip, fromChapters, type Segment } from "../segments";
import { censorLevel, explicitScore, setCensorLevel, type CensorLevel } from "../nsfwGuard";
import { frameOf, hasFrameNear, putFrame, useSession as useFrameSession } from "../frames";

const AUTO_SKIP_KEY = "lumora.autoSkip";
const readAutoSkip = () => {
  try {
    return localStorage.getItem(AUTO_SKIP_KEY) === "1";
  } catch {
    return false;
  }
};

const targetLang = () => subtitleLang();

const SPEEDS = [0.5, 0.75, 1, 1.1, 1.25, 1.5, 1.75, 2];
const NEXT_COUNTDOWN = 10;

type ToastIcon = "camera" | "check" | "info" | "ai";

export function FullPlayer() {
  const player = usePlayer();
  const { session, snapshot } = player;
  const [visible, setVisible] = useState(true);
  const [pip, setPip] = useState(false);
  const [info, setInfo] = useState(false);
  const [help, setHelp] = useState(false);
  const [panel, setPanel] = useState<PanelName | null>(null);
  const [mode, setMode] = useState<ResizeMode>("fit");
  const [toast, setToast] = useState<{ text: string; icon?: ToastIcon } | null>(null);
  const [addonSubs, setAddonSubs] = useState<AddonSubtitle[] | null>(null);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [aiRun, setAiRun] = useState<AiRun | null>(null);
  const [switching, setSwitching] = useState<string | null>(null);
  const [nextDismissed, setNextDismissed] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const hideTimer = useRef(0);
  const toastTimer = useRef(0);
  const checked = useRef<number>(-1);
  const autoSubs = useRef<number>(-1);
  const live = session?.live === true;
  const sessionId = snapshot?.session ?? 0;
  const [segments, setSegments] = useState<Segment[]>([]);
  const [autoSkip, setAutoSkip] = useState(readAutoSkip);
  const skipped = useRef(new Set<string>());

  useEffect(() => {
    void api.playerRect(null);
  }, []);

  const say = useCallback((text: string, icon?: ToastIcon, ms = 2400) => {
    setToast({ text, icon });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  // ---------- subtitles from add-ons + AI ----------
  const media = session?.media;
  useEffect(() => {
    setAddonSubs(null);
    setNextDismissed(false);
    setCountdown(null);
    if (!media) return;
    let live = true;
    api.titleSubtitles(media.contentType, media.videoId).then((list) => live && setAddonSubs(list), () => live && setAddonSubs([]));
    return () => {
      live = false;
    };
  }, [media?.contentType, media?.videoId]);

  useEffect(() => {
    api.aiStatus().then((s) => { setAi(s); setAiRun(s.run.active ? s.run : null); }, () => {});
    return listen<AiRun>("ai-status", (r) => setAiRun(r));
  }, []);

  const startAi = useCallback(
    async (kind: "translate" | "listen" | "full", source: AddonSubtitle | null) => {
      try {
        const s = await api.aiStart(kind, source?.key ?? null, targetLang(), langNameEnglish(targetLang()));
        setAi(s);
        setAiRun(s.run);
        say(kind === "translate" ? t("Tradução com IA iniciada") : kind === "full" ? t("Traduzindo o episódio inteiro — alguns minutos") : t("A IA está ouvindo e traduzindo"), "ai");
      } catch (e) {
        const text = errorText(e);
        say(text.includes("AI_NO_") ? t("Adicione uma chave de API em Configurações → Tradução com IA.") : text, "info", 4000);
      }
    },
    [say],
  );

  // Once per session, after tracks and add-on subtitles are known: pick a subtitle in the
  // interface language, else start AI subtitles when allowed.
  useEffect(() => {
    if (!snapshot?.loaded || addonSubs === null || autoSubs.current === sessionId || !ai) return;
    autoSubs.current = sessionId;
    const subs = snapshot.tracks.filter((x) => x.kind === "sub");
    const audio = snapshot.tracks.find((x) => x.kind === "audio" && x.selected);
    // Audio already in the interface language (a dub): no subtitles needed.
    if (audio && sameLang(normLang(audio.lang), targetLang())) return;
    const embedded = subs.find((x) => sameLang(normLang(x.lang), targetLang()));
    if (embedded) {
      if (!embedded.selected) void api.playerCommand({ type: "setSubtitleTrack", id: String(embedded.id) });
      return;
    }
    const fromAddon = addonSubs.find((x) => sameLang(normLang(x.lang), targetLang()));
    if (fromAddon) {
      void api.playerAddSubtitle(fromAddon.key).then(() => say(`${t("Legenda")}: ${addonTrackTitle(fromAddon)}`, "check"));
      return;
    }
    if (!ai.autoFallback) return;
    const other = addonSubs.filter((x) => !sameLang(normLang(x.lang), targetLang())).sort((a, b) => Number(normLang(b.lang) === "en") - Number(normLang(a.lang) === "en"))[0];
    if (other && ai.translateWith) void startAi("translate", other);
    else if (ai.listenWith) void startAi("listen", null);
  }, [snapshot?.loaded, snapshot?.tracks, addonSubs, ai, sessionId, startAi, say]);

  // ---------- background frames: content check + preview prefetch ----------
  // One worker on the background preview core (640 px):
  // 1. with "hide sexual content" on: a frame every 2 s up to 60 s ahead of the playhead is
  //    checked (NudeNet on this computer);
  // 2. otherwise / when that is done: preview frames every 15 s over the whole video, nearest to
  //    the playhead first, so hovering the timeline shows a frame at once.
  const [censor, setCensor] = useState<CensorLevel>(censorLevel);
  const scores = useRef(new Map<number, number>());
  const posRef = useRef(0);
  posRef.current = snapshot?.timePos ?? 0;
  const durRef = useRef(0);
  durRef.current = snapshot?.duration ?? 0;
  const [blurred, setBlurred] = useState(false);
  const animeTitle = !!media && (/^(kitsu|mal):/.test(media.videoId) || media.contentType === "anime" || document.documentElement.dataset.mode === "anime");
  useEffect(() => {
    scores.current.clear();
    useFrameSession(sessionId);
  }, [sessionId]);
  useEffect(() => {
    if (live || !snapshot?.loaded) return;
    let stop = false;
    void (async () => {
      await new Promise((r) => setTimeout(r, 1500));
      while (!stop) {
        const pos = posRef.current;
        const dur = durRef.current;
        let target: number | null = null;
        let check = false;
        if (censor !== "off") {
          for (let t0 = Math.max(0, Math.floor(pos / 2) * 2); t0 <= pos + 60 && (dur <= 0 || t0 < dur); t0 += 2) {
            if (!scores.current.has(t0)) {
              target = t0;
              check = true;
              break;
            }
          }
        }
        if (target === null && dur > 0) {
          for (let k = 0; k <= dur / 15 && target === null; k++) {
            for (const t0 of [Math.floor(pos / 15) * 15 + k * 15, Math.floor(pos / 15) * 15 - k * 15]) {
              if (t0 >= 0 && t0 < dur && !hasFrameNear(t0, 6)) {
                target = t0;
                break;
              }
            }
          }
        }
        if (target === null) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        try {
          const img = frameOf(await api.playerThumbnail(target, true));
          putFrame(target, img);
          if (check) scores.current.set(target, await explicitScore(img, censor, animeTitle));
        } catch {
          if (check) scores.current.set(target, 0);
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    })();
    return () => {
      stop = true;
    };
  }, [censor, live, sessionId, snapshot?.loaded, animeTitle]);
  // Blur from 2.5 s before to 4 s after a frame that is surely explicit (≥ 0.5), or where two
  // neighbouring frames are both likely (≥ 0.3): one doubtful frame alone never blurs.
  useEffect(() => {
    if (censor === "off") {
      if (blurred) {
        setBlurred(false);
        void api.playerCommand({ type: "setCensor", on: false });
      }
      return;
    }
    const id = window.setInterval(() => {
      const pos = posRef.current;
      const sc = scores.current;
      let hit = false;
      for (const [t0, v] of sc) {
        if (pos < t0 - 2.5 || pos > t0 + 4) continue;
        if (v >= 0.5 || (v >= 0.3 && ((sc.get(t0 - 2) ?? 0) >= 0.3 || (sc.get(t0 + 2) ?? 0) >= 0.3))) hit = true;
      }
      setBlurred((was) => {
        if (was !== hit) void api.playerCommand({ type: "setCensor", on: hit });
        return hit;
      });
    }, 300);
    return () => window.clearInterval(id);
  }, [censor, blurred]);
  const changeCensor = (v: CensorLevel) => {
    setCensorLevel(v);
    setCensor(v);
    scores.current.clear();
  };

  // ---------- skip intro / ending ----------
  const duration = snapshot?.duration ?? 0;
  const chapterCount = snapshot?.chapters?.length ?? 0;
  useEffect(() => {
    setSegments([]);
    skipped.current.clear();
  }, [media?.videoId]);
  useEffect(() => {
    if (!media || duration <= 0) return;
    const fromFile = fromChapters(snapshot?.chapters, duration);
    const anime = /^(kitsu|mal):/.test(media.videoId) || document.documentElement.dataset.mode === "anime" || media.contentType === "anime";
    if (!anime) {
      setSegments(fromFile);
      return;
    }
    let alive = true;
    fromAniSkip(media.videoId, session?.title ?? "", duration).then((list) => alive && setSegments(list.length ? list : fromFile));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media?.videoId, Math.round(duration / 30), chapterCount]);
  const pos = snapshot?.timePos ?? 0;
  const currentSeg = segments.find((s) => s.kind !== "preview" && pos >= s.start && pos < s.end - 1.5) ?? null;
  const skipTo = useCallback((s: Segment) => {
    skipped.current.add(`${s.kind}:${s.start}`);
    void api.playerCommand({ type: "seek", seconds: s.end, relative: false });
  }, []);
  useEffect(() => {
    if (autoSkip && currentSeg && !skipped.current.has(`${currentSeg.kind}:${currentSeg.start}`) && (currentSeg.kind !== "ed" || !session?.episodes)) {
      skipTo(currentSeg);
      say(currentSeg.kind === "op" ? t("Abertura pulada") : currentSeg.kind === "ed" ? t("Encerramento pulado") : t("Resumo pulado"), "check");
    }
  }, [autoSkip, currentSeg, skipTo, say, session?.episodes]);
  const toggleAutoSkip = () => {
    const next = !autoSkip;
    setAutoSkip(next);
    try {
      localStorage.setItem(AUTO_SKIP_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  };

  // ---------- picture check ----------
  const decoded = snapshot ? decodedClass(snapshot.width, snapshot.height) : 0;
  useEffect(() => {
    if (!snapshot || !session?.expected || decoded === 0 || checked.current === snapshot.session) return;
    checked.current = snapshot.session;
    const claimed = resolutionLabel(session.expected as 2160);
    const real = resolutionLabel(decoded);
    if (decoded < session.expected) say(t("Esta fonte diz {claimed}, mas a imagem real é {real}.", { claimed, real }), "info", 5000);
    else if (decoded >= 1080) say(t("{real} nativo confirmado", { real }), "check", 2600);
  }, [decoded, session, snapshot, say]);

  // ---------- episodes ----------
  const episodes = session?.episodes;
  const ordered = useMemo(
    () => (episodes ? [...episodes.videos].filter((v) => (v.season ?? 0) > 0).sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0)) : []),
    [episodes],
  );
  const next: MetaVideo | null = useMemo(() => {
    if (!episodes) return null;
    const i = ordered.findIndex((v) => v.id === episodes.currentId);
    return i >= 0 ? ordered[i + 1] ?? null : null;
  }, [ordered, episodes]);

  const switchToken = useRef<{ cancelled: boolean } | null>(null);
  const [switchPhase, setSwitchPhase] = useState<string>("");
  const playVideo = useCallback(
    async (v: MetaVideo) => {
      if (!episodes) return;
      if (switchToken.current) switchToken.current.cancelled = true;
      const token = { cancelled: false };
      switchToken.current = token;
      setPanel(null);
      setSwitching(`${t("T{s} E{e}", { s: v.season, e: v.episode })} · ${v.title}`);
      setSwitchPhase(t("Buscando fontes nos addons…"));
      setCountdown(null);
      try {
        await episodes.play(v, token, (text) => !token.cancelled && setSwitchPhase(text));
      } catch (e) {
        if (!token.cancelled) say(errorText(e), "info", 5000);
      } finally {
        if (switchToken.current === token) {
          switchToken.current = null;
          setSwitching(null);
        }
      }
    },
    [episodes, say],
  );
  // ---------- stalled source ----------
  // Loading or buffering for 20 s without progress: the source is the problem (a torrent with
  // few peers, a slow server), so the player offers the next best source of the same title.
  const [p2p, setP2p] = useState<{ peers: number; downloadSpeed: number; state: string } | null>(null);
  useEffect(() => listen<{ peers: number; downloadSpeed: number; state: string }>("p2p-status", setP2p), []);
  const waitingSince = useRef<number | null>(null);
  const [stalled, setStalled] = useState(false);
  const [stallDismissed, setStallDismissed] = useState(0);
  const waiting = !!session && !switching && (!snapshot || !snapshot.loaded || snapshot.buffering) && !snapshot?.error;
  useEffect(() => {
    setStalled(false);
    waitingSince.current = null;
  }, [sessionId]);
  useEffect(() => {
    if (!waiting) {
      waitingSince.current = null;
      setStalled(false);
      return;
    }
    if (waitingSince.current === null) waitingSince.current = Date.now();
    const id = window.setInterval(() => {
      if (waitingSince.current !== null && Date.now() - waitingSince.current > 20000 && Date.now() > stallDismissed) setStalled(true);
    }, 1000);
    return () => window.clearInterval(id);
  }, [waiting, stallDismissed]);

  const tryNextSource = useCallback(async () => {
    const fb = session?.fallback;
    if (!fb) return;
    if (switchToken.current) switchToken.current.cancelled = true;
    const token = { cancelled: false };
    switchToken.current = token;
    setStalled(false);
    setSwitching(t("Próxima fonte"));
    setSwitchPhase(t("Abrindo…"));
    try {
      await fb.next(snapshot?.timePos ?? 0, token, (text) => !token.cancelled && setSwitchPhase(text));
    } catch (e) {
      if (!token.cancelled) say(errorText(e), "info", 5000);
    } finally {
      if (switchToken.current === token) {
        switchToken.current = null;
        setSwitching(null);
      }
    }
  }, [session, snapshot, say]);

  const cancelSwitch = useCallback(() => {
    if (switchToken.current) switchToken.current.cancelled = true;
    switchToken.current = null;
    setSwitching(null);
    void api.torrentStop().catch(() => {});
    void player.close();
  }, [player]);

  // Next-episode card: last 25 s (or the end), with a 10 s countdown.
  const remaining = snapshot && snapshot.duration > 0 ? snapshot.duration - snapshot.timePos : Infinity;
  const showNext = !!next && !nextDismissed && !switching && (remaining <= 25 || snapshot?.ended === true);
  useEffect(() => {
    if (!showNext) {
      setCountdown(null);
      return;
    }
    setCountdown((c) => c ?? NEXT_COUNTDOWN);
  }, [showNext]);
  useEffect(() => {
    if (countdown === null || !next) return;
    if (countdown <= 0) {
      void playVideo(next);
      return;
    }
    const id = window.setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [countdown, next, playVideo]);

  // ---------- chrome ----------
  const leave = useCallback(async () => {
    void api.aiStop().catch(() => {});
    if (player.windowFullscreen) await player.setWindowFullscreen(false);
    if (session?.returnTo) player.setView(session.returnTo);
    else await player.close();
  }, [player, session]);

  const toggleFullscreen = useCallback(() => {
    if (session?.returnTo && player.windowFullscreen) void leave();
    else void player.setWindowFullscreen(!player.windowFullscreen);
  }, [leave, player, session]);

  const poke = useCallback(() => {
    setVisible(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setVisible(false), 3000);
  }, []);
  useEffect(() => {
    poke();
    return () => {
      window.clearTimeout(hideTimer.current);
      window.clearTimeout(toastTimer.current);
    };
  }, [poke]);

  const screenshot = useCallback(async () => {
    try {
      const path = await api.playerScreenshot();
      say(t("Imagem salva em {path}", { path: path.replace(/^.*\\Pictures\\/, "Pictures\\") }), "camera", 3000);
    } catch {
      say(t("Não foi possível capturar a imagem."));
    }
  }, [say]);

  const setPictureMode = (m: ResizeMode) => {
    setMode(m);
    void api.playerCommand({ type: "setResizeMode", mode: m });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT" || (e.target as HTMLElement).tagName === "SELECT") return;
      poke();
      const seek = (seconds: number) => !live && void api.playerCommand({ type: "seek", seconds, relative: true });
      const speed = snapshot?.speed ?? 1;
      switch (e.key) {
        case " ": case "k": case "K": e.preventDefault(); void api.playerCommand({ type: "togglePause" }); break;
        case "ArrowLeft": case "j": case "J": seek(-10); break;
        case "ArrowRight": case "l": case "L": seek(10); break;
        case "ArrowUp": void api.playerCommand({ type: "setVolume", volume: Math.min(200, (snapshot?.volume ?? 100) + 5) }); break;
        case "ArrowDown": void api.playerCommand({ type: "setVolume", volume: Math.max(0, (snapshot?.volume ?? 100) - 5) }); break;
        case "m": case "M": void api.playerCommand({ type: "setMute", mute: !snapshot?.mute }); break;
        case "f": case "F": toggleFullscreen(); break;
        case "s": case "S": void screenshot(); break;
        case "i": case "I": setInfo((v) => !v); break;
        case "c": case "C": setPanel((p) => (p === "subs" ? null : "subs")); break;
        case "n": case "N": if (next) void playVideo(next); break;
        case "?": setHelp((v) => !v); break;
        case "[": case "]": {
          if (live) break;
          const i = SPEEDS.indexOf(speed);
          const nextSpeed = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (i < 0 ? 2 : i) + (e.key === "]" ? 1 : -1)))];
          void api.playerCommand({ type: "setSpeed", speed: nextSpeed });
          say(`${nextSpeed}x`);
          break;
        }
        case ",": case ".":
          if (!live && snapshot?.paused) void api.playerCommand({ type: "seek", seconds: (e.key === "." ? 1 : -1) / Math.max(1, snapshot.fps || 24), relative: true });
          break;
        case "Escape":
          if (panel) setPanel(null);
          else if (help) setHelp(false);
          else if (info) setInfo(false);
          else void leave();
          break;
        default:
          if (!live && /^[0-9]$/.test(e.key) && snapshot && snapshot.duration > 0) {
            void api.playerCommand({ type: "seek", seconds: (Number(e.key) / 10) * snapshot.duration, relative: false });
          }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [help, info, panel, leave, live, next, playVideo, poke, say, screenshot, snapshot, toggleFullscreen]);

  // ---------- mouse gestures on the picture ----------
  // One click: play/pause. Double click on the right third: +10 s, on the left third: −10 s
  // (every further quick click adds 10 s more), in the middle: full screen. Press and hold: 2x
  // until the button is released, then back to the speed before.
  const snapRef = useRef(snapshot);
  snapRef.current = snapshot;
  const gest = useRef({ hold: 0, held: false, prevSpeed: 1, tap: 0, lastUp: 0, lastZone: "", streak: 0 });
  const [holding, setHolding] = useState(false);
  const [flash, setFlash] = useState<{ side: "left" | "right"; seconds: number; id: number } | null>(null);
  const flashTimer = useRef(0);
  const endHold = () => {
    const g = gest.current;
    window.clearTimeout(g.hold);
    if (!g.held) return false;
    g.held = false;
    setHolding(false);
    void api.playerCommand({ type: "setSpeed", speed: g.prevSpeed });
    return true;
  };
  const onGestureDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const g = gest.current;
    g.held = false;
    window.clearTimeout(g.hold);
    if (live) return;
    g.hold = window.setTimeout(() => {
      const s = snapRef.current;
      if (!s || s.paused) return;
      g.held = true;
      g.prevSpeed = s.speed && s.speed !== 2 ? s.speed : 1;
      setHolding(true);
      void api.playerCommand({ type: "setSpeed", speed: 2 });
    }, 420);
  };
  const onGestureUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    poke();
    if (endHold()) return;
    const g = gest.current;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const zone = x < 0.35 ? "left" : x > 0.65 ? "right" : "center";
    const now = performance.now();
    const gap = now - g.lastUp;
    const same = zone === g.lastZone;
    g.lastUp = now;
    g.lastZone = zone;
    if (same && (gap < 300 || (g.streak > 0 && gap < 650))) {
      window.clearTimeout(g.tap);
      if (zone === "center") {
        g.streak = 0;
        toggleFullscreen();
        return;
      }
      if (live) return;
      g.streak += 1;
      const step = zone === "right" ? 10 : -10;
      void api.playerCommand({ type: "seek", seconds: step, relative: true });
      setFlash((f) => ({ side: zone, seconds: f && f.side === zone && g.streak > 1 ? f.seconds + 10 : 10, id: now }));
      window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => { setFlash(null); g.streak = 0; }, 650);
      return;
    }
    g.streak = 0;
    window.clearTimeout(g.tap);
    g.tap = window.setTimeout(() => {
      void api.playerCommand({ type: "togglePause" });
    }, 260);
  };

  const togglePip = async () => {
    try {
      await api.pictureInPicture(!pip, session?.title ?? "Lumora");
      setPip(!pip);
    } catch {
      /* the player reports its own error state */
    }
  };

  const hdr = snapshot?.gamma === "pq" ? "HDR10 (PQ)" : snapshot?.gamma === "hlg" ? "HLG" : snapshot?.gamma ? "SDR" : "—";
  const qualityChip = decoded >= 1080 ? resolutionLabel(decoded) : null;
  const chromeOn = visible || panel !== null || help;

  return (
    <div
      className={`full-player ${chromeOn ? "" : "chrome-hidden"}`}
      onMouseMove={poke}
      // A clicked button keeps no focus, so Space never presses it a second time.
      onMouseUp={(e) => (e.target as HTMLElement).closest("button") && (document.activeElement as HTMLElement | null)?.blur()}
    >
      <div
        className="gesture-layer"
        onPointerDown={onGestureDown}
        onPointerUp={onGestureUp}
        onPointerLeave={() => endHold()}
        onPointerCancel={() => endHold()}
        onContextMenu={(e) => e.preventDefault()}
      />
      {holding && <div className="hold-badge">2x <span>▶▶</span></div>}
      {flash && (
        <div key={flash.id} className={`tap-flash ${flash.side}`}>
          <span>{flash.side === "right" ? `+${flash.seconds}` : `−${flash.seconds}`}</span>
        </div>
      )}
      <div className="full-player-top">
        <button className="back" onClick={() => void leave()} aria-label={t("Voltar")}><BackIcon size={22} /></button>
        <div className="fp-title">
          <div className="full-player-title">
            {session?.title}
            {qualityChip && <span className={`q-badge res-${decoded} q-live`}>{qualityChip}</span>}
            {(snapshot?.gamma === "pq" || snapshot?.gamma === "hlg") && <span className="q-badge hdr q-live">HDR</span>}
          </div>
          {session?.subtitle && <div className="fp-sub">{session.subtitle}</div>}
        </div>
        {media?.ageRating && <span className="age-badge fp-age">{media.ageRating}</span>}
        {aiRun?.active && (
          <button className="ai-pill" onClick={() => setPanel("subs")} title={t("Tradução com IA")}>
            <SparkAiIcon size={16} /> {aiRun.mode === "translate" || aiRun.mode === "full" ? `${aiRun.done}/${aiRun.total}` : t("IA ouvindo")}
          </button>
        )}
        <P2pStats />
      </div>

      {info && snapshot && (
        <div className="video-info" role="dialog" aria-label={t("Informações do vídeo")}>
          <h4>{t("Informações do vídeo")}</h4>
          <dl>
            <dt>{t("Resolução")}</dt><dd>{snapshot.width}×{snapshot.height} {qualityChip && `(${qualityChip})`}</dd>
            <dt>{t("Codec")}</dt><dd>{snapshot.videoCodec ?? "—"}</dd>
            <dt>{t("Bitrate")}</dt><dd>{snapshot.videoBitrate ? `${(snapshot.videoBitrate / 1_000_000).toFixed(1)} Mb/s` : "—"}</dd>
            <dt>{t("Quadros")}</dt><dd>{snapshot.fps ? `${snapshot.fps.toFixed(3)} fps` : "—"}</dd>
            <dt>{t("Cor")}</dt><dd>{hdr}{snapshot.primaries ? ` · ${snapshot.primaries}` : ""}</dd>
            <dt>{t("Decodificador")}</dt><dd>{snapshot.hwdecCurrent && snapshot.hwdecCurrent !== "no" ? `${t("Hardware")} (${snapshot.hwdecCurrent})` : t("Software")}</dd>
            <dt>{t("Áudio")}</dt><dd>{snapshot.audioCodec ?? "—"}{snapshot.audioChannels ? ` · ${snapshot.audioChannels} ch` : ""}</dd>
            <dt>{t("Quadros perdidos")}</dt><dd>{snapshot.droppedFrames + snapshot.decoderDroppedFrames}</dd>
            <dt>{t("Buffer")}</dt><dd>{snapshot.cacheSeconds.toFixed(0)} s</dd>
          </dl>
        </div>
      )}

      {help && (
        <div className="shortcuts" onClick={() => setHelp(false)}>
          <div className="shortcuts-card" onClick={(e) => e.stopPropagation()}>
            <h3>{t("Atalhos do teclado")}</h3>
            <dl>
              <dt><kbd>Space</kbd> <kbd>K</kbd></dt><dd>{t("Reproduzir / pausar")}</dd>
              <dt><kbd>←</kbd> <kbd>→</kbd> <kbd>J</kbd> <kbd>L</kbd></dt><dd>{t("Voltar / avançar 10 s")}</dd>
              <dt><kbd>↑</kbd> <kbd>↓</kbd></dt><dd>{t("Volume")}</dd>
              <dt><kbd>0</kbd>–<kbd>9</kbd></dt><dd>{t("Ir para 0–90 %")}</dd>
              <dt><kbd>[</kbd> <kbd>]</kbd></dt><dd>{t("Velocidade")}</dd>
              <dt><kbd>,</kbd> <kbd>.</kbd></dt><dd>{t("Quadro anterior / seguinte (pausado)")}</dd>
              <dt><kbd>C</kbd></dt><dd>{t("Legendas")}</dd>
              <dt><kbd>N</kbd></dt><dd>{t("Próximo episódio")}</dd>
              <dt><kbd>M</kbd></dt><dd>{t("Silenciar")}</dd>
              <dt><kbd>F</kbd></dt><dd>{t("Tela cheia")}</dd>
              <dt><kbd>S</kbd></dt><dd>{t("Capturar imagem")}</dd>
              <dt><kbd>I</kbd></dt><dd>{t("Informações do vídeo")}</dd>
              <dt><kbd>Esc</kbd></dt><dd>{t("Voltar")}</dd>
            </dl>
          </div>
        </div>
      )}

      {toast && (
        <div className="player-toast" role="status">
          {toast.icon === "camera" && <CameraIcon size={18} />}
          {toast.icon === "check" && <CheckIcon size={18} />}
          {toast.icon === "info" && <InfoIcon size={18} />}
          {toast.icon === "ai" && <SparkAiIcon size={18} />}
          {toast.text}
        </div>
      )}

      {switching && (
        <div className="fp-switching" role="status">
          <div className="fp-switching-card">
            <span className="spinner" />
            <b>{switching}</b>
            <span className="muted">{switchPhase}</span>
            <button className="chip" onClick={cancelSwitch}>{t("Cancelar")}</button>
          </div>
        </div>
      )}

      {blurred && <div className="censor-badge">{t("Cena oculta")}</div>}

      {stalled && !switching && (
        <div className="stall-card" role="alert">
          <b>{t("Esta fonte não está carregando")}</b>
          <span>
            {p2p && p2p.state !== "idle"
              ? t("O torrent tem {peers} peers e baixa {speed}. O problema é a fonte, não a sua internet.", { peers: p2p.peers, speed: `${(p2p.downloadSpeed / 1024).toFixed(0)} KB/s` })
              : t("O servidor desta fonte não está respondendo a tempo. O problema é a fonte, não a sua internet.")}
          </span>
          <div className="next-actions">
            {(session?.fallback?.remaining ?? 0) > 0 && (
              <button className="primary" onClick={() => void tryNextSource()}>{t("Tentar a próxima fonte")}</button>
            )}
            <button className="chip" onClick={() => { setStalled(false); setStallDismissed(Date.now() + 60000); }}>{t("Continuar esperando")}</button>
          </div>
        </div>
      )}

      {currentSeg && !showNext && !panel && (
        <button className="skip-btn" onClick={() => skipTo(currentSeg)}>
          <NextIcon size={16} />
          {currentSeg.kind === "op" ? t("Pular abertura") : currentSeg.kind === "ed" ? t("Pular encerramento") : t("Pular resumo")}
        </button>
      )}

      {showNext && next && (
        <div className="next-card" role="dialog" aria-label={t("Próximo episódio")}>
          <div className="next-thumb">{next.thumbnail && <img src={next.thumbnail} alt="" />}</div>
          <div className="next-text">
            <span className="muted small">{t("Próximo episódio")} · {t("T{s} E{e}", { s: next.season, e: next.episode })}</span>
            <b>{next.title}</b>
            <div className="next-actions">
              <button className="primary" onClick={() => void playVideo(next)}>
                <NextIcon size={16} /> {countdown !== null ? t("Assistir em {n}s", { n: countdown }) : t("Assistir agora")}
              </button>
              <button className="chip" onClick={() => { setNextDismissed(true); setCountdown(null); }}>{t("Cancelar")}</button>
            </div>
          </div>
        </div>
      )}

      <PlayerControls
        snapshot={snapshot}
        live={live}
        fullscreen={player.windowFullscreen}
        onToggleFullscreen={toggleFullscreen}
        onPictureInPicture={() => void togglePip()}
        onScreenshot={() => void screenshot()}
        onInfo={() => setInfo((v) => !v)}
        chrome={{
          onPanel: (p) => setPanel((cur) => (cur === p ? null : p)),
          hasEpisodes: !!episodes && ordered.length > 1,
          nextTitle: next ? `${t("T{s} E{e}", { s: next.season, e: next.episode })} · ${next.title}` : null,
          onNext: () => next && void playVideo(next),
          segments,
        }}
      />

      {panel === "subs" && (
        <SubtitlesPanel snapshot={snapshot} addonSubs={addonSubs} ai={ai} aiRun={aiRun} onClose={() => setPanel(null)} onAiStart={(k, s) => void startAi(k, s)} onAiStop={() => void api.aiStop().then(() => setAiRun(null))} />
      )}
      {panel === "audio" && <AudioPanel snapshot={snapshot} onClose={() => setPanel(null)} />}
      {panel === "episodes" && episodes && <EpisodesPanel videos={ordered} currentId={episodes.currentId} onPlay={playVideo} onClose={() => setPanel(null)} />}
      {panel === "settings" && <SettingsPanel snapshot={snapshot} mode={mode} onMode={setPictureMode} autoSkip={autoSkip} onAutoSkip={toggleAutoSkip} censor={censor} onCensor={changeCensor} onClose={() => setPanel(null)} onScreenshot={() => void screenshot()} onInfo={() => setInfo((v) => !v)} />}
    </div>
  );
}
