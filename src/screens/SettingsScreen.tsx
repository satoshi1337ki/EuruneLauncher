import type { JavaInfo, Settings } from "../types";

type Props = {
  settings: Settings;
  onChange: (next: Settings) => void;
  javaInfo: JavaInfo | null;
  onOpenFolder: () => void;
};

function formatMemory(megabytes: number): string {
  const gigabytes = megabytes / 1024;
  return `${Number.isInteger(gigabytes) ? gigabytes : gigabytes.toFixed(1)} ГБ`;
}

export function SettingsScreen({ settings, onChange, javaInfo, onOpenFolder }: Props) {
  return (
    <div className="settings">
      <div className="settings-inner">
        <span className="micro">настройки</span>
        <h2 className="catalog-title">Только то, что нужно для игры</h2>

        <section className="set-section">
          <div className="set-row">
            <div className="set-label">
              <span className="label">Память</span>
              <span className="hint">-Xmx для JVM</span>
            </div>
            <div className="set-control set-control-inline">
              <input
                className="slider"
                type="range"
                min={1024}
                max={16384}
                step={512}
                value={settings.memory_mb}
                onChange={(event) =>
                  onChange({ ...settings, memory_mb: Number(event.target.value) })
                }
              />
              <span className="mem-value">{formatMemory(settings.memory_mb)}</span>
            </div>
          </div>

          <div className="set-row">
            <div className="set-label">
              <span className="label">Java</span>
              <span className="hint">пусто — выбрать автоматически</span>
            </div>
            <div className="set-control">
              <input
                className="search"
                placeholder="C:\Program Files\Java\bin\java.exe"
                value={settings.java_path}
                onChange={(event) => onChange({ ...settings, java_path: event.target.value })}
                spellCheck={false}
              />
              <span className="panel-muted">
                {javaInfo
                  ? `найдена java ${javaInfo.major} · ${javaInfo.source === "runtime" ? "скачана лаунчером" : "системная"}`
                  : "java не найдена — скачается при первом запуске"}
              </span>
            </div>
          </div>

          <div className="set-row">
            <div className="set-label">
              <span className="label">Аргументы JVM</span>
              <span className="hint">добавятся к запуску</span>
            </div>
            <div className="set-control">
              <input
                className="search"
                placeholder="-XX:+UseG1GC"
                value={settings.jvm_args}
                onChange={(event) => onChange({ ...settings, jvm_args: event.target.value })}
                spellCheck={false}
              />
            </div>
          </div>

          <div className="set-row">
            <div className="set-label">
              <span className="label">После запуска</span>
              <span className="hint">сворачивать лаунчер</span>
            </div>
            <div className="set-control">
              <button
                className={settings.keep_open ? "switch" : "switch switch-on"}
                role="switch"
                aria-checked={!settings.keep_open}
                onClick={() => onChange({ ...settings, keep_open: !settings.keep_open })}
              >
                <span className="switch-thumb" />
              </button>
            </div>
          </div>

          <div className="set-row">
            <div className="set-label">
              <span className="label">Данные</span>
              <span className="hint">версии, библиотеки, инстансы</span>
            </div>
            <div className="set-control">
              <button className="btn-ghost btn-compact" onClick={onOpenFolder}>
                открыть папку
              </button>
            </div>
          </div>
        </section>

        <span className="micro settings-note">изменения сохраняются автоматически</span>
      </div>
    </div>
  );
}
