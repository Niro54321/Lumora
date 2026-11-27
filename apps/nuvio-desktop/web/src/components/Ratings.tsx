// IMDb and MyAnimeList scores as two small marks (drawn here, not the services' logos).

import { useEffect, useState } from "react";
import { extrasFor, type Extras } from "../extras";

interface Props {
  id: string;
  contentType: string;
  name: string;
  imdb: string | null | undefined;
  anime: boolean;
  /** Called with the fetched facts (studios, network) for the details page. */
  onExtras?(x: Extras): void;
}

export function Ratings({ id, contentType, name, imdb, anime, onExtras }: Props) {
  const [x, setX] = useState<Extras | null>(null);
  useEffect(() => {
    let live = true;
    setX(null);
    extrasFor({ id, contentType, name, anime }).then((v) => {
      if (!live) return;
      setX(v);
      onExtras?.(v);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, contentType, name, anime]);
  const imdbScore = imdb && Number(imdb) > 0 ? Number(imdb).toFixed(1) : null;
  if (!imdbScore && !x?.malScore) return null;
  return (
    <span className="ratings">
      {imdbScore && (
        <span className="rate rate-imdb" title="IMDb">
          <b>IMDb</b>
          {imdbScore}
        </span>
      )}
      {x?.malScore != null && (
        <span className="rate rate-mal" title="MyAnimeList">
          <b>MAL</b>
          {x.malScore.toFixed(1)}
        </span>
      )}
    </span>
  );
}
