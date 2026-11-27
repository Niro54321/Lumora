// Language codes from add-ons and media files (ISO 639-2 "ara"/"eng", names "Arabic",
// regions "pt-BR") → one normalized code, and its name in the interface language.

import { lang, locale, t } from "./i18n";

const THREE: Record<string, string> = {
  ara: "ar", eng: "en", spa: "es", por: "pt", pob: "pt-BR", fre: "fr", fra: "fr", ger: "de", deu: "de", ita: "it",
  jpn: "ja", kor: "ko", chi: "zh", zho: "zh", zht: "zh-TW", zhs: "zh-CN", rus: "ru", tur: "tr", pol: "pl", dut: "nl",
  nld: "nl", swe: "sv", nor: "no", dan: "da", fin: "fi", gre: "el", ell: "el", heb: "he", hin: "hi", ind: "id",
  may: "ms", msa: "ms", tha: "th", vie: "vi", ukr: "uk", cze: "cs", ces: "cs", hun: "hu", rum: "ro", ron: "ro",
  per: "fa", fas: "fa", urd: "ur", ben: "bn", tam: "ta", tel: "te", bul: "bg", hrv: "hr", srp: "sr", slv: "sl",
  slo: "sk", slk: "sk", lit: "lt", lav: "lv", est: "et", fil: "tl", tgl: "tl", cat: "ca", baq: "eu", eus: "eu",
  glg: "gl", ice: "is", isl: "is", mal: "ml", mar: "mr", kan: "kn", und: "und",
};

const nameIn = (() => {
  try {
    return new Intl.DisplayNames([locale], { type: "language" });
  } catch {
    return null;
  }
})();
const nameEn = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" });
  } catch {
    return null;
  }
})();

/** Reverse lookup of English language names ("Arabic" → "ar"). */
const BY_NAME = new Map<string, string>();
for (const c of new Set(Object.values(THREE))) {
  try {
    const n = nameEn?.of(c);
    if (n) BY_NAME.set(n.toLowerCase(), c);
  } catch {
    /* skip */
  }
}

export function normLang(raw: string | null | undefined): string {
  if (!raw) return "und";
  const v = raw.trim().replace("_", "-");
  const low = v.toLowerCase();
  if (THREE[low]) return THREE[low];
  if (/^pt-br$|brazil/i.test(low)) return "pt-BR";
  if (/^[a-z]{2}(-[a-z0-9]{2,4})?$/i.test(v)) return low.length === 2 ? low : low.slice(0, 2) + v.slice(2).toUpperCase();
  const byName = BY_NAME.get(low.replace(/\s*\(.*\)$/, ""));
  return byName ?? "und";
}

export function langName(code: string): string {
  if (code === "und") return t("Desconhecido");
  try {
    return nameIn?.of(code) ?? code;
  } catch {
    return code;
  }
}

export function langNameEnglish(code: string): string {
  try {
    return nameEn?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** Language of subtitles and AI translation, chosen by the user (default: the interface language). */
const SUB_KEY = "lumora.subLang";
export function subtitleLang(): string {
  try {
    const v = localStorage.getItem(SUB_KEY);
    if (v) return v;
  } catch {
    /* default */
  }
  return lang === "pt" ? "pt-BR" : lang;
}
export function setSubtitleLang(code: string) {
  try {
    localStorage.setItem(SUB_KEY, code);
  } catch {
    /* ignore */
  }
}
export const SUB_LANG_CHOICES = ["ar", "en", "es", "pt-BR", "fr", "de", "it", "tr", "ru", "ja", "ko", "zh", "hi", "id", "ur", "fa"];

export function sameLang(a: string, b: string): boolean {
  return a.split("-")[0] === b.split("-")[0];
}
