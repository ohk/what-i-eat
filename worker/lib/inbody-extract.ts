import {
  EXTRACT_PROMPT,
  EXTRACT_PROMPT_CORE,
  EXTRACT_PROMPT_EXTENDED,
  isExternalExtractModel,
  runExternalExtraction,
  type ExternalExtractModel,
} from "./inbody-extract-external";
import {
  normalizeExtracted,
  parseJsonBlock,
  toKgPayload,
  type InBodyExtractedKg,
  type InBodyExtractedUS,
} from "./inbody-fields";
import { isHeicMimeType, resolveImageMimeType } from "./image-mime";

export {
  EXTRACT_PROMPT,
  type InBodyExtractedKg,
  type InBodyExtractedUS,
};

export type WorkersExtractModel = "kimi-k2.6" | "gemma-4" | "llama";
export type InBodyExtractModel = WorkersExtractModel | ExternalExtractModel;

export interface InBodyExtractKeys {
  geminiApiKey?: string;
  openaiApiKey?: string;
}

const LLAMA_VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";
const GEMMA_4_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const KIMI_K26_MODEL = "@cf/moonshotai/kimi-k2.6";
// Kimi K2.6 was deprecated on Workers AI on 2026-11-20.
const DEFAULT_EXTRACT_MODEL: InBodyExtractModel = "gemma-4";

const WORKERS_MODELS = new Set<WorkersExtractModel>([
  "kimi-k2.6",
  "gemma-4",
  "llama",
]);

function bytesToDataUri(bytes: Uint8Array, mimeType: string): string {
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function runLlamaVisionExtraction(
  ai: Ai,
  bytes: Uint8Array,
): Promise<string> {
  const input = {
    prompt: EXTRACT_PROMPT,
    image: Array.from(bytes),
    max_tokens: 1024,
  };

  await ai.run(LLAMA_VISION_MODEL, {
    prompt: "agree",
  });

  const response = (await ai.run(LLAMA_VISION_MODEL, input)) as {
    response?: string;
  };
  return response.response?.trim() ?? "";
}

async function runGemma4Extraction(
  ai: Ai,
  bytes: Uint8Array,
  mimeType: string,
): Promise<string> {
  const response = (await ai.run(GEMMA_4_MODEL, {
    messages: [
      { role: "system", content: EXTRACT_PROMPT },
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: {
              url: bytesToDataUri(bytes, mimeType),
              detail: "high",
            },
          },
          {
            type: "text",
            text: "Read this InBody scan and return only the JSON object.",
          },
        ],
      },
    ],
    response_format: { type: "json_object" },
    max_completion_tokens: 1536,
    chat_template_kwargs: { enable_thinking: false },
  })) as {
    choices?: Array<{
      message?: { content?: string | null; refusal?: string | null };
      finish_reason?: string;
    }>;
  };

  const message = response.choices?.[0]?.message;
  const text = message?.content?.trim() ?? "";
  if (text) return text;

  const refusal = message?.refusal?.trim();
  if (refusal) {
    throw new Error(`Gemma 4 refused: ${refusal}`);
  }

  const finishReason = response.choices?.[0]?.finish_reason;
  throw new Error(
    `Gemma 4 returned no content${finishReason ? ` (${finishReason})` : ""}`,
  );
}

async function runKimiK26Extraction(
  ai: Ai,
  bytes: Uint8Array,
  mimeType: string,
): Promise<string> {
  const dataUri = bytesToDataUri(bytes, mimeType);
  const userContent = [
    {
      type: "image_url" as const,
      image_url: { url: dataUri, detail: "high" as const },
    },
    {
      type: "text" as const,
      text: "Read this InBody scan and return only the JSON object.",
    },
  ];

  const [core, extended] = await Promise.all([
    ai.run(KIMI_K26_MODEL, {
      messages: [
        { role: "system", content: EXTRACT_PROMPT_CORE },
        { role: "user", content: userContent },
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: 1024,
      chat_template_kwargs: { thinking: false } as { enable_thinking?: boolean },
    }),
    ai.run(KIMI_K26_MODEL, {
      messages: [
        { role: "system", content: EXTRACT_PROMPT_EXTENDED },
        { role: "user", content: userContent },
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: 1024,
      chat_template_kwargs: { thinking: false } as { enable_thinking?: boolean },
    }),
  ]);

  const coreText =
    (core as { choices?: Array<{ message?: { content?: string | null } }> })
      .choices?.[0]?.message?.content?.trim() ?? "";
  const extendedText =
    (
      extended as { choices?: Array<{ message?: { content?: string | null } }> }
    ).choices?.[0]?.message?.content?.trim() ?? "";

  if (!coreText) {
    throw new Error("Kimi K2.6 returned no content for core metrics");
  }

  const coreJson = parseJsonBlock(coreText) ?? {};
  const extendedJson = extendedText ? (parseJsonBlock(extendedText) ?? {}) : {};
  return JSON.stringify({ ...extendedJson, ...coreJson });
}

async function runWorkersVisionExtraction(
  ai: Ai,
  bytes: Uint8Array,
  mimeType: string,
  model: WorkersExtractModel,
): Promise<string> {
  if (model === "kimi-k2.6") {
    return runKimiK26Extraction(ai, bytes, mimeType);
  }
  if (model === "gemma-4") {
    return runGemma4Extraction(ai, bytes, mimeType);
  }
  return runLlamaVisionExtraction(ai, bytes);
}

export function listAvailableExtractModels(
  keys: InBodyExtractKeys = {},
): InBodyExtractModel[] {
  const models: InBodyExtractModel[] = ["gemma-4", "llama"];
  if (keys.geminiApiKey) {
    models.push("gemini-2.5-flash", "gemini-2.0-flash");
  }
  if (keys.openaiApiKey) {
    models.push("gpt-4o", "gpt-4o-mini");
  }
  return models;
}

export function parseInBodyExtractModel(
  value: string | null | undefined,
  keys: InBodyExtractKeys = {},
): InBodyExtractModel {
  const available = new Set(listAvailableExtractModels(keys));
  if (value && available.has(value as InBodyExtractModel)) {
    return value as InBodyExtractModel;
  }
  return DEFAULT_EXTRACT_MODEL;
}

export async function extractInBodyFromImage(
  ai: Ai,
  file: File,
  model: InBodyExtractModel = DEFAULT_EXTRACT_MODEL,
  keys: InBodyExtractKeys = {},
): Promise<{ us: InBodyExtractedUS; kg: InBodyExtractedKg; raw: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = resolveImageMimeType(file);

  if (isHeicMimeType(mimeType)) {
    throw new Error(
      "HEIC images are not supported for AI extraction. Upload again — the app will convert HEIC to JPEG automatically.",
    );
  }

  const raw = isExternalExtractModel(model)
    ? await runExternalExtraction(model, bytes, mimeType, keys)
    : WORKERS_MODELS.has(model as WorkersExtractModel)
      ? await runWorkersVisionExtraction(
          ai,
          bytes,
          mimeType,
          model as WorkersExtractModel,
        )
      : await runWorkersVisionExtraction(ai, bytes, mimeType, DEFAULT_EXTRACT_MODEL as WorkersExtractModel);

  if (!raw) {
    throw new Error("Could not read the scan. Try a clearer photo.");
  }

  const parsed = parseJsonBlock(raw);
  if (!parsed) {
    throw new Error("Could not parse scan data. Enter values manually.");
  }

  const us = normalizeExtracted(parsed);
  return { us, kg: toKgPayload(us), raw };
}
