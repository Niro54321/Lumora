// Lumora icon set, drawn for this app in place of emoji and text symbols. One family: 24 px grid,
// 1.75 px rounded strokes in `currentColor`, plus a soft duotone layer (the same color at low
// opacity) that gives each icon its "lit from inside" look. Directional icons carry `icon-dir`
// so CSS mirrors them in right-to-left languages.

import type { ReactNode } from "react";

interface P {
  size?: number;
  className?: string;
}

function Svg({ size = 20, className, children }: P & { children: ReactNode }) {
  return (
    <svg
      className={`lu-icon ${className ?? ""}`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Duotone layer: filled shape at low opacity, no stroke. */
const Tone = ({ d, o = 0.22 }: { d: string; o?: number }) => <path d={d} fill="currentColor" stroke="none" opacity={o} />;

const HEART = "M12 20.2s-7.6-4.6-7.6-10.3A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.6 2.5c0 5.7-7.6 10.3-7.6 10.3z";

export const HeartIcon = ({ on, ...p }: P & { on?: boolean }) => (
  <Svg {...p}>
    {on ? <path d={HEART} fill="currentColor" /> : <Tone d={HEART} o={0.12} />}
    <path d={HEART} />
    {on && <path d="M8.2 10.1a2 2 0 0 1 1.9-1.6" stroke="rgba(255,255,255,.75)" />}
  </Svg>
);

const STAR = "m12 3.6 2.5 5.2 5.7.7-4.2 3.9 1.1 5.6L12 16.3 6.9 19l1.1-5.6-4.2-3.9 5.7-.7z";
export const StarIcon = ({ on = true, ...p }: P & { on?: boolean }) => (
  <Svg {...p}>
    {on ? <path d={STAR} fill="currentColor" /> : <Tone d={STAR} />}
    <path d={STAR} />
  </Svg>
);

export const PlayIcon = (p: P) => (
  <Svg {...p}>
    <path d="M8 5.2v13.6a1 1 0 0 0 1.5.9l10.6-6.8a1 1 0 0 0 0-1.7L9.5 4.3A1 1 0 0 0 8 5.2z" fill="currentColor" />
  </Svg>
);

export const PlayRingIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <Tone d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z" o={0.14} />
    <path d="M10 8.6v6.8l5.4-3.4z" fill="currentColor" />
  </Svg>
);

export const CloseIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
  </Svg>
);

export const BackIcon = (p: P) => (
  <Svg {...p} className={`icon-dir ${p.className ?? ""}`}>
    <path d="M19.5 12H5" />
    <path d="M11 5.5 4.5 12l6.5 6.5" />
  </Svg>
);

export const ChevronIcon = ({ dir, ...p }: P & { dir: "left" | "right" | "up" | "down" }) => {
  const d = { left: "M14.5 5.5 8 12l6.5 6.5", right: "M9.5 5.5 16 12l-6.5 6.5", up: "M5.5 14.5 12 8l6.5 6.5", down: "M5.5 9.5 12 16l6.5-6.5" }[dir];
  return (
    <Svg {...p} className={dir === "left" || dir === "right" ? `icon-dir ${p.className ?? ""}` : p.className}>
      <path d={d} />
    </Svg>
  );
};

export const ArrowIcon = ({ dir, ...p }: P & { dir: "up" | "down" }) => (
  <Svg {...p}>
    {dir === "up" ? <><path d="M12 19V5" /><path d="m6 11 6-6 6 6" /></> : <><path d="M12 5v14" /><path d="m6 13 6 6 6-6" /></>}
  </Svg>
);

export const CheckIcon = (p: P) => (
  <Svg {...p}>
    <path d="m4.5 12.5 4.8 4.8L19.5 7" />
  </Svg>
);

export const LockIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="M5.5 11h13v9h-13z" />
    <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    <path d="M12 14.5v2.5" />
  </Svg>
);

export const PencilIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="m15.5 4.5 4 4L9 19H5v-4z" />
    <path d="m15.5 4.5 4 4L9 19H5v-4z" />
    <path d="m13 7 4 4" />
  </Svg>
);

