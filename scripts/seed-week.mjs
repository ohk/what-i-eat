// Dev-only helper: seeds the LOCAL D1 database + LOCAL R2 bucket with sample
// meal photos spread across the current week so the /week screen has something
// to show. Safe to re-run (rows are tagged and cleared first). Never touches
// remote resources.
//
//   node scripts/seed-week.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import zlib from "node:zlib";

const BUCKET = "meal-photos";
const SEED_TAG = "seed:week-demo";
const OUT_DIR = join(tmpdir(), "wie-seed");
mkdirSync(OUT_DIR, { recursive: true });

// --- tiny PNG encoder (RGB, vertical gradient) --------------------------------
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function makePng(w, h, top, bottom) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    const r = Math.round(top[0] + (bottom[0] - top[0]) * t);
    const g = Math.round(top[1] + (bottom[1] - top[1]) * t);
    const b = Math.round(top[2] + (bottom[2] - top[2]) * t);
    const rowStart = y * (1 + w * 3);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < w; x++) {
      const p = rowStart + 1 + x * 3;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
    }
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// --- week layout --------------------------------------------------------------
function localMonday(d = new Date()) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

function naiveIso(date, hour, minute) {
  const d = new Date(date);
  d.setHours(hour, minute, 0, 0);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(
    d.getHours(),
  )}:${p(d.getMinutes())}:00`;
}

const PALETTE = [
  [[255, 179, 71], [214, 93, 14]],
  [[126, 217, 87], [34, 139, 87]],
  [[130, 177, 255], [40, 90, 200]],
  [[255, 138, 174], [200, 40, 90]],
  [[196, 160, 255], [110, 60, 200]],
  [[255, 214, 102], [204, 140, 0]],
  [[130, 220, 210], [20, 140, 140]],
];

// meals per weekday index (Mon..Sun); each number = photos on that meal
const DAY_PLAN = [
  [2, 1, 3], // Mon
  [1, 2], // Tue
  [1, 1, 1, 2], // Wed
  [3, 1], // Thu
  [], // Fri (empty on purpose to show empty-day state)
  [2, 4], // Sat
  [1], // Sun
];

const monday = localMonday();
const meals = [];
const photos = [];
const uploads = [];
let colorIdx = 0;

const MEAL_TYPES = ["Breakfast", "Lunch", "Snack", "Dinner"];

for (let day = 0; day < 7; day++) {
  const date = new Date(monday);
  date.setDate(date.getDate() + day);
  const plan = DAY_PLAN[day];
  plan.forEach((photoCount, mealIdx) => {
    const mealId = crypto.randomUUID();
    const hour = 8 + mealIdx * 4;
    const eatenAt = naiveIso(date, hour, 15);
    meals.push({
      id: mealId,
      eaten_at: eatenAt,
      meal_type: MEAL_TYPES[mealIdx % MEAL_TYPES.length],
    });
    for (let p = 0; p < photoCount; p++) {
      const photoId = crypto.randomUUID();
      const key = `${SEED_TAG}/${photoId}.png`;
      const [top, bottom] = PALETTE[colorIdx % PALETTE.length];
      colorIdx++;
      const w = 480 + (p % 2) * 160;
      const h = 360 + (colorIdx % 3) * 120;
      const file = join(OUT_DIR, `${photoId}.png`);
      writeFileSync(file, makePng(w, h, top, bottom));
      uploads.push({ key, file });
      photos.push({
        id: photoId,
        meal_entry_id: mealId,
        r2_key: key,
        photo_taken_at: eatenAt,
        display_order: p,
        rotation: 0,
      });
    }
  });
}

// --- build SQL ----------------------------------------------------------------
const esc = (s) => `'${String(s).replace(/'/g, "''")}'`;
const now = naiveIso(new Date(), new Date().getHours(), new Date().getMinutes());

const sql = [];
// Clear any previous seed rows (photos cascade via r2_key tag join).
sql.push(
  `DELETE FROM meal_photos WHERE r2_key LIKE '${SEED_TAG}/%';`,
);
sql.push(
  `DELETE FROM meal_entries WHERE id IN (${
    meals.length ? meals.map((m) => esc(m.id)).join(",") : "''"
  });`,
);
for (const m of meals) {
  sql.push(
    `INSERT INTO meal_entries (id, eaten_at, meal_type, user_notes, dietitian_notes, created_at, updated_at) VALUES (${esc(
      m.id,
    )}, ${esc(m.eaten_at)}, ${esc(m.meal_type)}, NULL, NULL, ${esc(now)}, ${esc(
      now,
    )});`,
  );
}
for (const p of photos) {
  sql.push(
    `INSERT INTO meal_photos (id, meal_entry_id, r2_key, photo_taken_at, display_order, rotation) VALUES (${esc(
      p.id,
    )}, ${esc(p.meal_entry_id)}, ${esc(p.r2_key)}, ${esc(
      p.photo_taken_at,
    )}, ${p.display_order}, ${p.rotation});`,
  );
}

const sqlFile = join(OUT_DIR, "seed.sql");
writeFileSync(sqlFile, sql.join("\n"));

// --- apply --------------------------------------------------------------------
function wrangler(args) {
  execFileSync("npx", ["wrangler", ...args], { stdio: "inherit" });
}

console.log(
  `Uploading ${uploads.length} photos to local R2 bucket "${BUCKET}"...`,
);
for (const u of uploads) {
  wrangler([
    "r2",
    "object",
    "put",
    `${BUCKET}/${u.key}`,
    "--file",
    u.file,
    "--content-type",
    "image/png",
    "--local",
  ]);
}

console.log(`Inserting ${meals.length} meals / ${photos.length} photos into local D1...`);
wrangler(["d1", "execute", "food-tracker-db", "--local", "--file", sqlFile]);

console.log(
  `\nDone. Week of ${monday.toDateString()} seeded with ${photos.length} photos across ${meals.length} meals.`,
);
