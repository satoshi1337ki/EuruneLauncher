import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Catalog } from "./screens/Catalog";
import { BootScreen } from "./screens/BootScreen";
import { Cosmetics } from "./screens/Cosmetics";
import { Home } from "./screens/Home";
import { SettingsScreen } from "./screens/SettingsScreen";
import { BackgroundCanvas } from "./components/BackgroundCanvas";
import { Blueprint } from "./components/Blueprint";
import { ProfileModal } from "./components/ProfileModal";
import { TitleBar } from "./components/TitleBar";
import type { Account, JavaInfo, Progress, Settings, VersionSummary } from "./types";

type Screen = "home" | "versions" | "catalog" | "cosmetics" | "settings";
type Loader = "vanilla" | "fabric" | "forge";
type Channel = "release" | "snapshot" | "all";

const CHANNELS: Array<{ id: Channel; label: string }> = [
  { id: "release", label: "релизы" },
  { id: "snapshot", label: "снапшоты" },
  { id: "all", label: "все" }
];

const LOADERS: Array<{ id: Loader; label: string }> = [
  { id: "vanilla", label: "ваниль" },
  { id: "fabric", label: "fabric" },
  { id: "forge", label: "forge" }
];

const NAV: Array<{ id: Screen; label: string }> = [
  { id: "home", label: "главная" },
  { id: "versions", label: "версии" },
  { id: "catalog", label: "каталог" },
  { id: "cosmetics", label: "косметика" },
  { id: "settings", label: "настройки" }
];

const MAX_LOG_LINES = 400;

const DEFAULT_SETTINGS: Settings = {
  memory_mb: 4096,
  java_path: "",
  jvm_args: "",
  keep_open: true,
  discord_confirmed: false,
  discord_url: "",
  api_url: "",
  player_secret: ""
};

function trimLog(lines: string[]): string[] {
  return lines.length > MAX_LOG_LINES ? lines.slice(lines.length - MAX_LOG_LINES) : lines;
}

function typeLabel(type: string): string {
  switch (type) {
    case "release":
      return "release";
    case "snapshot":
      return "snapshot";
    case "old_beta":
      return "beta";
    case "old_alpha":
      return "alpha";
    default:
      return type;
  }
}

function shortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
}

function formatMemory(megabytes: number): string {
  const gigabytes = megabytes / 1024;
  return `${Number.isInteger(gigabytes) ? gigabytes : gigabytes.toFixed(1)} ГБ`;
}

