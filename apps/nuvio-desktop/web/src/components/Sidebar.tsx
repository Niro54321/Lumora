// Side navigation: Início, TV, Buscar, Biblioteca; Configurações at the bottom above the profile.
// Line icons (`SidebarIcons.tsx`) in the app icon's palette; the logo at the top is the app's own,
// centered on the same axis as the icons. The sync state is shown in Settings → Conta only.

import { useEffect, type ReactNode } from "react";
import type { ProfileInfo } from "../types";
import { Avatar } from "./ProfileMenu";
import { HomeLine as HomeIcon, LibraryLine as LibraryIcon, SearchLine as SearchIcon, SettingsLine as SettingsIcon, TvLine as TvIcon } from "./SidebarIcons";
import { t } from "../i18n";
import { Logo } from "./Logo";

// When a page is scrolled, a soft fade at the top keeps the content from running under the logo.
function useScrolledPage(page: string) {
  useEffect(() => {
    const id = window.setTimeout(() => {
      const el = [...document.querySelectorAll<HTMLElement>(".screen")].find((x) => !x.hidden);
      document.body.classList.toggle("page-scrolled", (el?.scrollTop ?? 0) > 8);
    }, 50);
    return () => window.clearTimeout(id);
  }, [page]);
  useEffect(() => {
    const on = (e: Event) => {
      const el = e.target as HTMLElement;
      if (!el.classList?.contains("screen")) return;
      document.body.classList.toggle("page-scrolled", el.scrollTop > 8);
    };
    document.addEventListener("scroll", on, true);
    return () => document.removeEventListener("scroll", on, true);
  }, []);
}

export type Tab = "home" | "tv" | "search" | "library" | "settings";

const ITEMS: { tab: Tab; label: string; icon: ReactNode }[] = [
  { tab: "home", label: t("Início"), icon: <HomeIcon /> },
  { tab: "tv", label: "TV", icon: <TvIcon /> },
  { tab: "search", label: t("Buscar"), icon: <SearchIcon /> },
  { tab: "library", label: t("Biblioteca"), icon: <LibraryIcon /> },
];

interface Props {
  current: Tab;
  onSelect(tab: Tab): void;
  profile: ProfileInfo | null;
  /** Opens the profile switcher. */
  onProfile(): void;
}

export function Sidebar({ current, onSelect, profile, onProfile }: Props) {
  // Lumora: only the logo shows (top corner); the menu slides out when the mouse comes near the
  // logo or the window's edge, or when the keyboard focuses it.
  useScrolledPage(String(current));
  return (
    <div className="side-dock">
      <div className="top-fade" aria-hidden />
      <button className="dock-logo" aria-label={t("Menu")} title="Lumora" tabIndex={0}>
        <Logo />
      </button>
      <div className="dock-edge" aria-hidden />
    <nav className="sidebar" aria-label={t("Navegação principal")}>
      <div className="brand" title="Lumora">
        <Logo className="brand-logo" />
        <span className="nav-label">Lumora</span>
      </div>
      <ul>
        {ITEMS.map((item) => (
          <li key={item.tab}>
            <button
              className={`nav-item ${current === item.tab ? "active" : ""}`}
              aria-current={current === item.tab ? "page" : undefined}
              onClick={() => onSelect(item.tab)}
              data-tab={item.tab}
              title={item.label}
            >
              <span className="nav-icon" aria-hidden>{item.icon}</span>
              <span className="nav-label">{item.label}</span>
            </button>
          </li>
        ))}
      </ul>
      <span className="spacer" />
      <div className="sidebar-divider" aria-hidden />
      <button
        className={`nav-item ${current === "settings" ? "active" : ""}`}
        aria-current={current === "settings" ? "page" : undefined}
        onClick={() => onSelect("settings")}
        data-tab="settings"
        title={t("Configurações")}
      >
        <span className="nav-icon" aria-hidden>
          <SettingsIcon />
        </span>
        <span className="nav-label">{t("Configurações")}</span>
      </button>
      {profile && (
        <button className="profile-chip" title={t("{name} · trocar de perfil", { name: profile.name })} onClick={onProfile} data-testid="profile-chip" aria-haspopup="menu">
          <span className="profile-ring"><Avatar profile={profile} /></span>
          <span className="nav-label">{profile.name}</span>
        </button>
      )}
    </nav>
    </div>
  );
}
