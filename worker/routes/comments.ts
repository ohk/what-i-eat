import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const comments = new Hono<AppEnv>();

comments.use("*", async (c, next) => {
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

comments.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const row = await c.env.DB.prepare(
    "SELECT id, author_role FROM meal_comments WHERE id = ?",
  )
    .bind(id)
    .first<{ id: string; author_role: Role }>();

  if (!row) {
    return c.json({ error: "Not found" }, 404);
  }
  if (row.author_role !== c.get("role")) {
    return c.json({ error: "Forbidden" }, 403);
  }

  await c.env.DB.prepare("DELETE FROM meal_comments WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});

export default comments;
