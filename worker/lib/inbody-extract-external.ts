export const EXTRACT_PROMPT_CORE = `You are reading an InBody body composition result printout (e.g. InBody 570). The sheet uses US units (lb, lbs).

Extract ONLY these summary metrics from the correct sections:
- weight_lb: from "Weight" in the Muscle-Fat Analysis bar chart row (NOT lean body mass, NOT total body water)
- skeletal_muscle_mass_lb: from "SMM" or "Skeletal Muscle Mass" in Muscle-Fat Analysis (NOT Lean Body Mass)
- body_fat_mass_lb: from "Body Fat Mass" in Muscle-Fat Analysis
- bmi: from "BMI" in Obesity Analysis
- visceral_fat_level: from "Visceral Fat Level" (integer, not ECW/TBW)
- inbody_score: from "InBody Score" if shown, else null
- measured_at: test date/time from header (convert MM.DD.YYYY HH:MM to ISO-8601 if possible)

Return ONLY valid JSON:
{
  "measured_at": "ISO-8601 datetime or null",
  "weight_lb": number or null,
  "skeletal_muscle_mass_lb": number or null,
  "body_fat_mass_lb": number or null,
  "bmi": number or null,
  "visceral_fat_level": number or null,
  "inbody_score": number or null
}`;

export const EXTRACT_PROMPT_EXTENDED = `You are reading an InBody 570 result printout (US units, lb). Extract RAW mass values in lb — ignore percentage columns.

Water / lean:
- intracellular_water_lb: ICW or Intracellular Water (lb)
- extracellular_water_lb: ECW or Extracellular Water (lb)
- dry_lean_mass_lb: Dry Lean Mass (lb)
- ecw_tbw: ECW/TBW ratio as decimal (e.g. 0.374)

Segmental lean (Segmental Lean Analysis — lb per region, NOT %):
- segmental_lean_right_arm_lb
- segmental_lean_left_arm_lb
- segmental_lean_trunk_lb
- segmental_lean_right_leg_lb
- segmental_lean_left_leg_lb

Return ONLY valid JSON with those keys.`;

export const EXTRACT_PROMPT = EXTRACT_PROMPT_CORE;

export type ExternalExtractModel =
  | "gemini-2.5-flash"
  | "gemini-2.0-flash"
  | "gpt-4o"
  | "gpt-4o-mini";

const GEMINI_MODELS: Record<
  "gemini-2.5-flash" | "gemini-2.0-flash",
  string
> = {
  "gemini-2.5-flash": "gemini-2.5-flash",
  "gemini-2.0-flash": "gemini-2.0-flash",
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function extractGeminiText(payload: {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
  }>;
}): string {
  const parts = payload.candidates?.[0]?.content?.parts ?? [];
  return parts
    .map((part) => part.text?.trim() ?? "")
    .filter(Boolean)
    .join("\n")
    .trim();
}

function extractOpenAiText(payload: {
  choices?: Array<{ message?: { content?: string | null } }>;
}): string {
  return payload.choices?.[0]?.message?.content?.trim() ?? "";
}

async function runGeminiExtraction(
  apiKey: string,
  model: "gemini-2.5-flash" | "gemini-2.0-flash",
  bytes: Uint8Array,
  mimeType: string,
): Promise<string> {
  const geminiModel = GEMINI_MODELS[model];
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: EXTRACT_PROMPT }],
        },
        contents: [
          {
            role: "user",
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: bytesToBase64(bytes),
                },
              },
              { text: "Read this InBody scan and return only the JSON object." },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0,
        },
      }),
    },
  );

  const payload = (await response.json()) as {
    error?: { message?: string };
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  if (!response.ok) {
    throw new Error(payload.error?.message ?? `Gemini API error (${response.status})`);
  }

  const text = extractGeminiText(payload);
  if (!text) {
    throw new Error("Gemini returned no content");
  }
  return text;
}

async function runOpenAiExtraction(
  apiKey: string,
  model: "gpt-4o" | "gpt-4o-mini",
  bytes: Uint8Array,
  mimeType: string,
): Promise<string> {
  const dataUri = `data:${mimeType};base64,${bytesToBase64(bytes)}`;
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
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
      max_tokens: 1024,
      temperature: 0,
    }),
  });

  const payload = (await response.json()) as {
    error?: { message?: string };
    choices?: Array<{ message?: { content?: string | null } }>;
  };

  if (!response.ok) {
    throw new Error(payload.error?.message ?? `OpenAI API error (${response.status})`);
  }

  const text = extractOpenAiText(payload);
  if (!text) {
    throw new Error("OpenAI returned no content");
  }
  return text;
}

export function isExternalExtractModel(
  model: string,
): model is ExternalExtractModel {
  return (
    model === "gemini-2.5-flash" ||
    model === "gemini-2.0-flash" ||
    model === "gpt-4o" ||
    model === "gpt-4o-mini"
  );
}

export async function runExternalExtraction(
  model: ExternalExtractModel,
  bytes: Uint8Array,
  mimeType: string,
  keys: { geminiApiKey?: string; openaiApiKey?: string },
): Promise<string> {
  if (model === "gemini-2.5-flash" || model === "gemini-2.0-flash") {
    if (!keys.geminiApiKey) {
      throw new Error("GEMINI_API_KEY is not configured");
    }
    return runGeminiExtraction(keys.geminiApiKey, model, bytes, mimeType);
  }

  if (!keys.openaiApiKey) {
    throw new Error("OPENAI_API_KEY is not configured");
  }
  return runOpenAiExtraction(keys.openaiApiKey, model, bytes, mimeType);
}