export const GearIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z" o={0.3} />
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2 5.5 5.5" />
    <circle cx="12" cy="12" r="6.6" />
  </Svg>
);

export const TrashIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="M6.5 7.5h11l-1 12.5h-9z" />
    <path d="M4.5 7h15" />
    <path d="M9.5 7V4.5h5V7" />
    <path d="M6.5 7l1 13h9l1-13" />
    <path d="M10.2 11v5.5M13.8 11v5.5" />
  </Svg>
);

export const SubtitleFileIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="M3.5 6.5h17v11h-17z" />
    <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
    <path d="M7 14h4M13 14h4M7 10.5h2M11 10.5h6" />
  </Svg>
);

export const RefreshIcon = (p: P) => (
  <Svg {...p}>
    <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
    <path d="M20 3.8v4.4h-4.4" />
  </Svg>
);

export const CameraIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="M3.5 8h17v11h-17z" />
    <path d="M3.5 8.5a1.5 1.5 0 0 1 1.5-1.5h2.6l1.6-2.5h5.6l1.6 2.5H19a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18z" />
    <circle cx="12" cy="13" r="3.6" />
  </Svg>
);

export const InfoIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z" o={0.14} />
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5" />
    <circle cx="12" cy="7.8" r=".6" fill="currentColor" />
  </Svg>
);

export const KeyboardIcon = (p: P) => (
  <Svg {...p}>
    <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
    <path d="M6 10h.01M9.3 10h.01M12.6 10h.01M15.9 10h.01M18 10h.01M7.5 14.5h9" />
  </Svg>
);

export const SparkIcon = (p: P) => (
  <Svg {...p}>
    <path d="M12 3.5c.6 4.2 2.3 5.9 6.5 6.5-4.2.6-5.9 2.3-6.5 6.5-.6-4.2-2.3-5.9-6.5-6.5 4.2-.6 5.9-2.3 6.5-6.5z" fill="currentColor" opacity=".9" />
    <path d="M18.5 15.5c.2 1.4.8 2 2.2 2.2-1.4.2-2 .8-2.2 2.2-.2-1.4-.8-2-2.2-2.2 1.4-.2 2-.8 2.2-2.2z" fill="currentColor" stroke="none" />
  </Svg>
);

export const FlameIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="M12 21a6 6 0 0 0 6-6c0-4.2-3.4-6.2-4.4-10.5C10.8 6.6 9.7 9 9.6 11.2 8.6 10.5 8 9.6 7.8 8.4 6.6 9.8 6 11.9 6 15a6 6 0 0 0 6 6z" o={0.3} />
    <path d="M12 21a6 6 0 0 0 6-6c0-4.2-3.4-6.2-4.4-10.5C10.8 6.6 9.7 9 9.6 11.2 8.6 10.5 8 9.6 7.8 8.4 6.6 9.8 6 11.9 6 15a6 6 0 0 0 6 6z" />
    <path d="M12 21a2.6 2.6 0 0 1-2.6-2.6c0-1.8 1.6-2.6 2.1-4.4 1.6 1.2 3.1 2.4 3.1 4.4A2.6 2.6 0 0 1 12 21z" fill="currentColor" stroke="none" />
  </Svg>
);

/** Profile type marks: a clapperboard for movies and series, a star-eyed sakura for anime. */
export const ModeIcon = ({ mode, ...p }: P & { mode: "anime" | "cinema" }) =>
  mode === "cinema" ? (
    <Svg {...p}>
      <Tone d="M3.5 10h17v9.5h-17z" />
      <rect x="3.5" y="10" width="17" height="10" rx="2" />
      <path d="m3.6 9.6 15.7-4.3a1 1 0 0 1 1.2.7l.6 2.1L5.4 12.4" />
      <path d="m8 8.4 2.3 2.7M12.6 7.2l2.3 2.7M17.1 6l2.3 2.7" />
      <path d="M10.5 13.3v4.4l3.8-2.2z" fill="currentColor" />
    </Svg>
  ) : (
    <Svg {...p}>
      {[0, 72, 144, 216, 288].map((a) => (
        <path key={a} transform={`rotate(${a} 12 12)`} d="M12 12c-2.2-2-2.5-5-1.2-7.4.4.8 1 1.2 1.2 1.2s.8-.4 1.2-1.2C14.5 7 14.2 10 12 12z" fill="currentColor" fillOpacity=".22" />
      ))}
      <circle cx="12" cy="12" r="2.1" fill="currentColor" stroke="none" />
      <path d="M12 9.2v-.01" />
    </Svg>
  );

