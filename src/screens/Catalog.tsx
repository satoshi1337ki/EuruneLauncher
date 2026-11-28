import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { CatalogHit, VersionSummary } from "../types";

const KINDS = [
  { id: "mod", label: "моды" },
  { id: "resourcepack", label: "ресурспаки" },
  { id: "shader", label: "шейдеры" },
  { id: "modpack", label: "модпаки" }
] as const;

type Kind = (typeof KINDS)[number]["id"];
type Loader = "fabric" | "forge";

type Props = {
  gameVersion: string;
  loader: string | null;
  versions: VersionSummary[];
  onError: (message: string) => void;
};

function formatDownloads(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} млн`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)} тыс`;
  return String(value);
}

function folderFor(kind: Kind): string {
  if (kind === "resourcepack") return "resourcepacks";
  if (kind === "shader") return "shaderpacks";
  if (kind === "modpack") return "modpacks";
  return "mods";
}

const PAGE_SIZE = 24;

export function Catalog({ gameVersion, loader, versions, onError }: Props) {
  const [kind, setKind] = useState<Kind>("mod");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [hits, setHits] = useState<CatalogHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [pending, setPending] = useState<CatalogHit | null>(null);
  const [targetVersion, setTargetVersion] = useState(gameVersion);
  const [targetLoader, setTargetLoader] = useState<Loader>(
    loader === "forge" ? "forge" : "fabric"
  );
  const [installing, setInstalling] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const search = useCallback(async () => {
    setLoading(true);
    try {
      const loaderArg = kind === "mod" ? loader : null;
      const result = await invoke<CatalogHit[]>("catalog_search", {
        query,
        kind,
        gameVersion,
        loader: loaderArg,
        offset: page * PAGE_SIZE
      });
      setHits(result);
    } catch (err) {
      onError(String(err));
    } finally {
      setLoading(false);
    }
  }, [gameVersion, kind, loader, onError, page, query]);

  useEffect(() => {
    setPage(0);
  }, [gameVersion, kind, query]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void search();
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const releaseOptions = useMemo(() => {
    const releases = versions.filter((item) => item.type === "release").slice(0, 120);
    if (gameVersion && !releases.some((item) => item.id === gameVersion)) {
      const current = versions.find((item) => item.id === gameVersion);
      if (current) releases.unshift(current);
    }
    return releases;
  }, [gameVersion, versions]);

  function openInstall(hit: CatalogHit) {
    if (kind === "modpack") {
      setNotice("модпаки пока только в каталоге: установка появится позже");
      return;
    }
    setPending(hit);
    setTargetVersion(gameVersion || releaseOptions[0]?.id || "");
    setTargetLoader(loader === "forge" ? "forge" : "fabric");
    setModalError(null);
  }

  async function confirmInstall() {
    if (!pending) return;
    if (!targetVersion) {
      setModalError("Выбери версию игры");
      return;
    }
    setInstalling(true);
    setModalError(null);
    try {
      const file = await invoke<string>("catalog_install", {
        projectId: pending.project_id,
        kind,
        gameVersion: targetVersion,
        loader: kind === "mod" ? targetLoader : null,
        instanceId: targetVersion
      });
      setNotice(`${pending.title}: ${file} → ${targetVersion}/${folderFor(kind)}`);
      setPending(null);
    } catch (err) {
      setModalError(String(err));
    } finally {
      setInstalling(false);
    }
  }

  return (
    <div className="catalog">
      <div className="catalog-head">
        <span className="micro">каталог · modrinth</span>
        <h2 className="catalog-title">Контент под {gameVersion || "версию"}</h2>
        <div className="catalog-tools">
          <div className="chips">
            {KINDS.map((item) => (
              <button
                key={item.id}
                className={kind === item.id ? "chip chip-active" : "chip"}
                onClick={() => {
                  setKind(item.id);
                  setNotice(null);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <input
            className="search catalog-search"
            placeholder="поиск по названию"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            spellCheck={false}
          />
        </div>
        <div className="catalog-status">
          <span className="micro">
            {loading ? "запрос к modrinth…" : `${hits.length} проектов`}
            {kind === "mod" && loader ? ` · ${loader}` : ""}
          </span>
          {notice && <span className="catalog-notice">{notice}</span>}
        </div>
      </div>

      <div className="catalog-grid">
        {hits.map((hit) => (
          <article className="card" key={hit.project_id}>
            <div className="card-icon">
              {hit.icon_url ? (
                <img src={hit.icon_url} alt="" loading="lazy" />
              ) : (
                <span>{hit.title.slice(0, 1).toUpperCase()}</span>
              )}
            </div>
            <div className="card-body">
              <h3 className="card-title">{hit.title}</h3>
              <p className="card-desc">{hit.description}</p>
              <div className="card-foot">
                <span className="micro">{formatDownloads(hit.downloads)} загрузок</span>
                <button
                  className="card-btn"
                  disabled={kind === "modpack"}
                  onClick={() => openInstall(hit)}
                >
                  {kind === "modpack" ? "скоро" : "установить"}
                </button>
              </div>
            </div>
          </article>
        ))}
        {!loading && hits.length === 0 && (
          <div className="list-empty">ничего не нашлось — смени запрос или версию игры</div>
        )}
      </div>

      <div className="catalog-pager">
        <button
          className="ghost-mini"
          disabled={page === 0 || loading}
          onClick={() => setPage((value) => Math.max(0, value - 1))}
        >
          ← назад
        </button>
        <span className="micro">страница {page + 1}</span>
        <button
          className="ghost-mini"
          disabled={loading || hits.length < PAGE_SIZE}
          onClick={() => setPage((value) => value + 1)}
        >
          вперёд →
        </button>
      </div>

      {pending && (
        <div className="overlay" onClick={() => setPending(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <span className="micro">установка · {folderFor(kind)}</span>
              <button className="ghost-mini" onClick={() => setPending(null)}>
                закрыть
              </button>
            </div>

            <div className="install-title">{pending.title}</div>
            <p className="panel-text">{pending.description}</p>

            <div className="panel">
              <label className="micro" htmlFor="install-version">
                версия игры
              </label>
              <select
                id="install-version"
                className="select"
                value={targetVersion}
                onChange={(event) => setTargetVersion(event.target.value)}
              >
                {releaseOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id}
                  </option>
                ))}
              </select>

              {kind === "mod" && (
                <>
                  <span className="micro">загрузчик</span>
                  <div className="segmented">
                    {(["fabric", "forge"] as Loader[]).map((item) => (
                      <button
                        key={item}
                        className={targetLoader === item ? "seg seg-active" : "seg"}
                        onClick={() => setTargetLoader(item)}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </>
              )}

              <span className="panel-muted">
                файл попадёт в instances\{targetVersion || "версия"}\{folderFor(kind)}
              </span>

              {modalError && <div className="error">{modalError}</div>}

              <button
                className="btn-primary btn-small"
                disabled={installing || !targetVersion}
                onClick={() => void confirmInstall()}
              >
                {installing ? "Качаю…" : "Установить"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
