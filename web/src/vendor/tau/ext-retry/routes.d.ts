import type { ChatTransport } from "@yophon/tau-kernel";
import { type FallbackReason } from "@yophon/tau-providers";
/** One way to answer: a transport and the model it is asked for. A second key is another route. */
export interface FallbackRoute {
    transport: ChatTransport;
    model: string;
    /** For the switch notice, e.g. "provider/model". */
    label: string;
}
export interface FallbackSwitch {
    from: string;
    to: string;
    reason: FallbackReason;
    /** The failure, as the provider put it. */
    message: string;
}
export interface FallbackOptions {
    /** The routes after the agent's own model, in order. */
    routes: readonly FallbackRoute[];
    /** The failures that switch (default: all of FALLBACK_REASONS); ["overloaded"] is Claude Code's choice. */
    on?: readonly FallbackReason[];
    onSwitch?: (event: FallbackSwitch) => void;
}
/** A run's routes: the transport the run's requests go to, and the switch after a failure. */
export interface FallbackChain {
    /** Asks the current route, for its model. */
    readonly transport: ChatTransport;
    /**
     * A request failed and will not be retried: move to the next route when the failure is one to
     * switch on and nothing of this run has come from a route yet. True when it moved. `reason`
     * defaults to fallbackReasonOf(failure) (a protocol's annotated verdict, P76, comes first).
     */
    fallBack(failure: unknown, reason?: FallbackReason): boolean;
}
/** The routes of one run: `primary`, then `options.routes`. Make one per run. */
export declare function createFallbackChain(primary: FallbackRoute, options: FallbackOptions): FallbackChain;
