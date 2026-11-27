// Settings of the active profile. Only options that NextGen applies for real are shown; each one
// is saved through Rust (`settings_set`, validated into the original's ranges) and read back.
// The original's other settings pages are listed under "Ainda não disponível" (no controls).

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AccountLine as AccountIcon, AddonsLine as AddonsIcon, AudioLine as AudioIcon, HomeLine as HomeIcon, P2pLine as P2pIcon,
  PendingLine as PendingIcon, PlaybackLine as PlaybackIcon, ProfileDataLine as ProfileDataIcon, SubtitlesLine as SubtitlesIcon, UpdatesLine as UpdatesIcon,
} from "../components/SidebarIcons";
import { api, errorText } from "../api";
import { AccountPanel } from "../components/AccountPanel";
import { AddonsManager } from "../components/AddonsManager";
import { checkForUpdates, installUpdate, useUpdates } from "../updates";
import { Avatar } from "../components/ProfileMenu";
import { LANGUAGES } from "../languages";
import { P2P_CONSENT_TEXT, megabytes } from "../components/TorrentStart";
import type { CatalogChoice, P2pCacheName, P2pProfileName, P2pSettings, PlayerSettings, ProfileSettings, ResizeModeName, SettingsView, SubtitleSettings } from "../types";
import { LANGS, lang, locale, setLang, t, type Lang } from "../i18n";
import { profileMode, setProfileMode, type ProfileMode } from "../profileMode";
import { ModeIcon, SparkAiIcon } from "../components/Icons";
import { AiSettings } from "../components/AiSettings";
import { SUB_LANG_CHOICES, langName, setSubtitleLang, subtitleLang } from "../langcodes";
import { setTheme, themeChoice, type ThemeChoice } from "../theme";
import { usePlayer } from "../player/PlayerContext";
import { ArrowIcon, CheckIcon } from "../components/Icons";
import { Logo } from "../components/Logo";

type Section = "language" | "ai" | "account" | "home" | "addons" | "playback" | "p2p" | "audio" | "subtitles" | "data" | "updates" | "pending";

const SECTIONS: { id: Section; label: string; icon: ReactNode }[] = [
  { id: "language", label: t("Idioma e perfil"), icon: <LanguageIcon /> },
  { id: "ai", label: t("Tradução com IA"), icon: <AiIcon /> },
  { id: "account", label: t("Conta"), icon: <AccountIcon /> },
  { id: "home", label: t("Início"), icon: <HomeIcon /> },
  { id: "addons", label: t("Addons"), icon: <AddonsIcon /> },
  { id: "playback", label: t("Reprodução"), icon: <PlaybackIcon /> },
  { id: "p2p", label: t("Torrent / P2P"), icon: <P2pIcon /> },
  { id: "audio", label: t("Áudio"), icon: <AudioIcon /> },
  { id: "subtitles", label: t("Legendas"), icon: <SubtitlesIcon /> },
  { id: "data", label: t("Perfil e dados"), icon: <ProfileDataIcon /> },
  { id: "updates", label: t("Atualizações"), icon: <UpdatesIcon /> },
  { id: "pending", label: t("Ainda não disponível"), icon: <PendingIcon /> },
];

type Status = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; note?: string } | { kind: "error"; message: string };

// ---------- small controls ----------

function Row({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-text">
        <div className="setting-title">{title}</div>
        {description && <div className="muted small">{description}</div>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange(v: boolean): void; label: string }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} className={`switch ${checked ? "on" : ""}`} onClick={() => onChange(!checked)}>
      <span className="knob" />
    </button>
  );
}

function Slider({ value, min, max, onChange, unit, label }: { value: number; min: number; max: number; onChange(v: number): void; unit?: string; label: string }) {
  return (
    <span className="slider">
      <input type="range" min={min} max={max} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
      <output>{value}{unit}</output>
    </span>
  );
}

/** `#AARRGGBB` ⇄ color input (`#rrggbb`) + optional opacity. */
function ColorField({ value, onChange, withOpacity, label }: { value: string; onChange(v: string): void; withOpacity?: boolean; label: string }) {
  const alpha = value.slice(1, 3);
  const rgb = `#${value.slice(3, 9).toLowerCase()}`;
  const opacity = Math.round((parseInt(alpha, 16) / 255) * 100);
  const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, "0").toUpperCase();
  return (
    <span className="color-field">
      <input type="color" value={rgb} aria-label={label} onChange={(e) => onChange(`#${alpha}${e.target.value.slice(1).toUpperCase()}`)} />
      {withOpacity && (
        <Slider label={`${label} — opacidade`} value={opacity} min={0} max={100} unit="%" onChange={(o) => onChange(`#${hex2((o / 100) * 255)}${value.slice(3)}`)} />
      )}
    </span>
  );
}

