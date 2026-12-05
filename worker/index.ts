import { Hono } from "hono";
import type { Env } from "./types";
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
import inbox from "./routes/inbox";
import visits from "./routes/visits";

const app = new Hono<{ Bindings: Env }>();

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

export default {
  fetch: app.fetch,
  async scheduled(
    _event: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(sendMealReminders(env));
    // Failed or never-run meal analyses are retried with backoff.
    ctx.waitUntil(retryPendingAnalyses(env));
  },
};
