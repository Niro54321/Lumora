// Keeps one failing part of the interface from blanking the whole window: it shows the error
// with a way back instead.

import { Component, type ReactNode } from "react";
import { t } from "../i18n";

interface Props {
  children: ReactNode;
  onReset?(): void;
}

export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error("[lumora] UI error", error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="ui-error" role="alert">
        <h2>{t("Algo deu errado nesta tela.")}</h2>
        <code>{this.state.error.message}</code>
        <button
          className="primary"
          onClick={() => {
            this.setState({ error: null });
            this.props.onReset?.();
          }}
        >
          {t("Voltar")}
        </button>
      </div>
    );
  }
}
