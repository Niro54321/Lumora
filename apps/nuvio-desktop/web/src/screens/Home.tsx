// Home: hero + catalog rows from the enabled addons, in the user's saved order (Rust applies the
// original's home settings). Rows load lazily as they approach the viewport.

import { useCallback, useEffect, useState } from "react";
import { api, dataEpoch, errorText, onDataEpoch } from "../api";
import { CatalogRow } from "../components/CatalogRow";
import { ContinueWatchingRow } from "../components/ContinueWatching";
import type { HistoryEntry, HomeRow, HomeView, MetaPreview } from "../types";
import { t } from "../i18n";
import { ANIME_ADDON, rowsFor, type ProfileMode } from "../profileMode";
import { HeroCarousel } from "../components/HeroCarousel";

interface Props {
  mode: ProfileMode;
  onOpen(item: MetaPreview): void;
  onResume(entry: HistoryEntry): void;
}

const LATEST = /airing|latest|new|recent|season|ongoing|release|novos|lançamentos/i;

let viewCache: HomeView | null = null;
// Rows depend on the profile's addons and Home settings.
onDataEpoch(() => {
  viewCache = null;
});

export function Home({ mode, onOpen, onResume }: Props) {
  const [view, setView] = useState<HomeView | null>(viewCache);
  const [error, setError] = useState<string | null>(null);
  const [slides, setSlides] = useState<MetaPreview[]>([]);
  const [generation, setGeneration] = useState(0);
  const [installing, setInstalling] = useState<string | null>(null);
  const picked = view ? rowsFor(mode, view.rows) : null;
  const rows = picked?.rows ?? null;
  const top = picked?.top ?? null;

  // Settings → Início changes (order, visibility, titles, hero, unreleased) reload the rows.
  useEffect(
    () =>
      api.onHomeSettingsChanged(() => {
        viewCache = null;
        setSlides([]);
        setGeneration((g) => g + 1);
      }),
    [],
  );

  useEffect(() => {
    if (viewCache) return;
    const epoch = dataEpoch();
    api.homeRows().then(
      (v) => {
        if (epoch !== dataEpoch()) return; // answer for the previous profile/addons
        viewCache = v;
        setView(v);
      },
      (e) => setError(errorText(e)),
    );
  }, [generation]);

  // Hero: the newest titles (a "latest / airing / new" catalog when the profile has one, else the
  // weekly top, else the first row), up to 8 with wide artwork.
  const heroRow = picked ? picked.rows.find((r) => LATEST.test(`${r.catalogId} ${r.title}`)) ?? top ?? picked.rows[0] ?? null : null;
  useEffect(() => {
    if (!heroRow || !view?.heroEnabled) return;
    let live = true;
    api.catalogPage(heroRow.key, null).then(
      (page) => {
        if (!live) return;
        const seen = new Set<string>();
        setSlides(page.items.filter((i) => (i.landscapePoster || i.banner) && !seen.has(i.id) && seen.add(i.id)).slice(0, 8));
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [heroRow?.key, view?.heroEnabled, generation]);
  // Tells the start screen that Home can be shown (rows known and the hero ready, or 4 s later).
  useEffect(() => {
    if (!view) return;
    const ready = () => window.dispatchEvent(new Event("lumora-home-ready"));
    if (slides.length > 0 || !view.heroEnabled || !view.rows.length) {
      ready();
      return;
    }
    const id = window.setTimeout(ready, 4000);
    return () => window.clearTimeout(id);
  }, [view, slides.length]);
  const onLoaded = useCallback((_: HomeRow, items: MetaPreview[]) => {
    setSlides((current) => (current.length ? current : items.filter((i) => i.landscapePoster || i.banner).slice(0, 8)));
  }, []);

  if (error) {
    window.dispatchEvent(new Event("lumora-home-ready"));
    return <div className="screen-message">{t("Não foi possível ler os addons:")} {error}</div>;
  }
  if (!rows) return <div className="screen-message">{t("Carregando catálogos…")}</div>;
  if (!rows.length && !top) {
    if (mode === "anime") {
      const install = async () => {
        setInstalling(t("Instalando…"));
        try {
          const preview = await api.addonPreview(ANIME_ADDON);
          await api.addonInstall(preview.key, false);
          setInstalling(null);
        } catch (e) {
          setInstalling(errorText(e));
        }
      };
      return (
        <div className="screen-message empty-mode">
          <h2>{t("Nenhum catálogo de anime ainda")}</h2>
          <p className="muted">{t("Este perfil mostra só anime. Instale um addon de catálogo de anime (por exemplo Anime Kitsu) para preencher a tela.")}</p>
          <button className="primary" onClick={() => void install()} disabled={installing === t("Instalando…")}>{t("Instalar Anime Kitsu")}</button>
          {installing && <span className="muted small">{installing}</span>}
        </div>
      );
    }
    return <div className="screen-message">{t("Nenhum catálogo disponível. Ative ou adicione um addon em Configurações → Addons para ver catálogos na tela inicial.")}</div>;
  }

  return (
    <div className="home">
      {view?.heroEnabled && slides.length > 0 && <HeroCarousel slides={slides} anime={mode === "anime"} onOpen={onOpen} />}
      <ContinueWatchingRow onResume={onResume} />
      {top && <CatalogRow key={`${generation}:top:${top.key}`} row={top} ranked title={mode === "anime" ? t("Os animes mais vistos da semana") : t("Mais vistos da semana")} onOpen={onOpen} onLoaded={onLoaded} />}
      {rows.map((row) => (
        <CatalogRow key={`${generation}:${row.key}`} row={row} onOpen={onOpen} onLoaded={onLoaded} />
      ))}
    </div>
  );
}
