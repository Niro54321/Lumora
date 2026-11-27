// Details of a movie or series: artwork, info, genres, cast, seasons/episodes and the sources of
// the chosen title or episode (asked to the addons only when the user opens them).

import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "../api";
import { FavoriteButton } from "../components/FavoriteButton";
import { StreamList } from "../components/StreamList";
import { TorrentStart } from "../components/TorrentStart";
import { clock, episodeCode, libraryItemFromDetails, playbackItem, remaining, useLibraryVersion } from "../library";
import { usePlayer } from "../player/PlayerContext";
import type { Details as DetailsData, HistoryEntry, MetaRef, MetaVideo, StreamEntry, TitleProgress } from "../types";
import { t } from "../i18n";
import { qualityOf, rankStreams, runtimeMinutes } from "../quality";
import { Ratings } from "../components/Ratings";
import type { Extras } from "../extras";
import { BackIcon, CheckIcon, CloseIcon, PlayIcon, PlayRingIcon } from "../components/Icons";

interface Props {
  /** Type and id exactly as the catalog item gave them (validated by `metaRef`); `resume` when
   *  opened from Continue watching / history (selects that movie/episode and resumes). */
  item: MetaRef;
  onBack(): void;
}

function episodeLabel(v: MetaVideo): string {
  return v.season != null && v.episode != null ? t("T{s} E{e}", { s: v.season, e: v.episode }) : "";
}

