// Sources of one title/episode, asked to the addons only when shown. Direct and torrent (P2P)
// streams play in the app's player; the other kinds are listed with the reason they cannot play
// yet (no fake buttons).
//
// Lumora: every source gets quality badges (resolution, native/upscaled, HDR, codec, source,
// size, bitrate). Sources are sorted best first inside each add-on, a "Best quality" button plays
// the best source of all add-ons, and a filter keeps only 4K or only FHD.

import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import type { StreamEntry, StreamGroup, StreamKind } from "../types";
import { t } from "../i18n";
import { rankStreams, resolutionLabel, runtimeMinutes, sizeLabel, type Quality } from "../quality";
import { SparkIcon } from "./Icons";
import { RichText } from "./RichText";

const PENDING: Record<Exclude<StreamKind, "direct" | "torrent">, string> = {
  debrid: t("Debrid — ainda não suportado nesta versão"),
  external: t("Link externo — abre fora do player"),
  youTube: t("YouTube — ainda não suportado nesta versão"),
};

type Filter = "all" | "2160" | "1080";

interface Props {
  contentType: string;
  id: string;
  runtime?: string | null;
  /** `alternatives`: the other playable sources, best first (for "try the next source"). */
  onPlay(stream: StreamEntry, addonName?: string, alternatives?: StreamEntry[]): void;
}

function Badges({ q }: { q: Quality }) {
  const res = resolutionLabel(q.resolution);
  return (
    <span className="q-badges">
      {res && <span className={`q-badge res-${q.resolution}`}>{res}</span>}
      {q.native && <span className="q-badge native">{t("Nativo")}</span>}
      {q.suspicious && <span className="q-badge fake" title={t("Marcado como alta resolução, mas é upscale ou tem bitrate baixo demais.")}>{q.upscaled ? t("Upscale") : t("Bitrate baixo")}</span>}
      {q.hdr && <span className="q-badge hdr">{q.hdr === "DV" ? "Dolby Vision" : q.hdr}</span>}
      {q.source && <span className="q-badge">{q.source}</span>}
      {q.codec && <span className="q-badge">{q.codec}</span>}
      {q.sizeBytes && <span className="q-badge">{sizeLabel(q.sizeBytes)}</span>}
      {q.seeders !== null && <span className={`q-badge ${q.seeders < 8 ? "fake" : q.seeders >= 40 ? "native" : ""}`}>{q.seeders} {t("seeders")}</span>}
      {q.mbps !== null && <span className="q-badge rate">{q.mbps.toFixed(q.mbps < 10 ? 1 : 0)} Mb/s</span>}
    </span>
  );
}

export function StreamList({ contentType, id, runtime, onPlay }: Props) {
  const [groups, setGroups] = useState<StreamGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    let cancelled = false;
    setGroups(null);
    setError(null);
    api.streams(contentType, id).then(
      (g) => !cancelled && setGroups(g),
      (e) => !cancelled && setError(errorText(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [contentType, id]);

  const minutes = runtimeMinutes(runtime);
  const ranked = useMemo(
    () => (groups ?? []).map((g) => ({ group: g, items: rankStreams(g.streams, minutes) })),
    [groups, minutes],
  );
  const playableRanked = useMemo(
    () => ranked.flatMap((g) => g.items.map((x) => ({ ...x, addon: g.group.addonName }))).filter(({ stream }) => stream.kind === "direct" || stream.kind === "torrent").sort((a, b) => b.q.score - a.q.score),
    [ranked],
  );
  const best = playableRanked[0] ?? null;
  const others = (key: string) => playableRanked.filter((x) => x.stream.key !== key).map((x) => x.stream);

  if (error) return <div className="row-error">{t("Falha ao buscar fontes:")} {error}</div>;
  if (!groups) return <div className="muted">{t("Buscando fontes nos addons…")}</div>;
  if (!groups.length) return <div className="muted">{t("Nenhum addon instalado fornece fontes para este título.")}</div>;

  const keep = (q: Quality) => filter === "all" || (filter === "2160" ? q.resolution === 2160 : q.resolution === 1080);

  return (
    <div className="streams">
      {best && (
        <div className="best-pick">
          <button className="primary" onClick={() => onPlay(best.stream, best.addon, others(best.stream.key))} data-testid="play-best">
            <SparkIcon size={16} /> {t("Melhor qualidade")}
          </button>
          <Badges q={best.q} />
        </div>
      )}
      <div className="quality-filter" role="radiogroup" aria-label={t("Filtrar por qualidade")}>
        {(["all", "2160", "1080"] as const).map((f) => (
          <button key={f} role="radio" aria-checked={filter === f} className={`chip ${filter === f ? "active" : ""}`} onClick={() => setFilter(f)}>
            {f === "all" ? t("Todas") : f === "2160" ? "4K" : "FHD"}
          </button>
        ))}
      </div>
      {ranked.map(({ group, items }) => {
        const shown = items.filter(({ q }) => keep(q));
        return (
          <div key={group.addonName} className="stream-group">
            <div className="stream-group-title">
              {group.addonName}
              <span className="muted small"> · {group.error ? t("erro: {e}", { e: group.error }) : t("{n} fonte(s)", { n: shown.length })}</span>
            </div>
            {shown.map(({ stream: s, q }) => {
              const playable = s.kind === "direct" || s.kind === "torrent";
              return (
                <button key={s.key} className={`stream ${best?.stream.key === s.key ? "best" : ""}`} data-kind={s.kind} disabled={!playable} onClick={() => playable && onPlay(s, group.addonName, others(s.key))}>
                  <span className="stream-name">{s.name ? <RichText text={s.name} /> : t("Fonte")}{s.kind === "torrent" && <span className="stream-tag">P2P</span>}</span>
                  <Badges q={q} />
                  <span className="stream-desc"><RichText text={s.description} /></span>
                  {!playable && <span className="stream-pending">{PENDING[s.kind as Exclude<StreamKind, "direct" | "torrent">]}</span>}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
