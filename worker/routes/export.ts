import { Hono } from "hono";
import type { Env, Role } from "../types";
import { getAccessKey, validateKey } from "../lib/auth";
import { buildExport, CSV_TABLES, tableRows } from "../lib/backup";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

const exportRoute = new Hono<AppEnv>();

exportRoute.use("*", async (c, next) => {
  const key = getAccessKey(c);
  if (!key) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const role = await validateKey(c, key);
  if (!role) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  if (role !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }
  c.set("role", role);
  await next();
});

function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const columns = Object.keys(rows[0]);
  const escape = (value: unknown): string => {
    if (value == null) return "";
    const str =
      typeof value === "object" ? JSON.stringify(value) : String(value);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const header = columns.join(",");
  const body = rows
    .map((row) => columns.map((col) => escape(row[col])).join(","))
    .join("\n");
  return `${header}\n${body}`;
}

exportRoute.get("/", async (c) => {
  const format = c.req.query("format") === "csv" ? "csv" : "json";

  if (format === "csv") {
    const table = c.req.query("table") ?? "meals";
    const rows = await tableRows(c.env.DB, table);
    if (!rows) {
      return c.json(
        { error: `Unknown table. Use one of: ${Object.keys(CSV_TABLES).join(", ")}` },
        400,
      );
    }
    const csv = toCsv(rows as Record<string, unknown>[]);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="what-i-eat-${table}.csv"`,
      },
    });
  }

  const payload = await buildExport(c.env.DB);

  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="what-i-eat-export.json"`,
    },
  });
});

export default exportRoute;