/** Marks that replace the emoji add-ons put in source descriptions (people, disk, globe…). */
export const PeersIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="M9 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z" />
    <circle cx="9" cy="8.5" r="3.5" />
    <path d="M2.8 19.5a6.2 6.2 0 0 1 12.4 0" />
    <path d="M15.5 5.3a3.4 3.4 0 0 1 0 6.4M18 14a5.8 5.8 0 0 1 3.2 5.5" />
  </Svg>
);
export const DiskIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="M4 14h16v5.5H4z" />
    <path d="M4 14 6.5 5.5h11L20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" />
    <path d="M4 14h16" />
    <circle cx="16.5" cy="17" r=".7" fill="currentColor" />
  </Svg>
);
export const GlobeIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.2 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.2-3.5-8.5s1.1-6.1 3.5-8.5z" />
  </Svg>
);
export const BoltIcon = (p: P) => (
  <Svg {...p}>
    <path d="M13.5 2.8 5 13.5h6l-1 7.7 8.5-10.7h-6z" fill="currentColor" fillOpacity=".25" />
  </Svg>
);
export const FilmIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="M4 5h16v14H4z" o={0.14} />
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <path d="M7.5 4.5v15M16.5 4.5v15M3.5 9h4M3.5 15h4M16.5 9h4M16.5 15h4" />
  </Svg>
);
export const SpeakerIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" fillOpacity=".22" />
    <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
  </Svg>
);
export const ClockIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);
export const BoxIcon = (p: P) => (
  <Svg {...p}>
    <Tone d="M4 8l8-4.5L20 8v8.5L12 21l-8-4.5z" o={0.14} />
    <path d="M4 8l8-4.5L20 8v8.5L12 21l-8-4.5z" />
    <path d="M4 8l8 4.5L20 8M12 12.5V21" />
  </Svg>
);

/** Player bar: subtitles, audio tracks, episodes, next episode, settings sliders. */
export const SubtitlesIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <path d="M10.5 10.2a2.3 2.3 0 1 0 0 3.6M17 10.2a2.3 2.3 0 1 0 0 3.6" />
  </Svg>
);
export const AudioTracksIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 12h1.5M7.5 8v8M11 5v14M14.5 9v6M18 7v10M20.5 12H20" />
  </Svg>
);
export const EpisodesIcon = (p: P) => (
  <Svg {...p}>
    <rect x="7" y="7" width="13" height="12" rx="2" />
    <path d="M4 15.5V6a2 2 0 0 1 2-2h9.5" />
    <path d="M12 11.2v4l3.3-2z" fill="currentColor" />
  </Svg>
);
export const NextIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6 5.5v13l9.5-6.5z" fill="currentColor" />
    <path d="M18.5 5.5v13" strokeWidth="2.2" />
  </Svg>
);
export const SlidersIcon = (p: P) => (
  <Svg {...p}>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </Svg>
);
export const SparkAiIcon = (p: P) => (
  <Svg {...p}>
    <path d="M10 3.5c.5 3.6 2 5.1 5.6 5.6-3.6.5-5.1 2-5.6 5.6-.5-3.6-2-5.1-5.6-5.6 3.6-.5 5.1-2 5.6-5.6z" fill="currentColor" fillOpacity=".25" />
    <path d="M17.5 13.5c.3 1.9 1.1 2.7 3 3-1.9.3-2.7 1.1-3 3-.3-1.9-1.1-2.7-3-3 1.9-.3 2.7-1.1 3-3z" fill="currentColor" stroke="none" />
  </Svg>
);
