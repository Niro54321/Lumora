// Start and profile-switch screen: the Lumora mark breathing over a slow aurora, a thin bar that
// follows the real loading steps up to 100 %, then a soft zoom-out into the app.

import { t } from "../i18n";

interface Props {
  /** 0–100. */
  progress: number;
  label: string;
  leaving: boolean;
}

export function Splash({ progress, label, leaving }: Props) {
  return (
    <div className={`splash ${leaving ? "leaving" : ""}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} aria-label={label}>
      <div className="splash-aurora" aria-hidden />
      <div className="splash-center">
        <img className="splash-logo" src="./nuvio-astra-128.png" alt="" draggable={false} />
        <div className="splash-name">Lumora</div>
        <div className="splash-bar"><span style={{ transform: `scaleX(${Math.max(0.02, progress / 100)})` }} /></div>
        <div className="splash-label">
          <span>{label}</span>
          <b>{Math.round(progress)}%</b>
        </div>
      </div>
      <div className="splash-foot">{t("Seus addons, seus perfis, sua tela.")}</div>
    </div>
  );
}