export function Details({ item, onBack }: Props) {
  const { contentType, id } = item;
  const player = usePlayer();
  const [data, setData] = useState<DetailsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [season, setSeason] = useState<number | null>(null);
  const [selected, setSelected] = useState<MetaVideo | "movie" | null>(null);
  const [fromStart, setFromStart] = useState(false);
  /** Torrent source being started by the P2P engine (before the player opens). */
  const [torrent, setTorrent] = useState<StreamEntry | null>(null);
  const [trailerBusy, setTrailerBusy] = useState(false);
  const [progress, setProgress] = useState<TitleProgress | null>(null);
  const version = useLibraryVersion();
  const sources = useRef<HTMLElement>(null);

  // Saved progress of this title (NextGen data only; refreshed after each save).
  useEffect(() => {
    let cancelled = false;
    api.libraryTitleProgress(id).then((p) => !cancelled && setProgress(p), () => {});
    return () => {
      cancelled = true;
    };
  }, [id, version]);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    setSelected(null);
    api.details(contentType, id).then(
      (d) => {
        if (cancelled) return;
        setData(d);
        const resume = item.resume;
        const target = resume && d.seasons.length > 0
          ? d.meta.videos.find((v) => (resume.videoId && v.id === resume.videoId) || (v.season === resume.season && v.episode === resume.episode))
          : undefined;
        setSeason(target?.season ?? d.seasons.find((s) => s > 0) ?? d.seasons[0] ?? null);
        if (resume) setSelected(d.seasons.length > 0 ? target ?? null : "movie");
      },
      (e) => !cancelled && setError(errorText(e)),
    );
    return () => {
      cancelled = true;
    };
    // `item.resume` is read once per title (the component is keyed by type/id).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentType, id]);

  useEffect(() => {
    // The panel is sticky on the right: keep it in view (series: chosen far down the episode list).
    if (selected) sources.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [selected]);

  const episodes = useMemo(
    () => (data?.meta.videos ?? []).filter((v) => v.season === season).sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0)),
    [data, season],
  );
  const isSeries = (data?.seasons.length ?? 0) > 0;

  /** Progress of the movie or of one episode (each episode has its own). */
  const entryFor = (target: MetaVideo | "movie" | null): HistoryEntry | undefined => {
    if (!target || !progress) return undefined;
    return target === "movie"
      ? progress.entries.find((e) => e.season == null && e.episode == null)
      : progress.entries.find((e) => e.season === target.season && e.episode === target.episode);
  };
  const selectedEntry = entryFor(selected);
  const resumeAt = !fromStart && selectedEntry?.inProgress ? selectedEntry.positionMs : null;

  const [extras, setExtras] = useState<Extras | null>(null);
  const choose = (target: MetaVideo | "movie", start = false) => {
    setFromStart(start);
    setSelected(target);
  };

  /** Trailer in the app's player; closing it returns here. Not saved to history or progress. */
  const playTrailer = async () => {
    if (!data?.trailer) return;
    setTrailerBusy(true);
    await player.play(() => api.trailerPlay(data.trailer!.key), { title: data.meta.name, subtitle: t("Trailer · {name}", { name: data.trailer.name }), view: "full" });
    setTrailerBusy(false);
  };

  const lastAddon = useRef<string | null>(null);
  /** Other sources of what plays, best first. */
  const alternatives = useRef<StreamEntry[]>([]);
  /** Resolution of the source being watched (1080, 2160…): the next episode keeps it. */
  const preferredRes = useRef<number | null>(null);

  /** Opens `stream` in the full player for the movie or `video`, with the episodes context. */
  const startPlayback = (stream: StreamEntry, video: MetaVideo | null, startSeconds: number | null) => {
    if (!data) return Promise.resolve(false);
    const subtitle = video ? `${episodeLabel(video)} · ${video.title}` : data.meta.releaseInfo ?? undefined;
    const videos = data.meta.videos.filter((v) => v.season !== null && v.episode !== null);
    return player
      .play(() => api.playStream(stream.key, startSeconds, playbackItem(data.meta, video)), {
        title: data.meta.name,
        subtitle,
        view: "full",
        expected: qualityOf(stream, runtimeMinutes(data.meta.runtime)).resolution,
        media: { contentType: data.meta.contentType, videoId: video ? video.id : data.meta.id, ageRating: data.meta.ageRating },
        episodes: video && videos.length ? { videos, currentId: video.id, play: playEpisode } : undefined,
        fallback: { remaining: alternatives.current.length, next: (at, cancel, phase) => playNextSource(video, at, cancel, phase) },
      })
      .then((ok) => {
        // A torrent whose player could not open: its P2P session ends too.
        if (!ok && stream.kind === "torrent") void api.torrentStop();
        return ok;
      });
  };

  /** From the player when the current source stalls: the next source, at the same position. */
  async function playNextSource(video: MetaVideo | null, at: number, cancel: { cancelled: boolean }, phase: (text: string) => void): Promise<void> {
    const next = alternatives.current.shift();
    if (!next) throw new Error(t("Não há outra fonte para tentar."));
    if (next.kind === "torrent") {
      await api.playerClose().catch(() => {});
      phase(t("Conectando ao torrent…"));
      await api.torrentPrepare(next.key);
    }
    if (cancel.cancelled) return;
    phase(t("Abrindo…"));
    const ok = await startPlayback(next, video, at > 5 ? at : null);
    if (!ok) throw new Error(player.error ?? t("Falha ao reproduzir:"));
  }

  /** From the player (episodes panel, next episode): best source of `video`, same add-on first. */
  async function playEpisode(video: MetaVideo, cancel: { cancelled: boolean }, phase: (text: string) => void): Promise<void> {
    if (!data) return;
    const minutes = runtimeMinutes(data.meta.runtime);
    phase(t("Buscando fontes nos addons…"));
    const groups = await api.streamsQuick(data.meta.contentType, video.id);
    if (cancel.cancelled) return;
    const ranked = groups
      .flatMap((g) => rankStreams(g.streams.filter((s) => s.kind === "direct" || s.kind === "torrent"), minutes).map((x) => ({ ...x, addon: g.addonName })))
      // Same quality as now first (best 1080 when watching 1080, best 4K when 4K), then the best
      // source overall — the add-on doesn't matter, only how good and fast the source is.
      .sort((a, b) => Number(b.q.resolution === preferredRes.current) - Number(a.q.resolution === preferredRes.current) || b.q.score - a.q.score);
    const best = ranked[0];
    if (!best) throw new Error(t("Nenhuma fonte encontrada para este episódio."));
    alternatives.current = ranked.slice(1).map((x) => x.stream);
    // A torrent: the current video stops first, then the engine switches to the new torrent
    // (Rust serializes the switch, so the old session's stop can't cancel the new start).
    if (best.stream.kind === "torrent") {
      await api.playerClose().catch(() => {});
      phase(t("Conectando ao torrent…"));
      await api.torrentPrepare(best.stream.key);
    }
    if (cancel.cancelled) return;
    phase(t("Abrindo…"));
    const ok = await startPlayback(best.stream, video, null);
    if (!ok) throw new Error(player.error ?? t("Falha ao reproduzir:"));
    // Details follows the new episode only after it plays (its source list asks the add-ons
    // again, which would replace the source keys used above).
    setSeason(video.season);
    setFromStart(true);
  }

  const play = (stream: StreamEntry, prepared = false, addonName?: string, alts?: StreamEntry[]) => {
    if (!data) return;
    if (addonName) lastAddon.current = addonName;
    if (alts) alternatives.current = alts;
    preferredRes.current = qualityOf(stream, runtimeMinutes(data.meta.runtime)).resolution || preferredRes.current;
    if (stream.kind === "torrent" && !prepared) {
      setTorrent(stream);
      return;
    }
    const video = selected && selected !== "movie" ? selected : null;
    void startPlayback(stream, video, resumeAt !== null ? resumeAt / 1000 : null);
  };

  if (error) {
    return (
      <div className="screen-message">
        <button className="back" onClick={onBack} aria-label={t("Voltar")}><BackIcon /></button> {t("Não foi possível abrir os detalhes:")} {error}
      </div>
    );
  }
  if (!data) return <div className="screen-message">{t("Carregando detalhes…")}</div>;
  const m = data.meta;
  const movieEntry = entryFor("movie");
  const resumeVideo = progress?.resume ? m.videos.find((v) => v.season === progress.resume!.season && v.episode === progress.resume!.episode) : undefined;

  const animeTitle = /^(kitsu|mal|anilist):/.test(m.id) || m.contentType === "anime" || m.genres.some((g) => /anime/i.test(g)) || document.documentElement.dataset.mode === "anime";
  return (
    <div className="details" data-id={m.id} data-content-type={m.contentType}>
      <div className="details-backdrop" style={m.background ? { backgroundImage: `url("${m.background}")` } : undefined} />
      <div className="details-body">
        <button className="back" onClick={onBack} aria-label={t("Voltar")}><BackIcon /></button>
        <div className={`details-layout ${selected ? "with-sources" : ""}`}>
        <div className="details-main">
        <div className="details-head">
          {m.poster && <img className="details-poster" src={m.poster} alt="" />}
          <div className="details-info">
            {m.logo ? <img className="details-logo" src={m.logo} alt={m.name} /> : <h1>{m.name}</h1>}
            <div className="title-meta">
              {[m.releaseInfo, isSeries && data.seasons.filter((x) => x > 0).length > 0 ? t("{n} temporada(s)", { n: data.seasons.filter((x) => x > 0).length }) : null, m.runtime].filter(Boolean).map((v, i) => <span key={i}>{v}</span>)}
              {m.ageRating && <span className="age-badge">{m.ageRating}</span>}
            </div>
            <Ratings id={m.id} contentType={m.contentType} name={m.name} imdb={m.imdbRating} anime={animeTitle} onExtras={setExtras} />
            {m.genres.length > 0 && <div className="chips">{m.genres.map((g) => <span key={g} className="chip">{g}</span>)}</div>}
            {m.description && <p className="details-desc">{m.description}</p>}
            <dl className="credits">
              {m.director.length > 0 && <div><dt>{t("Direção")}</dt><dd>{m.director.join(", ")}</dd></div>}
              {extras && extras.studios.length > 0 && <div><dt>{t("Estúdio")}</dt><dd>{extras.studios.join(", ")}</dd></div>}
              {extras && extras.producers.length > 0 && <div><dt>{t("Produção")}</dt><dd>{extras.producers.join(", ")}</dd></div>}
              {extras?.network && <div><dt>{t("Emissora")}</dt><dd>{extras.network}</dd></div>}
            </dl>
            <div className="details-actions">
              {!isSeries && (movieEntry?.inProgress ? (
                <>
                  <button className="primary" data-testid="watch" onClick={() => choose("movie")}><PlayIcon size={16} /> {t("Continuar de")} {clock(movieEntry.positionMs)}</button>
                  <button className="chip" data-testid="watch-from-start" onClick={() => choose("movie", true)}>{t("Assistir do início")}</button>
                </>
              ) : (
                <button className="primary" data-testid="watch" onClick={() => choose("movie", true)}><PlayIcon size={16} /> {t("Assistir")}</button>
              ))}
              {isSeries && resumeVideo && progress?.resume && (
                <button className="primary" data-testid="resume-episode" onClick={() => { setSeason(resumeVideo.season); choose(resumeVideo); }}>
                  <PlayIcon size={16} /> {t("Continuar")} {episodeCode(progress.resume)} · {clock(progress.resume.positionMs)}
                </button>
              )}
              {data.trailer && (
                <button className="chip" data-testid="watch-trailer" disabled={trailerBusy} onClick={() => void playTrailer()}>
                  {trailerBusy ? t("Carregando trailer…") : <><PlayRingIcon size={16} /> {t("Assistir trailer")}</>}
                </button>
              )}
              <FavoriteButton item={libraryItemFromDetails(m)} variant="pill" />
            </div>
            {!isSeries && movieEntry && (
              <div className="muted small" data-testid="movie-progress">
                {movieEntry.completed ? <><CheckIcon size={14} /> {t("Assistido")}</> : [t("{time} assistidos", { time: clock(movieEntry.positionMs) }), remaining(movieEntry)].filter(Boolean).join(" · ")}
              </div>
            )}
            <div className="muted small">{t("Detalhes por")} {data.addonName}</div>
            <dl className="facts">
              {(
                [
                  [t("Classificação"), m.ageRating],
                  [t("Situação"), m.status],
                  [t("Roteiro"), m.writer.join(", ")],
                  [t("País"), m.country],
                  [t("Idioma"), m.language],
                  [t("Prêmios"), m.awards],
                  [t("Site"), m.website],
                ] as const
              )
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="fact"><dt>{k}</dt><dd>{v}</dd></div>
                ))}
            </dl>
          </div>
        </div>

        {player.error && <div className="row-error">{t("Falha ao reproduzir:")} {player.error}</div>}

        {isSeries && (
          <section className="details-section">
            <div className="season-tabs" role="tablist">
              {data.seasons.map((s) => (
                <button key={s} role="tab" aria-selected={season === s} className={`chip ${season === s ? "active" : ""}`} onClick={() => setSeason(s)}>
                  {s === 0 ? t("Especiais") : t("Temporada {s}", { s: s })}
                </button>
              ))}
            </div>
            <div className="episodes">
              {episodes.map((v) => {
                const e = entryFor(v);
                return (
                  <button key={v.id} className={`episode ${selected !== "movie" && selected?.id === v.id ? "active" : ""}`} onClick={() => choose(v)} data-episode={`${v.season}:${v.episode}`}>
                    <div className="episode-thumb">
                      {v.thumbnail && <img src={v.thumbnail} alt="" loading="lazy" decoding="async" />}
                      {e && !e.completed && e.fraction > 0 && <div className="progress"><div style={{ width: `${Math.max(2, e.fraction * 100)}%` }} /></div>}
                    </div>
                    <div className="episode-text">
                      <div className="episode-title">{episodeLabel(v)} · {v.title}</div>
                      {v.released && <div className="muted small">{v.released.slice(0, 10)}</div>}
                      {e && (
                        <div className="small episode-progress" data-testid="episode-progress">
                          {e.completed ? <><CheckIcon size={14} /> {t("Assistido")}</> : [t("{time} assistidos", { time: clock(e.positionMs) }), remaining(e)].filter(Boolean).join(" · ")}
                        </div>
                      )}
                      {v.overview && <div className="episode-overview">{v.overview}</div>}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {m.cast.length > 0 && (
          <section className="details-section">
            <h2>{t("Elenco")}</h2>
            <div className="cast">
              {m.cast.slice(0, 30).map((p) => (
                <div key={`${p.name}-${p.role ?? ""}`} className="person">
                  <div className="person-photo">{p.photo ? <img src={p.photo} alt="" loading="lazy" /> : p.name.slice(0, 1)}</div>
                  <div className="small">{p.name}</div>
                  {p.role && <div className="muted small">{p.role}</div>}
                </div>
              ))}
            </div>
          </section>
        )}
        </div>

        {selected && (
          <aside className="sources-panel" ref={sources} aria-label={t("Fontes")} data-testid="sources-panel">
            <header className="sources-header">
              <div>
                <h2>{t("Fontes")}</h2>
                <div className="muted small">
                  {selected === "movie" ? m.name : `${episodeLabel(selected)} · ${selected.title}`}
                  {resumeAt !== null && <span data-testid="resume-note"> {t("· continua de")} {clock(resumeAt)}</span>}
                </div>
              </div>
              <button className="icon-btn" aria-label={t("Fechar fontes")} onClick={() => setSelected(null)}><CloseIcon size={16} /></button>
            </header>
            <div className="sources-body">
              <StreamList contentType={m.contentType} id={selected === "movie" ? m.id : selected.id} runtime={m.runtime} onPlay={(s, addon, alts) => play(s, false, addon, alts)} />
            </div>
          </aside>
        )}
        </div>
      </div>
      {torrent && (
        <TorrentStart
          stream={torrent}
          onCancel={() => setTorrent(null)}
          onReady={() => {
            const s = torrent;
            setTorrent(null);
            play(s, true);
          }}
        />
      )}
    </div>
  );
}
