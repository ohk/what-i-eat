import { buildPushPayload } from "@block65/webcrypto-web-push";
import type { Env } from "../types";

interface SubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  reminder_times: string;
}

function vapidKeys(env: Env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return null;
  }
  return {
    subject: env.VAPID_SUBJECT ?? "mailto:reminders@what-i-ate.example",
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
  };
}

function parseTimes(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * Cron runs hourly (see wrangler.jsonc `triggers.crons`). We send a reminder to
 * any subscription whose configured reminder times include the current UTC hour.
 * Times are stored as "HH:MM" strings; we match on the hour.
 */
export async function sendMealReminders(env: Env): Promise<void> {
  const vapid = vapidKeys(env);
  if (!vapid) return;

  const now = new Date();
  const currentHour = now.getUTCHours();

  const { results } = await env.DB.prepare(
    "SELECT id, endpoint, p256dh, auth, reminder_times FROM push_subscriptions",
  ).all<SubscriptionRow>();

  const subs = results ?? [];

  const message = {
    data: {
      title: "What I Eat",
      body: "Time to log your meal 🍽️",
      url: "/meals",
    },
    options: { ttl: 3600, urgency: "normal" as const },
  };

  await Promise.all(
    subs.map(async (sub) => {
      const times = parseTimes(sub.reminder_times);
      const matches = times.some((t) => {
        const hour = Number(t.split(":")[0]);
        return Number.isFinite(hour) && hour === currentHour;
      });
      if (!matches) return;

      try {
        const payload = await buildPushPayload(
          message,
          {
            endpoint: sub.endpoint,
            expirationTime: null,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          vapid,
        );

        const res = await fetch(sub.endpoint, {
          method: payload.method,
          headers: payload.headers,
          body: payload.body,
        });

        if (res.status === 404 || res.status === 410) {
          await env.DB.prepare("DELETE FROM push_subscriptions WHERE id = ?")
            .bind(sub.id)
            .run();
        }
      } catch {
        // Swallow per-subscription failures so one bad endpoint doesn't
        // abort the whole batch.
      }
    }),
  );
}
