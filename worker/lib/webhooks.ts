import type { Env } from "../types";
import { EVENT_TYPES, type AppEvent } from "./events";

/**
 * Webhooks: the event feed pushed to a URL. Each webhook keeps its own cursor
 * (last_seq) into `events`; a flush runs after every write request and on the
 * hourly cron. Delivery is at-least-once, in order, one event per POST,
 * signed with HMAC-SHA256 over `${timestamp}.${body}`.
 */
export interface WebhookRow {
  id: string;
  url: string;
  secret: string;
  events: string | null;
  description: string | null;
  active: number;
  last_seq: number;
  failures: number;
  last_status: number | null;
  last_error: string | null;
  last_attempt_at: string | null;
  last_success_at: string | null;
  created_by: string | null;
  created_at: string;
}

/** Consecutive failures before a webhook is switched off. */
const MAX_FAILURES = 30;
/** Events delivered per webhook per flush. */
const BATCH = 25;

export function publicWebhook(w: WebhookRow) {
  const { secret: _secret, events, ...rest } = w;
  return { ...rest, active: w.active === 1, events: events ? (JSON.parse(events) as string[]) : null };
}

export function parseWebhookInput(body: Record<string, unknown>): { url?: string; events?: string[] | null; description?: string | null; active?: boolean } {
  const out: { url?: string; events?: string[] | null; description?: string | null; active?: boolean } = {};
  if (body.url !== undefined) {
    let u: URL;
    try {
      u = new URL(String(body.url));
    } catch {
      throw new Error("url must be a valid URL");
    }
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
    if (u.protocol !== "https:" && !(local && u.protocol === "http:")) throw new Error("url must use https://");
    out.url = u.toString();
  }
  if (body.events !== undefined) {
    if (body.events === null) out.events = null;
    else {
      if (!Array.isArray(body.events)) throw new Error("events must be an array of event types (or null for all)");
      const bad = body.events.filter((e) => !EVENT_TYPES.includes(e as never));
      if (bad.length) throw new Error(`Unknown event types: ${bad.join(", ")}`);
      out.events = body.events.length ? [...new Set(body.events.map(String))] : null;
    }
  }
  if (body.description !== undefined) {
    out.description = typeof body.description === "string" && body.description.trim() ? body.description.trim().slice(0, 120) : null;
  }
  if (body.active !== undefined) out.active = !!body.active;
  return out;
}

export function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `whsec_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

async function sign(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** POSTs one event. Returns the HTTP status (0 = network error / timeout). */
export async function deliver(w: Pick<WebhookRow, "id" | "url" | "secret">, event: AppEvent): Promise<{ status: number; error: string | null }> {
  const body = JSON.stringify({ webhook_id: w.id, ...event });
  const ts = Math.floor(Date.now() / 1000).toString();
  try {
    const res = await fetch(w.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "WhatIAte-Webhooks/1",
        "X-WIE-Event": event.type,
        "X-WIE-Delivery": String(event.seq),
        "X-WIE-Timestamp": ts,
        "X-WIE-Signature": `sha256=${await sign(w.secret, `${ts}.${body}`)}`,
      },
      body,
      signal: AbortSignal.timeout(8000),
    });
    return { status: res.status, error: res.ok ? null : `HTTP ${res.status}` };
  } catch (e) {
    return { status: 0, error: e instanceof Error ? e.message.slice(0, 200) : "network error" };
  }
}

/** Minutes to wait after `failures` consecutive failures. */
function backoffMinutes(failures: number): number {
  return failures <= 0 ? 0 : Math.min(60, 2 ** Math.min(failures - 1, 6));
}

/** Delivers pending events to every active webhook. Never throws. */
export async function flushWebhooks(env: Env): Promise<void> {
  try {
    const { results } = await env.DB.prepare("SELECT * FROM webhooks WHERE active = 1").all<WebhookRow>();
    const hooks = results ?? [];
    if (!hooks.length) return;
    await Promise.all(hooks.map((w) => flushOne(env, w)));
  } catch (e) {
    console.error("flushWebhooks", e);
  }
}

async function flushOne(env: Env, w: WebhookRow): Promise<void> {
  if (w.failures > 0 && w.last_attempt_at) {
    const wait = backoffMinutes(w.failures) * 60_000;
    if (Date.now() - new Date(w.last_attempt_at).getTime() < wait) return;
  }
  const types = w.events ? new Set(JSON.parse(w.events) as string[]) : null;
  const { results } = await env.DB.prepare("SELECT * FROM events WHERE seq > ? ORDER BY seq ASC LIMIT ?")
    .bind(w.last_seq, BATCH)
    .all<Omit<AppEvent, "data"> & { data: string | null }>();
  let cursor = w.last_seq;
  for (const row of results ?? []) {
    const event: AppEvent = { ...row, data: row.data ? (JSON.parse(row.data) as Record<string, unknown>) : null };
    if (!types || types.has(event.type)) {
      const now = new Date().toISOString();
      const r = await deliver(w, event);
      if (r.error) {
        const failures = w.failures + 1;
        await env.DB.prepare(
          "UPDATE webhooks SET last_seq = ?, failures = ?, last_status = ?, last_error = ?, last_attempt_at = ?, active = ? WHERE id = ? AND last_seq = ?",
        )
          .bind(cursor, failures, r.status || null, r.error, now, failures >= MAX_FAILURES ? 0 : 1, w.id, w.last_seq)
          .run();
        return;
      }
      w.failures = 0;
      await env.DB.prepare(
        "UPDATE webhooks SET failures = 0, last_status = ?, last_error = NULL, last_attempt_at = ?, last_success_at = ? WHERE id = ?",
      )
        .bind(r.status, now, now, w.id)
        .run();
    }
    cursor = event.seq;
  }
  if (cursor !== w.last_seq) {
    // Optimistic: another concurrent flush may already have moved the cursor.
    await env.DB.prepare("UPDATE webhooks SET last_seq = ? WHERE id = ? AND last_seq = ?").bind(cursor, w.id, w.last_seq).run();
  }
}
