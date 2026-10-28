import { OpenRouterTransportError } from "./types.ts";

const MAX_SSE_FRAME_BYTES = 2 * 1024 * 1024;
const MAX_AGGREGATE_CONTENT_BYTES = 16 * 1024 * 1024;
const DONE_SENTINEL = "[DONE]";
const PROTOCOL_MESSAGE = "OpenRouter returned an invalid streaming response.";
type StreamFailureCode =
  | "SSE_NO_BODY" | "SSE_CONTENT_SHAPE" | "SSE_REFUSAL_SHAPE" | "SSE_CONTENT_LIMIT"
  | "SSE_DATA_AFTER_DONE" | "SSE_INVALID_JSON" | "SSE_ENVELOPE_SHAPE"
  | "SSE_ID_SHAPE" | "SSE_ID_CONFLICT" | "SSE_MODEL_SHAPE" | "SSE_MODEL_CONFLICT"
  | "SSE_USAGE_SHAPE" | "SSE_USAGE_CONFLICT" | "SSE_ERROR_SHAPE" | "SSE_UNEXPECTED_FRAME"
  | "SSE_CHOICE_SHAPE" | "SSE_CHOICE_INDEX" | "SSE_DELTA_SHAPE"
  | "SSE_FINISH_SHAPE" | "SSE_FINISH_CONFLICT" | "SSE_TEXT_AFTER_FINISH"
  | "SSE_FRAME_LIMIT" | "SSE_INVALID_UTF8" | "SSE_MISSING_DONE" | "SSE_MISSING_TERMINAL";

type StreamOptions = {
  wait: <T>(promise: Promise<T>) => Promise<T>;
  onBytes: (count: number) => Promise<void>;
  onFrame: (frame: Record<string, unknown>) => Promise<void>;
  onGenerationId: (generationId: string) => Promise<void>;
};