function makeSecret(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [booted, setBooted] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [localVersions, setLocalVersions] = useState<string[]>([]);

  useEffect(() => {
    void invoke<string[]>("local_versions")
      .then((list) => setLocalVersions(list))
      .catch(() => undefined);
  }, []);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [channel, setChannel] = useState<Channel>("release");
  const [selected, setSelected] = useState<string | null>(null);
  const [loader, setLoader] = useState<Loader>("vanilla");
  const [installedTarget, setInstalledTarget] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [java, setJava] = useState<JavaInfo | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const consoleRef = useRef<HTMLDivElement | null>(null);
  const settingsReady = useRef(false);
  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    let disposed = false;

    invoke<VersionSummary[]>("fetch_versions")
      .then((list) => {
        if (disposed) return;
        setVersions(list);
        setSelected((current) => current ?? list.find((item) => item.type === "release")?.id ?? null);
      })
      .catch((err) => {
        if (!disposed) setError(String(err));
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });

    invoke<Account | null>("get_account")
      .then((stored) => {
        if (!disposed) setAccount(stored);
      })
      .catch(() => undefined);

    invoke<JavaInfo | null>("detect_java")
      .then((found) => {
        if (!disposed) setJava(found);
      })
      .catch(() => undefined);

    invoke<Settings>("get_settings")
      .then((stored) => {
        if (disposed) return;
        setSettings(
          stored.player_secret ? stored : { ...stored, player_secret: makeSecret() }
        );
        settingsReady.current = true;
      })
      .catch(() => {
        settingsReady.current = true;
      });

    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    if (!settingsReady.current) return;
    const timer = setTimeout(() => {
      void invoke("save_settings", { settings }).catch((err) => setError(String(err)));
    }, 600);
    return () => clearTimeout(timer);
  }, [settings]);

  useEffect(() => {
    setInstalledTarget(null);
  }, [loader, selected]);

  useEffect(() => {
    const unlisten: Array<() => void> = [];
    let active = true;

    const register = async () => {
      const progressStop = await listen<Progress>("launch-progress", (event) => {
        if (!active) return;
        setProgress(event.payload);
        if (event.payload.phase === "running") {
          setBusy(false);
          if (!settingsRef.current.keep_open) {
            void getCurrentWindow().minimize();
          }
        }
      });
      const logStop = await listen<string>("game-log", (event) => {
        if (!active) return;
        setLog((prev) => trimLog([...prev, event.payload]));
      });
      const exitStop = await listen<number>("game-exit", (event) => {
        if (!active) return;
        setLog((prev) => trimLog([...prev, `— игра завершена, код ${event.payload}`]));
        setBusy(false);
        setProgress(null);
        void invoke<JavaInfo | null>("detect_java")
          .then((found) => {
            if (active) setJava(found);
          })
          .catch(() => undefined);
      });

      if (active) {
        unlisten.push(progressStop, logStop, exitStop);
      } else {
        progressStop();
        logStop();
        exitStop();
      }
    };

    void register();

    return () => {
      active = false;
      unlisten.forEach((stop) => stop());
    };
  }, []);

  useEffect(() => {
    const node = consoleRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [log]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return versions
      .filter((version) => (channel === "all" ? true : version.type === channel))
      .filter((version) => (needle ? version.id.toLowerCase().includes(needle) : true))
      .slice(0, 250);
  }, [channel, query, versions]);

  const current = useMemo(
    () => versions.find((version) => version.id === selected) ?? null,
    [selected, versions]
  );

  const launchId = loader === "vanilla" ? selected : installedTarget;
  const ready = Boolean(selected) && (loader === "vanilla" || Boolean(installedTarget));

  const launch = useCallback(async () => {
    if (!launchId || busy) return;
    setBusy(true);
    setError(null);
    setProgress(null);
    setLog([`$ запуск ${launchId}`]);

    try {
      await invoke("launch_game", {
        versionId: launchId,
        maxMemoryMb: settingsRef.current.memory_mb,
        javaPath: null,
        loader: loader === "vanilla" ? null : loader,
        mcVersion: selected
      });
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  }, [busy, launchId, loader, selected]);

  const installLoader = useCallback(async () => {
    if (!selected || loader === "vanilla" || installing) return;
    setInstalling(true);
    setError(null);
    setLog((prev) => trimLog([...prev, `$ установка ${loader} для ${selected}`]));
    try {
      const id = await invoke<string>("install_loader", { loader, mcVersion: selected });
      setInstalledTarget(id);
      setLog((prev) => trimLog([...prev, `— установлено: ${id}`]));
    } catch (err) {
      setError(String(err));
    } finally {
      setInstalling(false);
    }
  }, [installing, loader, selected]);

  const openFolder = useCallback(() => {
    void invoke("open_instance_dir", { versionId: launchId ?? null }).catch((err) => setError(String(err)));
  }, [launchId]);

  const percent =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0;

  return (
    <div className="app">
      <BackgroundCanvas />
      <TitleBar accountName={account?.name} onAccount={() => setProfileOpen(true)} />

      {booted && (
        <nav className="navbar">
          <div className="nav-tabs">
            {NAV.map((item) => (
              <button
                key={item.id}
                className={screen === item.id ? "nav-tab nav-tab-active" : "nav-tab"}
                onClick={() => setScreen(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="nav-meta">
            <span className="micro">{account ? account.name : "гость"}</span>
            <span className="hairline-v" />
            <span className="micro">{java ? `java ${java.major}` : "java —"}</span>
          </div>
        </nav>
      )}

      <div className="screens">
        <Blueprint />
        {!booted && (
          <BootScreen
            account={account}
            settings={settings}
            onChange={setSettings}
            onDone={() => setBooted(true)}
            onError={(message) => setError(message)}
          />
        )}

        {booted && screen === "home" && (
          <Home
            accountName={account?.name}
            version={selected}
            loader={loader === "vanilla" ? "ваниль" : loader}
            memoryLabel={formatMemory(settings.memory_mb)}
            javaLabel={java ? `java ${java.major}` : "java не найдена"}
            versionsCount={versions.length}
            busy={busy}
            ready={ready}
            onPlay={() => void launch()}
            onVersions={() => setScreen("versions")}
            onCatalog={() => setScreen("catalog")}
            onCosmetics={() => setScreen("cosmetics")}
            onSettings={() => setScreen("settings")}
          />
        )}

        {booted && screen === "versions" && (
          <div className="shell">
            <aside className="rail">
              <div className="rail-top">
                <span className="micro">
                  {loading ? "синхронизация" : `версии · ${versions.length}`}
                </span>
                <input
                  className="search"
                  placeholder="поиск версии"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  spellCheck={false}
                />
                <div className="chips">
                  {CHANNELS.map((item) => (
                    <button
                      key={item.id}
                      className={channel === item.id ? "chip chip-active" : "chip"}
                      onClick={() => setChannel(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="version-list">
                {localVersions.includes("26.3") && (
                  <button
                    className={
                      selected === "26.3"
                        ? "version version-active version-pulse"
                        : "version version-pulse"
                    }
                    onClick={() => {
                      setSelected("26.3");
                      setLoader("vanilla");
                    }}
                  >
                    <span className="version-id">Pulse</span>
                    <span className="version-meta">26.3 · локальный клиент</span>
                  </button>
                )}
                {loading && <div className="list-empty">запрос к mojang…</div>}
                {!loading &&
                  filtered.map((version) => (
                    <button
                      key={version.id}
                      className={version.id === selected ? "version version-active" : "version"}
                      onClick={() => setSelected(version.id)}
                    >
                      <span className="version-id">{version.id}</span>
                      <span className="version-meta">
                        {typeLabel(version.type)} · {shortDate(version.releaseTime)}
                      </span>
                    </button>
                  ))}
                {!loading && filtered.length === 0 && (
                  <div className="list-empty">ничего не найдено</div>
                )}
              </div>

              <div className="rail-foot">
                <span className="micro">{filtered.length} в списке</span>
                <button className="rail-action" onClick={openFolder}>
                  папка
                </button>
              </div>
            </aside>

            <main className="stage">
              <span className="hud-chip hud-tr">phase · {progress?.phase ?? "idle"}</span>
              <span className="hud-chip hud-br">
                {java
                  ? `java ${java.major} · ${java.source === "runtime" ? "bundled" : "system"}`
                  : "java · поиск"}
              </span>

              <div className="stage-inner">
                <div className="hero" key={selected ?? "none"}>
                  <span className="micro">// выбранная версия</span>
                  <h1 className="display">{selected ?? "—"}</h1>
                  <div className="hero-meta">
                    <span className="tag">{current ? typeLabel(current.type) : "версия"}</span>
                    <span className="hairline-v" />
                    <span className="meta">
                      {current ? shortDate(current.releaseTime) : "нет данных"}
                    </span>
                    <span className="hairline-v" />
                    <span className="meta">{formatMemory(settings.memory_mb)} ram</span>
                  </div>
                </div>

                <div className="loader-panel">
                  <div className="loader-head">
                    <span className="micro">загрузчик</span>
                    <span className="loader-state">
                      {loader === "vanilla"
                        ? "чистая игра"
                        : installedTarget
                          ? "установлен"
                          : "не установлен"}
                    </span>
                  </div>

                  <div className="loader-body">
                    <div className="segmented">
                      {LOADERS.map((item) => (
                        <button
                          key={item.id}
                          className={loader === item.id ? "seg seg-active" : "seg"}
                          onClick={() => setLoader(item.id)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>

                    {loader !== "vanilla" && (
                      <button
                        className="btn-primary btn-small"
                        disabled={!selected || installing}
                        onClick={() => void installLoader()}
                      >
                        {installing ? "Ставлю…" : installedTarget ? "Переустановить" : "Установить"}
                      </button>
                    )}
                  </div>

                  <span className="loader-target">
                    {loader === "vanilla"
                      ? "запуск без модов, как в обычном лаунчере"
                      : installedTarget ?? "выбери версию игры слева и нажми «Установить»"}
                  </span>
                </div>

                <div className="mem">
                  <span className="micro mem-label">память</span>
                  <input
                    className="slider"
                    type="range"
                    min={1024}
                    max={16384}
                    step={512}
                    value={settings.memory_mb}
                    onChange={(event) =>
                      setSettings((prev) => ({
                        ...prev,
                        memory_mb: Number(event.target.value)
                      }))
                    }
                  />
                  <span className="mem-value">{formatMemory(settings.memory_mb)}</span>
                </div>

                <div className="actions">
                  <button
                    className="btn-primary"
                    disabled={!ready || busy}
                    onClick={() => void launch()}
                  >
                    {busy ? "Подготовка…" : "Играть"}
                    <span aria-hidden>→</span>
                  </button>
                  <button className="btn-ghost" onClick={() => setScreen("catalog")}>
                    Каталог
                  </button>
                  {loader !== "vanilla" && !installedTarget && (
                    <span className="micro">сначала установи загрузчик</span>
                  )}
                </div>

                {progress && (
                  <div className="progress">
                    <div className="progress-head">
                      <span className="progress-message">{progress.message}</span>
                      <span className="progress-value">
                        {progress.total > 0 ? `${percent}%` : "···"}
                      </span>
                    </div>
                    <div className="progress-track">
                      <div
                        className={
                          progress.total > 0 ? "progress-fill" : "progress-fill progress-fill-wait"
                        }
                        style={progress.total > 0 ? { width: `${percent}%` } : undefined}
                      />
                    </div>
                  </div>
                )}

                <section className="console">
                  <div className="console-head">
                    <span className="micro">вывод</span>
                    <button className="ghost-mini" onClick={() => setLog([])}>
                      очистить
                    </button>
                  </div>
                  <div className="console-body" ref={consoleRef}>
                    {log.length === 0 ? (
                      <span className="console-empty">здесь появится вывод игры</span>
                    ) : (
                      log.map((line, index) => (
                        <div className="log-line" key={`${index}-${line.slice(0, 12)}`}>
                          {line}
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </main>
          </div>
        )}

        {booted && screen === "catalog" && (
          <Catalog
            gameVersion={selected ?? ""}
            loader={loader === "vanilla" ? null : loader}
            versions={versions}
            onError={(message) => setError(message)}
          />
        )}

        {booted && screen === "cosmetics" && (
          <Cosmetics
            account={account}
            secret={settings.player_secret}
            onError={(message) => setError(message)}
          />
        )}

        {booted && screen === "settings" && (
          <SettingsScreen
            settings={settings}
            onChange={setSettings}
            javaInfo={java}
            onOpenFolder={openFolder}
          />
        )}

        {error && (
          <div className="error error-floating" onClick={() => setError(null)} title="Скрыть">
            {error}
          </div>
        )}
      </div>

      {profileOpen && (
        <ProfileModal
          account={account}
          onAccount={(next) => {
            setAccount(next);
            setProfileOpen(false);
          }}
          onClose={() => setProfileOpen(false)}
        />
      )}
    </div>
  );
}
