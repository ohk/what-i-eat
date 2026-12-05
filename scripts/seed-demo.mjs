// Dev-only: fills the LOCAL dev environment with ~4 weeks of realistic mock data
// so the dietitian Week review can be tested end to end.
//
//   1. npm run dev            (or: npx vite --port 5199 --host 0.0.0.0)
//   2. node scripts/seed-demo.mjs [--url http://localhost:5199] [--summaries]
//
// WIPES the local D1 tables it seeds (meals, photos, water, comments, InBody,
// health, weekly reviews) and re-creates everything. Never touches remote
// resources: D1 writes use `wrangler --local`, and meals/photos/health go
// through the local dev server's API (like the agent / phone would).
//
// Times are generated in USER_TIMEZONE (default America/Los_Angeles, PST),
// except a Wed-Thu work trip to New York in the current week.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import zlib from "node:zlib";

const args = process.argv.slice(2);
const BASE = args.includes("--url") ? args[args.indexOf("--url") + 1] : "http://localhost:5199";
const WITH_SUMMARIES = args.includes("--summaries");
const OUT_DIR = join(tmpdir(), "wie-demo");
mkdirSync(OUT_DIR, { recursive: true });

const devVars = Object.fromEntries(
  readFileSync(".dev.vars", "utf8")
    .split("\n")
    .map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const OWNER_KEY = devVars.OWNER_ACCESS_KEY;
const INGEST_KEY = devVars.HEALTH_INGEST_KEY || OWNER_KEY;
if (!OWNER_KEY) throw new Error("OWNER_ACCESS_KEY missing from .dev.vars");

// PST all through Nov 9 – Dec 5 2026 (DST ended Nov 1).
const UTC_OFFSET = "-08:00";
const FIRST_DAY = "2026-11-09"; // Monday, 4 weeks back
const TODAY = "2026-12-05"; // Saturday
const NOW_LOCAL_MIN = 11 * 60 + 30; // nothing later than 11:30 today

// ---------- deterministic RNG -------------------------------------------------
let seed = 20261205;
function rnd() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (a, b) => a + (b - a) * rnd();
const int = (a, b) => Math.round(between(a, b));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

// ---------- dates -------------------------------------------------------------
function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const weekday = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7; // Mon=0
// A short work trip in the current week: Wed-Thu in New York. Times on those
// days are on the New York clock, so the LA-based dietitian sees them
// converted ("16:00 · 19:00 in New York").
const TRIP = { dates: ["2026-12-02", "2026-12-03"], tz: "America/New_York", city: "New York", offset: "-05:00",
  start: "2026-12-02T05:30:00-08:00", end: "2026-12-03T22:00:00-05:00" };
const HOME = { tz: "America/Los_Angeles", city: "Los Angeles" };
const onTrip = (date) => TRIP.dates.includes(date);
const utc = (date, min) => {
  const h = String(Math.floor(min / 60)).padStart(2, "0");
  const m = String(min % 60).padStart(2, "0");
  return new Date(`${date}T${h}:${m}:00${onTrip(date) ? TRIP.offset : UTC_OFFSET}`).toISOString();
};
const DAYS = [];
for (let d = FIRST_DAY; d <= TODAY; d = addDays(d, 1)) DAYS.push(d);

// ---------- dish library ------------------------------------------------------
// plate %: veggie / protein / grain / other; g: grams of protein, carb, fat
// look: colors used to paint the mock photo per plate section
const C = {
  greens: [86, 158, 64], broccoli: [52, 120, 52], tomato: [214, 64, 52], carrot: [236, 132, 44],
  salmon: [244, 140, 110], chicken: [222, 186, 140], beef: [128, 70, 48], egg: [250, 220, 90],
  rice: [244, 240, 228], pasta: [234, 200, 120], bread: [206, 150, 86], quinoa: [224, 206, 160],
  yogurt: [248, 246, 240], berry: [120, 40, 110], sauce: [190, 70, 40], cheese: [250, 210, 110],
  avocado: [150, 190, 80], bean: [110, 60, 40], tofu: [240, 230, 200], potato: [236, 210, 150],
  nut: [176, 120, 72], choc: [80, 44, 30], pie: [214, 130, 60], shrimp: [246, 160, 120],
};
const D = (name, items, plate, g, look, recs, extra = {}) => ({ name, items, plate, g, look, recs, ...extra });

const BREAKFAST = [
  D("Greek yogurt bowl with berries, granola and honey", ["greek yogurt", "blueberries", "granola", "honey"], [10, 40, 30, 20], [32, 52, 12], { veggie: C.berry, protein: C.yogurt, grain: C.quinoa, other: C.cheese }, ["Good protein start — keep the granola to a small handful."], { bowl: true }),
  D("Two fried eggs with avocado toast", ["eggs", "avocado", "sourdough toast", "coffee"], [15, 35, 35, 15], [18, 34, 26], { veggie: C.avocado, protein: C.egg, grain: C.bread, other: C.nut }, ["Add a side of tomatoes or spinach for fiber."]),
  D("Oatmeal with banana and peanut butter", ["oats", "banana", "peanut butter", "cinnamon"], [10, 15, 55, 20], [14, 68, 16], { veggie: C.cheese, protein: C.nut, grain: C.potato, other: C.bread }, ["Stir in protein powder or have eggs on the side."], { bowl: true }),
  D("Spinach and feta omelette", ["eggs", "spinach", "feta", "tomatoes"], [35, 50, 0, 15], [28, 8, 22], { veggie: C.greens, protein: C.egg, grain: C.bread, other: C.tomato }, ["Great balance; a slice of whole-grain toast would add fiber."]),
  D("Bagel with cream cheese", ["plain bagel", "cream cheese", "latte"], [0, 10, 70, 20], [14, 62, 16], { veggie: C.greens, protein: C.yogurt, grain: C.bread, other: C.yogurt }, ["Low in protein and fiber — swap for eggs or add smoked salmon."]),
  D("Protein smoothie", ["whey protein", "banana", "frozen berries", "almond milk"], [20, 45, 0, 35], [32, 40, 6], { veggie: C.berry, protein: C.yogurt, grain: C.quinoa, other: C.berry }, ["Solid recovery option after training."], { bowl: true }),
  D("Cottage cheese with pineapple and walnuts", ["cottage cheese", "pineapple", "walnuts"], [25, 50, 0, 25], [26, 22, 9], { veggie: C.cheese, protein: C.yogurt, grain: C.quinoa, other: C.nut }, ["High protein, low effort — nice choice."], { bowl: true }),
];
const LUNCH = [
  D("Grilled chicken salad with quinoa and feta", ["grilled chicken", "mixed greens", "quinoa", "feta", "cherry tomatoes"], [45, 30, 20, 5], [42, 38, 18], { veggie: C.greens, protein: C.chicken, grain: C.quinoa, other: C.cheese }, ["Excellent plate balance."]),
  D("Turkey sandwich with potato chips", ["turkey sandwich", "potato chips", "pickle"], [5, 25, 55, 15], [30, 72, 24], { veggie: C.greens, protein: C.chicken, grain: C.bread, other: C.potato }, ["Swap the chips for a side salad or fruit."]),
  D("Chicken burrito bowl", ["chicken", "brown rice", "black beans", "salsa", "guacamole"], [25, 30, 35, 10], [40, 70, 20], { veggie: C.tomato, protein: C.chicken, grain: C.rice, other: C.avocado }, ["Ask for extra fajita veggies and half the rice."], { bowl: true }),
  D("Salmon poke bowl", ["salmon", "sushi rice", "edamame", "cucumber", "seaweed salad"], [25, 30, 40, 5], [34, 65, 18], { veggie: C.greens, protein: C.salmon, grain: C.rice, other: C.avocado }, ["Good omega-3s; choose a greens base sometimes."], { bowl: true }),
  D("Lentil soup with crusty bread", ["lentil soup", "sourdough bread", "olive oil"], [30, 25, 40, 5], [20, 55, 10], { veggie: C.carrot, protein: C.bean, grain: C.bread, other: C.greens }, ["Good fiber; add a side of yogurt or eggs for protein."], { bowl: true }),
  D("Cheeseburger with fries", ["cheeseburger", "french fries", "ketchup"], [5, 30, 45, 20], [35, 85, 45], { veggie: C.greens, protein: C.beef, grain: C.potato, other: C.tomato }, ["Occasional is fine — pair with a vegetable side next time.", "Watch the fries portion."]),
  D("Salmon and avocado sushi combo", ["salmon nigiri", "avocado roll", "miso soup", "edamame"], [15, 30, 50, 5], [28, 80, 12], { veggie: C.avocado, protein: C.salmon, grain: C.rice, other: C.greens }, ["Add a seaweed or cucumber salad for more veggies."]),
  D("Chicken stir-fry with rice (leftovers)", ["chicken", "bell peppers", "broccoli", "white rice", "soy sauce"], [35, 30, 30, 5], [36, 60, 14], { veggie: C.broccoli, protein: C.chicken, grain: C.rice, other: C.carrot }, ["Balanced plate."]),
];
const DINNER = [
  D("Baked salmon with roasted vegetables and rice", ["salmon", "roasted broccoli", "carrots", "jasmine rice"], [40, 30, 25, 5], [38, 55, 22], { veggie: C.broccoli, protein: C.salmon, grain: C.rice, other: C.carrot }, ["Great plate — this is the template."]),
  D("Spaghetti bolognese with parmesan", ["spaghetti", "beef bolognese", "parmesan"], [10, 25, 60, 5], [35, 95, 28], { veggie: C.greens, protein: C.sauce, grain: C.pasta, other: C.cheese }, ["Half the pasta, add a big side salad."]),
  D("Steak with roasted potatoes and green salad", ["sirloin steak", "roasted potatoes", "green salad", "butter"], [30, 35, 30, 5], [48, 40, 32], { veggie: C.greens, protein: C.beef, grain: C.potato, other: C.cheese }, ["Good protein; keep the butter light."]),
  D("Chicken tikka masala with rice and naan", ["chicken tikka masala", "basmati rice", "garlic naan"], [5, 30, 55, 10], [38, 95, 30], { veggie: C.greens, protein: C.sauce, grain: C.rice, other: C.bread }, ["Pick rice or naan, not both, and add a vegetable side."]),
  D("Tofu and vegetable stir-fry with noodles", ["tofu", "bok choy", "mushrooms", "rice noodles"], [40, 25, 30, 5], [24, 70, 18], { veggie: C.broccoli, protein: C.tofu, grain: C.pasta, other: C.carrot }, ["Nice veggie volume — a bit more tofu would help protein."]),
  D("Pepperoni pizza, three slices", ["pepperoni pizza"], [0, 20, 60, 20], [36, 105, 39], { veggie: C.greens, protein: C.tomato, grain: C.pasta, other: C.cheese }, ["Have two slices with a salad instead of three.", "Late heavy meals can affect sleep."]),
  D("Shrimp tacos with slaw", ["shrimp", "corn tortillas", "cabbage slaw", "lime crema"], [30, 30, 35, 5], [30, 55, 20], { veggie: C.greens, protein: C.shrimp, grain: C.potato, other: C.yogurt }, ["Good balance."]),
  D("Turkey chili with cheddar", ["turkey chili", "kidney beans", "cheddar", "sour cream"], [25, 45, 20, 10], [38, 40, 14], { veggie: C.tomato, protein: C.sauce, grain: C.bean, other: C.cheese }, ["Great high-protein, high-fiber dinner."], { bowl: true }),
];
const SNACK = [
  D("Apple with peanut butter", ["apple", "peanut butter"], [0, 20, 0, 80], [7, 28, 16], { veggie: C.tomato, protein: C.nut, grain: C.bread, other: C.nut }, ["Good snack."]),
  D("Protein bar", ["protein bar"], [0, 60, 20, 20], [20, 22, 8], { veggie: C.greens, protein: C.choc, grain: C.nut, other: C.choc }, ["Fine on busy days."]),
  D("Hummus with carrots and cucumber", ["hummus", "carrots", "cucumber"], [60, 25, 0, 15], [6, 18, 10], { veggie: C.carrot, protein: C.potato, grain: C.bread, other: C.greens }, ["Great fiber snack."]),
  D("Mixed nuts", ["almonds", "cashews", "walnuts"], [0, 30, 0, 70], [6, 8, 18], { veggie: C.greens, protein: C.nut, grain: C.bread, other: C.nut }, ["Keep to a small handful."], { bowl: true }),
  D("Dark chocolate squares", ["dark chocolate"], [0, 0, 0, 100], [2, 14, 10], { veggie: C.greens, protein: C.choc, grain: C.bread, other: C.choc }, ["Fine in small amounts."]),
];
const LATE = [
  D("Bowl of ice cream", ["vanilla ice cream", "chocolate sauce"], [0, 5, 0, 95], [5, 34, 15], { veggie: C.greens, protein: C.yogurt, grain: C.bread, other: C.yogurt }, ["Late sweets may disrupt sleep — try herbal tea or yogurt."], { bowl: true }),
  D("Tortilla chips with salsa", ["tortilla chips", "salsa"], [15, 0, 70, 15], [4, 38, 14], { veggie: C.tomato, protein: C.cheese, grain: C.potato, other: C.tomato }, ["Late snacking pattern — check dinner was filling enough."]),
];
const THANKSGIVING = D("Thanksgiving dinner", ["roast turkey", "stuffing", "mashed potatoes", "gravy", "green bean casserole", "cranberry sauce", "dinner roll"], [15, 30, 45, 10], [62, 130, 58], { veggie: C.greens, protein: C.chicken, grain: C.potato, other: C.berry }, ["Holiday meal — enjoy it, no notes."]);
const PIE = D("Pumpkin pie with whipped cream", ["pumpkin pie", "whipped cream"], [0, 5, 40, 55], [5, 45, 20], { veggie: C.greens, protein: C.yogurt, grain: C.pie, other: C.yogurt }, ["Holiday dessert."]);
const LEFTOVERS = D("Leftover turkey sandwich with cranberry", ["turkey", "cranberry sauce", "white bread", "mayo"], [5, 35, 50, 10], [34, 50, 16], { veggie: C.greens, protein: C.chicken, grain: C.bread, other: C.berry }, ["Add some greens to the sandwich."]);
const COFFEE = D("Oat milk latte", ["oat milk latte"], [0, 0, 0, 100], [4, 22, 7], {}, []);

// ---------- meal plan per day -------------------------------------------------
// Weeks tell a story: wk1 late dinners + weekend overeating, wk2 better,
// wk3 Thanksgiving, wk4 (current) more protein, earlier dinners, more steps.
const NOTES = [
  "Ate about half, saved the rest.",
  "Office catered lunch.",
  "Was really hungry after the gym.",
  "Eating out with friends.",
  "Quick lunch at my desk.",
  "Felt bloated after this.",
  "Homemade, light on oil.",
];

function planDay(date) {
  const wk = Math.floor(DAYS.indexOf(date) / 7);
  const wd = weekday(date);
  const weekend = wd >= 5;
  const meals = [];
  const add = (dish, min, type, opts = {}) => meals.push({ dish, min: Math.round(min), type, ...opts });

  if (date === "2026-11-26") {
    add(COFFEE, 9 * 60 + 40, "Breakfast", { photos: 0 });
    add(THANKSGIVING, 15 * 60 + 30, "Dinner", { photos: 3, note: "Thanksgiving at my sister's 🦃" });
    add(PIE, 18 * 60 + 45, "Snack", { photos: 1 });
    add(LEFTOVERS, 21 * 60 + 50, "Snack", { photos: 1, note: "Couldn't resist." });
    return meals;
  }
  if (date === "2026-11-27") {
    add(BREAKFAST[1], 10 * 60 + 5, "Breakfast");
    add(LEFTOVERS, 13 * 60 + 40, "Lunch");
    add(PIE, 16 * 60 + 10, "Snack");
    add(THANKSGIVING, 19 * 60 + 30, "Dinner", { note: "Leftovers round two." });
    return meals;
  }
  if (date === "2026-11-22") return meals; // forgot to log the whole Sunday
  if (date === "2026-11-14") {
    add(DINNER[5], 20 * 60 + 50, "Dinner", { note: "Only logged dinner today, busy day." });
    return meals;
  }

  const wakeShift = weekend ? int(60, 120) : 0;
  const breakfastPool = wk >= 3 ? [BREAKFAST[0], BREAKFAST[3], BREAKFAST[5], BREAKFAST[6], BREAKFAST[1]] : BREAKFAST;
  if (date === "2026-12-02") add(COFFEE, 7 * 60 + 40, "Breakfast", { skipped: true, photos: 0, note: "Early meeting, skipped breakfast." });
  else if (!(wk === 0 && wd === 2)) add(pick(breakfastPool), 7 * 60 + 20 + wakeShift + int(-15, 25), "Breakfast");
  add(pick(wk >= 2 ? [LUNCH[0], LUNCH[2], LUNCH[3], LUNCH[4], LUNCH[7], LUNCH[6]] : LUNCH), 12 * 60 + int(-10, 75) + wakeShift / 2, "Lunch");
  if (rnd() < (wk >= 3 ? 0.75 : 0.55)) {
    add(pick(wk >= 3 ? [SNACK[0], SNACK[1], SNACK[2]] : SNACK), 15 * 60 + int(30, 120), "Snack");
  }
  const dinnerLate = wk === 0 ? rnd() < 0.6 : wk === 3 ? rnd() < 0.1 : rnd() < 0.3;
  const dinnerPool = weekend && wk < 3 ? [DINNER[1], DINNER[3], DINNER[5], DINNER[2]] : wk >= 3 ? [DINNER[0], DINNER[2], DINNER[4], DINNER[6], DINNER[7]] : DINNER;
  const dinnerAt = dinnerLate ? 21 * 60 + int(0, 55) : wk === 3 ? 18 * 60 + int(15, 95) : 18 * 60 + int(30, 140);
  add(pick(dinnerPool), dinnerAt, "Dinner");
  if (wk !== 3 && rnd() < (wk === 0 ? 0.45 : 0.2)) add(pick(LATE), 22 * 60 + int(0, 50), "Snack");
  return meals;
}

const plan = [];
for (const date of DAYS) {
  for (const m of planDay(date)) {
    if (date === TODAY && m.min > NOW_LOCAL_MIN) continue;
    plan.push({ date, ...m });
  }
}
plan.sort((a, b) => (a.date + String(a.min).padStart(5, "0")).localeCompare(b.date + String(b.min).padStart(5, "0")));

// ---------- tiny PNG painter (a top-down "plate" per dish) -------------------
const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const TABLES = [[150, 104, 70], [120, 84, 58], [196, 170, 140], [70, 74, 82], [176, 128, 86]];

function paintDish(dish, variant) {
  const W = 640, H = 480;
  const px = new Uint8Array(W * H * 3);
  const table = TABLES[variant % TABLES.length];
  for (let y = 0; y < H; y++) {
    const grain = Math.sin(y / 7 + variant) * 6 + Math.sin(y / 31) * 8;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      px[i] = table[0] + grain; px[i + 1] = table[1] + grain; px[i + 2] = table[2] + grain;
    }
  }
  const cx = W / 2 + int(-30, 30), cy = H / 2 + int(-12, 12);
  const R = dish.bowl ? 175 : 205;
  const disc = (x0, y0, r, col, shade = 0.18, noise = 0) => {
    for (let y = Math.max(0, Math.floor(y0 - r)); y < Math.min(H, y0 + r); y++) {
      for (let x = Math.max(0, Math.floor(x0 - r)); x < Math.min(W, x0 + r); x++) {
        const d = Math.hypot(x - x0, y - y0) / r;
        if (d > 1) continue;
        const f = 1 - shade * d * d + (noise ? (Math.random() - 0.5) * noise : 0);
        const i = (y * W + x) * 3;
        px[i] = Math.min(255, col[0] * f); px[i + 1] = Math.min(255, col[1] * f); px[i + 2] = Math.min(255, col[2] * f);
      }
    }
  };
  disc(cx + 10, cy + 14, R + 4, table.map((v) => v * 0.6), 0); // shadow
  disc(cx, cy, R, dish.bowl ? [226, 232, 240] : [246, 246, 242], 0.08); // rim
  disc(cx, cy, R * 0.86, dish.bowl ? [214, 222, 232] : [252, 252, 250], 0.04);
  if (!dish.look || !dish.look.protein) {
    disc(cx, cy, R * 0.62, [196, 150, 110], 0.2, 0.05); // drink
    disc(cx, cy, R * 0.25, [236, 220, 196], 0.1);
  } else {
    const keys = ["veggie", "protein", "grain", "other"];
    let start = rnd() * Math.PI * 2;
    keys.forEach((k, idx) => {
      const share = dish.plate[idx] / 100;
      if (share <= 0) return;
      const span = share * Math.PI * 2;
      const n = Math.max(2, Math.round(share * 26));
      for (let b = 0; b < n; b++) {
        const a = start + span * (0.1 + 0.8 * rnd());
        const rr = R * 0.62 * Math.sqrt(0.08 + 0.92 * rnd());
        const size = between(20, 36) * (share > 0.3 ? 1.25 : 1);
        disc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, size, dish.look[k], 0.35, 0.12);
      }
      start += span;
    });
  }
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0;
    Buffer.from(px.buffer, y * W * 3, W * 3).copy(raw, y * (1 + W * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 6 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- helpers -----------------------------------------------------------
const esc = (v) => (v == null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
function d1(sql, label) {
  const file = join(OUT_DIR, `${label}.sql`);
  writeFileSync(file, sql);
  execFileSync("npx", ["wrangler", "d1", "execute", "food-tracker-db", "--local", "--file", file], { stdio: "ignore" });
}
async function api(path, init = {}, key = OWNER_KEY) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "X-Access-Key": key, ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} → ${res.status} ${await res.text()}`);
  return res.json();
}
const UPF = new Set([LUNCH[5], DINNER[5], SNACK[1], LATE[0], LATE[1], PIE, BREAKFAST[4]]);
const FIBER_BONUS = new Set([LUNCH[2], LUNCH[4], DINNER[7], BREAKFAST[2], SNACK[2]]);

function analysis(dish, i) {
  const [p, c, f] = dish.g.map((v) => Math.round(v * between(0.9, 1.1)));
  const kcal = p * 4 + c * 4 + f * 9;
  const macros = { carb: Math.round((c * 400) / kcal), protein: Math.round((p * 400) / kcal), fat: Math.round((f * 900) / kcal) };
  const dominant = Object.entries(macros).sort((a, b) => b[1] - a[1])[0][0];
  const [veg, pro, gr, oth] = dish.plate;
  const score = Math.max(1, Math.min(5, Math.round(1 + veg / 15 + (pro >= 25 ? 1 : 0) - (oth >= 40 ? 1 : 0) - (gr >= 55 ? 1 : 0))));
  return {
    description: dish.name,
    items: dish.items,
    plate: { veggie: veg, protein: pro, grain: gr, other: oth },
    macros,
    macros_grams: { carb: c, protein: p, fat: f },
    calories_kcal: kcal,
    dominant_macro: dominant,
    balance: score >= 4 ? "Well balanced plate." : score >= 3 ? "Reasonably balanced." : "Unbalanced — light on vegetables.",
    balance_score: score,
    recommendations: dish.recs.slice(0, 1 + (i % 2)),
    fiber_g: Math.round((veg * 0.1 + gr * 0.05 + (FIBER_BONUS.has(dish) ? 7 : 0)) * between(0.85, 1.15)),
    sugar_g: Math.round((oth * 0.25 + c * 0.08) * between(0.8, 1.2)),
    sodium_mg: Math.round((UPF.has(dish) ? 1100 : 450) * between(0.7, 1.3)),
    ultra_processed: UPF.has(dish),
  };
}

// ---------- 1. wipe local tables ---------------------------------------------
console.log("Wiping local demo tables…");
d1(
  [
    "DELETE FROM meal_comments;", "DELETE FROM meal_photos;", "DELETE FROM meal_entries;",
    "DELETE FROM water_entries;", "DELETE FROM inbody_results;", "DELETE FROM health_metrics;",
    "DELETE FROM health_workouts;", "DELETE FROM weekly_reviews;",
    "DELETE FROM daily_checkins;", "DELETE FROM goals;", "DELETE FROM locations;",
  ].join("\n"),
  "wipe",
);

// ---------- 2. meals + photos via the API ------------------------------------
console.log(`Creating ${plan.length} meals through ${BASE}/api/meals …`);
const created = [];
let variant = 0;
for (const [i, m] of plan.entries()) {
  const eatenAt = utc(m.date, m.min);
  const form = new FormData();
  form.append("eaten_at", eatenAt);
  form.append("meal_type", m.type);
  const note = m.note ?? (rnd() < 0.12 ? pick(NOTES) : null);
  if (note) form.append("user_notes", note);
  if (m.skipped) form.append("skipped", "true");
  const place = onTrip(m.date) ? TRIP : HOME;
  form.append("tz", place.tz);
  form.append("city", place.city);
  const wkIdx = Math.floor(DAYS.indexOf(m.date) / 7);
  if (wkIdx >= 1 && !m.skipped && m.dish !== COFFEE && rnd() < 0.8) {
    const wdm = weekday(m.date);
    const holiday = m.dish === THANKSGIVING || m.dish === PIE;
    const afterSkip = m.date === "2026-12-02" && m.type === "Lunch";
    const hunger = afterSkip ? 5 : m.min >= 21 * 60 ? int(4, 5) : (m.type === "Lunch" || m.type === "Dinner") && rnd() < 0.15 ? 4 : int(2, 3);
    const full = holiday ? 5 : m.dish === DINNER[5] || m.dish === LUNCH[5] ? int(4, 5) : int(2, 4);
    const loc = holiday ? "social"
      : m.type === "Lunch" && wdm < 5 ? pick(["work", "work", "restaurant", "takeout"])
      : m.type === "Dinner" && wdm >= 4 && rnd() < 0.4 ? pick(["restaurant", "takeout", "social"])
      : m.type === "Snack" && wdm < 5 && m.min < 18 * 60 ? "work" : "home";
    form.append("hunger_before", String(hunger));
    form.append("fullness_after", String(full));
    form.append("location", loc);
    if (rnd() < 0.25) form.append("mood", pick(["relaxed", "rushed", "stressed", "tired", "happy"]));
  }
  const photoCount = m.photos ?? (rnd() < 0.15 ? 2 : 1);
  for (let p = 0; p < photoCount; p++) {
    form.append("photos", new Blob([paintDish(m.dish, variant++)], { type: "image/png" }), `meal-${i}-${p}.png`);
    form.append("photo_taken_at", eatenAt);
  }
  const meal = await api("/api/meals", { method: "POST", body: form });
  created.push({ ...m, id: meal.id, eatenAt });
  process.stdout.write(".");
}
console.log();

// ---------- 3. analysis, notes, comments, water, InBody, weekly notes --------
const nowIso = new Date().toISOString();
const sql = [];
created.forEach((m, i) => {
  // the latest snack today stays un-analyzed to show that state
  const skip = m.date === TODAY && i === created.length - 1 && created.length > 1 && m.type === "Snack";
  if (m.dish !== COFFEE && !skip) {
    sql.push(`UPDATE meal_entries SET ai_analysis = ${esc(JSON.stringify(analysis(m.dish, i)))}, ai_analyzed_at = ${esc(nowIso)} WHERE id = ${esc(m.id)};`);
  }
});

const dietitianMealNotes = [
  [(m) => m.dish === DINNER[5], "Pizza night is fine once a week — try 2 slices + a big salad."],
  [(m) => m.dish === LUNCH[5], "Great that you logged this honestly. Next time sub fries for a side salad?"],
  [(m) => m.dish === DINNER[0], "This is the ideal plate. More of these!"],
  [(m) => m.dish === BREAKFAST[4], "Let's add protein here — eggs or smoked salmon on the bagel."],
];
const usedNotes = new Set();
for (const m of created) {
  if (m.date >= "2026-11-30") continue; // the current week isn't reviewed yet
  for (const [match, text] of dietitianMealNotes) {
    if (match(m) && !usedNotes.has(text)) {
      usedNotes.add(text);
      sql.push(`UPDATE meal_entries SET dietitian_notes = ${esc(text)} WHERE id = ${esc(m.id)};`);
    }
  }
}

const threads = [
  [(m) => m.dish === THANKSGIVING, [["dietitian", "Looks delicious! Holidays are about enjoying — just get back to routine tomorrow."], ["owner", "Thanks! Back to normal from Saturday 🙂"]]],
  [(m) => m.type === "Snack" && LATE.includes(m.dish), [["dietitian", "I see a few late snacks this week. Were you hungry or more of a habit?"], ["owner", "Mostly habit while watching TV."], ["dietitian", "Let's try herbal tea or Greek yogurt as a swap."]]],
  [(m) => m.date >= "2026-11-30" && m.dish === BREAKFAST[3], [["owner", "New go-to breakfast, keeps me full until lunch."]]],
];
for (const [match, msgs] of threads) {
  const m = created.find(match);
  if (!m) continue;
  msgs.forEach(([role, body], k) => {
    const at = new Date(new Date(m.eatenAt).getTime() + (k + 1) * 3.5 * 3600e3).toISOString();
    sql.push(`INSERT INTO meal_comments (id, meal_entry_id, author_role, body, created_at) VALUES (${esc(crypto.randomUUID())}, ${esc(m.id)}, ${esc(role)}, ${esc(body)}, ${esc(at)});`);
  });
}

for (const date of DAYS) {
  if (date === "2026-11-22") continue;
  const wk = Math.floor(DAYS.indexOf(date) / 7);
  const n = date === TODAY ? 2 : int(wk >= 3 ? 5 : 3, wk >= 3 ? 8 : 6);
  for (let k = 0; k < n; k++) {
    const min = Math.min(8 * 60 + k * 100 + int(0, 50), date === TODAY ? NOW_LOCAL_MIN : 22 * 60);
    sql.push(`INSERT INTO water_entries (id, logged_at, amount_ml, created_at) VALUES (${esc(crypto.randomUUID())}, ${esc(utc(date, min))}, ${pick([250, 330, 500, 500])}, ${esc(nowIso)});`);
  }
}

const inbody = [
  ["2026-11-07", 85.2, 34.6, 22.9, 26.9, 10, 74, 26.3],
  ["2026-11-21", 84.0, 34.8, 21.9, 26.1, 9, 76, 25.9],
  ["2026-12-01", 83.6, 35.0, 21.2, 25.4, 9, 77, 25.8],
];
for (const [date, w, smm, bfm, bfp, vfl, score, bmi] of inbody) {
  sql.push(`INSERT INTO inbody_results (id, measured_at, weight_kg, skeletal_muscle_mass_kg, body_fat_mass_kg, body_fat_percent, visceral_fat_level, inbody_score, bmi, notes, created_at, updated_at) VALUES (${esc(crypto.randomUUID())}, ${esc(utc(date, 8 * 60 + 30))}, ${w}, ${smm}, ${bfm}, ${bfp}, ${vfl}, ${score}, ${bmi}, NULL, ${esc(nowIso)}, ${esc(nowIso)});`);
}

const weekNotes = {
  "2026-11-09": "Good first full week of logging! Main pattern: dinners after 21:00 on most days plus late snacks. Goal for next week: dinner finished by 20:00 at least 4 days, and add a vegetable to lunch.",
  "2026-11-16": "Nice improvement on dinner timing. Protein is still low at breakfast (bagel days). Try eggs, Greek yogurt or cottage cheese. Sunday wasn't logged — even a quick photo helps.",
  "2026-11-23": "Thanksgiving week — totally fine, no stress. Weight bump is mostly water/salt. Let's get back to the routine: 3 strength sessions and 8k+ steps.",
};
for (const [week, note] of Object.entries(weekNotes)) {
  sql.push(`INSERT INTO weekly_reviews (week_start, dietitian_note, dietitian_note_updated_at) VALUES (${esc(week)}, ${esc(note)}, ${esc(utc(addDays(week, 7), 10 * 60))});`);
}
console.log("Adding AI analysis, notes, comments, water, InBody, weekly feedback…");
// Travel history + the place of every water entry.
sql.push(
  `INSERT INTO locations (id, started_at, tz, city, country, created_at) VALUES (${esc(crypto.randomUUID())}, ${esc(new Date(`${FIRST_DAY}T00:00:00${UTC_OFFSET}`).toISOString())}, ${esc(HOME.tz)}, ${esc(HOME.city)}, 'USA', ${esc(nowIso)});`,
  `INSERT INTO locations (id, started_at, tz, city, country, created_at) VALUES (${esc(crypto.randomUUID())}, ${esc(new Date(TRIP.start).toISOString())}, ${esc(TRIP.tz)}, ${esc(TRIP.city)}, 'USA', ${esc(nowIso)});`,
  `INSERT INTO locations (id, started_at, tz, city, country, created_at) VALUES (${esc(crypto.randomUUID())}, ${esc(new Date(TRIP.end).toISOString())}, ${esc(HOME.tz)}, ${esc(HOME.city)}, 'USA', ${esc(nowIso)});`,
  `UPDATE water_entries SET tz = ${esc(HOME.tz)}, city = ${esc(HOME.city)};`,
  `UPDATE water_entries SET tz = ${esc(TRIP.tz)}, city = ${esc(TRIP.city)} WHERE logged_at >= ${esc(new Date(TRIP.start).toISOString())} AND logged_at < ${esc(new Date(TRIP.end).toISOString())};`,
  `UPDATE inbody_results SET tz = ${esc(HOME.tz)}, city = ${esc(HOME.city)};`,
);
d1(sql.join("\n"), "details");

// ---------- 4. phone health data via the ingest API --------------------------
const metrics = [];
const workouts = [];
let weight = 85.0;
const checkins = [];
for (const date of DAYS) {
  const idx = DAYS.indexOf(date);
  const wk = Math.floor(idx / 7);
  const wd = weekday(date);
  const isToday = date === TODAY;
  const holiday = date === "2026-11-26" || date === "2026-11-27";

  // workouts: Mon/Wed/Fri strength (fewer on Thanksgiving week), Sat run, Sun walk
  const dayWorkouts = [];
  if ([0, 2, 4].includes(wd) && !holiday && !(wk === 0 && wd === 4) && !(wk === 2 && wd === 2)) {
    dayWorkouts.push({ type: "Strength training", start: 18 * 60 - 45 + int(-20, 20), dur: int(45, 60), kcal: int(260, 340), hr: int(118, 132) });
  }
  if (wd === 5 && !isToday && wk !== 0) dayWorkouts.push({ type: "Running", start: 8 * 60 + 30, dur: int(32, 45), kcal: int(330, 430), hr: int(148, 160), km: between(5, 7) });
  if (wd === 5 && isToday) dayWorkouts.push({ type: "Running", start: 8 * 60 + 15, dur: 38, kcal: 372, hr: 152, km: 6.1 });
  if (wd === 6 && rnd() < 0.6) dayWorkouts.push({ type: "Hiking", start: 10 * 60, dur: int(70, 110), kcal: int(380, 520), hr: int(105, 118), km: between(6, 9) });
  for (const w of dayWorkouts) {
    workouts.push({
      start: utc(date, w.start),
      end: utc(date, w.start + w.dur),
      type: w.type,
      energy_kcal: w.kcal,
      avg_hr_bpm: w.hr,
      ...(w.km ? { distance_km: Math.round(w.km * 10) / 10 } : {}),
      source: "apple_watch",
    });
  }

  const workoutKcal = dayWorkouts.reduce((s, w) => s + w.kcal, 0);
  let steps = (wk === 3 ? 9800 : wk === 2 ? 6800 : 7600) + int(-2200, 2600) + dayWorkouts.filter((w) => w.km).length * 6500;
  if (holiday) steps = int(3200, 4600);
  if (isToday) steps = 9150; // morning run done
  const active = Math.round(steps * 0.032 + workoutKcal * 0.85 + int(-30, 30));
  const exercise = dayWorkouts.reduce((s, w) => s + w.dur, 0) + int(5, 22);
  // sleep: shorter after late-eating days in week 1
  const sleep = Math.round((wk === 0 ? between(5.7, 7.1) : wk === 3 ? between(6.8, 8.0) : between(6.2, 7.6)) * 10) / 10;
  // weight: slow downward trend, Thanksgiving bump, daily noise
  weight += -0.08 + ({ "2026-11-27": 0.9, "2026-11-28": 0.2, "2026-11-29": -0.4, "2026-11-30": -0.3 }[date] ?? 0);
  const todayWeight = Math.round((weight + between(-0.15, 0.15)) * 10) / 10;

  const m = (metric, value, extra = {}) => metrics.push({ metric, date, value, ...extra });
  m("steps", steps);
  m("distance_km", Math.round(steps * 0.00078 * 10) / 10);
  m("active_energy_kcal", isToday ? 540 : active);
  m("resting_energy_kcal", isToday ? 820 : int(1715, 1765)); // today is a partial day
  m("exercise_minutes", exercise);
  m("sleep_hours", sleep);
  m("resting_hr_bpm", int(wk === 0 ? 60 : 56, wk === 0 ? 64 : 61));
  m("hrv_ms", int(wk === 0 ? 36 : 42, wk === 0 ? 48 : 62));
  if (wd !== 6 && idx % 4 !== 2) m("weight_kg", todayWeight); // skips Sundays + some days
  if (wd === 0) m("body_fat_percent", Math.round((26.8 - wk * 0.4 + between(-0.2, 0.2)) * 10) / 10);
  // evening check-in from the agent (from week 2, most days, not today yet)
  if (wk >= 1 && !isToday && rnd() < 0.85) {
    const holidayish = date === "2026-11-26" || date === "2026-11-27";
    const symptoms = [];
    if (holidayish || date === "2026-12-04") symptoms.push("bloating");
    if (date === "2026-11-19") symptoms.push("headache");
    checkins.push({
      date,
      energy: sleep < 6.5 ? int(2, 3) : int(3, 5),
      mood: int(3, 5),
      stress: wd < 5 ? int(2, 4) : int(1, 2),
      hunger: int(2, 4),
      cravings: wk === 2 ? int(3, 4) : int(1, 3),
      digestion: symptoms.includes("bloating") ? 2 : int(3, 5),
      sleep_quality: sleep >= 7.2 ? int(4, 5) : sleep >= 6.5 ? 3 : 2,
      alcohol_drinks: date === "2026-11-26" ? 3 : wd === 4 || wd === 5 ? pick([0, 1, 2]) : 0,
      caffeine_mg: pick([95, 190, 190, 285]),
      supplements: wk === 3 ? ["vitamin d", "creatine"] : ["vitamin d"],
      symptoms,
      ...(date === "2026-11-27" ? { note: "Felt sluggish after two days of holiday food." } : {}),
    });
  }
  // the watch also reports steps; the dashboard keeps the larger of the two
  if (rnd() < 0.5) metrics.push({ metric: "steps", date, value: steps - int(150, 900), source: "apple_watch" });
}
console.log(`Sending ${metrics.length} metrics + ${workouts.length} workouts to /api/health/ingest …`);
const ingest = await api(
  "/api/health/ingest",
  { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source: "iphone", metrics, workouts }) },
  INGEST_KEY,
);
console.log(`  → ${ingest.metrics_upserted} metrics, ${ingest.workouts_upserted} workouts, ${ingest.errors.length} errors`);

console.log(`Sending ${checkins.length} daily check-ins to /api/checkins …`);
for (const { date, ...body } of checkins) {
  const place = onTrip(date) ? TRIP : HOME;
  await api(`/api/checkins/${date}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, tz: place.tz, city: place.city }),
  });
}

