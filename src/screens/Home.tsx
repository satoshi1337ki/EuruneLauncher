type Props = {
  accountName?: string;
  version: string | null;
  loader: string;
  memoryLabel: string;
  javaLabel: string;
  versionsCount: number;
  busy: boolean;
  ready: boolean;
  onPlay: () => void;
  onVersions: () => void;
  onCatalog: () => void;
  onCosmetics: () => void;
  onSettings: () => void;
};

export function Home({
  accountName,
  version,
  loader,
  memoryLabel,
  javaLabel,
  versionsCount,
  busy,
  ready,
  onPlay,
  onVersions,
  onCatalog,
  onCosmetics,
  onSettings
}: Props) {
  const subtitle = !version
    ? "Синхронизирую список версий"
    : ready
      ? "Всё готово к запуску"
      : "Нужно установить загрузчик или выбрать другую версию";

  return (
    <div className="home">
      <div className="home-hero">
        <span className="micro">// главное меню</span>
        <h1 className="display home-title">
          {accountName ? `Привет, ${accountName}` : "Добро пожаловать"}
        </h1>
        <p className="home-sub">{subtitle}</p>
      </div>

      <div className="launch-card">
        <div className="launch-info">
          <span className="micro">сейчас выбрано</span>
          <div className="launch-version">{version ?? "—"}</div>
          <div className="launch-details">
            <span>{loader}</span>
            <span className="dot-sep" />
            <span>{memoryLabel}</span>
            <span className="dot-sep" />
            <span>{javaLabel}</span>
          </div>
        </div>

        <div className="launch-actions">
          <button className="btn-primary btn-play" disabled={!ready || busy} onClick={onPlay}>
            {busy ? "Подготовка…" : "Играть"}
            <span aria-hidden>→</span>
          </button>
          <button className="btn-ghost" onClick={onVersions}>
            {ready ? "Сменить версию" : "Выбрать версию"}
          </button>
        </div>
      </div>

      <div className="tile-grid">
        <button className="tile" onClick={onVersions}>
          <span className="tile-index">01</span>
          <span className="tile-title">Версии</span>
          <span className="tile-meta">{versionsCount} доступно · fabric и forge</span>
        </button>

        <button className="tile" onClick={onCatalog}>
          <span className="tile-index">02</span>
          <span className="tile-title">Каталог</span>
          <span className="tile-meta">моды · ресурспаки · шейдеры</span>
        </button>

        <button className="tile" onClick={onCosmetics}>
          <span className="tile-index">03</span>
          <span className="tile-title">Косметика</span>
          <span className="tile-meta">свой скин · плащ · каталог</span>
        </button>

        <button className="tile" onClick={onSettings}>
          <span className="tile-index">04</span>
          <span className="tile-title">Настройки</span>
          <span className="tile-meta">память · java · папка</span>
        </button>
      </div>

      <div className="home-foot">
        <span className="micro">локальный профиль · без авторизации</span>
        <span className="micro">{version ? `инстанс ${version}` : "инстанс —"}</span>
      </div>
    </div>
  );
}
