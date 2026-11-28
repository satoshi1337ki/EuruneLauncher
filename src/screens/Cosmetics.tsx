import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { API_URL } from "../config";
import { SkinViewer3D } from "../components/SkinViewer3D";
import type { Account } from "../types";

type Kind = "skin" | "cape";

type CatalogItem = {
  id: string;
  kind: string;
  title: string;
  url: string;
};

type Props = {
  account: Account | null;
  secret: string;
  onError: (message: string) => void;
};

type PickedFile = { name: string; base64: string; preview: string };

type SavedSkin = { id: string; name: string; kind: Kind; base64: string; at: number };

const STORAGE_KEY = "eurune.skins.v1";
const SAVED_LIMIT = 8;

function readSaved(): SavedSkin[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedSkin[]) : [];
  } catch {
    return [];
  }
}

function writeSaved(list: SavedSkin[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // переполнение хранилища не должно ломать экран
  }
}

export function Cosmetics({ account, secret, onError }: Props) {
  const [kind, setKind] = useState<Kind>("skin");
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [saved, setSaved] = useState<SavedSkin[]>(readSaved);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [preview, setPreview] = useState<{ src: string; kind: Kind } | null>(null);

  const activePreview = file?.preview ?? (preview?.kind === kind ? preview.src : null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/catalog?kind=${kind}`);
      const data = (await response.json()) as { items?: CatalogItem[] };
      setItems(data.items ?? []);
    } catch (err) {
      onError(String(err));
    } finally {
      setLoading(false);
    }
  }, [kind, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    if (!chosen) return;
    if (chosen.size > 128 * 1024) {
      onError("файл больше 128 КБ — сожми png");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      setFile({ name: chosen.name, base64, preview: URL.createObjectURL(chosen) });
      setMessage(null);
    };
    reader.readAsDataURL(chosen);
  }

  async function ensureRegistered(target: Account): Promise<void> {
    await fetch(`${API_URL}/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ uuid: target.uuid, name: target.name })
    }).catch(() => undefined);
  }

  async function upload() {
    if (!account || !file) return;
    setBusy(true);
    setMessage(null);
    await ensureRegistered(account);
    try {
      const response = await fetch(`${API_URL}/cosmetics`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ uuid: account.uuid, secret, kind, data: file.base64 })
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "не удалось загрузить");
      remember(file, kind);
      setMessage("сохранено — мод подхватит при следующем заходе");
    } catch (err) {
      onError(String(err));
    } finally {
      setBusy(false);
    }
  }

  function remember(picked: PickedFile, targetKind: Kind) {
    const entry: SavedSkin = {
      id: crypto.randomUUID?.() ?? String(Date.now()),
      name: picked.name.replace(/\.png$/i, ""),
      kind: targetKind,
      base64: picked.base64,
      at: Date.now()
    };
    const next = [entry, ...saved.filter((item) => item.base64 !== entry.base64)].slice(
      0,
      SAVED_LIMIT
    );
    setSaved(next);
    writeSaved(next);
  }

  function forget(id: string) {
    const next = saved.filter((item) => item.id !== id);
    setSaved(next);
    writeSaved(next);
  }

  async function applySaved(entry: SavedSkin) {
    if (!account) return;
    setBusy(true);
    setMessage(null);
    await ensureRegistered(account);
    try {
      const response = await fetch(`${API_URL}/cosmetics`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ uuid: account.uuid, secret, kind: entry.kind, data: entry.base64 })
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "не удалось применить");
      setMessage(`применено: ${entry.name}`);
    } catch (err) {
      onError(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function apply(item: CatalogItem) {
    if (!account) return;
    setBusy(true);
    setMessage(null);
    await ensureRegistered(account);
    try {
      const response = await fetch(`${API_URL}/cosmetics/catalog`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ uuid: account.uuid, secret, kind, id: item.id })
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "не удалось применить");
      setMessage(`применено: ${item.title}`);
    } catch (err) {
      onError(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cosmetics">
      <div className="cosmetics-head">
        <span className="micro">косметика</span>
        <h2 className="catalog-title">Скин и плащ</h2>
        <div className="catalog-tools">
          <div className="chips">
            <button
              className={kind === "skin" ? "chip chip-active" : "chip"}
              onClick={() => {
                setKind("skin");
                setFile(null);
                setMessage(null);
              }}
            >
              скин
            </button>
            <button
              className={kind === "cape" ? "chip chip-active" : "chip"}
              onClick={() => {
                setKind("cape");
                setFile(null);
                setMessage(null);
              }}
            >
              плащ
            </button>
          </div>
          <span className="micro">
            {account ? `${account.name} · ${account.uuid}` : "сначала задай ник в профиле"}
          </span>
        </div>
      </div>

      <div className="cosmetics-grid">
        <section className="upload-panel">
          <span className="micro">своя картинка · png до 128 кб</span>
          <div className="preview-box">
            {activePreview ? (
              <SkinViewer3D
                skinUrl={
                  kind === "skin"
                    ? activePreview
                    : account
                      ? `${API_URL}/skin/${account.uuid}`
                      : null
                }
                capeUrl={kind === "cape" ? activePreview : null}
              />
            ) : (
              <span>{kind === "skin" ? "64×64" : "64×32"}</span>
            )}
          </div>
          <button type="button" className="file-button" onClick={() => fileInputRef.current?.click()}>
            <span className="file-button-label">{file ? file.name : "Добавить файл"}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png"
            onChange={pick}
            style={{ display: "none" }}
          />
          <button
            className="btn-primary btn-small"
            disabled={!file || !account || busy}
            onClick={() => void upload()}
          >
            {busy ? "Загружаю…" : "Загрузить"}
          </button>
          {message && <span className="catalog-notice">{message}</span>}
        </section>

        <section className="catalog-block">
          <div className="catalog-status">
            <span className="micro">каталог</span>
            <span className="micro">
              {loading ? "загружаю…" : `${items.length} работ`}
            </span>
          </div>

          <div className="cosmetics-cards">
            {items.map((item) => (
              <article
                className="card card-selectable"
                key={item.id}
                onClick={() => setPreview({ src: item.url, kind })}
              >
                <div className="card-icon">
                  <img src={item.url} alt="" loading="lazy" />
                </div>
                <div className="card-body">
                  <h3 className="card-title">{item.title}</h3>
                  <div className="card-foot">
                    <button
                      className="card-btn"
                      disabled={!account || busy}
                      onClick={() => void apply(item)}
                    >
                      применить
                    </button>
                  </div>
                </div>
              </article>
            ))}
            {!loading && items.length === 0 && (
              <div className="list-empty">каталог пуст — наполни его через API</div>
            )}
          </div>
        </section>
      </div>

      <section className="saved-block">
        <div className="catalog-status">
          <span className="micro">мои скины · локально</span>
          <span className="micro">{saved.length} сохранено</span>
        </div>

        <div className="cosmetics-cards">
          {saved.map((entry) => (
            <article className="card card-selectable" key={entry.id}>
              <div className="card-icon">
                <img
                  src={`data:image/png;base64,${entry.base64}`}
                  alt=""
                  onClick={() => {
                    setKind(entry.kind);
                    setPreview({
                      src: `data:image/png;base64,${entry.base64}`,
                      kind: entry.kind
                    });
                  }}
                />
              </div>
              <div className="card-body">
                <h3 className="card-title">{entry.name}</h3>
                <div className="card-foot">
                  <button
                    className="card-btn"
                    disabled={!account || busy}
                    onClick={() => void applySaved(entry)}
                  >
                    применить
                  </button>
                  <button className="ghost-mini" onClick={() => forget(entry.id)}>
                    удалить
                  </button>
                </div>
              </div>
            </article>
          ))}
          {saved.length === 0 && (
            <div className="list-empty">здесь появятся скины, которые ты загрузил</div>
          )}
        </div>
      </section>
    </div>
  );
}