function LanguageSelect({ value, onChange, special, label }: { value: string | null; onChange(v: string | null): void; special: [string, string][]; label: string }) {
  const known = LANGUAGES.some(([c]) => c.toLowerCase() === (value ?? "").toLowerCase()) || special.some(([c]) => c === (value ?? ""));
  return (
    <select aria-label={label} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      {special.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      {!known && value && <option value={value}>{value}</option>}
      {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{languageName(code, name)}</option>)}
    </select>
  );
}

const displayNames = (() => {
  try {
    return new Intl.DisplayNames([locale], { type: "language" });
  } catch {
    return null;
  }
})();
/** Name of a language code in the interface language (falls back to the original's pt-BR name). */
function languageName(code: string, fallback: string): string {
  if (lang === "pt") return fallback;
  try {
    return displayNames?.of(code) ?? fallback;
  } catch {
    return fallback;
  }
}

function AiIcon() {
  return <SparkAiIcon size={28} />;
}

function LanguageIcon() {
  return (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.2 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.2-3.5-8.5s1.1-6.1 3.5-8.5z" />
  </svg>
  );
}

/** Interface language (whole app, this computer) and the active profile's type. */
function LanguageSection({ profileIndex, profileName }: { profileIndex: number; profileName: string }) {
  const player = usePlayer();
  const [mode, setMode] = useState<ProfileMode>(profileMode(profileIndex, profileName));
  const [theme, setThemeState] = useState<ThemeChoice>(themeChoice());
  const choose = async (next: Lang) => {
    if (next === lang) return;
    setLang(next);
    if (player.session) await player.close();
    window.location.reload();
  };
  const pickMode = (next: ProfileMode) => {
    setMode(next);
    setProfileMode(profileIndex, next);
    window.dispatchEvent(new Event("lumora-mode"));
  };
  return (
    <div className="settings-group">
      <Row title={t("Idioma do aplicativo")} description={t("Vale para todos os perfis deste computador.")}>
        <div className="lang-grid" role="radiogroup" aria-label={t("Idioma do aplicativo")}>
          {LANGS.map((l) => (
            <button key={l.code} role="radio" aria-checked={l.code === lang} className={`lang-pill ${l.code === lang ? "active" : ""}`} lang={l.code} onClick={() => void choose(l.code)} data-lang={l.code}>
              {l.name}
            </button>
          ))}
        </div>
      </Row>
      <Row title={t("Idioma das legendas")} description={t("A legenda escolhida automaticamente e a tradução com IA usam este idioma.")}>
        <select defaultValue={subtitleLang()} onChange={(e) => setSubtitleLang(e.target.value)}>
          {SUB_LANG_CHOICES.map((c) => <option key={c} value={c}>{langName(c)}</option>)}
        </select>
      </Row>
      <Row title={t("Aparência")} description={t("Escuro, claro ou igual ao Windows.")}>
        <div className="mode-switch" role="radiogroup" aria-label={t("Aparência")}>
          {(["dark", "light", "system"] as const).map((c) => (
            <button key={c} role="radio" aria-checked={theme === c} className={`mode-pill ${theme === c ? "active" : ""}`} onClick={() => { setTheme(c); setThemeState(c); }}>
              {{ dark: t("Escuro"), light: t("Claro"), system: t("Sistema") }[c]}
            </button>
          ))}
        </div>
      </Row>
      <Row title={t("Tipo de perfil")} description={t("Anime mostra só anime; Filmes e séries mostra o resto. Cada tipo tem seu próprio visual.")}>
        <div className="mode-switch" role="radiogroup" aria-label={t("Tipo de perfil")}>
          {(["cinema", "anime"] as const).map((m) => (
            <button key={m} role="radio" aria-checked={mode === m} className={`mode-pill ${mode === m ? "active" : ""}`} data-mode={m} onClick={() => pickMode(m)}>
              <ModeIcon mode={m} size={20} />{m === "anime" ? t("Anime") : t("Filmes e séries")}
            </button>
          ))}
        </div>
      </Row>
    </div>
  );
}

