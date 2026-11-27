// Interface language (Arabic, English, Spanish, Portuguese). Source strings are the original
// Portuguese texts; `strings.ts` holds the other three languages. The choice is stored per
// computer and applied by reloading the interface (every screen and module reads it once).

import { STRINGS } from "./strings";

export type Lang = "ar" | "en" | "es" | "pt";
export const LANGS: { code: Lang; name: string }[] = [
  { code: "ar", name: "العربية" },
  { code: "en", name: "English" },
  { code: "es", name: "Español" },
  { code: "pt", name: "Português" },
];
const KEY = "lumora.lang";
const COLUMN: Record<Exclude<Lang, "pt">, number> = { en: 0, ar: 1, es: 2 };

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "ar" || saved === "en" || saved === "es" || saved === "pt") return saved;
  } catch {
    /* storage unavailable: fall back to the system language */
  }
  const sys = (navigator.language || "en").slice(0, 2).toLowerCase();
  return sys === "ar" || sys === "es" || sys === "pt" ? sys : "en";
}

export const lang: Lang = detect();
export const rtl = lang === "ar";

document.documentElement.lang = lang;
document.documentElement.dir = rtl ? "rtl" : "ltr";

export function setLang(next: Lang) {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* ignore */
  }
}

/** Translates a source (Portuguese) string; `{name}` placeholders take `vars[name]`. */
export function t(source: string, vars?: Record<string, unknown>): string {
  let out = source;
  if (lang !== "pt") {
    const row = STRINGS[source];
    if (row) out = row[COLUMN[lang]] || source;
  }
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k] ?? "") : m));
  return out;
}

/** Locale for dates and numbers. */
export const locale = lang === "ar" ? "ar-u-nu-latn" : lang === "pt" ? "pt-BR" : lang;
