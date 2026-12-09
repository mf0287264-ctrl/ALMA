export type AiProvider = "gemini" | "openrouter" | "groq";

export const DEFAULT_AI_PROVIDER: AiProvider = "gemini";

export const AUTO_MODEL_VALUE = "__auto__";

export const AI_PROVIDER_STORAGE_KEY = "alma_teacher_ai_provider_settings";

export const AI_PROVIDER_OPTIONS: ReadonlyArray<{
  value: AiProvider;
  label: string;
}> = [
  { value: "gemini", label: "Google AI Studio (Gemini)" },
  { value: "openrouter", label: "OpenRouter" },
  { value: "groq", label: "Groq" },
];

export const AI_PROVIDER_MODELS: Record<AiProvider, readonly string[]> = {
  gemini: [
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-3.5-flash-lite",
  ],
  openrouter: [
    "google/gemma-4-31b-it:free",
    "google/gemma-4-26b-a4b-it:free",
    "nvidia/nemotron-3.5-lightning:free",
    "meta/muse-ember-1.1:free",
  ],
  groq: [
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-20b",
  ],
};

export const AI_PROVIDER_DEFAULTS: Record<AiProvider, string> = {
  gemini: "gemini-2.5-flash-lite",
  openrouter: "google/gemma-4-31b-it:free",
  groq: "openai/gpt-oss-120b",
};

export function isAiProvider(value: unknown): value is AiProvider {
  return value === "gemini" || value === "openrouter" || value === "groq";
}

export function normalizeAiProvider(value: unknown): AiProvider {
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if (isAiProvider(trimmed)) return trimmed;
  }
  return DEFAULT_AI_PROVIDER;
}

export function getModelsForProvider(provider: AiProvider): readonly string[] {
  return AI_PROVIDER_MODELS[provider];
}

export function getDefaultModelForProvider(provider: AiProvider): string {
  return AI_PROVIDER_DEFAULTS[provider];
}

export function isValidModelForProvider(
  provider: AiProvider,
  model: unknown,
): model is string {
  return (
    typeof model === "string" && AI_PROVIDER_MODELS[provider].includes(model)
  );
}

/**
 * Resolve a model selection for a provider, preserving AUTO_MODEL_VALUE
 * and migrating stale or mismatched model IDs to the provider's default.
 */
export function resolveModelForProvider(
  provider: AiProvider,
  model: unknown,
): string {
  if (model === AUTO_MODEL_VALUE) return AUTO_MODEL_VALUE;
  if (typeof model === "string") {
    const trimmed = model.trim();
    if (trimmed === AUTO_MODEL_VALUE) return AUTO_MODEL_VALUE;
    if (isValidModelForProvider(provider, trimmed)) return trimmed;
  }
  return AI_PROVIDER_DEFAULTS[provider];
}

/**
 * Build a validated { provider, model } request payload.
 * Sends model: null when Auto (Backend Default) is chosen, and guarantees
 * a bare Gemini model ID is never sent for OpenRouter or Groq.
 */
export function buildAiProviderPayload(
  provider: unknown,
  model?: unknown,
): { provider: AiProvider; model: string | null } {
  const safeProvider = normalizeAiProvider(provider);
  if (model === null) {
    return { provider: safeProvider, model: null };
  }
  if (typeof model === "string") {
    const trimmed = model.trim();
    if (trimmed === "" || trimmed === AUTO_MODEL_VALUE) {
      return { provider: safeProvider, model: null };
    }
    if (isValidModelForProvider(safeProvider, trimmed)) {
      return { provider: safeProvider, model: trimmed };
    }
  }
  return {
    provider: safeProvider,
    model: AI_PROVIDER_DEFAULTS[safeProvider],
  };
}

export function saveAiSettings(provider: AiProvider, model: string): void {
  if (typeof window === "undefined") return;
  try {
    const safeProvider = normalizeAiProvider(provider);
    const safeModel = resolveModelForProvider(safeProvider, model);
    window.localStorage.setItem(
      AI_PROVIDER_STORAGE_KEY,
      JSON.stringify({ provider: safeProvider, model: safeModel }),
    );
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function loadSavedAiSettings(): {
  provider: AiProvider;
  model: string;
} {
  const fallback = {
    provider: DEFAULT_AI_PROVIDER,
    model: AI_PROVIDER_DEFAULTS[DEFAULT_AI_PROVIDER],
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(AI_PROVIDER_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as {
      provider?: unknown;
      model?: unknown;
    } | null;
    const provider = normalizeAiProvider(parsed?.provider);
    const model = resolveModelForProvider(provider, parsed?.model);
    if (parsed?.provider !== provider || parsed?.model !== model) {
      saveAiSettings(provider, model);
    }
    return { provider, model };
  } catch {
    return fallback;
  }
}

export function getActiveAiPayload(): {
  provider: AiProvider;
  model: string | null;
} {
  const { provider, model } = loadSavedAiSettings();
  return buildAiProviderPayload(provider, model);
}
