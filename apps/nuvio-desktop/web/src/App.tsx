// App shell: sidebar + current screen. Screens stay mounted while hidden behind the full-window
// player, so returning keeps scroll position and loaded rows.

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, errorText, onDataEpoch, onProfilesChanged, reloadProfileData } from "./api";
import { PinDialog } from "./components/PinDialog";
import { ProfileMenu, ProfilesDialog } from "./components/ProfileMenu";
import { Sidebar, type Tab } from "./components/Sidebar";
import { UpdateBanner } from "./components/UpdateBanner";
import { FullPlayer } from "./player/FullPlayer";
import { usePlayer } from "./player/PlayerContext";
import { Details } from "./screens/Details";
import { Home } from "./screens/Home";
import { Library } from "./screens/Library";
import { resumeTarget } from "./library";
import { LiveTv } from "./screens/LiveTv";
import { Search } from "./screens/Search";
import { Settings } from "./screens/Settings";
import { metaRef, type Bootstrap, type HistoryEntry, type MetaPreview, type MetaRef, type ProfilesView } from "./types";
import { t } from "./i18n";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { CloseIcon } from "./components/Icons";
import { Splash } from "./components/Splash";
import { ProfileGate } from "./components/ProfileGate";
import { applyMode, profileMode } from "./profileMode";


