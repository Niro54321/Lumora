// Home hero: the newest titles of the profile's catalogs, one after another (7 s each, paused
// while the mouse is over it), with arrows, dots, a slow zoom on the artwork and the text
// rising in for each slide. Direction follows the language (right-to-left in Arabic).

import { useCallback, useEffect, useRef, useState } from "react";
import type { MetaPreview } from "../types";
import { t, rtl } from "../i18n";
import { ChevronIcon, PlayIcon } from "./Icons";
import { Ratings } from "./Ratings";

interface Props {
  slides: MetaPreview[];
  anime: boolean;
  onOpen(item: MetaPreview): void;
}

const INTERVAL = 7000;

export function HeroCarousel({ slides, anime, onOpen }: Props) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const timer = useRef(0);
  const count = slides.length;

  const go = useCallback((next: number) => setIndex(((next % count) + count) % count), [count]);

  useEffect(() => {
    if (paused || count < 2) return;
    timer.current = window.setTimeout(() => go(index + 1), INTERVAL);
    return () => window.clearTimeout(timer.current);
  }, [index, paused, count, go]);

  useEffect(() => setIndex(0), [count]);

  if (!count) return null;
  const s = slides[Math.min(index, count - 1)];
  const art = (m: MetaPreview) => m.landscapePoster ?? m.banner ?? m.poster ?? "";

  return (
    <section className="hero-carousel" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} aria-roledescription="carousel">
      {slides.map((m, i) => (
        <div key={m.id} className={`hero-slide ${i === index ? "active" : ""}`} aria-hidden={i !== index}>
          <img src={art(m)} alt="" draggable={false} loading={i === 0 ? "eager" : "lazy"} />
        </div>
      ))}
      <div className="hero-veil" />
      <div className="hero-content" key={s.id}>
        {s.logo ? <img className="hero-logo" src={s.logo} alt={s.name} /> : <h1>{s.name}</h1>}
        <div className="hero-meta">
          <Ratings id={s.id} contentType={s.contentType} name={s.name} imdb={s.imdbRating} anime={anime} />
          {[s.releaseInfo, ...s.genres.slice(0, 3)].filter(Boolean).map((v, i) => (
            <span key={i} className="hero-chip">{v}</span>
          ))}
        </div>
        {s.description && <p className="hero-desc">{s.description}</p>}
        <div className="hero-actions">
          <button className="primary" onClick={() => onOpen(s)}>
            <PlayIcon size={16} /> {t("Ver detalhes")}
          </button>
        </div>
      </div>
      {count > 1 && (
        <>
          <button className="hero-arrow prev" aria-label={t("Anterior")} onClick={() => go(index + (rtl ? 1 : -1))}><ChevronIcon dir="left" size={22} /></button>
          <button className="hero-arrow next" aria-label={t("Próximo")} onClick={() => go(index + (rtl ? -1 : 1))}><ChevronIcon dir="right" size={22} /></button>
          <div className="hero-dots" role="tablist">
            {slides.map((m, i) => (
              <button
                key={m.id}
                role="tab"
                aria-selected={i === index}
                aria-label={m.name}
                className={`hero-dot ${i === index ? "active" : ""} ${paused ? "paused" : ""}`}
                onClick={() => go(i)}
                style={{ ["--dur" as string]: `${INTERVAL}ms` }}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
