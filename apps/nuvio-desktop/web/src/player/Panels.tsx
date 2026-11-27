// Full-player side panels (glass sheet on the right, like the original Nuvio player):
// - Subtitles: languages (embedded + add-on + AI), the subtitles of the chosen language with
//   their source, AI translation, and the style (delay, size, bold, colour, opacity, outline,
//   background, position).
// - Audio: the file's audio tracks (original and dubs).
// - Episodes: seasons and episodes of the series, the current one marked.
// - Settings: picture mode, speed, audio delay.

import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "../api";
import { t } from "../i18n";
import { langName, langNameEnglish, normLang, sameLang, subtitleLang, setSubtitleLang, SUB_LANG_CHOICES } from "../langcodes";
import type { AddonSubtitle, AiRun, AiStatus, MetaVideo, PlayerSnapshot, ProfileSettings, ResizeMode, SubtitleStyleCommand, Track } from "../types";
import { CheckIcon, CloseIcon, SparkAiIcon } from "../components/Icons";
import { formatTime } from "./PlayerControls";

const targetLang = () => subtitleLang();

export type PanelName = "subs" | "audio" | "episodes" | "settings";

function Sheet({ title, onClose, wide, children }: { title: string; onClose(): void; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className="panel-backdrop" onClick={onClose}>
      <aside className={`panel-sheet ${wide ? "wide" : ""}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header className="panel-head">
          <h2>{title}</h2>
          <button className="panel-close" aria-label={t("Fechar")} onClick={onClose}><CloseIcon size={18} /></button>
        </header>
        {children}
      </aside>
    </div>
  );
}

// ---------- Subtitles ----------

interface SubEntry {
  id: string;
  lang: string;
  title: string;
  source: string;
  track?: Track;
  addon?: AddonSubtitle;
}

const COLORS = ["#FFFFFF", "#FFE14D", "#4DE3FF", "#FF5C5C", "#3DF59A", "#B07CFF", "#FF9F43", "#9BE15D", "#4D8BFF", "#000000"];

/** `#AARRGGBB` with a new alpha (0–1). */
const withAlpha = (argb: string, a: number) => `#${Math.round(a * 255).toString(16).padStart(2, "0").toUpperCase()}${argb.slice(-6)}`;
const alphaOf = (argb: string) => (argb.length === 9 ? parseInt(argb.slice(1, 3), 16) / 255 : 1);

export function addonTrackTitle(s: AddonSubtitle): string {
  return `${s.label && s.label.length ? s.label : s.lang} · ${s.addonName}`;
}

interface SubsProps {
  snapshot: PlayerSnapshot | null;
  addonSubs: AddonSubtitle[] | null;
  ai: AiStatus | null;
  aiRun: AiRun | null;
  onClose(): void;
  onAiStart(mode: "translate" | "listen" | "full", source: AddonSubtitle | null): void;
  onAiStop(): void;
}

export function SubtitlesPanel({ snapshot, addonSubs, ai, aiRun, onClose, onAiStart, onAiStop }: SubsProps) {
  const tracks = snapshot?.tracks.filter((x) => x.kind === "sub") ?? [];
  const entries = useMemo<SubEntry[]>(() => {
    const out: SubEntry[] = tracks.map((tr) => ({
      id: `t${tr.id}`,
      lang: normLang(tr.lang),
      title: tr.title || langName(normLang(tr.lang)),
      source: tr.external ? (tr.title?.startsWith("AI ·") ? "AI" : t("Adicionada")) : t("Embutida"),
      track: tr,
    }));
    const added = new Set(tracks.filter((x) => x.external).map((x) => x.title));
    for (const s of addonSubs ?? []) {
      if (added.has(addonTrackTitle(s))) continue;
      out.push({ id: s.key, lang: normLang(s.lang), title: s.label || langName(normLang(s.lang)), source: s.addonName, addon: s });
    }
    return out;
  }, [tracks, addonSubs]);

  const langs = useMemo(() => {
    const count = new Map<string, number>();
    for (const e of entries) count.set(e.lang, (count.get(e.lang) ?? 0) + 1);
    const order = (c: string) => (sameLang(c, targetLang()) ? 0 : c === "en" ? 1 : c === "und" ? 3 : 2);
    return [...count.entries()].sort((a, b) => order(a[0]) - order(b[0]) || langName(a[0]).localeCompare(langName(b[0])));
  }, [entries]);

  const selectedTrack = tracks.find((x) => x.selected);
  const [lang, setLang] = useState<string>(() => (selectedTrack ? normLang(selectedTrack.lang) : targetLang()));
  const [busy, setBusy] = useState<string | null>(null);
  const [target, setTarget] = useState(targetLang());
  const list = entries.filter((e) => (lang === "none" ? false : e.lang === lang || (lang === targetLang() && sameLang(e.lang, lang))));

  const pick = async (e: SubEntry) => {
    setBusy(e.id);
    try {
      if (e.track) await api.playerCommand({ type: "setSubtitleTrack", id: String(e.track.id) });
      else if (e.addon) await api.playerAddSubtitle(e.addon.key);
      await api.playerCommand({ type: "setSubtitleVisible", visible: true });
    } finally {
      setBusy(null);
    }
  };

  // AI: translate from the best subtitle in another language (English first), or listen.
  const aiSource = (addonSubs ?? []).filter((s) => !sameLang(normLang(s.lang), targetLang())).sort((a, b) => Number(normLang(b.lang) === "en") - Number(normLang(a.lang) === "en"))[0] ?? null;
  const canTranslate = !!ai?.translateWith && !!aiSource;
  const canListen = !!ai?.listenWith;
  const running = aiRun?.active;

  return (
    <Sheet title={t("Legendas")} onClose={onClose} wide>
      <div className="subs-grid">
        <section className="subs-col">
          <h3>{t("Idiomas")}</h3>
          <button className={`lang-row ${!selectedTrack ? "active" : ""}`} onClick={() => { setLang("none"); void api.playerCommand({ type: "setSubtitleTrack", id: "no" }); }}>
            {t("Nenhuma")}
          </button>
          <button className={`lang-row ai ${lang === "ai" ? "active" : ""}`} onClick={() => setLang("ai")}>
            <SparkAiIcon size={16} /> {t("Tradução com IA")}
          </button>
          {langs.map(([code, n]) => (
            <button key={code} className={`lang-row ${lang === code ? "active" : ""}`} onClick={() => setLang(code)}>
              <span>{langName(code)}</span>
              <span className="count">{n}</span>
            </button>
          ))}
          {addonSubs === null && <div className="muted small pad">{t("Buscando legendas nos addons…")}</div>}
        </section>

        <section className="subs-col">
          <h3>{lang === "ai" ? t("Tradução com IA") : t("Legendas")}</h3>
          {lang === "ai" ? (
            <div className="ai-box">
              <label className="ai-target">
                <span>{t("Traduzir para")}</span>
                <select value={target} onChange={(e) => { setSubtitleLang(e.target.value); setTarget(e.target.value); }}>
                  {SUB_LANG_CHOICES.map((c) => <option key={c} value={c}>{langName(c)}</option>)}
                </select>
              </label>
              <p className="muted small">{t("Usa a sua própria chave de API (Configurações → Tradução com IA).")}</p>
              <button className="sub-row" disabled={!canTranslate || running} onClick={() => onAiStart("translate", aiSource)}>
                <span className="sub-source">{ai?.translateWith || "—"}</span>
                <b>{t("Traduzir a legenda existente")}</b>
                <span className="muted small">{aiSource ? `${langName(normLang(aiSource.lang))} · ${aiSource.addonName}` : t("Nenhuma legenda em outro idioma")}</span>
              </button>
              <button className="sub-row hq" disabled={!canListen || running} onClick={() => onAiStart("full", null)}>
                <span className="sub-source">{ai?.listenWith || "—"} · HQ</span>
                <b>{t("Traduzir o episódio inteiro (melhor qualidade)")}</b>
                <span className="muted small">{canListen ? t("Extrai todo o áudio, separa as falas de cada personagem e traduz com o contexto do episódio. Leva alguns minutos.") : t("Precisa de uma chave OpenAI ou Gemini (Claude não ouve áudio).")}</span>
              </button>
              <button className="sub-row" disabled={!canListen || running} onClick={() => onAiStart("listen", null)}>
                <span className="sub-source">{ai?.listenWith || "—"}</span>
                <b>{t("Ouvir o áudio e traduzir")}</b>
                <span className="muted small">{canListen ? t("Funciona mesmo sem nenhuma legenda.") : t("Precisa de uma chave OpenAI ou Gemini (Claude não ouve áudio).")}</span>
              </button>
              {aiRun && aiRun.state !== "stopped" && (
                <div className={`ai-run ${aiRun.state}`}>
                  {aiRun.state === "error"
                    ? `${t("Erro")}: ${aiRun.message ?? ""}`
                    : aiRun.mode === "full" && aiRun.state !== "ready"
                      ? aiRun.phase === "translating"
                        ? t("Traduzindo… {done} de {total} linhas", { done: aiRun.done, total: aiRun.total })
                        : t("Extraindo e transcrevendo o áudio… parte {done} de {total}", { done: aiRun.done, total: aiRun.total })
                    : aiRun.state === "ready" || (aiRun.mode === "translate" && aiRun.total > 0 && aiRun.done >= aiRun.total)
                      ? t("Pronta: legenda {lang} adicionada ({done} linhas)", { lang: langName(aiRun.target || target), done: aiRun.done })
                      : aiRun.mode === "translate"
                      ? t("Traduzindo… {done} de {total} linhas", { done: aiRun.done, total: aiRun.total })
                      : t("Traduzido até {time}", { time: formatTime(aiRun.coveredUntil) })}
                  {running && <button className="chip" onClick={onAiStop}>{t("Parar")}</button>}
                </div>
              )}
            </div>
          ) : lang === "none" ? (
            <div className="muted pad">{t("Legendas desligadas.")}</div>
          ) : list.length === 0 ? (
            <div className="muted pad">{t("Nenhuma legenda neste idioma.")}</div>
          ) : (
            list.map((e) => (
              <button key={e.id} className={`sub-row ${e.track?.selected ? "active" : ""}`} onClick={() => void pick(e)} disabled={busy !== null}>
                <span className="sub-source">{e.source}</span>
                <b>{langName(e.lang)}</b>
                <span className="muted small">{e.title}{busy === e.id ? " · …" : ""}</span>
                {e.track?.selected && <CheckIcon size={18} />}
              </button>
            ))
          )}
        </section>

        <SubtitleStyleColumn snapshot={snapshot} />
      </div>
    </Sheet>
  );
}

function Stepper({ label, value, onMinus, onPlus, onReset }: { label: string; value: string; onMinus(): void; onPlus(): void; onReset?(): void }) {
  return (
    <div className="style-row">
      <div className="style-label">{label}</div>
      <div className="stepper">
        <button onClick={onMinus} aria-label="-">−</button>
        <span className="stepper-value">{value}</span>
        <button onClick={onPlus} aria-label="+">+</button>
        {onReset && <button className="stepper-reset" onClick={onReset}>{t("Redefinir")}</button>}
      </div>
    </div>
  );
}

/** Style column: changes apply live and are saved to the profile's subtitle settings. */
function SubtitleStyleColumn({ snapshot }: { snapshot: PlayerSnapshot | null }) {
  const [settings, setSettings] = useState<ProfileSettings | null>(null);
  const save = useRef(0);
  useEffect(() => {
    api.settingsGet().then((v) => setSettings(v.settings), () => {});
  }, []);
  if (!settings) return <section className="subs-col style-col" />;
  const s = settings.player.subtitle;

  const change = (patch: Partial<typeof s>) => {
    const next = { ...settings, player: { ...settings.player, subtitle: { ...s, ...patch } } };
    setSettings(next);
    const sub = next.player.subtitle;
    const style: SubtitleStyleCommand = {
      textColor: sub.textColor, backgroundColor: sub.backgroundColor, outlineColor: sub.outlineColor, outlineEnabled: sub.outlineEnabled,
      outlineWidth: sub.outlineWidth, bold: sub.bold, fontSizeSp: sub.fontSizeSp, bottomOffset: sub.bottomOffset, stripSdh: sub.stripSdh,
    };
    void api.playerCommand({ type: "applySubtitleStyle", style });
    window.clearTimeout(save.current);
    save.current = window.setTimeout(() => void api.settingsSet(next).catch(() => {}), 600);
  };
  const delay = snapshot?.subDelayMs ?? 0;
  const textAlpha = alphaOf(s.textColor);
  const bgAlpha = alphaOf(s.backgroundColor);

  return (
    <section className="subs-col style-col">
      <h3>{t("Estilo")}</h3>
      <Stepper
        label={t("Atraso da legenda")}
        value={`${delay >= 0 ? "+" : ""}${(delay / 1000).toFixed(2)}s`}
        onMinus={() => void api.playerCommand({ type: "setSubtitleDelay", ms: delay - 250 })}
        onPlus={() => void api.playerCommand({ type: "setSubtitleDelay", ms: delay + 250 })}
        onReset={() => void api.playerCommand({ type: "setSubtitleDelay", ms: 0 })}
      />
      <Stepper label={t("Tamanho")} value={`${s.fontSizeSp}sp`} onMinus={() => change({ fontSizeSp: Math.max(8, s.fontSizeSp - 1) })} onPlus={() => change({ fontSizeSp: Math.min(40, s.fontSizeSp + 1) })} />
      <Stepper label={t("Posição")} value={String(s.bottomOffset)} onMinus={() => change({ bottomOffset: Math.max(0, s.bottomOffset - 10) })} onPlus={() => change({ bottomOffset: Math.min(200, s.bottomOffset + 10) })} />
      <div className="style-row">
        <div className="style-label">{t("Negrito")}</div>
        <button className={`toggle-pill ${s.bold ? "on" : ""}`} onClick={() => change({ bold: !s.bold })}>{s.bold ? t("Ligado") : t("Desligado")}</button>
      </div>
      <div className="style-row column">
        <div className="style-label">{t("Cor")}</div>
        <div className="swatch-row">
          {COLORS.map((c) => (
            <button key={c} className={`swatch ${s.textColor.slice(-6).toUpperCase() === c.slice(1) ? "active" : ""}`} style={{ background: c }} aria-label={c} onClick={() => change({ textColor: withAlpha(`#FF${c.slice(1)}`, textAlpha) })} />
          ))}
        </div>
      </div>
      <Stepper label={t("Opacidade do texto")} value={`${Math.round(textAlpha * 100)}%`} onMinus={() => change({ textColor: withAlpha(s.textColor, Math.max(0.2, textAlpha - 0.1)) })} onPlus={() => change({ textColor: withAlpha(s.textColor, Math.min(1, textAlpha + 0.1)) })} />
      <div className="style-row">
        <div className="style-label">{t("Contorno")}</div>
        <button className={`toggle-pill ${s.outlineEnabled ? "on" : ""}`} onClick={() => change({ outlineEnabled: !s.outlineEnabled })}>{s.outlineEnabled ? t("Ligado") : t("Desligado")}</button>
      </div>
      {s.outlineEnabled && (
        <div className="style-row column">
          <div className="style-label">{t("Cor do contorno")}</div>
          <div className="swatch-row">
            {COLORS.map((c) => (
              <button key={c} className={`swatch small ${s.outlineColor.slice(-6).toUpperCase() === c.slice(1) ? "active" : ""}`} style={{ background: c }} aria-label={c} onClick={() => change({ outlineColor: `#FF${c.slice(1)}` })} />
            ))}
          </div>
        </div>
      )}
      <Stepper label={t("Fundo")} value={`${Math.round(bgAlpha * 100)}%`} onMinus={() => change({ backgroundColor: withAlpha("#FF000000", Math.max(0, bgAlpha - 0.2)) })} onPlus={() => change({ backgroundColor: withAlpha("#FF000000", Math.min(1, bgAlpha + 0.2)) })} />
      <div className="sub-preview" style={{ paddingBottom: 8 + s.bottomOffset / 8 }}>
        <span
          style={{
            color: `#${s.textColor.slice(-6)}`,
            opacity: textAlpha,
            fontWeight: s.bold ? 700 : 500,
            fontSize: Math.max(12, s.fontSizeSp * 1.1),
            background: bgAlpha > 0 ? `rgba(0,0,0,${bgAlpha})` : "transparent",
            WebkitTextStroke: s.outlineEnabled ? `${Math.max(0.5, s.outlineWidth / 2)}px #${s.outlineColor.slice(-6)}` : undefined,
          }}
        >
          {t("Exemplo de legenda")}
        </span>
      </div>
    </section>
  );
}

// ---------- Audio ----------

export function AudioPanel({ snapshot, onClose }: { snapshot: PlayerSnapshot | null; onClose(): void }) {
  const tracks = snapshot?.tracks.filter((x) => x.kind === "audio") ?? [];
  return (
    <Sheet title={t("Faixas de áudio")} onClose={onClose}>
      <div className="panel-list">
        {tracks.length === 0 && <div className="muted pad">{t("Este vídeo tem só uma faixa de áudio.")}</div>}
        {tracks.map((tr) => {
          const code = normLang(tr.lang);
          return (
            <button key={tr.id} className={`audio-row ${tr.selected ? "active" : ""}`} onClick={() => void api.playerCommand({ type: "setAudioTrack", id: String(tr.id) })}>
              <span>
                <b>{code !== "und" ? langName(code) : tr.title || `#${tr.id}`}</b>
                <span className="muted small">{[tr.title, tr.codec?.toUpperCase(), tr.default ? t("padrão") : null].filter(Boolean).join(" · ")}</span>
              </span>
              {tr.selected && <CheckIcon size={20} />}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

// ---------- Episodes ----------

export function EpisodesPanel({ videos, currentId, onPlay, onClose }: { videos: MetaVideo[]; currentId: string; onPlay(v: MetaVideo): Promise<void>; onClose(): void }) {
  const seasons = useMemo(() => [...new Set(videos.map((v) => v.season ?? 0))].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b)), [videos]);
  const current = videos.find((v) => v.id === currentId);
  const [season, setSeason] = useState<number>(current?.season ?? seasons[0] ?? 1);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = videos.filter((v) => (v.season ?? 0) === season).sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0));
  const currentRef = useRef<HTMLButtonElement>(null);
  useEffect(() => currentRef.current?.scrollIntoView({ block: "center" }), [season]);

  // The player shows the progress (with Cancel): the panel closes right away.
  const play = (v: MetaVideo) => {
    setBusy(v.id);
    setError(null);
    onClose();
    onPlay(v).catch((e) => setError(errorText(e)));
  };

  return (
    <Sheet title={t("Episódios")} onClose={onClose} wide>
      <div className="season-strip">
        {seasons.map((s) => (
          <button key={s} className={`season-pill ${s === season ? "active" : ""}`} onClick={() => setSeason(s)}>
            {s === 0 ? t("Especiais") : t("Temporada {s}", { s })}
          </button>
        ))}
      </div>
      {error && <div className="row-error pad">{error}</div>}
      <div className="ep-list">
        {list.map((v) => {
          const isCurrent = v.id === currentId;
          return (
            <button key={v.id} ref={isCurrent ? currentRef : undefined} className={`ep-row ${isCurrent ? "current" : ""}`} onClick={() => !isCurrent && void play(v)} disabled={busy !== null}>
              <span className="ep-thumb">
                {v.thumbnail ? <img src={v.thumbnail} alt="" loading="lazy" /> : null}
                {isCurrent && <span className="ep-now">{t("Assistindo")}</span>}
                {busy === v.id && <span className="ep-now">{t("Carregando…")}</span>}
              </span>
              <span className="ep-text">
                <span className="ep-code">{t("E{e}", { e: v.episode ?? "?" })}</span>
                <b>{v.title}</b>
                {v.overview && <span className="ep-overview">{v.overview}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

// ---------- Settings ----------

const SPEEDS = [0.5, 0.75, 1, 1.1, 1.25, 1.5, 1.75, 2];

export function SettingsPanel({ snapshot, mode, onMode, onClose, onScreenshot, onInfo, autoSkip, onAutoSkip, censor, onCensor }: { snapshot: PlayerSnapshot | null; mode: ResizeMode; onMode(m: ResizeMode): void; onClose(): void; onScreenshot(): void; onInfo(): void; autoSkip: boolean; onAutoSkip(): void; censor: "off" | "normal" | "strict"; onCensor(v: "off" | "normal" | "strict"): void }) {
  const speed = snapshot?.speed ?? 1;
  const audioDelay = snapshot?.audioDelayMs ?? 0;
  return (
    <Sheet title={t("Configurações")} onClose={onClose}>
      <div className="panel-list">
        <h3>{t("Velocidade")}</h3>
        <div className="pill-row">
          {SPEEDS.map((v) => (
            <button key={v} className={`season-pill ${v === speed ? "active" : ""}`} onClick={() => void api.playerCommand({ type: "setSpeed", speed: v })}>{v}x</button>
          ))}
        </div>
        <div className="style-row">
          <div className="style-label">{t("Pular abertura e encerramento automaticamente")}</div>
          <button className={`toggle-pill ${autoSkip ? "on" : ""}`} onClick={onAutoSkip}>{autoSkip ? t("Ligado") : t("Desligado")}</button>
        </div>
        <h3>{t("Ocultar conteúdo sexual")}</h3>
        <div className="pill-row">
          {(["off", "normal", "strict"] as const).map((v) => (
            <button key={v} className={`season-pill ${censor === v ? "active" : ""}`} onClick={() => onCensor(v)}>
              {{ off: t("Desligado"), normal: t("Nudez"), strict: t("Rigoroso") }[v]}
            </button>
          ))}
        </div>
        <p className="muted small">{t("A imagem fica desfocada nessas cenas; legendas e som continuam. A análise é feita neste computador.")}</p>
        <h3>{t("Modo de imagem")}</h3>
        <div className="pill-row">
          {(["fit", "fill", "zoom", "stretch"] as const).map((m) => (
            <button key={m} className={`season-pill ${m === mode ? "active" : ""}`} onClick={() => onMode(m)}>
              {{ fit: t("Ajustar"), fill: t("Preencher"), zoom: t("Zoom"), stretch: t("Esticar") }[m]}
            </button>
          ))}
        </div>
        <Stepper
          label={t("Atraso do áudio")}
          value={`${audioDelay >= 0 ? "+" : ""}${(audioDelay / 1000).toFixed(2)}s`}
          onMinus={() => void api.playerCommand({ type: "setAudioDelay", ms: audioDelay - 50 })}
          onPlus={() => void api.playerCommand({ type: "setAudioDelay", ms: audioDelay + 50 })}
          onReset={() => void api.playerCommand({ type: "setAudioDelay", ms: 0 })}
        />
        <div className="pill-row">
          <button className="season-pill" onClick={onScreenshot}>{t("Capturar imagem")}</button>
          <button className="season-pill" onClick={onInfo}>{t("Informações do vídeo")}</button>
        </div>
      </div>
    </Sheet>
  );
}

export { langNameEnglish };
