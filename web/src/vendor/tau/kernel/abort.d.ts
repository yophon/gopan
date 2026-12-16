import type { TauAbortSignal } from "./platform.js";
/** Stop with TauError("aborted") once the signal fired (the agent: "Aborted"; a request: "Request aborted"). */
export declare function throwIfAborted(signal: TauAbortSignal | undefined, message?: string): void;
/**
 * Pure-ES abort handle over the structural TauAbortSignal. The kernel cannot
 * assume AbortController exists (bare engines), so it grows its own minimal
 * one: `signal` satisfies TauAbortSignal, `abort()` fires it, `follow()`
 * bridges an upstream host signal in (one-way propagation).
 */
export declare class AbortHandle {
    readonly signal: TauAbortSignal;
    private aborted;
    private reason;
    private readonly listeners;
    private readonly upstream;
    constructor();
    get isAborted(): boolean;
    /**
     * P114: every listener hears the abort. One that throws stops neither the others nor the caller —
     * cancelling is how a run lets go of what it holds, and the caller still has a driver to close and
     * results to record. The handle has no error sink to report to, so what a listener throws is
     * dropped here (as a DOM AbortSignal keeps a listener's exception away from abort()).
     */
    abort(reason?: unknown): void;
    /** Propagate aborts from an upstream (host) signal into this handle. */
    follow(upstream: TauAbortSignal | undefined): void;
    /** Release upstream listeners when the operation ends without cancellation. */
    unfollow(): void;
}
