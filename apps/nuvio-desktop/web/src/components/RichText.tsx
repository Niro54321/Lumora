// Add-on text (source names and descriptions) with its emoji swapped for Lumora icons, and flag
// emoji turned into small language/country tags. Anything not recognised is shown as plain text.

import { Fragment, type ReactNode } from "react";
import { BoltIcon, BoxIcon, ClockIcon, DiskIcon, FilmIcon, GearIcon, GlobeIcon, PeersIcon, SpeakerIcon, StarIcon, CheckIcon } from "./Icons";

const ICONS: [RegExp, () => ReactNode][] = [
  [/^(👤|👥|🧑|🌱)$/u, () => <PeersIcon size={13} />],
  [/^(💾|📁|🗂️?|💿|📀)$/u, () => <DiskIcon size={13} />],
  [/^(⚙️?|🛠️?|🔧)$/u, () => <GearIcon size={13} />],
  [/^(🌐|🌍|🌎|🌏|🗣️?)$/u, () => <GlobeIcon size={13} />],
  [/^(⚡|🚀|⚡️)$/u, () => <BoltIcon size={13} />],
  [/^(🎞️?|🎬|📺|🎥|📽️?)$/u, () => <FilmIcon size={13} />],
  [/^(🔊|🔉|🎧|🎵|🎶)$/u, () => <SpeakerIcon size={13} />],
  [/^(⏱️?|⏰|🕒|⌛|⏳)$/u, () => <ClockIcon size={13} />],
  [/^(📦|🧲|🔗)$/u, () => <BoxIcon size={13} />],
  [/^(⭐|🌟|✨)$/u, () => <StarIcon size={13} />],
  [/^(✅|✔️?|☑️?)$/u, () => <CheckIcon size={13} />],
];

const TOKEN = /(\p{Regional_Indicator}{2}|\p{Extended_Pictographic}️?(?:‍\p{Extended_Pictographic}️?)*)/u;

function flag(pair: string): string {
  return [...pair].map((c) => String.fromCharCode((c.codePointAt(0) ?? 0) - 0x1f1e6 + 65)).join("");
}

export function RichText({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  const parts = text.split(new RegExp(TOKEN.source, "gu"));
  return (
    <>
      {parts.map((part, i) => {
        if (!part) return null;
        if (/^\p{Regional_Indicator}{2}$/u.test(part)) return <span key={i} className="rt-flag">{flag(part)}</span>;
        if (TOKEN.test(part)) {
          const hit = ICONS.find(([re]) => re.test(part));
          return hit ? <span key={i} className="rt-icon">{hit[1]()}</span> : null;
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}
