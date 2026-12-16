import type { Extension, ExtensionContext } from "@yophon/tau-kernel";
import { type FallbackReason, type RetrySettings } from "@yophon/tau-providers";
import { type FallbackRoute, type FallbackSwitch } from "./routes.js";
declare module "@yophon/tau-kernel" {
    interface ExtensionEventMap {
        auto_retry_start: {
            event: AutoRetryStartEvent;
            result: undefined;
        };
        auto_retry_end: {
            event: AutoRetryEndEvent;
            result: undefined;
        };
    }
}
/** Fired when an automatic retry of a failed LLM request begins its backoff (pi shape; a kernel event until P76). */
export interface AutoRetryStartEvent {
    type: "auto_retry_start";
    attempt: number;
    maxAttempts: number;
    delayMs: number;
    errorMessage: string;
}
/** Fired when the retry cycle resolves: success after retries, cancellation, or exhaustion. */
export interface AutoRetryEndEvent {
    type: "auto_retry_end";
    success: boolean;
    attempt: number;
    finalError?: string;
}
/** The retry events for the host, field for field the AgentEvents the kernel emitted until P76. */
export type RetryEvent = AutoRetryStartEvent | AutoRetryEndEvent;
export interface RetryOptions {
    /** Backoff knobs (default DEFAULT_RETRY_SETTINGS); enabled false: no retries, fallback still applies. */
    retry?: Partial<RetrySettings>;
    /** The models after the agent's own, in order (P54c semantics). Omitted or empty: no switching. */
    fallback?: {
        routes: readonly FallbackRoute[];
        on?: readonly FallbackReason[];
        onSwitch?: (event: FallbackSwitch) => void;
    };
    /** The retry events, in order with the agent's own (called inside the loop). */
    onEvent?: (event: RetryEvent) => void;
}
/** Retries for one agent: register `extension` in its registry (last). */
export interface Retry {
    /** Defines auto_retry_start/auto_retry_end; prepare_request, message_end, turn_start, turn_end and agent_end handlers. */
    extension: Extension;
}
/**
 * Retries and model fallback for one agent. `options` may be a function, read each time it is used
 * (a host whose settings change between runs) with the context of the agent it is read for (P77a: a
 * host wraps the fallback routes' transports in that agent's provider events).
 */
export declare function createRetry(options?: RetryOptions | ((ctx?: ExtensionContext) => RetryOptions)): Retry;
