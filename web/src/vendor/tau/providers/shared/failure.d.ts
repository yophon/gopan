import { type AssistantMessage, HttpError, type PlatformResponse, TauError } from "@yophon/tau-kernel";
import { type FallbackReason } from "../fallback.js";
/** A protocol's verdict on a failure. Every field optional: missing ones come from the tables. */
export interface FailureInfo {
    /** The request ran out of context: compaction's case, never retried or switched on. */
    overflow?: boolean;
    /** A transient failure worth repeating. */
    retryable?: boolean;
    /** Why it failed, for switching models (P54c's reasons). */
    reason?: FallbackReason;
    /** What the server asked to wait: retry-after-ms, else Retry-After (seconds or an HTTP date). */
    retryAfterMs?: number;
}
declare module "@yophon/tau-kernel" {
    interface TauError {
        /** A protocol's verdict (P76, @yophon/tau-providers annotateFailure); in memory only. */
        failureInfo?: FailureInfo;
    }
}
/** Attach a protocol's verdict to the error it throws (fields already attached are kept unless given). */
export declare function annotateFailure<E extends TauError>(error: E, info: FailureInfo): E;
/**
 * The verdict on a failed attempt: what the transport attached, the rest from the tables as the
 * kernel judged until P76 (the failed message's text for overflow and retryable, the error for the
 * reason).
 */
export declare function classifyFailure(failure: unknown, message?: AssistantMessage): FailureInfo & {
    overflow: boolean;
    retryable: boolean;
};
/** pi's Retry-After reading: retry-after-ms, else Retry-After as seconds or an HTTP date. */
export declare function retryAfterMs(headers: {
    get(name: string): string | null;
} | undefined): number | undefined;
/** The HttpError a protocol throws for a non-OK response, with the server's Retry-After attached. */
export declare function httpFailure(response: PlatformResponse): Promise<HttpError>;