// ---------- page ----------

export function Settings() {
  const [view, setView] = useState<SettingsView | null>(null);
  const [draft, setDraft] = useState<ProfileSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<Section>("language");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const timer = useRef<number>(0);
  const pending = useRef<{ next: ProfileSettings; note?: string } | null>(null);
  /** Latest settings, including changes not rendered yet (several quick changes in a row). */
  const draftRef = useRef<ProfileSettings | null>(null);

  useEffect(() => {
    api.settingsGet().then(
      (v) => {
        setView(v);
        draftRef.current = v.settings;
        setDraft(v.settings);
      },
      (e) => setError(errorText(e)),
    );
  }, []);

  const flush = useCallback(async () => {
    const job = pending.current;
    if (!job) return;
    pending.current = null;
    setStatus({ kind: "saving" });
    try {
      const saved = await api.settingsSet(job.next);
      // Rust may have corrected a value (ranges of the original): show what was stored, unless
      // the user changed something else meanwhile (that change is saved next).
      if (draftRef.current === job.next) {
        draftRef.current = saved;
        setDraft(saved);
      }
      if (!pending.current) setStatus({ kind: "saved", note: job.note });
    } catch (e) {
      setStatus({ kind: "error", message: errorText(e) });
    }
  }, []);

  // Leaving the page (or the app tab) never drops a change still waiting for its debounce.
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      void flush();
    },
    [flush],
  );

  /** Applies a change locally and saves it (debounced for sliders and typing). */
  const update = useCallback(
    (change: (s: ProfileSettings) => ProfileSettings, note?: string, delay = 300) => {
      const current = pending.current?.next ?? draftRef.current;
      if (!current) return;
      const next = change(current);
      draftRef.current = next;
      pending.current = { next, note };
      setDraft(next);
      setStatus({ kind: "saving" });
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), delay);
    },
    [flush],
  );

  const player = (change: (p: PlayerSettings) => PlayerSettings) =>
    update((s) => ({ ...s, player: change(s.player) }), t("Vale a partir da próxima reprodução."));
  const subtitle = (change: (p: SubtitleSettings) => SubtitleSettings) => player((p) => ({ ...p, subtitle: change(p.subtitle) }));

  const resetSection = (what: Section) => {
    if (!view || !draft) return;
    const name = SECTIONS.find((s) => s.id === what)?.label ?? "";
    if (!window.confirm(t("Restaurar os padrões de “{name}” para o perfil {name2}? As alterações desta seção serão descartadas.", { name: name, name2: view.profile.name }))) return;
    const d = view.defaults;
    update((s) => {
      switch (what) {
        case "home": return { ...s, home: { ...d.home } };
        case "playback": return { ...s, player: { ...s.player, resizeMode: d.player.resizeMode, decoderPriority: d.player.decoderPriority, nvidiaRtxSuperResolution: d.player.nvidiaRtxSuperResolution, nvidiaRtxHdr: d.player.nvidiaRtxHdr } };
        case "audio": return { ...s, player: { ...s.player, preferredAudioLanguage: d.player.preferredAudioLanguage, secondaryPreferredAudioLanguage: d.player.secondaryPreferredAudioLanguage } };
        case "subtitles": return { ...s, player: { ...s.player, preferredSubtitleLanguage: d.player.preferredSubtitleLanguage, secondaryPreferredSubtitleLanguage: d.player.secondaryPreferredSubtitleLanguage, subtitle: { ...d.player.subtitle } } };
        default: return s;
      }
    }, t("Padrões restaurados."), 0);
  };

  if (error) return <div className="screen-message">{t("Não foi possível abrir as configurações:")} {error}</div>;
  if (!view || !draft) return <div className="screen-message">{t("Carregando configurações…")}</div>;
  const p = draft.player;
  const sub = p.subtitle;

  return (
    <div className="settings">
      <nav className="settings-nav" aria-label={t("Categorias de configurações")}>
        <div className="settings-profile">
          <Avatar profile={view.profile} />
          <div>
            <div className="setting-title">{view.profile.name}</div>
            <div className="muted small">{t("Configurações deste perfil")}</div>
          </div>
        </div>
        {SECTIONS.map((s) => (
          <button key={s.id} className={`nav-item ${section === s.id ? "active" : ""}`} data-section={s.id} onClick={() => setSection(s.id)}>
            <span className="nav-icon" aria-hidden>{s.icon}</span>
            <span>{s.label}</span>
          </button>
        ))}
      </nav>

      <div className="settings-body" key={section}>
        <header className="settings-header">
          <h1>{SECTIONS.find((s) => s.id === section)?.label}</h1>
          <span className={`save-status ${status.kind}`} role="status" data-testid="save-status">
            {status.kind === "saving" && t("Salvando…")}
            {status.kind === "saved" && <><CheckIcon size={14} /> {t("Salvo")}{status.note ? ` · ${status.note}` : ""}</>}
            {status.kind === "error" && t("Não foi possível salvar: {message}", { message: status.message })}
          </span>
          {["home", "playback", "audio", "subtitles"].includes(section) && (
            <button className="ghost" onClick={() => resetSection(section)}>{t("Restaurar padrões")}</button>
          )}
        </header>

        {section === "home" && (
          <HomeSection settings={draft} catalogs={view.catalogs} update={update} />
        )}

        {section === "language" && <LanguageSection profileIndex={view.profile.index} profileName={view.profile.name} />}
        {section === "ai" && <AiSettings />}
        {section === "account" && <AccountPanel />}
        {section === "addons" && <AddonsManager />}

        {section === "playback" && (
          <div className="settings-group">
            <Row title={t("Modo de imagem padrão")} description={t("Como o vídeo ocupa a tela ao iniciar (pode ser trocado durante a reprodução).")}>
              <select aria-label={t("Modo de imagem padrão")} data-setting="resizeMode" value={p.resizeMode} onChange={(e) => player((x) => ({ ...x, resizeMode: e.target.value as ResizeModeName }))}>
                <option value="Fit">{t("Ajustar")}</option>
                <option value="Fill">{t("Preencher")}</option>
                <option value="Zoom">{t("Zoom")}</option>
                <option value="Stretch">{t("Esticar")}</option>
              </select>
            </Row>
            <Row title={t("Decodificação de vídeo")} description={t("Prioridade do decodificador (libmpv).")}>
              <select aria-label={t("Decodificação de vídeo")} data-setting="decoderPriority" value={p.decoderPriority} onChange={(e) => player((x) => ({ ...x, decoderPriority: Number(e.target.value) }))}>
                <option value={1}>{t("Hardware, com software como reserva (padrão)")}</option>
                <option value={0}>{t("Somente hardware")}</option>
                <option value={2}>{t("Somente software")}</option>
              </select>
            </Row>
            <Row title={t("NVIDIA RTX Video Super Resolution")} description={t("Requer placa NVIDIA RTX e driver compatível; sem efeito em outras placas.")}>
              <Toggle label={t("NVIDIA RTX Video Super Resolution")} checked={p.nvidiaRtxSuperResolution} onChange={(v) => player((x) => ({ ...x, nvidiaRtxSuperResolution: v }))} />
            </Row>
            <Row title={t("NVIDIA RTX Video HDR")} description={t("Converte SDR em HDR em telas HDR com placa RTX.")}>
              <Toggle label={t("NVIDIA RTX Video HDR")} checked={p.nvidiaRtxHdr} onChange={(v) => player((x) => ({ ...x, nvidiaRtxHdr: v }))} />
            </Row>
          </div>
        )}

        {section === "p2p" && <P2pSection settings={draft.p2p} update={(change) => update((s) => ({ ...s, p2p: change(s.p2p) }), t("Vale a partir da próxima fonte torrent."), 0)} />}

        {section === "audio" && (
          <div className="settings-group">
            <Row title={t("Idioma de áudio preferido")} description={t("“Idioma do dispositivo” = {v} neste PC.", { v: view.deviceLanguages.join(", ") || t("não identificado") })}>
              <LanguageSelect label={t("Idioma de áudio preferido")} value={p.preferredAudioLanguage} special={[["device", "Idioma do dispositivo"], ["default", "Padrão do arquivo"], ["original", "Idioma original"]]} onChange={(v) => player((x) => ({ ...x, preferredAudioLanguage: v ?? "device" }))} />
            </Row>
            <Row title={t("Idioma de áudio secundário")} description={t("Usado quando o preferido não existe no arquivo.")}>
              <LanguageSelect label={t("Idioma de áudio secundário")} value={p.secondaryPreferredAudioLanguage} special={[["", "Nenhum"]]} onChange={(v) => player((x) => ({ ...x, secondaryPreferredAudioLanguage: v }))} />
            </Row>
            <p className="muted small pad-top">{t("“Idioma original” usa o idioma do dispositivo enquanto o Lumora não conhece o idioma original do título (mesma regra do Nuvio original quando essa informação falta).")}</p>
          </div>
        )}

        {section === "subtitles" && (
          <div className="settings-group">
            <Row title={t("Idioma de legenda preferido")}>
              <LanguageSelect label={t("Idioma de legenda preferido")} value={p.preferredSubtitleLanguage} special={[["none", "Nenhuma (só forçadas)"], ["device", "Idioma do dispositivo"], ["forced", "Somente forçadas"]]} onChange={(v) => player((x) => ({ ...x, preferredSubtitleLanguage: v ?? "none" }))} />
            </Row>
            <Row title={t("Idioma de legenda secundário")}>
              <LanguageSelect label={t("Idioma de legenda secundário")} value={p.secondaryPreferredSubtitleLanguage} special={[["", "Nenhum"]]} onChange={(v) => player((x) => ({ ...x, secondaryPreferredSubtitleLanguage: v }))} />
            </Row>
            <div className="subtitle-preview" aria-hidden>
              <span
                style={{
                  color: `#${sub.textColor.slice(3)}`,
                  opacity: parseInt(sub.textColor.slice(1, 3), 16) / 255,
                  fontSize: `${Math.max(11, sub.fontSizeSp)}px`,
                  fontWeight: sub.bold ? 700 : 400,
                  background: `rgba(${parseInt(sub.backgroundColor.slice(3, 5), 16)},${parseInt(sub.backgroundColor.slice(5, 7), 16)},${parseInt(sub.backgroundColor.slice(7, 9), 16)},${parseInt(sub.backgroundColor.slice(1, 3), 16) / 255})`,
                  WebkitTextStroke: sub.outlineEnabled ? `${sub.outlineWidth / 2}px #${sub.outlineColor.slice(3)}` : undefined,
                  bottom: `${8 + sub.bottomOffset / 5}px`,
                }}
              >
                {t("Exemplo de legenda")}
              </span>
            </div>
            <Row title={t("Tamanho")}><Slider label={t("Tamanho da legenda")} value={sub.fontSizeSp} min={6} max={40} onChange={(v) => subtitle((s) => ({ ...s, fontSizeSp: v }))} /></Row>
            <Row title={t("Distância da borda inferior")}><Slider label={t("Distância da borda inferior")} value={sub.bottomOffset} min={0} max={200} onChange={(v) => subtitle((s) => ({ ...s, bottomOffset: v }))} /></Row>
            <Row title={t("Cor do texto")}><ColorField label={t("Cor do texto")} value={sub.textColor} onChange={(v) => subtitle((s) => ({ ...s, textColor: v }))} /></Row>
            <Row title={t("Negrito")}><Toggle label={t("Negrito")} checked={sub.bold} onChange={(v) => subtitle((s) => ({ ...s, bold: v }))} /></Row>
            <Row title={t("Contorno")}><Toggle label={t("Contorno")} checked={sub.outlineEnabled} onChange={(v) => subtitle((s) => ({ ...s, outlineEnabled: v }))} /></Row>
            {sub.outlineEnabled && (
              <>
                <Row title={t("Cor do contorno")}><ColorField label={t("Cor do contorno")} value={sub.outlineColor} onChange={(v) => subtitle((s) => ({ ...s, outlineColor: v }))} /></Row>
                <Row title={t("Espessura do contorno")}><Slider label={t("Espessura do contorno")} value={sub.outlineWidth} min={1} max={5} onChange={(v) => subtitle((s) => ({ ...s, outlineWidth: v }))} /></Row>
              </>
            )}
            <Row title={t("Fundo")}><ColorField label={t("Cor de fundo")} withOpacity value={sub.backgroundColor} onChange={(v) => subtitle((s) => ({ ...s, backgroundColor: v }))} /></Row>
            <Row title={t("Remover descrições para surdos (SDH)")} description={t("Oculta trechos como [música] e (risos).")}>
              <Toggle label={t("Remover SDH")} checked={sub.stripSdh} onChange={(v) => subtitle((s) => ({ ...s, stripSdh: v }))} />
            </Row>
          </div>
        )}

        {section === "data" && (
          <div className="settings-group">
            <div className="about" data-testid="about">
              <Logo size={56} />
              <div>
                <div className="about-name">Lumora</div>
                <div className="muted small">{t("Versão")} {view.appVersion} {t("· Windows x64 · fork do Nuvio Desktop, compatível com seus addons e dados")}</div>
              </div>
            </div>
            <Row title={t("Perfil ativo")} description={t("Cada perfil tem suas próprias configurações, como no Nuvio original.")}>
              <span>{view.profile.name}</span>
            </Row>
            <Row title={t("Pasta de dados do Lumora")} description={t("Gravação atômica com cópia .bak para recuperação. O nome técnico da pasta foi mantido para preservar os dados existentes.")}>
              <code className="path">{view.dataDir}</code>
            </Row>
            {view.migration && (
              <>
                <Row title={t("Migração do Nuvio original")} description={t("Os arquivos originais não são alterados.")}>
                  <span>
                    {t("versão")} {view.migration.version} · {view.migration.backupFiles} {t("arquivos em backup ·")} {view.migration.profiles} {t("perfis · configurações de")} {view.migration.settingsProfiles ?? 0} perfil(is)
                  </span>
                </Row>
                <Row title={t("Backup verificado")}><code className="path">{view.migration.backupDir}</code></Row>
              </>
            )}
          </div>
        )}

        {section === "updates" && <UpdatesSection />}

        {section === "pending" && (
          <div className="settings-group">
            <p className="muted">{t("Recursos do Nuvio original que o Lumora ainda não tem. Eles aparecem nas Configurações quando forem adicionados — nenhuma opção fica visível sem funcionar.")}</p>
            <ul className="pending-list">
              <li><b>{t("Tela de detalhes")}</b> {t("— escolher as seções exibidas, títulos semelhantes.")}</li>
              <li><b>{t("Continuar assistindo")}</b> {t("— estilo, ordenação e ação do clique (a fileira em si já funciona).")}</li>
              <li><b>{t("Fontes e reprodução automática")}</b> {t("— autoplay, filtros por regex, troca automática de fontes, reutilizar o último link.")}</li>
              <li><b>{t("Próximo episódio e pular introdução/créditos")}</b> {t("— próximo episódio automático, AnimeSkip, IntroDB.")}</li>
              <li><b>{t("Legendas")}</b> {t("— legendas dos addons e sincronização automática.")}</li>
              <li><b>{t("Buffer e cache do player")}</b>, <b>{t("áudio avançado")}</b> {t("(amplificação, downmix).")}</li>
              <li><b>{t("Debrid")}</b> — Real-Debrid, Premiumize, TorBox.</li>
              <li><b>{t("Integrações")}</b> — Trakt, Simkl, MDBList, TMDB; <b>{t("servidores de mídia")}</b> (Plex, Jellyfin/Emby, Silo).</li>
              <li><b>{t("Plugins")}</b>{t(", avatares exclusivos de membros, Watch Party e entrar com outro dispositivo (QR).")}</li>
              <li>{t("Sincronizar as preferências do player com outros aparelhos, credenciais de provedores, coleções; Discord Rich Presence, idioma do aplicativo.")}</li>
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Atualizações ----------

function UpdatesSection() {
  const u = useUpdates();
  const s = u.status;
  const when = u.lastCheck ? new Date(u.lastCheck).toLocaleString(locale, { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : null;
  return (
    <div className="settings-group" data-testid="updates-settings">
      <Row title={t("Versão instalada")} description={s?.repository ? t("Atualizações publicadas em github.com/{repository}", { repository: s.repository }) : undefined}>
        <span>{s?.currentVersion ?? "…"}</span>
      </Row>
      {s && !s.configured && <p className="muted">{t("Esta compilação não tem atualizações automáticas configuradas (compilação local). As versões publicadas pelo GitHub têm.")}</p>}
      {s?.configured && (
        <>
          <Row title={t("Procurar atualizações")} description={t("O Lumora também procura sozinho ao abrir e a cada 6 horas. Toda atualização é verificada pela assinatura antes de ser instalada.")}>
            <button className="ghost" disabled={u.checking || !!u.installing} onClick={() => void checkForUpdates()} data-testid="update-check">
              {u.checking ? t("Procurando…") : t("Verificar agora")}
            </button>
          </Row>
          {u.checkError && <div className="row-error">{u.checkError}</div>}
          {!u.checking && !u.checkError && u.lastCheck && !u.available && <div className="addon-feedback ok" role="status">{t("Você já está na versão mais recente (verificado às")} {when}).</div>}
          {u.available && (
            <div className="update-card">
              <div className="setting-title">{t("Nova versão")} {u.available.version}</div>
              {u.available.notes && <pre className="update-notes">{u.available.notes}</pre>}
              <div className="account-actions">
                <button className="primary" disabled={!!u.installing && u.installing.phase !== "error"} onClick={() => void installUpdate()}>
                  {u.installing && u.installing.phase !== "error" ? t("Atualizando…") : t("Atualizar agora")}
                </button>
              </div>
              {u.installing?.phase === "error" && <div className="row-error">{u.installing.error}</div>}
            </div>
          )}
          <p className="muted small">{t("Atualizar mantém perfis, addons, configurações, biblioteca e a sessão da conta: o instalador troca só os arquivos do programa.")}</p>
        </>
      )}
    </div>
  );
}

// ---------- Torrent / P2P ----------

function P2pSection({ settings, update }: { settings: P2pSettings; update(change: (s: P2pSettings) => P2pSettings): void }) {
  const [cache, setCache] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.p2pCacheSize().then(setCache, () => setCache(null));
  }, []);

  const enable = (on: boolean) => {
    if (on && !window.confirm(P2P_CONSENT_TEXT.join("\n\n"))) return;
    update((s) => ({ ...s, enabled: on }));
  };
  const clear = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const freed = await api.p2pClearCache();
      setMessage(t("Cache limpo: {v} liberados.", { v: megabytes(freed) }));
      setCache(await api.p2pCacheSize());
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-group" data-testid="p2p-settings">
      <Row title={t("Streaming P2P")} description={t("Reproduz fontes torrent dos addons no próprio player, baixando por partes enquanto você assiste.")}>
        <Toggle label={t("Streaming P2P")} checked={settings.enabled} onChange={enable} />
      </Row>
      <Row title={t("Enviar dados (upload)")} description={t("Compartilha com outros peers as partes já baixadas enquanto o vídeo toca.")}>
        <Toggle label={t("Enviar dados")} checked={settings.enableUpload} onChange={(v) => update((s) => ({ ...s, enableUpload: v }))} />
      </Row>
      <Row title={t("Ocultar estatísticas do torrent")} description={t("Peers, velocidade e progresso sobre o player.")}>
        <Toggle label={t("Ocultar estatísticas")} checked={settings.hideTorrentStats} onChange={(v) => update((s) => ({ ...s, hideTorrentStats: v }))} />
      </Row>
      <Row title={t("Perfil de conexão")} description={t("Quantas conexões e requisições o motor abre ao mesmo tempo.")}>
        <select aria-label={t("Perfil de conexão")} value={settings.torrentProfile} onChange={(e) => update((s) => ({ ...s, torrentProfile: e.target.value as P2pProfileName }))}>
          <option value="SOFT">{t("Leve")}</option>
          <option value="BALANCED">{t("Equilibrado (padrão)")}</option>
          <option value="FAST">{t("Rápido")}</option>
        </select>
      </Row>
      <Row title={t("Tamanho do cache")} description={t("Espaço em disco para partes já baixadas (reaproveitadas ao assistir de novo).")}>
        <select aria-label={t("Tamanho do cache")} value={settings.cacheSize} onChange={(e) => update((s) => ({ ...s, cacheSize: e.target.value as P2pCacheName }))}>
          <option value="NONE">{t("Sem cache")}</option>
          <option value="GB_2">{t("2 GB (padrão)")}</option>
          <option value="GB_5">5 GB</option>
          <option value="GB_10">10 GB</option>
        </select>
      </Row>
      <Row title={t("Cache em uso")} description={t("Não pode ser limpo durante uma reprodução P2P.")}>
        <span className="account-actions" style={{ marginTop: 0 }}>
          <span>{cache === null ? "—" : megabytes(cache)}</span>
          <button className="ghost" disabled={busy} onClick={() => void clear()}>{busy ? t("Limpando…") : t("Limpar cache")}</button>
        </span>
      </Row>
      {message && <div className="addon-feedback ok" role="status">{message}</div>}
    </div>
  );
}

// ---------- Início ----------

function HomeSection({ settings, catalogs, update }: {
  settings: ProfileSettings;
  catalogs: CatalogChoice[];
  update(change: (s: ProfileSettings) => ProfileSettings, note?: string, delay?: number): void;
}) {
  const note = t("A tela Início é atualizada.");
  const home = settings.home;
  // Current order: saved preferences first (by order), then catalogs without one.
  const ordered = [...catalogs].sort((a, b) => {
    const pa = home.items.find((i) => i.key === a.key)?.order ?? Number.MAX_SAFE_INTEGER;
    const pb = home.items.find((i) => i.key === b.key)?.order ?? Number.MAX_SAFE_INTEGER;
    return pa - pb || catalogs.indexOf(a) - catalogs.indexOf(b);
  });
  const pref = (c: CatalogChoice) => home.items.find((i) => i.key === c.key);

  /** Rewrites the preference list for every catalog, in `order`, keeping hero-source flags. */
  const saveCatalogs = (order: CatalogChoice[], patch?: { key: string; enabled?: boolean; customTitle?: string }, delay?: number) =>
    update(
      (s) => ({
        ...s,
        home: {
          ...s.home,
          items: order.map((c, index) => {
            const old = s.home.items.find((i) => i.key === c.key);
            const base = { key: c.key, customTitle: old?.customTitle ?? c.customTitle, enabled: old?.enabled ?? c.enabled, heroSourceEnabled: old?.heroSourceEnabled ?? true, order: index };
            return patch && patch.key === c.key ? { ...base, ...(patch.enabled !== undefined && { enabled: patch.enabled }), ...(patch.customTitle !== undefined && { customTitle: patch.customTitle }) } : base;
          }),
        },
      }),
      note,
      delay,
    );

  const move = (index: number, dir: -1 | 1) => {
    const next = [...ordered];
    const [item] = next.splice(index, 1);
    next.splice(index + dir, 0, item);
    saveCatalogs(next, undefined, 0);
  };

  return (
    <>
      <div className="settings-group">
        <Row title={t("Destaque no topo")} description={t("Mostra o título em destaque no início da tela.")}>
          <Toggle label={t("Destaque no topo")} checked={home.heroEnabled} onChange={(v) => update((s) => ({ ...s, home: { ...s.home, heroEnabled: v } }), note)} />
        </Row>
        <Row title={t("Mostrar o tipo no nome do catálogo")} description={t("Ex.: “Em Alta - Filmes”.")}>
          <Toggle label={t("Mostrar o tipo no nome do catálogo")} checked={home.showCatalogType} onChange={(v) => update((s) => ({ ...s, home: { ...s.home, showCatalogType: v } }), note)} />
        </Row>
        <Row title={t("Ocultar conteúdo ainda não lançado")} description={t("Remove dos catálogos títulos com data de lançamento futura.")}>
          <Toggle label={t("Ocultar conteúdo ainda não lançado")} checked={home.hideUnreleasedContent} onChange={(v) => update((s) => ({ ...s, home: { ...s.home, hideUnreleasedContent: v } }), note)} />
        </Row>
      </div>
      <h2 className="settings-subtitle">{t("Catálogos (")}{ordered.filter((c) => pref(c)?.enabled ?? c.enabled).length} de {ordered.length} {t("visíveis)")}</h2>
      <div className="settings-group catalogs">
        {ordered.map((c, index) => {
          const enabled = pref(c)?.enabled ?? c.enabled;
          const title = pref(c)?.customTitle ?? c.customTitle;
          return (
            <div key={c.key} className={`catalog-pref ${enabled ? "" : "off"}`} data-key={c.key}>
              <Toggle label={t("Mostrar {defaultTitle}", { defaultTitle: c.defaultTitle })} checked={enabled} onChange={(v) => saveCatalogs(ordered, { key: c.key, enabled: v }, 0)} />
              <div className="catalog-pref-text">
                <input
                  className="catalog-title-input"
                  value={title}
                  placeholder={c.defaultTitle}
                  aria-label={t("Nome de {defaultTitle}", { defaultTitle: c.defaultTitle })}
                  onChange={(e) => saveCatalogs(ordered, { key: c.key, customTitle: e.target.value }, 600)}
                />
                <span className="muted small">{c.addonName}</span>
              </div>
              <button className="icon-btn" aria-label={t("Subir {defaultTitle}", { defaultTitle: c.defaultTitle })} disabled={index === 0} onClick={() => move(index, -1)}><ArrowIcon dir="up" size={16} /></button>
              <button className="icon-btn" aria-label={t("Descer {defaultTitle}", { defaultTitle: c.defaultTitle })} disabled={index === ordered.length - 1} onClick={() => move(index, 1)}><ArrowIcon dir="down" size={16} /></button>
            </div>
          );
        })}
      </div>
    </>
  );
}
