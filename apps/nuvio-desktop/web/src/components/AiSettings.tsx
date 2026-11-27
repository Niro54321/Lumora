// Settings → AI translation: the user's own API keys (stored encrypted for this Windows user, never
// shown again), which provider translates and which one listens, model names, and whether AI
// subtitles start by themselves when a title has no subtitle in the interface language.

import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { t } from "../i18n";
import type { AiStatus } from "../types";
import { CheckIcon } from "./Icons";

const PROVIDERS = [
  { id: "claude", name: "Claude (Anthropic)", hint: "sk-ant-…", listens: false },
  { id: "openai", name: "OpenAI", hint: "sk-…", listens: true },
  { id: "gemini", name: "Google Gemini", hint: "AIza…", listens: true },
] as const;

export function AiSettings() {
  const [s, setS] = useState<AiStatus | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    api.aiStatus().then(setS, (e) => setNote(errorText(e)));
  }, []);
  if (!s) return <div className="muted">{note ?? t("Carregando…")}</div>;

  const has = (id: string) => (id === "claude" ? s.hasClaude : id === "openai" ? s.hasOpenai : s.hasGemini);
  const saveKey = async (id: string, key: string) => {
    try {
      setS(await api.aiSetKey(id, key));
      setDrafts((d) => ({ ...d, [id]: "" }));
      setNote(key ? t("Chave salva.") : t("Chave removida."));
    } catch (e) {
      setNote(errorText(e));
    }
  };
  const saveConfig = async (patch: Partial<AiStatus>) => {
    const next = { ...s, ...patch };
    setS(next);
    try {
      setS(
        await api.aiSetConfig({
          translator: next.translator, listener: next.listener, claudeModel: next.claudeModel, openaiModel: next.openaiModel,
          openaiSttModel: next.openaiSttModel, geminiModel: next.geminiModel, autoFallback: next.autoFallback,
        }),
      );
    } catch (e) {
      setNote(errorText(e));
    }
  };

  return (
    <div className="settings-group ai-settings">
      <p className="muted">{t("Quando um título não tem legenda no seu idioma, o Lumora pode criar uma com IA usando a sua própria chave de API. O custo é cobrado na sua conta do provedor.")}</p>
      <ul className="ai-how">
        <li>{t("Traduzir legenda: traduz uma legenda existente (por exemplo em inglês). Funciona com os três provedores e é o modo mais rápido e barato.")}</li>
        <li>{t("Ouvir o áudio: quando não existe nenhuma legenda, a IA ouve o áudio um pouco à frente do que você assiste e traduz. Precisa de OpenAI ou Gemini — o Claude não recebe áudio.")}</li>
      </ul>

      {PROVIDERS.map((p) => (
        <div className="setting-row ai-key" key={p.id}>
          <div className="setting-text">
            <div className="setting-title">
              {p.name} {has(p.id) && <span className="key-ok"><CheckIcon size={14} /> {t("Chave salva")}</span>}
            </div>
            <div className="muted small">{p.listens ? t("Traduz e ouve o áudio.") : t("Traduz legendas (não ouve áudio).")}</div>
          </div>
          <div className="setting-control">
            <input
              type="password"
              className="key-input"
              placeholder={has(p.id) ? "••••••••••••" : p.hint}
              value={drafts[p.id] ?? ""}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
            />
            <button className="ghost" disabled={!(drafts[p.id] ?? "").trim()} onClick={() => void saveKey(p.id, drafts[p.id] ?? "")}>{t("Salvar")}</button>
            {has(p.id) && <button className="ghost" onClick={() => void saveKey(p.id, "")}>{t("Remover")}</button>}
          </div>
        </div>
      ))}

      <div className="setting-row">
        <div className="setting-text">
          <div className="setting-title">{t("Quem traduz")}</div>
          <div className="muted small">{t("Agora")}: {s.translateWith || "—"}</div>
        </div>
        <div className="setting-control">
          <select value={s.translator} onChange={(e) => void saveConfig({ translator: e.target.value })}>
            <option value="auto">{t("Automático")}</option>
            <option value="claude">Claude</option>
            <option value="openai">OpenAI</option>
            <option value="gemini">Gemini</option>
          </select>
        </div>
      </div>
      <div className="setting-row">
        <div className="setting-text">
          <div className="setting-title">{t("Quem ouve o áudio")}</div>
          <div className="muted small">{t("Agora")}: {s.listenWith || "—"}</div>
        </div>
        <div className="setting-control">
          <select value={s.listener} onChange={(e) => void saveConfig({ listener: e.target.value })}>
            <option value="auto">{t("Automático")}</option>
            <option value="openai">OpenAI (Whisper)</option>
            <option value="gemini">Gemini</option>
          </select>
        </div>
      </div>
      <div className="setting-row">
        <div className="setting-text">
          <div className="setting-title">{t("Legendas com IA automáticas")}</div>
          <div className="muted small">{t("Começam sozinhas quando não há legenda no seu idioma. Desligado: só pelo painel de legendas.")}</div>
        </div>
        <div className="setting-control">
          <button className={`switch ${s.autoFallback ? "on" : ""}`} role="switch" aria-checked={s.autoFallback} onClick={() => void saveConfig({ autoFallback: !s.autoFallback })}><span className="knob" /></button>
        </div>
      </div>

      <details className="ai-models">
        <summary>{t("Modelos")}</summary>
        {(
          [
            ["claudeModel", "Claude"],
            ["openaiModel", "OpenAI"],
            ["openaiSttModel", "OpenAI (áudio)"],
            ["geminiModel", "Gemini"],
          ] as const
        ).map(([k, label]) => (
          <div className="setting-row" key={k}>
            <div className="setting-text"><div className="setting-title">{label}</div></div>
            <div className="setting-control">
              <input className="key-input" value={s[k]} spellCheck={false} onChange={(e) => setS({ ...s, [k]: e.target.value })} onBlur={() => void saveConfig({})} />
            </div>
          </div>
        ))}
        <p className="muted small">{t("Para legendas mais rápidas e baratas com Claude, use claude-haiku-5-5.")}</p>
      </details>
      {note && <div className="muted small">{note}</div>}
    </div>
  );
}
