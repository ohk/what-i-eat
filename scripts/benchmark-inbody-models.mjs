// Compares Cloudflare Workers AI vision models at extracting metrics from an
// InBody scan image.
//
// Usage:
//   node scripts/benchmark-inbody-models.mjs <image-path> [truth.json]
//
// <image-path>  Path to an InBody result image (png/jpg).
// [truth.json]  Optional JSON with the known-correct values to score against:
//   {
//     "weight_lb": 0, "skeletal_muscle_mass_lb": 0, "body_fat_mass_lb": 0,
//     "body_fat_percent": 0, "bmi": 0, "visceral_fat_level": 0,
//     "year": 2026, "month": 7, "day": 1
//   }
//   Provide your own scan + values — no personal data is bundled with the repo.
import { readFileSync } from "fs";
import { getPlatformProxy } from "wrangler";

const IMAGE_PATH = process.argv[2];
const TRUTH_PATH = process.argv[3];

if (!IMAGE_PATH) {
  console.error(
    "Usage: node scripts/benchmark-inbody-models.mjs <image-path> [truth.json]",
  );
  process.exit(1);
}

const TRUTH = TRUTH_PATH
  ? JSON.parse(readFileSync(TRUTH_PATH, "utf8"))
  : null;

const EXTRACT_PROMPT = `You are reading an InBody body composition result printout (e.g. InBody 570). The sheet uses US units (lb, lbs).

Extract ONLY these summary metrics from the correct sections:
- weight_lb: from "Weight" in the Muscle-Fat Analysis bar chart row (NOT lean body mass, NOT total body water)
- skeletal_muscle_mass_lb: from "SMM" or "Skeletal Muscle Mass" in Muscle-Fat Analysis
- body_fat_mass_lb: from "Body Fat Mass" in Muscle-Fat Analysis
- body_fat_percent: from "PBF" or "Percent Body Fat" in Obesity Analysis
- bmi: from "BMI" in Obesity Analysis (number only, unit is kg/m²)
- visceral_fat_level: from "Visceral Fat Level" (integer, not ECW/TBW)
- inbody_score: from "InBody Score" if shown, else null
- measured_at: test date/time from header (convert MM.DD.YYYY HH:MM to ISO-8601 if possible)

IGNORE segmental tables, impedance, water breakdown, and control recommendations.

Return ONLY valid JSON:
{
  "measured_at": "ISO-8601 datetime or null",
  "weight_lb": number or null,
  "skeletal_muscle_mass_lb": number or null,
  "body_fat_mass_lb": number or null,
  "body_fat_percent": number or null,
  "visceral_fat_level": number or null,
  "inbody_score": number or null,
  "bmi": number or null
}`;

const JSON_SCHEMA = {
  type: "object",
  properties: {
    measured_at: { type: ["string", "null"] },
    weight_lb: { type: ["number", "null"] },
    skeletal_muscle_mass_lb: { type: ["number", "null"] },
    body_fat_mass_lb: { type: ["number", "null"] },
    body_fat_percent: { type: ["number", "null"] },
    visceral_fat_level: { type: ["number", "null"] },
    inbody_score: { type: ["number", "null"] },
    bmi: { type: ["number", "null"] },
  },
};

function bytesToDataUri(bytes, mimeType) {
  return `data:${mimeType};base64,${Buffer.from(bytes).toString("base64")}`;
}

