import { Hono } from "hono";
import type { Actor, Env } from "./types";
import { timingSafeEqual } from "./lib/auth";
import analytics from "./routes/analytics";
import inbody from "./routes/inbody";
import meals from "./routes/meals";
import photos from "./routes/photos";
import water from "./routes/water";
import comments from "./routes/comments";
import exportRoute from "./routes/export";
import push from "./routes/push";
import reports from "./routes/reports";
import health from "./routes/health";
import goals from "./routes/goals";
import checkins from "./routes/checkins";
import location from "./routes/location";
import { sendMealReminders } from "./lib/reminders";
import { retryPendingAnalyses } from "./lib/analysis-queue";
import { runDailyJobs } from "./lib/daily-jobs";
import inbox from "./routes/inbox";
import visits from "./routes/visits";
import { audit, energy, events, plan, status } from "./routes/ops";
import { backups, drafts, foods, habits, medications, menu, nudges, webhooks } from "./routes/platform";
import { flushWebhooks } from "./lib/webhooks";

const app = new Hono<{ Bindings: Env; Variables: { actor?: Actor } }>();

/** Writes the agent key may not make (it acts as the owner otherwise). */
const AGENT_DENY: { methods: string[]; path: RegExp; why: string }[] = [
  // Its own drafts are the exception: discarding one is how it says "never mind".
  { methods: ["DELETE"], path: /^(?!\/api\/meals\/drafts\/).*/, why: "The agent can't delete records; the owner can undo from the app." },
  { methods: ["PUT", "POST", "PATCH"], path: /^\/api\/goals/, why: "Goals are set by the owner or dietitian." },
  { methods: ["PUT"], path: /^\/api\/energy\/target/, why: "The weight target is set by the owner or dietitian." },
  { methods: ["PUT", "POST", "PATCH"], path: /^\/api\/plan/, why: "The meal plan is set by the dietitian or owner." },
  { methods: ["POST", "PATCH"], path: /^\/api\/(meals\/[^/]+\/comments|comments)/, why: "Comments are written by people." },
  { methods: ["POST", "PUT", "PATCH"], path: /^\/api\/meals\/[^/]+\/nutrition/, why: "Nutrition corrections are for the dietitian or owner." },
  { methods: ["POST", "PUT", "PATCH"], path: /^\/api\/visits/, why: "Visits are logged by the dietitian." },
  { methods: ["POST", "PUT", "PATCH"], path: /^\/api\/push/, why: "Push subscriptions belong to devices." },
  { methods: ["PUT"], path: /^\/api\/habits/, why: "Habit goals are set by the dietitian or owner." },
  { methods: ["PUT"], path: /^\/api\/nudges/, why: "Nudge rules are set by the owner or dietitian." },
  { methods: ["POST", "PUT", "PATCH"], path: /^\/api\/webhooks/, why: "Webhooks are set up by the owner or dietitian." },
  { methods: ["PATCH"], path: /^\/api\/foods\/portions/, why: "Portions are approved/edited by the dietitian; suggest a new one with POST." },
];

const WRITE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

async function actorForKey(env: Env, key: string | null): Promise<Actor | "ingest" | null> {
  if (!key) return __DEV_AUTH_BYPASS__ ? "owner" : null;
  if (env.OWNER_ACCESS_KEY && (await timingSafeEqual(key, env.OWNER_ACCESS_KEY))) return "owner";
  if (env.DIETITIAN_ACCESS_KEY && (await timingSafeEqual(key, env.DIETITIAN_ACCESS_KEY))) return "dietitian";
  if (env.AGENT_ACCESS_KEY && (await timingSafeEqual(key, env.AGENT_ACCESS_KEY))) return "agent";
  if (env.HEALTH_INGEST_KEY && (await timingSafeEqual(key, env.HEALTH_INGEST_KEY))) return "ingest";
  return __DEV_AUTH_BYPASS__ ? "owner" : null;
}

/**
 * Tags agent requests (routes read it via actorOf), enforces the agent deny
 * list, and records every authenticated write in audit_log.
 */
app.use("/api/*", async (c, next) => {
  const write = WRITE.has(c.req.method);
  const bearer = c.req.header("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? null;
  const key = c.req.header("X-Access-Key") ?? bearer;
  if (!write && !key) return next();
  const actor = await actorForKey(c.env, key);
  if (actor === "agent") {
    c.set("actor", "agent");
    const deny = write && AGENT_DENY.find((d) => d.methods.includes(c.req.method) && d.path.test(c.req.path));
    if (deny) return c.json({ error: `Forbidden for the agent key: ${deny.why}`, code: "agent_forbidden" }, 403);
  }
  await next();
  if (!write || !actor || c.res.status === 401) return;
  // Push new events to webhooks right after the write that caused them.
  c.executionCtx.waitUntil(flushWebhooks(c.env));
  const ref = c.req.path.match(/^\/api\/[a-z]+\/([0-9a-f-]{36})/)?.[1] ?? null;
  c.executionCtx.waitUntil(
    c.env.DB.prepare("INSERT INTO audit_log (at, actor, method, path, status, run_id, ref_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(new Date().toISOString(), actor, c.req.method, c.req.path, c.res.status, c.req.header("X-Agent-Run")?.slice(0, 120) ?? null, ref)
      .run()
      .catch((e) => console.error("audit insert failed", e)),
  );
});

app.route("/api/meals/drafts", drafts);
app.route("/api/meals/menu-advice", menu);
app.route("/api/meals", meals);
app.route("/api/photos", photos);
app.route("/api/inbody", inbody);
app.route("/api/analytics", analytics);
app.route("/api/water", water);
app.route("/api/comments", comments);
app.route("/api/export", exportRoute);
app.route("/api/push", push);
app.route("/api/reports", reports);
app.route("/api/health", health);
app.route("/api/goals", goals);
app.route("/api/checkins", checkins);
app.route("/api/location", location);
app.route("/api/inbox", inbox);
app.route("/api/visits", visits);
app.route("/api/events", events);
app.route("/api/audit", audit);
app.route("/api/status", status);
app.route("/api/energy", energy);
app.route("/api/plan", plan);
app.route("/api/foods", foods);
app.route("/api/medications", medications);
app.route("/api/habits", habits);
app.route("/api/nudges", nudges);
app.route("/api/webhooks", webhooks);
app.route("/api/backups", backups);

export default {
  fetch: app.fetch,
  async scheduled(
    _event: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      Promise.allSettled([
        sendMealReminders(env),
        // Failed or never-run meal analyses are retried with backoff.
        retryPendingAnalyses(env),
        // Owner-local jobs: AI summary + note draft, backups, nudges, attention/check-in events, pruning.
        runDailyJobs(env),
      ]).then(() => flushWebhooks(env)),
    );
  },
};
