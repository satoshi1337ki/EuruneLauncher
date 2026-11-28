import { check } from "@tauri-apps/plugin-updater";
import type { Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export async function findUpdate(): Promise<Update | null> {
  try {
    return await check();
  } catch {
    return null;
  }
}

export async function applyUpdate(update: Update, onProgress: (percent: number) => void) {
  let total = 0;
  let received = 0;

  await update.downloadAndInstall((event) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? 0;
    } else if (event.event === "Progress") {
      received += event.data.chunkLength;
      if (total > 0) onProgress(Math.min(100, Math.round((received / total) * 100)));
    } else if (event.event === "Finished") {
      onProgress(100);
    }
  });

  await relaunch();
}
