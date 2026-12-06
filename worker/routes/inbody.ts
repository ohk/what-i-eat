import { Hono } from "hono";
import type { Env, Role } from "../types";
import { actorOf, getAccessKey, validateKey } from "../lib/auth";
import { emitEvent } from "../lib/events";
import { analyzeComposition } from "../lib/composition";
import { parseInstant } from "../lib/tz";
import { parsePlaceInput, resolvePlace } from "../lib/location";
import {
  extractInBodyFromImage,
  listAvailableExtractModels,
  parseInBodyExtractModel,
} from "../lib/inbody-extract";
import { getInBodyResult, listInBodyResults } from "../lib/inbody-db";
import { resolveImageMimeType } from "../lib/image-mime";
import {
  parseInBodyMetricsFromForm,
  parseInBodyMetricsFromJson,
  parseOptionalNumber,
  parseRequiredNumber,
} from "../lib/inbody-payload";

type AppEnv = { Bindings: Env; Variables: { role: Role } };

function isFileUpload(value: unknown): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    "arrayBuffer" in value &&
    typeof value.arrayBuffer === "function"
  );
}

function formMetric(
  form: FormData,
  key: string,
  existing: number | null,
): number | null {
  return form.get(key) !== null
    ? parseOptionalNumber(form.get(key))
    : existing;
}

async function storeScan(
  photos: R2Bucket,
  id: string,
  file: File,
): Promise<string> {
  const r2Key = `inbody/${id}/scan`;
  await photos.put(r2Key, file.stream(), {
    httpMetadata: { contentType: resolveImageMimeType(file) },
  });
  return r2Key;
}

const inbody = new Hono<AppEnv>();

