import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const push = new Hono<AppEnv>();

push.use("*", async (c, next) => {
  const key = getAccessKey(c);
  if (!key) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const role = await validateKey(c, key);
  if (!role) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  c.set("role", role);
  await next();
});

push.get("/public-key", (c) => {
  const publicKey = c.env.VAPID_PUBLIC_KEY ?? null;
  return c.json({ enabled: Boolean(publicKey), publicKey });
});

interface SubscribeBody {
  subscription?: {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
  };
  reminder_times?: string[];
}

push.post("/subscribe", async (c) => {
  const body = await c.req.json<SubscribeBody>();
  const sub = body.subscription;
  const endpoint = sub?.endpoint;
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;

  if (!endpoint || !p256dh || !auth) {
    return c.json({ error: "Invalid subscription" }, 400);
  }

  const reminderTimes = Array.isArray(body.reminder_times)
    ? body.reminder_times.filter((t) => /^\d{1,2}:\d{2}$/.test(t))
    : [];

  const now = new Date().toISOString();
  const existing = await c.env.DB.prepare(
    "SELECT id FROM push_subscriptions WHERE endpoint = ?",
  )
    .bind(endpoint)
    .first<{ id: string }>();

  if (existing) {
    await c.env.DB.prepare(
      "UPDATE push_subscriptions SET p256dh = ?, auth = ?, reminder_times = ?, role = ?, updated_at = ? WHERE endpoint = ?",
    )
      .bind(p256dh, auth, JSON.stringify(reminderTimes), c.get("role"), now, endpoint)
      .run();
  } else {
    await c.env.DB.prepare(
      "INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, reminder_times, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(
        crypto.randomUUID(),
        endpoint,
        p256dh,
        auth,
        JSON.stringify(reminderTimes),
        c.get("role"),
        now,
        now,
      )
      .run();
  }

  return c.json({ ok: true });
});

push.post("/unsubscribe", async (c) => {
  const body = await c.req.json<{ endpoint?: string }>();
  if (!body.endpoint) {
    return c.json({ error: "endpoint is required" }, 400);
  }
  await c.env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?")
    .bind(body.endpoint)
    .run();
  return c.json({ ok: true });
});

export default push;
