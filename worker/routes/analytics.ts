import { Hono } from "hono";
import type { AnalyticsPeriod, Env, Role } from "../types";
import { buildAnalytics } from "../lib/analytics";
import { getAccessKey, validateKey } from "../lib/auth";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const analytics = new Hono<AppEnv>();

analytics.use("*", async (c, next) => {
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

analytics.get("/", async (c) => {
  const periodParam = c.req.query("period") ?? "week";
  const period: AnalyticsPeriod =
    periodParam === "month" || periodParam === "all" ? periodParam : "week";

  const summary = await buildAnalytics(c.env.DB, period);
  return c.json(summary);
});

analytics.get("/sync", async (c) => {
  const [week, month, all] = await Promise.all([
    buildAnalytics(c.env.DB, "week"),
    buildAnalytics(c.env.DB, "month"),
    buildAnalytics(c.env.DB, "all"),
  ]);
  return c.json({ week, month, all });
});

export default analytics;
