import { type AgentMessage, type ChatStreamEvent, type Platform, type TauAbortSignal, type ThinkingLevel } from "@yophon/tau-kernel";
import type { ProviderRequest, ProviderTransport } from "./provider-events.js";
export interface OpenAICompatConfig {
    /** Base URL up to and including the version segment, e.g. "https://api.openai.com/v1". */
    baseUrl: string;
    /** BYOK API key, sent as a Bearer token. Omit for keyless local endpoints. */
    apiKey?: string;
    model: string;
    /** Model context window in tokens; enables automatic compaction (tau has no model database). */
    contextWindow?: number;
    /**
     * The model's output limit, when the host knows it (models.json `maxTokens`, a protocol's
     * default): summary requests use it, as pi uses model.maxTokens (pi 1.4). Not sent on turns.
     */
    maxOutputTokens?: number;
    /** Provider label recorded on assistant messages (pi's `provider` field). Defaults to "openai-compat". */
    provider?: string;
    /**
     * API label recorded on assistant messages (pi's `api` field). Defaults to
     * "openai-completions"; hosts assembling a non-OpenAI transport (P16) set it
     * so mid-stream partial messages carry the right lineage.
     */
    api?: string;
    /** Extra request headers, merged after the defaults. */
    headers?: Record<string, string>;
    /** Extra top-level body fields (temperature, provider-specific knobs, …). */
    extraBody?: Record<string, unknown>;
    /**
     * Send later system messages in place (pi supportsMidConvoSystemMessages).
     * Default false: the replayed prompt and tools are folded into the leading
     * system message, so the wire format matches a plain system prompt.
     */
    midConversationSystemMessages?: boolean;
    /** Set false for providers that reject stream_options. Defaults to true. */
    includeUsage?: boolean;
    /**
     * Send `reasoning_content: ""` on replayed assistant turns that carry no
     * reasoning. DeepSeek thinking models reject a multi-turn tool conversation
     * whose assistant messages lack the field (HTTP 400). Default: on when
     * `baseUrl` points at deepseek.com (pi v0.80.3 behavior), off elsewhere.
     */
    replayEmptyReasoning?: boolean;
    /**
     * Max silence (ms) tolerated waiting for response headers or the next stream
     * chunk before failing with a timeout — the defense against servers that hang
     * without erroring. Default 120000; 0 disables. Requires Platform.sleep
     * (absent on bare engines → no stall protection, silently).
     */
    stallTimeoutMs?: number;
    /**
     * Whether the endpoint ends every stream with a finish_reason (pi
     * compat.supportsFinishReason). Default true: a stream that ends without one
     * is an error ("Stream ended without finish_reason", retried), and
     * content_filter or unknown reasons are errors too (P21 ruling 8). false
     * infers stop/toolUse for endpoints that omit it.
     */
    supportsFinishReason?: boolean;
    /**
     * Body field for the output cap of requests that set one (summaries) — pi
     * compat.maxTokensField. Default "max_tokens" (deviation: pi defaults to
     * max_completion_tokens and sniffs URLs, which tau does not, P16). OpenAI's
     * reasoning models need "max_completion_tokens".
     */
    maxTokensField?: "max_tokens" | "max_completion_tokens";
    /**
     * What the model accepts (pi Model.input, declared by the host — tau has no
     * model registry). Without "image", image blocks are replaced by pi's
     * placeholder text instead of being sent. Absent = images are sent.
     */
    input?: ("text" | "image")[];
}
/** The `api` field recorded on assistant messages, as in pi. */
export declare const OPENAI_COMPLETIONS_API = "openai-completions";
/**
 * Stream a chat completion from any OpenAI-compatible endpoint. Yields text and
 * reasoning deltas as they arrive, complete tool calls once assembled, and a
 * final `response_end` carrying the full assistant message (pi shape: ordered
 * content blocks, Usage, StopReason).
 */
export declare function streamChatCompletion(platform: Platform, config: OpenAICompatConfig, messages: readonly AgentMessage[], options?: {
    signal?: TauAbortSignal;
    maxTokens?: number;
    headers?: Record<string, string | null>;
    thinkingLevel?: ThinkingLevel;
    /** Model of this request; defaults to config.model (P23d, Agent.setModel). */
    model?: string;
} & Pick<ProviderRequest, "onPayload" | "onResponse" | "onStreamEvent">): AsyncGenerator<ChatStreamEvent>;
/**
 * The OpenAI-compatible transport (P70: `(config, platform)` like the other protocols). Labels: the
 * config's provider (default "openai-compat") and api (default "openai-completions").
 */
export declare function createOpenAICompatTransport(config: OpenAICompatConfig, platform: Platform): ProviderTransport;
