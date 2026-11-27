// "Who's watching?" when the app opens (Netflix-style): large avatars that lift on hover; the
// choice switches profile (with its PIN when it has one) and enters the app.

import type { ProfilesView } from "../types";
import { t } from "../i18n";
import { Avatar } from "./ProfileMenu";
import { LockIcon, ModeIcon } from "./Icons";
import { profileMode } from "../profileMode";

interface Props {
  view: ProfilesView;
  onPick(index: number): void;
  onManage(): void;
}

export function ProfileGate({ view, onPick, onManage }: Props) {
  return (
    <div className="profile-gate" role="dialog" aria-label={t("Quem está assistindo?")}>
      <div className="splash-aurora" aria-hidden />
      <h1>{t("Quem está assistindo?")}</h1>
      <div className="gate-row">
        {view.profiles.map((p, i) => (
          <button key={p.index} className="gate-profile" style={{ animationDelay: `${0.08 * i + 0.1}s` }} onClick={() => onPick(p.index)} data-profile={p.index}>
            <span className="gate-avatar">
              <Avatar profile={p} size={132} />
              <span className="gate-mode" title={profileMode(p.index, p.name) === "anime" ? t("Anime") : t("Filmes e séries")}>
                <ModeIcon mode={profileMode(p.index, p.name)} size={18} />
              </span>
            </span>
            <span className="gate-name">
              {p.name}
              {p.pinEnabled && <LockIcon size={14} />}
            </span>
          </button>
        ))}
      </div>
      <button className="gate-manage" onClick={onManage}>{t("Gerenciar perfis")}</button>
    </div>
  );
}
