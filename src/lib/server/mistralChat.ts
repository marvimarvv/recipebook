// Server-only: talks to Mistral with the API key. Import it only from route
// handlers. The key has no NEXT_PUBLIC_ prefix, so it can never end up in the
// browser bundle.

import { NextResponse } from "next/server";

export const MISTRAL_API_URL = "https://api.mistral.ai/v1/chat/completions";
export const MISTRAL_MODELS_URL = "https://api.mistral.ai/v1/models";

// Pinned, so a new model behind "mistral-small-latest" can't silently change
// the Week plans. See docs/adr/0001-week-menu-then-parallel-day-plans.md.
export const DEFAULT_MODEL = "mistral-small-2603";

// Netlify ends a synchronous function after 60 s; abort before that so the
// client gets a clean, retryable error instead of a gateway timeout.
const DEFAULT_TIMEOUT_MS = 55_000;

const PRICE_PER_INPUT_TOKEN = 0.15 / 1e6;
const PRICE_PER_OUTPUT_TOKEN = 0.6 / 1e6;

export function mistralApiKey(): string {
  return process.env.MISTRAL_API_KEY ?? "";
}

export interface MistralJsonRequest {
  /** Names the call in logs, e.g. "Week menu" or "Wednesday". */
  label: string;
  schemaName: string;
  schema: object;
  system: string;
  prompt: string;
  /** Small 4 accepts only "none" or "high". */
  reasoning: boolean;
  maxTokens: number;
}

export type MistralJsonResult =
  | { ok: true; value: unknown }
  | {
      ok: false;
      error: string;
      status: number;
      retryable: boolean;
      retryAfter?: string | null;
    };

/** The JSON error the browser's retry logic reads: { error, retryable }. */
export function errorResponse(
  result: Extract<MistralJsonResult, { ok: false }>,
) {
  const { error, status, retryable, retryAfter } = result;
  return NextResponse.json(
    { error, retryable },
    { status, headers: retryAfter ? { "Retry-After": retryAfter } : undefined },
  );
}

type ContentChunk = { type?: string; text?: string };

/**
 * The answer text of a completion. With reasoning on, content is a list of
 * chunks (thinking, then text); without, it is a plain string.
 */
export function completionText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return (content as ContentChunk[])
    .filter((chunk) => chunk.type === "text" && typeof chunk.text === "string")
    .map((chunk) => chunk.text)
    .join("");
}

export async function requestMistralJson(
  request: MistralJsonRequest,
): Promise<MistralJsonResult> {
  const { label, maxTokens } = request;
  const model = process.env.MISTRAL_MODEL || DEFAULT_MODEL;
  const timeoutMs =
    Number(process.env.MISTRAL_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
  const startedAt = Date.now();

  let response: Response;
  try {
    response = await fetch(MISTRAL_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mistralApiKey()}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.prompt },
        ],
        // The API enforces the schema, so the output always has our shape.
        response_format: {
          type: "json_schema",
          json_schema: {
            name: request.schemaName,
            schema: request.schema,
            strict: true,
          },
        },
        reasoning_effort: request.reasoning ? "high" : "none",
        max_tokens: maxTokens,
        stream: false,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut =
      error instanceof DOMException && error.name === "TimeoutError";
    console.error(
      `Mistral request for ${label} ${timedOut ? "timed out" : "failed"}:`,
      error,
    );
    return {
      ok: false,
      error: timedOut ? "Mistral request timed out" : "Could not reach Mistral",
      status: 504,
      retryable: true,
    };
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    console.error(
      `Mistral returned HTTP ${response.status} for ${label}: ${errorText.slice(0, 500)}`,
    );
    if (response.status === 429) {
      return {
        ok: false,
        error: "Mistral rate limit reached",
        status: 429,
        retryable: true,
        retryAfter: response.headers.get("retry-after"),
      };
    }
    let message = "Mistral request failed";
    try {
      message = JSON.parse(errorText)?.message ?? message;
    } catch {
      // non-JSON error body (e.g. a Cloudflare 520 page)
    }
    // Auth / bad request errors won't fix themselves on retry.
    return {
      ok: false,
      error: message,
      status: 502,
      retryable: response.status >= 500,
    };
  }

  let data: {
    choices?: { message?: { content?: unknown }; finish_reason?: string }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  try {
    data = await response.json();
  } catch {
    return {
      ok: false,
      error: "Unreadable response from Mistral",
      status: 502,
      retryable: true,
    };
  }

  const { prompt_tokens = 0, completion_tokens = 0 } = data.usage ?? {};
  const cost =
    prompt_tokens * PRICE_PER_INPUT_TOKEN +
    completion_tokens * PRICE_PER_OUTPUT_TOKEN;
  console.info(
    `Mistral ${label}: ${Date.now() - startedAt} ms, ${prompt_tokens} in / ${completion_tokens} out tokens, ≈ $${cost.toFixed(4)}`,
  );

  const choice = data.choices?.[0];
  if (choice?.finish_reason === "length") {
    console.error(
      `Mistral output for ${label} hit max_tokens (${maxTokens}) and was truncated`,
    );
    return {
      ok: false,
      error: "AI response was truncated",
      status: 502,
      retryable: true,
    };
  }

  const text = completionText(choice?.message?.content).trim();
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (parseError) {
    console.error(
      `Failed to parse Mistral response for ${label}:`,
      parseError,
      text.slice(0, 300),
    );
    return {
      ok: false,
      error: "Invalid response format from AI",
      status: 502,
      retryable: true,
    };
  }
}
