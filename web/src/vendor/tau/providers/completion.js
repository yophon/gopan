// One request outside the conversation over any ChatTransport (P67: split out of compaction.ts; P74,
// D74: moved out of the kernel): the summaries @yophon/tau-ext-compaction asks for, and the CLI's
// session titles and /handoff. Ported from pi 1.2.0 (completeSummarization +
// getSummarizationFailure): retried on transient errors, then judged; a truncated or failed reply
// throws, as it must not become a session checkpoint.
import { emptyUsage, messageText, TauError, } from "@yophon/tau-kernel";
import { retryAssistantCall } from "./shared/retry.js";
/**
 * Error text when a summarization response must not be persisted, verbatim from
 * pi 1.2.0: a length stop holds partial text and must not become a session
 * checkpoint — with a reasoning model it may hold no text at all.
 */
export function getSummarizationFailure(response, label) {
    if (response.stopReason === "error") {
        return `${label} failed: ${response.errorMessage || "Unknown error"}`;
    }
    if (response.stopReason === "length") {
        return `${label} failed: generation hit the token cap and the summary is incomplete`;
    }
    return undefined;
}
/** One summarization request as an assistant message: a transport failure becomes stopReason error/aborted. */
async function requestSummary(transport, systemPrompt, promptText, maxTokens, signal) {
    const now = Date.now();
    try {
        const stream = transport({
            messages: [
                { role: "system", content: systemPrompt, timestamp: now },
                { role: "user", content: promptText, timestamp: now },
            ],
            maxTokens,
            signal,
        });
        for await (const event of stream) {
            if (event.type === "response_end")
                return event.message;
        }
        throw new TauError("stream_error", "Summarization returned no message");
    }
    catch (error) {
        const failure = error instanceof TauError ? error : new TauError("stream_error", String(error), error);
        return {
            role: "assistant",
            content: [],
            api: "unknown",
            provider: "unknown",
            model: "unknown",
            usage: emptyUsage(),
            stopReason: failure.code === "aborted" || signal?.aborted ? "aborted" : "error",
            errorMessage: error instanceof Error ? error.message : String(error),
            timestamp: now,
        };
    }
}
/**
 * One summarization call (pi completeSummarization + getSummarizationFailure):
 * retried on transient errors, then judged. A truncated or failed summary throws
 * TauError("compaction_failed"); an abort throws TauError("aborted").
 */
export async function completeText(transport, systemPrompt, promptText, maxTokens, signal, options) {
    const retry = options?.retry;
    const response = await retryAssistantCall(() => requestSummary(transport, systemPrompt, promptText, maxTokens, signal), retry?.settings, retry?.sleep, signal, retry?.callbacks);
    if (response.stopReason === "aborted")
        throw new TauError("aborted", "Summarization aborted");
    const failure = getSummarizationFailure(response, options?.label ?? "Summarization");
    if (failure)
        throw new TauError("compaction_failed", failure);
    return { text: messageText(response), usage: response.usage };
}
/**
 * A Complete over a bare transport (P67): each request goes to `transport` as it is — no
 * retry, no provider hooks, nothing recorded — or to the request's `route`. For a request over an
 * agent's channel (P73: `completeOver(agent.transport)`, the CLI's titles and /handoff) or a
 * summary policy used outside an agent (tests, tools). @yophon/tau-ext-compaction's summaries go
 * through the agent's request path instead (headers, provider callbacks, retries).
 */
export function completeOver(transport, signal) {
    return (request) => {
        const route = request.route;
        const target = route
            ? (inner) => route.transport({ ...inner, ...(route.model !== undefined ? { model: route.model } : {}) })
            : transport;
        return completeText(target, request.systemPrompt, request.prompt, request.maxTokens, signal, {
            label: request.label,
        });
    };
}
