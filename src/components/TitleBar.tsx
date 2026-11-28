import { getCurrentWindow } from "@tauri-apps/api/window";

type Props = {
  accountName?: string;
  onAccount: () => void;
};

export function TitleBar({ accountName, onAccount }: Props) {
  const appWindow = getCurrentWindow();

  return (
    <header className="titlebar">
      <div className="titlebar-left" data-tauri-drag-region>
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M12 2.6 21.4 12 12 21.4 2.6 12Z" />
            <path d="M12 8.6 15.4 12 12 15.4 8.6 12Z" />
          </svg>
        </span>
        <span className="brand-block">
          <span className="brand-title">Eurune</span>
          <span className="brand-sub">v0.1 · fabric / forge</span>
        </span>
      </div>

      <div className="titlebar-drag" data-tauri-drag-region />

      <div className="titlebar-right">
        <span className="status-dot" />
        <button className="titlebar-link" onClick={onAccount}>
          {accountName ?? "войти"}
        </button>
      </div>

      <div className="win-btns">
        <button className="win-btn" title="Свернуть" onClick={() => void appWindow.minimize()}>
          —
        </button>
        <button className="win-btn" title="Развернуть" onClick={() => void appWindow.toggleMaximize()}>
          ▢
        </button>
        <button className="win-btn win-btn-close" title="Закрыть" onClick={() => void appWindow.close()}>
          ✕
        </button>
      </div>
    </header>
  );
}