inbody.use("*", async (c, next) => {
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

inbody.get("/", async (c) => {
  const data = await listInBodyResults(c.env.DB);
  return c.json(data);
});

inbody.get("/extract/models", async (c) => {
  const keys = {
    geminiApiKey: c.env.GEMINI_API_KEY,
    openaiApiKey: c.env.OPENAI_API_KEY,
  };
  return c.json({
    default: "kimi-k2.6",
    models: listAvailableExtractModels(keys),
  });
});

inbody.post("/extract", async (c) => {
  // Owner, or the dietitian logging a scan at a visit.
  if (c.get("role") !== "owner" && c.get("role") !== "dietitian") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const form = await c.req.formData();
  const scan = form.get("scan");
  if (!isFileUpload(scan) || scan.size === 0) {
    return c.json({ error: "scan image is required" }, 400);
  }

  const keys = {
    geminiApiKey: c.env.GEMINI_API_KEY,
    openaiApiKey: c.env.OPENAI_API_KEY,
  };
  const model = parseInBodyExtractModel(c.req.query("model"), keys);

  try {
    const result = await extractInBodyFromImage(c.env.AI, scan, model, keys);
    return c.json({ ...result, model });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("agree")) {
      return c.json(
        {
          error:
            "Workers AI needs a one-time Meta license acceptance for the vision model. Retry in a few seconds.",
        },
        422,
      );
    }
    return c.json(
      {
        error: message || "AI extraction failed. Enter values manually.",
      },
      422,
    );
  }
});

/** GET /api/inbody/composition — muscle vs fat changes and alerts over all scans. */
inbody.get("/composition", async (c) => {
  const scans = (await listInBodyResults(c.env.DB)).reverse();
  return c.json(analyzeComposition(scans));
});

inbody.get("/:id/scan", async (c) => {
  const row = await getInBodyResult(c.env.DB, c.req.param("id"));
  if (!row?.scan_r2_key) {
    return c.json({ error: "Not found" }, 404);
  }

  const object = await c.env.PHOTOS.get(row.scan_r2_key);
  if (!object) {
    return c.json({ error: "Not found" }, 404);
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Cache-Control", "private, max-age=3600");
  return new Response(object.body, { headers });
});

inbody.get("/:id", async (c) => {
  const row = await getInBodyResult(c.env.DB, c.req.param("id"));
  if (!row) {
    return c.json({ error: "Not found" }, 404);
  }
  return c.json(row);
});

inbody.post("/", async (c) => {
  // Owner, or the dietitian logging a scan at a visit.
  if (c.get("role") !== "owner" && c.get("role") !== "dietitian") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const contentType = c.req.header("content-type") ?? "";

  try {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    let measuredAt = new Date().toISOString();
    let notes: string | null = null;
    let scanR2Key: string | null = null;
    let metrics;
    let placeInput: { tz?: string; city?: string | null } = {};

    if (contentType.includes("multipart/form-data")) {
      const form = await c.req.formData();
      measuredAt =
        typeof form.get("measured_at") === "string"
          ? String(form.get("measured_at"))
          : measuredAt;
      metrics = parseInBodyMetricsFromForm(form);
      placeInput = parsePlaceInput(form.get("tz"), form.get("city") ?? undefined);
      const notesValue = form.get("user_notes") ?? form.get("notes");
      notes =
        typeof notesValue === "string" ? notesValue.trim() || null : null;

      const scan = form.get("scan");
      if (isFileUpload(scan) && scan.size > 0) {
        scanR2Key = await storeScan(c.env.PHOTOS, id, scan);
      }
    } else {
      const body = await c.req.json<{
        measured_at?: string;
        notes?: string | null;
        tz?: string;
        city?: string;
      } & Parameters<typeof parseInBodyMetricsFromJson>[0]>();
      measuredAt = body.measured_at ?? measuredAt;
      placeInput = parsePlaceInput(body.tz, body.city);
      metrics = parseInBodyMetricsFromJson(body);
      notes = typeof body.notes === "string" ? body.notes.trim() || null : null;
    }

    const parsedAt = parseInstant(measuredAt);
    if (!parsedAt) throw new Error("measured_at must be an ISO timestamp, e.g. 2026-12-01T08:00:00-08:00");
    measuredAt = parsedAt;
    const place = await resolvePlace(c.env, placeInput, measuredAt);

    await c.env.DB.prepare(
      `INSERT INTO inbody_results (
        id, measured_at, weight_kg, skeletal_muscle_mass_kg, body_fat_mass_kg,
        body_fat_percent, visceral_fat_level, inbody_score, bmi,
        intracellular_water_kg, extracellular_water_kg, dry_lean_mass_kg, ecw_tbw,
        segmental_lean_right_arm_kg, segmental_lean_left_arm_kg, segmental_lean_trunk_kg,
        segmental_lean_right_leg_kg, segmental_lean_left_leg_kg,
        notes, scan_r2_key, tz, city, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        measuredAt,
        metrics.weight_kg,
        metrics.skeletal_muscle_mass_kg ?? null,
        metrics.body_fat_mass_kg ?? null,
        metrics.body_fat_percent ?? null,
        metrics.visceral_fat_level ?? null,
        metrics.inbody_score ?? null,
        metrics.bmi ?? null,
        metrics.intracellular_water_kg ?? null,
        metrics.extracellular_water_kg ?? null,
        metrics.dry_lean_mass_kg ?? null,
        metrics.ecw_tbw ?? null,
        metrics.segmental_lean_right_arm_kg ?? null,
        metrics.segmental_lean_left_arm_kg ?? null,
        metrics.segmental_lean_trunk_kg ?? null,
        metrics.segmental_lean_right_leg_kg ?? null,
        metrics.segmental_lean_left_leg_kg ?? null,
        notes,
        scanR2Key,
        place?.tz ?? null,
        place?.city ?? null,
        actorOf(c),
        now,
        now,
      )
      .run();

    const row = await getInBodyResult(c.env.DB, id);
    const composition = analyzeComposition((await listInBodyResults(c.env.DB)).reverse());
    await emitEvent(c.env, "inbody.added", {
      actor: actorOf(c),
      ref_id: id,
      data: {
        measured_at: measuredAt,
        weight_kg: metrics.weight_kg,
        skeletal_muscle_mass_kg: metrics.skeletal_muscle_mass_kg ?? null,
        body_fat_percent: metrics.body_fat_percent ?? null,
        since_previous: composition.since_previous,
        alerts: composition.alerts.map((a) => ({ code: a.code, severity: a.severity, title: a.title })),
      },
    });
    return c.json(row, 201);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Invalid data" },
      400,
    );
  }
});

inbody.patch("/:id", async (c) => {
  // Owner, or the dietitian logging a scan at a visit.
  if (c.get("role") !== "owner" && c.get("role") !== "dietitian") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const id = c.req.param("id");
  const existing = await getInBodyResult(c.env.DB, id);
  if (!existing) {
    return c.json({ error: "Not found" }, 404);
  }

  const contentType = c.req.header("content-type") ?? "";

  try {
    const now = new Date().toISOString();
    let scanR2Key = existing.scan_r2_key;

    if (contentType.includes("multipart/form-data")) {
      const form = await c.req.formData();
      const scan = form.get("scan");
      if (isFileUpload(scan) && scan.size > 0) {
        if (existing.scan_r2_key) {
          await c.env.PHOTOS.delete(existing.scan_r2_key);
        }
        scanR2Key = await storeScan(c.env.PHOTOS, id, scan);
      }

      await c.env.DB.prepare(
        `UPDATE inbody_results SET
          measured_at = ?,
          weight_kg = ?,
          skeletal_muscle_mass_kg = ?,
          body_fat_mass_kg = ?,
          body_fat_percent = ?,
          visceral_fat_level = ?,
          inbody_score = ?,
          bmi = ?,
          intracellular_water_kg = ?,
          extracellular_water_kg = ?,
          dry_lean_mass_kg = ?,
          ecw_tbw = ?,
          segmental_lean_right_arm_kg = ?,
          segmental_lean_left_arm_kg = ?,
          segmental_lean_trunk_kg = ?,
          segmental_lean_right_leg_kg = ?,
          segmental_lean_left_leg_kg = ?,
          notes = ?,
          scan_r2_key = ?,
          updated_at = ?
        WHERE id = ?`,
      )
        .bind(
          typeof form.get("measured_at") === "string"
            ? (parseInstant(form.get("measured_at")) ?? existing.measured_at)
            : existing.measured_at,
          parseRequiredNumber(
            form.get("weight_kg") ?? existing.weight_kg,
            "weight_kg",
          ),
          formMetric(form, "skeletal_muscle_mass_kg", existing.skeletal_muscle_mass_kg),
          formMetric(form, "body_fat_mass_kg", existing.body_fat_mass_kg),
          formMetric(form, "body_fat_percent", existing.body_fat_percent),
          formMetric(form, "visceral_fat_level", existing.visceral_fat_level),
          formMetric(form, "inbody_score", existing.inbody_score),
          formMetric(form, "bmi", existing.bmi),
          formMetric(form, "intracellular_water_kg", existing.intracellular_water_kg),
          formMetric(form, "extracellular_water_kg", existing.extracellular_water_kg),
          formMetric(form, "dry_lean_mass_kg", existing.dry_lean_mass_kg),
          formMetric(form, "ecw_tbw", existing.ecw_tbw),
          formMetric(
            form,
            "segmental_lean_right_arm_kg",
            existing.segmental_lean_right_arm_kg,
          ),
          formMetric(
            form,
            "segmental_lean_left_arm_kg",
            existing.segmental_lean_left_arm_kg,
          ),
          formMetric(form, "segmental_lean_trunk_kg", existing.segmental_lean_trunk_kg),
          formMetric(
            form,
            "segmental_lean_right_leg_kg",
            existing.segmental_lean_right_leg_kg,
          ),
          formMetric(
            form,
            "segmental_lean_left_leg_kg",
            existing.segmental_lean_left_leg_kg,
          ),
          (() => {
            const notesValue = form.get("user_notes") ?? form.get("notes");
            return typeof notesValue === "string"
              ? notesValue.trim() || null
              : existing.notes;
          })(),
          scanR2Key,
          now,
          id,
        )
        .run();
    } else {
      const body = await c.req.json<{
        measured_at?: string;
        notes?: string | null;
      } & Parameters<typeof parseInBodyMetricsFromJson>[0]>();

      await c.env.DB.prepare(
        `UPDATE inbody_results SET
          measured_at = ?,
          weight_kg = ?,
          skeletal_muscle_mass_kg = ?,
          body_fat_mass_kg = ?,
          body_fat_percent = ?,
          visceral_fat_level = ?,
          inbody_score = ?,
          bmi = ?,
          intracellular_water_kg = ?,
          extracellular_water_kg = ?,
          dry_lean_mass_kg = ?,
          ecw_tbw = ?,
          segmental_lean_right_arm_kg = ?,
          segmental_lean_left_arm_kg = ?,
          segmental_lean_trunk_kg = ?,
          segmental_lean_right_leg_kg = ?,
          segmental_lean_left_leg_kg = ?,
          notes = ?,
          updated_at = ?
        WHERE id = ?`,
      )
        .bind(
          (body.measured_at !== undefined ? parseInstant(body.measured_at) : null) ?? existing.measured_at,
          body.weight_kg !== undefined
            ? parseRequiredNumber(body.weight_kg, "weight_kg")
            : existing.weight_kg,
          body.skeletal_muscle_mass_kg !== undefined
            ? parseOptionalNumber(body.skeletal_muscle_mass_kg)
            : existing.skeletal_muscle_mass_kg,
          body.body_fat_mass_kg !== undefined
            ? parseOptionalNumber(body.body_fat_mass_kg)
            : existing.body_fat_mass_kg,
          body.body_fat_percent !== undefined
            ? parseOptionalNumber(body.body_fat_percent)
            : existing.body_fat_percent,
          body.visceral_fat_level !== undefined
            ? parseOptionalNumber(body.visceral_fat_level)
            : existing.visceral_fat_level,
          body.inbody_score !== undefined
            ? parseOptionalNumber(body.inbody_score)
            : existing.inbody_score,
          body.bmi !== undefined ? parseOptionalNumber(body.bmi) : existing.bmi,
          body.intracellular_water_kg !== undefined
            ? parseOptionalNumber(body.intracellular_water_kg)
            : existing.intracellular_water_kg,
          body.extracellular_water_kg !== undefined
            ? parseOptionalNumber(body.extracellular_water_kg)
            : existing.extracellular_water_kg,
          body.dry_lean_mass_kg !== undefined
            ? parseOptionalNumber(body.dry_lean_mass_kg)
            : existing.dry_lean_mass_kg,
          body.ecw_tbw !== undefined
            ? parseOptionalNumber(body.ecw_tbw)
            : existing.ecw_tbw,
          body.segmental_lean_right_arm_kg !== undefined
            ? parseOptionalNumber(body.segmental_lean_right_arm_kg)
            : existing.segmental_lean_right_arm_kg,
          body.segmental_lean_left_arm_kg !== undefined
            ? parseOptionalNumber(body.segmental_lean_left_arm_kg)
            : existing.segmental_lean_left_arm_kg,
          body.segmental_lean_trunk_kg !== undefined
            ? parseOptionalNumber(body.segmental_lean_trunk_kg)
            : existing.segmental_lean_trunk_kg,
          body.segmental_lean_right_leg_kg !== undefined
            ? parseOptionalNumber(body.segmental_lean_right_leg_kg)
            : existing.segmental_lean_right_leg_kg,
          body.segmental_lean_left_leg_kg !== undefined
            ? parseOptionalNumber(body.segmental_lean_left_leg_kg)
            : existing.segmental_lean_left_leg_kg,
          body.notes !== undefined
            ? typeof body.notes === "string"
              ? body.notes.trim() || null
              : null
            : existing.notes,
          now,
          id,
        )
        .run();
    }

    const row = await getInBodyResult(c.env.DB, id);
    return c.json(row);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Invalid data" },
      400,
    );
  }
});

inbody.delete("/:id", async (c) => {
  if (c.get("role") !== "owner") {
    return c.json({ error: "Forbidden" }, 403);
  }

  const id = c.req.param("id");
  const existing = await getInBodyResult(c.env.DB, id);
  if (!existing) {
    return c.json({ error: "Not found" }, 404);
  }

  if (existing.scan_r2_key) {
    await c.env.PHOTOS.delete(existing.scan_r2_key);
  }

  await c.env.DB.prepare("DELETE FROM inbody_results WHERE id = ?")
    .bind(id)
    .run();

  return c.body(null, 204);
});

export default inbody;
