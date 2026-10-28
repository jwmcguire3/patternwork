import type { JsonObject } from "../../question-engine/types.ts";
import {
  OpenRouterTransportError,
  type OpenRouterGenerationRequest,
  type OpenRouterGenerationResult,
  type OpenRouterTransport,
  type OpenRouterUsage,
  type OpenRouterProgress,
  type OpenRouterProgressObserver,
  type OpenRouterGenerationReconciliation,
  type ProviderPrivacyIdentityContext,
  OPENROUTER_PROVIDER_POLICY,
} from "./types.ts";
import { buildOpenRouterWirePayload, OPENROUTER_DEFAULT_ENDPOINT } from "./wire.ts";
import { sanitizeProviderErrorDetail } from "./provider-error-details.ts";
import { consumePwrp71BudgetAuthorization } from "../reports/qualification/budget-authorization.ts";
import { assertProviderRequestPrivacy, mergeProviderPrivacyIdentityContexts } from "./privacy-boundary.ts";
import { readOpenRouterStream } from "./stream.ts";

export const OPENROUTER_DEFAULT_TIMEOUT_MS = 40 * 60 * 1_000;
const MAX_NODE_TIMEOUT_MS = 2_147_483_647;

/** Resolve one full-request deadline without overflowing Node's timer range. */
export function resolveOpenRouterTimeoutMs(
  timeoutMs?: number,
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const configured = env.OPENROUTER_TIMEOUT_MS?.trim();
  const value = timeoutMs !== undefined ? timeoutMs : configured ? Number(configured) : OPENROUTER_DEFAULT_TIMEOUT_MS;
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_NODE_TIMEOUT_MS) {
    throw new Error(`OPENROUTER_TIMEOUT_MS/timeoutMs must be a positive integer no greater than ${MAX_NODE_TIMEOUT_MS}.`);
  }
  return value;
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface OpenRouterClientOptions {
  readonly apiKey?: string;
  readonly endpoint?: string;
  readonly timeoutMs?: number;
  readonly fetch?: FetchLike;
  readonly appUrl?: string;
  readonly appTitle?: string;
  /** Local comparison values only; never serialized into a provider request or journal. */
  readonly privacyIdentityContext?: ProviderPrivacyIdentityContext;
  /** Persist bounded upstream error details for explicitly opted-in local diagnostics. */
  readonly captureProviderErrorDetail?: boolean;
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function retryAfterMs(response: Response): number | undefined {
  const raw = response.headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1_000;
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

function parseUsage(body: Record<string, unknown>, response: Response, requestedModel: string): OpenRouterUsage {
  const generationId = typeof body.id === "string" && body.id.length > 0 ? body.id : undefined;
  const usage = asObject(body.usage);
  const details = asObject(usage?.completion_tokens_details);
  const inputTokens = finiteNumber(usage?.prompt_tokens);
  const outputTokens = finiteNumber(usage?.completion_tokens);
  const totalTokens = finiteNumber(usage?.total_tokens);
  const reasoningTokens = finiteNumber(details?.reasoning_tokens) ?? 0;
  const cost = finiteNumber(usage?.cost);
  if (!generationId || inputTokens === undefined || outputTokens === undefined || totalTokens === undefined || cost === undefined) {
    throw new OpenRouterTransportError("protocol", "OpenRouter omitted required generation usage metadata.", { retryable: false });
  }
  const costMicros = Math.round(cost * 1_000_000);
  if (!Number.isSafeInteger(costMicros) || costMicros < 0) {
    throw new OpenRouterTransportError("protocol", "OpenRouter returned invalid usage cost metadata.", { retryable: false });
  }
  return {
    generationId,
    requestId: response.headers.get("x-request-id") ?? response.headers.get("x-openrouter-request-id") ?? undefined,
    inputTokens,
    outputTokens,
    reasoningTokens,
    totalTokens,
    costMicros,
    currency: "USD",
    model: typeof body.model === "string" ? body.model : requestedModel,
  };
}

function safeProviderField(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 96 || !/^[a-zA-Z0-9_.:/-]+$/.test(value)) return undefined;
  return value;
}

function diagnosticId(value: unknown, prefix: "generation" | "request"): string | undefined {
  const pattern = prefix === "generation" ? /^(?:gen|chatcmpl|cmpl)-[A-Za-z0-9_-]{1,180}$/u : /^req-[A-Za-z0-9_-]{1,180}$/u;
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}

function successfulEnvelopeProviderError(body: Record<string, unknown>, choice: Record<string, unknown> | undefined): {
  readonly code?: string;
  readonly type?: string;
  readonly providerName?: string;
  readonly upstreamCode?: string;
  readonly metadataKeys?: readonly string[];
  readonly hints?: readonly string[];
} | undefined {
  const error = asObject(body.error) ?? asObject(choice?.error);
  if (!error) return undefined;
  const metadata = asObject(error.metadata);
  const code = typeof error.code === "number" && Number.isFinite(error.code)
    ? String(error.code)
    : safeProviderField(error.code);
  const type = safeProviderField(error.type) ?? safeProviderField(metadata?.error_type);
  const providerName = safeProviderField(metadata?.provider_name);
  const upstreamCode = safeProviderField(metadata?.provider_code) ?? safeProviderField(metadata?.provider_error_code);
  const metadataKeys = (metadata ? Object.keys(metadata).map((key) => `error.${key}`) : [])
    .filter((key) => /^[a-zA-Z0-9_.-]{1,72}$/u.test(key))
    .slice(0, 16);
  // Derive fixed diagnostic labels only from allowlisted scalar fields and metadata keys.
  // Never persist an upstream message, raw metadata, prompt, completion, or reasoning text.
  const diagnosticText = JSON.stringify([type, providerName, upstreamCode, metadataKeys]).toLowerCase();
  const hints = PROVIDER_ERROR_HINTS
    .filter(([, pattern]) => pattern.test(diagnosticText))
    .map(([hint]) => hint);
  return {
    ...(code ? { code } : {}),
    ...(type ? { type } : {}),
    ...(providerName ? { providerName } : {}),
    ...(upstreamCode ? { upstreamCode } : {}),
    ...(metadataKeys.length ? { metadataKeys } : {}),
    ...(hints.length ? { hints } : {}),
  };
}

const PROVIDER_ERROR_HINTS = [
  ["reasoning", /reasoning|effort/],
  ["schema", /schema|response_format|structured output/],
  ["schema_required", /required.{0,32}(missing|must|include|array|every)|all fields.{0,32}required/],
  ["schema_closed_object", /additional.?properties/],
  ["schema_keyword", /unsupported.{0,32}(schema|keyword)|keyword.{0,32}not supported/],
  ["schema_root", /root.{0,32}(object|anyof)|root level/],
  ["schema_reference", /\$ref|reference.{0,32}(schema|definition)|definition.{0,32}reference/],
  ["schema_limits", /schema.{0,32}(too large|too many|limit|nesting)|(?:too large|too many).{0,32}schema/],
  ["privacy", /zdr|zero.data.retention|data_collection|privacy/],
  ["model", /model|endpoint|provider/],
  ["tokens", /token|context.length|maximum length/],
  ["account", /account|credit|balance|quota|billing/],
  ["auth", /unauthorized|authentication|api.key|permission/],
] as const;

async function responseError(response: Response, captureProviderErrorDetail: boolean): Promise<{ message: string; providerCode?: string; providerParam?: string; providerName?: string; providerUpstreamCode?: string; providerMetadataKeys?: readonly string[]; providerHints?: readonly string[]; providerErrorRaw?: string }> {
  try {
    const body = asObject(await response.json());
    const error = asObject(body?.error);
    const providerCode = typeof error?.code === "number" && Number.isFinite(error.code)
      ? String(error.code)
      : safeProviderField(error?.code);
    const providerParam = safeProviderField(error?.param);
    const metadata = asObject(error?.metadata);
    const providerName = safeProviderField(metadata?.provider_name);
    const providerUpstreamCode = safeProviderField(metadata?.provider_code) ?? safeProviderField(metadata?.provider_error_code);
    const providerErrorRaw = captureProviderErrorDetail ? sanitizeProviderErrorDetail(metadata?.raw) : undefined;
    const routerMetadata = asObject(body?.openrouter_metadata);
    const metadataKeys = [
      ...(metadata ? Object.keys(metadata).map((key) => `error.${key}`) : []),
      ...(routerMetadata ? Object.keys(routerMetadata).map((key) => `router.${key}`) : []),
    ];
    const providerMetadataKeys = metadataKeys.filter((key) => /^[a-zA-Z0-9_.-]{1,72}$/.test(key)).slice(0, 16);
    const diagnosticText = JSON.stringify([metadata, routerMetadata]).toLowerCase();
    const providerHints = PROVIDER_ERROR_HINTS
      .filter(([, pattern]) => pattern.test(diagnosticText))
      .map(([hint]) => hint);
    return {
      message: typeof error?.message === "string" ? error.message : `OpenRouter returned HTTP ${response.status}.`,
      ...(providerCode ? { providerCode } : {}),
      ...(providerParam ? { providerParam } : {}),
      ...(providerName ? { providerName } : {}),
      ...(providerUpstreamCode ? { providerUpstreamCode } : {}),
      ...(providerErrorRaw ? { providerErrorRaw } : {}),
      ...(providerMetadataKeys?.length ? { providerMetadataKeys } : {}),
      ...(providerHints.length ? { providerHints } : {}),
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    return { message: `OpenRouter returned HTTP ${response.status}.` };
  }
}

export class OpenRouterClient implements OpenRouterTransport {
  private readonly apiKey: string;
  readonly endpoint: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;
  private readonly appUrl?: string;
  private readonly appTitle?: string;
  private readonly privacyIdentityContext?: ProviderPrivacyIdentityContext;
  private readonly captureProviderErrorDetail: boolean;

  constructor(options: OpenRouterClientOptions = {}) {
    this.apiKey = options.apiKey ?? process.env.OPENROUTER_API_KEY ?? "";
    this.endpoint = options.endpoint ?? OPENROUTER_DEFAULT_ENDPOINT;
    this.timeoutMs = resolveOpenRouterTimeoutMs(options.timeoutMs);
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.appUrl = options.appUrl ?? process.env.OPENROUTER_APP_URL;
    this.appTitle = options.appTitle ?? process.env.OPENROUTER_APP_NAME;
    this.privacyIdentityContext = options.privacyIdentityContext;
    this.captureProviderErrorDetail = options.captureProviderErrorDetail ?? false;
  }

  private async reconcileGeneration(generationId: string): Promise<OpenRouterGenerationReconciliation> {
    // Lookup is diagnostic evidence only. It never settles an incomplete result or enables replay.
    if (this.endpoint !== OPENROUTER_DEFAULT_ENDPOINT) return { status: "unavailable", generationId };
    const lookupController = new AbortController();
    let lookupTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const deadline = new Promise<never>((_resolve, reject) => {
        lookupTimer = setTimeout(() => { lookupController.abort(); reject(new Error("lookup_timeout")); }, 10_000);
      });
      const response = await Promise.race([this.fetchImpl(`https://openrouter.ai/api/v1/generation?id=${encodeURIComponent(generationId)}`, {
        headers: { authorization: `Bearer ${this.apiKey}` }, signal: lookupController.signal,
      }), deadline]);
      if (!response.ok) { void response.body?.cancel().catch(() => {}); return { status: "unavailable", generationId, httpStatus: response.status }; }
      const body = asObject(await Promise.race([response.json(), deadline]));
      const data = asObject(body?.data);
      if (!data || data.id !== generationId) return { status: "lookup_failed", generationId, httpStatus: response.status };
      const cost = finiteNumber(data.total_cost) ?? finiteNumber(data.usage);
      return {
        status: "reported", generationId, httpStatus: response.status,
        ...(safeProviderField(data.model) ? { model: safeProviderField(data.model) } : {}),
        ...(typeof data.cancelled === "boolean" ? { cancelled: data.cancelled } : {}),
        ...(finiteNumber(data.generation_time) !== undefined ? { generationTimeMs: finiteNumber(data.generation_time) } : {}),
        ...(finiteNumber(data.native_tokens_prompt) !== undefined ? { inputTokens: finiteNumber(data.native_tokens_prompt) } : {}),
        ...(finiteNumber(data.native_tokens_completion) !== undefined ? { outputTokens: finiteNumber(data.native_tokens_completion) } : {}),
        ...(finiteNumber(data.native_tokens_reasoning) !== undefined ? { reasoningTokens: finiteNumber(data.native_tokens_reasoning) } : {}),
        ...(cost === undefined ? {} : { costUsd: cost }),
      };
    } catch { return { status: "lookup_failed", generationId }; }
    finally { clearTimeout(lookupTimer); lookupController.abort(); }
  }

  async generate(request: OpenRouterGenerationRequest, localIdentityContext?: ProviderPrivacyIdentityContext, onProgress?: OpenRouterProgressObserver): Promise<OpenRouterGenerationResult> {
    const identityContext = mergeProviderPrivacyIdentityContexts(this.privacyIdentityContext, localIdentityContext);
    const wirePayload = buildOpenRouterWirePayload(request);
    const finalRequest: OpenRouterGenerationRequest = {
      ...request,
      providerPolicy: request.providerPolicy ?? OPENROUTER_PROVIDER_POLICY,
    };
    try {
      assertProviderRequestPrivacy(finalRequest, {
        identityContext,
        outboundStrings: [this.endpoint, this.appUrl, this.appTitle, JSON.stringify(wirePayload)].filter((value): value is string => Boolean(value)),
      });
    } catch {
      throw new OpenRouterTransportError("client_error", "OpenRouter request was rejected by the local privacy boundary.", { retryable: false });
    }
    if (request.schemaName.includes("_pwrp71_") && !consumePwrp71BudgetAuthorization(request)) {
      throw new OpenRouterTransportError("client_error", "PWRP 7.1 OpenRouter dispatch requires a durable budget-prepared request with usage and price controls.", { retryable: false });
    }
    if (!this.apiKey) {
      throw new OpenRouterTransportError("client_error", "OPENROUTER_API_KEY is not configured; live qualification and generation are disabled.", { retryable: false });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const startedMs = Date.now();
    let progress: OpenRouterProgress = { phase: "connecting", protocol: request.stream ? "sse" : "json", elapsedMs: 0,
      timeoutMs: this.timeoutMs, bytesReceived: 0, framesReceived: 0, contentCharacters: 0, reasoningCharacters: 0 };
    let lastEmittedMs = -Infinity;
    const emit = async (force = false) => {
      progress = { ...progress, elapsedMs: Date.now() - startedMs };
      if (force || progress.elapsedMs - lastEmittedMs >= 5_000) {
        await onProgress?.(structuredClone(progress));
        lastEmittedMs = progress.elapsedMs;
      }
    };
    const wait = async <T>(promise: Promise<T>): Promise<T> => {
      let aborted: (() => void) | undefined;
      let heartbeat: ReturnType<typeof setTimeout> | undefined;
      const abort = new Promise<never>((_resolve, reject) => {
        aborted = () => reject(controller.signal.reason);
        controller.signal.addEventListener("abort", aborted, { once: true });
        if (controller.signal.aborted) aborted();
      });
      const pending = promise.then(value => ({ kind: "value" as const, value }));
      try {
        for (;;) {
          const pulse = new Promise<{ kind: "pulse" }>(resolve => { heartbeat = setTimeout(() => resolve({ kind: "pulse" }), 15_000); });
          const result = await Promise.race([pending, abort, pulse]);
          clearTimeout(heartbeat);
          if (result.kind === "value") return result.value;
          await emit(true);
        }
      } finally {
        clearTimeout(heartbeat);
        if (aborted) controller.signal.removeEventListener("abort", aborted);
      }
    };
    const onBytes = async (count: number) => {
      const elapsed = Date.now() - startedMs;
      progress = { ...progress, bytesReceived: progress.bytesReceived + count,
        firstByteElapsedMs: progress.firstByteElapsedMs ?? elapsed, lastByteElapsedMs: elapsed };
      await emit();
    };
    const onFrame = async (frame: Record<string, unknown>) => {
      const choice = Array.isArray(frame.choices) ? asObject(frame.choices[0]) : undefined;
      const delta = asObject(choice?.delta);
      const content = typeof delta?.content === "string" ? delta.content.length : 0;
      const details = Array.isArray(delta?.reasoning_details) ? delta.reasoning_details : [];
      const reasoning = typeof delta?.reasoning === "string" ? delta.reasoning.length
        : typeof delta?.reasoning_content === "string" ? delta.reasoning_content.length
        : details.reduce((sum: number, row: unknown) => { const d = asObject(row); return sum + (typeof d?.text === "string" ? d.text.length : 0) + (typeof d?.summary === "string" ? d.summary.length : 0); }, 0);
      const frameId = diagnosticId(frame.id, "generation");
      if (frameId && progress.generationId && frameId !== progress.generationId) {
        throw new OpenRouterTransportError("protocol", "OpenRouter returned conflicting generation identifiers.", { retryable: false });
      }
      const generationId = frameId ?? progress.generationId;
      const firstContent = content > 0 && progress.firstContentElapsedMs === undefined;
      const firstReasoning = reasoning > 0 && progress.firstReasoningElapsedMs === undefined;
      const newId = generationId !== progress.generationId;
      progress = { ...progress, framesReceived: progress.framesReceived + 1, generationId,
        contentCharacters: progress.contentCharacters + content, reasoningCharacters: progress.reasoningCharacters + reasoning,
        ...(firstContent ? { firstContentElapsedMs: Date.now() - startedMs } : {}),
        ...(firstReasoning ? { firstReasoningElapsedMs: Date.now() - startedMs } : {}),
        ...(safeProviderField(choice?.finish_reason) ? { finishReason: safeProviderField(choice?.finish_reason) } : {}),
      };
      await emit(newId || firstContent || firstReasoning);
    };
    const onGenerationId = async (rawId: string) => {
      const generationId = diagnosticId(rawId, "generation");
      if (!generationId) return;
      if (progress.generationId && generationId !== progress.generationId) {
        throw new OpenRouterTransportError("protocol", "OpenRouter returned conflicting generation identifiers.", { retryable: false });
      }
      if (generationId !== progress.generationId) {
        progress = { ...progress, generationId };
        await emit(true);
      }
    };
    try {
      await emit(true);
      let response: Response;
      try {
        response = await wait(this.fetchImpl(this.endpoint, {
          method: "POST",
          signal: controller.signal,
          headers: {
            authorization: `Bearer ${this.apiKey}`,
            "content-type": "application/json",
            "x-openrouter-metadata": "enabled",
            "x-request-id": request.idempotencyKey,
            ...(this.appUrl ? { "http-referer": this.appUrl } : {}),
            ...(this.appTitle ? { "x-title": this.appTitle } : {}),
          },
          body: JSON.stringify(wirePayload),
        }));
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") throw error;
        throw new OpenRouterTransportError("network", "OpenRouter request failed before a response was received.", { retryable: true, cause: error });
      }
      controller.signal.throwIfAborted();
      progress = { ...progress, phase: "reading", headersElapsedMs: Date.now() - startedMs, httpStatus: response.status,
        generationId: diagnosticId(response.headers.get("x-generation-id"), "generation"),
        requestId: diagnosticId(response.headers.get("x-request-id") ?? response.headers.get("x-openrouter-request-id"), "request"),
        protocol: response.headers.get("content-type")?.includes("text/event-stream") ? "sse" : "json" };
      await emit(true);

      const readJson = async (): Promise<Record<string, unknown>> => {
        if (!response.body) throw new OpenRouterTransportError("protocol", "OpenRouter returned no response body.", { retryable: false });
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8", { fatal: true });
        let text = "";
        try {
          for (;;) {
            const chunk = await wait(reader.read());
            if (chunk.done) break;
            await onBytes(chunk.value.byteLength);
            text += decoder.decode(chunk.value, { stream: true });
            if (text.length > 16 * 1024 * 1024) throw new Error("response_limit");
          }
          text += decoder.decode();
          return asObject(JSON.parse(text)) ?? {};
        } finally { void reader.cancel().catch(() => {}); reader.releaseLock(); }
      };

      if (!response.ok) {
        let body: Record<string, unknown> = {};
        try { body = await readJson(); }
        catch (error) { if (controller.signal.aborted) throw error; }
        const providerError = await responseError(new Response(JSON.stringify(body), { status: response.status }), this.captureProviderErrorDetail);
        controller.signal.throwIfAborted();
        const errorDetails = {
          statusCode: response.status,
          ...(providerError.providerCode ? { providerCode: providerError.providerCode } : {}),
          ...(providerError.providerParam ? { providerParam: providerError.providerParam } : {}),
          ...(providerError.providerName ? { providerName: providerError.providerName } : {}),
          ...(providerError.providerUpstreamCode ? { providerUpstreamCode: providerError.providerUpstreamCode } : {}),
          ...(providerError.providerErrorRaw ? { providerErrorRaw: providerError.providerErrorRaw } : {}),
          ...(providerError.providerMetadataKeys ? { providerMetadataKeys: providerError.providerMetadataKeys } : {}),
          ...(providerError.providerHints ? { providerHints: providerError.providerHints } : {}),
        };
        if (response.status === 429) {
          throw new OpenRouterTransportError("rate_limited", providerError.message, { ...errorDetails, retryable: true, retryAfterMs: retryAfterMs(response) });
        }
        if (response.status >= 500) {
          throw new OpenRouterTransportError("server_error", providerError.message, { ...errorDetails, retryable: true, retryAfterMs: retryAfterMs(response) });
        }
        throw new OpenRouterTransportError("client_error", providerError.message, { ...errorDetails, retryable: false });
      }

      let body: Record<string, unknown>;
      try {
        body = progress.protocol === "sse" ? await readOpenRouterStream(response, { wait, onBytes, onFrame, onGenerationId }) : await readJson();
      } catch (error) {
        if (error instanceof OpenRouterTransportError) throw error;
        if (error instanceof Error && error.name === "AbortError") throw error;
        throw new OpenRouterTransportError("protocol", "OpenRouter returned a non-JSON response envelope.", { retryable: false, cause: error });
      }
      controller.signal.throwIfAborted();
      const bodyGenerationId = diagnosticId(body.id, "generation");
      if (bodyGenerationId && progress.generationId && bodyGenerationId !== progress.generationId) {
        throw new OpenRouterTransportError("protocol", "OpenRouter returned conflicting generation identifiers.", { retryable: false });
      }
      progress = { ...progress, generationId: diagnosticId(body.id, "generation") ?? progress.generationId };
      const choice = Array.isArray(body.choices) ? asObject(body.choices[0]) : undefined;
      const message = asObject(choice?.message);
      const refusal = message?.refusal;
      const finishReason = choice?.finish_reason;
      const finishMetadata = typeof finishReason === "string" ? { finishReason } : {};
      const providerDiagnostic = successfulEnvelopeProviderError(body, choice);
      let usage: OpenRouterUsage;
      try {
        usage = parseUsage(body, response, request.model);
      } catch (error) {
        if (!providerDiagnostic) throw error;
        // Preserve failure evidence, not a completed result, when usage is absent.
        const cause = Object.assign(new Error("Provider error lacks complete usage metadata.", { cause: error }), {
          code: "PROVIDER_ERROR_USAGE_MISSING",
        });
        const code = Number(providerDiagnostic.code);
        const kind = code === 429 ? "rate_limited" : code >= 400 && code < 500 ? "client_error" : "server_error";
        throw new OpenRouterTransportError(kind, "OpenRouter reported a provider error without complete usage metadata.", {
          retryable: false, cause,
          providerCode: providerDiagnostic.code ?? providerDiagnostic.type,
          providerName: providerDiagnostic.providerName,
          providerUpstreamCode: providerDiagnostic.upstreamCode,
          providerMetadataKeys: providerDiagnostic.metadataKeys,
          providerHints: providerDiagnostic.hints,
        });
      }
      progress = { ...progress, phase: "completed", ...(typeof finishReason === "string" ? { finishReason: safeProviderField(finishReason) } : {}) };
      await emit(true);
      controller.signal.throwIfAborted();
      if (providerDiagnostic) {
        return {
          ok: false,
          kind: "provider_error",
          message: "OpenRouter returned provider error metadata in a successful HTTP response.",
          usage,
          ...finishMetadata,
          providerDiagnostic,
        };
      }
      if ((typeof refusal === "string" && refusal.length > 0) || finishReason === "content_filter") {
        return { ok: false, kind: "refusal", message: typeof refusal === "string" ? refusal : "The provider refused the generation.", usage, ...finishMetadata };
      }
      const content = message?.content;
      if (typeof content !== "string") {
        return { ok: false, kind: "invalid_json", message: "OpenRouter response contained no string JSON content.", usage, ...finishMetadata };
      }
      try {
        const output = JSON.parse(content) as unknown;
        if (!asObject(output)) return { ok: false, kind: "invalid_json", message: "Structured output was not a JSON object.", usage, rawContent: content, ...finishMetadata };
        return { ok: true, output: output as JsonObject, usage, ...finishMetadata };
      } catch {
        return { ok: false, kind: "invalid_json", message: "Structured output was invalid JSON.", usage, rawContent: content, ...finishMetadata };
      }
    } catch (error) {
      const timedOut = controller.signal.aborted || error instanceof Error && error.name === "AbortError";
      clearTimeout(timer);
      controller.abort();
      const failurePhase = progress.phase === "connecting" ? "connecting" : "reading";
      progress = { ...progress, phase: "failed", failurePhase };
      try { await emit(true); } catch { /* The attached snapshot still reaches markUnknown if a diagnostic sink failed. */ }
      if (progress.generationId) {
        progress = { ...progress, reconciliation: await this.reconcileGeneration(progress.generationId) };
        try { await emit(true); } catch { /* Never turn failed persistence into a completed provider result. */ }
      }
      if (timedOut) {
        throw new OpenRouterTransportError("timeout", `OpenRouter request exceeded ${this.timeoutMs} ms while ${failurePhase === "connecting" ? "waiting for response headers" : "reading the response body"}.`, { retryable: true, cause: error, progress });
      }
      if (error instanceof OpenRouterTransportError) throw new OpenRouterTransportError(error.kind, error.message, { ...error, progress, cause: error });
      throw new OpenRouterTransportError("protocol", "OpenRouter response could not be completed durably.", { retryable: false, cause: error, progress });
    } finally {
      clearTimeout(timer);
    }
  }
}
