import type { Env } from "../types";
import type { MealAnalysis } from "./meal-analyze";

/** Nutrition per 100 g (or ml) from a label. */
export interface Per100 {
  kcal: number | null;
  protein_g: number | null;
  carb_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  sugar_g: number | null;
  sodium_mg: number | null;
  /** NOVA group 1-4 (4 = ultra-processed), when Open Food Facts knows it. */
  nova_group?: number | null;
}

export interface FoodProduct {
  barcode: string;
  name: string | null;
  brand: string | null;
  per_100g: Per100;
  serving_g: number | null;
  quantity: string | null;
  image_url: string | null;
  source: "openfoodfacts" | "manual";
  fetched_at: string;
  updated_by: string | null;
}

/** A packaged food on a meal: the product and how much was eaten. */
export interface LabelItem {
  barcode: string;
  name: string;
  grams: number;
  kcal: number;
  protein_g: number;
  carb_g: number;
  fat_g: number;
  fiber_g: number | null;
  sugar_g: number | null;
  sodium_mg: number | null;
  ultra_processed: boolean | null;
}

type Row = Omit<FoodProduct, "per_100g"> & { per_100g: string };

/** "Eti Finger" — the brand is prefixed only when the product name doesn't already carry it. */
export function displayName(p: Pick<FoodProduct, "name" | "brand" | "barcode">): string {
  if (!p.name) return p.brand ?? p.barcode;
  const word = p.brand?.split(/[\s,]+/)[0]?.toLocaleLowerCase("tr");
  return p.brand && word && !p.name.toLocaleLowerCase("tr").includes(word) ? `${p.brand} ${p.name}` : p.name;
}

export function validBarcode(code: string): boolean {
  return /^\d{6,14}$/.test(code);
}

const n = (v: unknown): number | null => {
  const x = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return v != null && v !== "" && Number.isFinite(x) && x >= 0 ? Math.round(x * 10) / 10 : null;
};

export async function getProduct(db: D1Database, code: string): Promise<FoodProduct | null> {
  const r = await db.prepare("SELECT * FROM food_products WHERE barcode = ?").bind(code).first<Row>();
  return r ? { ...r, per_100g: JSON.parse(r.per_100g) as Per100 } : null;
}

async function saveProduct(db: D1Database, p: FoodProduct): Promise<void> {
  await db
    .prepare(
      `INSERT INTO food_products (barcode, name, brand, per_100g, serving_g, quantity, image_url, source, fetched_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (barcode) DO UPDATE SET name = excluded.name, brand = excluded.brand, per_100g = excluded.per_100g,
         serving_g = excluded.serving_g, quantity = excluded.quantity, image_url = excluded.image_url,
         source = excluded.source, fetched_at = excluded.fetched_at, updated_by = excluded.updated_by`,
    )
    .bind(p.barcode, p.name, p.brand, JSON.stringify(p.per_100g), p.serving_g, p.quantity, p.image_url, p.source, p.fetched_at, p.updated_by)
    .run();
}

