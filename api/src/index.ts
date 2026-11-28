export interface Env {
  mc_launcher: D1Database;
  ADMIN_TOKEN?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_GUILD_ID?: string;
}

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

const UUID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/;
const MAX_IMAGE_BYTES = 128 * 1024;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" }
  });
}

function page(text: string): Response {
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Eurune</title><body style="margin:0;background:#000;color:#fff;font:14px system-ui;display:grid;place-items:center;height:100vh;text-align:center;padding:24px">${text}</body>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

function fromBase64(value: string): Uint8Array | null {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

function isPng(bytes: Uint8Array): boolean {
  return PNG_MAGIC.every((byte, index) => bytes[index] === byte);
}

async function playerExists(env: Env, uuid: string): Promise<boolean> {
  const row = await env.mc_launcher
    .prepare("SELECT uuid FROM players WHERE uuid = ?")
    .bind(uuid)
    .first<{ uuid: string }>();
  return Boolean(row);
}

/** Первый запрос с UUID задаёт секрет, дальше чужие записи отклоняются. */
async function checkSecret(env: Env, uuid: string, secret: string): Promise<boolean> {
  const row = await env.mc_launcher
    .prepare("SELECT secret FROM secrets WHERE uuid = ?")
    .bind(uuid)
    .first<{ secret: string }>();

  if (!row) {
    await env.mc_launcher
      .prepare("INSERT INTO secrets (uuid, secret) VALUES (?, ?)")
      .bind(uuid, secret)
      .run();
    return true;
  }
  return row.secret === secret;
}

async function serveImage(
  env: Env,
  uuid: string,
  column: "skin_blob" | "cape_blob"
): Promise<Response> {
  const row = await env.mc_launcher
    .prepare(`SELECT ${column} AS blob FROM players WHERE uuid = ?`)
    .bind(uuid)
    .first<{ blob: ArrayBuffer | null }>();

  if (!row || !row.blob) {
    return new Response("not found", { status: 404, headers: CORS });
  }

  return new Response(row.blob, {
    headers: {
      ...CORS,
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=300"
    }
  });
}

type RegisterBody = { uuid?: string; name?: string };
type UploadBody = { uuid?: string; secret?: string; kind?: string; data?: string };
type ApplyBody = { uuid?: string; secret?: string; kind?: string; id?: string };
type CatalogBody = { id?: string; kind?: string; title?: string; url?: string };
type ModBody = { mc?: string; loader?: string; version?: string; url?: string; sha1?: string | null };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }

    if (path === "/health") {
      return json({ ok: true });
    }

    // Лаунчер сообщает: этот UUID — наш игрок.
    if (path === "/register" && request.method === "POST") {
      let body: RegisterBody;
      try {
        body = (await request.json()) as RegisterBody;
      } catch {
        return json({ error: "bad json" }, 400);
      }

      const uuid = (body.uuid ?? "").trim().toLowerCase();
      const name = (body.name ?? "").trim();

      if (!UUID_RE.test(uuid)) return json({ error: "bad uuid" }, 400);
      if (name.length < 1 || name.length > 16) return json({ error: "bad name" }, 400);

      await env.mc_launcher
        .prepare(
          "INSERT INTO players (uuid, name, updated_at) VALUES (?, ?, ?) " +
            "ON CONFLICT(uuid) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at"
        )
        .bind(uuid, name, Date.now())
        .run();

      return json({ ok: true });
    }

    // Мод спрашивает: кто из этих игроков наш и какая у них косметика.
    if (path === "/players" && request.method === "GET") {
      const raw = url.searchParams.get("uuids") ?? "";
      const list = raw
        .split(",")
        .map((value) => value.trim().toLowerCase())
        .filter((value) => UUID_RE.test(value))
        .slice(0, 100);

      if (list.length === 0) return json({ players: {} });

      const placeholders = list.map(() => "?").join(",");
      const rows = await env.mc_launcher
        .prepare(`SELECT uuid, name, cape, skin FROM players WHERE uuid IN (${placeholders})`)
        .bind(...list)
        .all<Record<string, unknown>>();

      const players: Record<string, { name: string; cape: string | null; skin: string | null }> = {};
      for (const row of rows.results ?? []) {
        players[String(row.uuid)] = {
          name: String(row.name ?? ""),
          cape: row.cape ? String(row.cape) : null,
          skin: row.skin ? String(row.skin) : null
        };
      }

      return json({ players });
    }

    // Своя загрузка скина или плаща (PNG в base64).
    if (path === "/cosmetics" && request.method === "POST") {
      let body: UploadBody;
      try {
        body = (await request.json()) as UploadBody;
      } catch {
        return json({ error: "bad json" }, 400);
      }

      const uuid = (body.uuid ?? "").trim().toLowerCase();
      const secret = (body.secret ?? "").trim();
      const kind = body.kind ?? "";

      if (!UUID_RE.test(uuid)) return json({ error: "bad uuid" }, 400);
      if (kind !== "skin" && kind !== "cape") return json({ error: "bad kind" }, 400);
      if (secret.length < 16) return json({ error: "bad secret" }, 400);
      if (!(await playerExists(env, uuid))) return json({ error: "register first" }, 404);
      if (!(await checkSecret(env, uuid, secret))) return json({ error: "forbidden" }, 403);

      const bytes = fromBase64(body.data ?? "");
      if (!bytes || bytes.length === 0) return json({ error: "bad image" }, 400);
      if (bytes.length > MAX_IMAGE_BYTES) return json({ error: "image too big" }, 413);
      if (!isPng(bytes)) return json({ error: "only png" }, 415);

      const column = kind === "skin" ? "skin_blob" : "cape_blob";
      const urlColumn = kind === "skin" ? "skin" : "cape";
      const publicUrl = `${url.origin}/${kind === "skin" ? "skin" : "cape"}/${uuid}`;

      await env.mc_launcher
        .prepare(`UPDATE players SET ${column} = ?, ${urlColumn} = ?, updated_at = ? WHERE uuid = ?`)
        .bind(bytes.buffer, publicUrl, Date.now(), uuid)
        .run();

      return json({ ok: true, url: publicUrl });
    }

    // Применить элемент каталога к себе.
    if (path === "/cosmetics/catalog" && request.method === "POST") {
      let body: ApplyBody;
      try {
        body = (await request.json()) as ApplyBody;
      } catch {
        return json({ error: "bad json" }, 400);
      }

      const uuid = (body.uuid ?? "").trim().toLowerCase();
      const secret = (body.secret ?? "").trim();
      const kind = body.kind ?? "";
      const id = (body.id ?? "").trim();

      if (!UUID_RE.test(uuid)) return json({ error: "bad uuid" }, 400);
      if (kind !== "skin" && kind !== "cape") return json({ error: "bad kind" }, 400);
      if (secret.length < 16) return json({ error: "bad secret" }, 400);
      if (id.length === 0) return json({ error: "bad id" }, 400);
      if (!(await playerExists(env, uuid))) return json({ error: "register first" }, 404);
      if (!(await checkSecret(env, uuid, secret))) return json({ error: "forbidden" }, 403);

      const item = await env.mc_launcher
        .prepare("SELECT url FROM catalog WHERE id = ? AND kind = ?")
        .bind(id, kind)
        .first<{ url: string }>();

      if (!item) return json({ error: "not found" }, 404);

      const urlColumn = kind === "skin" ? "skin" : "cape";
      await env.mc_launcher
        .prepare(`UPDATE players SET ${urlColumn} = ?, updated_at = ? WHERE uuid = ?`)
        .bind(item.url, Date.now(), uuid)
        .run();

      return json({ ok: true, url: item.url });
    }

    // Отдача картинок модам.
    if (path.startsWith("/skin/") && request.method === "GET") {
      const uuid = path.slice("/skin/".length).toLowerCase();
      if (!UUID_RE.test(uuid)) return json({ error: "bad uuid" }, 400);
      return serveImage(env, uuid, "skin_blob");
    }

    if (path.startsWith("/cape/") && request.method === "GET") {
      const uuid = path.slice("/cape/".length).toLowerCase();
      if (!UUID_RE.test(uuid)) return json({ error: "bad uuid" }, 400);
      return serveImage(env, uuid, "cape_blob");
    }

    // Встроенный каталог.
    if (path === "/catalog" && request.method === "GET") {
      const kind = url.searchParams.get("kind") ?? "";
      if (kind !== "skin" && kind !== "cape") return json({ error: "bad kind" }, 400);

      const rows = await env.mc_launcher
        .prepare("SELECT id, kind, title, url FROM catalog WHERE kind = ? ORDER BY created_at DESC")
        .bind(kind)
        .all<Record<string, unknown>>();

      return json({ items: rows.results ?? [] });
    }

    // Наполнение каталога — только с ADMIN_TOKEN.
    if (path === "/catalog" && request.method === "PUT") {
      const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      if (!env.ADMIN_TOKEN || token !== env.ADMIN_TOKEN) {
        return json({ error: "forbidden" }, 403);
      }

      let body: CatalogBody;
      try {
        body = (await request.json()) as CatalogBody;
      } catch {
        return json({ error: "bad json" }, 400);
      }

      const id = (body.id ?? "").trim();
      const kind = body.kind ?? "";
      const title = (body.title ?? "").trim();
      const imageUrl = (body.url ?? "").trim();

      if (id.length === 0) return json({ error: "bad id" }, 400);
      if (kind !== "skin" && kind !== "cape") return json({ error: "bad kind" }, 400);
      if (title.length === 0) return json({ error: "bad title" }, 400);
      if (!/^https?:\/\//.test(imageUrl)) return json({ error: "bad url" }, 400);

      await env.mc_launcher
        .prepare(
          "INSERT INTO catalog (id, kind, title, url, created_at) VALUES (?, ?, ?, ?, ?) " +
            "ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, title = excluded.title, url = excluded.url"
        )
        .bind(id, kind, title, imageUrl, Date.now())
        .run();

      return json({ ok: true });
    }

    // Манифест сборок мода: лаунчер спрашивает свою версию и загрузчик.
    if (path === "/mods" && request.method === "GET") {
      const mc = url.searchParams.get("mc") ?? "";
      const loader = url.searchParams.get("loader") ?? "";

      if (mc.length === 0 || (loader !== "fabric" && loader !== "forge")) {
        return json({ error: "bad params" }, 400);
      }

      const row = await env.mc_launcher
        .prepare("SELECT mc, loader, version, url, sha1 FROM mods WHERE mc = ? AND loader = ?")
        .bind(mc, loader)
        .first<Record<string, unknown>>();

      if (!row) return json({ error: "not found" }, 404);
      return json(row);
    }

    // Регистрация сборки мода — только с ADMIN_TOKEN.
    if (path === "/mods" && request.method === "PUT") {
      const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      if (!env.ADMIN_TOKEN || token !== env.ADMIN_TOKEN) {
        return json({ error: "forbidden" }, 403);
      }

      let body: ModBody;
      try {
        body = (await request.json()) as ModBody;
      } catch {
        return json({ error: "bad json" }, 400);
      }

      const mc = (body.mc ?? "").trim();
      const loader = (body.loader ?? "").trim();
      const version = (body.version ?? "").trim();
      const manifestUrl = (body.url ?? "").trim();
      const sha1 = body.sha1 === null || body.sha1 === undefined ? null : String(body.sha1).trim();

      if (mc.length === 0) return json({ error: "bad mc" }, 400);
      if (loader !== "fabric" && loader !== "forge") return json({ error: "bad loader" }, 400);
      if (version.length === 0) return json({ error: "bad version" }, 400);
      if (!/^https?:\/\//.test(manifestUrl)) return json({ error: "bad url" }, 400);

      await env.mc_launcher
        .prepare(
          "INSERT INTO mods (mc, loader, version, url, sha1, updated_at) VALUES (?, ?, ?, ?, ?, ?) " +
            "ON CONFLICT(mc, loader) DO UPDATE SET version = excluded.version, url = excluded.url, " +
            "sha1 = excluded.sha1, updated_at = excluded.updated_at"
        )
        .bind(mc, loader, version, manifestUrl, sha1, Date.now())
        .run();

      return json({ ok: true });
    }

    if (path === "/discord/start" && request.method === "GET") {
      const uuid = (url.searchParams.get("uuid") ?? "").trim().toLowerCase();
      if (!UUID_RE.test(uuid)) return json({ error: "bad uuid" }, 400);
      if (!env.DISCORD_CLIENT_ID) return json({ error: "not configured" }, 500);

      const target = new URL("https://discord.com/oauth2/authorize");
      target.searchParams.set("client_id", env.DISCORD_CLIENT_ID);
      target.searchParams.set("response_type", "code");
      target.searchParams.set("scope", "identify");
      target.searchParams.set("redirect_uri", `${url.origin}/discord/callback`);
      target.searchParams.set("state", uuid);
      return Response.redirect(target.toString(), 302);
    }

    if (path === "/discord/callback" && request.method === "GET") {
      const code = url.searchParams.get("code");
      const uuid = (url.searchParams.get("state") ?? "").toLowerCase();
      if (!code || !UUID_RE.test(uuid)) return page("Не пришёл код авторизации. Попробуй ещё раз из лаунчера.");

      try {
        const form = new URLSearchParams({
          client_id: env.DISCORD_CLIENT_ID ?? "",
          client_secret: env.DISCORD_CLIENT_SECRET ?? "",
          grant_type: "authorization_code",
          code,
          redirect_uri: `${url.origin}/discord/callback`
        });

        const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: form
        });
        if (!tokenResponse.ok) return page("Discord отклонил код. Попробуй снова.");

        const tokenData = (await tokenResponse.json()) as { access_token?: string };
        if (!tokenData.access_token) return page("Не удалось получить токен.");

        const me = await fetch("https://discord.com/api/users/@me", {
          headers: { Authorization: `Bearer ${tokenData.access_token}` }
        });
        if (!me.ok) return page("Не удалось получить профиль Discord.");
        const profile = (await me.json()) as { id?: string; username?: string };
        if (!profile.id) return page("Discord не вернул ID.");

        await env.mc_launcher
          .prepare(
            "INSERT INTO discord_links (uuid, discord_id, username, updated_at) VALUES (?, ?, ?, ?) " +
              "ON CONFLICT(uuid) DO UPDATE SET discord_id = excluded.discord_id, " +
              "username = excluded.username, updated_at = excluded.updated_at"
          )
          .bind(uuid, profile.id, profile.username ?? null, Date.now())
          .run();

        return page("Готово. Аккаунт привязан — вернись в лаунчер и нажми «проверить подписку».");
      } catch {
        return page("Ошибка привязки. Попробуй позже.");
      }
    }

    if (path === "/discord/status" && request.method === "GET") {
      const uuid = (url.searchParams.get("uuid") ?? "").trim().toLowerCase();
      if (!UUID_RE.test(uuid)) return json({ error: "bad uuid" }, 400);

      const row = await env.mc_launcher
        .prepare("SELECT discord_id FROM discord_links WHERE uuid = ?")
        .bind(uuid)
        .first<{ discord_id: string }>();

      if (!row) return json({ linked: false, subscribed: false });

      const bot = env.DISCORD_BOT_TOKEN;
      const guild = env.DISCORD_GUILD_ID;
      if (!bot || !guild) return json({ linked: true, subscribed: false });

      const member = await fetch(
        `https://discord.com/api/guilds/${guild}/members/${row.discord_id}`,
        { headers: { Authorization: `Bot ${bot}` } }
      );

      return json({ linked: true, subscribed: member.ok });
    }

    return json({ error: "not found" }, 404);
  }
};
