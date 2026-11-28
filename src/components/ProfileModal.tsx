import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Account } from "../types";

type Props = {
  account: Account | null;
  onAccount: (account: Account) => void;
  onClose: () => void;
};

export function ProfileModal({ account, onAccount, onClose }: Props) {
  const [nick, setNick] = useState(account?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const result = await invoke<Account>("set_offline_account", { name: nick });
      onAccount(result);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <span className="micro">профиль</span>
          <button className="ghost-mini" onClick={onClose}>
            закрыть
          </button>
        </div>

        <div className="panel">
          <label className="micro" htmlFor="profile-nick">
            ник в игре
          </label>
          <input
            id="profile-nick"
            className="search"
            maxLength={16}
            value={nick}
            onChange={(event) => setNick(event.target.value)}
            spellCheck={false}
            placeholder="до 16 символов"
          />
          <span className="panel-muted">
            ник задаёт uuid: от него зависят скины, плащи и значок лаунчера
          </span>
          <button
            className="btn-primary btn-small"
            disabled={!nick.trim() || busy}
            onClick={() => void save()}
          >
            {busy ? "Сохраняю…" : "Сохранить ник"}
          </button>
          {error && <div className="error">{error}</div>}
        </div>

        {account && (
          <div className="modal-foot">
            <span className="panel-muted">uuid · {account.uuid}</span>
            <button className="ghost-mini" onClick={onClose}>
              готово
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
