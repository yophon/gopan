// What a protocol says about a failed request (P76, D76): the classification the kernel did until
// P76 (pi's tables in retry.ts, the fallback reasons), attached to the error a transport throws so an
// extension (@yophon/tau-ext-retry, @yophon/tau-ext-compaction) reads it from turn_end's `failure`.
// The Retry-After reading is pi's (packages/ai/src/api/openai-codex-responses.ts
// getRetryAfterDelayMs, v1.4.0); unlike pi, the protocol does not wait itself — it says how long.
import { HttpError, TauError } from "@yophon/tau-kernel";
import { fallbackReasonOf } from "../fallback.js";
import { isContextOverflowError, isRetryableAssistantError } from "./retry.js";
/** Attach a protocol's verdict to the error it throws (fields already attached are kept unless given). */
export function annotateFailure(error, info) {
    error.failureInfo = { ...error.failureInfo, ...info };
    return error;
}
/**
 * The verdict on a failed attempt: what the transport attached, the rest from the tables as the
 * kernel judged until P76 (the failed message's text for overflow and retryable, the error for the
 * reason).
 */
export function classifyFailure(failure, message) {
    const attached = failure instanceof TauError ? failure.failureInfo : undefined;
    // Without the failed message (a one-off call), the tables read the error's own text.
    const text = message ??
        {
            stopReason: "error",
            errorMessage: failure instanceof Error ? failure.message : String(failure),
        };
    const overflow = attached?.overflow ?? isContextOverflowError(text);
    const retryable = !overflow && (attached?.retryable ?? isRetryableAssistantError(text));
    const reason = attached?.reason ?? fallbackReasonOf(failure);
    return {
        overflow,
        retryable,
        ...(reason !== undefined ? { reason } : {}),
        ...(attached?.retryAfterMs !== undefined ? { retryAfterMs: attached.retryAfterMs } : {}),
    };
}
/** pi's Retry-After reading: retry-after-ms, else Retry-After as seconds or an HTTP date. */
export function retryAfterMs(headers) {
    if (!headers)
        return undefined;
    const millisHeader = headers.get("retry-after-ms");
    if (millisHeader !== null) {
        const millis = Number(millisHeader);
        if (Number.isFinite(millis))
            return Math.max(0, millis);
    }
    const retryAfter = headers.get("retry-after");
    if (!retryAfter)
        return undefined;
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds))
        return Math.max(0, seconds * 1000);
    const date = Date.parse(retryAfter);
    if (!Number.isNaN(date))
        return Math.max(0, date - Date.now());
    return undefined;
}
/** The HttpError a protocol throws for a non-OK response, with the server's Retry-After attached. */
export async function httpFailure(response) {
    const error = new HttpError(response.status, await response.text());
    const wait = retryAfterMs(response.headers);
    return wait !== undefined ? annotateFailure(error, { retryAfterMs: wait }) : error;
}