function protocolError(code: StreamFailureCode): OpenRouterTransportError {
  // Fixed local tokens survive existing cause sanitization without storing a frame.
  const cause = Object.assign(new Error("OpenRouter SSE validation failed."), {
    name: "OpenRouterStreamProtocolError", code,
  });
  return new OpenRouterTransportError("protocol", `${PROTOCOL_MESSAGE} (${code})`, { retryable: false, cause });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isObject(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Read and validate an OpenRouter Chat Completions SSE stream into a standard envelope. */
export async function readOpenRouterStream(
  response: Response,
  options: StreamOptions,
): Promise<Record<string, unknown>> {
  const body = response.body;
  if (!body) throw protocolError("SSE_NO_BODY");

  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const encoder = new TextEncoder();
  let line = "";
  let lineBytes = 0;
  let eventBytes = 0;
  let dataLines: string[] = [];
  let skipLf = false;
  let sawDone = false;
  let id: string | undefined;
  let model: string | undefined;
  let finishReason: string | null | undefined;
  let usage: Record<string, unknown> | undefined;
  let usageFingerprint: string | undefined;
  let providerError: unknown;
  let content = "";
  let refusal = "";
  let contentBytes = 0;
  let sawChoice = false;
  let hasTerminalFinish = false;

  const includeText = (part: unknown, target: "content" | "refusal"): void => {
    if (typeof part !== "string") throw protocolError(target === "content" ? "SSE_CONTENT_SHAPE" : "SSE_REFUSAL_SHAPE");
    contentBytes += utf8Length(part);
    if (contentBytes > MAX_AGGREGATE_CONTENT_BYTES) throw protocolError("SSE_CONTENT_LIMIT");
    if (target === "content") content += part;
    else refusal += part;
  };

  const acceptFrame = async (data: string): Promise<void> => {
    if (sawDone) throw protocolError("SSE_DATA_AFTER_DONE");
    if (data === DONE_SENTINEL) {
      sawDone = true;
      return;
    }

    let frame: unknown;
    try {
      frame = JSON.parse(data);
    } catch {
      throw protocolError("SSE_INVALID_JSON");
    }
    if (!isObject(frame)) throw protocolError("SSE_ENVELOPE_SHAPE");
    if (frame.id !== undefined) {
      if (typeof frame.id !== "string" || frame.id.length === 0) throw protocolError("SSE_ID_SHAPE");
      if (id !== undefined && frame.id !== id) throw protocolError("SSE_ID_CONFLICT");
      id = frame.id;
      await options.onGenerationId(id);
    }
    if (frame.model !== undefined) {
      if (typeof frame.model !== "string" || frame.model.length === 0) throw protocolError("SSE_MODEL_SHAPE");
      if (model !== undefined && frame.model !== model) throw protocolError("SSE_MODEL_CONFLICT");
      model = frame.model;
    }
    if (frame.usage !== undefined) {
      if (!isObject(frame.usage)) throw protocolError("SSE_USAGE_SHAPE");
      const fingerprint = canonicalJson(frame.usage);
      if (usageFingerprint !== undefined && usageFingerprint !== fingerprint) throw protocolError("SSE_USAGE_CONFLICT");
      usageFingerprint = fingerprint;
      usage = frame.usage;
    }
    if (frame.error !== undefined) {
      if (!isObject(frame.error)) throw protocolError("SSE_ERROR_SHAPE");
      providerError = frame.error;
    }

    if (frame.choices === undefined) {
      if (frame.error === undefined && frame.usage === undefined) throw protocolError("SSE_UNEXPECTED_FRAME");
      await options.onFrame(frame);
      return;
    }
    if (!Array.isArray(frame.choices)) throw protocolError("SSE_CHOICE_SHAPE");
    if (frame.choices.length > 1) throw protocolError("SSE_CHOICE_SHAPE");
    if (frame.choices.length === 0) {
      if (frame.usage === undefined && frame.error === undefined) throw protocolError("SSE_UNEXPECTED_FRAME");
      await options.onFrame(frame);
      return;
    }

    let frameHasText = false;
    const terminalBeforeFrame = hasTerminalFinish;
    for (const rawChoice of frame.choices) {
      if (!isObject(rawChoice)) throw protocolError("SSE_CHOICE_SHAPE");
      if (!Number.isInteger(rawChoice.index) || rawChoice.index !== 0) throw protocolError("SSE_CHOICE_INDEX");
      sawChoice = true;
      if (rawChoice.error !== undefined && rawChoice.error !== null) {
        if (!isObject(rawChoice.error)) throw protocolError("SSE_ERROR_SHAPE");
        providerError ??= rawChoice.error;
      }

      if (rawChoice.delta !== undefined) {
        if (!isObject(rawChoice.delta)) throw protocolError("SSE_DELTA_SHAPE");
        const delta = rawChoice.delta;
        if (delta.content !== undefined && delta.content !== null) {
          includeText(delta.content, "content");
          frameHasText ||= (delta.content as string).length > 0;
        }
        if (delta.refusal !== undefined && delta.refusal !== null) {
          includeText(delta.refusal, "refusal");
          frameHasText ||= (delta.refusal as string).length > 0;
        }
      }
      if (rawChoice.finish_reason !== undefined && rawChoice.finish_reason !== null) {
        if (typeof rawChoice.finish_reason !== "string" || rawChoice.finish_reason.length === 0) throw protocolError("SSE_FINISH_SHAPE");
        if (finishReason !== undefined && finishReason !== rawChoice.finish_reason) throw protocolError("SSE_FINISH_CONFLICT");
        finishReason = rawChoice.finish_reason;
        hasTerminalFinish = true;
      }
    }
    if (terminalBeforeFrame && frameHasText) throw protocolError("SSE_TEXT_AFTER_FINISH");
    await options.onFrame(frame);
  };

  const dispatchEvent = async (): Promise<void> => {
    const data = dataLines.length ? dataLines.join("\n") : undefined;
    dataLines = [];
    eventBytes = 0;
    if (data !== undefined) await acceptFrame(data);
  };

  const processLine = async (value: string, bytes: number): Promise<void> => {
    if (value.length === 0) {
      await dispatchEvent();
      return;
    }
    eventBytes += bytes + 1;
    if (eventBytes > MAX_SSE_FRAME_BYTES) throw protocolError("SSE_FRAME_LIMIT");
    if (value.startsWith(":")) return;

    const colon = value.indexOf(":");
    const field = colon === -1 ? value : value.slice(0, colon);
    let fieldValue = colon === -1 ? "" : value.slice(colon + 1);
    if (fieldValue.startsWith(" ")) fieldValue = fieldValue.slice(1);
    if (field === "data") dataLines.push(fieldValue);
  };

  const consumeText = async (text: string): Promise<void> => {
    for (const char of text) {
      if (skipLf) {
        skipLf = false;
        if (char === "\n") continue;
      }
      if (char === "\r" || char === "\n") {
        await processLine(line, lineBytes);
        line = "";
        lineBytes = 0;
        if (char === "\r") skipLf = true;
      } else {
        line += char;
        lineBytes += encoder.encode(char).byteLength;
        if (lineBytes + eventBytes > MAX_SSE_FRAME_BYTES) throw protocolError("SSE_FRAME_LIMIT");
      }
    }
  };

  try {
    while (!sawDone) {
      const result = await options.wait(reader.read());
      if (result.done) {
        let tail: string;
        try {
          tail = decoder.decode();
        } catch {
          throw protocolError("SSE_INVALID_UTF8");
        }
        await consumeText(tail);
        // EOF is not an event delimiter. Incomplete data, including a pending
        // DONE or error event, must not change output, identity or accounting.
        break;
      }

      await options.onBytes(result.value.byteLength);
      let decoded: string;
      try {
        decoded = decoder.decode(result.value, { stream: true });
      } catch {
        throw protocolError("SSE_INVALID_UTF8");
      }
      await consumeText(decoded);
    }

    if (finishReason === "error" && providerError === undefined) {
      providerError = { code: "server_error", message: "OpenRouter reported a provider error during streaming." };
    }
    // A complete provider-error event may end the stream without DONE or usage.
    // This exception carries failure evidence only; successful output stays strict.
    if (!sawDone && providerError === undefined) throw protocolError("SSE_MISSING_DONE");
    if (providerError === undefined && (!id || !model || !sawChoice || finishReason === undefined)) throw protocolError("SSE_MISSING_TERMINAL");

    const message: Record<string, unknown> = { role: "assistant", content };
    if (refusal.length > 0) message.refusal = refusal;
    const choice: Record<string, unknown> = { index: 0, message, finish_reason: finishReason ?? null };
    const envelope: Record<string, unknown> = {
      ...(id ? { id } : {}),
      ...(model ? { model } : {}),
      ...(sawChoice ? { choices: [choice] } : {}),
    };
    if (usage !== undefined) envelope.usage = usage;
    if (providerError !== undefined) envelope.error = providerError;
    return envelope;
  } catch (error) {
    // Preserve abort/deadline and callback failures from the caller's wait wrapper.
    // Parsing and decoding failures are converted at their source to fixed protocol errors.
    throw error;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}
