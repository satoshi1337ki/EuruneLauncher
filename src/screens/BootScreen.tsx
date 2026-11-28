import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { DISCORD_URL } from "../config";
import { applyUpdate, findUpdate } from "../updater";
import type { Update } from "@tauri-apps/plugin-updater";
import type { BootstrapReport, Settings } from "../types";

type Props = {
  settings: Settings;
  onChange: (next: Settings) => void;
  onDone: () => void;
  onError: (message: string) => void;
};

type CheckState = "pending" | "ok" | "fail";

type CheckRow = {
  label: string;
  state: CheckState;
  value: string;
};

export function BootScreen({ settings, onChange, onDone, onError }: Props) {
  const [report, setReport] = useState<BootstrapReport | null>(null);
  const [ready, setReady] = useState(false);
  const [update, setUpdate] = useState<Update | null>(null);
  const [updating, setUpdating] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    void findUpdate().then((found) => setUpdate(found));
  }, []);

  useEffect(() => {
    let alive = true;
    const started = Date.now();

    invoke<BootstrapReport>("bootstrap_report")
      .then((result) => {
        if (alive) setReport(result);
      })
      .catch((err) => {
        if (alive) onError(String(err));
      })
      .finally(() => {
        const wait = Math.max(0, 850 - (Date.now() - started));
        setTimeout(() => {
          if (alive) setReady(true);
        }, wait);
      });

    return () => {
      alive = false;
    };
    // отчёт запрашивается один раз при открытии экрана
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows: CheckRow[] = [
    {
      label: "соединение с mojang",
      state: report ? (report.network ? "ok" : "fail") : "pending",
      value: report ? (report.network ? "есть" : "нет сети") : "проверяю"
    },
    {
      label: "java",
      state: report ? "ok" : "pending",
      value: report
        ? report.java
          ? `java ${report.java.major} · ${report.java.source === "runtime" ? "bundled" : "system"}`
          : "нет — скачается при первом запуске"
        : "проверяю"
    },
    {
      label: "данные лаунчера",
      state: report ? (report.data_dir ? "ok" : "fail") : "pending",
      value: report ? (report.data_dir ? "готово" : "нет доступа к папке") : "проверяю"
    },
    {
      label: "discord",
      state: settings.discord_confirmed ? "ok" : "pending",
      value: settings.discord_confirmed ? "подписка подтверждена" : "не подтверждена"
    }
  ];

  return (
    <div className="boot">
      <div className="boot-inner">
        <div className="boot-head">
          <span className="micro">eurune</span>
          <h1 className="display boot-title">Запуск</h1>
          <p className="boot-sub">Проверяю окружение и готовлюсь к старту</p>
        </div>

        <ul className="boot-checks">
          {rows.map((row, index) => (
            <li
              className={`check check-${row.state}`}
              key={row.label}
              style={{ animationDelay: `${index * 90}ms` }}
            >
              <span className="check-index">{String(index + 1).padStart(2, "0")}</span>
              <span className="check-dot" />
              <span className="check-label">{row.label}</span>
              <span className="check-value">{row.value}</span>
            </li>
          ))}
        </ul>

        {update && (
          <div className="boot-discord edge">
            <div className="boot-discord-head">
              <span className="label">обновление {update.version}</span>
              <span className="micro">сейчас {update.currentVersion}</span>
            </div>
            <div className="boot-discord-actions">
              <button
                className="btn-primary btn-small"
                disabled={updating}
                onClick={() => {
                  setUpdating(true);
                  applyUpdate(update, setProgress).catch((err) => {
                    onError(String(err));
                    setUpdating(false);
                  });
                }}
              >
                {updating
                  ? progress === null
                    ? "качаю…"
                    : `${progress}%`
                  : "обновить и перезапустить"}
              </button>
            </div>
          </div>
        )}

        <div className="boot-discord edge">
          <div className="boot-discord-head">
            <span className="label">Discord</span>
            <span className="micro">
              {settings.discord_confirmed ? "подписан" : "необязательный шаг"}
            </span>
          </div>

          <div className="boot-discord-actions">
            <button
              className="btn-ghost btn-compact"
              onClick={() => {
                void invoke("open_url", { url: DISCORD_URL }).catch((err) => onError(String(err)));
              }}
            >
              открыть сервер
            </button>
            {!settings.discord_confirmed && (
              <button
                className="btn-ghost btn-compact"
                onClick={() => onChange({ ...settings, discord_confirmed: true })}
              >
                я подписался
              </button>
            )}
          </div>

          <span className="micro boot-note">
            проверка подписки локальная: полноценная требует бота на сервере
          </span>
        </div>

        <button className="btn-primary boot-enter" disabled={!ready} onClick={onDone}>
          {ready ? "Войти в лаунчер" : "Проверяю…"}
          <span aria-hidden>→</span>
        </button>
      </div>

      <div className="boot-foot">
        <span className="micro">rust · tauri · 0.1</span>
        <span className="micro">локальный профиль, без microsoft</span>
      </div>
    </div>
  );
}
