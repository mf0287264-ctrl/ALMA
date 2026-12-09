import { httpError } from "../Security/input.js";

/** Return the configured FastAPI AI service base URL without a trailing slash. */
export function getAiBackendUrl() {
  return (process.env.AI_BACKEND_URL || "").trim().replace(/\/$/, "");
}

/** True when an external FastAPI AI service URL is configured. */
export function isAiBackendConfigured() {
  return Boolean(getAiBackendUrl());
}

const PROVIDER_DEFAULT_MODELS = {
  gemini: "gemini-2.5-flash-lite",
  groq: "openai/gpt-oss-120b",
  openrouter: "google/gemma-4-31b-it:free",
};

const DEPRECATED_MODELS = new Set([
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "google/gemini-2.5-flash",
]);

/** Resolve and validate a model ID for the requested AI provider while preserving explicit null. */
export function resolveFastApiModel(model, provider = "gemini") {
  const safeProvider =
    typeof provider === "string" && provider.trim()
      ? provider.trim().toLowerCase()
      : "gemini";
  if (model === null || model === undefined) return null;
  const value = typeof model === "string" ? model.trim() : "";
  if (!value) return null;
  if (DEPRECATED_MODELS.has(value)) {
    return PROVIDER_DEFAULT_MODELS[safeProvider] || null;
  }
  if (safeProvider !== "gemini" && /^gemini-/i.test(value)) {
    return PROVIDER_DEFAULT_MODELS[safeProvider] || null;
  }
  return value;
}

function buildAiUrl(path, query) {
  const base = getAiBackendUrl();
  if (!base) {
    throw httpError(503, "AI backend URL is not configured.");
  }
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${base}${normalizedPath}`);
  if (query && typeof query === "object") {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

function buildHeaders(authHeader, extraHeaders = {}) {
  const headers = new Headers(extraHeaders);
  if (authHeader && typeof authHeader === "string") {
    headers.set("Authorization", authHeader);
  }
  const apiKey = process.env.AI_API_KEY?.trim();
  if (apiKey) {
    headers.set("X-API-Key", apiKey);
  }
  return headers;
}

function extractFastApiError(payload, status) {
  if (!payload) return `AI service error (HTTP ${status}).`;
  if (typeof payload === "string") return payload;
  if (typeof payload.detail === "string") return payload.detail;
  if (Array.isArray(payload.detail)) {
    const messages = payload.detail
      .map((item) => item?.msg || JSON.stringify(item))
      .filter(Boolean);
    if (messages.length) return messages.join("; ");
  }
  if (typeof payload.error === "string") return payload.error;
  if (typeof payload.message === "string") return payload.message;
  return `AI service error (HTTP ${status}).`;
}

async function parseBodySafe(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Send a JSON request to the FastAPI AI backend. */
export async function aiJsonRequest(
  path,
  {
    method = "GET",
    body,
    query,
    authHeader,
    timeoutMs = 100000,
    fetchImpl = fetch,
  } = {},
) {
  const url = buildAiUrl(path, query);
  const headers = buildHeaders(authHeader, {
    Accept: "application/json",
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
  });

  const maxAttempts = fetchImpl === fetch ? 2 : 1;
  let response;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 2500));
        continue;
      }
      if (error?.name === "TimeoutError" || error?.name === "AbortError") {
        throw httpError(504, "The AI service timed out while processing the request.");
      }
      throw httpError(502, "Could not reach the AI service.");
    }
    if ([502, 503, 504].includes(response.status) && attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, 2500));
      continue;
    }
    break;
  }

  const parsed = await parseBodySafe(response);
  if (!response.ok) {
    throw httpError(response.status, extractFastApiError(parsed, response.status));
  }
  return parsed;
}

/** Forward a multipart file upload to the FastAPI AI backend. */
export async function aiMultipartRequest(
  path,
  {
    buffer,
    filename,
    mimeType = "application/octet-stream",
    fieldName = "file",
    authHeader,
    timeoutMs = 100000,
    fetchImpl = fetch,
  } = {},
) {
  const url = buildAiUrl(path);
  const headers = buildHeaders(authHeader, { Accept: "application/json" });
  const formData = new FormData();
  const blob = new Blob([buffer], { type: mimeType });
  formData.append(fieldName, blob, filename);

  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: formData,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw httpError(504, "The AI service timed out while analyzing the file.");
    }
    throw httpError(502, "Could not reach the AI service.");
  }

  const parsed = await parseBodySafe(response);
  if (!response.ok) {
    throw httpError(response.status, extractFastApiError(parsed, response.status));
  }
  return parsed;
}

/** Stream a cached MP3/audio file from the FastAPI AI backend. */
export async function aiAudioStreamRequest(
  filename,
  { rangeHeader, timeoutMs = 60000, fetchImpl = fetch } = {},
) {
  const url = buildAiUrl(`/api/v1/audio/${encodeURIComponent(filename)}`);
  const headers = buildHeaders(undefined, {
    ...(rangeHeader ? { Range: rangeHeader } : {}),
  });

  let response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw httpError(504, "Timed out streaming audio from the AI service.");
    }
    throw httpError(502, "Could not reach the AI audio service.");
  }

  if (!response.ok) {
    const parsed = await parseBodySafe(response);
    throw httpError(response.status, extractFastApiError(parsed, response.status));
  }

  const arrayBuffer = await response.arrayBuffer();
  return {
    status: response.status,
    contentType: response.headers.get("content-type") || "audio/mpeg",
    contentLength: response.headers.get("content-length"),
    acceptRanges: response.headers.get("accept-ranges") || "bytes",
    contentRange: response.headers.get("content-range"),
    buffer: Buffer.from(arrayBuffer),
  };
}