const reflections = {
  "2026-11-09": { wins: "Logged every single day.", struggles: "Late-night snacking while watching TV, and dinners are late because of work.", adherence_self: 3, focus_next: "Finish dinner before 8pm." },
  "2026-11-16": { wins: "Earlier dinners most days and a lot more walking.", struggles: "Breakfast is rushed, often a bagel. Forgot to log Sunday.", adherence_self: 4, focus_next: "Higher-protein breakfasts." },
  "2026-11-23": { wins: "Enjoyed Thanksgiving without guilt and still ran on Saturday.", struggles: "Leftovers for two days, cravings, and short sleep.", adherence_self: 3, focus_next: "Back to routine: 3 strength sessions and 8k steps." },
};
for (const [start, r] of Object.entries(reflections)) {
  await api("/api/reports/week/reflection", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ start, ...r }) });
}

// ---------- 5. optional: real AI summaries for past weeks --------------------
if (WITH_SUMMARIES) {
  for (const week of Object.keys(weekNotes)) {
    process.stdout.write(`AI summary for week of ${week}… `);
    try {
      await api("/api/reports/week/summary", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ start: week }) });
      console.log("ok");
    } catch (e) {
      console.log(`failed (${e.message.slice(0, 120)})`);
    }
  }
}

console.log(`\nDone: ${created.length} meals, ${variant} photos, ${DAYS.length} days of health data (${FIRST_DAY} → ${TODAY}).`);