function parseJsonBlock(text) {
  if (text && typeof text === "object") return text;
  if (typeof text !== "string") return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? text.trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

function closeEnough(got, expected, tol) {
  if (got == null || expected == null) return false;
  return Math.abs(Number(got) - expected) <= tol;
}

function scoreResult(parsed) {
  if (!parsed || !TRUTH) return { score: 0, fields: {}, parsed };

  const fields = {
    weight_lb: closeEnough(parsed.weight_lb, TRUTH.weight_lb, 1),
    skeletal_muscle_mass_lb: closeEnough(
      parsed.skeletal_muscle_mass_lb,
      TRUTH.skeletal_muscle_mass_lb,
      2,
    ),
    body_fat_mass_lb: closeEnough(
      parsed.body_fat_mass_lb,
      TRUTH.body_fat_mass_lb,
      2,
    ),
    body_fat_percent: closeEnough(
      parsed.body_fat_percent,
      TRUTH.body_fat_percent,
      1.5,
    ),
    bmi: closeEnough(parsed.bmi, TRUTH.bmi, 1.5),
    visceral_fat_level: closeEnough(
      parsed.visceral_fat_level,
      TRUTH.visceral_fat_level,
      2,
    ),
    date:
      typeof parsed.measured_at === "string" &&
      parsed.measured_at.includes(String(TRUTH.year)) &&
      parsed.measured_at.includes(
        `${String(TRUTH.month).padStart(2, "0")}-${String(TRUTH.day).padStart(2, "0")}`,
      ),
  };

  const score = Object.values(fields).filter(Boolean).length;
  return { score, fields, parsed };
}

async function runModel(ai, id, bytes, dataUri) {
  const imageBytes = Array.from(bytes);
  const started = Date.now();

  if (id === "llama-vision") {
    await ai.run("@cf/meta/llama-3.2-11b-vision-instruct", { prompt: "agree" });
    const out = await ai.run("@cf/meta/llama-3.2-11b-vision-instruct", {
      prompt: EXTRACT_PROMPT,
      image: imageBytes,
      max_tokens: 768,
    });
    return { raw: out.response ?? "", ms: Date.now() - started };
  }

  if (id === "gemma-4") {
    const out = await ai.run("@cf/google/gemma-4-26b-a4b-it", {
      messages: [
        { role: "system", content: EXTRACT_PROMPT },
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: dataUri, detail: "high" } },
            { type: "text", text: "Return only the JSON object." },
          ],
        },
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: 1024,
      chat_template_kwargs: { enable_thinking: false },
    });
    return {
      raw: out.choices?.[0]?.message?.content ?? "",
      ms: Date.now() - started,
    };
  }

  if (id === "gemma-3") {
    const out = await ai.run("@cf/google/gemma-3-12b-it", {
      messages: [
        { role: "user", content: EXTRACT_PROMPT },
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: dataUri } },
            { type: "text", text: "Return only the JSON object." },
          ],
        },
      ],
      guided_json: JSON_SCHEMA,
      max_tokens: 768,
    });
    return { raw: out.response ?? "", ms: Date.now() - started };
  }

  if (id === "mistral-small") {
    const out = await ai.run("@cf/mistralai/mistral-small-3.1-24b-instruct", {
      messages: [
        { role: "system", content: EXTRACT_PROMPT },
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: dataUri } },
            { type: "text", text: "Return only the JSON object." },
          ],
        },
      ],
      guided_json: JSON_SCHEMA,
      max_tokens: 768,
    });
    return { raw: out.response ?? "", ms: Date.now() - started };
  }

  if (id === "llama-4-scout") {
    const out = await ai.run("@cf/meta/llama-4-scout-17b-16e-instruct", {
      messages: [
        { role: "system", content: EXTRACT_PROMPT },
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: dataUri } },
            { type: "text", text: "Return only the JSON object." },
          ],
        },
      ],
      response_format: { type: "json_object" },
      max_tokens: 768,
    });
    const raw = out.response ?? out.choices?.[0]?.message?.content ?? out;
    return { raw, ms: Date.now() - started };
  }

  if (id === "kimi-k2.6") {
    const out = await ai.run("@cf/moonshotai/kimi-k2.6", {
      messages: [
        { role: "system", content: EXTRACT_PROMPT },
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: dataUri, detail: "high" } },
            { type: "text", text: "Return only the JSON object." },
          ],
        },
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: 1024,
      chat_template_kwargs: { thinking: false },
    });
    return {
      raw: out.choices?.[0]?.message?.content ?? "",
      ms: Date.now() - started,
    };
  }

  if (id === "llava") {
    const out = await ai.run("@cf/llava-hf/llava-1.5-7b-hf", {
      prompt: EXTRACT_PROMPT,
      image: imageBytes,
      max_tokens: 768,
    });
    return { raw: out.description ?? "", ms: Date.now() - started };
  }

  if (id === "uform") {
    const out = await ai.run("@cf/unum/uform-gen2-qwen-500m", {
      prompt: EXTRACT_PROMPT,
      image: imageBytes,
      max_tokens: 768,
    });
    return { raw: out.description ?? "", ms: Date.now() - started };
  }

  throw new Error(`Unknown model ${id}`);
}

const MODELS = [
  "kimi-k2.6",
  "gemma-4",
  "mistral-small",
  "llama-4-scout",
  "llama-vision",
];

const bytes = readFileSync(IMAGE_PATH);
const dataUri = bytesToDataUri(bytes, "image/png");
const { env, dispose } = await getPlatformProxy();

const results = [];

try {
  for (const id of MODELS) {
    process.stdout.write(`Testing ${id}... `);
    try {
      const { raw, ms } = await runModel(env.AI, id, bytes, dataUri);
      const parsed = parseJsonBlock(raw);
      const { score, fields } = scoreResult(parsed);
      const rawPreview =
        typeof raw === "string"
          ? raw.slice(0, 180).replace(/\s+/g, " ")
          : JSON.stringify(raw).slice(0, 180);
      results.push({
        id,
        ok: true,
        ms,
        score,
        fields,
        parsed,
        rawPreview,
      });
      console.log(`${score}/7 in ${(ms / 1000).toFixed(1)}s`);
    } catch (err) {
      results.push({
        id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
      console.log(`ERROR: ${results.at(-1).error}`);
    }
  }
} finally {
  await dispose();
}

results.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));

console.log("\n=== RANKING ===");
for (const r of results) {
  if (!r.ok) {
    console.log(`${r.id}: FAILED — ${r.error}`);
    continue;
  }
  const hits = Object.entries(r.fields)
    .filter(([, v]) => v)
    .map(([k]) => k)
    .join(", ");
  console.log(
    `${r.id}: ${r.score}/7 (${(r.ms / 1000).toFixed(1)}s) — ${hits || "none"}`,
  );
  if (r.parsed) {
    console.log(
      `  values: weight=${r.parsed.weight_lb} smm=${r.parsed.skeletal_muscle_mass_lb} fat=${r.parsed.body_fat_mass_lb} pbf=${r.parsed.body_fat_percent} bmi=${r.parsed.bmi} visceral=${r.parsed.visceral_fat_level} date=${r.parsed.measured_at}`,
    );
  }
}
