import { type AssistantMessage, type ChatTransport, type TauAbortSignal, type Usage } from "@yophon/tau-kernel";
import { type RetryCallbacks, type RetrySettings } from "./shared/retry.js";
/** One request outside the conversation (summaries). Nothing is recorded or added to the context. */
export interface CompleteRequest {
    systemPrompt: string;
    prompt: string;
    maxTokens: number;
    /** Error text prefix: "<label> failed: …" ("Summarization", "Turn prefix summarization", "Branch summarization"). */
    label: string;
    /** Another model (a summary model): its transport and id, without the agent's thinking level. Absent: the default route. */
    route?: {
        transport: ChatTransport;
        model?: string;
    };
}
/**
 * Runs one request and judges the reply. Throws TauError("aborted") on abort,
 * TauError("compaction_failed") on a failed or truncated reply.
 */
export type Complete = (request: CompleteRequest) => Promise<{
    text: string;
    usage: Usage;
}>;
/**
 * Retry policy for summarization calls (pi completeSummarization): the agent's
 * RetrySettings, the host sleep (absent = no retry, D15) and progress callbacks.
 */
export interface SummarizationRetry {
    settings: RetrySettings;
    sleep?: (ms: number, signal?: TauAbortSignal) => Promise<void>;
    callbacks?: RetryCallbacks;
}
/**
 * Error text when a summarization response must not be persisted, verbatim from
 * pi 1.2.0: a length stop holds partial text and must not become a session
 * checkpoint — with a reasoning model it may hold no text at all.
 */
export declare function getSummarizationFailure(response: AssistantMessage, label: string): string | undefined;
/**
 * One summarization call (pi completeSummarization + getSummarizationFailure):
 * retried on transient errors, then judged. A truncated or failed summary throws
 * TauError("compaction_failed"); an abort throws TauError("aborted").
 */
export declare function completeText(transport: ChatTransport, systemPrompt: string, promptText: string, maxTokens: number, signal?: TauAbortSignal, options?: {
    label?: string;
    retry?: SummarizationRetry;
}): Promise<{
    text: string;
    usage: Usage;
}>;
/**
 * A Complete over a bare transport (P67): each request goes to `transport` as it is — no
 * retry, no provider hooks, nothing recorded — or to the request's `route`. For a request over an
 * agent's channel (P73: `completeOver(agent.transport)`, the CLI's titles and /handoff) or a
 * summary policy used outside an agent (tests, tools). @yophon/tau-ext-compaction's summaries go
 * through the agent's request path instead (headers, provider callbacks, retries).
 */
export declare function completeOver(transport: ChatTransport, signal?: TauAbortSignal): Complete;