/** Open Food Facts lookup. Cached products (and anything typed in by hand) are used first. */
export async function lookupProduct(env: Env, code: string, refresh = false): Promise<FoodProduct | null> {
  const cached = await getProduct(env.DB, code);
  const fresh = cached && Date.now() - new Date(cached.fetched_at).getTime() < 30 * 86400_000;
  if (cached && (cached.source === "manual" || (fresh && !refresh))) return cached;
  let product: FoodProduct | null = null;
  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_tr,product_name_en,brands,nutriments,serving_quantity,quantity,image_front_small_url,nova_group`,
      { headers: { "User-Agent": "WhatIAte/1.0 (personal food diary)" }, signal: AbortSignal.timeout(8000) },
    );
    if (res.ok) {
      const body = (await res.json()) as { status?: number; product?: Record<string, unknown> };
      const p = body.product;
      if (body.status === 1 && p) {
        const nu = (p.nutriments ?? {}) as Record<string, unknown>;
        let kcal = n(nu["energy-kcal_100g"]);
        if (kcal == null && n(nu["energy-kj_100g"]) != null) kcal = Math.round(n(nu["energy-kj_100g"])! / 4.184);
        const sodiumG = n(nu["sodium_100g"]) ?? (n(nu["salt_100g"]) != null ? n(nu["salt_100g"])! / 2.5 : null);
        product = {
          barcode: code,
          name: (String(p.product_name_tr || p.product_name || p.product_name_en || "").trim() || null),
          brand: (String(p.brands ?? "").split(",")[0].trim() || null),
          per_100g: {
            kcal,
            protein_g: n(nu["proteins_100g"]),
            carb_g: n(nu["carbohydrates_100g"]),
            fat_g: n(nu["fat_100g"]),
            fiber_g: n(nu["fiber_100g"]),
            sugar_g: n(nu["sugars_100g"]),
            sodium_mg: sodiumG != null ? Math.round(sodiumG * 1000) : null,
            nova_group: n(p.nova_group),
          },
          serving_g: n(p.serving_quantity),
          quantity: typeof p.quantity === "string" ? p.quantity.slice(0, 40) : null,
          image_url: typeof p.image_front_small_url === "string" ? p.image_front_small_url : null,
          source: "openfoodfacts",
          fetched_at: new Date().toISOString(),
          updated_by: null,
        };
      }
    }
  } catch (e) {
    console.error("openfoodfacts lookup failed", e);
  }
  if (product) await saveProduct(env.DB, product);
  return product ?? cached;
}

/** Label values typed in by hand (product not in Open Food Facts, or a correction). */
export async function saveManualProduct(db: D1Database, code: string, body: Record<string, unknown>, by: string): Promise<FoodProduct> {
  const per = (body.per_100g ?? {}) as Record<string, unknown>;
  const per_100g: Per100 = {
    kcal: n(per.kcal),
    protein_g: n(per.protein_g),
    carb_g: n(per.carb_g),
    fat_g: n(per.fat_g),
    fiber_g: n(per.fiber_g),
    sugar_g: n(per.sugar_g),
    sodium_mg: n(per.sodium_mg),
  };
  if (per_100g.kcal == null && per_100g.protein_g != null && per_100g.carb_g != null && per_100g.fat_g != null) {
    per_100g.kcal = Math.round(per_100g.protein_g * 4 + per_100g.carb_g * 4 + per_100g.fat_g * 9);
  }
  if (per_100g.kcal == null) throw new Error("per_100g needs kcal (or protein_g, carb_g and fat_g)");
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : null;
  if (!name) throw new Error("name is required");
  const p: FoodProduct = {
    barcode: code,
    name,
    brand: typeof body.brand === "string" && body.brand.trim() ? body.brand.trim().slice(0, 60) : null,
    per_100g,
    serving_g: n(body.serving_g),
    quantity: typeof body.quantity === "string" ? body.quantity.slice(0, 40) : null,
    image_url: null,
    source: "manual",
    fetched_at: new Date().toISOString(),
    updated_by: by,
  };
  await saveProduct(db, p);
  return p;
}

/**
 * Resolves [{ barcode, grams? | servings? }] into label items. Throws with a
 * clear message when a product is unknown or has no calories.
 */
export async function resolveLabelItems(env: Env, raw: unknown): Promise<LabelItem[]> {
  if (!Array.isArray(raw) || !raw.length) throw new Error("items must be a non-empty array of { barcode, grams | servings }");
  if (raw.length > 10) throw new Error("At most 10 packaged items per meal");
  const out: LabelItem[] = [];
  for (const entry of raw as Record<string, unknown>[]) {
    const code = String(entry?.barcode ?? "").trim();
    if (!validBarcode(code)) throw new Error(`Invalid barcode "${code}" (6-14 digits)`);
    const product = await lookupProduct(env, code);
    if (!product) throw new Error(`Barcode ${code} not found. Add the label values with PUT /api/foods/barcode/${code}.`);
    if (product.per_100g.kcal == null) throw new Error(`${product.name ?? code} has no calories on record; add them with PUT /api/foods/barcode/${code}.`);
    const servings = n(entry.servings);
    let grams = n(entry.grams);
    if (grams == null && servings != null) {
      if (!product.serving_g) throw new Error(`${product.name ?? code} has no serving size; send grams instead`);
      grams = servings * product.serving_g;
    }
    if (grams == null || grams <= 0 || grams > 3000) throw new Error(`Give grams (1-3000) or servings for ${product.name ?? code}`);
    const k = grams / 100;
    const scale = (v: number | null | undefined) => (v == null ? null : Math.round(v * k * 10) / 10);
    out.push({
      barcode: code,
      name: displayName(product),
      grams: Math.round(grams),
      kcal: Math.round(product.per_100g.kcal * k),
      protein_g: scale(product.per_100g.protein_g) ?? 0,
      carb_g: scale(product.per_100g.carb_g) ?? 0,
      fat_g: scale(product.per_100g.fat_g) ?? 0,
      fiber_g: scale(product.per_100g.fiber_g),
      sugar_g: scale(product.per_100g.sugar_g),
      sodium_mg: product.per_100g.sodium_mg == null ? null : Math.round(product.per_100g.sodium_mg * k),
      ultra_processed: product.per_100g.nova_group != null ? product.per_100g.nova_group >= 4 : null,
    });
  }
  return out;
}

export function parseLabelItems(raw: string | null | undefined): LabelItem[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as LabelItem[]) : [];
  } catch {
    return [];
  }
}

function pct(g: { carb: number; protein: number; fat: number }) {
  const c = g.carb * 4, p = g.protein * 4, f = g.fat * 9, t = c + p + f;
  return t > 0 ? { carb: Math.round((c / t) * 100), protein: Math.round((p / t) * 100), fat: Math.round((f / t) * 100) } : { carb: 0, protein: 0, fat: 0 };
}

const sum = (xs: (number | null | undefined)[]) => xs.reduce<number>((s, x) => s + (x ?? 0), 0);

/** An analysis made only from labels (no photo): exact, source "barcode". */
export function labelOnlyAnalysis(items: LabelItem[]): MealAnalysis {
  const grams = {
    carb: Math.round(sum(items.map((i) => i.carb_g))),
    protein: Math.round(sum(items.map((i) => i.protein_g))),
    fat: Math.round(sum(items.map((i) => i.fat_g))),
  };
  const macros = pct(grams);
  const dominant = (Object.entries(macros).sort((a, b) => b[1] - a[1])[0][0]) as MealAnalysis["dominant_macro"];
  return {
    description: items.map((i) => `${i.name} (${i.grams} g)`).join(", "),
    items: items.map((i) => i.name),
    portions: items.map((i) => ({ item: i.name, grams: i.grams })),
    assumptions: "Numbers from the package labels for the amounts logged.",
    confidence: "high",
    source: "barcode",
    plate: { veggie: 0, protein: 0, grain: 0, other: 100 },
    macros,
    macros_grams: grams,
    calories_kcal: Math.round(sum(items.map((i) => i.kcal))),
    fiber_g: Math.round(sum(items.map((i) => i.fiber_g))),
    sugar_g: Math.round(sum(items.map((i) => i.sugar_g))),
    sodium_mg: Math.round(sum(items.map((i) => i.sodium_mg))),
    ultra_processed: items.some((i) => i.ultra_processed === true) ? true : items.every((i) => i.ultra_processed === false) ? false : undefined,
    dominant_macro: dominant,
    balance: "Packaged food; numbers from the label.",
    balance_score: 0,
    recommendations: [],
    labels: items,
  };
}

/** Adds packaged items to an AI estimate of the rest of the meal. */
export function withLabels(base: MealAnalysis, items: LabelItem[]): MealAnalysis {
  if (!items.length) return base;
  const g = base.macros_grams ?? { carb: 0, protein: 0, fat: 0 };
  const grams = {
    carb: Math.round(g.carb + sum(items.map((i) => i.carb_g))),
    protein: Math.round(g.protein + sum(items.map((i) => i.protein_g))),
    fat: Math.round(g.fat + sum(items.map((i) => i.fat_g))),
  };
  const add = (v: number | undefined, k: "fiber_g" | "sugar_g" | "sodium_mg") => Math.round((v ?? 0) + sum(items.map((i) => i[k])));
  const macros = pct(grams);
  return {
    ...base,
    items: [...base.items, ...items.map((i) => i.name)],
    portions: [...(base.portions ?? []), ...items.map((i) => ({ item: i.name, grams: i.grams }))],
    macros_grams: grams,
    macros,
    calories_kcal: Math.round((base.calories_kcal ?? 0) + sum(items.map((i) => i.kcal))),
    fiber_g: add(base.fiber_g, "fiber_g"),
    sugar_g: add(base.sugar_g, "sugar_g"),
    sodium_mg: add(base.sodium_mg, "sodium_mg"),
    labels: items,
  };
}

/** Removes previously added label items from an analysis (the inverse of withLabels). */
export function withoutLabels(a: MealAnalysis): MealAnalysis {
  const old = a.labels ?? [];
  if (!old.length) return a;
  const g = a.macros_grams ?? { carb: 0, protein: 0, fat: 0 };
  const grams = {
    carb: Math.max(0, Math.round(g.carb - sum(old.map((i) => i.carb_g)))),
    protein: Math.max(0, Math.round(g.protein - sum(old.map((i) => i.protein_g)))),
    fat: Math.max(0, Math.round(g.fat - sum(old.map((i) => i.fat_g)))),
  };
  const sub = (v: number | undefined, k: "fiber_g" | "sugar_g" | "sodium_mg") => Math.max(0, Math.round((v ?? 0) - sum(old.map((i) => i[k]))));
  const { labels: _labels, ...rest } = a;
  return {
    ...rest,
    items: a.items.slice(0, Math.max(0, a.items.length - old.length)),
    portions: a.portions?.slice(0, Math.max(0, a.portions.length - old.length)),
    macros_grams: grams,
    macros: pct(grams),
    calories_kcal: Math.max(0, Math.round((a.calories_kcal ?? 0) - sum(old.map((i) => i.kcal)))),
    fiber_g: sub(a.fiber_g, "fiber_g"),
    sugar_g: sub(a.sugar_g, "sugar_g"),
    sodium_mg: sub(a.sodium_mg, "sodium_mg"),
  };
}