export function App() {
  const player = usePlayer();
  const [appMode, setAppMode] = useState<string>("");
  useEffect(() => {
    api.appMode().then(setAppMode, () => setAppMode("app"));
  }, []);
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("home");
  const [details, setDetails] = useState<MetaRef | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [bannerClosed, setBannerClosed] = useState(false);
  const [profiles, setProfiles] = useState<ProfilesView | null>(null);
  const [menu, setMenu] = useState(false);
  const [manage, setManage] = useState(false);
  const switching: string | null = null;
  /** Protected profile waiting for its PIN before the switch. */
  const [pinFor, setPinFor] = useState<number | null>(null);
  // Screens are keyed by these: a profile switch remounts every screen, an addon change the ones
  // that show addon data. Module caches are dropped by `onDataEpoch` in each module.
  const [profileEpoch, setProfileEpoch] = useState(0);
  const [addonsEpoch, setAddonsEpoch] = useState(0);

  // ---------- start screen, "who's watching?", profile switch ----------
  // boot: data + profiles → gate (several profiles) → enter: until the chosen profile's Home is
  // ready → app. The bar follows those steps and finishes at 100 % before the app shows.
  type Phase = "boot" | "gate" | "enter" | "app";
  const [phase, setPhase] = useState<Phase>("boot");
  const [splashLabel, setSplashLabel] = useState(t("Carregando seus addons…"));
  const [target, setTarget] = useState(12);
  const [progress, setProgress] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const homeReady = useRef(false);
  useEffect(() => {
    const on = () => {
      homeReady.current = true;
      setPhase((p) => {
        if (p === "enter") setTarget(100);
        return p;
      });
    };
    window.addEventListener("lumora-home-ready", on);
    return () => window.removeEventListener("lumora-home-ready", on);
  }, []);
  useEffect(() => {
    if (phase === "app" || phase === "gate") return;
    const id = window.setInterval(() => setProgress((v) => (v >= target ? v : Math.min(target, v + Math.max(0.6, (target - v) * 0.12)))), 30);
    return () => window.clearInterval(id);
  }, [phase, target]);
  useEffect(() => {
    if (phase === "boot" && boot && profiles) {
      setTarget(55);
      setSplashLabel(t("Carregando perfis…"));
      const t0 = window.setTimeout(() => {
        if (profiles.profiles.length > 1) setPhase("gate");
        else {
          setPhase("enter");
          setSplashLabel(t("Carregando catálogos…"));
          if (homeReady.current) setTarget(100);
        }
      }, 450);
      return () => window.clearTimeout(t0);
    }
  }, [phase, boot, profiles]);
  // Never stuck on the start screen: after 15 s it opens with what is loaded.
  useEffect(() => {
    if (phase !== "enter") return;
    const id = window.setTimeout(() => setTarget(100), 15000);
    return () => window.clearTimeout(id);
  }, [phase]);
  // At 100 %: fade out, then remove the start screen. (Depends only on the phase and on having
  // reached 100 %, so starting the fade can't cancel its own end.)
  const done = progress >= 100;
  useEffect(() => {
    if (phase !== "enter" || !done) return;
    setLeaving(true);
    const id = window.setTimeout(() => {
      setPhase("app");
      setLeaving(false);
    }, 650);
    return () => window.clearTimeout(id);
  }, [phase, done]);

  useEffect(() => {
    api.bootstrap().then(setBoot, (e) => setBootError(errorText(e)));
    api.profilesList().then(setProfiles, () => {});
  }, []);

  // Names, avatars or PIN changed by the account (another device).
  useEffect(() => onProfilesChanged(() => void api.profilesList().then(setProfiles, () => {})), []);

  useEffect(
    () =>
      onDataEpoch((reason) => {
        if (reason === "profile") {
          setProfileEpoch((e) => e + 1);
          setDetails(null);
          setOpenError(null);
          setBoot(null);
          api.profilesList().then(setProfiles, () => {});
        } else {
          setAddonsEpoch((e) => e + 1);
        }
        api.bootstrap().then(setBoot, (e) => setBootError(errorText(e)));
      }),
    [],
  );

  /** Closes the player (its progress is saved for the current profile), then switches. */
  const switchProfile = useCallback(
    async (index: number, pinChecked = false) => {
      setMenu(false);
      if (!pinChecked && profiles?.profiles.find((p) => p.index === index)?.pinEnabled) {
        setPinFor(index);
        return;
      }
      const name = profiles?.profiles.find((p) => p.index === index)?.name ?? "";
      // Same profile (start screen choice): straight in once Home is ready.
      if (index === profiles?.active) {
        setSplashLabel(t("Entrando como {name}…", { name }));
        setProgress((v) => Math.max(v, 60));
        setTarget(homeReady.current ? 100 : 85);
        setPhase("enter");
        return;
      }
      homeReady.current = false;
      setSplashLabel(t("Trocando para {name}…", { name }));
      setProgress(8);
      setTarget(35);
      setLeaving(false);
      setPhase("enter");
      try {
        if (player.session) await player.close();
        setProfiles(await api.profileSwitch(index));
        setTarget(homeReady.current ? 100 : 75);
      } catch (e) {
        setOpenError(t("Não foi possível trocar de perfil: {v}", { v: errorText(e) }));
        setTarget(100);
      }
    },
    [player, profiles],
  );

  const select = useCallback(
    (next: Tab) => {
      // The Live TV preview belongs to its screen: leaving the screen stops it.
      if (next !== "tv" && player.session?.view === "embedded") void player.close();
      setDetails(null);
      setTab(next);
    },
    [player],
  );

  // Home and Search hand over the catalog item as the addon sent it; its type is checked here,
  // so a malformed item gives a clear message instead of a failed command.
  const open = useCallback((item: MetaPreview) => {
    const ref = metaRef(item);
    if (typeof ref === "string") {
      setOpenError(t("Não foi possível abrir “{name}”: {ref}.", { name: item.name, ref: ref }));
      return;
    }
    setOpenError(null);
    setDetails(ref);
  }, []);

  // Continue watching / history: the title's details with that movie/episode selected and its
  // sources listed; the chosen source starts at the saved position (the original's STREAM action).
  const resume = useCallback((entry: HistoryEntry) => {
    setOpenError(null);
    setDetails({ contentType: entry.metaType, id: entry.metaId, name: entry.title, resume: resumeTarget(entry) });
  }, []);
  const openEntry = useCallback((entry: HistoryEntry) => {
    setOpenError(null);
    setDetails({ contentType: entry.metaType, id: entry.metaId, name: entry.title });
  }, []);

  const [, setModeTick] = useState(0);
  useEffect(() => {
    const on = () => setModeTick((n) => n + 1);
    window.addEventListener("lumora-mode", on);
    return () => window.removeEventListener("lumora-mode", on);
  }, []);
  const mode = profileMode(profiles?.active, profiles?.profiles.find((p) => p.index === profiles.active)?.name);
  useEffect(() => applyMode(mode), [mode]);
  const full = player.session?.view === "full";
  const profile = profiles?.profiles.find((p) => p.index === profiles.active) ?? null;
  const dataKey = `${profileEpoch}-${addonsEpoch}`;

  return (
    <>
      {(phase === "boot" || phase === "enter") && <Splash progress={progress} label={splashLabel} leaving={leaving} />}
      {phase === "gate" && profiles && (
        <ProfileGate
          view={profiles}
          onPick={(i) => {
            setPhase("enter");
            setSplashLabel(t("Carregando catálogos…"));
            void switchProfile(i);
          }}
          onManage={() => {
            setManage(true);
            setPhase("enter");
            setSplashLabel(t("Carregando catálogos…"));
            setTarget(homeReady.current ? 100 : 85);
          }}
        />
      )}
      <div className={`shell ${full ? "behind-player" : ""}`} aria-hidden={full}>
        <Sidebar current={tab} onSelect={select} profile={profile} onProfile={() => setMenu((m) => !m)} />
        {menu && profiles && (
          <ProfileMenu view={profiles} busy={switching !== null} onSwitch={(i) => void switchProfile(i)} onManage={() => { setMenu(false); setManage(true); }} onClose={() => setMenu(false)} />
        )}
        {pinFor !== null && profiles && (
          <PinDialog
            profile={profiles.profiles.find((p) => p.index === pinFor)!}
            onUnlocked={() => { const i = pinFor; setPinFor(null); void switchProfile(i, true); }}
            onCancel={() => setPinFor(null)}
          />
        )}
        {profiles?.locked && (
          <PinDialog
            profile={profiles.profiles.find((p) => p.index === profiles.active)!}
            onUnlocked={() => { setProfiles({ ...profiles, locked: false }); reloadProfileData(); }}
          />
        )}
        {manage && profiles && <ProfilesDialog view={profiles} onChanged={setProfiles} onClose={() => setManage(false)} />}
        {switching !== null && (
          <div className="switching" role="status" data-testid="profile-switching">{t("Trocando para")} {switching || t("outro perfil")}…</div>
        )}
        <main className="content">
          <ErrorBoundary onReset={() => { setDetails(null); setTab("home"); }}>
          <UpdateBanner automatic={appMode === "app"} />
          {bootError && <div className="banner error">{t("Não foi possível ler os dados do Lumora:")} {bootError}</div>}
          {openError && <div className="banner error" role="alert">{openError}</div>}
          {boot && boot.addonsFailed > 0 && !bannerClosed && phase === "app" && createPortal(
            <div className="banner dismissable" role="status">
              <span>{t("{n} de {m} addon(s) não responderam (por exemplo um addon local que está fechado); os demais estão disponíveis.", { n: boot.addonsFailed, m: boot.addonsEnabled })}</span>
              <button className="banner-close" aria-label={t("Fechar")} onClick={() => setBannerClosed(true)}><CloseIcon size={14} /></button>
            </div>,
            document.body,
          )}
          <div className="screen" hidden={details !== null || tab !== "home"}><Home key={`${dataKey}-${mode}`} mode={mode} onOpen={open} onResume={resume} /></div>
          {tab === "search" && <div className="screen" hidden={details !== null}><Search key={dataKey} onOpen={open} /></div>}
          {tab === "tv" && <div className="screen screen-fill"><LiveTv key={dataKey} /></div>}
          {tab === "library" && <div className="screen" hidden={details !== null}><Library key={profileEpoch} onOpen={open} onResume={resume} onOpenEntry={openEntry} /></div>}
          {tab === "settings" && <div className="screen screen-fill" hidden={details !== null}><Settings key={profileEpoch} /></div>}
          {details && (
            <div className="screen">
              <Details key={`${details.contentType}/${details.id}/${details.resume?.videoId ?? ""}`} item={details} onBack={() => setDetails(null)} />
            </div>
          )}
          </ErrorBoundary>
        </main>
      </div>
      {full && <ErrorBoundary onReset={() => void player.close()}><FullPlayer /></ErrorBoundary>}
    </>
  );
}
