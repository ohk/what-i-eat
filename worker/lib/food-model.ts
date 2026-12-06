import type { Env } from "../types";
import { fold } from "./meal-plan";

/**
 * The personal portion library ("his mantı portion ≈ 350 g ≈ 620 kcal"):
 * approved entries are given to the meal analyzer as anchors, so estimates
 * start from the dietitian's portions instead of a generic guess.
 */
export interface FoodPortion {
  id: string;
  name: string;
  aliases: string[];
  grams: number;
  kcal: number | null;
  protein_g: number | null;
  carb_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  notes: string | null;
  status: "suggested" | "approved";
  source_meal_id: string | null;
  created_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

type Row = Omit<FoodPortion, "aliases"> & { aliases: string | null };

const toPortion = (r: Row): FoodPortion => ({ ...r, aliases: r.aliases ? (JSON.parse(r.aliases) as string[]) : [] });

export async function listPortions(db: D1Database, status?: "suggested" | "approved"): Promise<FoodPortion[]> {
  const { results } = await db
    .prepare(`SELECT * FROM food_portions ${status ? "WHERE status = ?" : ""} ORDER BY status = 'approved' DESC, name COLLATE NOCASE`)
    .bind(...(status ? [status] : []))
    .all<Row>();
  return (results ?? []).map(toPortion);
}

export async function getPortion(db: D1Database, id: string): Promise<FoodPortion | null> {
  const r = await db.prepare("SELECT * FROM food_portions WHERE id = ?").bind(id).first<Row>();
  return r ? toPortion(r) : null;
}

const LIMITS = { grams: 3000, kcal: 5000, protein_g: 300, carb_g: 600, fat_g: 300, fiber_g: 100 } as const;

/** Validates a create/patch body. `partial` allows missing name/grams. */
export function parsePortion(body: Record<string, unknown>, partial: boolean): Partial<Omit<FoodPortion, "id">> {
  const out: Partial<Omit<FoodPortion, "id">> = {};
  if (body.name !== undefined || !partial) {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 60) : "";
    if (!name) throw new Error("name is required, e.g. \"mantı\"");
    out.name = name;
  }
  if (body.aliases !== undefined) {
    if (body.aliases !== null && !Array.isArray(body.aliases)) throw new Error("aliases must be an array of names");
    out.aliases = [...new Set(((body.aliases as unknown[]) ?? []).map((a) => String(a).trim().slice(0, 60)).filter(Boolean))].slice(0, 10);
  }
  for (const [k, max] of Object.entries(LIMITS) as [keyof typeof LIMITS, number][]) {
    const v = body[k];
    if (v === undefined) {
      if (k === "grams" && !partial) throw new Error("grams is required: the usual eaten portion in grams");
      continue;
    }
    if (v === null || v === "") {
      if (k === "grams") throw new Error("grams can't be empty");
      out[k] = null as never;
      continue;
    }
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > max || (k === "grams" && n <= 0)) throw new Error(`${k} must be a number between 0 and ${max}`);
    out[k] = Math.round(n * 10) / 10;
  }
  if (out.kcal == null && body.kcal === undefined && out.protein_g != null && out.carb_g != null && out.fat_g != null) {
    out.kcal = Math.round(out.protein_g * 4 + out.carb_g * 4 + out.fat_g * 9);
  }
  if (body.notes !== undefined) out.notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 300) : null;
  return out;
}

function line(p: FoodPortion): string {
  const per = [
    p.kcal != null ? `≈ ${Math.round(p.kcal)} kcal` : null,
    p.protein_g != null ? `P ${p.protein_g} g` : null,
    p.carb_g != null ? `C ${p.carb_g} g` : null,
    p.fat_g != null ? `F ${p.fat_g} g` : null,
  ].filter(Boolean);
  return `- ${p.name}${p.aliases.length ? ` (also: ${p.aliases.join(", ")})` : ""}: usual portion ${p.grams} g${per.length ? ` ${per.join(", ")}` : ""}${p.notes ? `. ${p.notes}` : ""}`;
}

/** Prompt block for the analyzer (approved portions only), or null when empty. */
export async function portionContext(env: Env): Promise<{ text: string; portions: FoodPortion[] } | null> {
  const approved = (await listPortions(env.DB, "approved")).slice(0, 40);
  if (!approved.length) return null;
  return {
    portions: approved,
    text: `THIS PERSON'S USUAL PORTIONS (set by their dietitian; for one person's serving):\n${approved.map(line).join("\n")}\nWhen a food in the meal matches one of these, start from that portion and its numbers, and adjust only if the photo or notes clearly show more or less (say so in "assumptions"). Don't apply them to foods that don't match.`,
  };
}

/** Which approved portions the analysis' items/description match. */
export function matchedPortions(portions: FoodPortion[], text: string): string[] {
  const hay = fold(text);
  return portions.filter((p) => [p.name, ...p.aliases].some((n) => n && hay.includes(fold(n)))).map((p) => p.name);
}
